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
| App stores | What Apple and Google ask for that needs no store account yet | Done (24 Dec 2026), see "App stores" |
| Go 3 | Connect to the production hosting account | Database, rules, made-up people and phone sign-in with test numbers are on the real project since 25 Dec 2026, see "The real project". WhatsApp, phone notifications and one original TecnoBody export are still to come |
| Go 4 | Testing | Waiting |

## Front end (`web/`)

React + TypeScript + Vite. `npm install`, then `npm run dev` to work on it or `npm run build`
for a single-file `dist/index.html` that opens on any phone. Publish everything in `dist/`: the small files
beside it (icons, `manifest.webmanifest`, `sw.js`) put the platform on the home screen, open it without a
connection and show the notifications.

- `src/data/types.ts`: the data model (Account, Workspace, Membership, Athlete, Authority,
  Invitation, Affiliation, AccessGrant, Record, Episode, Booking, Study, Consent, AuditEvent...).
  Names follow the User Journeys data model so the back end can match table for table.
- `src/data/access.ts`: the access rules. In the preview they run in the browser; in go 2 they move
  into the database (row-level security) where they are enforced for every request.
- `src/data/store.tsx`: preview store kept in the browser's localStorage. Its actions are the
  API the back end will provide.
- `src/data/seed.ts`: fictional sample people and organisations.
- `src/screens/`: Person (athlete and guardian), Pro (coach, physio, rehab), Org (club, academy,
  school), Research and Study (study, university, taking part), Lab (check-in, TecnoBody import,
  publishing), DeleteAccount, Safety (report, block), Phone (notifications, home screen), Common.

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
    ..._phones.sql       one way to write a phone number (+20...), whatever Supabase or a person sends
    ..._whatsapp_queue.sql, ..._schedule.sql   results and session messages; opening hours, blocked times, the lab team
    ..._growth.sql       indexes and a quicker athlete rule for a busy lab
    ..._reports_and_blocks.sql   report a problem, block a person, ask for a testing day
    ..._push.sql         which phones want which notifications, and what is waiting for them
    ..._delete_account.sql       "Delete my account": the plan shown first, then the deletion
    ..._consent.sql      results are stored only with consent; what people read and agree to in a study
    ..._plain_text.sql   no Unicode tricks in names, phone numbers, codes and notes
    ..._imports.sql      a file sent twice is stored once; the files of one day become one session
  functions/
    import-results/      the import for a program that sends files; the import screen reads them in the browser
    send-messages/       send the waiting WhatsApp messages
    send-push/           send the waiting phone notifications
    _shared/             the import (table.ts, import.ts), WhatsApp, the web push encryption and the words on the lock screen + Deno tests
  seed.sql               fictional demo data generated from the preview (never load into the live project)
  scripts/               seed-from-preview.mjs, make-push-keys.mjs, backup.py (one file with everything, loaded back and compared)
  tests/                 database tests (217 role checks, 58 attack checks, who sees what, 63 invitation-link checks, 83 Unicode checks), deletion tests and live-mode browser tests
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
- **Import:** lab staff choose a file from the device (CSV, text or .xlsx). `functions/_shared/table.ts` reads it into
  tables, and `import.ts` recognises the columns: English and Italian names, units, left and right, dates, decimal commas.
  No original TecnoBody export is public, so this follows the names, units and layouts in their own printed reports and in
  studies that used their devices. What a file doesn't say (which jump, which day, whose results) the screen asks, and
  remembers the choice for a column. Results arrive as private drafts labelled T1, T2...; the files of one day join one draft,
  a file sent twice changes nothing, and the tester checks and publishes. Unknown Athlete IDs are reported and skipped, never guessed.
- **Standards** (`web/src/data/norms.ts`): "below", "at" and "above standard" compare a result with the middle half of a
  published group of the same sex and age, and of the same sport where there is one. The report names the group beside each
  test and says "No standard" where no study fits. Each number carries its study. A standard only holds if the lab tests the
  way that study did, which the top of the file lists. A change counts only above the test's typical error, kept in the same file.
  `web/src/data/compare.ts` decides what is compared with what, for both report pages and every other screen: files of
  one day are one visit, and a test done on each side counts as the average of both.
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
  someone moves or cancels them, and are told in the app and on WhatsApp. The lab's own staff join by invitation to
  their mobile number (`invite_staff`, `respond_staff`).
