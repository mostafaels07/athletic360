-- Phone notifications (Web Push: free, on Android, computers, and iPhones that added the app to the home screen).
-- Every notification the app shows also goes to the phones where the person switched them on.
-- A lock screen can be read by anyone, so the phone is told only the kind of news ("New in your passport"),
-- never whose, which test or what result: functions/send-push writes that text, the app shows the rest.

alter table public.accounts add column push_off text[] not null default '{}' check (push_off <@ array['results','booking','access','team']);
alter table public.notifications
  add column kind text not null generated always as (case
    when link = '/passport' or link like '/report/%' then 'results'
    when link = '/book' then 'booking'
    when link in ('/schedule','/team','/account','/days') then 'team'
    else 'access' end) stored,
  add column pushed_at timestamptz,
  add column push_tries int not null default 0;
create index notifications_to_push on public.notifications(at) where pushed_at is null and not read;

create table public.push_subscriptions (
  id text primary key default app.new_id('push'),
  account_id text not null references public.accounts(id),
  endpoint text not null unique,                -- the address the phone's browser gave us
  p256dh text not null, auth text not null,     -- the phone's keys: only that phone can read what is sent
  lang text not null default 'ar' check (lang in ('en','ar')),
  created_at timestamptz not null default now()
);
create index on public.push_subscriptions(account_id);
alter table public.push_subscriptions enable row level security;
alter table public.push_subscriptions force row level security;
revoke all on public.push_subscriptions from anon, authenticated;   -- no rule: nobody reads it from the apps

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text, p_lang text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.uid() is not null, 'Sign in first');
  -- Only the push services of Google, Apple, Mozilla and Microsoft: our server calls no other address.
  perform app.require(length(p_endpoint) < 1000 and p_endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)/', 'Unknown notification service');
  perform app.require(p_p256dh ~ '^[A-Za-z0-9_-]{87}$' and p_auth ~ '^[A-Za-z0-9_-]{22}$' and p_lang in ('en','ar'), 'Unknown key');
  -- The phone now belongs to whoever is signed in on it.
  insert into push_subscriptions (account_id, endpoint, p256dh, auth, lang) values (app.uid(), p_endpoint, p_p256dh, p_auth, p_lang)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, account_id = excluded.account_id,
    created_at = case when push_subscriptions.account_id = excluded.account_id then push_subscriptions.created_at else now() end;
  delete from push_subscriptions where account_id = app.uid() and id not in (
    select id from push_subscriptions where account_id = app.uid() order by created_at desc, id limit 10);
end $$;

create or replace function public.remove_push(p_endpoint text) returns void language sql security definer set search_path = public as
$$ delete from push_subscriptions where endpoint = p_endpoint and account_id = app.uid() $$;

create or replace function public.set_push_kind(p_kind text, p_on boolean) returns void language sql security definer set search_path = public as
$$ update accounts set push_off = case when p_on then array_remove(push_off, p_kind) else array_append(array_remove(push_off, p_kind), p_kind) end where id = app.uid() $$;

-- Server only: take what is waiting (each is taken once), one message for each phone and kind of news.
create or replace function public.claim_push() returns table (phone text, endpoint text, p256dh text, auth text, lang text, kind text, link text, unread int, ids text[])
language sql volatile security definer set search_path = public as $$
  with taken as (
    update notifications n set pushed_at = now(), push_tries = n.push_tries + 1
    where n.id in (select q.id from notifications q join accounts a on a.id = q.account_id
      where q.pushed_at is null and q.push_tries < 3 and not q.read and q.at > now() - interval '1 day' and q.kind <> all(a.push_off)
        and exists (select 1 from push_subscriptions s where s.account_id = q.account_id and s.created_at <= q.at)
      order by q.at limit 200 for update of q skip locked)
    returning n.id, n.account_id, n.kind, n.link, n.at)
  select s.id, s.endpoint, s.p256dh, s.auth, s.lang, t.kind, case when count(*) = 1 then coalesce(max(t.link), '/notifications') else '/notifications' end,
    (select count(*)::int from notifications u where u.account_id = s.account_id and not u.read), array_agg(t.id)
  from taken t join push_subscriptions s on s.account_id = t.account_id and s.created_at <= t.at
  group by s.id, t.kind
$$;

-- Server only. p_failed reached none of the person's phones: tried again with the next news, three times at most.
-- p_gone are phones that no longer exist.
create or replace function public.finish_push(p_failed text[], p_gone text[]) returns void language sql security definer set search_path = public as $$
  update notifications set pushed_at = null where id = any(p_failed);
  delete from push_subscriptions where id = any(p_gone);
$$;

revoke all on function public.save_push(text,text,text,text), public.remove_push(text), public.set_push_kind(text,boolean) from public, anon;
grant execute on function public.save_push(text,text,text,text), public.remove_push(text), public.set_push_kind(text,boolean) to authenticated;
revoke all on function public.claim_push(), public.finish_push(text[],text[]) from public, anon, authenticated;
grant execute on function public.claim_push(), public.finish_push(text[],text[]) to service_role;
