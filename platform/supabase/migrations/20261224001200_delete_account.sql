-- "Delete my account". Apple (guideline 5.1.1(v)) and Google (User Data policy) want it inside the app, done by the
-- person themselves, and a real deletion. It happens at once:
--   gone:  the account and its phone sign-in, its own space, phones, notifications, shares and invitations, and every
--          passport only this person controls, with all its results, notes, bookings and shares;
--   stays: what the person wrote in someone else's passport or in an organisation's file, signed "Deleted account".
-- my_deletion_plan() tells the person exactly that before they confirm. Same rules as web/src/data/deletion.ts.

insert into public.accounts (id, name, phone) values ('acc_deleted', 'Deleted account', 'deleted');
insert into public.workspaces (id, kind, name, name_ar) values ('ws_deleted', 'personal', 'Deleted account', 'حساب محذوف');
drop policy accounts_read on public.accounts;
create policy accounts_read on public.accounts for select to authenticated using (id = 'acc_deleted' or id in (select app.visible_accounts()));
drop policy workspaces_read on public.workspaces;
create policy workspaces_read on public.workspaces for select to authenticated
  using (kind <> 'personal' or id = 'ws_deleted' or id in (select app.visible_personal_workspaces()));

-- Passports that nobody else controls: they go with the account.
create or replace function app.only_controls(p_account text) returns setof text
language sql stable security definer set search_path = public as $$
  select distinct a.athlete_id from authorities a where a.controller_account_id = p_account and app.controls(a.athlete_id, p_account)
    and not exists (select 1 from authorities o where o.athlete_id = a.athlete_id and o.controller_account_id <> p_account and app.controls(o.athlete_id, o.controller_account_id))
$$;
-- The person's own space, and the practice of a coach or physio who works alone. Clubs, schools, centres and labs stay.
create or replace function app.own_workspaces(p_account text) returns setof text
language sql stable security definer set search_path = public as $$
  select distinct w.id from memberships m join workspaces w on w.id = m.workspace_id
  where m.account_id = p_account and m.status = 'active' and w.kind in ('personal','coach','physio')
    and not exists (select 1 from memberships o where o.workspace_id = w.id and o.account_id <> p_account and o.status = 'active')
$$;
-- Organisations where the person is the only administrator (head office, for the lab).
create or replace function app.only_admin_of(p_account text) returns setof text
language sql stable security definer set search_path = public as $$
  select distinct m.workspace_id from memberships m join workspaces w on w.id = m.workspace_id
  where m.account_id = p_account and m.status = 'active' and m.role in ('admin','coordinator','lab_admin') and w.id not in (select app.own_workspaces(p_account))
    and not exists (select 1 from memberships o where o.workspace_id = m.workspace_id and o.role = m.role and o.account_id <> p_account and o.status = 'active')
$$;
-- Private notes that go: not yet published, not a lab result, and not in a patient file that stays with a clinic.
create or replace function app.own_notes(p_account text) returns setof text
language sql stable security definer set search_path = public as $$
  select r.id from records r where r.author_account_id = p_account and r.visibility = 'private' and r.source <> 'lab'
    and r.athlete_id not in (select app.only_controls(p_account))
    and (r.episode_id is null or r.workspace_id in (select app.own_workspaces(p_account)))
$$;

create or replace function public.my_deletion_plan() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'headOffice', exists (select 1 from app.only_admin_of(app.uid()) x join workspaces w on w.id = x where w.kind = 'lab'),
    'passports', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || a.last_name,
        'records', (select count(*) from records r where r.athlete_id = a.id and (r.visibility = 'published' or r.author_account_id = app.uid()))) order by a.code), '[]')
      from athletes a where a.id in (select app.only_controls(app.uid()))),
    'kept', (select coalesce(jsonb_agg(a.first_name || ' ' || a.last_name order by a.code), '[]') from athletes a
      where a.id in (select app.my_athletes()) and a.id not in (select app.only_controls(app.uid()))),
    'bookings', (select count(*) from bookings b join slots s on s.id = b.slot_id
      where b.athlete_id in (select app.only_controls(app.uid())) and b.status in ('requested','confirmed') and s.start > now()),
    'shares', (select count(*) from grants g where app.grant_live(g) and g.athlete_id in (select app.only_controls(app.uid()))),
    'access', (select count(distinct g.athlete_id) from grants g where app.grant_live(g) and g.recipient_account_id = app.uid()),
    'notes', (select count(*) from app.own_notes(app.uid())),
    'signed', (select count(*) from records r where r.author_account_id = app.uid() and r.athlete_id not in (select app.only_controls(app.uid()))
      and r.id not in (select app.own_notes(app.uid()))),
    'practices', (select coalesce(jsonb_agg(w.name order by w.name), '[]') from workspaces w where w.kind <> 'personal' and w.id in (select app.own_workspaces(app.uid()))),
    'noAdmin', (select coalesce(jsonb_agg(w.name order by w.name), '[]') from workspaces w where w.kind <> 'lab' and w.id in (select app.only_admin_of(app.uid()))))
