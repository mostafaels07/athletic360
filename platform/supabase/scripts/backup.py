#!/usr/bin/env python3
"""Saves the whole database in one file and proves that the file can be loaded back.

    PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres scripts/backup.py OUT_FOLDER

Reads every public table and the sign-in accounts over HTTPS, 1,000 rows at a time, writes
athlete360-backup-<time>.sql.gz, loads it into an empty local database made from migrations/, and compares every row.
Ends with an error, and no file, if anything differs.

Loading a file back: a new project, `supabase db push`, then run the unzipped file in one go with psql.

SUPABASE_URL is the project's address. The secret key is never written down here: a cloud environment adds it to the
requests as the `apikey` header (a network secret for that host), or set SUPABASE_SECRET_KEY on your own computer.
"""
import contextlib, datetime, glob, gzip, json, os, subprocess, sys, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
URL = os.environ.get('SUPABASE_URL', 'https://zqshghqlzyyxyajllizh.supabase.co').rstrip('/')
KEY = os.environ.get('SUPABASE_SECRET_KEY')
PAGE = 1000


def get(path):
    request = urllib.request.Request(URL + path, headers={'Accept': 'application/json', **({'apikey': KEY} if KEY else {})})
    with urllib.request.urlopen(request, timeout=60) as r:
        return r.read().decode()


def psql(db, *args, text=None):
    r = subprocess.run(['psql', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db, *args], input=text, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f'Database error: {r.stderr.strip()[:2000]}')
    return r.stdout.strip()


def pages(path):
    """The pages as the server wrote them, so that no number is rounded on the way."""
    start = 0
    while True:
        text = get(f'{path}&limit={PAGE}&offset={start}')
        n = len(json.loads(text))
        if n:
            yield text, n
        if n < PAGE:
            return
        start += PAGE


def quoted(text):
    tag = 'a360'
    while f'${tag}$' in text:
        tag += 'x'
    return f'${tag}${text}${tag}$'


def read_all():
    tables = {}
    for name, d in json.loads(get('/rest/v1/'))['definitions'].items():
        keys = [c for c, p in d['properties'].items() if '<pk' in p.get('description', '')]
        if not keys:
            raise SystemExit(f'Table {name} has no primary key, so it cannot be read page by page')
        tables[name] = list(pages(f'/rest/v1/{name}?select=*&order={",".join(keys)}'))
    users, page = [], 1
    while True:
        got = json.loads(get(f'/auth/v1/admin/users?page={page}&per_page={PAGE}'))['users']
        users += got
        if len(got) < PAGE:
            return tables, users
        page += 1


def as_sql(tables, users, columns, when):
    names = ', '.join(f'public."{t}"' for t in sorted(tables))
    out = [f'-- Athlete 360: backup of {when}. Holds personal data: keep it private.',
           '-- Load into an empty project that already has the migrations.', 'begin;', 'set local session_replication_role = replica;',
           f'truncate {names};', 'delete from auth.users;']
    for name in sorted(tables):
        for text, _ in tables[name]:
            out.append(f'insert into public."{name}" ({columns[name]}) select {columns[name]} from json_populate_recordset(null::public."{name}", {quoted(text)});')
    out.append(f'''create temp table backup_users on commit drop as select * from jsonb_array_elements({quoted(json.dumps(users, ensure_ascii=False))}::jsonb) u(u);
insert into auth.users (instance_id, id, aud, role, phone, phone_confirmed_at, email, email_confirmed_at, created_at, updated_at, last_sign_in_at,
    raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change_token_new, email_change)
  select '00000000-0000-0000-0000-000000000000', (u->>'id')::uuid, 'authenticated', 'authenticated', nullif(u->>'phone', ''), (u->>'phone_confirmed_at')::timestamptz,
    nullif(u->>'email', ''), (u->>'email_confirmed_at')::timestamptz, (u->>'created_at')::timestamptz, (u->>'updated_at')::timestamptz, (u->>'last_sign_in_at')::timestamptz,
    coalesce(u->'app_metadata', '{{}}'), coalesce(u->'user_metadata', '{{}}'), '', '', '', '' from backup_users;
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select i->>'id', (i->>'user_id')::uuid, i->'identity_data', i->>'provider', (i->>'last_sign_in_at')::timestamptz, (i->>'created_at')::timestamptz, (i->>'updated_at')::timestamptz
    from backup_users, jsonb_array_elements(coalesce(nullif(u->'identities', 'null'), '[]')) i;
commit;''')
    return '\n'.join(out) + '\n'


