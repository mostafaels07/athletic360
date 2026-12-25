-- Invitation links that staff send from their own WhatsApp. The platform sends nothing by itself.
--   Group link (the main way): one link for an academy, club or school, or for one of its teams. The office shares it
--     in its WhatsApp group; each person signs in with their own number and asks to join; the office approves each name.
--   Private link: for one mobile number, works once. Its address is the id of the invitation.
-- Opening a link never uses it up: WhatsApp opens links itself to draw the preview. Joining shares names only, no results.
-- Same rules as web/src/data/invites.ts.

create table public.invite_links (
  id text primary key default 'g' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),   -- the address of the link, impossible to guess
  workspace_id text not null references public.workspaces(id) on delete cascade,
  team_id text references public.teams(id) on delete cascade,      -- who joins with it goes to this team; empty: the whole organisation
  created_by text not null default 'acc_deleted' references public.accounts(id) on delete set default,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz
);
create index on public.invite_links(workspace_id);
create index on public.invite_links(team_id);
create index on public.invite_links(created_by);

create table public.join_requests (
  id text primary key default app.new_id('jr'),
  link_id text not null references public.invite_links(id) on delete cascade,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  team_id text references public.teams(id) on delete set null,
  athlete_id text not null references public.athletes(id) on delete cascade,
  asked_by text not null default 'acc_deleted' references public.accounts(id) on delete set default,
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','accepted','declined','withdrawn')),
  decided_by text references public.accounts(id) on delete set null,
  decided_at timestamptz
);
create unique index join_requests_once on public.join_requests(workspace_id, athlete_id) where status = 'pending';
create index on public.join_requests(athlete_id);
create index on public.join_requests(link_id);
create index on public.join_requests(team_id);
create index on public.join_requests(asked_by);
create index on public.join_requests(decided_by);

alter table public.invitations add column recipient_name text;   -- as the sender typed it

-- The office of an organisation (its administrators and staff), and the lab team for all of them.
create or replace function app.runs_org(p_ws text) returns boolean language sql stable security definer set search_path = public as $$
  select app.is_lab() or (app.my_ws() = p_ws and app.my_role() in ('admin','staff'))
$$;

