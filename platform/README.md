# Athletic 360° platform (core)

The athlete passport platform described in "Athlete360 User Journeys" and "A360 Website Flow":
one Athlete ID per person, ten roles, and item-level, dated, revocable sharing.

This folder is separate from the live marketing site (`/index.html`) and app (`/app/index.html`),
which it does not change.

## Status

| Step | What | State |
| --- | --- | --- |
| Go 1 | Front end: every screen for all roles, English and Arabic, on sample data | Done (this folder) |
| Go 2 | Back end: database, permission rules enforced in the database, TecnoBody import, PDF reports | Waiting |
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
