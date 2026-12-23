-- "Your results are ready" on WhatsApp, by itself, when the lab publishes a test.
-- Publishing puts a message in this queue in the same step, so none is forgotten; the edge function
-- "results-ready" sends what is waiting. The message carries no results, only a link to sign in.
-- It goes to the athlete, or to the guardian(s) while the athlete is under 18.

alter table public.audit drop constraint audit_action_check;
alter table public.audit add constraint audit_action_check check (action in
  ('view','export','download','approve','decline','create','update','publish','revoke','invite','accept','sign_in','check_in','import','deny','send'));

create table public.result_messages (
  id text primary key default app.new_id('msg'),
  record_id text not null unique references public.records(id),
  athlete_id text not null references public.athletes(id),
  created_by text not null,
  workspace_id text,
  created_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  tries int not null default 0,
  sent_count int not null default 0
);
create index on public.result_messages(status, created_at);
alter table public.result_messages enable row level security;
alter table public.result_messages force row level security;
revoke all on public.result_messages from anon, authenticated;
grant select on public.result_messages to authenticated;
create policy result_messages_read on public.result_messages for select to authenticated using (app.controls(athlete_id) or app.is_lab());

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
    select 1 from result_messages m where m.athlete_id = r.athlete_id and m.status <> 'failed' and m.created_at > now() - interval '10 minutes') then
    insert into result_messages (record_id, athlete_id, created_by, workspace_id) values (r.id, r.athlete_id, app.uid(), app.my_ws());
  end if;
end $$;

-- Server only: take the waiting messages (each is taken once) with the numbers to send them to.
create or replace function public.claim_result_messages() returns table (id text, phone text, locale text, first_name text)
language sql volatile security definer set search_path = public as $$
  with taken as (
    update result_messages m set status = 'sending', tries = m.tries + 1
    where m.id in (select q.id from result_messages q
      where (q.status = 'queued' or (q.status = 'failed' and q.tries < 3)) and q.created_at > now() - interval '1 day'
      order by q.created_at limit 50 for update skip locked)
    returning m.id, m.athlete_id)
  select t.id, c.phone, c.locale, case when c.locale = 'ar' then coalesce(a.first_name_ar, a.first_name) else a.first_name end
  from taken t join athletes a on a.id = t.athlete_id
  left join authorities u on u.athlete_id = a.id and app.controls(a.id, u.controller_account_id)
    and u.relationship = case when a.dob > current_date - interval '18 years' then 'guardian' else 'self' end
  left join accounts c on c.id = u.controller_account_id
$$;

-- Server only: record what happened.
create or replace function public.finish_result_message(p_id text, p_sent int) returns void
language plpgsql security definer set search_path = public as $$
declare m result_messages;
begin
  update result_messages set status = case when p_sent > 0 then 'sent' else 'failed' end, sent_count = p_sent where id = p_id and status = 'sending' returning * into m;
  if m.id is null then return; end if;
  insert into audit (actor_account_id, workspace_id, action, target_type, target_id, athlete_id, outcome, reason)
  values (m.created_by, m.workspace_id, 'send', 'record', m.record_id, m.athlete_id, 'ok', case when p_sent > 0 then 'WhatsApp: results are ready' else 'WhatsApp message failed' end);
end $$;

revoke all on function public.claim_result_messages(), public.finish_result_message(text,int) from public, anon, authenticated;
grant execute on function public.claim_result_messages(), public.finish_result_message(text,int) to service_role;
