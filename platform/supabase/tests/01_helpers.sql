-- LOCAL TESTS ONLY: helpers to act as a demo persona and record pass/fail.
create schema if not exists test;
create table if not exists test.results (n serial, ok boolean, name text, detail text);
grant usage on schema test to authenticated, anon;
grant insert, select on test.results to authenticated, anon;
grant usage on sequence test.results_n_seq to authenticated, anon;

-- Sign in as a persona with one of their memberships (what the app does after the phone code).
create or replace function test.login(p_account text, p_membership text) returns void language plpgsql as $$
declare v_sub text;
begin
  select auth_user_id::text into v_sub from public.accounts where id = p_account;
  update public.accounts set active_membership_id = p_membership where id = p_account;
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), false);
end $$;

create or replace function test.ok(p boolean, p_name text, p_detail text default null) returns void language sql as
$$ insert into test.results (ok, name, detail) values (coalesce(p, false), p_name, p_detail) $$;

-- Runs a statement as the current role and expects it to be refused.
create or replace function test.refused(p_sql text, p_name text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform test.ok(false, p_name, 'was allowed');
exception when others then
  perform test.ok(sqlstate in ('42501') or sqlerrm like 'not_allowed%' or sqlerrm like 'permission denied%', p_name, sqlerrm);
end $$;
-- LOCAL TESTS ONLY: for every active role in the demo data, sign in and look for names that
-- should be readable but are not (the screens would show blanks or break).
create or replace function test.missing_names() returns table (persona text, what text) language plpgsql as $$
declare m record;
begin
  for m in select id, account_id from public.memberships where status = 'active' order by id loop
    perform test.login(m.account_id, m.id);
    perform set_config('role', 'authenticated', true);
    return query
      select m.account_id || '/' || m.id, x.w from (
        select 'staff or directory: ' || v.account_id as w from memberships v where not exists (select 1 from accounts a where a.id = v.account_id)
        union all select 'workspace of a visible membership: ' || v.workspace_id from memberships v where not exists (select 1 from workspaces w where w.id = v.workspace_id)
        union all select 'record author: ' || r.author_account_id from records r where not exists (select 1 from accounts a where a.id = r.author_account_id)
        union all select 'record workspace: ' || r.workspace_id from records r where not exists (select 1 from workspaces w where w.id = r.workspace_id)
        union all select 'shared with: ' || g.recipient_account_id from grants g where not exists (select 1 from accounts a where a.id = g.recipient_account_id)
        union all select 'invitation sender: ' || i.from_account_id from invitations i where i.recipient_account_id = m.account_id and not exists (select 1 from accounts a where a.id = i.from_account_id)
        union all select 'invitation workspace: ' || i.from_workspace_id from invitations i where i.recipient_account_id = m.account_id and not exists (select 1 from workspaces w where w.id = i.from_workspace_id)
        union all select 'access history: ' || e.actor_account_id from audit e where e.actor_account_id <> 'anonymous' and not exists (select 1 from accounts a where a.id = e.actor_account_id)
        union all select 'clinician: ' || e.clinician_account_id from episodes e where not exists (select 1 from accounts a where a.id = e.clinician_account_id)
      ) x;
    perform set_config('role', 'postgres', true);
  end loop;
end $$;
-- Every table (sign-ins too) that still holds one of these texts: ids, names or phone numbers that should be gone.
create or replace function test.traces(p text[]) returns text language plpgsql as $$
declare t text; n int; found text;
begin
  for t in select format('%I.%I', schemaname, tablename) from pg_tables where schemaname in ('public', 'auth') order by 1 loop
    execute format('select count(*) from %s x where exists (select 1 from unnest($1) s where position(s in x::text) > 0)', t) using p into n;
    if n > 0 then found := concat_ws(', ', found, t || ' ' || n); end if;
  end loop;
  return found;
end $$;
grant execute on all functions in schema test to authenticated, anon;
