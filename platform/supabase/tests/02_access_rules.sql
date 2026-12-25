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
select test.ok(exists (select 1 from notifications where account_id = 'acc_maya' and text like '%your request was approved%'), 'coach was notified of the approval');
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
select test.ok((import_results('[{"code":"A360-0131","date":"2026-12-20","metric":"cmj","value":29.4},{"code":"A360-0131","date":"2026-12-20","metric":"sprint20","value":3.55},{"code":"A360-9999","date":"2026-12-20","metric":"cmj","value":30}]'::jsonb, 'dwall-2026-12-20.csv')) = '{"created": 1, "added": 0, "same": 0, "unmatched": ["A360-9999"]}'::jsonb, 'import: one session created, unknown code reported');
select test.ok((select label from records where athlete_id = 'ath_youssef' and date = '2026-12-20') = 'T5', 'import labels the session T5 after T4');
select test.ok(import_results('[{"code":"A360-0131","date":"2026-12-20","metric":"cmj","value":29.40},{"code":"A360-0131","date":"2026-12-20","metric":"sprint20","value":3.55}]'::jsonb, 'again.csv') = '{"created": 0, "added": 0, "same": 2, "unmatched": []}'::jsonb, 'the same file again stores nothing');
select test.ok(import_results('[{"code":"A360-0131","date":"2026-12-20","metric":"cmj","value":30.1},{"code":"A360-0131","date":"2026-12-20","metric":"sway","value":612,"side":"L","device":"ProKin"},{"code":"A360-0131","date":"2026-12-20","metric":"sway","value":580,"side":"R","device":"ProKin"}]'::jsonb, 'prokin.csv') = '{"created": 0, "added": 1, "same": 0, "unmatched": []}'::jsonb, 'a second device on that day completes the draft');
select test.ok((select "values" = '[{"metric":"sprint20","value":3.55},{"metric":"cmj","value":30.1},{"metric":"sway","value":612,"side":"L"},{"metric":"sway","value":580,"side":"R"}]'::jsonb and device = 'TecnoBody, ProKin' from records where athlete_id = 'ath_youssef' and date = '2026-12-20'), 'one session, the newer jump, both legs, both devices');
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select test.ok(not exists (select 1 from records where athlete_id = 'ath_youssef' and date = '2026-12-20'), 'parent does not see the draft before it is published');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
select publish_record((select id from records where athlete_id = 'ath_youssef' and date = '2026-12-20'));
select test.ok(import_results('[{"code":"A360-0131","date":"2026-12-20","metric":"cmj","value":30.1},{"code":"A360-0131","date":"2026-12-20","metric":"cmj","value":30.1,"side":"L"}]'::jsonb, 'late.csv') = '{"created": 1, "added": 0, "same": 1, "unmatched": []}'::jsonb, 'after publishing, only what is new becomes a new draft');
select test.ok((select count(*) from records where athlete_id = 'ath_youssef' and date = '2026-12-20' and visibility = 'published') = 1 and (select jsonb_array_length("values") from records where athlete_id = 'ath_youssef' and date = '2026-12-20' and visibility = 'published') = 4, 'and what is published stays as it was');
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
select test.ok((select array_agg(id) from workspaces where kind = 'personal' and id <> 'ws_deleted') = array['ws_p_salma'], 'personal spaces carry a name too: she sees only her own', (select string_agg(id, ',' order by id) from workspaces where kind = 'personal'));
select test.ok(exists (select 1 from accounts where id = 'acc_maya') and exists (select 1 from accounts where id = 'acc_tarek'), 'athlete still finds coaches and clinicians to share with');
select test.ok(exists (select 1 from accounts where id = 'acc_ahmed'), 'athlete reads the name of the lab tester who made her results');
reset role;
select test.login('acc_dina', 'm11'); set role authenticated;
select test.ok(not exists (select 1 from accounts where id in ('acc_salma', 'acc_mona', 'acc_omar')), 'reception cannot read the names of athletes or parents');
reset role;
select test.login('acc_aya', 'm13'); set role authenticated;
select test.ok(not exists (select 1 from accounts where id in ('acc_salma', 'acc_mona', 'acc_omar')) and not exists (select 1 from workspaces where kind = 'personal' and id <> 'ws_deleted' and id <> all (select workspace_id from memberships where account_id = 'acc_aya')), 'researcher cannot read participants'' names');
reset role;
-- A stranger who has only just registered.
insert into auth.users (id, phone, phone_confirmed_at) values ('00000000-0000-4000-8000-000000000001', '201005559999', now());   -- digits only, as Supabase Auth keeps it
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false); set role authenticated;
select test.ok((select count(*) from accounts a where a.id <> 'acc_deleted' and not exists (select 1 from memberships m where m.account_id = a.id and m.role in ('coach','clinician','admin'))) = 0, 'before making an account, a stranger reads professionals'' names only', (select string_agg(id, ',' order by id) from accounts));
select create_account('New Person', 'guardian');
select test.ok((select array_agg(a.name) from accounts a where a.id <> 'acc_deleted' and not exists (select 1 from memberships m where m.account_id = a.id and m.role in ('coach','clinician','admin'))) = array['New Person'], 'a newly registered stranger reads her own name and professionals only', (select string_agg(id, ',' order by id) from accounts));
select test.ok((select array_agg(name) from workspaces where kind = 'personal' and id <> 'ws_deleted') = array['New Person'], 'a newly registered stranger sees no one else''s personal space', (select string_agg(id, ',' order by id) from workspaces where kind = 'personal'));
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
insert into auth.users (id, phone, phone_confirmed_at) values ('00000000-0000-4000-8000-000000000002', '971501234567', now());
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

