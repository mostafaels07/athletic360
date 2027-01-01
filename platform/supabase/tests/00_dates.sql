-- LOCAL TESTS ONLY. The sample data was written on 24 December 2026. What was still to come then (sessions, open invitations,
-- shares) is moved on by whole weeks, so that the tests mean the same on any later day.
set session_replication_role = replica;
do $$ declare d int := ceil(greatest(0, current_date - date '2026-12-24') / 7.0) * 7; t text; c text; begin
  for t, c in select * from (values ('slots', 'start'), ('invitations', 'expires_at'), ('invite_links', 'expires_at'), ('grants', 'expiry'), ('testing_days', 'date'), ('studies', 'approval_to')) x loop
    -- Through a far year, because two sessions may never stand at the same place and time, not even halfway.
    execute format('update public.%I set %I = %I + interval ''70000 days'' where %I >= date ''2026-12-24''', t, c, c, c);
    execute format('update public.%I set %I = %I + ($1 - 70000) * interval ''1 day'' where %I >= date ''2200-01-01''', t, c, c, c) using d;
  end loop;
end $$;
set session_replication_role = origin;
