-- "Report" and "Block". Apple (guideline 1.2) and Google (user-generated content) ask for both wherever people
-- can write to each other: coaches, clinics and clubs write to athletes and parents here, and the other way round.
-- Head office reads the reports. A block is silent: the blocked person is not told.

alter table public.audit drop constraint audit_action_check;
alter table public.audit add constraint audit_action_check check (action in
  ('view','export','download','approve','decline','create','update','publish','revoke','invite','accept','sign_in','check_in','import','deny','send',
   'report','block','delete'));

create table public.account_blocks (
  id text primary key default app.new_id('bl'),
  account_id text not null references public.accounts(id),            -- who blocked
  blocked_account_id text not null references public.accounts(id),
  created_at timestamptz not null default now(),
  unique (account_id, blocked_account_id), check (account_id <> blocked_account_id)
);
create table public.content_reports (
  id text primary key default app.new_id('rep'),
  reporter_account_id text not null references public.accounts(id),
  reported_account_id text not null references public.accounts(id),
  target_type text not null check (target_type in ('record','invitation')),
  target_id text not null,
  athlete_id text references public.athletes(id),
  content text not null,                        -- what it said when it was reported: head office has no other way to read it
  reason text not null check (reason in ('wrong','offensive','spam','other')),
  note text,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  outcome text check (outcome in ('kept','removed'))
);
create unique index content_reports_once on public.content_reports(reporter_account_id, target_id) where closed_at is null;

-- Who and which passport a notification is about, so that it can go when they go. Not readable by the apps.
alter table public.notifications add column from_account_id text references public.accounts(id), add column athlete_id text references public.athletes(id);
revoke select on public.notifications from authenticated;
grant select (id, account_id, at, text, text_ar, read, link) on public.notifications to authenticated;

create or replace function app.is_head_office() returns boolean language sql stable security definer set search_path = public as $$
  select app.is_lab() and app.my_role() = 'lab_admin'
$$;
create or replace function app.has_blocked(p_account text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_blocks where account_id = app.uid() and blocked_account_id = p_account)
$$;