-- 15. Publishing queues one "results are ready" WhatsApp message for the owner; numbers stay on the server.
select test.ok((select count(*) from whatsapp_messages where athlete_id = 'ath_youssef' and status = 'queued') = 1, 'publishing a test queued one message');
select test.login('acc_ahmed', 'm16'); set role authenticated;
select import_results('[{"code":"A360-0125","date":"2026-12-21","metric":"cmj","value":33},{"code":"A360-0125","date":"2026-12-22","metric":"cmj","value":33.2}]'::jsonb, 'two-days.csv');
select publish_record(id) from records where athlete_id = 'ath_salma' and date in ('2026-12-21', '2026-12-22') and visibility = 'private';
select test.ok((select count(*) from whatsapp_messages where athlete_id = 'ath_salma') = 1, 'two sessions published together send one message');
select test.refused($$select * from claim_whatsapp_messages()$$, 'the tester cannot read the phone numbers');
select test.refused($$select finish_whatsapp_message('x', 1)$$, 'the app cannot mark a message as sent');
select test.refused($$insert into whatsapp_messages (kind, record_id, athlete_id, created_by) values ('results', 'r_s_t9', 'ath_salma', 'acc_ahmed')$$, 'the app cannot queue a message without publishing');
reset role;
grant usage on schema test to service_role; grant insert, select on test.results to service_role; grant usage on sequence test.results_n_seq to service_role;
set role service_role;
create temp table took as select * from claim_whatsapp_messages();
select test.ok((select array_agg(phone order by phone) from took) = array['+201005550125', '+201225550131'], 'the adult gets their own message, the child''s goes to the parent', (select string_agg(phone, ',') from took));
select test.ok((select first_name from took where phone = '+201225550131') = 'يوسف', 'the parent''s message is in their language');
select test.ok((select count(*) from claim_whatsapp_messages()) = 0, 'a message is taken only once');
select finish_whatsapp_message(id, case when phone = '+201005550125' then 1 else 0 end) from took;
select test.ok((select count(*) from claim_whatsapp_messages()) = 1, 'a message that failed is tried again');
reset role;
select test.ok((select count(*) from audit where action = 'send' and actor_account_id = 'acc_ahmed') = 2, 'both are in the access history');
select test.login('acc_maya', (select id from memberships where account_id = 'acc_maya' and status = 'active' order by id limit 1)); set role authenticated;
select test.ok((select count(*) from whatsapp_messages) = 0, 'a coach sees no messages');
reset role;