$$;

-- Everything about one athlete. A new table that points at athletes has to be added here (the delete fails until it is).
create or replace function app.erase_athlete(p_athlete text) returns void language plpgsql security definer set search_path = public as $$
declare v_name text := app.athlete_name(p_athlete);
begin
  -- Their places in the coming sessions are free again.
  update slots s set booked = greatest(0, s.booked - b.n)
  from (select slot_id, count(*)::int as n from bookings where athlete_id = p_athlete and status in ('requested','confirmed') group by 1) b
  where b.slot_id = s.id and s.start > now();
  update testing_days set participants = array_remove(participants, p_athlete) where p_athlete = any(participants);
  update accounts set active_athlete_id = null where active_athlete_id = p_athlete;
  -- Research keeps only coded numbers: the link to the person goes, and nothing more is collected.
  update enrollments set status = 'withdrawn' where status in ('invited','enrolled') and id in (select enrollment_id from identity_links where athlete_id = p_athlete);
  delete from identity_links where athlete_id = p_athlete;
  -- News about them, also on other people's screens ("... approved your request").
  delete from notifications where athlete_id = p_athlete
    or (position(v_name in text) > 0 and from_account_id in (select controller_account_id from authorities where athlete_id = p_athlete));
  delete from content_reports where athlete_id = p_athlete;
  delete from whatsapp_messages where athlete_id = p_athlete;
  delete from report_files where athlete_id = p_athlete;
  delete from bookings where athlete_id = p_athlete;
  delete from invitations where athlete_id = p_athlete or grant_id in (select id from grants where athlete_id = p_athlete);
  delete from records where athlete_id = p_athlete;
  delete from grants where athlete_id = p_athlete;
  delete from episodes where athlete_id = p_athlete;
  delete from affiliations where athlete_id = p_athlete;
  delete from consents where subject_athlete_id = p_athlete;
  delete from audit where athlete_id = p_athlete;
  delete from authorities where athlete_id = p_athlete;
  delete from athletes where id = p_athlete;
end $$;

create or replace function app.erase_workspace(p_ws text) returns void language plpgsql security definer set search_path = public as $$
begin
  update records set workspace_id = 'ws_deleted' where workspace_id = p_ws;
  update episodes set workspace_id = 'ws_deleted' where workspace_id = p_ws;
  update invitations set from_workspace_id = 'ws_deleted' where from_workspace_id = p_ws and purpose = 'grant_offer';
  delete from invitations where from_workspace_id = p_ws or grant_id in (select id from grants where recipient_workspace_id = p_ws);
  delete from grants where recipient_workspace_id = p_ws;
  delete from affiliations where workspace_id = p_ws;
  delete from teams where workspace_id = p_ws;
  update slots set testing_day_id = null where testing_day_id in (select id from testing_days where workspace_id = p_ws);
  delete from testing_days where workspace_id = p_ws;
  update audit set workspace_id = null where workspace_id = p_ws;
  update whatsapp_messages set workspace_id = null where workspace_id = p_ws;
  update accounts set active_membership_id = null where active_membership_id in (select id from memberships where workspace_id = p_ws);
  delete from memberships where workspace_id = p_ws;
  delete from workspaces where id = p_ws;
end $$;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare v_me text := app.uid(); v_name text := app.account_name(app.uid()); v_phone text := app.my_phone();
  v_own text[]; x text; w record;
