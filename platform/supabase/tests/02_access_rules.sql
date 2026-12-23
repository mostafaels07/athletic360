-- Access rules, persona by persona. Run on a fresh database with the migrations and seed.sql.
-- Each block: sign in (as superuser), switch to the "authenticated" role like a real app request,
-- check what is visible and what is refused, then switch back.
\set ON_ERROR_STOP 1
truncate test.results;

-- 1. Salma (athlete) sees her published records and her own goal, never the physio's private notes.
select test.login('acc_salma', 'm1'); set role authenticated;
select test.ok((select count(*) from records where athlete_id = 'ath_salma') = 8, 'athlete sees her 8 published or own records', (select string_agg(label, ',' order by label) from records));
select test.ok(not exists (select 1 from records where id in ('r_s_n1', 'r_s_a1')), 'athlete does not see the physio''s private note or assessment');
select test.ok(not exists (select 1 from records where athlete_id <> 'ath_salma'), 'athlete sees no one else''s records');
select test.ok((select count(*) from athletes) = 1, 'athlete sees only her own passport identity');
select test.refused($$select phone from accounts$$, 'phone numbers are not readable from the accounts table');
select test.ok((select phone from my_account()) is not null, 'but she can read her own phone');
select test.refused($$insert into records (label, athlete_id, type, title, author_account_id, workspace_id, visibility, source) values ('T99','ath_salma','test_result','x','acc_salma','ws_p_salma','published','self')$$, 'no direct writes: athlete cannot insert a lab result');
select test.refused($$update records set visibility = 'published' where id = 'r_s_n1'$$, 'no direct writes: cannot publish someone else''s note');
select test.ok(add_record('ath_omar', 'goal', 'Run faster') is null, 'athlete cannot write into another passport (refused and logged)');
reset role;

-- 2. Maya (coach, ws_maya): request still pending, so no results yet.
select test.login('acc_maya', 'm4'); set role authenticated;
select test.ok((select count(*) from records where athlete_id = 'ath_salma') = 0, 'coach with a pending request sees no results');
select test.ok(exists (select 1 from athletes where id = 'ath_salma'), 'coach sees the name of the athlete she asked');
reset role;

-- 3. Salma approves two items. Only those two become visible, and only in the workspace named.
select test.login('acc_salma', 'm1'); set role authenticated;
select approve_request('g_c1', array['r_s_s3', 'r_s_t9'], current_date + 60, array['read', 'write_goal']);
select test.refused($$select approve_request('g_c1', array['r_s_n1'], current_date + 60, array['read'])$$, 'cannot approve the same request twice');
reset role;
select test.login('acc_maya', 'm4'); set role authenticated;
select test.ok((select array_agg(id order by id) from records where athlete_id = 'ath_salma') = array['r_s_s3', 'r_s_t9'], 'coach sees exactly the two approved items');
select test.ok(add_record('ath_salma', 'goal', 'CMJ 34 cm by March') is not null, 'coach with write_goal can add a goal');
select test.ok(add_record('ath_salma', 'training_note', 'Plyo block') is null, 'coach without write_training_note is refused');
reset role;
select test.ok(exists (select 1 from audit where action = 'deny' and actor_account_id = 'acc_maya' and athlete_id = 'ath_salma'), 'the refusal is in the audit log');
select test.ok(exists (select 1 from notifications where account_id = 'acc_maya' and text like '%approved your request%'), 'coach was notified of the approval');
select test.login('acc_maya', 'm5'); set role authenticated;
select test.ok((select count(*) from records where athlete_id = 'ath_salma') = 0, 'same coach, other workspace (club): grant does not apply');
reset role;

-- 4. Salma revokes: access ends at once.
select test.login('acc_salma', 'm1'); set role authenticated;
select revoke_grant('g_c1');
reset role;
select test.login('acc_maya', 'm4'); set role authenticated;
select test.ok((select count(*) from records where athlete_id = 'ath_salma' and author_account_id <> 'acc_maya') = 0, 'after revoke the coach sees none of Salma''s results');
select test.ok(add_record('ath_salma', 'goal', 'Another goal') is null, 'after revoke the coach cannot add goals');
reset role;