- **Delete my account:** under Account, and at `#/delete-account` for people who come from the website or a store.
  The person first sees what goes and what stays, then types DELETE (`my_deletion_plan`, `delete_my_account`;
  the same rules for the preview in `web/src/data/deletion.ts`). Their passport goes with everything in it, and
  so do the passports of children nobody else controls. What they wrote for others stays, signed "Deleted
  account". The only person in head office has to hand over first.
- **Phone notifications:** web push, on Android and on iPhones once the platform is on the home screen. Off until
  the person taps *Turn on*; four kinds with a switch each. The database queues them with the notification in the
  app, the app calls `send-push`, and each is encrypted for one phone. The lock screen never shows a name or a result.
- **Invitation links** (`web/src/data/invites.ts`, `web/src/screens/Invite.tsx` and `Welcome.tsx`, migrations `20261225001700`
  and `20270101002100`): the platform makes the link and writes the message; a person sends it from their own WhatsApp
  (`wa.me`), so nothing is sent automatically and nothing is paid. The address is `#/join/<code>`. Opening it changes nothing,
  so WhatsApp's preview cannot use it up. `link_info` is the only function that answers before sign-in: the organisation's
  name, kind, sports and brand, and for a private link the last two digits of the number.
  - A *group link* belongs to an organisation or one team, works for 7, 30 or 90 days and can be stopped. People ask to
    join with a passport they have or a new one; the office (or the lab team) approves each name. Joining opens no results.
  - A *private link* is for one mobile number, works once, for 14 days. An organisation's invitation joins at once; a
    clinician's gives 12 weeks to keep a treatment file and shows no earlier results.
  - A *staff link* (`invite_org_staff`) gives one mobile number one job in one organisation. It is answered on its own page with a
    name (`answer_staff_link`), and ended from the same lists that show it (`end_staff`).
  - The family can leave, and the office can take someone off its list (`end_affiliation`): that organisation's access ends.
  - New people can only sign in once a sender for the codes is connected (test numbers work without one).
- **The page a link opens, in both brands** (`web/src/screens/Welcome.tsx`, `web/src/ui/Dial.tsx`, `web/src/cobrand.css`): the
  organisation's logo and colour sit on our 360° dial, and our name signs it. The whole path happens on this one page, a
  quarter turn for each step: number, code, who is joining, and the organisation's yes, which closes the circle. `join_new`
  makes the account, the passport and the request in one step, so nobody is left half way. Android closes pages that wait behind
  WhatsApp, so the number is kept on the phone for ten minutes and the page opens at the code again.
  - *Any organisation:* table `org_brands`, changed with `save_brand` by its office or the lab team (`web/src/screens/Brand.tsx`).
    `web/src/data/logo.ts` reads the picture on the person's own phone: it cuts the empty edge, finds the background and the
    colours, and makes one small picture of at most 90 KB; the file itself is never sent. `web/src/data/brand.ts` darkens the colour until our white signs read on it.
    With no logo the dial shows initials; with no colour, graphite.
  - *A new organisation* (`add_organisation`, lab team, under People, Organisations): its name in both languages, kind, sports,
    logo and the mobile number of its first administrator, who gets a staff link. The same name twice is refused.
  - In the sample version, *The Squash Academy*, its crest and its blue are made up: `#/join/squashacademy`.
  - WhatsApp's own small preview under a link never receives the part after `#`, so it shows our picture, not theirs. Once the
    platform moves to its own address, a small function there can answer `/join/<code>` with a preview in both brands.
- **Report and block:** on notes, results, requests and invitations that someone else wrote. Reports go to head
  office on the Team page, who can take the item down. A blocked person loses access, cannot reach the person
  again, and is not told.
- **Consent:** a passport is made after a tick to agree. Switching off storing results stops everybody else from
  adding any (an import skips that athlete and says so). For a study, the coordinator writes what participants
  read (purpose, steps, risks, benefits, data, contact, ethics approval) before anyone can be invited. The athlete,
  or the parent of a child, reads it in the inbox, agrees, and can leave under Consents. The version agreed to is
  kept, and a changed text needs a new version. Researchers see codes, never who was invited.
- `services/report-pdf` is no longer needed. It stays as an option for making PDFs with nobody present.

Front end: with no database configured the app runs in **demo mode** (sample data in the browser,
as on github.io). Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time, or put
`window.A360_CONFIG = { supabaseUrl, supabaseAnonKey }` in the hosting page, and it
runs in **live mode**: phone-code sign-in and the real database.

