-- Security check against 14 common app attacks (24 Dec 2026). Each hole below was reproduced on a local
-- copy first; the attacks are now tests at the end of tests/02_access_rules.sql.

-- 1. Someone else's data.
-- Only an offer that the athlete or guardian made can be accepted. A request that a coach or clinician
-- sent waits for the owner: before this, the person asking could approve their own request.
create or replace function public.accept_offer(p_grant text) returns void language plpgsql security definer set search_path = public
AS $$
declare g grants;
begin
  select * into g from grants where id = p_grant;
  perform app.require(g.id is not null and g.recipient_account_id = app.uid() and g.status = 'pending'
    and g.approved_by is not null and app.controls(g.athlete_id, g.approved_by), 'Not an offer to you');
  update grants set status = 'active' where id = p_grant;
  update invitations set status = 'accepted', used_at = now() where grant_id = p_grant and status = 'pending';
  perform app.notify_controllers(g.athlete_id, app.account_name(app.uid()) || ' accepted your shared items.', app.account_name(app.uid()) || ' قبل العناصر اللي شاركتها.');
  perform app.audit('accept', 'grant', p_grant, g.athlete_id);
end $$;

-- An invitation shows the athlete's name only while it is open, and not to roles that never see names.
create or replace function app.can_see_athlete(p_athlete text) returns boolean language sql stable security definer set search_path = public
AS $$
  select (app.me()).id is not null and (
    app.controls(p_athlete)
    or exists (select 1 from app.my_live_grants(p_athlete))
    or (app.my_role() not in ('reception','researcher','coordinator') and exists (
          select 1 from affiliations af where af.athlete_id = p_athlete and af.workspace_id = app.my_ws() and af.status = 'accepted'))
    or app.is_lab()
    or (app.my_role() not in ('reception','researcher','coordinator') and exists (
          select 1 from invitations i where i.athlete_id = p_athlete and i.from_workspace_id = app.my_ws()
            and i.status = 'pending' and i.expires_at > now()))
    or exists (select 1 from grants g where g.athlete_id = p_athlete and g.recipient_account_id = app.uid() and g.status = 'pending')
  )
$$;

-- Nobody can name an athlete they cannot already see: the invitation itself would have shown them the name and birth date.
create or replace function public.invite(p_purpose text, p_contact text, p_note text, p_athlete text DEFAULT NULL::text) returns text language plpgsql security definer set search_path = public
AS $$
declare m memberships := app.me(); v_id text; v_contact text := app.phone(p_contact); v_to text;
begin
  perform app.require(m.role in ('admin','staff','coach','clinician','lab_admin','tester','coordinator'), 'Only organisations send invitations');
  perform app.require(p_purpose in ('claim_passport','affiliation','study','staff'), 'Use request_access for access');
  perform app.require(p_athlete is null or app.can_see_athlete(p_athlete), 'You can only name athletes you are connected to');
  perform app.require(length(coalesce(p_note, '')) <= 1000, 'Keep the note under 1,000 characters');
  perform app.require(v_contact ~ '^\+[1-9][0-9]{7,14}$', 'Enter the full mobile number');
  perform app.require(p_purpose <> 'study' or (m.role = 'coordinator' and exists (select 1 from studies s where s.workspace_id = m.workspace_id and app.study_open(s))),
    'First write what participants read, and check the approval dates');
  select id into v_to from accounts where phone = v_contact;
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, athlete_id, note)
  values (p_purpose, m.account_id, m.workspace_id, v_contact, v_to, p_athlete, p_note) returning id into v_id;
  if p_purpose = 'study' and v_to is not null and not app.no_studies(v_to) then
    perform app.notify(v_to, 'You are invited to take part in a study.', 'إنت مدعو تشارك في دراسة.', '/inbox');
  end if;
  perform app.audit('invite', 'invitation', v_id, null, p_purpose);
  return v_id;
end $$;