begin
  perform app.require(v_me is not null, 'Sign in first');
  perform app.require(not exists (select 1 from app.only_admin_of(v_me) o join workspaces l on l.id = o where l.kind = 'lab'), 'Put someone else in head office first');
  v_own := array(select app.own_workspaces(v_me));
  for w in select l.name, l.name_ar from workspaces l where l.id in (select app.only_admin_of(v_me)) loop
    perform app.notify_head_office(w.name || ' has no administrator any more. The last one deleted their account.', coalesce(w.name_ar, w.name) || ' مابقاش ليها مسؤول. آخر مسؤول مسح حسابه.', null);
  end loop;

  delete from records where id in (select app.own_notes(v_me));
  for x in select app.only_controls(v_me) loop perform app.erase_athlete(x); end loop;

  -- What others shared with this person ends. The athletes are told, without a name.
  for x in select distinct g.athlete_id from grants g where g.recipient_account_id = v_me and app.grant_live(g) loop
    perform app.notify_controllers(x, 'Someone you shared with deleted their account. Their access has ended.', 'حد كنت مشاركه مسح حسابه. صلاحيته انتهت.', '/access');
  end loop;
  delete from invitations where recipient_account_id = v_me or recipient_contact = v_phone or grant_id in (select id from grants where recipient_account_id = v_me);
  delete from grants where recipient_account_id = v_me;

  -- What this person did for others stays, without the name.
  update invitations set status = 'revoked' where from_account_id = v_me and purpose = 'staff' and status = 'pending';
  update invitations set from_account_id = 'acc_deleted' where from_account_id = v_me;
  update records set author_account_id = 'acc_deleted' where author_account_id = v_me;
  update episodes set clinician_account_id = 'acc_deleted', status = 'closed', closed_at = coalesce(closed_at, current_date) where clinician_account_id = v_me;
  update grants set approved_by = 'acc_deleted' where approved_by = v_me;
  update bookings set booked_by = 'acc_deleted' where booked_by = v_me;
  update consents set given_by = 'acc_deleted' where given_by = v_me;
  update teams set coach_account_id = null where coach_account_id = v_me;
  update schedule_blocks set created_by = 'acc_deleted' where created_by = v_me;
  update schedule_managers set given_by = 'acc_deleted' where given_by = v_me;
  update whatsapp_messages set created_by = 'acc_deleted' where created_by = v_me;
  update report_files set created_by = 'acc_deleted' where created_by = v_me;
  update content_reports set reporter_account_id = 'acc_deleted' where reporter_account_id = v_me;
  update content_reports set reported_account_id = 'acc_deleted' where reported_account_id = v_me;
  delete from audit where target_type = 'account' and target_id = v_me;
  update audit set target_id = 'acc_deleted' || substr(target_id, length(v_me) + 1) where starts_with(target_id, v_me || '/');
  update audit set actor_account_id = 'acc_deleted' where actor_account_id = v_me;

  -- The person.
  delete from notifications where account_id = v_me or (from_account_id = v_me and position(v_name in text) > 0);
  update notifications set from_account_id = null where from_account_id = v_me;
  delete from account_blocks where v_me in (account_id, blocked_account_id);
  delete from push_subscriptions where account_id = v_me;
  delete from schedule_managers where account_id = v_me;
  delete from authorities where controller_account_id = v_me;
  update accounts set active_membership_id = null, active_athlete_id = null where id = v_me;
  foreach x in array v_own loop perform app.erase_workspace(x); end loop;
  delete from memberships where account_id = v_me;
  delete from accounts where id = v_me;
  insert into audit (actor_account_id, action, target_type, target_id) values ('acc_deleted', 'delete', 'account', 'acc_deleted');
  -- The phone sign-in itself. The number can be used for a new account.
  delete from auth.users where id = auth.uid();
end $$;

-- A sign-in that was deleted cannot open a new account with an old token.
create or replace function public.create_account(p_name text, p_kind text, p_locale text default 'ar') returns text
language plpgsql security definer set search_path = public as $$
declare v_auth uuid := auth.uid(); v_acc text; v_ws text; v_m text; v_phone text;
begin
  perform app.require(exists (select 1 from auth.users where id = v_auth), 'Sign in with your phone first');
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

