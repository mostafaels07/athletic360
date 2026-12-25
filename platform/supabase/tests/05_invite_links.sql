-- LOCAL TESTS ONLY: invitation links. A group link of an academy, a private link for one number, and what neither may do.
delete from join_requests; delete from invite_links; -- the sample ones
insert into auth.users (id, phone, phone_confirmed_at) values ('00000000-0000-4000-8000-000000000001', '201005550999', now()), ('00000000-0000-4000-8000-000000000002', '201005550888', now());
insert into teams (id, workspace_id, name, sport, season) values ('tm_other', 'ws_club', 'Other', 'squash', '2026/27');

-- Making a link.
select test.login('acc_hany', 'm7'); set role authenticated;
create temp table l as select make_invite_link('ws_academy', 'tm_a_u13', 30) as id; grant select on l to public;
select test.ok((select id from l) ~ '^g[0-9a-f]{20}$', 'the office makes a link nobody can guess');
select test.ok(make_invite_link('ws_academy', 'tm_a_u13', 90) = (select id from l) and (select count(*) from invite_links) = 1, 'asking again gives the same link more time');
create temp table l2 as select make_invite_link('ws_academy', null, 7) as id; grant select on l2 to public;
select test.ok((select id from l2) <> (select id from l), 'the whole academy has its own link');
select test.refused($$select make_invite_link('ws_club', null, 30)$$, 'not for another organisation');
select test.refused($$select make_invite_link('ws_academy', 'tm_other', 30)$$, 'nor for another organisation''s team');
select test.refused($$select make_invite_link('ws_academy', null, 9999)$$, 'nor for ever');
select test.refused($$insert into invite_links (workspace_id, expires_at) values ('ws_academy', now())$$, 'and only through the app');
reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.refused($$select make_invite_link('ws_academy', null, 30)$$, 'a coach does not make the link');
reset role;
select test.login('acc_khaled', 'm19'); set role authenticated;
select test.ok(make_invite_link('ws_club', null, 30) is not null, 'lab reception makes one for any academy, club or school');
select test.refused($$select make_invite_link('ws_physio', null, 30)$$, 'but not for a clinic');
reset role;

-- Opening it, signed out. As often as WhatsApp likes.
select set_config('request.jwt.claim.sub', '', false); set role anon;
select test.ok(link_info(id) ->> 'state' = 'open' and link_info(id) ->> 'orgKind' = 'academy' and link_info(id) ->> 'team' = 'U13 development', 'opening the link shows who invites') from l;
select test.ok(link_info(id) ->> 'state' = 'open', 'opening it again changes nothing') from l;
select test.ok(link_info('g00000000000000000000') is null and link_info('inv1') is null and link_info('inv6') is null, 'an unknown code shows nothing, nor does a request or a study');
select test.ok(link_info('inv3') ->> 'ends' = '77' and link_info('inv3') ->> 'note' is null and link_info('inv3')::text not like '%0177%', 'a private link shows two digits of the number, not the message');
select test.refused($$select request_join('x', '{ath_laila}')$$, 'signed out, nobody joins');
select test.refused($$select * from join_requests$$, 'or reads who asked');
reset role;

-- Someone new: account, passport for a child, ask to join.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false); set role authenticated;
select create_account('New Parent', 'guardian', 'ar');
create temp table kid as select create_passport('Ali', 'New', (current_date - interval '11 years')::date, 'M', 'squash', 'guardian') as id; grant select on kid to public;
select request_join((select id from l), array[(select id from kid)]);
select request_join((select id from l), array[(select id from kid)]);
select test.ok((select count(*) from join_requests) = 1, 'a new parent asks to join; twice is once');
select test.refused($$select request_join((select id from l), '{ath_youssef}')$$, 'not with somebody else''s child');
select test.refused($$select decide_joins((select array_agg(id) from join_requests), true, null)$$, 'and cannot approve themselves');
select test.ok((select count(*) from affiliations) = 0, 'asking is not joining');
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select test.ok((select count(*) from join_requests) = 0, 'one family does not see another');
select request_join((select id from l2), '{ath_youssef,ath_laila}');
select test.ok((select array_agg(athlete_id) from join_requests) = '{ath_laila}', 'someone who already belongs is not asked for again');
select test.ok((select count(*) from athletes) = 2, 'and keeps the passport they had');
select withdraw_join((select id from join_requests));
select test.refused($$select withdraw_join((select id from join_requests))$$, 'a request can be taken back, once');
select request_join((select id from l2), '{ath_laila}');
reset role;
select test.ok((select count(*) from notifications where account_id = 'acc_hany' and link = '/invites') = 1, 'the office gets one line, not one for each person');

