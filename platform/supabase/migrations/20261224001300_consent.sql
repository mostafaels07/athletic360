-- Consent that does what it says. Apple (guidelines 5.1.1(ii) and 5.1.3) and Google (User Data, Health Content and
-- Services) want a clear yes before health data is kept, a way to take it back that works, and for studies the agreement
-- of the participant, or of the parent for a child, after reading what the study is, its risks, and who approved it.

-- 1. Storing results. The app asks with a tick before it makes a passport; it is taken back under Account > Consents.
-- From then on nobody else adds anything to that passport. What is in it stays until the account is deleted.
create or replace function app.may_store(p_athlete text) returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from consents where subject_athlete_id = p_athlete and purpose = 'data_processing' and withdrawn_at is not null)
$$;
create or replace function app.records_consent() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform app.require(new.source = 'self' or app.may_store(new.athlete_id), 'The athlete or parent has withdrawn consent to store new results');
  return new;
end $$;
create trigger records_consent before insert on public.records for each row execute function app.records_consent();

-- Importing a file skips these athletes and says so, like a code that is not known.
create or replace function public.import_results(p_rows jsonb, p_file text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_unmatched text[] := '{}'; v_created int := 0; g record; v_ath athletes;
begin
  perform app.require(m.role in ('tester','lab_admin') and app.is_lab(), 'Only lab staff import results');
  perform app.require(jsonb_typeof(p_rows) = 'array', 'Rows must be a list');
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
  perform app.audit('import', 'file', p_file, null, jsonb_array_length(p_rows) || ' rows, ' || v_created || ' sessions, ' || coalesce(array_length(v_unmatched, 1), 0) || ' unmatched');
  return jsonb_build_object('created', v_created, 'unmatched', to_jsonb(v_unmatched));
end $$;

-- 2. Studies. What people read before they decide: written by the coordinator in English, Arabic or both.
alter table public.studies add column info jsonb not null default '{}';  -- {"en": {part: text}, "ar": {part: text}}
create or replace function app.study_parts() returns text[] language sql immutable as $$ select array['purpose','steps','risks','benefits','privacy','contact','ethics'] $$;
create or replace function app.study_text_ok(p_text jsonb) returns boolean language sql immutable as $$
  select not exists (select 1 from unnest(app.study_parts()) k where length(trim(coalesce(p_text ->> k, ''))) < 3)
$$;
-- People can join while the study is approved, inside the approval dates, and once there is something to read.
create or replace function app.study_open(s public.studies) returns boolean language sql stable as $$
  select s.status in ('approved','collecting') and current_date between s.approval_from and s.approval_to
    and (app.study_text_ok(s.info -> 'en') or app.study_text_ok(s.info -> 'ar'))
$$;

create or replace function public.save_study_info(p_study text, p_lang text, p_text jsonb, p_version text) returns void
language plpgsql security definer set search_path = public as $$
declare s studies; v_text jsonb := (select jsonb_object_agg(k, left(trim(coalesce(p_text ->> k, '')), 3000)) from unnest(app.study_parts()) k);
begin
  perform app.require(app.study_member(p_study, '{coordinator}'), 'Only the coordinator writes this');
  perform app.require(p_lang in ('en','ar') and app.study_text_ok(v_text), 'Fill in every part');
  perform app.require(p_version ~ '^[0-9A-Za-z.]{1,12}$', 'Enter the version of the protocol, for example 1.3');
  select * into s from studies where id = p_study for update;
  -- People agreed to the text of their version, so a changed text needs a new version. Adding the other language does not.
  perform app.require(p_version <> s.protocol_version or coalesce(s.info -> p_lang, v_text) = v_text
    or not exists (select 1 from enrollments where study_id = p_study and consent_version = s.protocol_version and status <> 'invited'),
    'People already agreed to this version. Give the changed text a new version number');
  update studies set info = info || jsonb_build_object(p_lang, v_text), protocol_version = p_version where id = p_study;
  perform app.audit('update', 'study', p_study, null, 'Text for participants, version ' || p_version);
end $$;

-- Someone who switched off "May be invited to research studies" for everyone they look after sees no study invitations.
create or replace function app.no_studies(p_account text default app.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(bool_and(withdrawn_at is not null), false) from consents where purpose = 'research_contact' and app.controls(subject_athlete_id, p_account)
$$;

create or replace function public.invite(p_purpose text, p_contact text, p_note text, p_athlete text default null) returns text
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_id text; v_contact text := app.phone(p_contact); v_to text;
begin
  perform app.require(m.role in ('admin','staff','coach','clinician','lab_admin','tester','coordinator'), 'Only organisations send invitations');
  perform app.require(p_purpose in ('claim_passport','affiliation','study','staff'), 'Use request_access for access');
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

-- The answer. Saying yes gives the athlete a code; the researchers only ever see the code.
create or replace function public.respond_study(p_invitation text, p_athlete text, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare i invitations; s studies; v_code text; v_id text;
begin
  select * into i from invitations where id = p_invitation for update;
  perform app.require(i.id is not null and i.purpose = 'study' and (i.recipient_account_id = app.uid() or i.recipient_contact = app.my_phone()), 'Not an invitation to you');
  perform app.require(i.status = 'pending' and i.expires_at > now(), 'This invitation is no longer open');
  select * into s from studies where workspace_id = i.from_workspace_id for update;
  if p_accept then
    perform app.require(app.acting_owner(p_athlete), 'Only the athlete, or the parent of a child, agrees');
    perform app.require(app.study_open(s), 'This study is not open for new participants');
    perform app.require(not exists (select 1 from enrollments e join identity_links l on l.enrollment_id = e.id
      where e.study_id = s.id and l.athlete_id = p_athlete and e.status in ('enrolled','completed')), 'Already in this study');
    select 'P-' || lpad((coalesce(max(substr(participant_code, 3)::int), 0) + 1)::text, 3, '0') into v_code from enrollments where study_id = s.id and participant_code ~ '^P-\d+$';
    insert into enrollments (study_id, participant_code, consent_version, status) values (s.id, v_code, s.protocol_version, 'enrolled') returning id into v_id;
    insert into identity_links (enrollment_id, athlete_id) values (v_id, p_athlete);
  end if;
  update invitations set status = case when p_accept then 'accepted' else 'declined' end, used_at = now(), recipient_account_id = app.uid() where id = p_invitation;
  perform app.notify(i.from_account_id, coalesce(v_code || ' joined the study.', 'Someone you invited to the study said no.'), coalesce(v_code || ' انضم للدراسة.', 'حد دعيته للدراسة قال لأ.'), '/participants');
  perform app.audit(case when p_accept then 'accept' else 'decline' end, 'study', s.id, case when p_accept then p_athlete end, case when p_accept then v_code || ', version ' || s.protocol_version end);
end $$;

-- Leaving, at any time and without a reason. Nothing new is collected; the coded numbers so far stay in the study.
create or replace function public.leave_study(p_enrollment text) returns void language plpgsql security definer set search_path = public as $$
declare v_athlete text := (select athlete_id from identity_links where enrollment_id = p_enrollment); e enrollments; v_ws text;
begin
  perform app.require(v_athlete is not null and app.acting_owner(v_athlete), 'Only the athlete, or the parent of a child, decides this');
  update enrollments set status = 'withdrawn' where id = p_enrollment and status in ('invited','enrolled') returning * into e;
  perform app.require(e.id is not null, 'Not in this study any more');
  select workspace_id into v_ws from studies where id = e.study_id;
  perform app.notify(c.account_id, e.participant_code || ' left the study. Collect nothing more.', e.participant_code || ' خرج من الدراسة. ماتجمعش منه حاجة تاني.', '/participants')
    from (select distinct account_id from memberships where workspace_id = v_ws and role = 'coordinator' and status = 'active') c;
  perform app.audit('revoke', 'study', e.study_id, v_athlete, e.participant_code || ' left');
end $$;

-- Reading: the study someone is invited to or takes part in, and their own code.
create or replace function app.my_enrollments() returns setof text language sql stable security definer set search_path = public as
$$ select enrollment_id from identity_links where app.controls(athlete_id) $$;
create or replace function app.my_studies() returns setof text language sql stable security definer set search_path = public as $$
  select study_id from enrollments where id in (select app.my_enrollments())
  union select s.id from studies s join invitations i on i.from_workspace_id = s.workspace_id
    where i.purpose = 'study' and i.status = 'pending' and (i.recipient_account_id = app.uid() or i.recipient_contact = app.my_phone())
$$;
drop policy studies_read on public.studies;
create policy studies_read on public.studies for select to authenticated using (app.in_ws(workspace_id) or app.in_ws(university_id) or id in (select app.my_studies()));
drop policy enrollments_read on public.enrollments;
create policy enrollments_read on public.enrollments for select to authenticated using (
  id in (select app.my_enrollments()) or exists (select 1 from studies s where s.id = study_id and app.in_ws(s.workspace_id)));
drop policy identity_links_read on public.identity_links;
create policy identity_links_read on public.identity_links for select to authenticated using (
  app.controls(athlete_id) or (app.my_role() = 'coordinator' and exists (select 1 from enrollments e join studies s on s.id = e.study_id
    where e.id = enrollment_id and s.workspace_id = app.my_ws())));
drop policy invitations_read on public.invitations;
create policy invitations_read on public.invitations for select to authenticated using (
  from_account_id = app.uid()
  or (from_workspace_id = app.my_ws() and (purpose <> 'study' or app.my_role() = 'coordinator'))  -- researchers never learn who was invited
  or ((recipient_account_id = app.uid() or recipient_contact = app.my_phone()) and not app.has_blocked(from_account_id) and (purpose <> 'study' or not app.no_studies())));

revoke all on function public.save_study_info(text,text,jsonb,text), public.respond_study(text,text,boolean), public.leave_study(text),
  app.no_studies(text), app.my_enrollments(), app.my_studies() from public, anon;
grant execute on function public.save_study_info(text,text,jsonb,text), public.respond_study(text,text,boolean), public.leave_study(text),
  app.no_studies(text), app.my_enrollments(), app.my_studies() to authenticated;
revoke all on function app.may_store(text), app.records_consent(), app.study_open(public.studies) from public, anon, authenticated;