-- 16. Schedule: head office puts people in charge of single locations; nobody else can change times.
select test.login('acc_khaled', 'm19'); set role authenticated;
select fill_schedule();
select test.ok((select count(*) from slots where location_id = 'loc_zayed' and start > now()) > 10, 'weekly hours make the slots by themselves', (select count(*)::text from slots where location_id = 'loc_zayed'));
select test.ok((select bool_and(to_char(start at time zone 'Africa/Cairo', 'HH24:MI') in ('15:00','16:30','18:00','19:30')) from slots where location_id = 'loc_zayed'), 'at Cairo times, inside the opening hours');
select test.ok((select count(*) from records) > 20, 'lab reception sees the results too');
create temp table sl as select id, start, minutes from slots where location_id = 'loc_newcairo' and start > now() and booked < capacity and not exists (select 1 from bookings b where b.slot_id = slots.id) order by start limit 3;
select block_time('loc_newcairo', (select min(start) from sl), (select min(start) + interval '90 minutes' from sl), 'Device repair');
select test.ok((select blocked from slots where id = (select id from sl order by start limit 1)), 'the person in charge blocks a time');
select test.refused($$select block_time('loc_zayed', now(), now() + interval '1 day', 'x')$$, 'but not at another location');
select test.refused($$select save_schedule_rule('loc_zayed', '{}', 90, 3, 4)$$, 'and cannot change its hours');
select test.refused($$select set_schedule_manager('acc_khaled', 'loc_zayed', true)$$, 'and cannot put themselves in charge of it');
select test.refused($$select invite_staff('+20 100 555 0140', 'lab_admin', '{}')$$, 'and cannot add staff');
select test.refused($$insert into schedule_managers (account_id, location_id, given_by) values ('acc_khaled', 'loc_zayed', 'acc_khaled')$$, 'nor write the list directly');
select test.refused($$select set_slot_capacity((select id from slots where booked > 1 and start > now() and location_id = 'loc_newcairo' limit 1), 1)$$, 'places cannot go below the people booked');
select test.refused($$select add_slot('loc_newcairo', (select min(start) + interval '30 minutes' from sl), 60, 2)$$, 'an extra slot cannot overlap another');
select add_slot('loc_newcairo', ((current_date + 3) + time '10:00') at time zone 'Africa/Cairo', 60, 2);
select test.ok(exists (select 1 from slots where manual and minutes = 60), 'an extra slot can be added');
reset role; grant select on sl to authenticated;
select test.login('acc_omar', 'm3'); set role authenticated;
select test.refused($$select book('ath_omar', (select id from sl order by start limit 1), 'pk_retest', true)$$, 'nobody can book a blocked time');
select test.ok((select count(*) from schedule_blocks) = 0, 'athletes do not see why a time is closed');
create temp table bk as select book('ath_omar', (select id from sl order by start offset 1 limit 1), 'pk_retest', true) as id;
reset role; grant select on bk to authenticated;
select test.login('acc_ahmed', 'm16'); set role authenticated;
select test.refused($$select move_booking((select id from bk), (select id from sl order by start offset 2 limit 1))$$, 'a tester who is not in charge cannot move people');
select test.refused($$select cancel_booking((select id from bk))$$, 'or cancel them');
reset role;
select test.login('acc_khaled', 'm19'); set role authenticated;
select move_booking((select id from bk), (select id from sl order by start offset 2 limit 1));
select test.ok((select slot_id from bookings where id = (select id from bk)) = (select id from sl order by start offset 2 limit 1), 'the person in charge moves a booking');
-- New hours keep booked people and rebuild the rest, twice over.
select save_schedule_rule('loc_newcairo', '{"6":{"from":"10:00","to":"14:00"}}', 60, 5, 3);
select test.ok((select status = 'confirmed' from bookings where id = (select id from bk)) and exists (select 1 from slots where id = (select id from sl order by start offset 2 limit 1) and booked = capacity), 'new hours keep people who are booked, and close their old slot to others');
select cancel_booking((select id from bk));
select save_schedule_rule('loc_newcairo', '{"0":{"from":"16:00","to":"20:30"},"1":{"from":"16:00","to":"20:30"},"2":{"from":"16:00","to":"20:30"},"3":{"from":"16:00","to":"20:30"},"4":{"from":"16:00","to":"20:30"},"6":{"from":"16:00","to":"20:30"}}', 90, 4, 4);
select test.ok((select minutes = 90 and capacity = 4 from slots where id = (select id from sl order by start offset 2 limit 1)), 'going back to the old hours reopens the times');
select test.ok(not exists (select 1 from slots a join slots b on a.location_id = b.location_id and a.id < b.id and a.capacity > 0 and b.capacity > 0 and a.start > now() and a.start < b.start + make_interval(mins => b.minutes) and b.start < a.start + make_interval(mins => a.minutes)), 'no two open slots overlap at a location');
select test.refused($$select save_schedule_rule('loc_newcairo', '{"1":{"from":"20:00","to":"16:00"}}', 60, 5, 3)$$, 'closing before opening is refused');
select unblock_time((select id from schedule_blocks where removed_at is null));
select test.ok(not exists (select 1 from slots where blocked and start > now()), 'unblocking opens the time again');
reset role;
select test.ok((select array_agg(kind order by kind) from whatsapp_messages where athlete_id = 'ath_omar') = array['cancelled','moved'], 'the athlete is told about the move and the cancellation');
select test.ok((select count(*) from notifications where account_id = 'acc_omar' and link = '/book') >= 2, 'and in the app');
select test.login('acc_nadia', 'm17'); set role authenticated;
select set_schedule_manager('acc_ahmed', 'loc_zayed', true);
select set_schedule_manager('acc_khaled', 'loc_newcairo', false);
select invite_staff('0111 555 0140', 'reception', array['loc_zayed']);
select add_location('Lab Alexandria', 'معمل الإسكندرية', 'Alexandria', 'الإسكندرية');
select test.ok((select count(*) from locations where kind = 'lab') = 3, 'head office adds a location');
reset role;
select test.login('acc_khaled', 'm19'); set role authenticated;
select test.refused($$select block_time('loc_newcairo', now(), now() + interval '1 day', 'x')$$, 'someone taken off a location loses it at once');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
select block_time('loc_zayed', now() + interval '2 days', now() + interval '3 days', null);
select test.ok(true, 'someone put in charge can start at once');
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select test.refused($$select respond_staff((select i.id from invitations i where i.role = 'reception'), true)$$, 'an invitation to someone else cannot be used');
reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select respond_staff((select id from invitations where role = 'reception'), true);
select test.refused($$select respond_staff((select id from invitations where role = 'reception'), true)$$, 'an invitation works once');
reset role;
select test.ok(exists (select 1 from memberships where account_id = 'acc_omar' and role = 'reception' and status = 'active') and exists (select 1 from schedule_managers where account_id = 'acc_omar' and location_id = 'loc_zayed' and "end" is null), 'the invited person joins with that role and location');
select test.login('acc_nadia', 'm17'); set role authenticated;
select end_staff((select id from memberships where account_id = 'acc_omar' and role = 'reception'));
reset role;
select test.ok(not exists (select 1 from schedule_managers where account_id = 'acc_omar' and "end" is null), 'removing them from the team ends it');

