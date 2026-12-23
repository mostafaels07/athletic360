-- Keeps reading fast as the lab grows. Who may read what does not change.

create index records_workspace_date on public.records(workspace_id, date);
create index bookings_athlete on public.bookings(athlete_id);
create index bookings_slot on public.bookings(slot_id);
create index invitations_athlete on public.invitations(athlete_id);
create index invitations_workspace on public.invitations(from_workspace_id);
create index audit_workspace_at on public.audit(workspace_id, at desc);

-- Lab staff may see every athlete's name (app.can_see_athlete already says so). Asking "is this the lab?"
-- once per request, instead of once per athlete, keeps that quick with thousands of athletes.
drop policy athletes_read on public.athletes;
create policy athletes_read on public.athletes for select to authenticated
  using ((select app.is_lab()) or app.can_see_athlete(id));
