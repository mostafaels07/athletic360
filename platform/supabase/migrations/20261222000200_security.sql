-- Athlete 360° core platform: who can read what.
-- Same rules as platform/web/src/data/access.ts, enforced by the database.
-- A role sets a limit; a grant decides actual access. Everything not allowed here is refused.

-- The signed-in account: the account linked to the Supabase Auth user making the request.
create or replace function app.uid() returns text language sql stable security definer set search_path = public as
$$ select id from accounts where auth_user_id = auth.uid() $$;

-- The membership (role + workspace) the person chose for this session, if it is still active.
create or replace function app.me() returns public.memberships
language sql stable security definer set search_path = public as $$
  select m.* from accounts a join memberships m on m.id = a.active_membership_id
  where a.id = app.uid() and m.account_id = a.id and m.status = 'active'
$$;
create or replace function app.my_role() returns text language sql stable as $$ select (app.me()).role $$;
create or replace function app.my_ws() returns text language sql stable as $$ select (app.me()).workspace_id $$;

-- Does this account control the athlete's passport (self, or verified guardian still valid)?
create or replace function app.controls(p_athlete text, p_account text default app.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from authorities
    where athlete_id = p_athlete and controller_account_id = p_account and verified_at is not null
      and revoked_at is null and (valid_until is null or valid_until >= current_date))
$$;

-- Is the person acting as the athlete or guardian right now, for an athlete they control?
create or replace function app.acting_owner(p_athlete text) returns boolean language sql stable as $$
  select app.my_role() in ('athlete','guardian') and app.controls(p_athlete)
$$;

create or replace function app.grant_live(g public.grants) returns boolean language sql stable as $$
  select g.status = 'active' and g.revoked_at is null and g.start <= current_date and g.expiry >= current_date
$$;

-- Live grants usable in this session: right person AND right workspace.
create or replace function app.my_live_grants(p_athlete text default null) returns setof public.grants
language sql stable security definer set search_path = public as $$
  select g.* from grants g
  where app.grant_live(g) and g.recipient_account_id = app.uid() and g.recipient_workspace_id = app.my_ws()
    and (p_athlete is null or g.athlete_id = p_athlete)
$$;

create or replace function app.grant_covers(g public.grants, r public.records) returns boolean language sql stable as $$
  select r.id = any(g.item_ids)
    or ('read_new_tests' = any(g.actions) and r.type in ('test_result','report') and r.visibility = 'published'
        and coalesce(r.published_at, r.date) >= g.start)
    or (g.episode_id is not null and r.episode_id = g.episode_id and r.workspace_id = g.recipient_workspace_id)
$$;

-- canRead() from access.ts.
create or replace function app.can_read_record(r public.records) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare m memberships := app.me();
begin
  if m.id is null then return false; end if;
  if m.role in ('reception','researcher','coordinator') then return false; end if;
  if m.role in ('athlete','guardian') and app.controls(r.athlete_id) then
    return r.visibility = 'published' or r.author_account_id = m.account_id;
  end if;
  if r.author_account_id = m.account_id and r.workspace_id = m.workspace_id then return true; end if;
  if m.role in ('tester','lab_admin') and r.workspace_id = m.workspace_id then return true; end if;
  return exists (select 1 from app.my_live_grants(r.athlete_id) g where 'read' = any(g.actions) and app.grant_covers(g, r));
end $$;

-- canDo(): the live grant that allows an action on an athlete, if any.
create or replace function app.can_do(p_athlete text, p_action text) returns text
language sql stable security definer set search_path = public as $$
  select g.id from app.my_live_grants(p_athlete) g where p_action = any(g.actions) limit 1
$$;

create or replace function app.is_lab() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspaces w where w.id = app.my_ws() and w.kind = 'lab')
    and app.my_role() in ('tester','lab_admin','reception')
$$;

-- Who can see an athlete's name and code: the person, professionals with a live grant,
-- organisations the athlete accepted (not reception or research), and lab staff (check-in, import).
create or replace function app.can_see_athlete(p_athlete text) returns boolean
language sql stable security definer set search_path = public as $$
  select (app.me()).id is not null and (
    app.controls(p_athlete)
    or exists (select 1 from app.my_live_grants(p_athlete))
    or (app.my_role() not in ('reception','researcher','coordinator') and exists (
          select 1 from affiliations af where af.athlete_id = p_athlete and af.workspace_id = app.my_ws() and af.status = 'accepted'))
    or app.is_lab()
    or exists (select 1 from invitations i where i.athlete_id = p_athlete and i.from_workspace_id = app.my_ws())
    or exists (select 1 from grants g where g.athlete_id = p_athlete and g.recipient_account_id = app.uid() and g.status = 'pending')
  )
$$;

create or replace function app.my_phone() returns text language sql stable security definer set search_path = public as
$$ select phone from accounts where id = app.uid() $$;