-- 5. Physio with a clinical grant: the shared test plus their own episode's notes.
select test.login('acc_tarek', 'm10'); set role authenticated;
select test.ok((select array_agg(id order by id) from records where athlete_id = 'ath_salma') = array['r_s_a1', 'r_s_n1', 'r_s_s3', 'r_s_t7'], 'physio sees the shared test and episode E7 records', (select string_agg(id, ',' order by id) from records));
select test.refused($$select add_record('ath_salma', 'clinical_note', 'Week 8', null, null, 'ep_e7')$$, 'physio cannot write into a closed episode');
select test.refused($$select publish_record('r_s_n1')$$, 'private clinical notes can never be published');
reset role;

select test.login('acc_sherif', 'm12'); set role authenticated;
select test.ok(add_record('ath_omar', 'clinical_note', 'Week 2 check', null, null, 'ep_r1') is not null, 'rehab clinician writes into his open episode');
select test.refused($$select add_record('ath_omar', 'clinical_note', 'x', null, null, null)$$, 'clinician must name the episode');
select test.ok(add_record('ath_salma', 'clinical_note', 'x', null, null, 'ep_e7') is null, 'clinician without a grant for that athlete is refused');
reset role;
select test.login('acc_sherif', 'm18'); set role authenticated;
select test.ok((select count(*) from records where athlete_id = 'ath_omar') = 0, 'same clinician acting as a coach elsewhere sees none of Omar''s clinical records');
reset role;

-- 6. Reception and research roles never see passports.
select test.login('acc_dina', 'm11'); set role authenticated;
select test.ok((select count(*) from records) = 0, 'reception sees no records');
select test.ok((select count(*) from athletes) = 0, 'reception (rehab) sees no passports');
reset role;
select test.login('acc_aya', 'm13'); set role authenticated;
select test.ok((select count(*) from records) = 0 and (select count(*) from athletes) = 0, 'researcher sees no passports or records');
select test.ok((select count(*) from enrollments) > 0 and (select count(*) from observations) > 0, 'researcher sees coded study data');
select test.ok((select count(*) from identity_links) = 0, 'researcher cannot see who a participant code belongs to');
select test.refused($$select withdraw_participant((select id from enrollments limit 1))$$, 'researcher cannot record withdrawals');
reset role;
select test.login('acc_hesham', 'm15'); set role authenticated;
select test.ok((select count(*) from identity_links) > 0, 'study coordinator can see the identity links');
select test.ok((select count(*) from records) = 0, 'coordinator still sees no passport records');
reset role;

-- 7. Lab: import makes private drafts; publishing makes them visible to the athlete and to grants with read_new_tests.
select test.login('acc_ahmed', 'm16'); set role authenticated;
select test.ok((import_results('[{"code":"A360-0131","date":"2026-12-20","metric":"cmj","value":29.4},{"code":"A360-0131","date":"2026-12-20","metric":"sprint20","value":3.55},{"code":"A360-9999","date":"2026-12-20","metric":"cmj","value":30}]'::jsonb, 'dwall-2026-12-20.csv')) = '{"created": 1, "unmatched": ["A360-9999"]}'::jsonb, 'import: one session created, unknown code reported');
select test.ok((select label from records where athlete_id = 'ath_youssef' and date = '2026-12-20') = 'T5', 'import labels the session T5 after T4');
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select test.ok(not exists (select 1 from records where athlete_id = 'ath_youssef' and date = '2026-12-20'), 'parent does not see the draft before it is published');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
select publish_record((select id from records where athlete_id = 'ath_youssef' and date = '2026-12-20'));
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select test.ok(exists (select 1 from records where athlete_id = 'ath_youssef' and date = '2026-12-20'), 'parent sees it once published');
select test.ok(exists (select 1 from notifications where text like 'New on your passport%'), 'parent was notified');
select test.refused($$select approve_request('g_p1', '{}', current_date + 30, array['read'])$$, 'parent cannot approve requests on a passport she does not control');
reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.ok(exists (select 1 from records where athlete_id = 'ath_youssef' and date = '2026-12-20'), 'academy coach with read_new_tests sees the new test');
select test.ok((select count(*) from records where athlete_id = 'ath_salma') = 0, 'expired grant: academy coach sees none of Salma''s results');
reset role;
select test.login('acc_karim', 'm6'); set role authenticated;
select test.refused($$select import_results('[]'::jsonb, 'x.csv')$$, 'club admin cannot import lab results');
reset role;

