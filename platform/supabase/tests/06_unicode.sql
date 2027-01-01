-- Unicode tricks (1 January 2027): letters that change into others, look-alikes, hidden characters, text that runs backwards.
-- No rule in the database changes letters before comparing, and no column treats two different texts as equal.
select test.ok(not exists (select 1 from pg_proc p join pg_language l on l.oid = p.prolang where pronamespace in ('public'::regnamespace, 'app'::regnamespace) and l.lanname in ('sql','plpgsql')
  and prosrc ~ '\m(lower|upper|initcap|casefold|citext|unaccent)\M *\(|\milike\M|~\*'), 'no database rule changes upper or lower case',
  (select string_agg(proname, ', ') from pg_proc where pronamespace in ('public'::regnamespace, 'app'::regnamespace) and prosrc ~ '\m(lower|upper|initcap|casefold|citext|unaccent)\M *\(|\milike\M|~\*'));
select test.ok(not exists (select 1 from pg_policies where coalesce(qual, '') || coalesce(with_check, '') ~* '\m(lower|upper|ilike)\M|~~\*|~\*'), 'nor does any row rule');
select test.ok(not exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_collation l on l.oid = a.attcollation where c.relnamespace = 'public'::regnamespace and not l.collisdeterministic)
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and udt_name = 'citext'), 'every column compares byte for byte');

-- Phone numbers.
select test.ok(app.phone(x) = '+201005550125', 'the same number: ' || x) from unnest(array['01005550125', '0100 555 0125', '+20 (100) 555-0125', '0020 100 555 0125', '201005550125', '٠١٠٠٥٥٥٠١٢٥', '+٢٠١٠٠٥٥٥٠١٢٥', '۰۱۰۰۵۵۵۰۱۲۵', '01٠٠5550125', U&'\202A+20\00A0100 555 0125\202C']) x;
select test.ok(app.phone(x) = '', 'not a number, and never another one: ' || x) from unnest(array['０１００５５５０１２５', '0100555𝟎125', 'O1005550125', '01005550l25', '0100555०125', '0100555²125', '+20+1005550125', '01005550125 ext 7', '123', '', '01005550125012501250125']) x;

select test.login('acc_karim', 'm6'); set role authenticated;
select test.refused($$select invite_person('Ali', '０１００５５５０１２５', '')$$, 'an invitation to a number in wide digits is refused');
select test.refused($$select invite_person('Ali', '0100555O125', '')$$, 'and to one with a letter O for a zero');
create temp table inv as select invite_person('علي', '٠١٠٠٥٥٥٠٨٨٨', E'See you\u202E \u200Bsoon 👨‍👩‍👧 قريب') as id; grant select on inv to public;
select test.ok((select recipient_contact from invitations where id = (select id from inv)) = '+201005550888', 'Arabic digits reach the right number');
select test.ok((select note from invitations where id = (select id from inv)) = 'See you soon 👨‍👩‍👧 قريب', 'hidden characters leave a note, emoji and Arabic stay');
select test.refused($$select invite_person(U&'S\0430lma', '01005550889', '')$$, 'a Cyrillic letter in the name of an invitation is refused');
-- Links: another alphabet, case or an invisible character makes it another link.
create temp table lnk as select make_invite_link('ws_club', null, 7) as id; grant select on lnk to public;
select test.ok(link_info((select id from lnk)) is not null, 'the real link opens');
select test.ok(link_info(translate((select id from lnk), '0123456789', '٠١٢٣٤٥٦٧٨٩')) is null, 'not with Arabic digits');
select test.ok(link_info(translate((select id from lnk), 'gabcdef0', 'GABCDEF0')) is null, 'not in capitals');
select test.ok(link_info((select id from lnk) || U&'\200B') is null, 'not with a hidden character');
select test.ok(link_info(translate((select id from lnk), 'gace', U&'\0261\0430\0441\0435')) is null, 'not with look-alike letters');
-- Team names, written past the screen.
select test.refused($$select add_team(U&'U15 p\0435rformance', 'squash')$$, 'a team that looks like another team is refused');
create temp table tm as select add_team(E'  U17\u200B \u202Esquad\u202C ', 'squash') as id;
select test.ok((select name from teams where id = (select id from tm)) = 'U17 squad', 'hidden characters leave a team name');
reset role;
select test.ok((select count(*) from teams where sport = U&'squ\0430sh') = 0, 'no odd sport to start with');
do $$ begin update teams set sport = U&'squ\0430sh'; perform test.ok(false, 'a sport in look-alike letters is refused'); exception when check_violation then perform test.ok(true, 'a sport in look-alike letters is refused'); end $$;
do $$ begin update athletes set code = 'A360-٠١٢٥' where id = 'ath_omar'; perform test.ok(false, 'an Athlete ID in other digits is refused'); exception when check_violation then perform test.ok(true, 'an Athlete ID in other digits is refused'); end $$;
do $$ begin update accounts set phone = '+٢٠١٠٠٥٥٥٠١٢٥' where id = 'acc_omar'; perform test.ok(false, 'a stored phone in other digits is refused'); exception when check_violation then perform test.ok(true, 'a stored phone in other digits is refused'); end $$;
do $$ begin perform app.add_staff('x', 'ws_lab', 'lab_admin'); perform test.ok(false, 'nobody joins the lab with a broken number'); exception when raise_exception then perform test.ok(true, 'nobody joins the lab with a broken number'); end $$;

