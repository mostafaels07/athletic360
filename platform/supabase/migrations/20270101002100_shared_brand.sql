-- Shared branding (1 January 2027). The page that an invitation link opens carries the organisation's own logo and colour
-- next to ours, and the whole way happens on that page: number, code, who joins, the organisation's yes.
--   org_brands          a logo and one colour for any organisation. Its office changes them, the lab team for all.
--   join_new            somebody new gets the account, the passport and the request in one step, or nothing.
--   add_organisation    the lab team adds an academy, club, school or group, with a private link for the person who runs it.
--   invite_org_staff    a private link that gives one number a role in an organisation; answer_staff_link is the answer.
-- Same rules as web/src/data/invites.ts. Tests: supabase/tests/07_shared_brand.sql.

alter table public.workspaces drop constraint workspaces_kind_check;
alter table public.workspaces add constraint workspaces_kind_check
  check (kind in ('personal','lab','coach','club','academy','school','group','physio','rehab','university','study'));

-- Organisations that people join, and the work each kind has to give: ORG_KINDS and STAFF_ROLES in invites.ts.
create or replace function app.org_kinds() returns text[] language sql immutable set search_path = '' as $$ select '{club,academy,school,group}'::text[] $$;
create or replace function app.staff_roles(p_kind text) returns text[] language sql immutable set search_path = '' as $$
  select (case when p_kind in ('club','academy','school','group') then '{coach,staff,admin}' when p_kind = 'physio' then '{clinician}'
    when p_kind = 'rehab' then '{clinician,reception}' when p_kind = 'university' then '{researcher,coordinator}' else '{}' end)::text[]
$$;

-- A logo is a small picture that the app has drawn on the device (web/src/data/logo.ts): PNG or WebP, nothing else, and the
-- first bytes must say the same. No SVG, because one can hold a program, and no addresses, because they would tell a stranger who looks.
create or replace function app.logo_ok(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(length(p) <= 120000 and p ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/]{40,}={0,2}$' and case
    when p like 'data:image/png;%' then starts_with(substr(p, 23), 'iVBORw0KGgo')
    else starts_with(substr(p, 24), 'UklGR') and substr(decode(substr(p, 24, 16), 'base64'), 9, 4) = 'WEBP'::bytea end, false)
