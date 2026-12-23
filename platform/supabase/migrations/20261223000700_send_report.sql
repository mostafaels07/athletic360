-- Send a report PDF to its owner on WhatsApp (edge function "send-report").
-- The database decides who may send and who receives: the athlete, or the guardian(s) while the
-- athlete is under 18. Nobody picks a contact, and the sender never sees a phone number.

alter table public.audit drop constraint audit_action_check;
alter table public.audit add constraint audit_action_check check (action in
  ('view','export','download','approve','decline','create','update','publish','revoke','invite','accept','sign_in','check_in','import','deny','send'));

create table public.report_sends (
  id text primary key default app.new_id('snd'),
  athlete_id text not null references public.athletes(id),
  record_id text not null references public.records(id),
  lang text not null check (lang in ('en','ar')),
  path text not null,                         -- file in the private "reports" bucket
  created_by text not null,
  workspace_id text,
  created_at timestamptz not null default now(),
  status text not null default 'started' check (status in ('started','sent','failed')),
  sent_count int not null default 0
);
create index on public.report_sends(athlete_id, created_at);
alter table public.report_sends enable row level security;
alter table public.report_sends force row level security;
revoke all on public.report_sends from anon, authenticated;
grant select on public.report_sends to authenticated;
create policy report_sends_read on public.report_sends for select to authenticated using (app.controls(athlete_id) or app.is_lab());

-- Step 1, called with the sender's own sign-in: may they send it, and where does the file go?
create or replace function public.start_report_send(p_athlete text, p_lang text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r records; v_id text := app.new_id('snd'); v_path text;
begin
  perform app.require(app.acting_owner(p_athlete) or (app.is_lab() and app.my_role() in ('tester','lab_admin')), 'Only the lab, the athlete or the guardian can send a report');
  select * into r from records where athlete_id = p_athlete and type = 'test_result' and visibility = 'published' order by date desc limit 1;
  perform app.require(r.id is not null, 'No published results yet');
  -- Stops repeated taps from sending (and paying for) the same message many times.
  perform pg_advisory_xact_lock(hashtext('report_send:' || p_athlete));
  perform app.require((select count(*) from report_sends where athlete_id = p_athlete and status <> 'failed' and created_at > now() - interval '1 hour') < 5, 'Sent several times already, try again in an hour');
  v_path := p_athlete || '/' || v_id || '/' || (select code from athletes where id = p_athlete) || '-report-' || r.label || '-' || p_lang || '.pdf';
  insert into report_sends (id, athlete_id, record_id, lang, path, created_by, workspace_id) values (v_id, p_athlete, r.id, p_lang, v_path, app.uid(), app.my_ws());
  return jsonb_build_object('id', v_id, 'path', v_path);
end $$;

-- Step 2, server only: the phone numbers for a send that step 1 allowed.
create or replace function public.report_send_targets(p_send text) returns table (phone text, locale text, first_name text)
language sql stable security definer set search_path = public as $$
  select distinct on (c.phone) c.phone, c.locale, a.first_name
  from report_sends s join athletes a on a.id = s.athlete_id
  join authorities u on u.athlete_id = a.id
    and u.relationship = case when a.dob > current_date - interval '18 years' then 'guardian' else 'self' end
  join accounts c on c.id = u.controller_account_id
  where s.id = p_send and s.status = 'started' and app.controls(a.id, c.id)
$$;

-- Step 3, server only: record what happened and tell the owner in the app too.
create or replace function public.finish_report_send(p_send text, p_sent int) returns void
language plpgsql security definer set search_path = public as $$
declare s report_sends;
begin
  update report_sends set status = case when p_sent > 0 then 'sent' else 'failed' end, sent_count = p_sent where id = p_send and status = 'started' returning * into s;
  if s.id is null then return; end if;
  insert into audit (actor_account_id, workspace_id, action, target_type, target_id, athlete_id, outcome, reason)
  values (s.created_by, s.workspace_id, 'send', 'report', s.record_id, s.athlete_id, 'ok', case when p_sent > 0 then 'WhatsApp' else 'WhatsApp failed' end);
  if p_sent > 0 then
    insert into report_files (athlete_id, record_id, path, lang, created_by) values (s.athlete_id, s.record_id, s.path, s.lang, s.created_by);
    perform app.notify_controllers(s.athlete_id, app.athlete_name(s.athlete_id) || '''s report PDF was sent on WhatsApp.', 'تقرير ' || app.athlete_name(s.athlete_id) || ' PDF اتبعت على واتساب.', '/report/' || s.athlete_id);
  end if;
end $$;

revoke all on function public.start_report_send(text,text), public.report_send_targets(text), public.finish_report_send(text,int) from public, anon, authenticated;
grant execute on function public.start_report_send(text,text) to authenticated;
grant execute on function public.report_send_targets(text), public.finish_report_send(text,int) to service_role;
