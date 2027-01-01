-- LOCAL TESTS ONLY: a busy lab. :n made-up athletes, three old tests each for most of them,
-- one new result waiting for the last athlete to register, and a full calendar.
insert into accounts(id, auth_user_id, name, phone) select 'acc_x' || i, gen_random_uuid(), 'Person ' || i, '+2011' || lpad(i::text, 8, '0') from generate_series(1, :n) i;
insert into workspaces(id, kind, name) select 'ws_x' || i, 'personal', 'Person ' || i from generate_series(1, :n) i;
insert into memberships(id, account_id, workspace_id, role, status) select 'm_x' || i, 'acc_x' || i, 'ws_x' || i, 'athlete', 'active' from generate_series(1, :n) i;
insert into athletes(id, code, first_name, last_name, dob, sex, sports) select 'ath_x' || i, 'A360-9' || lpad(i::text, 5, '0'), 'First' || i, 'Last' || i, '2000-01-01', 'M', '{Squash}' from generate_series(1, :n) i;
insert into authorities(athlete_id, controller_account_id, relationship, verified_at) select 'ath_x' || i, 'acc_x' || i, 'self', now() from generate_series(1, :n) i;
insert into records(label, athlete_id, type, title, author_account_id, workspace_id, visibility, date, published_at, source, "values")
  select 'T' || t, 'ath_x' || i, 'test_result', 'Lab test', 'acc_ahmed', 'ws_lab', 'published', current_date - (4 - t) * 200, current_date - (4 - t) * 200, 'lab',
    '[{"metric":"cmj","value":33},{"metric":"sj","value":30}]' from generate_series(1, :n - 100) i, generate_series(1, 3) t;
insert into athletes(id, code, first_name, last_name, dob, sex, sports) values ('ath_newest', 'A360-999999', 'Newest', 'Athlete', '2000-01-01', 'F', '{Squash}');
insert into records(id, label, athlete_id, type, title, author_account_id, workspace_id, visibility, date, source, "values")
  values ('r_newest', 'T1', 'ath_newest', 'test_result', 'Lab test', 'acc_ahmed', 'ws_lab', 'private', current_date, 'lab', '[{"metric":"cmj","value":33}]');
insert into slots(id, location_id, start, minutes, capacity, booked, manual) select 'slot_x' || i, 'loc_zayed', now() + i * interval '7 minutes', 5, 4, 1, true from generate_series(1, 1500) i;
insert into bookings(id, athlete_id, booked_by, slot_id, package_id, status) select 'bk_x' || i, 'ath_x' || i, 'acc_x' || i, 'slot_x' || i, 'pk_base', 'confirmed' from generate_series(1, 1500) i;
analyze;