-- 8. Bookings and check-in.
select test.login('acc_salma', 'm1'); set role authenticated;
select test.ok(book('ath_salma', (select id from slots where booked < capacity and start > now() order by start limit 1), (select id from packages limit 1), true) is not null, 'athlete books a slot');
select test.refused($$select book('ath_salma', (select id from slots where booked < capacity and start > now() order by start limit 1), (select id from packages limit 1), false)$$, 'booking needs the safety check');
select test.refused($$select book('ath_omar', (select id from slots where booked < capacity order by start limit 1), (select id from packages limit 1), true)$$, 'cannot book for someone else''s passport');
reset role;
select test.login('acc_dina', 'm11'); set role authenticated;
select test.refused($$select check_in((select id from bookings limit 1))$$, 'rehab reception cannot check people in at the lab');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
select check_in((select id from bookings where athlete_id = 'ath_salma' and status = 'confirmed' order by id desc limit 1));
select test.ok(exists (select 1 from bookings where athlete_id = 'ath_salma' and status = 'checked_in'), 'lab tester checks the athlete in');
reset role;

-- 9. Organisations: moving squads ends the old coach's grant; ended staff lose their role.
select test.login('acc_karim', 'm6'); set role authenticated;
select move_athlete('ath_omar', 'tm_c_sq');
reset role;
select test.ok((select status from grants where id = 'g_o_m') = 'revoked', 'moving Omar to another squad ended the old coach''s grant');
select test.login('acc_karim', 'm6'); set role authenticated;
select end_staff('m5');
reset role;
select test.login('acc_maya', 'm4'); set role authenticated;
select test.refused($$select switch_membership('m5')$$, 'ended staff cannot switch back into the club');
reset role;
select test.login('acc_rania', 'm9'); set role authenticated;
select test.refused($$select end_staff('m6')$$, 'school admin cannot end another organisation''s staff');
reset role;

-- 10. Guardians and invitations.
select test.login('acc_mona', 'm2'); set role authenticated;
select test.ok((select count(*) from athletes) >= 2, 'guardian sees both children');
select respond_affiliation('inv2', true, true);
select test.ok((select status from affiliations where id = 'af4') = 'accepted', 'guardian accepted the school''s invitation');
select test.refused($$select revoke_grant('g_p1')$$, 'guardian cannot revoke a grant on a passport she does not control');
reset role;

-- 11. Grants end by themselves on their expiry date.
update grants set expiry = current_date - 1 where id = 'g_y_a';
select test.login('acc_hany', 'm8'); set role authenticated;
select test.ok((select count(*) from records where athlete_id = 'ath_youssef' and author_account_id <> 'acc_hany') = 0, 'after the expiry date the coach sees nothing');
reset role;

