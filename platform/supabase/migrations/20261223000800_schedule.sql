-- Lab schedule. Head office (lab_admin) puts people in charge of single locations; only they and head
-- office can open, block, move or cancel times there. Slots come from weekly hours in Cairo time.
-- Same rules as web/src/data/schedule.ts.

alter table public.slots add column blocked boolean not null default false, add column manual boolean not null default false;
create unique index slots_place_time on public.slots(location_id, start) where not manual;

create table public.schedule_rules (
  location_id text primary key references public.locations(id),
  hours jsonb not null default '{}',            -- {"0": {"from": "16:00", "to": "20:30"}, ...}; 0 = Sunday; missing = closed
  slot_minutes int not null check (slot_minutes between 15 and 240),
  capacity int not null check (capacity between 1 and 50),
  weeks_ahead int not null default 4 check (weeks_ahead between 1 and 12)
);
create table public.schedule_blocks (
  id text primary key default app.new_id('blk'),
  location_id text not null references public.locations(id),
  start timestamptz not null, "end" timestamptz not null, reason text,
  created_by text not null references public.accounts(id),
  removed_at timestamptz,
  check ("end" > start)
);
create table public.schedule_managers (
  id text primary key default app.new_id('sm'),
  account_id text not null references public.accounts(id),
  location_id text not null references public.locations(id),
  given_by text not null references public.accounts(id),
  start date not null default current_date, "end" date
);
create unique index schedule_managers_one on public.schedule_managers(account_id, location_id) where "end" is null;
alter table public.invitations add column role text, add column location_ids text[];

do $$ declare t text; begin
  foreach t in array array['schedule_rules','schedule_blocks','schedule_managers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (app.is_lab())', t || '_read', t);
  end loop;
end $$;

