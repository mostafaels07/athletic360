-- LOCAL TESTS ONLY: exactly what each of the 15 sample people can read, role by role, and who can give access.
-- "Exactly" on purpose: a change that shows anyone one record more, or one less, fails here.
delete from join_requests; delete from invite_links; -- the sample ones: a pending name is tested in 05
insert into invite_links (id, workspace_id, created_by, expires_at) values ('g_test', 'ws_academy', 'acc_hany', now() + interval '9 days');
insert into join_requests (id, link_id, workspace_id, athlete_id, asked_by, status) values ('jr_test', 'g_test', 'ws_academy', 'ath_laila', 'acc_mona', 'declined');
create temp table seen (who text, what text, ids text[]); grant all on seen to public;
do $$ declare m record; t text; ids text[]; begin
  for m in select id, account_id from memberships where status = 'active' loop
    perform test.login(m.account_id, m.id); perform set_config('role', 'authenticated', true);
    foreach t in array array['athletes','records','authorities','grants','episodes','affiliations','consents','invitations','bookings','studies','enrollments','observations','audit','invite_links','join_requests'] loop
      execute format('select coalesce(array_agg(id order by id), ''{}'') from %I', t) into ids;
      insert into seen values (m.id, t, ids);
    end loop;
    insert into seen select m.id, 'identity_links', coalesce(array_agg(enrollment_id order by enrollment_id), '{}') from identity_links;
    insert into seen select m.id, 'phones', coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(lab_contacts()) k;
    perform set_config('role', 'postgres', true);
  end loop;
end $$;
create temp table every (what text, ids text[]);
do $$ declare t text; ids text[]; begin
  foreach t in array array['athletes','records','authorities','grants','episodes','affiliations','consents','invitations','bookings','studies','enrollments','observations','audit','invite_links','join_requests'] loop
    execute format('select array_agg(id order by id) from %I', t) into ids; insert into every values (t, ids);
  end loop;
  insert into every select 'identity_links', array_agg(enrollment_id order by enrollment_id) from identity_links;
  insert into every select 'phones', array_agg(id order by id) from accounts;
end $$;
-- The lab team: everything.
select test.ok((select bool_and(s.ids = e.ids) from every e join seen s on s.what = e.what and s.who = m), n || ' sees every row of every list', (select string_agg(e.what, ', ') from every e join seen s on s.what = e.what and s.who = m where s.ids is distinct from e.ids))
from (values ('m17', 'head office'), ('m16', 'the tester'), ('m19', 'lab reception')) x(m, n);
-- Everyone else: these records and these passports, nothing more.
select test.ok((select ids from seen where who = m and what = 'records') = r and (select ids from seen where who = m and what = 'athletes') = a, n,
  (select ids::text from seen where who = m and what = 'records') || (select ids::text from seen where who = m and what = 'athletes'))
from (values
  ('m1', 'athlete Salma: her own published items, no private notes about her', array['ath_salma'], array['r_s_g1','r_s_rep','r_s_s3','r_s_t5','r_s_t6','r_s_t7','r_s_t8','r_s_t9']),
  ('m2', 'parent Mona: her two children, not the coach''s private note', array['ath_laila','ath_youssef'], array['r_l_t1','r_y_g1','r_y_rep','r_y_t1','r_y_t2','r_y_t3','r_y_t4']),
  ('m3', 'athlete Omar: his own', array['ath_omar'], array['r_o_g1','r_o_pu','r_o_t1','r_o_t2']),
  ('m4', 'coach Maya on her own: Salma''s name while her request waits, no results', array['ath_salma'], '{}'),
  ('m5', 'coach Maya at the club: what Omar shared, only the name of Salma', array['ath_omar','ath_salma'], array['r_o_g1','r_o_pu','r_o_t1','r_o_t2']),
  ('m6', 'club administrator Karim: names, no results', array['ath_omar','ath_salma'], '{}'),
  ('m7', 'academy administrator Hany: what the parent shared with him', array['ath_youssef'], array['r_y_g1','r_y_rep','r_y_t1','r_y_t2','r_y_t3','r_y_t4','r_y_tn1']),
  ('m8', 'academy coach Hany: the same', array['ath_youssef'], array['r_y_g1','r_y_rep','r_y_t1','r_y_t2','r_y_t3','r_y_t4','r_y_tn1']),
  ('m9', 'school administrator Rania: the name of the child she invited, no results', array['ath_laila'], '{}'),
  ('m10', 'physio Tarek: the shared test and his own notes', array['ath_salma'], array['r_s_a1','r_s_n1','r_s_s3','r_s_t7']),
  ('m11', 'rehab reception Dina: no passport and no record', '{}', '{}'),
  ('m12', 'physio Sherif: the one test shared with him', array['ath_omar'], array['r_o_t2']),
  ('m13', 'researcher Aya: no passport and no record', '{}', '{}'),
  ('m14', 'university coordinator Hesham: no passport and no record', '{}', '{}'),
  ('m15', 'study coordinator Hesham: no passport and no record', '{}', '{}')) x(m, n, a, r);