-- A testing day lists athletes who accepted that organisation (the lab's own days: any athlete).
create or replace function public.set_testing_day_participants(p_day text, p_ids text[]) returns void language plpgsql security definer set search_path = public
AS $$
declare m memberships := app.me(); d testing_days;
begin
  perform app.require(exists (select 1 from testing_days where id = p_day and (workspace_id = m.workspace_id or app.is_lab())), 'Not your testing day');
  perform app.require(m.role in ('admin','staff','lab_admin','coach','tester'), 'Not allowed');
  select * into d from testing_days where id = p_day for update;
  perform app.require(not exists (select 1 from unnest(p_ids) x where not (x = any(d.participants)) and not exists (
      select 1 from athletes a where a.id = x and (exists (select 1 from workspaces w where w.id = d.workspace_id and w.kind = 'lab')
        or exists (select 1 from affiliations af where af.athlete_id = x and af.workspace_id = d.workspace_id and af.status = 'accepted')))),
    'Only athletes who accepted your organisation');
  update testing_days set participants = (select coalesce(array_agg(distinct x), '{}') from unnest(p_ids) x) where id = p_day;
  perform app.audit('update', 'testing_day', p_day);
end $$;

-- A report file is registered only under the athlete's own folder: before this, naming another athlete's file opened it.
create or replace function public.register_report_file(p_athlete text, p_record text, p_path text, p_lang text) returns text language plpgsql security definer set search_path = public
AS $$
declare v_id text;
begin
  perform app.require(app.is_lab() or app.acting_owner(p_athlete), 'Not allowed');
  perform app.require(p_path ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.pdf$' and split_part(p_path, '/', 1) = p_athlete, 'Not a report of this athlete');
  perform app.require(p_record is null or exists (select 1 from records r where r.id = p_record and r.athlete_id = p_athlete), 'Not a report of this athlete');
  insert into report_files (athlete_id, record_id, path, lang, created_by) values (p_athlete, p_record, p_path, p_lang, app.uid()) returning id into v_id;
  perform app.audit('download', 'report', coalesce(p_record, p_athlete), p_athlete, 'PDF generated');
  return v_id;
end $$;

-- The access history shows what really happened: nobody writes into the history of an athlete they cannot see.
create or replace function public.log_event(p_action text, p_type text, p_target text, p_athlete text DEFAULT NULL::text, p_reason text DEFAULT NULL::text, p_outcome text DEFAULT 'ok'::text) returns void language plpgsql security definer set search_path = public
AS $$
begin
  perform app.require(app.uid() is not null, 'Not signed in');
  perform app.require(p_action in ('view','download','export','deny'), 'This action is logged by the database itself');
  perform app.audit(p_action, left(p_type, 60), left(p_target, 120), case when app.can_see_athlete(p_athlete) then p_athlete end,
    left(p_reason, 200), case when p_action = 'deny' then 'denied' else p_outcome end);
end $$;

-- People who left a workspace, or are working in another one, lose what they had there.
create or replace function app.may_publish(r records) returns boolean language sql stable security definer set search_path = public as $$
  select r.workspace_id = app.my_ws() and (r.author_account_id = app.uid()
    or (r.author_account_id = 'acc_deleted' and r.source = 'lab' and app.is_lab() and app.my_role() in ('tester','lab_admin')))
$$;
drop policy episodes_read on episodes;
create policy episodes_read on episodes for select to authenticated using (
  (clinician_account_id = app.uid() and workspace_id = app.my_ws()) or app.controls(athlete_id)
  or exists (select 1 from app.my_live_grants(episodes.athlete_id) g where g.episode_id = episodes.id));
drop policy bookings_read on bookings;
create policy bookings_read on bookings for select to authenticated using (app.controls(athlete_id) or app.is_lab());
create or replace function public.close_episode(p_episode text, p_end_grant boolean) returns void language plpgsql security definer set search_path = public
AS $$
declare e episodes;
begin
  select * into e from episodes where id = p_episode;
  perform app.require(e.id is not null and e.clinician_account_id = app.uid() and e.workspace_id = app.my_ws(), 'Only the treating clinician closes the episode');
  update episodes set status = 'closed', closed_at = current_date where id = p_episode;
  if p_end_grant then update grants set status = 'revoked', revoked_at = now() where episode_id = p_episode and status = 'active'; end if;
  perform app.audit('update', 'episode', p_episode, e.athlete_id, case when p_end_grant then 'Closed and clinical grant ended' else 'Closed' end);
end $$;

create or replace function public.cancel_booking(p_booking text) returns void language plpgsql security definer set search_path = public
AS $$
declare b bookings; s slots; v_own boolean;
begin
  select * into b from bookings where id = p_booking for update;
  select * into s from slots where id = b.slot_id;
  v_own := app.acting_owner(b.athlete_id) or (b.booked_by = app.uid() and app.is_lab());
  perform app.require(b.id is not null and (v_own or app.manages_schedule(s.location_id)), 'Only the athlete, or the person in charge of this location, cancels');
  perform app.require(b.status in ('requested','confirmed'), 'This booking cannot be cancelled now');
  update bookings set status = 'cancelled' where id = p_booking;
  update slots set booked = greatest(0, booked - 1) where id = b.slot_id;
  if not v_own then
    insert into whatsapp_messages (kind, booking_id, slot_id, athlete_id, created_by, workspace_id) values ('cancelled', b.id, b.slot_id, b.athlete_id, app.uid(), app.my_ws());
    perform app.notify_controllers(b.athlete_id, app.athlete_name(b.athlete_id) || '''s session on ' || app.cairo_text(s.start) || ' was cancelled by the lab. Please book a new time.',
      'جلسة ' || app.athlete_name(b.athlete_id) || ' يوم ' || app.cairo_text(s.start) || ' اتلغت من المعمل. من فضلك احجز ميعاد جديد.', '/book');
  end if;
  perform app.audit('update', 'booking', p_booking, b.athlete_id, 'Cancelled');
end $$;

-- 2. The same thing many times: one place per athlete in each slot, and at most 3 sessions ahead.
-- The lab can book more for someone (a team package, a make-up session).
create or replace function public.book(p_athlete text, p_slot text, p_package text, p_safety boolean) returns text language plpgsql security definer set search_path = public
AS $$
declare v_id text; v_ok int;
begin
  perform app.require(app.acting_owner(p_athlete) or app.is_lab(), 'Only the athlete, guardian or lab books');
  perform app.require(p_safety, 'Complete the safety check first');
  perform 1 from athletes where id = p_athlete for update;  -- two taps at once wait for each other
  perform app.require(not exists (select 1 from bookings where athlete_id = p_athlete and slot_id = p_slot and status in ('requested','confirmed','checked_in')), 'This athlete is already booked at this time');
  perform app.require(app.is_lab() or (select count(*) from bookings b join slots s on s.id = b.slot_id
    where b.athlete_id = p_athlete and b.status in ('requested','confirmed') and s.start > now()) < 3, 'This athlete already has 3 sessions booked. Cancel one, or ask the lab');
  update slots set booked = booked + 1 where id = p_slot and booked < capacity and not blocked and start > now();
  get diagnostics v_ok = row_count;
  perform app.require(v_ok = 1, 'This time is full, closed or has passed');
  insert into bookings (athlete_id, booked_by, slot_id, package_id, status, safety_check_done)
  values (p_athlete, app.uid(), p_slot, p_package, 'confirmed', p_safety) returning id into v_id;
  perform app.audit('create', 'booking', v_id, p_athlete);
  return v_id;
end $$;

-- 3. Accounts and names. An account needs a phone number that was confirmed with a code, whatever other
-- sign-in methods are switched on in Supabase. Names are plain text: no tags or control characters.
create or replace function app.name_ok(p text, p_min int, p_max int) returns boolean language sql immutable as $$
  select coalesce(length(trim(p)) between p_min and p_max and p !~ '[<>{}\\[:cntrl:]]', false)
$$;
grant execute on function app.name_ok(text, int, int) to authenticated;
create or replace function public.create_account(p_name text, p_kind text, p_locale text DEFAULT 'ar'::text) returns text language plpgsql security definer set search_path = public
AS $$
declare v_auth uuid := auth.uid(); v_acc text; v_ws text; v_m text; v_phone text;
begin
  perform app.require(exists (select 1 from auth.users where id = v_auth), 'Sign in with your phone first');
  perform app.require(p_kind in ('self','guardian'), 'Unknown account kind');
  perform app.require(app.name_ok(p_name, 2, 80), 'Enter your name, letters only');
  perform app.require(not exists (select 1 from accounts where auth_user_id = v_auth), 'Account already exists');
  select phone into v_phone from auth.users where id = v_auth and phone_confirmed_at is not null;
  perform app.require(app.phone_from_auth(v_phone) <> '', 'Sign in with your phone first');
  insert into accounts (auth_user_id, name, phone, locale, verified_at) values (v_auth, trim(p_name), app.phone_from_auth(v_phone), p_locale, now()) returning id into v_acc;
  insert into workspaces (kind, name) values ('personal', trim(p_name)) returning id into v_ws;
  insert into memberships (account_id, workspace_id, role) values (v_acc, v_ws, case p_kind when 'self' then 'athlete' else 'guardian' end) returning id into v_m;
  update accounts set active_membership_id = v_m where id = v_acc;
  perform app.audit('create', 'account', v_acc);
  return v_acc;
end $$;

create or replace function public.create_passport(p_first text, p_last text, p_dob date, p_sex text, p_sport text, p_relationship text) returns text language plpgsql security definer set search_path = public
AS $$
declare v_n int; v_id text; v_valid date; v_age int := extract(year from age(current_date, p_dob));
begin
  perform app.require(app.my_role() in ('athlete','guardian'), 'Only an athlete or guardian creates a passport');
  perform app.require(app.name_ok(p_first, 1, 40) and app.name_ok(p_last, 1, 40), 'Enter the name, letters only');
  perform app.require(app.name_ok(p_sport, 1, 40), 'Choose a sport');
  perform 1 from accounts where id = app.uid() for update;
  perform app.require((select count(*) from authorities where controller_account_id = app.uid() and revoked_at is null) < 10, 'One account looks after at most 10 athletes. Contact us for more');
  perform app.require(p_relationship in ('self','guardian'), 'Unknown relationship');
  perform app.require(case p_relationship when 'self' then v_age >= 18 else v_age between 4 and 17 end, 'A parent or guardian adds athletes of 4 to 17; adults create their own account');
  update counters set value = value + 1 where name = 'athlete_code' returning value - 1 into v_n;
  insert into athletes (code, first_name, last_name, dob, sex, sports) values ('A360-' || app.digits(v_n, 4), trim(p_first), trim(p_last), p_dob, p_sex, array[p_sport]) returning id into v_id;
  if p_relationship = 'guardian' then v_valid := (p_dob + interval '18 years')::date; end if;
  insert into authorities (athlete_id, controller_account_id, relationship, verified_at, valid_until) values (v_id, app.uid(), p_relationship, current_date, v_valid);
  insert into consents (subject_athlete_id, given_by, purpose, version, granted_at) values (v_id, app.uid(), 'data_processing', '1.0', current_date);
  update accounts set active_athlete_id = v_id where id = app.uid();
  perform app.audit('create', 'athlete', v_id, v_id);
  return v_id;
end $$;

-- 4. Impossible values: minus numbers, "not a number", unknown tests, dates in the future, endless text.
-- One check on the table, so every way of writing a record passes it. Metrics: web/src/data/metrics.ts.
create or replace function app.metric_ok(p_metric text) returns boolean language sql immutable as $$
  select coalesce(p_metric in ('sprint10','sprint20','cod505','cmj','sj','peakPower','mbThrow','reaction','sway','kneeExt','hipRom','ankleRom','height','pah'), false)
$$;
create or replace function app.value_ok(p numeric) returns boolean language sql immutable as $$
  select coalesce(p <> 'NaN' and p >= 0 and p < 100000, false)
$$;
create or replace function app.check_record() returns trigger language plpgsql set search_path = public as $$
declare v jsonb;
begin
  perform app.require(length(new.title) between 1 and 200, 'The title is empty or too long');
  perform app.require(length(coalesce(new.text, '')) <= 10000, 'The text is too long');
  -- One day of room: the database runs on UTC, Cairo is ahead.
  perform app.require(new.date between date '1990-01-01' and current_date + 1, 'Check the date: ' || new.date);
  if new."values" is not null and jsonb_typeof(new."values") <> 'null' then
    perform app.require(jsonb_typeof(new."values") = 'array', 'Values must be a list');
    perform app.require(jsonb_array_length(new."values") <= 200, 'Too many values in one record');
    for v in select * from jsonb_array_elements(new."values") loop
      perform app.require(app.metric_ok(v->>'metric'), 'Unknown test: ' || coalesce(left(v->>'metric', 40), 'none'));
      perform app.require(jsonb_typeof(v->'value') = 'number', 'Not a number: ' || (v->>'metric'));
      perform app.require(app.value_ok((v->>'value')::numeric), 'Impossible value: ' || (v->>'metric') || ' ' || left(v->>'value', 20));
      perform app.require(coalesce(v->>'side', 'L') in ('L','R'), 'Side must be L or R');
    end loop;
  end if;
  return new;
end $$;
create trigger check_record before insert or update of title, text, date, "values" on records for each row execute function app.check_record();
create or replace function public.import_results(p_rows jsonb, p_file text) returns jsonb language plpgsql security definer set search_path = public
AS $$
declare m memberships := app.me(); v_unmatched text[] := '{}'; v_created int := 0; g record; v_ath athletes;
begin
  perform app.require(m.role in ('tester','lab_admin') and app.is_lab(), 'Only lab staff import results');
  perform app.require(jsonb_typeof(p_rows) = 'array', 'Rows must be a list');
  perform app.require(jsonb_array_length(p_rows) <= 50000, 'Too many rows in one file. Split it');
  select coalesce(array_agg(distinct x->>'code'), '{}') into v_unmatched from jsonb_array_elements(p_rows) x
    where not exists (select 1 from athletes a where a.code = x->>'code' and app.may_store(a.id));
  for g in select x->>'code' as code, (x->>'date')::date as d, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('metric', x->>'metric', 'value', (x->>'value')::numeric, 'side', x->>'side'))) as vals,
                  max(x->>'device') as device
           from jsonb_array_elements(p_rows) x where not x->>'code' = any(v_unmatched)
           group by 1, 2 order by 2 loop
    select * into v_ath from athletes where code = g.code;
    insert into records (label, athlete_id, type, title, author_account_id, workspace_id, visibility, date, sport, "values", source, device)
    values (app.next_label(v_ath.id, 'T'), v_ath.id, 'test_result', 'Assessment', m.account_id, m.workspace_id, 'private', g.d, v_ath.sports[1], g.vals, 'lab', coalesce(g.device, 'TecnoBody'));
    v_created := v_created + 1;
  end loop;
  perform app.audit('import', 'file', left(p_file, 120), null, jsonb_array_length(p_rows) || ' rows, ' || v_created || ' sessions, ' || coalesce(array_length(v_unmatched, 1), 0) || ' unmatched');
  return jsonb_build_object('created', v_created, 'unmatched', to_jsonb(v_unmatched));
end $$;

create or replace function public.add_record(p_athlete text, p_type text, p_title text, p_text text DEFAULT NULL::text, p_values jsonb DEFAULT NULL::jsonb, p_episode text DEFAULT NULL::text, p_date date DEFAULT CURRENT_DATE, p_sport text DEFAULT NULL::text) returns text language plpgsql security definer set search_path = public
AS $$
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
  perform app.require((select count(*) from audit where actor_account_id = m.account_id and athlete_id = p_athlete and action = 'create' and target_type = 'record' and at > now() - interval '1 day') < 50, 'Too many items today. Try again tomorrow');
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

create or replace function public.record_observation(p_enrollment text, p_visit integer, p_metric text, p_value numeric) returns void language plpgsql security definer set search_path = public
AS $$
declare e enrollments; s studies;
begin
  select * into e from enrollments where id = p_enrollment;
  select * into s from studies where id = e.study_id;
  perform app.require(app.study_member(s.id, '{researcher,coordinator}'), 'Not on this study');
  perform app.require(e.status = 'enrolled', 'No new collection for this participant');
  perform app.require(p_metric = any(s.variables), 'Only approved variables can be collected');
  perform app.require(s.status in ('approved','collecting') and current_date between s.approval_from and s.approval_to, 'Study is not open for collection');
  perform app.require(p_visit between 1 and s.visits, 'This study has no such visit');
  perform app.require(p_value is null or app.value_ok(p_value), 'Impossible value');
  insert into observations (enrollment_id, visit, metric, value) values (p_enrollment, p_visit, p_metric, p_value)
  on conflict (enrollment_id, visit, metric) do update set value = excluded.value;
end $$;

