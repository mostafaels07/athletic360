// LOCAL TESTS ONLY. "Delete my account" exists twice: in the database and in the preview (web/src/data/deletion.ts).
// For every sample person: the same plan before, and the same data left after. Uses the local Postgres of run.sh.
// Usage: PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres node supabase/tests/deletion.mjs   (from platform/)
import { execFileSync } from 'node:child_process';
import { buildSync } from '../../web/node_modules/esbuild/lib/main.js';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), dir = mkdtempSync(join(tmpdir(), 'deletion-')), DB = `a360_deletion_${process.pid}`;
writeFileSync(join(dir, 'in.ts'), `export { seed } from '${root}../web/src/data/seed.ts'; export { planDeletion, eraseAccount } from '${root}../web/src/data/deletion.ts';`);
buildSync({ entryPoints: [join(dir, 'in.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'out.mjs'), logLevel: 'error' });
const { seed, planDeletion, eraseAccount } = await import(pathToFileURL(join(dir, 'out.mjs')).href);
const psql = (db, input) => execFileSync('psql', ['-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db], { input, maxBuffer: 1e8, stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim();
const file = (f) => `\\i ${root}${f}\n`;

// What is compared: the rows that are left, and everything that names a person or a workspace.
const LEFT = {
  accounts: ['id'], workspaces: ['id'], memberships: ['id', 'status'], athletes: ['id'], authorities: ['id', 'controllerAccountId'],
  invitations: ['id', 'fromAccountId', 'fromWorkspaceId', 'status'], grants: ['id', 'approvedBy', 'recipientAccountId', 'recipientWorkspaceId', 'status'],
  records: ['id', 'authorAccountId', 'workspaceId'], episodes: ['id', 'clinicianAccountId', 'workspaceId', 'status'], bookings: ['id', 'bookedBy', 'status'], slots: ['id', 'booked'],
  consents: ['id', 'givenBy'], affiliations: ['id', 'status'], teams: ['id', 'coachAccountId'], testingDays: ['id', 'participants'], enrollments: ['id', 'status'],
  inviteLinks: ['id', 'createdBy'], joinRequests: ['id', 'askedBy', 'status'],
  identityLinks: ['enrollmentId'], scheduleManagers: ['id', 'givenBy'], scheduleBlocks: ['id', 'createdBy'], notifications: ['accountId', 'text', 'textAr', 'link', 'fromAccountId'], audit: ['actorAccountId', 'action', 'workspaceId'],
};
const snake = (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const state = `select json_build_object(${Object.entries(LEFT).map(([t, c]) => `'${t}', (select coalesce(json_agg(json_build_array(${c.map(snake).join(', ')})), '[]') from public.${snake(t)})`).join(', ')});`;
const sorted = (rows) => rows.map((r) => JSON.stringify(r)).sort();

let failed = 0;
psql('postgres', `create database ${DB};`);
try {
  psql(DB, ['tests/00_local_supabase_stub.sql', ...readdirSync(`${root}migrations`).sort().map((f) => `migrations/${f}`)].map(file).join('')
    + execFileSync('node', [`${root}scripts/seed-from-preview.mjs`], { maxBuffer: 1e8 }) + '\n' + file('tests/01_helpers.sql'));
  for (const me of seed().accounts.map((a) => a.id)) {
    const d = seed(), plan = planDeletion(d, me), diff = [];
    const m = d.memberships.find((x) => x.accountId === me && x.status === 'active').id;
    const [there, after] = psql(DB, `begin; select from test.login('${me}', '${m}'); set local role authenticated; select public.my_deletion_plan();
      ${plan.headOffice ? '' : 'select from public.delete_my_account();'} reset role; ${state} rollback;`).split('\n').filter(Boolean).map((x) => JSON.parse(x));
    for (const k of Object.keys(plan)) if (JSON.stringify(plan[k]) !== JSON.stringify(k === 'passports' ? there[k].map(({ id, name, records }) => ({ id, name, records })) : there[k])) diff.push(`plan.${k}: preview ${JSON.stringify(plan[k])}, database ${JSON.stringify(there[k])}`);
    if (!plan.headOffice) {
      eraseAccount(d, me, (accountId, text, textAr, link) => d.notifications.push({ accountId, text, textAr, link }));
      d.audit.push({ actorAccountId: 'acc_deleted', action: 'delete' });
      for (const [t, cols] of Object.entries(LEFT)) {
        const here = sorted(d[t].map((r) => cols.map((c) => r[c] ?? null))), db = sorted(after[t]);
        const only = (a, b) => a.filter((x) => !b.includes(x)).slice(0, 4);
        if (here.join() !== db.join()) diff.push(`${t}: only in the preview ${only(here, db)}, only in the database ${only(db, here)}`);
      }
    }
    if (diff.length) failed++;
    console.log(`${diff.length ? 'FAIL' : 'PASS'} ${me}${plan.headOffice ? ' (refused: only person in head office)' : ''}${diff.map((x) => `\n     ${x}`).join('')}`);
  }
} finally { psql('postgres', `drop database if exists ${DB};`); }
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
