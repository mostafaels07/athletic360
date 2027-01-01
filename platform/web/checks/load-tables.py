"""Checks ACTION_TABLES in src/data/load.ts against the database functions: every table an action
writes must be read again after it, and an action that changes who can see what must read everything.
Checks TELLS in src/data/remote.tsx too: every action that notifies someone also tells their phone.
Usage: python3 checks/load-tables.py"""
import glob, os, re, sys

here = os.path.dirname(os.path.abspath(__file__))
body = {}
for f in sorted(glob.glob(os.path.join(here, '../../supabase/migrations/*.sql'))):
    for m in re.finditer(r'create or replace function (?:public|app)\.(\w+)\s*\(.*?\$\$(.*?)\$\$', open(f, encoding='utf-8').read(), re.S | re.I):
        body[m[1]] = re.sub(r'--.*', '', m[2])

def writes(name, verb='insert into|update|delete from', seen=()):
    out = set(re.findall(rf'(?:{verb})\s+(?:public\.)?(\w+)', body[name], re.I)) - {'set', 'of', 'skip'}
    for called in set(re.findall(r'\b(\w+)\s*\(', body[name])) & set(body) - {name, *seen}:
        out |= writes(called, verb, (*seen, name))
    return out

src = open(os.path.join(here, '../src/data/load.ts'), encoding='utf-8').read()
table = {m[1]: m[2] for m in re.finditer(r"(\w+): \{ from: '(\w+)'", src)}
lists = {m[1]: m[2] for m in re.finditer(r'const (LOG|CALENDAR): Table\[\] = \[(.*?)\]', src)}
def names(text):
    text = re.sub(r'\.\.\.(\w+)|\bCALENDAR\b', lambda m: names_raw(m[1] or 'CALENDAR'), text)
    return {table[t] for t in re.findall(r"'(\w+)'", text)}
def names_raw(k): return re.sub(r'\.\.\.(\w+)', lambda m: lists[m[1]], lists[k])

never_shown = {'whatsapp_messages', 'counters', 'org_brands'}  # a logo is read when a page shows it (brandOf)
access = {'accounts', 'workspaces', 'memberships', 'athletes', 'authorities', 'invitations', 'affiliations', 'grants', 'episodes', 'enrollments', 'studies'}
bad = 0
entries = re.findall(r'^  (\w+): (\[.*?\]|CALENDAR),$', src[src.index('ACTION_TABLES'):], re.M)
for action, text in entries:
    w = writes(action) - never_shown
    missing, changes = w - names(text), w & access
    if missing or changes:
        bad += 1
        print(f'FAIL {action}: not read again {sorted(missing)}, changes access {sorted(changes)}')
remote = open(os.path.join(here, '../src/data/remote.tsx'), encoding='utf-8').read()
tells = set(re.findall(r"'(\w+)'", re.search(r'const TELLS = new Set\(\[(.*?)\]', remote, re.S)[1]))
used = set(re.findall(r"(?:call|did)(?:<[^(]*>)?\('(\w+)'", remote))
notifies = {a for a in used if 'notifications' in writes(a, 'insert into')}
if tells != notifies:
    bad += 1
    print(f'FAIL TELLS: missing {sorted(notifies - tells)}, not needed {sorted(tells - notifies)}')
print(f'{len(entries)} actions and the {len(notifies)} that tell a phone checked, {bad} failed')
sys.exit(1 if bad or not entries else 0)