do $$ declare t text; begin
  foreach t in array array['invite_links','join_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy invite_links_read on public.invite_links for select to authenticated using ((select app.is_lab()) or app.runs_org(workspace_id));
create policy join_requests_read on public.join_requests for select to authenticated using ((select app.is_lab()) or app.runs_org(workspace_id) or app.controls(athlete_id));

-- While someone asks to join, the office sees who it is (name, age, sport, and the parent's name). Results still need a grant.
create or replace function app.can_see_athlete(p_athlete text) returns boolean language sql stable security definer set search_path = public as $$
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
    or exists (select 1 from join_requests j where j.athlete_id = p_athlete and j.status = 'pending' and app.runs_org(j.workspace_id))
  )
$$;
create or replace function app.visible_accounts() returns setof text
language sql stable security definer set search_path = public as $$
  select id from accounts where app.is_lab()
  union select app.visible_accounts_base()
  union select blocked_account_id from account_blocks where account_id = app.uid()
  union select asked_by from join_requests where status = 'pending' and app.runs_org(workspace_id)
$$;

-- What a link says before anyone signs in: who invites, nothing about the person invited. An unknown link: nothing.
create or replace function public.link_info(p_link text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare l invite_links; i invitations; w workspaces; v_yours boolean;
begin
  select * into l from invite_links where id = p_link;
  if l.id is not null then
    select * into w from workspaces where id = l.workspace_id;
    return jsonb_build_object('kind', 'group', 'workspaceId', w.id, 'name', w.name, 'nameAr', coalesce(w.name_ar, w.name), 'orgKind', w.kind,
      'team', (select name from teams where id = l.team_id), 'state', case when l.ended_at is null and l.expires_at > now() then 'open' else 'ended' end);
  end if;
  select * into i from invitations where id = p_link and purpose in ('affiliation','claim_passport');
  if i.id is null then return null; end if;
  select * into w from workspaces where id = i.from_workspace_id;
  v_yours := case when app.uid() is not null then coalesce(i.recipient_account_id = app.uid(), false) or i.recipient_contact = app.my_phone() end;
  return jsonb_strip_nulls(jsonb_build_object('kind', 'person', 'workspaceId', w.id, 'name', w.name, 'nameAr', coalesce(w.name_ar, w.name), 'orgKind', w.kind,
    'from', case when i.purpose = 'claim_passport' then app.account_name(i.from_account_id) end, 'clinic', i.purpose = 'claim_passport',
    'ends', right(i.recipient_contact, 2), 'yours', v_yours, 'note', case when v_yours then nullif(i.note, '') end, 'forAthlete', case when v_yours then i.athlete_id end,
    'state', case when i.status = 'pending' and i.expires_at > now() then 'open' when i.status in ('accepted','declined') then 'used' else 'ended' end));
end $$;

-- The office's side -----------------------------------------------------------------------------
-- One open link for each team, and one for the whole organisation: asking again gives the same link more time.
create or replace function public.make_invite_link(p_workspace text, p_team text, p_days int) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  perform app.require(app.runs_org(p_workspace) and exists (select 1 from workspaces where id = p_workspace and kind in ('club','academy','school')), 'Only the organisation''s office or the lab team makes this link');
  perform app.require(p_team is null or exists (select 1 from teams where id = p_team and workspace_id = p_workspace), 'Team is not in this organisation');
  perform app.require(p_days in (7, 30, 90), 'Choose 7, 30 or 90 days');
  perform 1 from workspaces where id = p_workspace for update;
  update invite_links set expires_at = now() + make_interval(days => p_days)
    where workspace_id = p_workspace and team_id is not distinct from p_team and ended_at is null and expires_at > now() returning id into v_id;
  if v_id is null then
    insert into invite_links (workspace_id, team_id, created_by, expires_at) values (p_workspace, p_team, app.uid(), now() + make_interval(days => p_days)) returning id into v_id;
  end if;
  perform app.audit('invite', 'invite_link', v_id, null, p_days || ' days');
  return v_id;
end $$;

create or replace function public.stop_invite_link(p_link text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require(exists (select 1 from invite_links where id = p_link and app.runs_org(workspace_id)), 'Not your link');
  update invite_links set ended_at = now() where id = p_link and ended_at is null;
  perform app.audit('revoke', 'invite_link', p_link);
end $$;

create or replace function app.join_org(p_athlete text, p_ws text, p_team text) returns void language plpgsql security definer set search_path = public as $$
begin
  update affiliations set status = 'accepted', team_id = coalesce(p_team, team_id) where athlete_id = p_athlete and workspace_id = p_ws and status in ('pending','accepted');
  if not found then
    insert into affiliations (athlete_id, workspace_id, team_id, season, status) values (p_athlete, p_ws, p_team, (select season from teams where id = p_team), 'accepted');
  end if;
end $$;

create or replace function public.decide_joins(p_requests text[], p_accept boolean, p_team text) returns void
language plpgsql security definer set search_path = public as $$
declare j join_requests; w workspaces; v_team text; v_name text;
begin
  perform app.require(coalesce(array_length(p_requests, 1), 0) between 1 and 200, 'Tick at least one name');
  for j in select * from join_requests where id = any(p_requests) order by id for update loop
    perform app.require(app.runs_org(j.workspace_id), 'Only the organisation''s office or the lab team approves');
    continue when j.status <> 'pending';   -- someone else in the office was quicker
    v_team := coalesce(p_team, j.team_id);
    perform app.require(v_team is null or exists (select 1 from teams where id = v_team and workspace_id = j.workspace_id), 'Team is not in this organisation');
    select * into w from workspaces where id = j.workspace_id;
    v_name := app.athlete_name(j.athlete_id);
    update join_requests set status = case when p_accept then 'accepted' else 'declined' end, team_id = v_team, decided_by = app.uid(), decided_at = now() where id = j.id;
    if p_accept then perform app.join_org(j.athlete_id, j.workspace_id, v_team); end if;
    perform app.notify_controllers(j.athlete_id,
      case when p_accept then w.name || ' approved ' || v_name || '.' else w.name || ' did not approve ' || v_name || '. Please ask them.' end,
      case when p_accept then coalesce(w.name_ar, w.name) || ' وافقت على ' || v_name || '.' else coalesce(w.name_ar, w.name) || ' ماوافقتش على ' || v_name || '. من فضلك اسألهم.' end, '/access');
    perform app.audit(case when p_accept then 'approve' else 'decline' end, 'join_request', j.id, j.athlete_id, w.name);
  end loop;
end $$;

-- A private link for one mobile number. Asking again for a number that is still waiting gives the same link more time.
create or replace function public.invite_person(p_name text, p_contact text, p_note text) returns text
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_id text; v_name text := nullif(trim(coalesce(p_name, '')), ''); v_purpose text := case when m.role = 'clinician' then 'claim_passport' else 'affiliation' end;
begin
  perform app.require(m.role = 'clinician' or (m.role in ('admin','staff') and exists (select 1 from workspaces where id = m.workspace_id and kind in ('club','academy','school'))),
    'Only a clinician or an organisation''s office sends this');
  perform app.require(v_name is null or app.name_ok(v_name, 1, 80), 'Enter the name, letters only');
  perform app.require((select count(*) from invitations where from_account_id = m.account_id and created_at > now() - interval '1 day') < 200, 'Too many invitations today. Use a group link');
  perform app.require(length(coalesce(p_note, '')) <= 1000, 'Keep the note under 1,000 characters');
  update invitations set expires_at = now() + interval '14 days', recipient_name = coalesce(v_name, recipient_name), note = coalesce(nullif(p_note, ''), note)
    where id = (select id from invitations where from_workspace_id = m.workspace_id and recipient_contact = app.phone(p_contact) and purpose = v_purpose and athlete_id is null
      and status = 'pending' and (v_purpose = 'affiliation' or from_account_id = m.account_id) order by created_at desc limit 1) returning id into v_id;
  if v_id is null then
    v_id := public.invite(v_purpose, p_contact, p_note);
    update invitations set recipient_name = v_name where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.cancel_invitation(p_invitation text) returns void language plpgsql security definer set search_path = public as $$
begin
  update invitations set status = 'revoked' where id = p_invitation and status = 'pending' and athlete_id is null and purpose in ('affiliation','claim_passport')
    and (from_account_id = app.uid() or (purpose = 'affiliation' and app.runs_org(from_workspace_id)));
  perform app.require(found, 'Not an open invitation of yours');
  perform app.audit('revoke', 'invitation', p_invitation);
end $$;

-- The family's side -----------------------------------------------------------------------------
-- Someone who only works here (a coach whose child plays too) gets a space of their own, next to the work role.
create or replace function public.open_own_space(p_kind text) returns void language plpgsql security definer set search_path = public as $$
declare v_m text; v_ws text;
begin
  perform app.require(app.uid() is not null and p_kind in ('self','guardian'), 'Sign in first');
  perform 1 from accounts where id = app.uid() for update;
  select id into v_m from memberships where account_id = app.uid() and role in ('athlete','guardian') and status = 'active' order by (role = 'guardian') = (p_kind = 'guardian') desc limit 1;
  if v_m is null then
    insert into workspaces (kind, name) values ('personal', app.account_name(app.uid())) returning id into v_ws;
    insert into memberships (account_id, workspace_id, role) values (app.uid(), v_ws, case p_kind when 'self' then 'athlete' else 'guardian' end) returning id into v_m;
    perform app.audit('create', 'membership', v_m);
  end if;
  update accounts set active_membership_id = v_m where id = app.uid();
end $$;

create or replace function public.request_join(p_link text, p_athletes text[]) returns void
language plpgsql security definer set search_path = public as $$
declare l invite_links; x text; v_id text; v_new int := 0;
begin
  select * into l from invite_links where id = p_link;
  perform app.require(l.id is not null and l.ended_at is null and l.expires_at > now(), 'This link has ended. Ask for a new one');
  perform app.require(coalesce(array_length(p_athletes, 1), 0) between 1 and 10, 'Choose who joins');
  perform app.require((select count(*) from join_requests where workspace_id = l.workspace_id and status = 'pending') < 1000, 'Too many people are waiting. Try again later');
  foreach x in array p_athletes loop
    perform app.require(app.acting_owner(x), 'Only the athlete, or the parent of a child, asks to join');
    continue when exists (select 1 from affiliations where athlete_id = x and workspace_id = l.workspace_id and status = 'accepted');
    perform app.require((select count(*) from join_requests where workspace_id = l.workspace_id and athlete_id = x and created_at > now() - interval '30 days') < 3, 'Asked three times already. Please speak to them');
    v_id := null;
    insert into join_requests (link_id, workspace_id, team_id, athlete_id, asked_by) values (l.id, l.workspace_id, l.team_id, x, app.uid()) on conflict do nothing returning id into v_id;
    if v_id is not null then v_new := v_new + 1; perform app.audit('create', 'join_request', v_id, x); end if;
  end loop;
  -- One line for the office, however many people ask before someone looks.
  if v_new > 0 then
    perform app.notify(o.account_id, 'People are waiting for you to approve their names.', 'فيه ناس مستنية توافق على أساميهم.', '/invites')
    from (select distinct m.account_id from memberships m where m.workspace_id = l.workspace_id and m.role in ('admin','staff') and m.status = 'active'
      and not exists (select 1 from notifications n where n.account_id = m.account_id and n.link = '/invites' and not n.read and n.at > now() - interval '1 day')) o;
  end if;
end $$;

create or replace function public.withdraw_join(p_request text) returns void language plpgsql security definer set search_path = public as $$
declare j join_requests;
begin
  select * into j from join_requests where id = p_request for update;
  perform app.require(j.id is not null and app.acting_owner(j.athlete_id), 'Only the athlete, or the parent of a child, takes this back');
  perform app.require(j.status = 'pending', 'They already answered');
  update join_requests set status = 'withdrawn', decided_by = app.uid(), decided_at = now() where id = p_request;
  perform app.audit('revoke', 'join_request', p_request, j.athlete_id);
end $$;

-- The answer to a private link. The organisation chose this number, so saying yes is enough. For a clinician, yes also
-- opens the clinical file for 12 weeks; earlier results stay closed until the family shares them.
create or replace function public.respond_link(p_invitation text, p_athletes text[], p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare i invitations; x text; v_n int := coalesce(array_length(p_athletes, 1), 0); v_g text;
begin
  select * into i from invitations where id = p_invitation for update;
  perform app.require(i.id is not null and i.purpose in ('affiliation','claim_passport') and i.athlete_id is null
    and (i.recipient_account_id = app.uid() or i.recipient_contact = app.my_phone()), 'Not an invitation to you');
  perform app.require(i.status = 'pending' and i.expires_at > now(), 'This invitation is no longer open');
  if p_accept then
    perform app.require(v_n between 1 and case when i.purpose = 'claim_passport' then 1 else 10 end, 'Choose who joins');
    foreach x in array p_athletes loop
      perform app.require(app.acting_owner(x), 'Only the athlete, or the parent of a child, accepts');
      if i.purpose = 'affiliation' then
        perform app.join_org(x, i.from_workspace_id, null);
        update join_requests set status = 'accepted', decided_by = app.uid(), decided_at = now() where athlete_id = x and workspace_id = i.from_workspace_id and status = 'pending';
      elsif exists (select 1 from memberships where account_id = i.from_account_id and workspace_id = i.from_workspace_id and role = 'clinician' and status = 'active') then
        insert into grants (athlete_id, recipient_account_id, recipient_workspace_id, role, purpose, actions, expiry, approved_by, status)
        values (x, i.from_account_id, i.from_workspace_id, 'clinician', 'Treatment', '{read,write_episode}', current_date + 84, app.uid(), 'active') returning id into v_g;
        perform app.audit('approve', 'grant', v_g, x);
      else perform app.require(false, 'This invitation is no longer valid'); end if;
      perform app.audit('accept', 'invitation', i.id, x);
    end loop;
  else perform app.audit('decline', 'invitation', i.id); end if;
  update invitations set status = case when p_accept then 'accepted' else 'declined' end, used_at = now(), recipient_account_id = app.uid(), athlete_id = case when p_accept then p_athletes[1] end where id = i.id;
  perform app.notify(i.from_account_id, 'An invitation you sent was ' || case when p_accept then 'accepted.' else 'declined.' end, 'دعوة بعتها ' || case when p_accept then 'اتقبلت.' else 'اترفضت.' end,
    case when i.purpose = 'claim_passport' then null else '/invites' end);
end $$;

-- Leaving an organisation, or being taken off its list: its people lose their access to this passport at once.
create or replace function public.end_affiliation(p_affiliation text) returns void language plpgsql security definer set search_path = public as $$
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
  if v_family then
    insert into notifications (account_id, text, text_ar, link, from_account_id, athlete_id)
    select distinct m.account_id, v_name || ' left ' || w.name || '.', v_name || ' ساب ' || coalesce(w.name_ar, w.name) || '.', '/teams', app.uid(), a.athlete_id
    from memberships m where m.workspace_id = a.workspace_id and m.role in ('admin','staff') and m.status = 'active';
  else
    perform app.notify_controllers(a.athlete_id, v_name || ' is no longer on the list of ' || w.name || '. Their people cannot open the passport any more.',
      v_name || ' مابقاش في قائمة ' || coalesce(w.name_ar, w.name) || '. ناسهم مابقوش يقدروا يفتحوا الجواز.', '/access');
  end if;
  perform app.audit('revoke', 'affiliation', a.id, a.athlete_id, w.name);
end $$;

do $$ declare f text; begin
  foreach f in array array['link_info(text)','make_invite_link(text,text,int)','stop_invite_link(text)','decide_joins(text[],boolean,text)','invite_person(text,text,text)','cancel_invitation(text)',
    'open_own_space(text)','request_join(text,text[])','withdraw_join(text)','respond_link(text,text[],boolean)','end_affiliation(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
grant execute on function public.link_info(text) to anon;   -- the only thing the platform answers before sign-in
revoke all on function app.runs_org(text), app.join_org(text,text,text) from public, anon, authenticated;
grant execute on function app.runs_org(text) to authenticated;
