# Athlete 360° platform (core)

The athlete passport platform described in "Athlete360 User Journeys" and "A360 Website Flow":
one Athlete ID per person, ten roles, and item-level, dated, revocable sharing.

This folder is separate from the live marketing site (`/index.html`) and app (`/app/index.html`),
which it does not change.

## Status

| Step | What | State |
| --- | --- | --- |
| Go 1 | Front end: every screen for all roles, English and Arabic, on sample data | Done (this folder) |
| Go 2 | Back end: database, permission rules enforced in the database, TecnoBody import, PDF reports | Done (22 Dec 2026): `supabase/`, `services/report-pdf/`, live mode in `web/` |
| Go 3 | Connect to the production hosting account | Waiting |
| Go 4 | Testing | Waiting |

## Front end (`web/`)

React + TypeScript + Vite. `npm install`, then `npm run dev` to work on it or `npm run build`
for a single-file `dist/index.html` that opens on any phone.

- `src/data/types.ts`: the data model (Account, Workspace, Membership, Athlete, Authority,
  Invitation, Affiliation, AccessGrant, Record, Episode, Booking, Study, Consent, AuditEvent...).
  Names follow the User Journeys data model so the back end can match table for table.
- `src/data/access.ts`: the access rules. In the preview they run in the browser; in go 2 they move
  into the database (row-level security) where they are enforced for every request.
- `src/data/store.tsx`: preview store kept in the browser's localStorage. Its actions are the
  API the back end will provide.
- `src/data/seed.ts`: fictional sample people and organisations.
- `src/screens/`: Person (athlete and guardian), Pro (coach, physio, rehab), Org (club, academy,
  school), Research (study, university), Lab (check-in, TecnoBody import, publishing), Common.

Sign-in in the preview accepts any 6-digit code; the "Preview as…" list signs in as each sample role.

## Back end (go 2)

Built for **Supabase** (Postgres + phone sign-in + file storage + edge functions). Everything is
plain Postgres SQL, so it also runs on any Postgres host if needed.

```
supabase/
  migrations/            run in order on the project (Supabase CLI: `supabase db push`)
    ..._schema.sql       tables, named like web/src/data/types.ts
    ..._security.sql     who can read what (row-level security), same rules as web/src/data/access.ts
    ..._actions.sql      every change the apps can make, one checked function per store action
    ..._defaults.sql     the lab workspace, a starting TecnoBody column map, staff bootstrap
    ..._names.sql        whose name a person can read (replaces the open accounts and workspaces rules)
    ..._growth.sql       indexes and a quicker athlete rule for a busy lab
    ..._phones.sql       one way to write a phone number (+20...), whatever Supabase or a person sends
  functions/
    import-results/      edge function: import an export file with a saved column map
    _shared/import.ts    the file parser (CSV/TSV, quotes, decimal commas, date formats) + Deno tests
  seed.sql               fictional demo data generated from the preview (never load into the live project)
  scripts/seed-from-preview.mjs
  tests/                 database tests (123 role checks) and a live-mode browser test
services/report-pdf/     optional: Node + Playwright service that prints the same report on a server
```

How it fits together
- **Reading:** the app loads what the person may see; the database filters every row. Lists are read 1,000 rows
  at a time until complete (`web/src/data/load.ts`), because Supabase sends at most 1,000 per request: never set
  its *Max rows* lower. Lab staff start with drafts and the last 120 days of results; opening an athlete reads the rest.
  After an action only the tables it changed are read again (`ACTION_TABLES`); an action not listed there reads everything.
  Phone numbers are never readable by others. Research roles see coded study data only.
  Names are readable only for yourself, the professional directory (coaches, clinicians, organisation
  admins) and people you deal with (your staff list, your passport, your invitations).
- **Writing:** the apps never write tables directly. Each action (`approve_request`, `revoke_grant`,
  `add_record`, `import_results`, `book`, `check_in`...) is a database function that checks the
  person, their current role and workspace, and their live grants, then writes the audit log and
  notifications. Refusals return `not_allowed: <reason>` and are logged.
- **Sessions:** a person picks one role at a time (`switch_membership`); the database remembers it,
  so a grant given to someone at a club doesn't work when they act for another workspace.