create or replace function app.in_ws(p_ws text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where account_id = app.uid() and workspace_id = p_ws and status = 'active')
$$;

-- Turn on row-level security everywhere. With no policy a table is closed.
do $$ declare t text; begin
  foreach t in array array['accounts','workspaces','memberships','counters','athletes','authorities','teams','affiliations','grants',
    'invitations','episodes','records','locations','packages','slots','bookings','testing_days','studies','enrollments',
    'identity_links','observations','consents','audit','notifications','import_mappings','report_files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;

-- Accounts: names here, phone and email only for yourself. The two open rules below (accounts_read and
-- workspaces_read) are replaced in ..._names.sql, which limits whose name a person can read.
revoke select on public.accounts from authenticated;
grant select (id, name, locale, verified_at) on public.accounts to authenticated;
create policy accounts_read on public.accounts for select to authenticated using (true);
create or replace function public.my_account() returns public.accounts language sql stable security definer set search_path = public as
$$ select * from accounts where id = app.uid() $$;

create policy workspaces_read on public.workspaces for select to authenticated using (true);
create policy memberships_read on public.memberships for select to authenticated using (
  account_id = app.uid()
  or (workspace_id = app.my_ws() and app.my_role() in ('admin','staff','lab_admin','coordinator','coach','clinician','tester'))
  or (status = 'active' and role in ('coach','clinician','admin')));   -- professional directory for sharing
create policy athletes_read on public.athletes for select to authenticated using (app.can_see_athlete(id));
create policy authorities_read on public.authorities for select to authenticated using (controller_account_id = app.uid());
create policy teams_read on public.teams for select to authenticated using (app.in_ws(workspace_id) or coach_account_id = app.uid());
create policy affiliations_read on public.affiliations for select to authenticated using (
  app.controls(athlete_id) or (app.in_ws(workspace_id) and app.my_role() not in ('researcher','coordinator')));
create policy grants_read on public.grants for select to authenticated using (recipient_account_id = app.uid() or app.controls(athlete_id));
create policy invitations_read on public.invitations for select to authenticated using (
  from_account_id = app.uid() or recipient_account_id = app.uid() or from_workspace_id = app.my_ws()
  or recipient_contact = app.my_phone());
create policy episodes_read on public.episodes for select to authenticated using (
  clinician_account_id = app.uid() or app.controls(athlete_id)
  or exists (select 1 from app.my_live_grants(athlete_id) g where g.episode_id = episodes.id));
create policy records_read on public.records for select to authenticated using (app.can_read_record(records));
create policy locations_read on public.locations for select to authenticated using (true);
create policy packages_read on public.packages for select to authenticated using (true);
create policy slots_read on public.slots for select to authenticated using (true);
create policy bookings_read on public.bookings for select to authenticated using (booked_by = app.uid() or app.controls(athlete_id) or app.is_lab());
create policy testing_days_read on public.testing_days for select to authenticated using (
  app.in_ws(workspace_id) or app.is_lab() or exists (select 1 from unnest(participants) p where app.controls(p)));
create policy studies_read on public.studies for select to authenticated using (app.in_ws(workspace_id) or app.in_ws(university_id));
create policy enrollments_read on public.enrollments for select to authenticated using (
  exists (select 1 from studies s where s.id = study_id and app.in_ws(s.workspace_id)));
create policy identity_links_read on public.identity_links for select to authenticated using (
  app.my_role() = 'coordinator' and exists (select 1 from enrollments e join studies s on s.id = e.study_id
    where e.id = enrollment_id and s.workspace_id = app.my_ws()));
create policy observations_read on public.observations for select to authenticated using (
  exists (select 1 from enrollments e join studies s on s.id = e.study_id where e.id = enrollment_id and app.in_ws(s.workspace_id)));
create policy consents_read on public.consents for select to authenticated using (app.controls(subject_athlete_id));
-- The passport holder sees who looked at or changed their passport; staff see their own actions;
-- lab managers and organisation admins see their workspace's log.
create policy audit_read on public.audit for select to authenticated using (
  actor_account_id = app.uid() or (athlete_id is not null and app.controls(athlete_id))
  or (workspace_id = app.my_ws() and app.my_role() in ('lab_admin','admin','coordinator')));
create policy notifications_read on public.notifications for select to authenticated using (account_id = app.uid());
create policy import_mappings_read on public.import_mappings for select to authenticated using (app.is_lab());
create policy report_files_read on public.report_files for select to authenticated using (
  app.controls(athlete_id) or (app.is_lab()) or (record_id is not null and exists (
    select 1 from records r where r.id = record_id and app.can_read_record(r))));

-- PDF storage: private bucket; a file is readable by whoever may read its report_files row.
insert into storage.buckets (id, name, public) values ('reports', 'reports', false) on conflict (id) do nothing;
create policy reports_bucket_read on storage.objects for select to authenticated using (
  bucket_id = 'reports' and exists (select 1 from public.report_files f where f.path = storage.objects.name));
