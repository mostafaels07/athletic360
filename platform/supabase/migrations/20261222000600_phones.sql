-- Athlete 360° core platform: one way to write a phone number.
-- Supabase Auth keeps phones as digits only (201001234567). People type them as 0100 123 4567,
-- +20 100 123 4567 or 0020... Everything we store or compare is now +201001234567, so an
-- invitation or a new staff member finds the right account however the number was written.

-- A number someone typed. Same rules as normalisePhone() in web/src/data/remote.tsx:
-- Egyptian numbers may be written the local way, other countries need + or 00.
create or replace function app.phone(p text) returns text language sql immutable as $$
  select case
    when d is null or d = '' or d = '+' then ''
    when d like '+%' then d
    when d like '00%' then '+' || substr(d, 3)
    when d like '20%' then '+' || d
    when d like '0%' then '+20' || substr(d, 2)
    else '+20' || d end
  from (select regexp_replace(p, '[^0-9+]', '', 'g') as d) x
$$;

-- A number from Supabase Auth: always the full number with its country code, without the +.
create or replace function app.phone_from_auth(p text) returns text language sql immutable as $$
  select case when d = '' then '' else '+' || d end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x
$$;

revoke all on function app.phone(text), app.phone_from_auth(text) from public, anon, authenticated;

create or replace function public.create_account(p_name text, p_kind text, p_locale text default 'ar') returns text
language plpgsql security definer set search_path = public as $$
declare v_auth uuid := auth.uid(); v_acc text; v_ws text; v_m text; v_phone text;
begin
  perform app.require(v_auth is not null, 'Sign in with your phone first');
  perform app.require(p_kind in ('self','guardian'), 'Unknown account kind');
  perform app.require(length(trim(p_name)) between 2 and 80, 'Enter your name');
  perform app.require(not exists (select 1 from accounts where auth_user_id = v_auth), 'Account already exists');
  select phone into v_phone from auth.users where id = v_auth;
  insert into accounts (auth_user_id, name, phone, locale, verified_at) values (v_auth, trim(p_name), app.phone_from_auth(v_phone), p_locale, now()) returning id into v_acc;
  insert into workspaces (kind, name) values ('personal', trim(p_name)) returning id into v_ws;
  insert into memberships (account_id, workspace_id, role) values (v_acc, v_ws, case p_kind when 'self' then 'athlete' else 'guardian' end) returning id into v_m;
  update accounts set active_membership_id = v_m where id = v_acc;
  perform app.audit('create', 'account', v_acc);
  return v_acc;
end $$;

create or replace function public.invite(p_purpose text, p_contact text, p_note text, p_athlete text default null) returns text
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_id text; v_contact text := app.phone(p_contact);
begin
  perform app.require(m.role in ('admin','staff','coach','clinician','lab_admin','tester','coordinator'), 'Only organisations send invitations');
  perform app.require(p_purpose in ('claim_passport','affiliation','study','staff'), 'Use request_access for access');
  perform app.require(v_contact ~ '^\+[1-9][0-9]{7,14}$', 'Enter the full mobile number');
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, athlete_id, note)
  values (p_purpose, m.account_id, m.workspace_id, v_contact, (select id from accounts where phone = v_contact), p_athlete, p_note) returning id into v_id;
  perform app.audit('invite', 'invitation', v_id, null, p_purpose);
  return v_id;
end $$;

create or replace function app.add_staff(p_phone text, p_workspace text, p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare v_acc text; v_id text;
begin
  select id into v_acc from accounts where phone = app.phone(p_phone);
  if v_acc is null then raise exception 'No account with phone %: ask them to sign in once first', app.phone(p_phone); end if;
  insert into memberships (account_id, workspace_id, role) values (v_acc, p_workspace, p_role) returning id into v_id;
  return v_id;
end $$;