-- 12. Names: people see themselves, the professional directory and the people they deal with. Nobody can list everyone.
select test.login('acc_salma', 'm1'); set role authenticated;
select test.ok(exists (select 1 from accounts where id = 'acc_salma'), 'athlete reads her own name');
select test.ok(not exists (select 1 from accounts where id in ('acc_mona', 'acc_omar')), 'athlete cannot read the names of a parent or athlete she has no link to', (select string_agg(id, ',' order by id) from accounts));
select test.ok((select array_agg(id) from workspaces where kind = 'personal') = array['ws_p_salma'], 'personal spaces carry a name too: she sees only her own', (select string_agg(id, ',' order by id) from workspaces where kind = 'personal'));
select test.ok(exists (select 1 from accounts where id = 'acc_maya') and exists (select 1 from accounts where id = 'acc_tarek'), 'athlete still finds coaches and clinicians to share with');
select test.ok(exists (select 1 from accounts where id = 'acc_ahmed'), 'athlete reads the name of the lab tester who made her results');
reset role;
select test.login('acc_dina', 'm11'); set role authenticated;
select test.ok(not exists (select 1 from accounts where id in ('acc_salma', 'acc_mona', 'acc_omar')), 'reception cannot read the names of athletes or parents');
reset role;
select test.login('acc_aya', 'm13'); set role authenticated;
select test.ok(not exists (select 1 from accounts where id in ('acc_salma', 'acc_mona', 'acc_omar')) and not exists (select 1 from workspaces where kind = 'personal' and id <> all (select workspace_id from memberships where account_id = 'acc_aya')), 'researcher cannot read participants'' names');
reset role;
-- A stranger who has only just registered.
insert into auth.users (id, phone) values ('00000000-0000-4000-8000-000000000001', '201005559999');   -- digits only, as Supabase Auth keeps it
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false); set role authenticated;
select test.ok((select count(*) from accounts a where not exists (select 1 from memberships m where m.account_id = a.id and m.role in ('coach','clinician','admin'))) = 0, 'before making an account, a stranger reads professionals'' names only', (select string_agg(id, ',' order by id) from accounts));
select create_account('New Person', 'guardian');
select test.ok((select array_agg(a.name) from accounts a where not exists (select 1 from memberships m where m.account_id = a.id and m.role in ('coach','clinician','admin'))) = array['New Person'], 'a newly registered stranger reads her own name and professionals only', (select string_agg(id, ',' order by id) from accounts));
select test.ok((select array_agg(name) from workspaces where kind = 'personal') = array['New Person'], 'a newly registered stranger sees no one else''s personal space', (select string_agg(id, ',' order by id) from workspaces where kind = 'personal'));
reset role;
-- An organisation that invites a phone number does not learn whose it is.
select test.login('acc_karim', 'm6'); set role authenticated;
select invite('affiliation', '+20 100 555 9999', 'Join us');
select test.ok(not exists (select 1 from accounts where name = 'New Person'), 'inviting a phone number does not reveal the owner''s name');
reset role;
-- And the other direction: nothing a screen needs has gone missing, for any role.
insert into test.results (ok, name, detail)
  select count(*) = 0, 'every role can still read every name its screens show', string_agg(persona || ' ' || what, '; ') from test.missing_names();

-- 13. Phone numbers: Supabase Auth keeps digits only, people type them many ways. All must meet.
select test.ok((select phone from accounts where name = 'New Person') = '+201005559999', 'the phone from sign-in is kept as +20...', (select phone from accounts where name = 'New Person'));
select test.login('acc_karim', 'm6'); set role authenticated;
select invite('affiliation', v, 'format ' || v) from unnest(array['+20 100 555 9999', '01005559999', '0100-555-9999', '00201005559999', '201005559999', '1005559999']) v;
select test.ok((select count(*) from invitations where note like 'format %' and recipient_contact = '+201005559999' and recipient_account_id is not null) = 6, 'an invitation finds the account however the number was typed', (select string_agg(recipient_contact || '/' || coalesce(recipient_account_id, 'none'), ', ') from invitations where note like 'format %'));
select invite('claim_passport', '+971 50 123 4567', 'before they register');
select test.refused($$select invite('affiliation', '12345', 'x')$$, 'an incomplete number is refused');
select test.refused($$select invite('affiliation', '', 'x')$$, 'an empty number is refused');
reset role;
select test.login((select id from accounts where name = 'New Person'), (select active_membership_id from accounts where name = 'New Person')); set role authenticated;
select test.ok((select count(*) from invitations where note like 'format %') = 6, 'the invited person can read those invitations');
select test.ok(not exists (select 1 from invitations where note = 'before they register'), 'and not one sent to another number');
reset role;
insert into auth.users (id, phone) values ('00000000-0000-4000-8000-000000000002', '971501234567');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false); set role authenticated;
select create_account('Dubai Person', 'self');
select test.ok((select phone from my_account()) = '+971501234567', 'a number from another country keeps its own code', (select phone from my_account()));
select test.ok(exists (select 1 from invitations where note = 'before they register'), 'someone invited before registering finds the invitation afterwards');
reset role;
select app.add_staff('0100 555 9999', 'ws_lab', 'lab_admin');
select app.add_staff('+971501234567', 'ws_lab', 'tester');
select test.ok((select count(*) from memberships m join accounts a on a.id = m.account_id where m.workspace_id = 'ws_lab' and a.name in ('New Person', 'Dubai Person')) = 2, 'the owner can add the first lab staff by phone');

