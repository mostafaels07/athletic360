-- LOCAL TESTS ONLY: shared branding. An organisation's logo and colour on its page, somebody new joining in one step, the
-- lab team adding an academy with its administrator, and people who work in an organisation.
delete from join_requests; delete from invite_links; -- the sample ones
insert into auth.users (id, phone, phone_confirmed_at) select ('00000000-0000-4000-8000-00000000000' || n)::uuid, '20100555099' || n, case when n < 9 then now() end from generate_series(1, 9) n;
-- Signed in with a code, before there is an account.
create or replace function test.number(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000' || n, false) $$;
create temp table pic as select 'data:image/png;base64,iVBORw0KGgo' || repeat('A', 60) as png, 'data:image/webp;base64,' || encode('RIFF'::bytea || '\x01020304'::bytea || 'WEBPVP8 '::bytea || repeat('x', 60)::bytea, 'base64') as webp;
grant select on pic to public;

-- The look.
select test.login('acc_hany', 'm7'); set role authenticated;
create temp table l as select make_invite_link('ws_academy', null, 30) as id; grant select on l to public;
select save_brand('ws_academy', '#0B6B3A', (select replace(webp, E'\n', '') from pic), '#ffffff');
select test.ok((select colour || ' ' || plate || ' ' || left(logo, 16) from org_brands where workspace_id = 'ws_academy') = '#0B6B3A #ffffff data:image/webp;', 'the office saves its logo and colour');
select save_brand('ws_academy', null, null, null);
select test.ok((select colour is null and logo is null from org_brands where workspace_id = 'ws_academy'), 'and takes them off again');
select save_brand('ws_academy', '#1034a6', (select png from pic), null);
select test.refused($$select save_brand('ws_club', '#1034a6', null, null)$$, 'not for another organisation');
select test.refused($$select save_brand('ws_academy', 'red;background:url(//x)', null, null)$$, 'a colour is a colour');
select test.refused($$select save_brand('ws_academy', null, null, 'url(https://evil.example/x.png)')$$, 'behind the logo too');
select test.refused($$select save_brand('ws_academy', null, 'https://evil.example/logo.png', null)$$, 'a logo is a picture, not an address');
select test.refused($$select save_brand('ws_academy', null, 'data:image/svg+xml;base64,' || repeat('A', 80), null)$$, 'not an SVG, which can hold a program');
select test.refused($$select save_brand('ws_academy', null, 'data:image/png;base64,' || repeat('A', 80), null)$$, 'nor something that only calls itself a PNG');
select test.refused($$select save_brand('ws_academy', null, 'data:image/webp;base64,UklGR' || repeat('A', 80), null)$$, 'or a WebP');
select test.refused($$select save_brand('ws_academy', null, (select png from pic) || repeat('A', 120000), null)$$, 'nor a huge one');
select test.refused($$insert into org_brands (workspace_id, logo) values ('ws_club', 'x')$$, 'and only through the app');
select test.refused($$select updated_by from org_brands$$, 'who changed it is not shown');
reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.refused($$select save_brand('ws_academy', '#000000', null, null)$$, 'a coach does not change the look');
reset role;
select test.login('acc_mona', 'm2'); set role authenticated;
select test.refused($$select save_brand('ws_p_mona', '#000000', null, null)$$, 'nor a parent, not even for their own space');
reset role;
select test.login('acc_khaled', 'm19'); set role authenticated;
select save_brand('ws_school', '#7a1f3d', null, null);
select test.ok((select colour from org_brands where workspace_id = 'ws_school') = '#7a1f3d', 'the lab team does it for any organisation');
select test.refused($$select save_brand('ws_lab', '#000000', null, null)$$, 'but not for the lab, whose look is ours');
reset role;
select set_config('request.jwt.claim.sub', '', false); set role anon;
select test.ok(link_info(id) -> 'brand' ->> 'colour' = '#1034a6' and link_info(id) -> 'brand' ->> 'logo' like 'data:image/png;%' and link_info(id) -> 'sports' = '["squash"]' and link_info(id) ->> 'kind' = 'group', 'whoever opens the link sees it, signed out', link_info(id)::text) from l;
select test.refused($$select * from org_brands$$, 'the list of all of them is not for everyone');
select test.refused($$select save_brand('ws_academy', null, null, null)$$, 'signed out, nobody changes it');
reset role;

-- Somebody new: number, code, one page, one tap.
select test.number(1); set role authenticated;
select test.ok((select id from my_account()) is null and link_info((select id from l)) ->> 'state' = 'open', 'a confirmed number without an account reads the page');
select test.refused($$select join_new((select id from l), 'Heba Farouk', 'ar', 'Adam', 'Farouk', (current_date - interval '30 years')::date, 'M', 'squash', 'guardian')$$, 'a parent does not add an adult');
select test.refused($$select join_new((select id from l), '<b>x</b>', 'ar', 'Adam', 'Farouk', (current_date - interval '11 years')::date, 'M', 'squash', 'guardian')$$, 'no tags in a name');
select test.refused($$select join_new('g00000000000000000000', 'Heba Farouk', 'ar', 'Adam', 'Farouk', (current_date - interval '11 years')::date, 'M', 'squash', 'guardian')$$, 'nor with a link that does not exist');
select test.ok((select id from my_account()) is null, 'and when it is refused, nothing is left behind');
create temp table kid as select join_new((select id from l), 'Heba Farouk', 'ar', 'Adam', ' Farouk ', (current_date - interval '11 years')::date, 'M', 'squash', 'guardian') as id; grant select on kid to public;
select test.ok((select name || ' ' || phone || ' ' || locale from my_account()) = 'Heba Farouk +201005550991 ar' and app.my_role() = 'guardian', 'one tap makes the account');
select test.ok((select first_name || ' ' || last_name || ' ' || array_to_string(sports, '') from athletes) = 'Adam Farouk squash' and (select purpose from consents) = 'data_processing', 'the passport, with the yes to keeping the data');
select test.ok((select status || ' ' || workspace_id from join_requests) = 'pending ws_academy', 'and the request');
select test.ok(join_new((select id from l), 'Heba Farouk', 'ar', 'Adam', 'Farouk', (current_date - interval '11 years')::date, 'M', 'squash', 'guardian') = (select id from kid) and (select count(*) from athletes) = 1 and (select count(*) from join_requests) = 1, 'tapped twice: still one passport and one request');
select join_new((select id from l), 'ignored', 'ar', 'Nour', 'Farouk', (current_date - interval '9 years')::date, 'F', 'squash', 'guardian');
select test.ok((select count(*) from athletes) = 2 and (select name from my_account()) = 'Heba Farouk', 'a second child comes to the same account');
reset role;
select test.number(9); set role authenticated;
select test.refused($$select join_new((select id from l), 'No Code', 'ar', 'Sara', 'X', (current_date - interval '11 years')::date, 'F', 'squash', 'guardian')$$, 'a number that was not confirmed makes nothing');
reset role;
select set_config('request.jwt.claim.sub', '', false); set role anon;
select test.refused($$select join_new((select id from l), 'Nobody', 'ar', 'Sara', 'X', (current_date - interval '11 years')::date, 'F', 'squash', 'guardian')$$, 'signed out, nobody joins');
reset role;
-- Opened at work: a coach whose child plays too.
select test.login('acc_maya', 'm5'); set role authenticated;
select join_new((select id from l), 'ignored', 'ar', 'Lina', 'Samir', (current_date - interval '8 years')::date, 'F', 'squash', 'guardian');
select test.ok(app.my_role() = 'guardian' and (select count(*) from join_requests) = 1, 'somebody at work joins from a space of their own');
reset role;
-- The yes opens the page again, now with its circle closed.
select test.login('acc_hany', 'm7'); set role authenticated;
select decide_joins((select array_agg(id) from join_requests where athlete_id = (select id from kid)), true, null);
reset role;
select test.ok((select link || ' ' || kind from notifications n join accounts a on a.id = n.account_id where a.name = 'Heba Farouk') = '/join/' || (select id from l) || ' access', 'the news of the yes opens their page');

-- A private link, for a number that has no account yet.
select test.login('acc_hany', 'm7'); set role authenticated;
create temp table p as select invite_person('Aly', '0100 555 0992', 'See you Sunday') as id; grant select on p to public;
select stop_invite_link((select id from l));
reset role;
select test.number(3); set role authenticated;
select test.ok(link_info(id) ->> 'yours' = 'false' and link_info(id) ->> 'note' is null, 'another confirmed number is told it is not theirs') from p;
select test.refused($$select join_new((select id from p), 'Somebody Else', 'en', 'Some', 'Body', '2000-01-01', 'M', 'squash', 'self')$$, 'and cannot use it');
select test.refused($$select join_new((select id from l), 'Somebody Else', 'en', 'Some', 'Body', '2000-01-01', 'M', 'squash', 'self')$$, 'nobody joins with a stopped link');
reset role;
select test.number(2); set role authenticated;
select test.ok(link_info(id) ->> 'yours' = 'true' and link_info(id) ->> 'note' = 'See you Sunday', 'the right number reads the message before it has an account') from p;
select join_new((select id from p), 'Aly Hassan', 'en', 'Aly', 'Hassan', '2000-01-01', 'M', 'squash', 'self');
select test.ok((select status from affiliations) = 'accepted' and link_info((select id from p)) ->> 'state' = 'used', 'and is on the list at once: the academy chose this number');
reset role;

-- People who work there.
select test.login('acc_hany', 'm7'); set role authenticated;
create temp table st as select invite_org_staff('ws_academy', 'coach', 'Nour Coach', '0100 555 0994') as id; grant select on st to public;
select test.ok(invite_org_staff('ws_academy', 'staff', '', '+201005550994') = (select id from st), 'the same number again: the same link');
select test.ok((select role || recipient_name from invitations where id = (select id from st)) = 'staffNour Coach', 'with the new role');
select invite_org_staff('ws_academy', 'coach', '', '+201005550994');
select test.refused($$select invite_org_staff('ws_club', 'coach', 'X', '01005550995')$$, 'not for another organisation');
select test.refused($$select invite_org_staff('ws_academy', 'lab_admin', 'X', '01005550995')$$, 'not as head office of the lab');
select test.refused($$select invite_org_staff('ws_academy', 'clinician', 'X', '01005550995')$$, 'nor for work an academy does not have');
select test.refused($$select invite_org_staff('ws_academy', 'coach', 'X', '12')$$, 'not without a whole number');
reset role;
select test.login('acc_hany', 'm8'); set role authenticated;
select test.refused($$select invite_org_staff('ws_academy', 'admin', 'X', '01005550995')$$, 'a coach invites nobody to the team');
reset role;
select test.login('acc_khaled', 'm19'); set role authenticated;
select test.refused($$select invite_org_staff('ws_lab', 'lab_admin', 'X', '01005550995')$$, 'and nobody gets into the lab this way');
reset role;
select set_config('request.jwt.claim.sub', '', false); set role anon;
select test.ok(link_info(id) ->> 'kind' = 'staff' and link_info(id) ->> 'role' = 'coach' and link_info(id) ->> 'ends' = '94' and link_info(id)::text not like '%0994%' and link_info(id)::text not like '%Nour%', 'the link shows the work and two digits, no name and no number') from st;
select test.refused($$select answer_staff_link((select id from st), true, 'X Y', 'en')$$, 'signed out, nobody answers');
reset role;
select test.number(5); set role authenticated;
select test.refused($$select answer_staff_link((select id from st), true, 'Not Me', 'en')$$, 'another number cannot answer');
select test.refused($$select join_new((select id from st), 'Not Me', 'en', 'Not', 'Me', '2000-01-01', 'M', 'squash', 'self')$$, 'or join with it');
reset role;
select test.number(4); set role authenticated;
select test.refused($$select answer_staff_link((select id from st), true, '', 'en')$$, 'a name is needed');
select answer_staff_link((select id from st), true, 'Nour Ali', 'en');
select test.ok(app.my_role() = 'coach' and app.my_ws() = 'ws_academy' and (select count(*) from memberships where account_id = app.uid()) = 1, 'yes gives the role, and nothing else');
select test.refused($$select answer_staff_link((select id from st), true, 'Nour Ali', 'en')$$, 'it works once');
select test.ok(not exists (select 1 from records) and not exists (select 1 from athletes where id = 'ath_salma'), 'the role opens no results');
reset role;
select test.ok((select count(*) from notifications where account_id = 'acc_hany' and text = 'Nour Ali joined The Squash Academy.' and link = '/staff') = 1, 'the sender is told');
-- Somebody who has an account already, and a no.
select test.login('acc_hany', 'm7'); set role authenticated;
create temp table st2 as select invite_org_staff('ws_academy', 'admin', 'Maya', '01005550201') as id; grant select on st2 to public;
create temp table st3 as select invite_org_staff('ws_academy', 'coach', 'Nobody', '01005550996') as id; grant select on st3 to public;
create temp table st4 as select invite_org_staff('ws_academy', 'coach', 'Wrong', '01005550997') as id; grant select on st4 to public;
select cancel_invitation((select id from st4));
reset role;
select test.ok(exists (select 1 from notifications where account_id = 'acc_maya' and link = '/join/' || (select id from st2)), 'somebody with an account is also told in the app');
select test.login('acc_maya', 'm5'); set role authenticated;
select answer_staff_link((select id from st2), true, '', 'ar');
select test.ok(app.my_ws() = 'ws_academy' and app.my_role() = 'admin' and (select name from my_account()) = 'Maya Samir', 'they keep their account and start in the new role');
reset role;
select test.number(6); set role authenticated;
select answer_staff_link((select id from st3), false, '', 'ar');
reset role;
select test.ok((select status from invitations where id = (select id from st3)) = 'declined' and not exists (select 1 from accounts where phone = '+201005550996'), 'a no makes no account');
select test.number(7); set role authenticated;
select test.refused($$select answer_staff_link((select id from st4), true, 'Wrong One', 'ar')$$, 'a cancelled link is over');
reset role;
-- The sender lost the right in between.
select test.login('acc_hany', 'm7'); set role authenticated;
create temp table st5 as select invite_org_staff('ws_academy', 'coach', 'Later', '01005550997') as id; grant select on st5 to public;
reset role;
update memberships set status = 'ended' where id = 'm7';
select test.number(7); set role authenticated;
select test.refused($$select answer_staff_link((select id from st5), true, 'Later One', 'ar')$$, 'an invitation ends with the right of whoever sent it');
reset role;
update memberships set status = 'active' where id = 'm7';

-- The lab team adds an academy.
select test.login('acc_hany', 'm7'); set role authenticated;
select test.refused($$select add_organisation('academy', 'Mine', 'بتاعتي', '{squash}', null, null, null, 'Hany', '01005550401')$$, 'nobody else adds an organisation');
reset role;
select test.login('acc_ahmed', 'm16'); set role authenticated;
select test.refused($$select add_organisation('lab', 'Second Lab', 'معمل تاني', '{squash}', null, null, null, 'Sara Adel', '01005550998')$$, 'not a second lab');
select test.refused($$select add_organisation('academy', E'\u0422he Squash Academy', 'أكاديمية', '{squash}', null, null, null, 'Sara Adel', '01005550998')$$, 'not with letters that only look like ours');
select test.refused($$select add_organisation('academy', 'The Squash Academy', 'واحدة تانية', '{squash}', null, null, null, 'Sara Adel', '01005550998')$$, 'not the same name twice');
select test.refused($$select add_organisation('academy', 'Nile Squash School', 'مدرسة النيل', '{}', null, null, null, 'Sara Adel', '01005550998')$$, 'not without a sport');
select test.refused($$select add_organisation('academy', 'Nile Squash School', 'مدرسة النيل', '{squash}', null, 'javascript:1', null, 'Sara Adel', '01005550998')$$, 'not with a picture that is none');
select test.refused($$select add_organisation('academy', 'Nile Squash School', 'مدرسة النيل', '{squash}', null, null, null, 'Sara Adel', '')$$, 'nor without the number of whoever runs it');
select test.ok(not exists (select 1 from workspaces where name = 'Nile Squash School'), 'and when it is refused, nothing is left behind');
create temp table o as select add_organisation('group', 'Nile Squash School', 'مدرسة النيل للإسكواش', '{squash,padel}', '#0b6b3a', (select png from pic), '#f3f3f0', 'Sara Adel', '01005550998') as x; grant select on o to public;
select test.ok((select kind || ' ' || name_ar || ' ' || array_to_string(sports, '+') from workspaces where id = (select x ->> 'workspaceId' from o)) = 'group مدرسة النيل للإسكواش squash+padel', 'the lab team adds a training group');
select test.ok((select colour || ' ' || plate from org_brands where workspace_id = (select x ->> 'workspaceId' from o)) = '#0b6b3a #f3f3f0', 'with its logo and colour');
select test.ok(make_invite_link((select x ->> 'workspaceId' from o), null, 30) ~ '^g', 'and its link');
reset role;
select test.number(8); set role authenticated;
select answer_staff_link((select x ->> 'invitationId' from o), true, 'Sara Adel', 'ar');
select test.ok(app.runs_org((select x ->> 'workspaceId' from o)) and make_invite_link(app.my_ws(), null, 30) ~ '^g', 'its administrator accepts and runs it');
select test.refused($$select make_invite_link('ws_academy', null, 30)$$, 'and runs no other');
select test.refused($$select add_organisation('academy', 'Another', 'تانية', '{squash}', null, null, null, 'Sara Adel', '01005550998')$$, 'or adds one');
select test.ok(not app.is_lab() and not exists (select 1 from records) and not exists (select 1 from athletes), 'and sees nobody until people join');
select test.refused($$select end_staff('m7')$$, 'and ends nobody''s work elsewhere');
create temp table sara as select id from memberships where account_id = app.uid(); grant select on sara to public;
reset role;
-- A wrong number that accepted is put right by the lab team.
select test.login('acc_ahmed', 'm16'); set role authenticated;
select end_staff((select id from sara));
select test.refused($$select end_staff('m17')$$, 'the lab''s own team stays with head office');
reset role;
select test.number(8); set role authenticated;
select test.ok(app.my_role() is null, 'the lab team ends the access of a wrong administrator');
select test.refused($$select save_brand((select x ->> 'workspaceId' from o), null, null, null)$$, 'who can change nothing any more');
reset role;
-- Deleting an account leaves the organisation and its look.
select test.login('acc_hany', 'm7'); set role authenticated;
select save_brand('ws_academy', '#123456', null, null); select delete_my_account();
reset role;
select test.ok((select colour || coalesce(updated_by, ' nobody') from org_brands where workspace_id = 'ws_academy') = '#123456 nobody', 'an administrator who deletes their account leaves the look, without the name');

select case when ok then 'PASS ' else 'FAIL ' end || name || coalesce('  [' || detail || ']', '') from test.results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from test.results;