-- 7 -> 0007 and 10000 -> 10000. lpad alone cuts longer numbers, so athlete 10,000 would have got number 1000 again.
create or replace function app.digits(p_n int, p_at_least int) returns text language sql immutable as $$ select lpad(p_n::text, greatest(p_at_least, length(p_n::text)), '0') $$;

-- Accounts are for adults: an athlete is 18 or older, a parent or guardian adds a child of 4 to 17. The app asks the
-- date of birth; the database now checks it too, to the day.
create or replace function public.create_passport(p_first text, p_last text, p_dob date, p_sex text, p_sport text, p_relationship text) returns text
language plpgsql security definer set search_path = public as $$
declare v_n int; v_id text; v_valid date; v_age int := extract(year from age(current_date, p_dob));
begin
  perform app.require(app.my_role() in ('athlete','guardian'), 'Only an athlete or guardian creates a passport');
  perform app.require(p_relationship in ('self','guardian'), 'Unknown relationship');
  perform app.require(case p_relationship when 'self' then v_age >= 18 else v_age between 4 and 17 end, 'A parent or guardian adds athletes of 4 to 17; adults create their own account');
  update counters set value = value + 1 where name = 'athlete_code' returning value - 1 into v_n;
  insert into athletes (code, first_name, last_name, dob, sex, sports) values ('A360-' || app.digits(v_n, 4), p_first, p_last, p_dob, p_sex, array[p_sport]) returning id into v_id;
  if p_relationship = 'guardian' then v_valid := (p_dob + interval '18 years')::date; end if;
  insert into authorities (athlete_id, controller_account_id, relationship, verified_at, valid_until) values (v_id, app.uid(), p_relationship, current_date, v_valid);
  insert into consents (subject_athlete_id, given_by, purpose, version, granted_at) values (v_id, app.uid(), 'data_processing', '1.0', current_date);
  update accounts set active_athlete_id = v_id where id = app.uid();
  perform app.audit('create', 'athlete', v_id, v_id);
  return v_id;
end $$;

-- The author publishes. Lab results waiting from a tester who deleted their account: anyone else in the lab may.
create or replace function app.may_publish(r public.records) returns boolean language sql stable security definer set search_path = public as $$
  select r.author_account_id = app.uid()
    or (r.author_account_id = 'acc_deleted' and r.source = 'lab' and r.workspace_id = app.my_ws() and app.is_lab() and app.my_role() in ('tester','lab_admin'))
$$;
create or replace function public.publish_record(p_record text) returns void language plpgsql security definer set search_path = public as $$
declare r records;
begin
  select * into r from records where id = p_record for update;
  perform app.require(r.id is not null and app.may_publish(r), 'Only the author publishes');
  perform app.require(r.visibility = 'private', 'Already published');
  perform app.require(r.type <> 'clinical_note', 'Private clinical notes are never published; write a summary instead');
  update records set visibility = 'published', published_at = current_date where id = p_record;
  perform app.notify_controllers(r.athlete_id, 'New on your passport: ' || r.title || '.', 'جديد في جوازك: ' || r.title || '.',
    case when r.type = 'test_result' then '/report/' || r.athlete_id else '/passport' end);
  perform app.audit('publish', 'record', p_record, r.athlete_id);
  -- One message is enough when several sessions of the same athlete are published together.
  if r.type = 'test_result' and app.is_lab() and not exists (
    select 1 from whatsapp_messages m where m.kind = 'results' and m.athlete_id = r.athlete_id and m.status <> 'failed' and m.created_at > now() - interval '10 minutes') then
    insert into whatsapp_messages (kind, record_id, athlete_id, created_by, workspace_id) values ('results', r.id, r.athlete_id, app.uid(), app.my_ws());
  end if;
end $$;

revoke all on function public.my_deletion_plan(), public.delete_my_account() from public, anon;
grant execute on function public.my_deletion_plan(), public.delete_my_account() to authenticated;
revoke all on function app.only_controls(text), app.own_workspaces(text), app.only_admin_of(text), app.own_notes(text), app.may_publish(public.records),
  app.erase_athlete(text), app.erase_workspace(text) from public, anon, authenticated;