-- 17. Reports, blocks and the testing-day request.
select test.login('acc_mona', 'm2'); set role authenticated;
select test.refused($$select report_content('record', 'r_s_t9', 'wrong', null)$$, 'you can only report what you can read');
select test.refused($$select report_content('record', 'r_y_nothing', 'wrong', null)$$, 'and what exists');
select report_content('record', 'r_y_g1', 'wrong', 'This goal is not for Youssef');
select report_content('record', 'r_y_g1', 'wrong', 'Pressed twice');
select test.ok((select count(*) from content_reports) = 1, 'a parent reports a coach''s goal; pressing twice sends one report');
select test.refused($$select close_report((select id from content_reports), true)$$, 'only head office decides on a report');
reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.ok((select count(*) from content_reports) = 0, 'the person reported does not see the report');
reset role;
select test.login('acc_nadia', 'm17'); set role authenticated;
select test.ok((select content like 'G1%20 m sprint%' and note = 'This goal is not for Youssef' from content_reports), 'head office reads what was reported');
select test.ok((select count(*) from accounts where id in ('acc_mona', 'acc_hany')) = 2, 'and who reported whom');
select close_report((select id from content_reports), true);
reset role;
select test.ok(not exists (select 1 from records where id = 'r_y_g1') and exists (select 1 from notifications where account_id = 'acc_mona' and text like 'We checked your report%removed%'), 'removing it takes it out of the passport and tells the parent');
select test.ok(exists (select 1 from notifications where account_id = 'acc_hany' and text like '%removed something you wrote%'), 'and tells the author');
select test.login('acc_mona', 'm2'); set role authenticated;
select test.refused($$select set_block('acc_omar', true)$$, 'you can only block someone whose name you can see');
select set_block('acc_hany', true);
select test.ok((select status from grants where id = 'g_y_a') = 'revoked', 'blocking a coach ends his access');
reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.ok((select count(*) from account_blocks) = 0, 'the blocked coach is not told');
create temp table rq as select request_access('ath_youssef', array['test_result'], array['read'], 'Season', 4, 'Please') as id;
select test.ok((select status from grants where id = (select id from rq)) = 'pending', 'he can still ask, and sees his request waiting');
reset role; grant select on rq to authenticated;
select test.ok(not exists (select 1 from notifications where account_id = 'acc_mona' and text like 'Hany%asked%' and at > now() - interval '1 minute'), 'but no notification reaches the parent');
select test.login('acc_mona', 'm2'); set role authenticated;
select test.ok(not exists (select 1 from invitations where grant_id = (select id from rq)) and not exists (select 1 from grants where id = (select id from rq)), 'nor the request itself');
select test.ok((select name from accounts where id = 'acc_hany') = 'Hany Mostafa', 'she sees who she blocked');
select set_block('acc_hany', false);
select test.ok(exists (select 1 from invitations where grant_id = (select id from rq)), 'after unblocking she sees it');
reset role;
select test.login('acc_rania', 'm9'); set role authenticated;
select test.refused($$select request_testing_day('')$$, 'a testing day request says when and for how many');
select request_testing_day('Last week of January, 40 pupils');
reset role;
select test.ok(exists (select 1 from notifications where account_id = 'acc_nadia' and link = '/days' and text like 'Cairo Horizons School%40 pupils'), 'the school''s request for a testing day reaches head office');
select test.login('acc_salma', 'm1'); set role authenticated;
select test.refused($$select request_testing_day('Any day')$$, 'athletes do not ask for testing days');
select test.refused($$select create_passport('Too', 'Young', (current_date - interval '18 years' + interval '1 day')::date, 'F', 'squash', 'self')$$, 'one day short of 18: no passport of your own');
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select test.refused($$select create_passport('Too', 'Small', (current_date - interval '4 years' + interval '1 day')::date, 'F', 'squash', 'guardian')$$, 'a child must be 4');
select test.refused($$select create_passport('Grown', 'Up', (current_date - interval '18 years')::date, 'F', 'squash', 'guardian')$$, 'and not yet 18');
reset role;
update counters set value = 10000 where name = 'athlete_code'; set role authenticated;
create temp table many as select create_passport('Number', 'Ten Thousand', (current_date - interval '9 years')::date, 'F', 'squash', 'guardian') as id;
reset role;
select test.ok((select code from athletes where id = (select id from many)) = 'A360-10000', 'athlete number 10,000 gets a number of their own');
select app.erase_athlete((select id from many));

