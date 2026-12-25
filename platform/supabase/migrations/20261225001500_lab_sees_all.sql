-- The lab team sees everything and gives access (Mostafa, 25 Dec 2026).
-- Lab team = head office, testers and reception of the Athlete 360° lab (app.is_lab()). They read every passport,
-- private notes, people, organisations, studies and the access history, and never ask for access.
-- They can also give a professional access, approve or decline a request, and end access. The athlete or
-- guardian is told every time and can end it. Nobody else gains anything here.
-- Still personal, for everyone: the notifications a person receives and whom they blocked. Reports about people
-- stay with head office, because one can be about someone in the lab. What each lab role may change is as before.
-- Mirrored in web/src/data/access.ts (labTeam).

create or replace function app.can_read_record(r public.records) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare m memberships := app.me();
begin
  if m.id is null then return false; end if;
  if app.is_lab() then return true; end if;
  if m.role in ('reception','researcher','coordinator') then return false; end if;
  if m.role in ('athlete','guardian') and app.controls(r.athlete_id) then
    return r.visibility = 'published' or r.author_account_id = m.account_id;
  end if;
  if r.author_account_id = m.account_id and r.workspace_id = m.workspace_id then return true; end if;
  return exists (select 1 from app.my_live_grants(r.athlete_id) g where 'read' = any(g.actions) and app.grant_covers(g, r));
end $$;

-- Every reading rule becomes "the lab team, or what it said before". "(select app.is_lab())" stands first and is
-- asked once per query, so a long list is not checked row by row for the lab.
do $$ declare p record; begin
  for p in select polname, relname, pg_get_expr(polqual, polrelid) as was from pg_policy join pg_class c on c.oid = polrelid
    where relnamespace = 'public'::regnamespace and polname = relname || '_read' and relname in ('accounts','workspaces','memberships','authorities','teams',
      'affiliations','grants','invitations','episodes','records','studies','enrollments','identity_links','observations','consents','audit','bookings') loop
    execute format('alter policy %I on public.%I using ((select app.is_lab()) or (%s))', p.polname, p.relname, p.was);
  end loop;
end $$;

-- Names follow the same rule: used where a function checks that someone may name a person.
create or replace function app.visible_accounts() returns setof text
language sql stable security definer set search_path = public as $$
  select id from accounts where app.is_lab()
  union select app.visible_accounts_base()
  union select blocked_account_id from account_blocks where account_id = app.uid()
$$;

-- Phone numbers and emails: that column stays closed, only this function opens it, and only for the lab team.
-- One value, {account id: {phone, email}}, so the limit on rows per request never cuts it short.
create or replace function public.lab_contacts() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(a.id, jsonb_build_object('phone', a.phone, 'email', a.email)), '{}') from accounts a where app.is_lab()
$$;
revoke all on function public.lab_contacts() from public, anon;
grant execute on function public.lab_contacts() to authenticated;

-- Giving access ------------------------------------------------------------------------------
-- The athlete, their guardian or the lab team.
create or replace function app.may_share(p_athlete text) returns boolean language sql stable security definer set search_path = public as $$
  select app.acting_owner(p_athlete) or app.is_lab()
$$;
revoke all on function app.may_share(text) from public, anon;
grant execute on function app.may_share(text) to authenticated;

-- The family blocked this person: the lab cannot let them in either.
create or replace function app.blocked_by_family(p_athlete text, p_account text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_blocks b where b.blocked_account_id = p_account and app.controls(p_athlete, b.account_id))
$$;
revoke all on function app.blocked_by_family(text, text) from public, anon, authenticated;

create or replace function public.approve_request(p_grant text, p_item_ids text[], p_expiry date, p_actions text[]) returns void
language plpgsql security definer set search_path = public as $$
declare g grants; v_n int := coalesce(array_length(p_item_ids, 1), 0);
begin
  select * into g from grants where id = p_grant for update;
  perform app.require(g.id is not null and app.may_share(g.athlete_id), 'Only the athlete, their guardian or the lab team approves');
  perform app.require(g.status = 'pending', 'This request is no longer pending');
  perform app.require(app.acting_owner(g.athlete_id) or not app.blocked_by_family(g.athlete_id, g.recipient_account_id), 'The athlete or guardian blocked this person');
  -- Only items that belong to this athlete and are published can be shared.
  perform app.require(not exists (select 1 from unnest(p_item_ids) i where not exists (
    select 1 from records r where r.id = i and r.athlete_id = g.athlete_id and r.visibility = 'published')), 'Items must be this athlete''s published records');
  update grants set status = 'active', item_ids = p_item_ids, expiry = p_expiry, actions = p_actions, approved_by = app.uid(), start = current_date where id = p_grant;
  update invitations set status = 'accepted', used_at = now() where grant_id = p_grant and status = 'pending';
  perform app.notify(g.recipient_account_id, app.athlete_name(g.athlete_id) || ': your request was approved (' || v_n || ' items until ' || p_expiry || ').',
    app.athlete_name(g.athlete_id) || ': طلبك اتوافق عليه (' || v_n || ' عناصر حتى ' || p_expiry || ').');
  if not app.acting_owner(g.athlete_id) then perform app.tell_family_access(g.athlete_id, g.recipient_account_id, p_expiry); end if;
  perform app.audit('approve', 'grant', p_grant, g.athlete_id);
