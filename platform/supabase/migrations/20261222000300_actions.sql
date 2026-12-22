-- Athlete 360° core platform: every change the apps can make.
-- Each function has the same name as the action in platform/web/src/data/store.tsx,
-- checks who is asking, makes the change, writes the audit log and sends notifications.
-- Functions raise 'not_allowed' when the rules say no; the denial is logged.

create or replace function app.audit(p_action text, p_type text, p_target text, p_athlete text default null,
  p_reason text default null, p_outcome text default 'ok') returns void
language sql security definer set search_path = public as $$
  insert into audit (actor_account_id, workspace_id, action, target_type, target_id, athlete_id, outcome, reason)
  values (coalesce(app.uid(), 'anonymous'), app.my_ws(), p_action, p_type, p_target, p_athlete, p_outcome, p_reason)
$$;

create or replace function app.notify(p_account text, p_text text, p_text_ar text, p_link text default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (account_id, text, text_ar, link) values (p_account, p_text, p_text_ar, p_link)
$$;

create or replace function app.notify_controllers(p_athlete text, p_text text, p_text_ar text, p_link text default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (account_id, text, text_ar, link)
  select controller_account_id, p_text, p_text_ar, p_link from authorities
  where athlete_id = p_athlete and verified_at is not null and revoked_at is null
$$;

create or replace function app.athlete_name(p_athlete text) returns text language sql stable security definer set search_path = public as
$$ select first_name || ' ' || last_name from athletes where id = p_athlete $$;
create or replace function app.account_name(p_account text) returns text language sql stable security definer set search_path = public as
$$ select name from accounts where id = p_account $$;

create or replace function app.next_label(p_athlete text, p_prefix text) returns text language sql volatile security definer set search_path = public as $$
  select p_prefix || (coalesce(max(nullif(regexp_replace(substr(label, length(p_prefix) + 1), '\D', '', 'g'), '')::int), 0) + 1)
  from records where athlete_id = p_athlete and label like p_prefix || '%' and substr(label, length(p_prefix) + 1) ~ '^\d+$'
$$;

create or replace function app.require(p_ok boolean, p_reason text) returns void language plpgsql as $$
begin if not coalesce(p_ok, false) then raise exception 'not_allowed: %', p_reason using errcode = '42501'; end if; end $$;

-- Identity ---------------------------------------------------------------------------

-- First sign-in: make the account for the phone the person verified, with a personal space.
create or replace function public.create_account(p_name text, p_kind text, p_locale text default 'ar') returns text
language plpgsql security definer set search_path = public as $$
declare v_auth uuid := auth.uid(); v_acc text; v_ws text; v_m text; v_phone text;
begin
  perform app.require(v_auth is not null, 'Sign in with your phone first');
  perform app.require(p_kind in ('self','guardian'), 'Unknown account kind');
  perform app.require(length(trim(p_name)) between 2 and 80, 'Enter your name');
  perform app.require(not exists (select 1 from accounts where auth_user_id = v_auth), 'Account already exists');
  select phone into v_phone from auth.users where id = v_auth;
  insert into accounts (auth_user_id, name, phone, locale, verified_at) values (v_auth, trim(p_name), coalesce(v_phone, ''), p_locale, now()) returning id into v_acc;
  insert into workspaces (kind, name) values ('personal', trim(p_name)) returning id into v_ws;
  insert into memberships (account_id, workspace_id, role) values (v_acc, v_ws, case p_kind when 'self' then 'athlete' else 'guardian' end) returning id into v_m;
  update accounts set active_membership_id = v_m where id = v_acc;
  perform app.audit('create', 'account', v_acc);
  return v_acc;
end $$;

create or replace function public.sign_in() returns text language plpgsql security definer set search_path = public as $$
declare v_uid text := app.uid(); v_m text; v_kid text;
begin
  perform app.require(exists (select 1 from accounts where id = v_uid), 'No account for this phone yet');
  select id into v_m from memberships where account_id = v_uid and status = 'active' order by start, id limit 1;
  select athlete_id into v_kid from authorities where controller_account_id = v_uid and verified_at is not null and revoked_at is null order by id limit 1;
  update accounts set active_membership_id = v_m, active_athlete_id = v_kid where id = v_uid;
  perform app.audit('sign_in', 'account', v_uid);
  return v_m;
end $$;

-- On switch, the app clears the previous view and reloads; the database rechecks everything.
create or replace function public.switch_membership(p_membership text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require(exists (select 1 from memberships where id = p_membership and account_id = app.uid() and status = 'active'), 'Not your active role');
  update accounts set active_membership_id = p_membership where id = app.uid();
end $$;

create or replace function public.set_active_athlete(p_athlete text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.controls(p_athlete), 'You do not control this passport');
  update accounts set active_athlete_id = p_athlete where id = app.uid();
end $$;

create or replace function public.create_passport(p_first text, p_last text, p_dob date, p_sex text, p_sport text, p_relationship text) returns text
language plpgsql security definer set search_path = public as $$
declare v_n int; v_id text; v_valid date;
begin
  perform app.require(app.my_role() in ('athlete','guardian'), 'Only an athlete or guardian creates a passport');
  perform app.require(p_relationship in ('self','guardian'), 'Unknown relationship');
  update counters set value = value + 1 where name = 'athlete_code' returning value - 1 into v_n;
  insert into athletes (code, first_name, last_name, dob, sex, sports) values ('A360-' || lpad(v_n::text, 4, '0'), p_first, p_last, p_dob, p_sex, array[p_sport]) returning id into v_id;
  if p_relationship = 'guardian' then v_valid := (p_dob + interval '18 years')::date; end if;
  insert into authorities (athlete_id, controller_account_id, relationship, verified_at, valid_until) values (v_id, app.uid(), p_relationship, current_date, v_valid);
  insert into consents (subject_athlete_id, given_by, purpose, version, granted_at) values (v_id, app.uid(), 'data_processing', '1.0', current_date);
  update accounts set active_athlete_id = v_id where id = app.uid();
  perform app.audit('create', 'athlete', v_id, v_id);
  return v_id;
end $$;

-- Grants and invitations -------------------------------------------------------------------
create or replace function public.approve_request(p_grant text, p_item_ids text[], p_expiry date, p_actions text[]) returns void
language plpgsql security definer set search_path = public as $$
declare g grants;
begin
  select * into g from grants where id = p_grant;
  perform app.require(g.id is not null and app.acting_owner(g.athlete_id), 'Only the athlete or guardian approves');
  perform app.require(g.status = 'pending', 'This request is no longer pending');
  -- Only items that belong to this athlete and are published can be shared.
  perform app.require(not exists (select 1 from unnest(p_item_ids) i where not exists (
    select 1 from records r where r.id = i and r.athlete_id = g.athlete_id and r.visibility = 'published')), 'Items must be this athlete''s published records');
  update grants set status = 'active', item_ids = p_item_ids, expiry = p_expiry, actions = p_actions, approved_by = app.uid(), start = current_date where id = p_grant;
  update invitations set status = 'accepted', used_at = now() where grant_id = p_grant and status = 'pending';
  perform app.notify(g.recipient_account_id, app.athlete_name(g.athlete_id) || ' approved your request (' || coalesce(array_length(p_item_ids, 1), 0) || ' items until ' || p_expiry || ').',
    app.athlete_name(g.athlete_id) || ' وافق على طلبك (' || coalesce(array_length(p_item_ids, 1), 0) || ' عناصر حتى ' || p_expiry || ').');
  perform app.audit('approve', 'grant', p_grant, g.athlete_id);
end $$;

create or replace function public.decline_request(p_grant text) returns void language plpgsql security definer set search_path = public as $$
declare g grants;
begin
  select * into g from grants where id = p_grant;
  perform app.require(g.id is not null and app.acting_owner(g.athlete_id), 'Only the athlete or guardian declines');
  update grants set status = 'declined' where id = p_grant;
  update invitations set status = 'declined', used_at = now() where grant_id = p_grant;
  perform app.notify(g.recipient_account_id, app.athlete_name(g.athlete_id) || ' declined your request.', app.athlete_name(g.athlete_id) || ' رفض طلبك.');
  perform app.audit('decline', 'grant', p_grant, g.athlete_id);
end $$;

create or replace function public.offer_grant(p_athlete text, p_recipient_account text, p_recipient_ws text, p_role text,
  p_item_ids text[], p_actions text[], p_expiry date, p_purpose text) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text; v_phone text;
begin
  perform app.require(app.acting_owner(p_athlete), 'Only the athlete or guardian shares');
  perform app.require(exists (select 1 from memberships where account_id = p_recipient_account and workspace_id = p_recipient_ws and role = p_role and status = 'active'), 'Recipient does not hold that role there');
  perform app.require(not exists (select 1 from unnest(p_item_ids) i where not exists (
    select 1 from records r where r.id = i and r.athlete_id = p_athlete and r.visibility = 'published')), 'Items must be this athlete''s published records');
  insert into grants (athlete_id, recipient_account_id, recipient_workspace_id, role, purpose, item_ids, actions, expiry, approved_by, status)
  values (p_athlete, p_recipient_account, p_recipient_ws, p_role, p_purpose, p_item_ids, p_actions, p_expiry, app.uid(), 'pending') returning id into v_id;
  select phone into v_phone from accounts where id = p_recipient_account;
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, athlete_id, grant_id)
  values ('grant_offer', app.uid(), app.my_ws(), v_phone, p_recipient_account, p_athlete, v_id);
  perform app.notify(p_recipient_account, app.athlete_name(p_athlete) || ' wants to share ' || coalesce(array_length(p_item_ids, 1), 0) || ' items with you.',
    app.athlete_name(p_athlete) || ' عايز يشاركك ' || coalesce(array_length(p_item_ids, 1), 0) || ' عناصر.');
  perform app.audit('invite', 'grant', v_id, p_athlete, 'Offer sent; pending until the recipient accepts');
  return v_id;
end $$;

create or replace function public.accept_offer(p_grant text) returns void language plpgsql security definer set search_path = public as $$
declare g grants;
begin
  select * into g from grants where id = p_grant;
  perform app.require(g.id is not null and g.recipient_account_id = app.uid() and g.status = 'pending', 'Not an offer to you');
  update grants set status = 'active' where id = p_grant;
  update invitations set status = 'accepted', used_at = now() where grant_id = p_grant;
  perform app.notify_controllers(g.athlete_id, app.account_name(app.uid()) || ' accepted your shared items.', app.account_name(app.uid()) || ' قبل العناصر اللي شاركتها.');
  perform app.audit('accept', 'grant', p_grant, g.athlete_id);
end $$;

create or replace function public.revoke_grant(p_grant text) returns void language plpgsql security definer set search_path = public as $$
declare g grants;
begin
  select * into g from grants where id = p_grant;
  perform app.require(g.id is not null and app.acting_owner(g.athlete_id), 'Only the athlete or guardian revokes');
  update grants set status = 'revoked', revoked_at = now() where id = p_grant;
  update invitations set status = 'revoked' where grant_id = p_grant and status = 'pending';
  perform app.notify(g.recipient_account_id, 'Access to ' || app.athlete_name(g.athlete_id) || '''s passport has ended.', 'انتهت صلاحية الوصول لجواز ' || app.athlete_name(g.athlete_id) || '.');
  perform app.audit('revoke', 'grant', p_grant, g.athlete_id);
end $$;

create or replace function public.request_access(p_athlete text, p_types text[], p_actions text[], p_purpose text, p_weeks int, p_note text) returns text
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_id text;
begin
  perform app.require(m.role in ('coach','clinician','admin','staff'), 'Only professionals request access');
  perform app.require(app.can_see_athlete(p_athlete), 'You can only ask athletes you are connected to');
  perform app.require(p_weeks between 1 and 52, 'Choose 1 to 52 weeks');
  insert into grants (athlete_id, recipient_account_id, recipient_workspace_id, role, purpose, item_ids, requested_types, actions, expiry, status)
  values (p_athlete, m.account_id, m.workspace_id, m.role, p_purpose, '{}', p_types, p_actions, current_date + p_weeks * 7, 'pending') returning id into v_id;
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, athlete_id, grant_id, note)
  select 'access_request', m.account_id, m.workspace_id, a.phone, a.id, p_athlete, v_id, p_note
  from authorities au join accounts a on a.id = au.controller_account_id
  where au.athlete_id = p_athlete and au.verified_at is not null and au.revoked_at is null;
  perform app.notify_controllers(p_athlete, app.account_name(m.account_id) || ' asked for access to your passport.', app.account_name(m.account_id) || ' طلب صلاحية على جوازك.', '/inbox');
  perform app.audit('invite', 'grant', v_id, p_athlete, 'Access request');
  return v_id;
end $$;

create or replace function public.invite(p_purpose text, p_contact text, p_note text, p_athlete text default null) returns text
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_id text;
begin
  perform app.require(m.role in ('admin','staff','coach','clinician','lab_admin','tester','coordinator'), 'Only organisations send invitations');
  perform app.require(p_purpose in ('claim_passport','affiliation','study','staff'), 'Use request_access for access');
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, athlete_id, note)
  values (p_purpose, m.account_id, m.workspace_id, p_contact, (select id from accounts where phone = p_contact), p_athlete, p_note) returning id into v_id;
  perform app.audit('invite', 'invitation', v_id, null, p_purpose);
  return v_id;
end $$;

create or replace function public.respond_affiliation(p_invitation text, p_accept boolean, p_share_summary boolean) returns void
language plpgsql security definer set search_path = public as $$
declare i invitations; v_td testing_days;
begin
  select * into i from invitations where id = p_invitation;
  perform app.require(i.id is not null and i.athlete_id is not null and app.acting_owner(i.athlete_id), 'Only the athlete or guardian answers');
  perform app.require(i.status = 'pending' and i.expires_at > now(), 'This invitation is no longer open');
  update invitations set status = case when p_accept then 'accepted' else 'declined' end, used_at = now() where id = p_invitation;
  update affiliations set status = case when p_accept then 'accepted' else 'declined' end
   where athlete_id = i.athlete_id and workspace_id = i.from_workspace_id and status = 'pending';
  if i.grant_id is not null then
    if p_accept and p_share_summary then
      update grants set status = 'active', approved_by = app.uid(), actions = '{read,read_new_tests}', start = current_date where id = i.grant_id;
    else update grants set status = 'declined' where id = i.grant_id; end if;
  end if;
  if p_accept then
    update testing_days set participants = array_append(participants, i.athlete_id)
     where id = (select id from testing_days where workspace_id = i.from_workspace_id and status = 'planned' order by date limit 1)
       and not (i.athlete_id = any(participants));
  end if;
  perform app.notify(i.from_account_id, app.athlete_name(i.athlete_id) || ': invitation ' || case when p_accept then 'accepted' else 'declined' end || '.',
    app.athlete_name(i.athlete_id) || ': الدعوة ' || case when p_accept then 'اتقبلت' else 'اترفضت' end || '.');
  perform app.audit(case when p_accept then 'accept' else 'decline' end, 'invitation', p_invitation, i.athlete_id);
end $$;

-- Bookings -----------------------------------------------------------------------------------
create or replace function public.book(p_athlete text, p_slot text, p_package text, p_safety boolean) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text; v_ok int;
begin
  perform app.require(app.acting_owner(p_athlete) or app.is_lab(), 'Only the athlete, guardian or lab books');
  perform app.require(p_safety, 'Complete the safety check first');
  update slots set booked = booked + 1 where id = p_slot and booked < capacity and start > now();
  get diagnostics v_ok = row_count;
  perform app.require(v_ok = 1, 'This time is full or has passed');
  insert into bookings (athlete_id, booked_by, slot_id, package_id, status, safety_check_done)
  values (p_athlete, app.uid(), p_slot, p_package, 'confirmed', p_safety) returning id into v_id;
  perform app.audit('create', 'booking', v_id, p_athlete);
  return v_id;
end $$;

create or replace function public.cancel_booking(p_booking text) returns void language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  perform app.require(b.id is not null and (app.acting_owner(b.athlete_id) or b.booked_by = app.uid() or app.is_lab()), 'Not your booking');
  perform app.require(b.status in ('requested','confirmed'), 'This booking cannot be cancelled now');
  update bookings set status = 'cancelled' where id = p_booking;
  update slots set booked = greatest(0, booked - 1) where id = b.slot_id;
  perform app.audit('update', 'booking', p_booking, b.athlete_id, 'Cancelled');
end $$;

create or replace function public.check_in(p_booking text) returns void language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  perform app.require(app.is_lab(), 'Only lab staff check people in');
  select * into b from bookings where id = p_booking;
  perform app.require(b.id is not null and b.status = 'confirmed', 'Booking not found or not confirmed');
  update bookings set status = 'checked_in' where id = p_booking;
  perform app.audit('check_in', 'booking', p_booking, b.athlete_id);
end $$;

-- Records --------------------------------------------------------------------------------------
create or replace function public.add_record(p_athlete text, p_type text, p_title text, p_text text default null,
  p_values jsonb default null, p_episode text default null, p_date date default current_date, p_sport text default null) returns text
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_owner boolean; v_need text; v_lab boolean; v_id text; v_vis text; v_src text; v_prefix text;
begin
  perform app.require(m.id is not null, 'Not signed in');
  v_owner := app.acting_owner(p_athlete);
  v_need := case p_type when 'goal' then 'write_goal' when 'training_note' then 'write_training_note' when 'progress_update' then 'write_training_note'
    when 'clinical_note' then 'write_episode' when 'assessment' then 'write_episode' when 'summary' then 'write_episode' end;
  v_lab := m.role in ('tester','lab_admin') and app.is_lab() and p_type in ('test_result','report');
  if not (v_lab or (v_owner and p_type in ('goal','progress_update')) or (v_need is not null and app.can_do(p_athlete, v_need) is not null)) then
    perform app.audit('deny', 'record', p_type, p_athlete, 'No grant for this action', 'denied');
    return null;  -- the denial is logged; the app shows "Not allowed"
  end if;
  -- Clinical writing goes into the episode named by the clinician's grant.
  if v_need = 'write_episode' then
    perform app.require(p_episode is not null and exists (select 1 from episodes e where e.id = p_episode and e.athlete_id = p_athlete
      and e.workspace_id = m.workspace_id and e.status = 'open'), 'Clinical notes go into an open episode of your practice');
  end if;
  v_prefix := case p_type when 'test_result' then 'T' when 'report' then 'R' when 'goal' then 'G' when 'training_note' then 'N'
    when 'progress_update' then 'U' when 'clinical_note' then 'N' when 'assessment' then 'A' when 'summary' then 'S' end;
  v_vis := case when p_type in ('goal','progress_update') then 'published' else 'private' end;
  v_src := case when v_owner then 'self' when v_lab then 'lab' else 'professional' end;
  insert into records (label, athlete_id, type, title, episode_id, author_account_id, workspace_id, visibility, date, published_at, sport, "values", text, source)
  values (app.next_label(p_athlete, v_prefix), p_athlete, p_type, p_title, p_episode, m.account_id, m.workspace_id, v_vis, p_date,
          case when v_vis = 'published' then current_date end, p_sport, p_values, p_text, v_src) returning id into v_id;
  perform app.audit('create', 'record', v_id, p_athlete);
  if v_vis = 'published' and not v_owner then
    perform app.notify_controllers(p_athlete, app.account_name(m.account_id) || ' added "' || p_title || '".', app.account_name(m.account_id) || ' أضاف "' || p_title || '".', '/passport');
  end if;
  return v_id;
end $$;

create or replace function public.publish_record(p_record text) returns void language plpgsql security definer set search_path = public as $$
declare r records;
begin
  select * into r from records where id = p_record;
  perform app.require(r.id is not null and r.author_account_id = app.uid(), 'Only the author publishes');
  perform app.require(r.visibility = 'private', 'Already published');
  perform app.require(r.type <> 'clinical_note', 'Private clinical notes are never published; write a summary instead');
  update records set visibility = 'published', published_at = current_date where id = p_record;
  perform app.notify_controllers(r.athlete_id, 'New on your passport: ' || r.title || '.', 'جديد في جوازك: ' || r.title || '.', '/passport');
  perform app.audit('publish', 'record', p_record, r.athlete_id);
end $$;

create or replace function public.open_episode(p_athlete text, p_title text) returns text language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_id text; v_n int;
begin
  perform app.require(m.role = 'clinician' and app.can_do(p_athlete, 'write_episode') is not null, 'A clinical grant is needed first');
  select count(*) into v_n from episodes where athlete_id = p_athlete;
  insert into episodes (label, athlete_id, workspace_id, clinician_account_id, title) values ('E' || (v_n + 1), p_athlete, m.workspace_id, m.account_id, p_title) returning id into v_id;
  -- The clinical grant now names this episode.
  update grants set episode_id = v_id where id = app.can_do(p_athlete, 'write_episode') and episode_id is null;
  perform app.audit('create', 'episode', v_id, p_athlete);
  return v_id;
end $$;

create or replace function public.close_episode(p_episode text, p_end_grant boolean) returns void language plpgsql security definer set search_path = public as $$
declare e episodes;
begin
  select * into e from episodes where id = p_episode;
  perform app.require(e.id is not null and e.clinician_account_id = app.uid(), 'Only the treating clinician closes the episode');
  update episodes set status = 'closed', closed_at = current_date where id = p_episode;
  if p_end_grant then update grants set status = 'revoked', revoked_at = now() where episode_id = p_episode and status = 'active'; end if;
  perform app.audit('update', 'episode', p_episode, e.athlete_id, case when p_end_grant then 'Closed and clinical grant ended' else 'Closed' end);
end $$;

-- Import: rows already mapped to metrics (the import-results function or the lab screen maps
-- the device's columns first). One private draft test session per athlete and date;
-- the tester checks and publishes it.
create or replace function public.import_results(p_rows jsonb, p_file text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_unmatched text[] := '{}'; v_created int := 0; g record; v_ath athletes; v_vals jsonb;
begin
  perform app.require(m.role in ('tester','lab_admin') and app.is_lab(), 'Only lab staff import results');
  perform app.require(jsonb_typeof(p_rows) = 'array', 'Rows must be a list');
  select coalesce(array_agg(distinct x->>'code'), '{}') into v_unmatched from jsonb_array_elements(p_rows) x
    where not exists (select 1 from athletes a where a.code = x->>'code');
  for g in select x->>'code' as code, (x->>'date')::date as d, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('metric', x->>'metric', 'value', (x->>'value')::numeric, 'side', x->>'side'))) as vals,
                  max(x->>'device') as device
           from jsonb_array_elements(p_rows) x where exists (select 1 from athletes a where a.code = x->>'code')
           group by 1, 2 order by 2 loop
    select * into v_ath from athletes where code = g.code;
    insert into records (label, athlete_id, type, title, author_account_id, workspace_id, visibility, date, sport, "values", source, device)
    values (app.next_label(v_ath.id, 'T'), v_ath.id, 'test_result', 'Assessment', m.account_id, m.workspace_id, 'private', g.d, v_ath.sports[1], g.vals, 'lab', coalesce(g.device, 'TecnoBody'));
    v_created := v_created + 1;
  end loop;
  perform app.audit('import', 'file', p_file, null, jsonb_array_length(p_rows) || ' rows, ' || v_created || ' sessions, ' || coalesce(array_length(v_unmatched, 1), 0) || ' unmatched');
  return jsonb_build_object('created', v_created, 'unmatched', to_jsonb(v_unmatched));
end $$;

-- Organisations ---------------------------------------------------------------------------------
create or replace function app.require_org_admin() returns memberships language plpgsql stable security definer set search_path = public as $$
declare m memberships := app.me();
begin
  perform app.require(m.role in ('admin','staff','lab_admin','coordinator'), 'Only organisation admins and staff do this');
  return m;
end $$;

create or replace function public.add_team(p_name text, p_sport text, p_age_group text default null, p_season text default null, p_coach text default null) returns text
language plpgsql security definer set search_path = public as $$
declare m memberships := app.require_org_admin(); v_id text;
begin
  perform app.require(p_coach is null or exists (select 1 from memberships where account_id = p_coach and workspace_id = m.workspace_id and role = 'coach' and status = 'active'), 'Coach must be on your staff');
  insert into teams (workspace_id, name, sport, age_group, season, coach_account_id) values (m.workspace_id, p_name, p_sport, p_age_group, p_season, p_coach) returning id into v_id;
  perform app.audit('create', 'team', v_id);
  return v_id;
end $$;

create or replace function public.move_athlete(p_athlete text, p_to_team text) returns void language plpgsql security definer set search_path = public as $$
declare m memberships := app.require_org_admin(); af affiliations; v_from_coach text;
begin
  select * into af from affiliations where athlete_id = p_athlete and workspace_id = m.workspace_id and status = 'accepted';
  perform app.require(af.id is not null, 'Athlete is not in your organisation');
  perform app.require(exists (select 1 from teams where id = p_to_team and workspace_id = m.workspace_id), 'Team is not in your organisation');
  select coach_account_id into v_from_coach from teams where id = af.team_id;
  update affiliations set team_id = p_to_team where id = af.id;
  -- Old team permissions end; the new coach must request their own.
  if v_from_coach is not null then
    update grants set status = 'revoked', revoked_at = now()
     where athlete_id = p_athlete and recipient_account_id = v_from_coach and recipient_workspace_id = m.workspace_id and status = 'active';
  end if;
  perform app.audit('update', 'affiliation', af.id, p_athlete, 'Moved squad; old team grants ended');
end $$;

create or replace function public.end_staff(p_membership text) returns void language plpgsql security definer set search_path = public as $$
declare m memberships := app.me();
begin
  perform app.require(m.role in ('admin','lab_admin','coordinator'), 'Only admins end staff access');
  perform app.require(exists (select 1 from memberships where id = p_membership and workspace_id = m.workspace_id and id <> m.id), 'Not your staff');
  update memberships set status = 'ended', "end" = current_date where id = p_membership;
  -- Their grants in this workspace stop working at once (grants are tied to person AND workspace).
  update accounts set active_membership_id = null where active_membership_id = p_membership;
  perform app.audit('update', 'membership', p_membership, null, 'Staff access ended');
end $$;

create or replace function public.set_testing_day_participants(p_day text, p_ids text[]) returns void language plpgsql security definer set search_path = public as $$
declare m memberships := app.me();
begin
  perform app.require(exists (select 1 from testing_days where id = p_day and (workspace_id = m.workspace_id or app.is_lab())), 'Not your testing day');
  perform app.require(m.role in ('admin','staff','lab_admin','coach','tester'), 'Not allowed');
  update testing_days set participants = p_ids where id = p_day;
  perform app.audit('update', 'testing_day', p_day);
end $$;

-- Research ------------------------------------------------------------------------------------------
create or replace function app.study_member(p_study text, p_roles text[]) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from studies s where s.id = p_study and s.workspace_id = app.my_ws()) and app.my_role() = any(p_roles)
$$;

create or replace function public.record_observation(p_enrollment text, p_visit int, p_metric text, p_value numeric) returns void
language plpgsql security definer set search_path = public as $$
declare e enrollments; s studies;
begin
  select * into e from enrollments where id = p_enrollment;
  select * into s from studies where id = e.study_id;
  perform app.require(app.study_member(s.id, '{researcher,coordinator}'), 'Not on this study');
  perform app.require(e.status = 'enrolled', 'No new collection for this participant');
  perform app.require(p_metric = any(s.variables), 'Only approved variables can be collected');
  perform app.require(s.status in ('approved','collecting') and current_date between s.approval_from and s.approval_to, 'Study is not open for collection');
  insert into observations (enrollment_id, visit, metric, value) values (p_enrollment, p_visit, p_metric, p_value)
  on conflict (enrollment_id, visit, metric) do update set value = excluded.value;
end $$;

create or replace function public.request_export(p_study text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.study_member(p_study, '{researcher,coordinator}'), 'Not on this study');
  perform app.audit('export', 'study', p_study, null, 'Coded dataset export requested; awaiting release review');
end $$;

create or replace function public.withdraw_participant(p_enrollment text) returns void language plpgsql security definer set search_path = public as $$
declare e enrollments;
begin
  select * into e from enrollments where id = p_enrollment;
  perform app.require(app.study_member(e.study_id, '{coordinator}'), 'Only the coordinator records a withdrawal');
  update enrollments set status = 'withdrawn' where id = p_enrollment;
  perform app.audit('update', 'enrollment', p_enrollment, null, 'Withdrawn; no new collection');
end $$;

create or replace function public.set_study_status(p_study text, p_status text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.study_member(p_study, '{coordinator}'), 'Only the coordinator changes study status');
  perform app.require(p_status in ('approved','closed','under_review'), 'Unknown status');
  update studies set status = p_status where id = p_study;
  perform app.audit('update', 'study', p_study, null, p_status);
end $$;

-- Consent, notifications, logging --------------------------------------------------------------------
create or replace function public.set_consent(p_athlete text, p_purpose text, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.acting_owner(p_athlete), 'Only the athlete or guardian changes consent');
  insert into consents (subject_athlete_id, given_by, purpose, version, granted_at, withdrawn_at)
  values (p_athlete, app.uid(), p_purpose, '1.0', case when p_on then current_date end, case when not p_on then current_date end)
  on conflict (subject_athlete_id, purpose) do update set
    granted_at = case when p_on then current_date else consents.granted_at end,
    withdrawn_at = case when p_on then null else current_date end;
  perform app.audit('update', 'consent', p_purpose, p_athlete, case when p_on then 'Given' else 'Withdrawn' end);
end $$;

create or replace function public.mark_read() returns void language sql security definer set search_path = public as
$$ update notifications set read = true where account_id = app.uid() and not read $$;

-- The apps log views, downloads and refusals they show. Only safe actions can be logged this way.
create or replace function public.log_event(p_action text, p_type text, p_target text, p_athlete text default null,
  p_reason text default null, p_outcome text default 'ok') returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.uid() is not null, 'Not signed in');
  perform app.require(p_action in ('view','download','export','deny'), 'This action is logged by the database itself');
  perform app.audit(p_action, p_type, p_target, p_athlete, p_reason, p_outcome);
end $$;

-- Lab: register the generated PDF of a report (the file is uploaded by the report service).
create or replace function public.register_report_file(p_athlete text, p_record text, p_path text, p_lang text) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  perform app.require(app.is_lab() or app.acting_owner(p_athlete), 'Not allowed');
  insert into report_files (athlete_id, record_id, path, lang, created_by) values (p_athlete, p_record, p_path, p_lang, app.uid()) returning id into v_id;
  perform app.audit('download', 'report', coalesce(p_record, p_athlete), p_athlete, 'PDF generated');
  return v_id;
end $$;

-- Only signed-in people may call these; nobody calls the internal app.* writers directly.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
revoke execute on function app.audit(text,text,text,text,text,text), app.notify(text,text,text,text), app.notify_controllers(text,text,text,text),
  app.next_label(text,text) from authenticated, public;
