-- WhatsApp messages the platform sends by itself: "your results are ready" when the lab publishes a
-- test, and "your session was moved / cancelled" when the lab changes a booking.
-- The action puts a message in this queue in the same step, so none is forgotten; the edge function
-- "send-messages" sends what is waiting. Messages carry no results, only a link to sign in.
-- They go to the athlete, or to the guardian(s) while the athlete is under 18.

alter table public.audit drop constraint audit_action_check;
alter table public.audit add constraint audit_action_check check (action in
  ('view','export','download','approve','decline','create','update','publish','revoke','invite','accept','sign_in','check_in','import','deny','send'));

create table public.whatsapp_messages (
  id text primary key default app.new_id('msg'),
  kind text not null check (kind in ('results','moved','cancelled')),
  record_id text unique references public.records(id),
  booking_id text references public.bookings(id),
  slot_id text references public.slots(id),      -- moved: the new time; cancelled: the old one
  athlete_id text not null references public.athletes(id),
  created_by text not null,
  workspace_id text,
  created_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  tries int not null default 0,
  sent_count int not null default 0,
  check ((kind = 'results') = (record_id is not null) and (kind <> 'results') = (booking_id is not null))
);
create index on public.whatsapp_messages(status, created_at);
alter table public.whatsapp_messages enable row level security;
alter table public.whatsapp_messages force row level security;
revoke all on public.whatsapp_messages from anon, authenticated;
grant select on public.whatsapp_messages to authenticated;
create policy whatsapp_messages_read on public.whatsapp_messages for select to authenticated using (app.controls(athlete_id) or app.is_lab());

create or replace function public.publish_record(p_record text) returns void language plpgsql security definer set search_path = public as $$
declare r records;
begin
  select * into r from records where id = p_record for update;
  perform app.require(r.id is not null and r.author_account_id = app.uid(), 'Only the author publishes');
  perform app.require(r.visibility = 'private', 'Already published');
  perform app.require(r.type <> 'clinical_note', 'Private clinical notes are never published; write a summary instead');
  update records set visibility = 'published', published_at = current_date where id = p_record;
  perform app.notify_controllers(r.athlete_id, 'New on your passport: ' || r.title || '.', 'جديد في جوازك: ' || r.title || '.',
    case when r.type = 'test_result' then '/report/' || r.athlete_id else '/passport' end);
  perform app.audit('publish', 'record', p_record, r.athlete_id);
  -- One message is enough when several sessions of the same athlete are published together.
  if r.type = 'test_result' and app.is_lab() and not exists (
    select 1 from whatsapp_messages m where m.kind = 'results' and m.athlete_id = r.athlete_id and m.status <> 'failed' and m.created_at > now() - interval '10 minutes') then
    insert into whatsapp_messages (kind, record_id, athlete_id, created_by, workspace_id) values ('results', r.id, r.athlete_id, app.uid(), app.my_ws());
  end if;
end $$;

-- Server only: take the waiting messages (each is taken once) with the numbers to send them to.
create or replace function public.claim_whatsapp_messages() returns table (id text, kind text, phone text, locale text, first_name text, starts_at timestamptz, place text)
language sql volatile security definer set search_path = public as $$
  with taken as (
    update whatsapp_messages m set status = 'sending', tries = m.tries + 1
    where m.id in (select q.id from whatsapp_messages q
      where (q.status = 'queued' or (q.status = 'failed' and q.tries < 3)) and q.created_at > now() - interval '1 day'
      order by q.created_at limit 50 for update skip locked)
    returning m.id, m.kind, m.athlete_id, m.slot_id)
  select t.id, t.kind, c.phone, c.locale, case when c.locale = 'ar' then coalesce(a.first_name_ar, a.first_name) else a.first_name end,
    x.start, case when c.locale = 'ar' then l.name_ar else l.name end
  from taken t join athletes a on a.id = t.athlete_id
  left join authorities u on u.athlete_id = a.id and app.controls(a.id, u.controller_account_id)
    and u.relationship = case when a.dob > current_date - interval '18 years' then 'guardian' else 'self' end
  left join accounts c on c.id = u.controller_account_id
  left join slots x on x.id = t.slot_id left join locations l on l.id = x.location_id
$$;

-- Server only: record what happened.
create or replace function public.finish_whatsapp_message(p_id text, p_sent int) returns void
language plpgsql security definer set search_path = public as $$
declare m whatsapp_messages;
begin
  update whatsapp_messages set status = case when p_sent > 0 then 'sent' else 'failed' end, sent_count = p_sent where id = p_id and status = 'sending' returning * into m;
  if m.id is null then return; end if;
  insert into audit (actor_account_id, workspace_id, action, target_type, target_id, athlete_id, outcome, reason)
  values (m.created_by, m.workspace_id, 'send', case when m.kind = 'results' then 'record' else 'booking' end, coalesce(m.record_id, m.booking_id), m.athlete_id, 'ok', case when p_sent > 0 then 'WhatsApp: ' || m.kind else 'WhatsApp message failed' end);
end $$;

revoke all on function public.claim_whatsapp_messages(), public.finish_whatsapp_message(text,int) from public, anon, authenticated;
grant execute on function public.claim_whatsapp_messages(), public.finish_whatsapp_message(text,int) to service_role;