-- Who may change a location's schedule.
create or replace function app.manages_schedule(p_location text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_lab() and (app.my_role() = 'lab_admin' or exists (
    select 1 from schedule_managers where account_id = app.uid() and location_id = p_location and "end" is null))
$$;
create or replace function app.require_schedule(p_location text) returns void language plpgsql stable security definer set search_path = public as $$
begin perform app.require(p_location is not null and app.manages_schedule(p_location), 'Only the person in charge of this location can change it'); end $$;

create or replace function app.sync_blocked(p_location text) returns void language sql volatile security definer set search_path = public as $$
  update slots s set blocked = b.on from (
    select x.id, exists (select 1 from schedule_blocks k where k.location_id = x.location_id and k.removed_at is null
      and x.start < k."end" and x.start + make_interval(mins => x.minutes) > k.start) as on
    from slots x where x.location_id = p_location and x.start > now() - interval '1 day') b
  where b.id = s.id and s.blocked is distinct from b.on
$$;

-- The start times the weekly hours give on one day.
create or replace function app.rule_times(r public.schedule_rules, p_day date) returns setof timestamptz language sql stable as $$
  select g at time zone 'Africa/Cairo'
  from (select r.hours -> extract(dow from p_day)::int::text as h) d,
    generate_series(p_day + (h->>'from')::time, p_day + (h->>'to')::time - make_interval(mins => r.slot_minutes), make_interval(mins => r.slot_minutes)) g
  where h is not null
$$;

create or replace function app.fill_location(p_location text) returns void language plpgsql security definer set search_path = public as $$
declare r schedule_rules; t timestamptz; v_day date; v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform pg_advisory_xact_lock(hashtext('schedule:' || p_location));
  select * into r from schedule_rules where location_id = p_location;
  if r.location_id is null then return; end if;
  for v_day in select v_today + i from generate_series(0, r.weeks_ahead * 7) i loop
    for t in select app.rule_times(r, v_day) loop
      if t > now() and not exists (select 1 from slots x where x.location_id = p_location
          and x.start < t + make_interval(mins => r.slot_minutes) and x.start + make_interval(mins => x.minutes) > t) then
        insert into slots (location_id, start, minutes, capacity) values (p_location, t, r.slot_minutes, r.capacity);
      end if;
    end loop;
  end loop;
  perform app.sync_blocked(p_location);
end $$;

-- Keeps the coming weeks open. The app calls it when it loads; it only adds what the hours already allow.
create or replace function public.fill_schedule() returns void language plpgsql security definer set search_path = public as $$
declare r schedule_rules;
begin
  for r in select * from schedule_rules loop
    -- Quick way out: the last open day inside the horizon already has its slots.
    if exists (select 1 from generate_series((now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date + r.weeks_ahead * 7, interval '1 day') d,
        lateral app.rule_times(r, d::date) t where t > now() and not exists (select 1 from slots x where x.location_id = r.location_id
          and x.start < t + make_interval(mins => r.slot_minutes) and x.start + make_interval(mins => x.minutes) > t)) then
      perform app.fill_location(r.location_id);
    end if;
  end loop;
end $$;

create or replace function public.save_schedule_rule(p_location text, p_hours jsonb, p_minutes int, p_capacity int, p_weeks int) returns void
language plpgsql security definer set search_path = public as $$
declare r schedule_rules;
begin
  perform app.require_schedule(p_location);
  perform app.require(jsonb_typeof(p_hours) = 'object' and not exists (select 1 from jsonb_each(p_hours) e
    where e.key !~ '^[0-6]$' or coalesce(e.value->>'from', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' or coalesce(e.value->>'to', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' or e.value->>'to' <= e.value->>'from'), 'Check the opening hours');
  perform app.require(p_minutes between 15 and 240 and p_capacity between 1 and 50 and p_weeks between 1 and 12, 'Check the slot length, places and weeks');
  perform pg_advisory_xact_lock(hashtext('schedule:' || p_location));
  insert into schedule_rules values (p_location, p_hours, p_minutes, p_capacity, p_weeks)
  on conflict (location_id) do update set hours = excluded.hours, slot_minutes = excluded.slot_minutes, capacity = excluded.capacity, weeks_ahead = excluded.weeks_ahead
  returning * into r;
  -- Empty slots are rebuilt. Slots with people in them stay; those that no longer fit take nobody new.
  delete from slots s where s.location_id = p_location and not s.manual and s.start > now() and s.booked = 0 and not exists (select 1 from bookings b where b.slot_id = s.id)
    and not exists (select 1 from whatsapp_messages w where w.slot_id = s.id);
  update slots s set capacity = case when s.minutes = p_minutes and s.start in (select app.rule_times(r, (s.start at time zone 'Africa/Cairo')::date)) then greatest(s.booked, p_capacity) else s.booked end
  where s.location_id = p_location and not s.manual and s.start > now() and s.booked > 0;
  -- An emptied old slot is kept only for its history: it follows the new hours, or stands aside.
  update slots s set minutes = case when k.fits then p_minutes else 0 end, capacity = case when k.fits then p_capacity else 0 end
  from (select x.id, x.start in (select app.rule_times(r, (x.start at time zone 'Africa/Cairo')::date)) as fits from slots x where x.location_id = p_location) k
  where k.id = s.id and not s.manual and s.start > now() and s.booked = 0;
  perform app.fill_location(p_location);
  perform app.audit('update', 'schedule', p_location, null, 'Opening hours');
end $$;

create or replace function public.add_slot(p_location text, p_start timestamptz, p_minutes int, p_capacity int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require_schedule(p_location);
  perform app.require(p_start > now(), 'That time has passed');
  perform app.require(p_minutes between 15 and 240 and p_capacity between 1 and 50, 'Check the length and places');
  perform pg_advisory_xact_lock(hashtext('schedule:' || p_location));
  perform app.require(not exists (select 1 from slots x where x.location_id = p_location and x.capacity > 0
    and x.start < p_start + make_interval(mins => p_minutes) and x.start + make_interval(mins => x.minutes) > p_start), 'It overlaps another slot');
  insert into slots (location_id, start, minutes, capacity, manual) values (p_location, p_start, p_minutes, p_capacity, true);
  perform app.sync_blocked(p_location);
  perform app.audit('create', 'slot', p_location, null, p_start::text);
end $$;

create or replace function public.set_slot_capacity(p_slot text, p_capacity int) returns void language plpgsql security definer set search_path = public as $$
declare s slots;
begin
  select * into s from slots where id = p_slot for update;
  perform app.require_schedule(s.location_id);
  perform app.require(p_capacity between greatest(1, s.booked) and 50, 'There are more people booked than that');
  update slots set capacity = p_capacity, manual = true where id = p_slot;
  perform app.audit('update', 'slot', p_slot, null, p_capacity || ' places');
end $$;

create or replace function public.block_time(p_location text, p_start timestamptz, p_end timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require_schedule(p_location);
  perform app.require(p_end > p_start and p_end > now(), 'The end must be after the start');
  perform pg_advisory_xact_lock(hashtext('schedule:' || p_location));
  insert into schedule_blocks (location_id, start, "end", reason, created_by) values (p_location, p_start, p_end, nullif(left(trim(p_reason), 80), ''), app.uid());
  perform app.sync_blocked(p_location);
  perform app.audit('update', 'schedule', p_location, null, 'Blocked ' || p_start || ' to ' || p_end);
end $$;

create or replace function public.unblock_time(p_block text) returns void language plpgsql security definer set search_path = public as $$
declare v_loc text;
begin
  select location_id into v_loc from schedule_blocks where id = p_block and removed_at is null;
  perform app.require_schedule(v_loc);
  update schedule_blocks set removed_at = now() where id = p_block;
  perform app.sync_blocked(v_loc);
  perform app.audit('update', 'schedule', v_loc, null, 'Unblocked');
end $$;

create or replace function app.cairo_text(p timestamptz) returns text language sql stable as $$ select to_char(p at time zone 'Africa/Cairo', 'DD/MM/YYYY HH24:MI') $$;

create or replace function public.move_booking(p_booking text, p_slot text) returns void language plpgsql security definer set search_path = public as $$
declare b bookings; f slots; t slots; n int; l locations;
begin
  select * into b from bookings where id = p_booking for update;
  select * into f from slots where id = b.slot_id;
  select * into t from slots where id = p_slot;
  perform app.require_schedule(f.location_id);
  perform app.require_schedule(t.location_id);
  perform app.require(b.status = 'confirmed' and b.slot_id <> p_slot, 'This booking cannot be moved');
  update slots set booked = booked + 1 where id = p_slot and booked < capacity and not blocked and start > now();
  get diagnostics n = row_count;
  perform app.require(n = 1, 'That time is not free');
  update slots set booked = greatest(0, booked - 1) where id = f.id;
  update bookings set slot_id = p_slot where id = p_booking;
  select * into l from locations where id = t.location_id;
  insert into whatsapp_messages (kind, booking_id, slot_id, athlete_id, created_by, workspace_id) values ('moved', b.id, p_slot, b.athlete_id, app.uid(), app.my_ws());
  perform app.notify_controllers(b.athlete_id, app.athlete_name(b.athlete_id) || '''s session was moved to ' || app.cairo_text(t.start) || ', ' || l.name || '.',
    'جلسة ' || app.athlete_name(b.athlete_id) || ' اتنقلت لـ ' || app.cairo_text(t.start) || '، ' || l.name_ar || '.', '/book');
  perform app.audit('update', 'booking', p_booking, b.athlete_id, 'Moved by the lab');
end $$;

-- Booking and cancelling now respect blocks and who is in charge.
create or replace function public.book(p_athlete text, p_slot text, p_package text, p_safety boolean) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text; v_ok int;
begin
  perform app.require(app.acting_owner(p_athlete) or app.is_lab(), 'Only the athlete, guardian or lab books');
  perform app.require(p_safety, 'Complete the safety check first');
  update slots set booked = booked + 1 where id = p_slot and booked < capacity and not blocked and start > now();
  get diagnostics v_ok = row_count;
  perform app.require(v_ok = 1, 'This time is full, closed or has passed');
  insert into bookings (athlete_id, booked_by, slot_id, package_id, status, safety_check_done)
  values (p_athlete, app.uid(), p_slot, p_package, 'confirmed', p_safety) returning id into v_id;
  perform app.audit('create', 'booking', v_id, p_athlete);
  return v_id;
end $$;

create or replace function public.cancel_booking(p_booking text) returns void language plpgsql security definer set search_path = public as $$
declare b bookings; s slots; v_own boolean;
begin
  select * into b from bookings where id = p_booking for update;
  select * into s from slots where id = b.slot_id;
  v_own := app.acting_owner(b.athlete_id) or b.booked_by = app.uid();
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

-- The lab team sees who runs each location (extends the list in ..._names.sql).
alter function app.visible_accounts() rename to visible_accounts_base;
create or replace function app.visible_accounts() returns setof text
language sql stable security definer set search_path = public as $$
  select app.visible_accounts_base()
  union select account_id from schedule_managers where "end" is null and app.is_lab()
$$;
revoke all on function app.visible_accounts() from public, anon;
grant execute on function app.visible_accounts() to authenticated;
drop policy accounts_read on public.accounts;
create policy accounts_read on public.accounts for select to authenticated using (id in (select app.visible_accounts()));
create or replace function app.visible_personal_workspaces() returns setof text
language sql stable security definer set search_path = public as $$
  select m.workspace_id from memberships m join workspaces w on w.id = m.workspace_id
  where w.kind = 'personal' and m.account_id in (select app.visible_accounts())
$$;

-- Lab team: head office only ------------------------------------------------------------------------
create or replace function app.require_head_office() returns void language plpgsql stable security definer set search_path = public as $$
begin perform app.require(app.is_lab() and app.my_role() = 'lab_admin', 'Only head office does this'); end $$;

create or replace function public.set_schedule_manager(p_account text, p_location text, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare l locations;
begin
  perform app.require_head_office();
  select * into l from locations where id = p_location and kind = 'lab';
  perform app.require(l.id is not null, 'Unknown location');
  perform app.require(not p_on or exists (select 1 from memberships where account_id = p_account and workspace_id = app.my_ws() and status = 'active'), 'They are not in the lab team');
  if p_on then
    insert into schedule_managers (account_id, location_id, given_by) values (p_account, p_location, app.uid()) on conflict do nothing;
  else
    update schedule_managers set "end" = current_date where account_id = p_account and location_id = p_location and "end" is null;
  end if;
  perform app.notify(p_account, case when p_on then 'You now run the schedule at ' else 'You no longer run the schedule at ' end || l.name || '.',
    case when p_on then 'بقيت مسؤول عن مواعيد ' else 'مابقتش مسؤول عن مواعيد ' end || l.name_ar || '.', '/schedule');
  perform app.audit('update', 'schedule_manager', p_account || '/' || p_location, null, case when p_on then 'Put in charge' else 'Removed' end);
end $$;

create or replace function public.add_location(p_name text, p_name_ar text, p_area text, p_area_ar text) returns void language plpgsql security definer set search_path = public as $$
declare v_id text := app.new_id('loc');
begin
  perform app.require_head_office();
  perform app.require(least(length(trim(p_name)), length(trim(p_name_ar)), length(trim(p_area)), length(trim(p_area_ar))) > 0, 'Fill in every name');
  insert into locations values (v_id, trim(p_name), trim(p_name_ar), trim(p_area), trim(p_area_ar), 'lab');
  perform app.audit('create', 'location', v_id);
end $$;

-- The invited phone number joins with exactly the role and locations head office chose.
create or replace function public.invite_staff(p_contact text, p_role text, p_locations text[]) returns void language plpgsql security definer set search_path = public as $$
declare v_id text; v_phone text := app.phone(p_contact); v_acc text;
begin
  perform app.require_head_office();
  perform app.require(v_phone is not null and length(v_phone) >= 9, 'Enter the full mobile number');
  perform app.require(p_role in ('tester','reception','lab_admin'), 'Unknown role');
  perform app.require(not exists (select 1 from unnest(p_locations) x where not exists (select 1 from locations where id = x and kind = 'lab')), 'Unknown location');
  select id into v_acc from accounts where phone = v_phone;
  insert into invitations (purpose, from_account_id, from_workspace_id, recipient_contact, recipient_account_id, role, location_ids)
  values ('staff', app.uid(), app.my_ws(), v_phone, v_acc, p_role, p_locations) returning id into v_id;
  if v_acc is not null then perform app.notify(v_acc, 'Athlete 360° invited you to join the lab team.', 'Athlete 360° دعاك تنضم لفريق المعمل.', '/account'); end if;
  perform app.audit('invite', 'invitation', v_id, null, 'staff');
end $$;

create or replace function public.respond_staff(p_invitation text, p_accept boolean) returns void language plpgsql security definer set search_path = public as $$
declare i invitations;
begin
  select * into i from invitations where id = p_invitation for update;
  perform app.require(i.id is not null and i.purpose = 'staff' and i.recipient_contact = app.my_phone(), 'Not an invitation to you');
  perform app.require(i.status = 'pending' and i.expires_at > now(), 'This invitation has ended');
  -- Only invitations made by invite_staff carry a role; the sender must still be head office.
  perform app.require(i.role in ('tester','reception','lab_admin') and exists (select 1 from memberships m join workspaces w on w.id = m.workspace_id
    where m.account_id = i.from_account_id and m.workspace_id = i.from_workspace_id and m.role = 'lab_admin' and m.status = 'active' and w.kind = 'lab'), 'This invitation is no longer valid');
  update invitations set status = case when p_accept then 'accepted' else 'declined' end, used_at = now(), recipient_account_id = app.uid() where id = p_invitation;
  if p_accept then
    if not exists (select 1 from memberships where account_id = app.uid() and workspace_id = i.from_workspace_id and role = i.role and status = 'active') then
      insert into memberships (account_id, workspace_id, role) values (app.uid(), i.from_workspace_id, i.role);
    end if;
    insert into schedule_managers (account_id, location_id, given_by) select app.uid(), x, i.from_account_id from unnest(i.location_ids) x on conflict do nothing;
  end if;
  perform app.notify(i.from_account_id, app.account_name(app.uid()) || case when p_accept then ' joined' else ' declined to join' end || ' the lab team.',
    app.account_name(app.uid()) || case when p_accept then ' انضم لفريق المعمل.' else ' رفض الانضمام لفريق المعمل.' end, '/team');
  perform app.audit(case when p_accept then 'accept' else 'decline' end, 'invitation', p_invitation);
end $$;

-- Someone who leaves the lab stops running schedules at once.
create or replace function app.end_schedule_duties() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'ended' and not exists (select 1 from memberships where account_id = new.account_id and workspace_id = new.workspace_id and status = 'active')
     and exists (select 1 from workspaces where id = new.workspace_id and kind = 'lab') then
    update schedule_managers set "end" = current_date where account_id = new.account_id and "end" is null;
  end if;
  return new;
end $$;
create trigger memberships_end_duties after update of status on public.memberships for each row execute function app.end_schedule_duties();

do $$ declare f text; begin
  foreach f in array array['fill_schedule()','save_schedule_rule(text,jsonb,int,int,int)','add_slot(text,timestamptz,int,int)','set_slot_capacity(text,int)','block_time(text,timestamptz,timestamptz,text)',
    'unblock_time(text)','move_booking(text,text)','set_schedule_manager(text,text,boolean)','add_location(text,text,text,text)','invite_staff(text,text,text[])','respond_staff(text,boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function app.fill_location(text), app.sync_blocked(text), app.end_schedule_duties() from public, anon, authenticated;
