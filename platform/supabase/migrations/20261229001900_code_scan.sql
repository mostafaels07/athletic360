-- What the code scan of 29 December 2026 found. Each one was tried on the sample data first (tests/03_attacks.sql).
-- 1. Asking for access, or offering it, showed the sender the other person's phone number.
-- 2. An invitation to any number that names an athlete kept the name and birth date in sight after the family ended access.
-- 3. A professional could still publish an old note to the passport after the access ended.
-- 4. No daily limit on access requests, on invitations sent past the screen, and on testing-day requests.

create or replace function public.request_access(p_athlete text, p_types text[], p_actions text[], p_purpose text, p_weeks integer, p_note text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m memberships := app.me(); v_id text;
begin
  perform app.require(m.role in ('coach','clinician','admin','staff'), 'Only professionals request access');
  perform app.require(app.can_see_athlete(p_athlete), 'You can only ask athletes you are connected to');
  perform app.require(p_weeks between 1 and 52, 'Choose 1 to 52 weeks');
  perform app.require(length(coalesce(p_purpose, '')) <= 200 and length(coalesce(p_note, '')) <= 1000, 'Keep the note under 1,000 characters');
  perform app.require((select count(*) from audit where actor_account_id = m.account_id and athlete_id = p_athlete and action = 'invite' and target_type = 'grant' and at > now() - interval '1 day') < 5,
    'You asked this athlete several times today. Wait for their answer');
  insert into grants (athlete_id, recipient_account_id, recipient_workspace_id, role, purpose, item_ids, requested_types, actions, expiry, status)
  values (p_athlete, m.account_id, m.workspace_id, m.role, p_purpose, '{}', p_types, p_actions, current_date + p_weeks * 7, 'pending') returning id into v_id;
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, athlete_id, grant_id, note)
  select 'access_request', m.account_id, m.workspace_id, '', a.id, p_athlete, v_id, p_note
  from authorities au join accounts a on a.id = au.controller_account_id
  where au.athlete_id = p_athlete and au.verified_at is not null and au.revoked_at is null;
  perform app.notify_controllers(p_athlete, app.account_name(m.account_id) || ' asked for access to your passport.', app.account_name(m.account_id) || ' طلب صلاحية على جوازك.', '/inbox');
  perform app.audit('invite', 'grant', v_id, p_athlete, 'Access request');
  return v_id;
end $function$;

