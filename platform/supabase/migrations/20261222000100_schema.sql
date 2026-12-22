-- Athlete 360° core platform: tables.
-- Names follow platform/web/src/data/types.ts table for table (camelCase there, snake_case here).
-- Every write from the apps goes through a checked function (see ..._actions.sql); the apps
-- never insert or update tables directly. Reading is filtered by row-level security (..._security.sql).

create extension if not exists pgcrypto;
create schema if not exists app;

create or replace function app.new_id(prefix text) returns text language sql volatile as
$$ select prefix || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) $$;

-- People -------------------------------------------------------------------
create table public.accounts (
  id text primary key default app.new_id('acc'),
  auth_user_id uuid unique,                    -- the Supabase Auth user (phone sign-in) behind this account
  name text not null,
  phone text not null,                         -- verified by Supabase Auth (phone code)
  email text,
  locale text not null default 'ar' check (locale in ('en','ar')),
  verified_at timestamptz,
  active_membership_id text,                   -- the one role and workspace in use right now
  active_athlete_id text,                      -- guardians act for one child at a time
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id text primary key default app.new_id('ws'),
  kind text not null check (kind in ('personal','lab','coach','club','academy','school','physio','rehab','university','study')),
  name text not null,
  name_ar text,
  verified_at timestamptz,
  parent_id text references public.workspaces(id),
  sports text[] not null default '{}'
);

create table public.memberships (
  id text primary key default app.new_id('m'),
  account_id text not null references public.accounts(id),
  workspace_id text not null references public.workspaces(id),
  role text not null check (role in ('athlete','guardian','tester','lab_admin','coach','admin','staff','clinician','reception','researcher','coordinator')),
  status text not null default 'active' check (status in ('active','ended')),
  start date not null default current_date,
  "end" date
);
create index on public.memberships(account_id);
create index on public.memberships(workspace_id);
alter table public.accounts add foreign key (active_membership_id) references public.memberships(id);

create table public.counters (name text primary key, value int not null);
insert into public.counters values ('athlete_code', 125);

create table public.athletes (
  id text primary key default app.new_id('ath'),
  code text not null unique,                   -- A360-0125; shown to people, never grants access
  first_name text not null,
  last_name text not null,
  first_name_ar text,
  last_name_ar text,
  dob date not null,
  sex text not null check (sex in ('F','M')),
  sports text[] not null default '{}',
  dominance text check (dominance in ('Right','Left')),
  created_at date not null default current_date
);
alter table public.accounts add foreign key (active_athlete_id) references public.athletes(id);

create table public.authorities (
  id text primary key default app.new_id('au'),
  athlete_id text not null references public.athletes(id),
  controller_account_id text not null references public.accounts(id),
  relationship text not null check (relationship in ('self','guardian')),
  verified_at date,
  valid_until date,                            -- e.g. the child's 18th birthday
  revoked_at timestamptz
);
create index on public.authorities(controller_account_id);
create index on public.authorities(athlete_id);

-- Organisations -------------------------------------------------------------
create table public.teams (
  id text primary key default app.new_id('tm'),
  workspace_id text not null references public.workspaces(id),
  name text not null,
  sport text not null,
  age_group text,
  season text,
  coach_account_id text references public.accounts(id)
);

create table public.affiliations (
  id text primary key default app.new_id('af'),
  athlete_id text not null references public.athletes(id),
  workspace_id text not null references public.workspaces(id),
  team_id text references public.teams(id),
  season text,
  start date not null default current_date,
  "end" date,
  status text not null check (status in ('pending','accepted','declined','ended'))
);
create index on public.affiliations(workspace_id);

-- Sharing ---------------------------------------------------------------------
create table public.grants (
  id text primary key default app.new_id('g'),
  athlete_id text not null references public.athletes(id),
  recipient_account_id text not null references public.accounts(id),
  recipient_workspace_id text not null references public.workspaces(id),
  role text not null,
  purpose text not null default '',
  item_ids text[] not null default '{}',
  requested_types text[],
  episode_id text,
  actions text[] not null default '{read}',
  start date not null default current_date,
  expiry date not null,
  approved_by text references public.accounts(id),
  status text not null check (status in ('pending','active','revoked','expired','declined')),
  revoked_at timestamptz,
  onward_sharing boolean not null default false check (onward_sharing = false),
  check (actions <@ array['read','read_new_tests','write_goal','write_training_note','write_episode','request_records'])
);
create index on public.grants(athlete_id);
create index on public.grants(recipient_account_id);

create table public.invitations (
  id text primary key default app.new_id('inv'),
  purpose text not null check (purpose in ('claim_passport','affiliation','access_request','grant_offer','study','staff')),
  from_account_id text not null references public.accounts(id),
  from_workspace_id text not null references public.workspaces(id),
  recipient_contact text not null,
  recipient_account_id text references public.accounts(id),
  athlete_id text references public.athletes(id),
  grant_id text references public.grants(id),
  note text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  status text not null default 'pending' check (status in ('pending','accepted','declined','expired','revoked')),
  used_at timestamptz
);

-- Passport ----------------------------------------------------------------------
create table public.episodes (
  id text primary key default app.new_id('ep'),
  label text not null,
  athlete_id text not null references public.athletes(id),
  workspace_id text not null references public.workspaces(id),
  clinician_account_id text not null references public.accounts(id),
  title text not null,
  opened_at date not null default current_date,
  closed_at date,
  status text not null default 'open' check (status in ('open','closed'))
);
alter table public.grants add foreign key (episode_id) references public.episodes(id);

