-- Athlete 360° core platform: whose name a person can read.
-- Before this, any signed-in person could list the name of every account, and the personal
-- workspaces (named after their owner). Now a name is readable only when there is a reason:
--   1. yourself
--   2. the professional directory: active coaches, clinicians and organisation admins
--   3. staff of the workspace you are working in, if your role there may see the staff list
--   4. people on the passports you control: who it is shared with, who treats, who opened or changed it
--   5. who wrote a record you are allowed to read
--   6. who sent you an invitation or a request (not the other way round: inviting a phone number
--      never tells you whose it is)
--   7. who acted in your workspace, for the managers who can read its log
-- Anything a screen needs beyond this must be added here, not by opening the table.

create or replace function app.my_athletes() returns setof text
language sql stable security definer set search_path = public as $$
  select athlete_id from authorities
  where controller_account_id = app.uid() and verified_at is not null
    and revoked_at is null and (valid_until is null or valid_until >= current_date)
$$;

create or replace function app.visible_accounts() returns setof text
language sql stable security definer set search_path = public as $$
  select app.uid()
  -- 2 and 3: the same people as the memberships_read policy, so a visible membership always has a name.
  union select account_id from memberships where status = 'active' and role in ('coach','clinician','admin')
  union select account_id from memberships where workspace_id = app.my_ws()
    and app.my_role() in ('admin','staff','lab_admin','coordinator','coach','clinician','tester')
  -- 4
  union select recipient_account_id from grants where athlete_id in (select app.my_athletes())
  union select clinician_account_id from episodes where athlete_id in (select app.my_athletes())
  union select actor_account_id from audit where athlete_id in (select app.my_athletes())
  -- 5
  union select r.author_account_id from records r
    where (r.athlete_id in (select app.my_athletes()) or r.athlete_id in (select g.athlete_id from app.my_live_grants() g))
      and app.can_read_record(r)
  -- 6
  union select from_account_id from invitations
    where recipient_account_id = app.uid() or recipient_contact = app.my_phone()
  -- 7
  union select actor_account_id from audit
    where workspace_id = app.my_ws() and app.my_role() in ('lab_admin','admin','coordinator')
$$;

-- A personal workspace is named after its owner, so it follows the same rule as the owner's name.
create or replace function app.visible_personal_workspaces() returns setof text
language sql stable security definer set search_path = public as $$
  select m.workspace_id from memberships m join workspaces w on w.id = m.workspace_id
  where w.kind = 'personal' and m.account_id in (select app.visible_accounts())
$$;

revoke all on function app.my_athletes(), app.visible_accounts(), app.visible_personal_workspaces() from public, anon;
grant execute on function app.my_athletes(), app.visible_accounts(), app.visible_personal_workspaces() to authenticated;

drop policy accounts_read on public.accounts;
create policy accounts_read on public.accounts for select to authenticated
  using (id in (select app.visible_accounts()));

-- Organisations stay public to signed-in people (clubs, clinics, labs); personal workspaces do not.
drop policy workspaces_read on public.workspaces;
create policy workspaces_read on public.workspaces for select to authenticated
  using (kind <> 'personal' or id in (select app.visible_personal_workspaces()));
