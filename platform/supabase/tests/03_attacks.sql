-- The 14 common app attacks (24 Dec 2026), tried on a fresh copy of the sample data.
-- Each of these worked, or would have been worth trying, before the security check.
-- 2: approving your own request, other people's ids.
select test.login('acc_tarek', 'm10'); set role authenticated;
create temp table own_req as select request_access('ath_salma', '{test_result}', '{read,read_new_tests}', 'x', 4, 'x') as id;
grant select on own_req to public;
select test.refused($$select accept_offer((select id from own_req))$$, 'a professional cannot approve their own request');
reset role;
select test.login('acc_salma', 'm1'); set role authenticated;
select test.refused($$select accept_offer((select id from own_req))$$, 'and nobody else can accept it as an offer');
select approve_request((select id from own_req), '{}', current_date + 10, '{read}');
select test.ok((select status from grants where id = (select id from own_req)) = 'active', 'only the athlete approves it');
reset role;
select test.login('acc_karim', 'm6'); set role authenticated;
select test.refused($$select invite('affiliation', '01005550999', 'x', 'ath_laila')$$, 'naming an unknown athlete in an invitation is refused');
select test.ok(not exists (select 1 from athletes where id = 'ath_laila'), 'and does not show the name or birth date');
select test.ok(invite('affiliation', '01005550999', 'x') is not null, 'an ordinary invitation still works');
reset role;
select test.login('acc_hany', 'm7'); set role authenticated;
select test.refused($$select set_testing_day_participants('td_academy', '{ath_youssef,ath_omar}')$$, 'a testing day takes only athletes who accepted the organisation');
select set_testing_day_participants('td_academy', '{}');
select set_testing_day_participants('td_academy', '{ath_youssef}');
select test.ok((select participants from testing_days where id = 'td_academy') = '{ath_youssef}', 'and takes those who did');
reset role;
select test.login('acc_rania', 'm9'); set role authenticated;
select test.ok(exists (select 1 from athletes where id = 'ath_laila'), 'an open invitation shows whom it is about');
reset role;
update invitations set status = 'revoked' where id = 'inv2'; update grants set status = 'declined' where athlete_id = 'ath_laila' and status = 'pending';
select test.login('acc_rania', 'm9'); set role authenticated;
select test.ok(not exists (select 1 from athletes where id = 'ath_laila'), 'a cancelled invitation no longer shows the athlete');
reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select test.refused($$select register_report_file('ath_omar', null, 'ath_youssef/x.pdf', 'en')$$, 'cannot open another athlete''s report file');
select test.refused($$select register_report_file('ath_omar', null, 'ath_omar/../ath_youssef/x.pdf', 'en')$$, 'nor with a trick in the path');
select test.ok(register_report_file('ath_omar', null, 'ath_omar/x.pdf', 'en') is not null, 'own report file is fine');
select log_event('view', 'record', 'forged', 'ath_youssef', 'made up');
reset role;
select test.ok((select athlete_id is null from audit where target_id = 'forged'), 'cannot write into a stranger''s access history');
-- 7 and 9: price, payment, and the same thing a hundred times.
create temp table future as select id, row_number() over (order by start) n from slots s where booked < capacity and not blocked and start > now()
  and not exists (select 1 from bookings b where b.slot_id = s.id and b.athlete_id = 'ath_omar') order by start limit 8;