create table public.records (
  id text primary key default app.new_id('r'),
  label text not null,                          -- T9, R3, G1 ... never repeats for an athlete
  athlete_id text not null references public.athletes(id),
  type text not null check (type in ('test_result','report','goal','training_note','progress_update','clinical_note','assessment','summary')),
  title text not null,
  episode_id text references public.episodes(id),
  author_account_id text not null references public.accounts(id),
  workspace_id text not null references public.workspaces(id),
  version int not null default 1,
  visibility text not null check (visibility in ('private','published')),
  date date not null default current_date,
  published_at date,
  sport text,
  "values" jsonb,                               -- [{metric, value, side?}]
  text text,
  source text not null check (source in ('lab','self','professional')),
  device text,
  unique (athlete_id, label)
);
create index on public.records(athlete_id);

-- Lab logistics -------------------------------------------------------------------
create table public.locations (
  id text primary key, name text not null, name_ar text not null, area text not null, area_ar text not null,
  kind text not null check (kind in ('lab','mobile'))
);
create table public.packages (
  id text primary key, name text not null, name_ar text not null, minutes int not null, tests int not null,
  price_egp int, description text not null, description_ar text not null
);
create table public.slots (
  id text primary key default app.new_id('slot'),
  location_id text not null references public.locations(id),
  start timestamptz not null, minutes int not null, capacity int not null, booked int not null default 0 check (booked between 0 and capacity),
  testing_day_id text
);
create table public.bookings (
  id text primary key default app.new_id('bk'),
  athlete_id text not null references public.athletes(id),
  booked_by text not null references public.accounts(id),
  slot_id text not null references public.slots(id),
  package_id text not null references public.packages(id),
  status text not null check (status in ('requested','confirmed','checked_in','completed','cancelled','no_show')),
  created_at date not null default current_date,
  payment text not null default 'pay_at_lab' check (payment = 'pay_at_lab'),
  safety_check_done boolean not null default false
);
create table public.testing_days (
  id text primary key default app.new_id('td'),
  workspace_id text not null references public.workspaces(id),
  title text not null, date date not null,
  location_id text not null references public.locations(id),
  participants text[] not null default '{}',
  status text not null check (status in ('planned','running','done'))
);

-- Research (coded data only) ------------------------------------------------------
create table public.studies (
  id text primary key default app.new_id('st'),
  workspace_id text not null references public.workspaces(id),
  university_id text not null references public.workspaces(id),
  title text not null, question text not null, variables text[] not null, visits int not null,
  protocol_version text not null, approval_from date not null, approval_to date not null,
  status text not null check (status in ('draft','under_review','approved','collecting','closed')),
  target_sample int not null
);
create table public.enrollments (
  id text primary key default app.new_id('en'),
  study_id text not null references public.studies(id),
  participant_code text not null,
  consent_version text not null,
  status text not null check (status in ('invited','enrolled','withdrawn','completed')),
  unique (study_id, participant_code)
);
-- Who a participant code belongs to. Only the study coordinator can read it.
create table public.identity_links (
  enrollment_id text primary key references public.enrollments(id),
  athlete_id text not null references public.athletes(id)
);
create table public.observations (
  id text primary key default app.new_id('obs'),
  enrollment_id text not null references public.enrollments(id),
  visit int not null, metric text not null, value numeric,
  unique (enrollment_id, visit, metric)
);

-- Consent, audit, notifications ----------------------------------------------------
create table public.consents (
  id text primary key default app.new_id('c'),
  subject_athlete_id text not null references public.athletes(id),
  given_by text not null references public.accounts(id),
  purpose text not null check (purpose in ('testing','data_processing','research_contact','marketing','photos')),
  version text not null,
  granted_at date, withdrawn_at date,
  unique (subject_athlete_id, purpose)
);
create table public.audit (
  id text primary key default app.new_id('au'),
  at timestamptz not null default now(),
  actor_account_id text not null,
  workspace_id text,
  action text not null check (action in ('view','export','download','approve','decline','create','update','publish','revoke','invite','accept','sign_in','check_in','import','deny')),
  target_type text not null, target_id text not null,
  athlete_id text,
  outcome text not null default 'ok' check (outcome in ('ok','denied')),
  reason text
);
create index on public.audit(athlete_id);
create index on public.audit(actor_account_id);
create table public.notifications (
  id text primary key default app.new_id('n'),
  account_id text not null references public.accounts(id),
  at timestamptz not null default now(),
  text text not null, text_ar text not null,
  read boolean not null default false,
  link text
);
create index on public.notifications(account_id);

-- Import: how a device export's columns map to our metrics. Editable without code changes.
create table public.import_mappings (
  id text primary key default app.new_id('map'),
  name text not null,                           -- e.g. "TecnoBody D-Wall CSV"
  device text not null,
  code_column text not null,                    -- column with the athlete code (A360-0125)
  date_column text not null,
  date_format text not null default 'YYYY-MM-DD',
  columns jsonb not null,                       -- {"CMJ height (cm)": {"metric":"cmj"}, "Knee ext L": {"metric":"kneeExt","side":"L"}}
  updated_at timestamptz not null default now()
);

-- Generated PDF files of reports (stored in the private "reports" storage bucket).
create table public.report_files (
  id text primary key default app.new_id('pdf'),
  athlete_id text not null references public.athletes(id),
  record_id text references public.records(id),
  path text not null,                           -- reports/<athlete_id>/<id>.pdf
  lang text not null check (lang in ('en','ar')),
  created_at timestamptz not null default now(),
  created_by text not null
);