@contextlib.contextmanager
def empty_database():
    """A local database made from migrations/, with the parts of Supabase that the file needs. Removed afterwards."""
    db = f'a360_backup_check_{os.getpid()}'
    psql('postgres', '-c', f'create database {db}')
    try:
        psql(db, '-c', 'set client_min_messages = warning', '-f', str(HERE / 'tests/00_local_supabase_stub.sql'),
             *[a for f in sorted(glob.glob(str(HERE / 'migrations/*.sql'))) for a in ('-f', f)])
        psql(db, '-c', '''alter table auth.users add instance_id uuid, add aud text, add role text, add email_confirmed_at timestamptz, add created_at timestamptz,
            add updated_at timestamptz, add last_sign_in_at timestamptz, add raw_app_meta_data jsonb, add confirmation_token text, add recovery_token text,
            add email_change_token_new text, add email_change text;
          create table auth.identities (provider_id text, user_id uuid, identity_data jsonb, provider text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);''')
        yield db
    finally:
        psql('postgres', '-c', f'drop database {db} with (force)')


def stored_columns(db):
    """The columns to fill in each table. The database works out the generated ones itself."""
    rows = psql(db, '-c', """select table_name, string_agg(format('%I', column_name), ', ' order by ordinal_position) from information_schema.columns
        where table_schema = 'public' and is_generated = 'NEVER' and table_name in (select relname from pg_class where relkind = 'r') group by 1""")
    return dict(line.split('|', 1) for line in rows.splitlines())


def check(db, sql, tables, users):
    """Loads the file into the empty database and compares it with what the server sent."""
    psql(db, '-f', '-', text=sql)
    for name, parts in tables.items():
        sent = ' union all '.join(f'select value v from jsonb_array_elements({quoted(t)}::jsonb)' for t, _ in parts) or 'select null::jsonb v where false'
        wrong = psql(db, '-f', '-', text=f'''set timezone = 'UTC'; with sent as ({sent}), kept as (select to_jsonb(t) v from public."{name}" t)
            select (select count(*) from ((select v from sent except all select v from kept) union all (select v from kept except all select v from sent)) d);''')
        if wrong != '0':
            raise SystemExit(f'{name}: {wrong} rows differ after loading the file')
    if psql(db, '-c', 'select count(*) from auth.users') != str(len(users)):
        raise SystemExit('The sign-in accounts differ after loading the file')
    loose = psql(db, '-c', '''select count(*) from public.accounts a where a.auth_user_id is not null and not exists (select 1 from auth.users u where u.id = a.auth_user_id)''')
    if loose != '0':
        raise SystemExit(f'{loose} accounts have no sign-in: something changed while reading. Run it again')
    # Every link between tables must still lead somewhere: rows written while the pages were being read would show up here.
    # (The made-up data names a few athletes, ath_ext_..., that it does not contain.)
    for line in psql(db, '-c', """select format('select %L where exists (select 1 from %s c where %s and not exists (select 1 from %s p where %s))', conrelid::regclass || ' > ' || confrelid::regclass, conrelid::regclass,
          (select string_agg(format('c.%I::text not like ''ath_ext_%%''', a.attname), ' and ') from unnest(conkey) k join pg_attribute a on a.attrelid = conrelid and a.attnum = k), confrelid::regclass,
          (select string_agg(format('p.%I = c.%I', f.attname, a.attname), ' and ') from unnest(conkey, confkey) x(k, fk) join pg_attribute a on a.attrelid = conrelid and a.attnum = k join pg_attribute f on f.attrelid = confrelid and f.attnum = fk))
          from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace""").splitlines():
        if psql(db, '-c', line):
            raise SystemExit(f'A link is broken ({psql(db, "-c", line)}): something changed while reading. Run it again')


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    now = datetime.datetime.now(datetime.timezone.utc)
    tables, users = read_all()
    with empty_database() as db:
        columns = stored_columns(db)
        if set(columns) != set(tables):
            raise SystemExit(f'The project and migrations/ do not have the same tables: {sorted(set(columns) ^ set(tables))}')
        sql = as_sql(tables, users, columns, now.strftime('%d %b %Y, %H:%M UTC'))
        check(db, sql, tables, users)
    out = Path(sys.argv[1]) / f'athlete360-backup-{now:%Y-%m-%d-%H%M}.sql.gz'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(gzip.compress(sql.encode()))
    rows = {t: sum(n for _, n in p) for t, p in tables.items()}
    print(f'{out}\n{sum(rows.values())} rows in {len(rows)} tables and {len(users)} sign-in accounts, {out.stat().st_size / 1024:.0f} KB. Loaded back and compared: every row matches.')
    print(json.dumps({t: n for t, n in sorted(rows.items()) if n}))


if __name__ == '__main__':
    main()
