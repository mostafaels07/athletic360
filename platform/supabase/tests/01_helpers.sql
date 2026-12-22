-- LOCAL TESTS ONLY: helpers to act as a demo persona and record pass/fail.
create schema if not exists test;
create table if not exists test.results (n serial, ok boolean, name text, detail text);
grant usage on schema test to authenticated, anon;
grant insert, select on test.results to authenticated, anon;
grant usage on sequence test.results_n_seq to authenticated, anon;

-- Sign in as a persona with one of their memberships (what the app does after the phone code).
create or replace function test.login(p_account text, p_membership text) returns void language plpgsql as $$
declare v_sub text;
begin
  select auth_user_id::text into v_sub from public.accounts where id = p_account;
  update public.accounts set active_membership_id = p_membership where id = p_account;
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), false);
end $$;

create or replace function test.ok(p boolean, p_name text, p_detail text default null) returns void language sql as
$$ insert into test.results (ok, name, detail) values (coalesce(p, false), p_name, p_detail) $$;

-- Runs a statement as the current role and expects it to be refused.
create or replace function test.refused(p_sql text, p_name text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform test.ok(false, p_name, 'was allowed');
exception when others then
  perform test.ok(sqlstate in ('42501') or sqlerrm like 'not_allowed%' or sqlerrm like 'permission denied%', p_name, sqlerrm);
end $$;
grant execute on all functions in schema test to authenticated, anon;