-- 18. Phone notifications.
\set key '''BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'', ''BTBZMqHH6r4Tts7J_aSIgg'''
select test.login('acc_salma', 'm1'); set role authenticated;
select test.refused($$select save_push('https://evil.example/push', 'x', 'y', 'en')$$, 'only real push services are accepted');
select test.refused($$select save_push('https://fcm.googleapis.com.evil.example/x', 'x', 'y', 'en')$$, 'also when the address looks like one');
select save_push('https://fcm.googleapis.com/fcm/send/salma', :key, 'en');
select save_push('https://web.push.apple.com/salma-ipad', :key, 'ar');
select test.refused($$select endpoint from push_subscriptions$$, 'nobody reads phones from the app');
select test.refused($$select claim_push()$$, 'nor the waiting messages');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
create temp table t1 as select add_record('ath_salma', 'test_result', 'December retest', null, '[{"metric":"cmj","value":33}]') as id;
create temp table t2 as select add_record('ath_omar', 'test_result', 'No phone', null, '[{"metric":"cmj","value":47}]') as id;
select publish_record((select id from t1)); select publish_record((select id from t2));
reset role; grant select on t1, t2 to authenticated;
create temp table p1 as select * from claim_push();
select test.ok((select count(*) from p1) = 2 and (select bool_and(kind = 'results' and link = '/report/ath_salma' and unread >= 1) from p1), 'publishing reaches both of her phones, and nobody without a phone', (select string_agg(kind || link, ',') from p1));
select test.ok((select array_agg(lang order by lang) from p1) = array['ar', 'en'], 'each phone in its own language');
select test.ok((select count(*) from claim_push()) = 0, 'each message is taken once');
select finish_push((select ids from p1 limit 1), (select array_agg(phone) from p1 where lang = 'ar'));
select test.ok((select count(*) from push_subscriptions where account_id = 'acc_salma') = 1, 'a phone that no longer exists is dropped');
select test.ok((select count(*) from claim_push()) = 1, 'a message that did not arrive is tried again');
select test.login('acc_salma', 'm1'); set role authenticated;
select set_push_kind('results', false); select set_push_kind('results', false);
select test.ok((select push_off from my_account()) = array['results'], 'she switches one kind off');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
create temp table t3 as select add_record('ath_salma', 'test_result', 'Switched off', null, '[{"metric":"cmj","value":33}]') as id;
select publish_record((select id from t3)); reset role;
select test.ok((select count(*) from claim_push()) = 0, 'and gets no more of it on the phone');
select test.ok(exists (select 1 from notifications where account_id = 'acc_salma' and text like '%Switched off%' and not read), 'the app still shows it');
select test.login('acc_omar', 'm3'); set role authenticated;
select save_push('https://fcm.googleapis.com/fcm/send/salma', :key, 'en');
reset role;
select test.ok((select array_agg(account_id) from push_subscriptions) = array['acc_omar'], 'a phone follows whoever is signed in on it');
select test.login('acc_salma', 'm1'); set role authenticated;
select remove_push('https://fcm.googleapis.com/fcm/send/salma');
reset role;
select test.ok((select count(*) from push_subscriptions) = 1, 'nobody can switch off someone else''s phone');