- **Grants** end on their expiry date by themselves, at revoke, when an athlete moves squad,
  or when staff are removed.
- **Import:** lab staff upload the TecnoBody export; columns map to our tests via `import_mappings`
  (editable). Results arrive as private drafts labelled T1, T2...; the tester checks and publishes.
  Unknown Athlete IDs are reported and skipped, never guessed.
- **Report PDF:** made on the person's own phone or computer (`web/src/pdf/makePdf.ts`), with no server
  and no running cost. *Share PDF* builds the 2-page file ahead of the tap and hands it to the phone's
  share menu; where a browser has none, the file downloads. It draws the same component as the report
  screen, so it only contains what that person may see. Unpublished lab drafts are left out.
- **Results are ready:** publishing a lab test puts a WhatsApp message in a queue in the same database step
  (`publish_record`, table `whatsapp_messages`), and the `send-messages` function sends it. It goes to the
  athlete, or to the verified guardian while the athlete is under 18. It holds no results, only a link to
  sign in. Sessions published together send one message; failed ones are retried up to 3 times. Phone
  numbers are read on the server only. In demo mode the message is shown, not sent.
- **Schedule:** slots come from each location's weekly hours (Cairo time, follows summer time) and are kept
  open some weeks ahead by `fill_schedule`. Head office (`lab_admin`) puts people in charge of single
  locations on the Team page (`schedule_managers`); only they and head office can change hours, add or
  block times, and move or cancel bookings there. People already booked in a blocked time stay until
  someone moves or cancels them, and are told in the app and on WhatsApp. Staff join by invitation to
  their mobile number (`invite_staff`, `respond_staff`).
- `services/report-pdf` is no longer needed. It stays as an option for making PDFs with nobody present.

Front end: with no database configured the app runs in **demo mode** (sample data in the browser,
as on github.io). Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time, or put
`window.A360_CONFIG = { supabaseUrl, supabaseAnonKey }` in the hosting page, and it
runs in **live mode**: phone-code sign-in and the real database.

Tests (local, no real data)
- `PGHOST=... supabase/tests/run.sh` builds a throwaway database from the migrations and the demo seed
  and checks 123 allowed/refused cases across all roles.
- `deno test supabase/functions/_shared/` checks the file parser and the WhatsApp message.
- `node web/checks/share.cjs OUTDIR` checks Share, Save and the results message on an Android-size screen in both languages.
- `node web/checks/schedule.cjs OUTDIR` checks the schedule, team and booking screens.
- `supabase/tests/live-ui.cjs` drives the real app in live mode against PostgREST (the API Supabase uses).
- `supabase/tests/growth-ui.cjs` does the same with 2,500 made-up athletes and Supabase's 1,000-row limit.
- `python3 web/checks/load-tables.py` checks that the app reads again everything each action changes. Run it after
  changing a database function or `ACTION_TABLES`.

## Go 3: what is needed from the hosting

1. A Supabase project (Pro plan recommended for daily backups), region **eu-central-1 (Frankfurt)**,
   the closest to Egypt. Invite the developer to the project, or share: project URL, anon key,
   service role key (as a secret, never in chat), database password.
2. Phone sign-in: an SMS/WhatsApp sender connected in Supabase Auth (Twilio Verify is the usual
   choice for Egypt; WhatsApp needs a Twilio WhatsApp sender).
3. For the automatic messages (results ready, session moved, session cancelled): the same Twilio WhatsApp
   sender, plus one text template per message and language (6 in all), each with a link button to the
   platform, approved by WhatsApp. The variables are listed in `functions/_shared/whatsapp.ts`.
   Set the secrets listed at the top of `functions/send-messages/index.ts`. No PDF server is needed.
4. The domain names for the platform (e.g. app.athlete360...) if not staying on github.io.
5. The TecnoBody export sample, to fix the import column map.

Then: `supabase db push`, deploy the `import-results` and `send-messages` functions, create the `reports` bucket (the
migration does it), set the app's config, and add the first head office account with
`select app.add_staff('+20...', 'ws_lab', 'lab_admin');` in the SQL editor.