grant select on future to public;
update bookings set status = 'cancelled' where athlete_id = 'ath_omar';
select test.login('acc_omar', 'm3'); set role authenticated;
select test.ok(book('ath_omar', (select id from future where n = 1), 'pk_retest', true) is not null, 'first session');
select test.refused($$select book('ath_omar', (select id from future where n = 1), 'pk_retest', true)$$, 'the same time twice is refused');
select book('ath_omar', (select id from future where n = 2), 'pk_retest', true), book('ath_omar', (select id from future where n = 3), 'pk_retest', true);
select test.refused($$select book('ath_omar', (select id from future where n = 4), 'pk_retest', true)$$, 'a fourth session ahead is refused');
select cancel_booking((select id from bookings where slot_id = (select id from future where n = 3) and athlete_id = 'ath_omar' and status = 'confirmed'));
select test.ok(book('ath_omar', (select id from future where n = 4), 'pk_retest', true) is not null, 'after cancelling one, another can be booked');
select test.refused($$update bookings set payment = 'paid'$$, 'nobody marks a booking as paid');
select test.refused($$update packages set price_egp = 1$$, 'nobody changes a price');
reset role;
select test.login('acc_nadia', 'm17'); set role authenticated;
select test.ok(book('ath_omar', (select id from future where n = 5), 'pk_retest', true) is not null, 'the lab can book more');
-- 10: impossible values.
select test.refused($$select import_results('[{"code":"A360-0140","date":"2026-12-20","metric":"cmj","value":"-5"}]', 'x')$$, 'a minus result is refused');
select test.refused($$select import_results('[{"code":"A360-0140","date":"2026-12-20","metric":"cmj","value":"NaN"}]', 'x')$$, 'not a number is refused');
select test.refused($$select import_results('[{"code":"A360-0140","date":"2026-12-20","metric":"zzz","value":"5"}]', 'x')$$, 'an unknown test is refused');
select test.refused($$select import_results('[{"code":"A360-0140","date":"2099-01-01","metric":"cmj","value":"5"}]', 'x')$$, 'a date in the future is refused');
select test.ok((import_results('[{"code":"A360-0140","date":"2026-12-20","metric":"cmj","value":"40"}]', 'x')->>'created')::int = 1, 'a normal result is accepted');
reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select test.refused($$select add_record('ath_omar', 'goal', 'x', null, '[{"metric":"cmj","value":-1}]')$$, 'a minus goal is refused');
select test.refused($$select add_record('ath_omar', 'goal', 'x', repeat('x', 20000))$$, 'endless text is refused');
select test.refused($$select count(add_record('ath_omar', 'goal', 'g' || n)) from generate_series(1, 60) n$$, 'and so are endless items');
reset role;
-- 1, 3, 6 and 11: names, roles and sign-in.
insert into auth.users (id, email, phone, phone_confirmed_at) values ('00000000-0000-4000-8000-0000000000b1', 'x@example.com', null, null), ('00000000-0000-4000-8000-0000000000b2', null, '201005558888', null), ('00000000-0000-4000-8000-0000000000b3', null, '201005558889', now());
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', false); set role authenticated;
select test.refused($$select create_account('Someone', 'self')$$, 'no account without a phone number');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', false); set role authenticated;
select test.refused($$select create_account('Someone', 'self')$$, 'nor with a number that was never confirmed');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b3', false); set role authenticated;
select test.refused($$select create_account('Someone', 'lab_admin')$$, 'cannot sign up as head office');
select test.refused($$select create_account('<script>alert(1)</script>', 'self')$$, 'no script in a name');
select test.ok(create_account('Mona O''Neil-أحمد', 'guardian') is not null, 'real names are fine');
select test.refused($$select create_passport('<img src=x>', 'x', '2015-01-01', 'F', 'squash', 'guardian')$$, 'no script in an athlete''s name');
select test.refused($$select count(create_passport('A', 'B', '2015-01-01', 'F', 'squash', 'guardian')) from generate_series(1, 11)$$, 'no endless passports');
select test.refused($$update memberships set role = 'lab_admin'$$, 'cannot make yourself head office');
select test.refused($$insert into memberships (account_id, workspace_id, role) values (app.uid(), 'ws_lab', 'lab_admin')$$, 'nor add yourself to the lab');
reset role;
-- People who left.
update grants set status = 'revoked' where recipient_account_id = 'acc_tarek';
select test.login('acc_tarek', 'm10'); update memberships set status = 'ended' where id = 'm10'; set role authenticated;
select test.ok((select count(*) from episodes) = 0, 'a clinician who left reads no episodes');
select test.refused($$select close_episode('ep_e7', false)$$, 'nor closes them');
reset role;
-- 12: nothing is open to the outside, even with Supabase's open defaults.
select test.ok(not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p') and not relrowsecurity), 'every table has row rules');
select test.ok(not exists (select 1 from pg_class c, unnest('{SELECT,INSERT,UPDATE,DELETE,TRUNCATE}'::text[]) p where relnamespace = 'public'::regnamespace and relkind in ('r','p','v','m') and has_table_privilege('anon', c.oid, p)), 'without signing in: no table can be read or changed');
select test.ok(not exists (select 1 from pg_class c, unnest('{INSERT,UPDATE,DELETE,TRUNCATE}'::text[]) p where relnamespace = 'public'::regnamespace and relkind in ('r','p','v','m') and has_table_privilege('authenticated', c.oid, p)), 'signed in: no table can be changed directly');
select test.ok(not exists (select 1 from pg_proc p where pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') and proname <> 'link_info'), 'without signing in: no action can be run, and only one question is answered (who made this invitation link)');

-- The code scan of 29 December 2026. Each of these worked before migration 20261229001900.
-- Back to the state that the sample data starts with, for the people used here.
update grants set status = 'active', revoked_at = null where id in ('g_o_m', 'g_y_a');
select test.login('acc_mona', 'm2'); set role authenticated;
create temp table offer as select offer_grant('ath_youssef', 'acc_maya', 'ws_maya', 'coach', '{}', '{read}', current_date + 5, 'x') as id; grant select on offer to public;
select test.ok((select recipient_contact from invitations where grant_id = (select id from offer)) = '', 'offering access does not show the professional''s phone');
reset role;
select test.login('acc_maya', 'm4'); set role authenticated;
select test.ok(exists (select 1 from invitations where grant_id = (select id from offer)), 'the professional still gets the offer');
select accept_offer((select id from offer)); reset role;
select test.ok((select status from grants where id = (select id from offer)) = 'active', 'and can accept it');
select test.login('acc_karim', 'm6'); set role authenticated;
create temp table ask as select request_access('ath_salma', '{test_result}', '{read}', 'x', 4, 'x') as id; grant select on ask to public;
select test.ok((select recipient_contact from invitations where grant_id = (select id from ask)) = '', 'asking for access does not show the family''s phone');
select test.refused($$select request_access('ath_salma', '{test_result}', '{read}', 'x', 4, repeat('x', 1001))$$, 'an access request with a very long note is refused');
select test.refused($$select count(request_access('ath_salma', '{test_result}', '{read}', 'x', 4, 'x')) from generate_series(1, 6)$$, 'no endless access requests to one family');
select test.refused($$select count(invite('affiliation', '+20100' || (1000000 + g), 'x')) from generate_series(1, 201) g$$, 'no endless invitations');
select test.refused($$do $x$ begin for i in 1..6 loop perform request_testing_day('spam'); end loop; end $x$ $$, 'no endless testing-day requests');
reset role;
select test.login('acc_salma', 'm1'); set role authenticated;
select test.ok(exists (select 1 from invitations where grant_id = (select id from ask)), 'the athlete still gets the request');
reset role;
-- Someone plants an invitation that names the athlete, then the family ends everything.
select test.login('acc_maya', 'm5'); set role authenticated;
select test.ok(exists (select 1 from athletes where id = 'ath_omar'), 'while shared, the coach sees the athlete');
select invite('claim_passport', '+201009998887', 'x', 'ath_omar'); reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select revoke_grant('g_o_m'), end_affiliation((select id from affiliations where athlete_id = 'ath_omar' and workspace_id = 'ws_club')); reset role;
select test.login('acc_maya', 'm5'); set role authenticated;
select test.ok(not exists (select 1 from athletes where id = 'ath_omar'), 'after the family ended it, a planted invitation does not show the athlete');
reset role;
select test.ok(not exists (select 1 from invitations where athlete_id = 'ath_omar' and from_workspace_id = 'ws_club' and status = 'pending'), 'and the organisation''s open invitations for that athlete are closed');
-- An old private note, published after the access ended.
select test.login('acc_hany', 'm8'); set role authenticated;
create temp table old_note as select add_record('ath_youssef', 'training_note', 'a', 'x') as a, add_record('ath_youssef', 'training_note', 'b', 'x') as b; grant select on old_note to public;
select publish_record((select a from old_note)); reset role;
select test.ok((select visibility from records where id = (select a from old_note)) = 'published', 'a coach with access publishes a note');
select test.login('acc_mona', 'm2'); set role authenticated; select revoke_grant('g_y_a'); reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.refused($$select publish_record((select b from old_note))$$, 'but not after the access ended');
reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name || coalesce('  [' || detail || ']', '') from test.results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from test.results;