create or replace function public.invite(p_purpose text, p_contact text, p_note text, p_athlete text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m memberships := app.me(); v_id text; v_contact text := app.phone(p_contact); v_to text;
begin
  perform app.require(m.role in ('admin','staff','coach','clinician','lab_admin','tester','coordinator'), 'Only organisations send invitations');
  perform app.require(p_purpose in ('claim_passport','affiliation','study','staff'), 'Use request_access for access');
  perform app.require(p_athlete is null or app.can_see_athlete(p_athlete), 'You can only name athletes you are connected to');
  perform app.require(length(coalesce(p_note, '')) <= 1000, 'Keep the note under 1,000 characters');
  perform app.require((select count(*) from invitations where from_account_id = m.account_id and created_at > now() - interval '1 day') < 200, 'Too many invitations today. Use a group link');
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
end $function$;

create or replace function public.request_testing_day(p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m memberships := app.me(); w workspaces; v_note text := left(trim(coalesce(p_note, '')), 300);
begin
  perform app.require(m.role in ('admin','staff'), 'Only the organisation''s office asks for a testing day');
  perform app.require(length(v_note) >= 3, 'Write when, and for how many athletes');
  perform app.require((select count(*) from audit where workspace_id = m.workspace_id and target_type = 'testing_day_request' and at > now() - interval '1 day') < 5, 'You already asked today. The lab will answer');
  select * into w from workspaces where id = m.workspace_id;
  perform app.notify_head_office(w.name || ' asks for a testing day: ' || v_note, coalesce(w.name_ar, w.name) || ' طالبين يوم قياس: ' || v_note, '/days');
  perform app.audit('create', 'testing_day_request', w.id, null, v_note);
end $function$;

create or replace function public.end_affiliation(p_affiliation text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a affiliations; w workspaces; v_family boolean; v_name text;
begin
  select * into a from affiliations where id = p_affiliation for update;
  v_family := app.acting_owner(a.athlete_id);
  perform app.require(a.id is not null and (v_family or app.runs_org(a.workspace_id)), 'Only the family or the organisation''s office ends this');
  perform app.require(a.status = 'accepted', 'Not a member any more');
  select * into w from workspaces where id = a.workspace_id;
  v_name := app.athlete_name(a.athlete_id);
  update affiliations set status = 'ended', "end" = current_date where id = a.id;
  update grants set status = case status when 'active' then 'revoked' else 'declined' end, revoked_at = case status when 'active' then now() end
    where athlete_id = a.athlete_id and recipient_workspace_id = a.workspace_id and status in ('active','pending');
  update testing_days set participants = array_remove(participants, a.athlete_id) where workspace_id = a.workspace_id and status = 'planned' and a.athlete_id = any(participants);
  -- An open invitation that names the athlete would keep the name and birth date in sight.
  update invitations set status = 'revoked' where athlete_id = a.athlete_id and from_workspace_id = a.workspace_id and status = 'pending';
  if v_family then
    insert into notifications (account_id, text, text_ar, link, from_account_id, athlete_id)
    select distinct m.account_id, v_name || ' left ' || w.name || '.', v_name || ' ساب ' || coalesce(w.name_ar, w.name) || '.', '/teams', app.uid(), a.athlete_id
    from memberships m where m.workspace_id = a.workspace_id and m.role in ('admin','staff') and m.status = 'active';
  else
    perform app.notify_controllers(a.athlete_id, v_name || ' is no longer on the list of ' || w.name || '. Their people cannot open the passport any more.',
      v_name || ' مابقاش في قائمة ' || coalesce(w.name_ar, w.name) || '. ناسهم مابقوش يقدروا يفتحوا الجواز.', '/access');
  end if;
  perform app.audit('revoke', 'affiliation', a.id, a.athlete_id, w.name);
end $function$;

create or replace function public.offer_grant(p_athlete text, p_recipient_account text, p_recipient_ws text, p_role text, p_item_ids text[], p_actions text[], p_expiry date, p_purpose text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id text; v_n int := coalesce(array_length(p_item_ids, 1), 0); v_lab boolean := not app.acting_owner(p_athlete);
begin
  perform app.require(app.may_share(p_athlete) and exists (select 1 from athletes where id = p_athlete), 'Only the athlete, their guardian or the lab team shares');
  perform app.require(p_role in ('coach','clinician','admin','staff') and exists (select 1 from memberships where account_id = p_recipient_account and workspace_id = p_recipient_ws and role = p_role and status = 'active'), 'Recipient does not hold that role there');
  perform app.require(not v_lab or not app.blocked_by_family(p_athlete, p_recipient_account), 'The athlete or guardian blocked this person');
  perform app.require(not exists (select 1 from unnest(p_item_ids) i where not exists (
    select 1 from records r where r.id = i and r.athlete_id = p_athlete and r.visibility = 'published')), 'Items must be this athlete''s published records');
  insert into grants (athlete_id, recipient_account_id, recipient_workspace_id, role, purpose, item_ids, actions, expiry, approved_by, status)
  values (p_athlete, p_recipient_account, p_recipient_ws, p_role, p_purpose, p_item_ids, p_actions, p_expiry, app.uid(), case when v_lab then 'active' else 'pending' end) returning id into v_id;
  if v_lab then
    perform app.notify(p_recipient_account, 'The Athlete 360° lab gave you access to ' || app.athlete_name(p_athlete) || '''s passport until ' || p_expiry || '.',
      'معمل Athlete 360° إداك صلاحية على جواز ' || app.athlete_name(p_athlete) || ' حتى ' || p_expiry || '.');
    perform app.tell_family_access(p_athlete, p_recipient_account, p_expiry);
    perform app.audit('approve', 'grant', v_id, p_athlete, 'Given by the lab team');
    return v_id;
  end if;
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, athlete_id, grant_id)
  values ('grant_offer', app.uid(), app.my_ws(), '', p_recipient_account, p_athlete, v_id);
  perform app.notify(p_recipient_account, app.athlete_name(p_athlete) || ' wants to share ' || v_n || ' items with you.', app.athlete_name(p_athlete) || ' عايز يشاركك ' || v_n || ' عناصر.');
  perform app.audit('invite', 'grant', v_id, p_athlete, 'Offer sent; pending until the recipient accepts');
  return v_id;
end $function$;

create or replace function app.can_see_athlete(p_athlete text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (app.me()).id is not null and (
    app.controls(p_athlete)
    or exists (select 1 from app.my_live_grants(p_athlete))
    or (app.my_role() not in ('reception','researcher','coordinator') and exists (
          select 1 from affiliations af where af.athlete_id = p_athlete and af.workspace_id = app.my_ws() and af.status = 'accepted'))
    or app.is_lab()
    or (app.my_role() not in ('reception','researcher','coordinator') and exists (
          select 1 from invitations i where i.athlete_id = p_athlete and i.from_workspace_id = app.my_ws()
            and i.status = 'pending' and i.expires_at > now()
            and app.controls(i.athlete_id, i.recipient_account_id)))
    or exists (select 1 from grants g where g.athlete_id = p_athlete and g.recipient_account_id = app.uid() and g.status = 'pending')
    or exists (select 1 from join_requests j where j.athlete_id = p_athlete and j.status = 'pending' and app.runs_org(j.workspace_id))
  )
$function$;

create or replace function app.may_publish(r records)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.workspace_id = app.my_ws() and ((r.author_account_id = app.uid() and (r.source <> 'professional' or app.can_do(r.athlete_id,
      case when r.type in ('clinical_note','assessment','summary') then 'write_episode' when r.type = 'goal' then 'write_goal' else 'write_training_note' end) is not null))
    or (r.author_account_id = 'acc_deleted' and r.source = 'lab' and app.is_lab() and app.my_role() in ('tester','lab_admin')))
$function$;

-- The numbers already stored. The person is known by the account, so nothing else needs them.
update public.invitations set recipient_contact = '' where purpose in ('access_request','grant_offer') and recipient_account_id is not null;