-- 19. Consent: storing results, and taking part in a study.
select test.login('acc_mona', 'm2'); set role authenticated;
create temp table had as select count(*) as n from records where athlete_id = 'ath_youssef';
select set_consent('ath_youssef', 'data_processing', false);
select test.ok((select count(*) from records where athlete_id = 'ath_youssef') = (select n from had), 'taking back consent to store results removes nothing');
select test.ok(add_record('ath_youssef', 'goal', 'His own goal', null, null) is not null, 'the family still writes its own goals');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
select test.refused($$select add_record('ath_youssef', 'test_result', 'After', null, '[{"metric":"cmj","value":30}]')$$, 'but nobody else adds anything');
select test.ok(import_results('[{"code":"A360-0131","date":"2026-12-22","metric":"cmj","value":30},{"code":"A360-0125","date":"2026-12-22","metric":"cmj","value":33}]'::jsonb, 'x.csv') = '{"created": 1, "added": 0, "same": 0, "unmatched": ["A360-0131"]}'::jsonb, 'an import leaves that athlete out and says so');
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select set_consent('ath_youssef', 'data_processing', true);
select set_consent('ath_youssef', 'research_contact', false); select set_consent('ath_laila', 'research_contact', false);
select test.ok(not exists (select 1 from invitations where purpose = 'study'), 'no study invitations for someone who switched them off');
select set_consent('ath_laila', 'research_contact', true);
select test.ok(exists (select 1 from invitations where purpose = 'study') and (select count(*) from studies) = 1, 'with them on, she can read about the study she is invited to');
select test.refused($$select respond_study('inv6', 'ath_youssef', true)$$, 'nobody joins the same study twice');
select test.refused($$select respond_study('inv5', 'ath_laila', true)$$, 'or with an invitation for someone else');
reset role;
select test.login('acc_salma', 'm1'); set role authenticated;
select test.ok((select count(*) from studies) = 0 and (select count(*) from enrollments) = 0, 'people who are not invited see no study');
reset role;
select test.login('acc_aya', 'm13'); set role authenticated;
select test.ok((select count(*) from invitations) = 0, 'a researcher does not learn who was invited');
select test.refused($$select save_study_info('study_1', 'en', (select info -> 'en' from studies), '1.3')$$, 'or write what participants read');
reset role;
select test.login('acc_maya', 'm4'); set role authenticated;
select test.refused($$select invite('study', '+20 111 555 0140', 'x')$$, 'only the coordinator of a study invites to it');
reset role;
select test.login('acc_hesham', 'm15'); set role authenticated;
select test.refused($$select save_study_info('study_1', 'en', '{"purpose":"Only this"}', '1.3')$$, 'the text for participants has every part');
select test.refused($$select save_study_info('study_1', 'en', (select info -> 'en' || '{"risks":"None"}' from studies), '1.2')$$, 'a text that people agreed to never changes under the same version');
select save_study_info('study_1', 'en', (select info -> 'en' || '{"risks":"Tired legs for a day"}' from studies), '1.3');
create temp table si as select invite('study', '+20 111 555 0140', 'Study') as id;
reset role; grant select on si to authenticated;
select test.ok((select kind = 'access' from notifications where account_id = 'acc_omar' and text like 'You are invited to take part%'), 'the person invited is told', (select string_agg(kind || text, ',') from notifications where account_id = 'acc_omar'));
select test.login('acc_omar', 'm3'); set role authenticated;
select test.refused($$select respond_study((select id from si), 'ath_salma', true)$$, 'nobody agrees for another person');
reset role; update studies set approval_to = current_date - 1; set role authenticated;
select test.refused($$select respond_study((select id from si), 'ath_omar', true)$$, 'or joins after the approval has ended');
reset role; update studies set approval_to = current_date + 90; set role authenticated;
select respond_study((select id from si), 'ath_omar', true);
select test.ok((select participant_code || ' ' || consent_version || ' ' || status from enrollments) = 'P-015 1.3 enrolled', 'saying yes gives a code and keeps the version agreed to', (select string_agg(participant_code || ' ' || consent_version || ' ' || status, ',') from enrollments));
select test.refused($$select respond_study((select id from si), 'ath_omar', true)$$, 'an invitation is answered once');
reset role;
select test.login('acc_aya', 'm13'); set role authenticated;
select record_observation((select id from enrollments where participant_code = 'P-015'), 1, 'cmj', 45);
select test.ok((select count(*) from identity_links) = 0, 'the researcher works with the code only');
select test.refused($$select leave_study((select id from enrollments where participant_code = 'P-015'))$$, 'and cannot take anyone out');
reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select leave_study((select id from enrollments));
reset role;
select test.login('acc_aya', 'm13'); set role authenticated;
select test.refused($$select record_observation((select id from enrollments where participant_code = 'P-015'), 2, 'cmj', 46)$$, 'after he leaves, nothing new is collected');
select test.ok((select count(*) from observations where enrollment_id = (select id from enrollments where participant_code = 'P-015')) = 1, 'what was collected stays under the code');
reset role;
select test.ok((select count(*) from notifications where account_id = 'acc_hesham' and text like 'P-015%') = 2, 'the coordinator is told both times');