Tests (local, no real data)
- `PGHOST=... supabase/tests/run.sh` builds a throwaway database from the migrations and the demo seed
  and checks 217 allowed/refused cases across all roles, then 58 attacks, who sees what, 63 checks on invitation links (`05_invite_links.sql`),
  83 on Unicode tricks (`06_unicode.sql`) and 80 on shared branding, new organisations and their staff (`07_shared_brand.sql`). `00_dates.sql` first moves the sample data's coming sessions and open invitations on, so the tests mean the same on any day.
- `PGHOST=... node supabase/tests/deletion.mjs` deletes each of the 15 sample people in the preview and in the database
  and compares what is left, table by table.
- `deno test supabase/functions/_shared/` checks the import, the WhatsApp message and the push encryption.
- `node web/checks/flow.cjs`, `walk.cjs` and `report.cjs` check the main flow, every screen of every role, and the 2-page report.
- `node web/checks/import.cjs OUTDIR` takes files of several kinds through the import screen on a phone, down to the finished report.
- `node web/checks/standards.cjs` checks the standards against the published numbers, and how visits and sides are compared (no browser).
  With `--table` it prints every standard by sport, sex and age. Run it after changing `norms.ts` or `compare.ts`.
- `node web/checks/text.cjs` checks the rules for names and phone numbers; with `PGHOST` and `PGDATABASE` also that the database gives the same answers.
- `node web/checks/stores.cjs OUTDIR` checks what the app stores ask for, in both languages, home screen and no connection included.
- `node web/checks/overflow.cjs [OUTDIR]` opens every screen of every role at four phone widths in both languages, presses its buttons,
  and fails if anything is wider than the phone, scrolls sideways, or splits a word. Run it after any screen change (about a minute).
- `node web/checks/invite.cjs [OUTDIR]` walks an invitation link from the academy to the parent and back, private and staff links included,
  then has the lab team add an academy with its logo and its administrator.
- `node web/checks/share.cjs OUTDIR` checks Share, Save and the results message on an Android-size screen in both languages.
- `node web/checks/schedule.cjs OUTDIR` checks the schedule, team and booking screens.
- `PGHOST=... supabase/tests/live.sh` drives the real app in live mode against PostgREST (the API Supabase uses) and the
  real `send-push` function, down to the message a phone decrypts (`live-ui.cjs`), and again with 2,500 made-up
  athletes and Supabase's 1,000-row limit (`growth-ui.cjs`).
- `python3 web/checks/load-tables.py` checks that the app reads again everything each action changes. Run it after
  changing a database function or `ACTION_TABLES`.

## App stores

Built now, because it has to be inside the platform:

| What they ask for | Where it is |
| --- | --- |
| Delete the account in the app (Apple 5.1.1(v), Google User Data) | Account > Delete my account |
| A web page about it that opens without the app (Google) | `/delete-account/` and `/ar/delete-account/` on the website, from `site-src/build.py` |
| Privacy, terms and a way to reach us inside the app (Apple 5.1.1(i), 1.5) | Sign-in page and Account |
| Report, block and removal for what people write (Apple 1.2, Google user content) | *Report a problem* on each item, the Team page |
| Notifications only when wanted, nothing private in them (Apple 4.5.4) | Account > On this phone |
| "Not a medical device, ask a doctor" (Apple 1.4.1, Google health) | Account, and the report |
| A clear yes before health data is kept, and a way back (Apple 5.1.1(ii), Google User Data) | Last step of a new passport; Account > Consents |
| Agreement to research after reading what it is, with ethics approval (Apple 5.1.3, Google health research) | Inbox; the study page |
| Accounts for adults; a parent adds a child | Sign-up |

Later, with the store accounts: the Android app opens the live address full screen (Trusted Web Activity, needs
`/.well-known/assetlinks.json` on that domain); the iPhone app is built with Capacitor, which also needs
`/.well-known/apple-app-site-association` and Apple's own push service. Both stores want a test sign-in for their
reviewers: a test number with a fixed code in Supabase Auth, on a made-up account.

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
5. One original TecnoBody export, with the athlete's name removed, to confirm the column names the import expects.
6. For phone notifications: run `supabase/scripts/make-push-keys.mjs` once. The public key goes into the page
   (`vapidPublicKey` in `A360_CONFIG`) and, with the private key, `VAPID_SUBJECT` and `APP_URL`, into the function's secrets.