do $$ declare t text; begin
  foreach t in array array['account_blocks','content_reports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy account_blocks_read on public.account_blocks for select to authenticated using (account_id = app.uid());
create policy content_reports_read on public.content_reports for select to authenticated using (reporter_account_id = app.uid() or app.is_head_office());

-- What a blocked person sends is never shown: neither the invitation nor the request behind it.
drop policy invitations_read on public.invitations;
create policy invitations_read on public.invitations for select to authenticated using (
  from_account_id = app.uid() or from_workspace_id = app.my_ws()
  or ((recipient_account_id = app.uid() or recipient_contact = app.my_phone()) and not app.has_blocked(from_account_id)));
drop policy grants_read on public.grants;
create policy grants_read on public.grants for select to authenticated using (
  (recipient_account_id = app.uid() or app.controls(athlete_id))
  and not (status = 'pending' and app.has_blocked(coalesce(approved_by, recipient_account_id))));

-- Names: the people you blocked, and for head office the people in a report.
create or replace function app.visible_accounts() returns setof text
language sql stable security definer set search_path = public as $$
  select app.visible_accounts_base()
  union select account_id from schedule_managers where "end" is null and app.is_lab()
  union select blocked_account_id from account_blocks where account_id = app.uid()
  union select unnest(array[reporter_account_id, reported_account_id]) from content_reports where app.is_head_office()
$$;

-- Every notification now carries who caused it and which passport it is about, and none comes from someone the person blocked.
create or replace function app.notify(p_account text, p_text text, p_text_ar text, p_link text default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (account_id, text, text_ar, link, from_account_id)
  select p_account, p_text, p_text_ar, p_link, app.uid()
  where p_account <> 'acc_deleted' and not exists (select 1 from account_blocks where account_id = p_account and blocked_account_id = app.uid())
$$;
create or replace function app.notify_controllers(p_athlete text, p_text text, p_text_ar text, p_link text default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (account_id, text, text_ar, link, from_account_id, athlete_id)
  select a.controller_account_id, p_text, p_text_ar, p_link, app.uid(), p_athlete from authorities a
  where a.athlete_id = p_athlete and a.verified_at is not null and a.revoked_at is null and (a.valid_until is null or a.valid_until >= current_date)
    and not exists (select 1 from account_blocks where account_id = a.controller_account_id and blocked_account_id = app.uid())
$$;
create or replace function app.notify_head_office(p_text text, p_text_ar text, p_link text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.notify(h.account_id, p_text, p_text_ar, p_link) from (
    select distinct m.account_id from memberships m join workspaces w on w.id = m.workspace_id
    where w.kind = 'lab' and m.role = 'lab_admin' and m.status = 'active') h;
end $$;

create or replace function public.report_content(p_type text, p_id text, p_reason text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_from text; v_athlete text; v_content text;
begin
  if p_type = 'record' then
    select r.author_account_id, r.athlete_id, r.label || ' · ' || r.title || coalesce(E'\n' || r.text, '') into v_from, v_athlete, v_content
    from records r where r.id = p_id and app.can_read_record(r);
  elsif p_type = 'invitation' then
    select i.from_account_id, i.athlete_id, concat_ws(E'\n', nullif(i.note, ''), nullif(g.purpose, ''), case when g.id is null then i.purpose end) into v_from, v_athlete, v_content
    from invitations i left join grants g on g.id = i.grant_id
    where i.id = p_id and (i.recipient_account_id = app.uid() or i.recipient_contact = app.my_phone());
  end if;
  perform app.require(v_from is not null and v_from <> app.uid(), 'You can report what someone else sent you');
  perform app.require((select count(*) < 20 from content_reports where reporter_account_id = app.uid() and created_at > now() - interval '1 day'), 'Too many reports today');
  insert into content_reports (reporter_account_id, reported_account_id, target_type, target_id, athlete_id, content, reason, note)
  values (app.uid(), v_from, p_type, p_id, v_athlete, v_content, p_reason, nullif(left(trim(p_note), 500), '')) on conflict do nothing;
  if not found then return; end if;
  perform app.notify_head_office('A new report is waiting for you.', 'فيه بلاغ جديد مستنيك.', '/team');
  perform app.audit('report', p_type, p_id);  -- without the passport: its owner may be the person reported
end $$;

-- Head office decides: the item stays, or it is removed for everyone.
create or replace function public.close_report(p_report text, p_remove boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r content_reports; v_what text;
begin
  perform app.require_head_office();
  update content_reports set closed_at = now(), outcome = case when p_remove then 'removed' else 'kept' end
  where id = p_report and closed_at is null returning * into r;
  perform app.require(r.id is not null, 'This report is already closed');
  v_what := left(split_part(r.content, E'\n', 1), 80);
  if p_remove and r.target_type = 'record' then
    delete from report_files where record_id = r.target_id;
    delete from whatsapp_messages where record_id = r.target_id;
    update grants set item_ids = array_remove(item_ids, r.target_id) where r.target_id = any(item_ids);
    delete from records where id = r.target_id;
  elsif p_remove then
    update grants set status = 'declined' where status = 'pending' and id = (select grant_id from invitations where id = r.target_id);
    update invitations set status = 'revoked' where id = r.target_id and status = 'pending';
  end if;
  if p_remove then
    perform app.notify(r.reported_account_id, 'Athlete 360° removed something you wrote after a report: ' || v_what || '.',
      'Athlete 360° شال حاجة كتبتها بعد بلاغ: ' || v_what || '.');
  end if;
  perform app.notify(r.reporter_account_id, 'We checked your report. ' || case when p_remove then 'The item was removed.' else 'The item stays. You can block the person who sent it.' end,
    'راجعنا بلاغك. ' || case when p_remove then 'العنصر اتشال.' else 'العنصر هيفضل. تقدر تحظر الشخص اللي بعته.' end);
  perform app.audit('update', 'report', p_report, null, case when p_remove then 'Removed' else 'Kept' end);
end $$;

-- Blocking ends what the person can see of the passports you control, and declines what they asked you.
create or replace function public.set_block(p_account text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare i record;
begin
  perform app.require(app.uid() is not null and p_account <> app.uid() and p_account in (select app.visible_accounts()), 'Unknown person');
  if p_on then
    insert into account_blocks (account_id, blocked_account_id) values (app.uid(), p_account) on conflict do nothing;
    update grants set status = case status when 'active' then 'revoked' else 'declined' end, revoked_at = case status when 'active' then now() end
    where recipient_account_id = p_account and status in ('active','pending') and athlete_id in (select app.my_athletes());
    for i in update invitations set status = 'declined', used_at = now() where from_account_id = p_account and status = 'pending'
        and (recipient_account_id = app.uid() or recipient_contact = app.my_phone()) returning athlete_id, from_workspace_id loop
      update affiliations set status = 'declined' where athlete_id = i.athlete_id and workspace_id = i.from_workspace_id and status = 'pending';
    end loop;
  else
    delete from account_blocks where account_id = app.uid() and blocked_account_id = p_account;
  end if;
  perform app.audit('block', 'account', p_account, null, case when p_on then 'Blocked' else 'Unblocked' end);
end $$;

-- Clubs, academies and schools ask for a testing day; head office gets the request.
create or replace function public.request_testing_day(p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); w workspaces; v_note text := left(trim(coalesce(p_note, '')), 300);
begin
  perform app.require(m.role in ('admin','staff'), 'Only the organisation''s office asks for a testing day');
  perform app.require(length(v_note) >= 3, 'Write when, and for how many athletes');
  select * into w from workspaces where id = m.workspace_id;
  perform app.notify_head_office(w.name || ' asks for a testing day: ' || v_note, coalesce(w.name_ar, w.name) || ' طالبين يوم قياس: ' || v_note, '/days');
  perform app.audit('create', 'testing_day_request', w.id, null, v_note);
end $$;

do $$ declare f text; begin
  foreach f in array array['report_content(text,text,text,text)','close_report(text,boolean)','set_block(text,boolean)','request_testing_day(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function app.is_head_office(), app.has_blocked(text) from public, anon;
grant execute on function app.is_head_office(), app.has_blocked(text) to authenticated;
revoke all on function app.notify_head_office(text,text,text) from public, anon, authenticated;