select test.ok(not exists (select 1 from seen where what = 'phones' and who not in ('m16','m17','m19') and ids <> '{}'), 'only the lab team gets phone numbers');
select test.ok((select array_agg(who order by who) from seen where what = 'invite_links' and ids <> '{}') = '{m16,m17,m19,m7}', 'an invitation link: its own office and the lab team');
select test.ok((select array_agg(who order by who) from seen where what = 'join_requests' and ids <> '{}') = '{m16,m17,m19,m2,m7}', 'a request to join: the same, and the family');
select test.ok((select ids from seen where who = 'm13' and what = 'identity_links') = '{}', 'the researcher cannot match a code to a name');
select test.ok(not exists (select 1 from test.missing_names()), 'nobody meets a blank name', (select string_agg(persona || ' ' || what, '; ') from test.missing_names()));

-- The lab team gives access at once; the family is told and can end it.
select test.login('acc_khaled', 'm19'); set role authenticated;
select test.refused($$select request_access('ath_omar', '{test_result}', '{read}', 'x', 4, '')$$, 'the lab team has nothing to request');
create temp table given as select offer_grant('ath_omar', 'acc_tarek', 'ws_physio', 'clinician', array['r_o_t1'], '{read}', current_date + 30, 'Second opinion') as id; grant select on given to public;
select test.refused($$select offer_grant('ath_omar', 'acc_tarek', 'ws_physio', 'clinician', array['r_s_t9'], '{read}', current_date + 30, 'x')$$, 'the lab cannot mix in another athlete''s test');
select test.refused($$select offer_grant('ath_salma', 'acc_tarek', 'ws_physio', 'clinician', array['r_s_n1'], '{read}', current_date + 30, 'x')$$, 'nor pass on a private note');
select test.refused($$select offer_grant('ath_salma', 'acc_aya', 'ws_study', 'researcher', array['r_s_t9'], '{read}', current_date + 30, 'x')$$, 'nor give a researcher a passport');
select approve_request('g_c1', array['r_s_t9'], current_date + 30, '{read}');
select test.refused($$update grants set expiry = current_date + 999$$, 'seeing everything is not changing everything: grants');
select test.refused($$update records set "values" = '[]'$$, 'and records only through the app');
select test.refused($$select set_consent('ath_salma', 'data_processing', false)$$, 'the lab does not agree or refuse for the family');
select test.refused($$select publish_record('r_s_n1')$$, 'nor publish a clinician''s private note');
select test.refused($$select phone from accounts$$, 'phone numbers only through the one function');
reset role;
select test.login('acc_tarek', 'm10'); set role authenticated;
select test.ok((select array_agg(id) from records where athlete_id = 'ath_omar') = array['r_o_t1'], 'the physio opens that one test at once, nothing else of his');
select test.refused($$select offer_grant('ath_omar', 'acc_maya', 'ws_maya', 'coach', array['r_o_t1'], '{read}', current_date + 30, 'x')$$, 'and cannot pass it on');
select test.refused($$select revoke_grant('g_o_m')$$, 'or end somebody else''s access');
select test.refused($$select approve_request('g_l_s', '{}', current_date + 30, '{read}')$$, 'or approve a request');
reset role;
select test.login('acc_maya', 'm4'); set role authenticated;
select test.ok((select array_agg(id) from records) = array['r_s_t9'], 'the coach whose request the lab approved sees that item only');
reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select test.ok((select count(*) from notifications where link = '/access' and text like 'The Athlete 360° lab gave Dr. Tarek Nabil access%') = 1, 'the athlete is told');
select test.ok(exists (select 1 from audit where actor_account_id = 'acc_khaled' and action = 'approve') and exists (select 1 from accounts where id = 'acc_khaled'), 'and sees in the access history who gave it');
select revoke_grant((select id from given));
select set_block('acc_tarek', true);
reset role;
select test.login('acc_tarek', 'm10'); set role authenticated;
select test.ok(not exists (select 1 from records where athlete_id = 'ath_omar'), 'the athlete ends it and it is over');
reset role;
select test.login('acc_nadia', 'm17'); set role authenticated;
select test.refused($$select offer_grant('ath_omar', 'acc_tarek', 'ws_physio', 'clinician', array['r_o_t1'], '{read}', current_date + 30, 'x')$$, 'the lab cannot let in someone the athlete blocked');
select revoke_grant('g_o_m');
reset role;
select test.ok(exists (select 1 from notifications where account_id = 'acc_omar' and text like 'The Athlete 360° lab ended Maya Samir%') and exists (select 1 from notifications where account_id = 'acc_maya' and text like 'Access to Omar%ended%'), 'when the lab ends access, both sides are told');
-- Leaving the lab team, or working in another role, ends all of it.
insert into memberships (id, account_id, workspace_id, role, status, start) values ('m_x', 'acc_ahmed', 'ws_club', 'coach', 'active', current_date);
select test.login('acc_ahmed', 'm_x'); set role authenticated;
select test.ok((select count(*) from records) = 0 and lab_contacts() = '{}', 'a tester working as a club coach sees nothing of the lab');
reset role;
select test.login('acc_nadia', 'm17'); set role authenticated;
select end_staff('m16');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
select test.ok((select count(*) from records) = 0 and (select count(*) from athletes) = 0 and lab_contacts() = '{}', 'someone who left the lab sees nothing');
reset role;
set role anon; select set_config('request.jwt.claim.sub', '', false);
select test.refused($$select count(*) from records$$, 'signed out: nothing');
select test.refused($$select lab_contacts()$$, 'and no phone numbers');
reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name || coalesce('  [' || detail || ']', '') from test.results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from test.results;