-- The office.
select test.login('acc_karim', 'm6'); set role authenticated;
select test.ok((select count(*) from join_requests) = 0 and not exists (select 1 from athletes where first_name = 'Ali'), 'another organisation sees nobody');
select test.refused($$select stop_invite_link((select id from l))$$, 'and cannot stop the link');
reset role;
create temp table asked as select id, athlete_id from join_requests where status = 'pending'; grant select on asked to public;
select test.login('acc_karim', 'm6'); set role authenticated;
select test.refused($$select decide_joins((select array_agg(id) from asked), true, null)$$, 'or approve for it');
reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.ok(not exists (select 1 from athletes where first_name = 'Ali') and (select count(*) from join_requests) = 0, 'the coach does not see who is asking');
reset role;
select test.login('acc_hany', 'm7'); set role authenticated;
select test.ok(exists (select 1 from athletes where first_name = 'Ali') and exists (select 1 from accounts where name = 'New Parent'), 'the office sees the child''s and the parent''s name');
select test.ok(not exists (select 1 from records where athlete_id = 'ath_laila'), 'and no result');
select test.refused($$select phone from accounts$$, 'nor a phone number');
select test.refused($$select decide_joins((select array_agg(id) from asked), true, 'tm_other')$$, 'not into another organisation''s team');
select decide_joins((select array_agg(id) from asked where athlete_id <> 'ath_laila'), true, null);
select decide_joins((select array_agg(id) from asked), false, null);
select test.ok((select team_id || ' ' || season || ' ' || status from affiliations where athlete_id = (select id from kid)) = 'tm_a_u13 2026/27 accepted', 'approved: on the list, in the team of the link', (select row(a.*)::text from affiliations a where athlete_id = (select id from kid)));
select test.ok(not exists (select 1 from athletes where id = 'ath_laila'), 'declined: the name is gone from their screen');
select test.ok(not exists (select 1 from records where athlete_id = (select id from kid)) and not exists (select 1 from grants where athlete_id = (select id from kid)), 'joining shares no results');
reset role;
select test.ok((select count(*) from affiliations where athlete_id = 'ath_laila' and workspace_id = 'ws_academy') = 0, 'declined is not joined');
select test.ok((select count(*) from notifications n join accounts a on a.id = n.account_id where a.name = 'New Parent' and text like '%approved Ali New%') = 1, 'the parent is told');

-- Three times is enough, and a stopped link is over.
select test.login('acc_mona', 'm2'); set role authenticated;
select request_join((select id from l2), '{ath_laila}');
select test.refused($$select respond_link('inv2', '{ath_laila}', true)$$, 'an invitation that names an athlete is answered in the inbox, not here');
select withdraw_join((select id from join_requests where status = 'pending'));
select test.refused($$select request_join((select id from l2), '{ath_laila}')$$, 'nobody asks again and again');
reset role;
select test.login('acc_hany', 'm7'); set role authenticated;
select stop_invite_link((select id from l));
select test.ok(link_info((select id from l)) ->> 'state' = 'ended', 'a stopped link says so');
select test.ok(make_invite_link('ws_academy', 'tm_a_u13', 7) <> (select id from l), 'and the next link is a new one');
reset role;
update invite_links set expires_at = now() - interval '1 minute' where id = (select id from l2);
select test.login('acc_omar', 'm3'); set role authenticated;
select test.refused($$select request_join((select id from l), '{ath_omar}')$$, 'nobody joins with a stopped link');
select test.refused($$select request_join((select id from l2), '{ath_omar}')$$, 'or after its last day');
reset role;