-- 20. "Delete my account", person by person.
create temp table plan (who text, p jsonb); grant all on plan to authenticated;
update memberships set status = 'ended' where role = 'lab_admin' and account_id <> 'acc_nadia';  -- added in section 13: Nadia is alone again
select test.login('acc_nadia', 'm17'); set role authenticated;
insert into plan select 'nadia', my_deletion_plan();
select test.refused($$select delete_my_account()$$, 'the only head office person hands over first');
reset role;
select test.ok((select (p->>'headOffice')::boolean from plan where who = 'nadia'), 'and the plan says so');

-- Mona: two children nobody else controls.
update slots set booked = 3 where id = 'slot_6_1';
create temp table before as select (select booked from slots where id = 'slot_6_1') as booked, (select count(*) from observations) as obs, (select count(*) from records) as recs;
select test.login('acc_mona', 'm2'); set role authenticated;
insert into plan select 'mona', my_deletion_plan();
select delete_my_account();
select test.ok(app.uid() is null and (select count(*) from athletes) = 0 and (select count(*) from notifications) = 0, 'the parent''s sign-in opens nothing any more');
select test.refused($$select create_account('Mona Again', 'guardian')$$, 'and cannot open a new account');
select test.refused($$select delete_my_account()$$, 'nor delete twice');
reset role;
select test.ok((select p #>> '{passports,0,name}' = 'Youssef Adel' and p #>> '{passports,1,name}' = 'Laila Adel' and (p->>'bookings')::int = 1 and p->'kept' = '[]' from plan where who = 'mona'), 'the plan named both children and the booking', (select p::text from plan where who = 'mona'));
select test.ok(test.traces(array['acc_mona', 'Mona Adel', '201225550131', 'ath_youssef', 'ath_laila', 'Youssef Adel', 'Laila Adel', 'ws_p_mona']) is null, 'nothing about the parent or the children is left in any table', test.traces(array['acc_mona', 'Mona Adel', '201225550131', 'ath_youssef', 'ath_laila', 'Youssef Adel', 'Laila Adel', 'ws_p_mona']));
select test.ok((select booked from slots where id = 'slot_6_1') = (select booked - 1 from before), 'the booked place is free again');
select test.ok((select count(*) from observations) = (select obs from before) and (select status from enrollments where id = 'enr_7') = 'withdrawn', 'the study keeps its coded numbers and collects no more');

-- Maya: her own practice, and a job at a club. What she wrote for Omar stays, unsigned.
update grants set status = 'active', revoked_at = null, expiry = current_date + 30 where id = 'g_o_m';
select test.login('acc_maya', 'm4'); set role authenticated;
insert into plan select 'maya', my_deletion_plan();
select delete_my_account();
reset role;
select test.ok((select p->'practices' = '["Maya Samir Coaching"]' and (p->>'signed')::int >= 2 and p->'passports' = '[]' from plan where who = 'maya'), 'the coach''s plan names her practice and what stays', (select p::text from plan where who = 'maya'));
select test.ok(test.traces(array['acc_maya', 'Maya Samir', '201005550201', 'ws_maya']) is null, 'nothing of the coach is left', test.traces(array['acc_maya', 'Maya Samir', '201005550201', 'ws_maya']));
select test.ok((select author_account_id = 'acc_deleted' and workspace_id = 'ws_club' from records where id = 'r_o_pu') and exists (select 1 from workspaces where id = 'ws_club'), 'her update stays in the athlete''s passport, and the club stays');
select test.ok((select count(*) from notifications where account_id = 'acc_omar' and text like 'Someone you shared with deleted%' and link = '/access') = 1, 'the athlete is told that shared access ended');
select test.login('acc_omar', 'm3'); set role authenticated;
select test.ok((select a.name from records r join accounts a on a.id = r.author_account_id where r.id = 'r_o_pu') = 'Deleted account', 'he reads "Deleted account" as the author');
reset role;

-- Tarek works alone: his private notes go. Sherif works in a centre: the patient file stays with it.
select test.login('acc_sherif', 'm12'); set role authenticated;
select add_record('ath_omar', 'clinical_note', 'Session 3', 'Private', null, 'ep_r1');
insert into plan select 'sherif', my_deletion_plan();
select delete_my_account();
reset role;
select test.login('acc_tarek', 'm10'); set role authenticated;
insert into plan select 'tarek', my_deletion_plan();
select delete_my_account();
reset role;
select test.ok((select (p->>'notes')::int = 2 and (p->>'signed')::int = 1 and (p->>'access')::int = 1 from plan where who = 'tarek') and (select (p->>'notes')::int = 0 and (p->>'signed')::int >= 1 from plan where who = 'sherif'), 'their plans count private notes and signed items', (select string_agg(p::text, ' ') from plan where who in ('tarek', 'sherif')));
select test.ok(not exists (select 1 from records where id in ('r_s_n1', 'r_s_a1')) and (select author_account_id || workspace_id from records where id = 'r_s_s3') = 'acc_deletedws_deleted', 'the physio''s private notes are gone, his published summary stays unsigned');
select test.ok(exists (select 1 from records where title = 'Session 3' and workspace_id = 'ws_rehab' and author_account_id = 'acc_deleted') and (select status from episodes where id = 'ep_r1') = 'closed', 'the centre keeps its patient file, closed');
select test.ok(test.traces(array['acc_tarek', 'acc_sherif', 'Tarek', 'Sherif', 'ws_physio']) is null, 'nothing of the two clinicians is left', test.traces(array['acc_tarek', 'acc_sherif', 'Tarek', 'Sherif', 'ws_physio']));

-- Ahmed leaves lab results that were not published yet.
select test.login('acc_ahmed', 'm16'); set role authenticated;
create temp table dr as select add_record('ath_omar', 'test_result', 'Waiting', null, '[{"metric":"cmj","value":48}]') as id;
select delete_my_account();
reset role; grant select on dr to authenticated;
select test.login('acc_khaled', 'm19'); set role authenticated;
select test.refused($$select publish_record((select id from dr))$$, 'reception cannot publish what a tester left');
reset role;
select test.login('acc_nadia', 'm17'); set role authenticated;
select publish_record((select id from dr));
reset role;
select test.ok((select visibility = 'published' from records where id = (select id from dr)), 'head office publishes the results a deleted tester left');
select test.ok(test.traces(array['acc_ahmed', 'Ahmed Zaki']) is null, 'nothing of the tester is left', test.traces(array['acc_ahmed', 'Ahmed Zaki']));

-- Karim is the club's only administrator. Omar is an athlete with a booking and shared results.
select test.login('acc_karim', 'm6'); set role authenticated;
insert into plan select 'karim', my_deletion_plan();
select delete_my_account();
reset role;
select test.ok((select p->'noAdmin' = '["Nile Racquet Club"]' from plan where who = 'karim') and exists (select 1 from notifications where account_id = 'acc_nadia' and text like 'Nile Racquet Club has no administrator%'), 'head office hears that a club has no administrator');
select test.login('acc_khaled', 'm19'); set role authenticated;
select delete_my_account();
reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select delete_my_account();
reset role;
select test.ok(test.traces(array['acc_karim', 'acc_khaled', 'acc_omar', 'ath_omar', 'Omar Saleh', 'Karim Fouad', 'Khaled Rizk', '201115550140']) is null, 'nothing of the administrator, the location manager or the athlete is left', test.traces(array['acc_karim', 'acc_khaled', 'acc_omar', 'ath_omar', 'Omar Saleh', 'Karim Fouad', 'Khaled Rizk', '201115550140']));
select test.ok((select count(*) from audit where action = 'delete' and actor_account_id = 'acc_deleted') = 8, 'the log keeps one line per deletion, without a person');
select test.ok(not exists (select * from test.missing_names()), 'everyone who is left still reads every name on their screens', (select string_agg(persona || ' ' || what, '; ') from test.missing_names()));
-- The same phone number can start again.
insert into auth.users (id, phone, phone_confirmed_at) values ('00000000-0000-4000-8000-0000000000aa', '201225550131', now());
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000aa', false); set role authenticated;
select test.ok(create_account('Mona Adel', 'guardian') is not null, 'the same phone number can open a new, empty account');
select test.ok((select count(*) from athletes) = 0 and (select count(*) from notifications) = 0, 'and finds nothing of the old one');
reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name || coalesce('  [' || detail || ']', '') from test.results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from test.results;