$$;
create table public.org_brands (
  workspace_id text primary key references public.workspaces(id) on delete cascade,
  colour text check (colour ~ '^#[0-9a-fA-F]{6}$'),
  logo text check (logo is null or app.logo_ok(logo)),
  plate text check (plate ~ '^#[0-9a-fA-F]{6}$'),       -- behind the logo, when it would not show on their colour
  updated_by text references public.accounts(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index on public.org_brands(updated_by);
alter table public.org_brands enable row level security;
alter table public.org_brands force row level security;
revoke all on public.org_brands from anon, authenticated;
grant select (workspace_id, colour, logo, plate) on public.org_brands to authenticated;
create policy org_brands_read on public.org_brands for select to authenticated using (true);   -- it is made to be shown

create or replace function public.save_brand(p_workspace text, p_colour text, p_logo text, p_plate text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.runs_org(p_workspace) and exists (select 1 from workspaces where id = p_workspace and kind not in ('personal','study','lab')), 'Only the organisation''s office or the lab team changes this');
  perform app.require(coalesce(p_colour, '#000000') ~ '^#[0-9a-fA-F]{6}$' and coalesce(p_plate, '#000000') ~ '^#[0-9a-fA-F]{6}$', 'Choose a colour');
  perform app.require(p_logo is null or app.logo_ok(p_logo), 'This picture cannot be used. Choose the logo again');
  perform app.require((select count(*) from audit where target_type = 'brand' and target_id = p_workspace and at > now() - interval '1 day') < 50, 'Changed many times today. Try again tomorrow');
  insert into org_brands (workspace_id, colour, logo, plate, updated_by) values (p_workspace, p_colour, p_logo, p_plate, app.uid())
  on conflict (workspace_id) do update set colour = excluded.colour, logo = excluded.logo, plate = excluded.plate, updated_by = excluded.updated_by, updated_at = now();
  perform app.audit('update', 'brand', p_workspace);
end $$;

-- What a link says ------------------------------------------------------------------------------
-- The number somebody has just confirmed with a code, also before they have an account.
create or replace function app.confirmed_phone() returns text language sql stable security definer set search_path = public as $$
  select coalesce(app.my_phone(), (select nullif(app.phone_from_auth(phone), '') from auth.users where id = auth.uid() and phone_confirmed_at is not null))
$$;
-- Before anyone signs in: who invites, in their own colours, and nothing about the person invited. An unknown link: nothing.
create or replace function public.link_info(p_link text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare l invite_links; i invitations; w workspaces; t teams; v_org jsonb; v_yours boolean; v_clinic boolean;
begin
  select * into l from invite_links where id = p_link;
  if l.id is null then
    -- The lab's own team is invited on its Team page, not with a link.
    select x.* into i from invitations x join workspaces o on o.id = x.from_workspace_id
      where x.id = p_link and (x.purpose in ('affiliation','claim_passport') or (x.purpose = 'staff' and x.role is not null and o.kind <> 'lab'));
    if i.id is null then return null; end if;
  end if;
  select * into w from workspaces where id = coalesce(l.workspace_id, i.from_workspace_id);
  select * into t from teams where id = l.team_id;
  v_org := jsonb_build_object('workspaceId', w.id, 'name', w.name, 'nameAr', coalesce(w.name_ar, w.name), 'orgKind', w.kind, 'sports', case when t.sport is null then w.sports else array[t.sport] end,
    'brand', coalesce((select jsonb_build_object('colour', colour, 'logo', logo, 'plate', plate) from org_brands where workspace_id = w.id), '{}'));
  if l.id is not null then
    return jsonb_strip_nulls(v_org || jsonb_build_object('kind', 'group', 'team', t.name, 'state', case when l.ended_at is null and l.expires_at > now() then 'open' else 'ended' end));
  end if;
  v_clinic := i.purpose = 'claim_passport';
  v_yours := case when app.confirmed_phone() is not null then coalesce(i.recipient_account_id = app.uid(), false) or i.recipient_contact = app.confirmed_phone() end;
  return jsonb_strip_nulls(v_org || jsonb_build_object('kind', case when i.purpose = 'staff' then 'staff' else 'person' end, 'role', case when i.purpose = 'staff' then i.role end,
    'from', case when v_clinic then app.account_name(i.from_account_id) end, 'clinic', v_clinic,
    'ends', right(i.recipient_contact, 2), 'yours', v_yours, 'note', case when v_yours then nullif(i.note, '') end, 'forAthlete', case when v_yours then i.athlete_id end,
    'state', case when i.status = 'pending' and i.expires_at > now() then 'open' when i.status in ('accepted','declined') then 'used' else 'ended' end));
end $$;

-- Somebody new, in one step ------------------------------------------------------------------------
-- The account for the number that was confirmed. Everything that makes an account comes through here.
create or replace function app.new_account(p_name text, p_locale text) returns text language plpgsql security definer set search_path = public as $$
declare v_auth uuid := auth.uid(); v_acc text; v_phone text;
begin
  perform app.require(exists (select 1 from auth.users where id = v_auth), 'Sign in with your phone first');
  perform app.require(app.name_ok(p_name, 2, 80), 'Enter your name, letters only');
  perform app.require(not exists (select 1 from accounts where auth_user_id = v_auth), 'Account already exists');
  select phone into v_phone from auth.users where id = v_auth and phone_confirmed_at is not null;
  perform app.require(app.phone_from_auth(v_phone) <> '', 'Sign in with your phone first');
  insert into accounts (auth_user_id, name, phone, locale, verified_at) values (v_auth, trim(p_name), app.phone_from_auth(v_phone), p_locale, now()) returning id into v_acc;
  perform app.audit('create', 'account', v_acc);
  return v_acc;
end $$;
create or replace function public.create_account(p_name text, p_kind text, p_locale text default 'ar') returns text language plpgsql security definer set search_path = public as $$
declare v_acc text; v_ws text; v_m text;
begin
  perform app.require(p_kind in ('self','guardian'), 'Unknown account kind');
  v_acc := app.new_account(p_name, p_locale);
  insert into workspaces (kind, name) values ('personal', trim(p_name)) returning id into v_ws;
  insert into memberships (account_id, workspace_id, role) values (v_acc, v_ws, case p_kind when 'self' then 'athlete' else 'guardian' end) returning id into v_m;
  update accounts set active_membership_id = v_m where id = v_acc;
  return v_acc;
end $$;

create or replace function public.join_new(p_link text, p_name text, p_locale text, p_first text, p_last text, p_dob date, p_sex text, p_sport text, p_relationship text) returns text
language plpgsql security definer set search_path = public as $$
declare v jsonb := public.link_info(p_link); v_id text;
begin
  perform app.require(v ->> 'state' = 'open' and (v ->> 'kind' = 'group' or (v ->> 'kind' = 'person' and (v ->> 'yours')::boolean)), 'This link has ended. Ask for a new one');
  if app.uid() is null then perform public.create_account(p_name, p_relationship, p_locale);
  elsif app.my_role() is null or app.my_role() not in ('athlete','guardian') then perform public.open_own_space(p_relationship); end if;   -- opened at work
  -- Tapped twice, or again after the connection dropped: the same passport, not a second one.
  select a.id into v_id from athletes a join authorities u on u.athlete_id = a.id where u.controller_account_id = app.uid() and u.revoked_at is null
    and a.first_name = app.clean_name(p_first) and a.last_name = app.clean_name(p_last) and a.dob = p_dob limit 1;
  if v_id is null then v_id := public.create_passport(p_first, p_last, p_dob, p_sex, p_sport, p_relationship); end if;
  if v ->> 'kind' = 'group' then perform public.request_join(p_link, array[v_id]); else perform public.respond_link(p_link, array[v_id], true); end if;
  return v_id;
end $$;

-- The same as before, and the news opens the page they asked from, which now closes its circle.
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
      case when p_accept then coalesce(w.name_ar, w.name) || ' وافقت على ' || v_name || '.' else coalesce(w.name_ar, w.name) || ' ماوافقتش على ' || v_name || '. من فضلك اسألهم.' end, '/join/' || j.link_id);
    perform app.audit(case when p_accept then 'approve' else 'decline' end, 'join_request', j.id, j.athlete_id, w.name);
  end loop;
end $$;

-- The office: one list of the organisations that people join ------------------------------------------
create or replace function public.make_invite_link(p_workspace text, p_team text, p_days int) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  perform app.require(app.runs_org(p_workspace) and exists (select 1 from workspaces where id = p_workspace and kind = any(app.org_kinds())), 'Only the organisation''s office or the lab team makes this link');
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
create or replace function public.invite_person(p_name text, p_contact text, p_note text) returns text
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_id text; v_name text := nullif(trim(coalesce(p_name, '')), ''); v_purpose text := case when m.role = 'clinician' then 'claim_passport' else 'affiliation' end;
begin
  perform app.require(m.role = 'clinician' or (m.role in ('admin','staff') and exists (select 1 from workspaces where id = m.workspace_id and kind = any(app.org_kinds()))),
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

-- People who work in an organisation --------------------------------------------------------------------
-- Its administrator (the coordinator of a university), and the lab team for all of them.
create or replace function app.hires(p_ws text) returns boolean language sql stable security definer set search_path = public as $$
  select app.is_lab() or (app.my_ws() = p_ws and app.my_role() in ('admin','coordinator'))
$$;
create or replace function public.invite_org_staff(p_workspace text, p_role text, p_name text, p_contact text) returns text
language plpgsql security definer set search_path = public as $$
declare w workspaces; v_id text; v_to text; v_phone text := app.phone(p_contact); v_name text := nullif(app.clean_name(coalesce(p_name, '')), '');
begin
  select * into w from workspaces where id = p_workspace for update;
  perform app.require(w.id is not null and app.hires(w.id), 'Only the organisation''s administrator or the lab team adds people to its team');
  perform app.require(p_role = any(app.staff_roles(w.kind)), 'Choose the role');
  perform app.require(v_name is null or app.name_ok(v_name, 1, 80), 'Enter the name, letters only');
  perform app.require(v_phone <> '', 'Enter the full mobile number');
  perform app.require((select count(*) from invitations where from_account_id = app.uid() and created_at > now() - interval '1 day') < 200, 'Too many invitations today');
  -- Asking again for a number that is still waiting: the same link, with more time.
  update invitations set expires_at = now() + interval '14 days', role = p_role, recipient_name = coalesce(v_name, recipient_name), from_account_id = app.uid()
    where id = (select id from invitations where purpose = 'staff' and role is not null and from_workspace_id = w.id and recipient_contact = v_phone and status = 'pending' order by created_at desc limit 1) returning id into v_id;
  if v_id is null then
    select id into v_to from accounts where phone = v_phone;
    insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, recipient_name, role)
    values ('staff', app.uid(), w.id, v_phone, v_to, v_name, p_role) returning id into v_id;
    if v_to is not null then perform app.notify(v_to, w.name || ' wants you on its team.', coalesce(w.name_ar, w.name) || ' عايزينك في فريقهم.', '/join/' || v_id); end if;
  end if;
  perform app.audit('invite', 'invitation', v_id, null, 'staff');
  return v_id;
end $$;

-- The answer. Somebody new gets an account for the number they have just confirmed, without a space of their own.
create or replace function public.answer_staff_link(p_invitation text, p_accept boolean, p_name text, p_locale text) returns void
language plpgsql security definer set search_path = public as $$
declare i invitations; w workspaces; v_m text;
begin
  select * into i from invitations where id = p_invitation and purpose = 'staff' for update;
  select * into w from workspaces where id = i.from_workspace_id;
  perform app.require(i.role = any(app.staff_roles(w.kind)) and (coalesce(i.recipient_account_id = app.uid(), false) or i.recipient_contact = app.confirmed_phone()), 'Not an invitation to you');
  perform app.require(i.status = 'pending' and i.expires_at > now(), 'This invitation has ended');
  -- Whoever sent it must still be somebody who may.
  perform app.require(exists (select 1 from memberships m join workspaces o on o.id = m.workspace_id where m.account_id = i.from_account_id and m.status = 'active'
    and ((o.id = w.id and m.role in ('admin','coordinator')) or (o.kind = 'lab' and m.role in ('lab_admin','tester','reception')))), 'This invitation is no longer valid');
  if p_accept then
    if app.uid() is null then perform app.new_account(p_name, p_locale); end if;
    select id into v_m from memberships where account_id = app.uid() and workspace_id = w.id and role = i.role and status = 'active';
    if v_m is null then insert into memberships (account_id, workspace_id, role) values (app.uid(), w.id, i.role) returning id into v_m; end if;
    update accounts set active_membership_id = v_m where id = app.uid();
  end if;
  update invitations set status = case when p_accept then 'accepted' else 'declined' end, used_at = now(), recipient_account_id = coalesce(app.uid(), recipient_account_id) where id = i.id;
  perform app.notify(i.from_account_id, coalesce(app.account_name(app.uid()), i.recipient_name, 'The person you invited') || case when p_accept then ' joined ' else ' declined to join ' end || w.name || '.',
    coalesce(app.account_name(app.uid()), i.recipient_name, 'الشخص اللي دعيته') || case when p_accept then ' انضم لـ ' else ' رفض الانضمام لـ ' end || coalesce(w.name_ar, w.name) || '.',
    case when exists (select 1 from memberships m join workspaces o on o.id = m.workspace_id where m.account_id = i.from_account_id and m.status = 'active' and o.kind = 'lab') then '/people/organisations' else '/staff' end);
  perform app.audit(case when p_accept then 'accept' else 'decline' end, 'invitation', i.id);
end $$;

create or replace function public.cancel_invitation(p_invitation text) returns void language plpgsql security definer set search_path = public as $$
begin
  update invitations set status = 'revoked' where id = p_invitation and status = 'pending' and athlete_id is null and (
    (purpose in ('affiliation','claim_passport') and (from_account_id = app.uid() or (purpose = 'affiliation' and app.runs_org(from_workspace_id))))
    or (purpose = 'staff' and role is not null and app.hires(from_workspace_id)));
  perform app.require(found, 'Not an open invitation of yours');
  perform app.audit('revoke', 'invitation', p_invitation);
end $$;

-- An administrator ends the access of somebody in their own organisation. The lab team does it for any organisation, so that
-- a wrong number can be put right; its own team stays with head office.
create or replace function public.end_staff(p_membership text) returns void language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); t memberships;
begin
  select * into t from memberships where id = p_membership;
  perform app.require(t.id is not null and t.id <> m.id and ((m.role in ('admin','lab_admin','coordinator') and t.workspace_id = m.workspace_id)
    or (app.is_lab() and exists (select 1 from workspaces w where w.id = t.workspace_id and t.role = any(app.staff_roles(w.kind))))), 'Only their administrator or the lab team ends this');
  update memberships set status = 'ended', "end" = current_date where id = p_membership;
  -- Their grants in this workspace stop working at once (grants are tied to person AND workspace).
  update accounts set active_membership_id = null where active_membership_id = p_membership;
  perform app.audit('update', 'membership', p_membership, null, 'Staff access ended');
end $$;

-- A new organisation -----------------------------------------------------------------------------------
create or replace function public.add_organisation(p_kind text, p_name text, p_name_ar text, p_sports text[], p_colour text, p_logo text, p_plate text, p_admin_name text, p_admin_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ws text; v_name text := app.clean_name(p_name); v_ar text := app.clean_name(p_name_ar);
begin
  perform app.require(app.is_lab(), 'Only the lab team adds an organisation');
  perform app.require(p_kind = any(app.org_kinds()), 'Choose what it is');
  perform app.require(app.name_ok(p_name, 2, 80) and app.name_ok(p_name_ar, 2, 80), 'Enter both names, letters only');
  perform app.require(cardinality(p_sports) between 1 and 12 and not exists (select 1 from unnest(p_sports) x where not coalesce(app.key_ok(x), false)), 'Choose at least one sport');
  perform app.require(app.name_ok(p_admin_name, 2, 80), 'Enter the name of the person who runs it');
  perform app.require(not exists (select 1 from workspaces where kind = any(app.org_kinds()) and (name = v_name or name_ar = v_ar)), 'It is already on the platform');
  perform app.require((select count(*) from audit where actor_account_id = app.uid() and target_type = 'organisation' and at > now() - interval '1 day') < 50, 'Too many organisations today');
  insert into workspaces (kind, name, name_ar, verified_at, sports) values (p_kind, v_name, v_ar, now(), p_sports) returning id into v_ws;
  perform app.audit('create', 'organisation', v_ws, null, v_name);
  perform public.save_brand(v_ws, p_colour, p_logo, p_plate);
  return jsonb_build_object('workspaceId', v_ws, 'invitationId', public.invite_org_staff(v_ws, 'admin', p_admin_name, p_admin_phone));
end $$;

do $$ declare f text; begin
  foreach f in array array['save_brand(text,text,text,text)','join_new(text,text,text,text,text,date,text,text,text)','invite_org_staff(text,text,text,text)',
    'answer_staff_link(text,boolean,text,text)','add_organisation(text,text,text,text[],text,text,text,text,text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function app.org_kinds(), app.staff_roles(text), app.logo_ok(text), app.confirmed_phone(), app.new_account(text,text), app.hires(text) from public, anon, authenticated;