-- 14. Not signed in: nothing.
select set_config('request.jwt.claim.sub', '', false); set role anon;
select test.refused($$select count(*) from records$$, 'anonymous visitors cannot read records');
select test.refused($$select sign_in()$$, 'anonymous visitors cannot call actions');
select test.refused($$select name from accounts$$, 'anonymous visitors cannot read names');
select test.refused($$select name from workspaces$$, 'anonymous visitors cannot read workspaces');
reset role;

-- 15. Sending a report on WhatsApp: the owner receives it, nobody else is chosen, numbers stay on the server.
select test.login('acc_ahmed', 'm16'); set role authenticated;
create temp table snd as select start_report_send('ath_salma', 'en') as j, 'salma' as who;
insert into snd select start_report_send('ath_youssef', 'ar'), 'youssef';
select test.ok((select count(*) from snd) = 2, 'a lab tester can send reports');
select test.refused($$select * from report_send_targets((select j->>'id' from snd limit 1))$$, 'the tester cannot read the phone numbers');
select test.refused($$select finish_report_send((select j->>'id' from snd limit 1), 1)$$, 'the app cannot mark a report as sent');
reset role; grant select on snd to service_role; grant usage on schema test to service_role; grant insert, select on test.results to service_role; grant usage on sequence test.results_n_seq to service_role; set role service_role;
select test.ok((select array_agg(phone) from report_send_targets((select j->>'id' from snd where who = 'salma'))) = array['+201005550125'], 'an adult''s report goes to the athlete');
select test.ok((select array_agg(phone) from report_send_targets((select j->>'id' from snd where who = 'youssef'))) = array['+201225550131'], 'a child''s report goes to the parent');
select finish_report_send((select j->>'id' from snd where who = 'salma'), 1), finish_report_send((select j->>'id' from snd where who = 'youssef'), 0);
reset role;
select test.ok((select count(*) from audit where action = 'send' and actor_account_id = 'acc_ahmed') = 2, 'both sends are in the access history under the tester');
select test.ok(exists (select 1 from notifications where account_id = 'acc_salma' and text like '%sent on WhatsApp%') and not exists (select 1 from notifications where account_id = 'acc_mona' and text like '%sent on WhatsApp%'), 'only a send that worked is announced');
select test.login('acc_salma', (select id from memberships where account_id = 'acc_salma' and role = 'athlete')); set role authenticated;
select test.ok(start_report_send('ath_salma', 'ar') is not null, 'the athlete can send it to their own WhatsApp');
select test.refused($$select start_report_send('ath_youssef', 'ar')$$, 'but not someone else''s report');
do $$ begin for i in 1..3 loop perform start_report_send('ath_salma', 'en'); end loop; end $$;
select test.refused($$select start_report_send('ath_salma', 'en')$$, 'a sixth send within the hour is refused');
reset role;
select test.login('acc_maya', (select id from memberships where account_id = 'acc_maya' and status = 'active' order by id limit 1)); set role authenticated;
select test.refused($$select start_report_send('ath_salma', 'en')$$, 'a coach cannot send an athlete''s report');
reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name || coalesce('  [' || detail || ']', '') from test.results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from test.results;