-- A private link.
select test.login('acc_hany', 'm7'); set role authenticated;
create temp table p as select invite_person('Aly', '0100 555 0888', 'See you Sunday') as id; grant select on p to public;
select test.ok(invite_person('', '+201005550888', '') = (select id from p) and (select recipient_name || note from invitations where id = (select id from p)) = 'AlySee you Sunday', 'the same number again: the same link');
select test.refused($$select invite_person('<b>x</b>', '01005550888', '')$$, 'no tags in a name');
create temp table p2 as select invite_person('Wrong', '0100 555 0777', null) as id; grant select on p2 to public;
select cancel_invitation((select id from p2));
select test.refused($$select cancel_invitation('inv2')$$, 'the office cancels its own invitations only');
reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select test.ok(link_info((select id from p)) ->> 'yours' = 'false' and link_info((select id from p)) ->> 'note' is null, 'someone else who opens it is told it is not theirs');
select test.refused($$select respond_link((select id from p), '{ath_omar}', true)$$, 'and cannot use it');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false); set role authenticated;
select create_account('Aly Hassan', 'self', 'en');
create temp table aly as select create_passport('Aly', 'Hassan', '2000-01-01', 'M', 'squash', 'self') as id; grant select on aly to public;
select test.ok(link_info((select id from p)) ->> 'yours' = 'true' and link_info((select id from p)) ->> 'note' = 'See you Sunday', 'the person with that number sees the message');
select test.refused($$select respond_link((select id from p), '{ath_omar}', true)$$, 'not for somebody else''s passport');
select respond_link((select id from p), array[(select id from aly)], true);
select test.refused($$select respond_link((select id from p), array[(select id from aly)], true)$$, 'it works once');
select test.ok((select status from affiliations) = 'accepted' and link_info((select id from p)) ->> 'state' = 'used', 'yes is enough: the academy chose this number');
reset role;
select test.ok((select count(*) from notifications where account_id = 'acc_hany' and text = 'An invitation you sent was accepted.') = 1, 'the sender is told');

-- From a clinician: yes opens the clinical file, no earlier result.
select test.login('acc_tarek', 'm10'); set role authenticated;
create temp table c as select invite_person('Omar', '+20 111 555 0140', '') as id; grant select on c to public;
reset role;
select test.login('acc_omar', 'm3'); set role authenticated;
select respond_link((select id from c), '{ath_omar}', true);
reset role;
select test.login('acc_tarek', 'm10'); set role authenticated;
select test.ok(app.can_do('ath_omar', 'write_episode') is not null and not exists (select 1 from records where athlete_id = 'ath_omar'), 'the clinician can open a file, and sees no earlier result');
select test.ok(open_episode('ath_omar', 'Ankle') is not null, 'and does');
reset role;

-- Leaving, and being taken off the list.
select test.login('acc_maya', 'm5'); set role authenticated;
select test.refused($$select end_affiliation('af3')$$, 'a coach takes nobody off the list');
reset role;
select test.login('acc_hany', 'm7'); set role authenticated;
select test.refused($$select end_affiliation('af3')$$, 'nor does another organisation');
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select end_affiliation('af2');
reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.ok(not exists (select 1 from athletes where id = 'ath_youssef') and not exists (select 1 from records where athlete_id = 'ath_youssef' and source = 'lab'), 'a family that leaves is no longer seen there');
reset role;
select test.login('acc_karim', 'm6'); set role authenticated;
select end_affiliation('af3');
reset role;
select test.ok((select status from grants where id = 'g_o_m') = 'revoked' and exists (select 1 from notifications where account_id = 'acc_omar' and text like '%no longer on the list%'), 'taken off the list: the coach''s access ends and the athlete is told');

-- A coach whose own child joins.
select test.login('acc_karim', 'm6'); set role authenticated;
select open_own_space('guardian'); select open_own_space('guardian');
select test.ok(app.my_role() = 'guardian' and (select count(*) from memberships where account_id = 'acc_karim' and role = 'guardian') = 1, 'someone with only a work role gets one space of their own');
select test.ok((select count(*) from join_requests) = 0, 'where the work role does not reach');
reset role;
select test.ok(not exists (select 1 from test.missing_names()), 'nobody meets a blank name', (select string_agg(persona || ' ' || what, '; ') from test.missing_names()));

select case when ok then 'PASS ' else 'FAIL ' end || name || coalesce('  [' || detail || ']', '') from test.results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from test.results;