7. Sign-in settings, under Authentication in the Supabase dashboard (names in brackets are the API fields), so that nobody can
   guess a code or run up the message bill:
   - Phone sign-in only: email and anonymous sign-ins **off** (`external_email_enabled`, `external_anonymous_users_enabled`).
     The database also refuses an account without a confirmed number.
   - Confirm phone **on** (`sms_autoconfirm` false). Code of 6 digits (`sms_otp_length`) that ends after 5 minutes (`sms_otp_exp` 300),
     and 60 seconds between two codes to one number (`sms_max_frequency` 60).
   - Tries: [30 per 5 minutes from one address](https://supabase.com/docs/guides/auth/rate-limits) is the default for asking
     (`rate_limit_otp`) and checking (`rate_limit_verify`). Lower checking to 10. Keep a ceiling on messages per hour (`rate_limit_sms_sent`).
   - Captcha (`security_captcha_enabled`, Cloudflare Turnstile): the sign-in page must send its token first, so add that before switching it on.
   - In Twilio, allow messages to Egypt and the countries really used, nothing else.
   - Test numbers with a fixed code only for the stores' reviewers, on a made-up account.

Then: `supabase db push`, deploy the `import-results`, `send-messages` and `send-push` functions, create the `reports`
bucket (the migration does it), set the app's config (`siteUrl` too, once the website has its own domain), and add the
first head office account with `select app.add_staff('+20...', 'ws_lab', 'lab_admin');` in the SQL editor.
Check on the real project that *Delete my account* also removes the sign-in (`auth.users`), and keep backups no longer
than the 30 days that the app and the website promise.

## The real project

Supabase project **Athlete 360** (`zqshghqlzyyxyajllizh`, Frankfurt, free plan), with made-up people only for now.
- Publishing: only the public files go to `gh-pages`, see the README at the top of the repository.
- `web/scripts/publish.mjs` writes both pages after `npm run build`: `platform/` on sample data and `platform/live/` on this database.
- The migrations are recorded in `supabase_migrations.schema_migrations` under their file names, so `supabase db push` adds only new ones.
- The seed was loaded there for testing. Remove its people, and the test phone numbers in Authentication, before the first real athlete.
- Both database test files also pass there, run inside a transaction that is undone at the end. (One notification check
  needs separate transactions, because `now()` stands still inside one.)

## Security

**Who sees what:** the lab team (head office, testers, reception: `app.is_lab()`, `labTeam()` in `access.ts`) reads everything, never asks for access, and
can give, approve or end it for any passport; the family is told and can end it. Everyone else reads only their own or what a live grant covers.
`supabase/tests/04_who_sees_what.sql` holds the exact list for every sample person, and `web/checks/access.cjs` checks the screens.

Every published test has its own report at `#/report/<athlete>/<test>`, as it stood on that day; without a test it is the newest. `web/checks/history.cjs` checks this with ten years of results.

`supabase/tests/03_attacks.sql` tries the common attacks on the database (other people's ids, approving your own request, booking
again and again, impossible values, making yourself head office, scripts in names, tables left open) and
`web/checks/security.cjs` tries them in the app. Both must pass after any change. Rules for new code:

- A new table: `enable row level security`, revoke direct writes. A new action: `security definer`, `app.require(...)` first, and never
  trust an id, a price or a role that comes from the browser. The tests run with Supabase's open defaults, so a forgotten revoke fails.
- Limits: 3 sessions ahead per athlete (the lab can book more), 10 athletes per account, 50 new items a day per athlete from one person, 5 MB per import file.
  A day at most: 5 access requests per athlete from one person, 200 invitations per person, 5 testing-day requests per organisation.
- **No Unicode tricks.** Who someone is and what they may do is decided by ids and the confirmed phone number, compared byte for byte. No database
  function changes upper or lower case, and the app does it only to search a list. A name has Latin or Arabic letters only, because other
  alphabets hold letters that look exactly like ours; hidden characters and text that runs backwards are taken out of names and notes by a trigger on
  each table. A new column for a name: add it to an `a_names` trigger (`app.names_row`); for free text: `a_tidy` (`app.tidy_row`). A typed
  phone number goes through `app.phone`, which gives the right number or nothing. In the app: `web/src/data/text.ts`.
- Never store a phone number in a row that someone else can read. When the account is known, its id is enough.
- Only the public (anon or publishable) key goes into the page; the app refuses to start with the secret one. Secrets live in Supabase, never in this repository.