end $$;

create or replace function app.tell_family_access(p_athlete text, p_account text, p_expiry date) returns void language sql security definer set search_path = public as $$
  select app.notify_controllers(p_athlete,
    'The Athlete 360° lab gave ' || app.account_name(p_account) || ' access to ' || app.athlete_name(p_athlete) || '''s passport until ' || p_expiry || '. You can end it any time.',
    'معمل Athlete 360° إدى ' || app.account_name(p_account) || ' صلاحية على جواز ' || app.athlete_name(p_athlete) || ' حتى ' || p_expiry || '. تقدر تنهيها في أي وقت.', '/access')
$$;
revoke all on function app.tell_family_access(text, text, date) from public, anon, authenticated;

create or replace function public.decline_request(p_grant text) returns void language plpgsql security definer set search_path = public as $$
declare g grants;
begin
  select * into g from grants where id = p_grant for update;
  perform app.require(g.id is not null and app.may_share(g.athlete_id), 'Only the athlete, their guardian or the lab team declines');
  perform app.require(g.status = 'pending', 'This request is no longer pending');
  update grants set status = 'declined' where id = p_grant;
  update invitations set status = 'declined', used_at = now() where grant_id = p_grant;
  perform app.notify(g.recipient_account_id, app.athlete_name(g.athlete_id) || ': your request was declined.', app.athlete_name(g.athlete_id) || ': طلبك اترفض.');
  perform app.audit('decline', 'grant', p_grant, g.athlete_id);
end $$;

-- From the athlete or guardian: an offer, open once the professional accepts. From the lab team: open at once.
create or replace function public.offer_grant(p_athlete text, p_recipient_account text, p_recipient_ws text, p_role text,
  p_item_ids text[], p_actions text[], p_expiry date, p_purpose text) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text; v_phone text; v_n int := coalesce(array_length(p_item_ids, 1), 0); v_lab boolean := not app.acting_owner(p_athlete);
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
  select phone into v_phone from accounts where id = p_recipient_account;
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, athlete_id, grant_id)
  values ('grant_offer', app.uid(), app.my_ws(), v_phone, p_recipient_account, p_athlete, v_id);
  perform app.notify(p_recipient_account, app.athlete_name(p_athlete) || ' wants to share ' || v_n || ' items with you.', app.athlete_name(p_athlete) || ' عايز يشاركك ' || v_n || ' عناصر.');
  perform app.audit('invite', 'grant', v_id, p_athlete, 'Offer sent; pending until the recipient accepts');
  return v_id;
end $$;

create or replace function public.revoke_grant(p_grant text) returns void language plpgsql security definer set search_path = public as $$
declare g grants;
begin
  select * into g from grants where id = p_grant;
  perform app.require(g.id is not null and app.may_share(g.athlete_id), 'Only the athlete, their guardian or the lab team ends access');
  update grants set status = 'revoked', revoked_at = now() where id = p_grant;
  update invitations set status = 'revoked' where grant_id = p_grant and status = 'pending';
  perform app.notify(g.recipient_account_id, 'Access to ' || app.athlete_name(g.athlete_id) || '''s passport has ended.', 'انتهت صلاحية الوصول لجواز ' || app.athlete_name(g.athlete_id) || '.');
  if not app.acting_owner(g.athlete_id) then
    perform app.notify_controllers(g.athlete_id, 'The Athlete 360° lab ended ' || app.account_name(g.recipient_account_id) || '''s access to ' || app.athlete_name(g.athlete_id) || '''s passport.',
      'معمل Athlete 360° أنهى صلاحية ' || app.account_name(g.recipient_account_id) || ' على جواز ' || app.athlete_name(g.athlete_id) || '.', '/access');
  end if;
  perform app.audit('revoke', 'grant', p_grant, g.athlete_id);
end $$;