-- Names of accounts and athletes.
insert into auth.users (id, phone, phone_confirmed_at) values ('00000000-0000-4000-8000-0000000000c1', '201005558890', now());
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c1', false); set role authenticated;
select test.refused(format('select create_account(%L, ''guardian'')', x), 'not a name: ' || w) from (values
  (U&'M\0430ya Samir', 'Cyrillic a'), (U&'\041C\0430\0443\0430', 'all Cyrillic'), (U&'\039Caya', 'Greek M'), (U&'\13B7aya', 'Cherokee M'), (U&'Ma\0443a', 'Cyrillic y'), (U&'\A4DFaya', 'Lisu letter'),
  (U&'\200B\200B\200B', 'only invisible'), (U&'\3164\3164', 'only fillers'), ('...', 'only dots'), (U&'M\0300\0301\0302\0303aya', 'piled marks'), (U&'May\0251', 'phonetic a'), (U&'M\1D00ya', 'small capital a')) v(x, w);
select test.refused($$select create_account('Maya', 'guardıan')$$, 'a role word with a dotless i is not that role');
select test.refused($$select create_account('Maya', 'ſelf')$$, 'nor with a long s');
select test.refused($$select create_account('Maya', 'GUARDIAN')$$, 'nor in capitals');
select test.ok(create_account(E'\u202EMo\u200Bna\u202C  \uFF21del\u2060', 'guardian') is not null, 'a name with hidden characters is stored without them');
select test.ok((select name from accounts where id = app.uid()) = 'Mona Adel', 'as it looks', (select name from accounts where id = app.uid()));
select test.refused($$select create_passport(U&'S\0430lma', 'Farid', '2015-01-01', 'F', 'squash', 'guardian')$$, 'an athlete cannot be made to look like another one');
reset role;
-- Real names stay exactly as they are written.
select test.ok(app.name_ok(x, 1, 80) and app.clean_name(x) = x, 'a real name: ' || x) from unnest(array['محمد عبد الرحمن', 'آية إبراهيم', 'مُحَمَّد', 'لؤي ضياء', 'هدى', 'Zoë Müller', 'Łukasz Żółć', 'Işıl Yılmaz', 'Nguyễn Thị Ánh', 'Søren Ægir', 'Strauß',
  'Jean-Luc D’Arcy', 'Mona O''Neil-أحمد', 'Dr. Aya Mansour', 'گلشیری', U&'\0639\0644\06CC\200C\0631\0636\0627', 'Athlete 360° Lab, Sheikh Zayed (sample)', 'U15', '2026/27', 'معمل Athlete 360°، الشيخ زايد']) x;
select test.ok(app.clean_name(U&'\0623\062D\200C\0645\062F') = U&'\0623\062D\200C\0645\062F' and app.clean_name(U&'\0623\200C\062D\0645\062F') = 'أحمد' and app.clean_name('أحمـــد') = 'أحمد' and app.clean_name(U&'Om\200Car') = 'Omar', 'a joiner stays only where it can be seen');
select test.ok(app.clean_name('ﬁona') = 'fiona' and app.clean_name('ſalma') = 'salma' and app.clean_name(U&'\212Aarim') = 'Karim' and app.clean_name('ﻣﺤﻤﺪ') = 'محمد', 'joined, old and wide letters become the plain ones');
select test.ok(not exists (select 1 from accounts where not app.name_ok(name, 1, 160)) and not exists (select 1 from athletes where not app.name_ok(first_name, 1, 160) or not app.name_ok(coalesce(first_name_ar, 'x'), 1, 160))
  and not exists (select 1 from workspaces where not app.name_ok(name, 1, 160) or not app.name_ok(coalesce(name_ar, 'x'), 1, 160)) and not exists (select 1 from locations where not app.name_ok(name, 1, 160) or not app.name_ok(name_ar, 1, 160)), 'every sample name passes');
-- Records: a clean title for the family, whoever wrote it.
select test.login('acc_omar', 'm3'); set role authenticated;
create temp table rec as select add_record('ath_omar', 'goal', E'Jump\u202E higher', E'one\ntwo\u0007\u200B') as id;
select test.ok((select title || '|' || text from records where id = (select id from rec)) = E'Jump higher|one\ntwo', 'titles and notes lose hidden characters and keep their lines');
reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name || coalesce('  [' || detail || ']', '') from test.results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from test.results;
