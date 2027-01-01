-- No Unicode tricks (1 January 2027). Who someone is and what they may do was already decided by ids and by the
-- confirmed phone number, compared byte for byte: nothing here turns letters into other letters before comparing.
-- What was open is what people see, and how a phone number was read:
-- 1. A name could hold invisible characters, text that runs backwards, or letters of another alphabet that look like
--    ours, so that one person, team or organisation could look like another on the screen where access is given.
-- 2. A phone number with characters that are not plain digits lost them silently, which makes another number.
-- Same rules as web/src/data/text.ts. Attacks: supabase/tests/06_unicode.sql.

-- Characters nobody sees: control characters, zero-width characters, fillers, and the ones that turn the direction of text.
-- Any text. Line breaks, accents and emoji stay, and so do the two plain direction marks that Arabic keyboards type.
create or replace function app.tidy(p text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(normalize(p, NFC),
    '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u2028-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB\U000E0000-\U000E0FFF]', '', 'g')
$$;

-- A name: also one form for each letter (wide, circled and joined letters become plain ones), single spaces, no stretching
-- line. The joiner that Persian and Urdu names need stays where it changes how the word is written, and nowhere else.
create or replace function app.clean_name(p text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(app.tidy(normalize(regexp_replace(p, '[\t\n\r\u2028\u2029]', ' ', 'g'), NFKC)),
    '[\u061C\u0640\u200D-\u200F\uFE00-\uFE0F]', '', 'g'),
    '(?<![\u0626\u0628\u062A-\u062E\u0633-\u063F\u0641-\u0647\u0649\u064A\u0678-\u0687\u069A-\u06BF\u06C1\u06C2\u06CC\u06CE\u06D0\u06D1])\u200C|\u200C(?![\u0620-\u064A\u0671-\u06D3])', '', 'g'),
    ' +', ' ', 'g'))
$$;

-- Names are written in Latin letters (accents too) or Arabic letters, the platform's two languages, with digits and ordinary
-- punctuation. Cyrillic, Greek and other alphabets hold letters that look exactly like ours, so they are refused.
create or replace function app.name_ok(p text, p_min int, p_max int) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(length(n) between p_min and p_max
    and n ~ '^[A-Za-z0-9 \u00C0-\u00D6\u00D8-\u00F6\u00F8-\u017F\u018F\u0259\u01A0\u01A1\u01AF\u01B0\u01CD-\u01DC\u01E6-\u01ED\u01F4\u01F5\u01F8-\u021B\u021E\u021F\u0226-\u0233\u02BB-\u02BF\u1E00-\u1EFF\u0300-\u0333\u0620-\u063F\u0641-\u0655\u0660-\u0669\u0670-\u06D3\u06D5\u06EE-\u06FC\u0750-\u077F\u200C''`\u2018\u2019\u201C\u201D".,&()/+#:;!?_@|\u00B0\u00B7\u2010-\u2015\u060C\u061B\u061F-]*$'
    and n ~ '[A-Za-z0-9\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u021F\u1E00-\u1EFF\u0620-\u063F\u0641-\u064A\u0660-\u0669\u0671-\u06D3\u06F0-\u06F9\u0750-\u077F]'
    and n !~ '(^|[^A-Za-z\u00C0-\u024F\u1E00-\u1EFF])[\u0300-\u0333]|[\u0300-\u0333]{2}|[\u064B-\u0655\u0670]{3}', false)
  from (select app.clean_name(p) as n) x
$$;

-- Words that the program compares: sports, codes. Plain letters and digits only.
create or replace function app.key_ok(p text) returns boolean language sql immutable set search_path = '' as $$ select p ~ '^[A-Za-z0-9 _-]{1,40}$' $$;

-- Every way of writing a name passes this, so a new screen or function cannot forget it.
create or replace function app.names_row() returns trigger language plpgsql set search_path = public as $$
declare c text; j jsonb := to_jsonb(new); v text;
begin
  foreach c in array tg_argv loop
    continue when coalesce(j ->> c, '') = '' or (tg_op = 'UPDATE' and j ->> c is not distinct from to_jsonb(old) ->> c);
    v := app.clean_name(j ->> c);
    perform app.require(app.name_ok(v, 1, 160), 'Write names in English or Arabic letters');
    if v <> j ->> c then new := jsonb_populate_record(new, jsonb_build_object(c, v)); end if;
  end loop;
  return new;
end $$;
-- Notes, titles and reasons: hidden characters are taken out, the rest stays as written.
create or replace function app.tidy_row() returns trigger language plpgsql set search_path = public as $$
declare c text; j jsonb := to_jsonb(new); v text;
begin
  foreach c in array tg_argv loop
    v := app.tidy(j ->> c);
    continue when v is not distinct from j ->> c;
    new := jsonb_populate_record(new, jsonb_build_object(c, case when jsonb_typeof(j -> c) = 'string' then to_jsonb(v) else v::jsonb end));
  end loop;
  return new;
end $$;

do $$ declare t text; c text; begin
  for t, c in select * from (values ('accounts', 'name'), ('workspaces', 'name,name_ar'), ('athletes', 'first_name,last_name,first_name_ar,last_name_ar'),
      ('teams', 'name,age_group,season'), ('locations', 'name,name_ar,area,area_ar'), ('invitations', 'recipient_name')) x loop
    execute format('create trigger a_names before insert or update of %s on public.%I for each row execute function app.names_row(%s)', c, t, (select string_agg(quote_literal(k), ',') from unnest(string_to_array(c, ',')) k));
  end loop;
  -- "a_" runs before check_record, which then sees the clean text.
  for t, c in select * from (values ('records', 'title,text,sport,device'), ('invitations', 'note'), ('grants', 'purpose'), ('episodes', 'title'), ('studies', 'title,question,info'), ('testing_days', 'title'),
      ('schedule_blocks', 'reason'), ('content_reports', 'note'), ('audit', 'target_type,target_id,reason'), ('notifications', 'text,text_ar'), ('import_mappings', 'name,device,code_column,date_column')) x loop
    execute format('create trigger a_tidy before insert or update of %s on public.%I for each row execute function app.tidy_row(%s)', c, t, (select string_agg(quote_literal(k), ',') from unnest(string_to_array(c, ',')) k));
  end loop;
end $$;

-- A number someone typed: Egyptian numbers may be written the local way, other countries need + or 00. Arabic and Persian
-- digits count as digits, spaces and dashes as nothing. Anything else makes it no number at all, never another number.
create or replace function app.phone(p text) returns text language sql immutable set search_path = '' as $$
  select case when n ~ '^\+[1-9][0-9]{7,14}$' then n else '' end from (
    select case when d !~ '^\+?[0-9]+$' then '' when d like '+%' then d when d like '00%' then '+' || substr(d, 3) when d like '20%' then '+' || d
      when d like '0%' then '+20' || substr(d, 2) else '+20' || d end as n
    from (select regexp_replace(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[ \t\n\r()./\u00A0\u061C\u2009-\u2015\u202A-\u202F\u2060\u2066-\u2069\uFEFF-]', '', 'g') as d) x) y
$$;
create or replace function app.add_staff(p_phone text, p_workspace text, p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare v_acc text; v_id text; v_phone text := app.phone(p_phone);
begin
  if v_phone = '' then raise exception 'Not a phone number: %', p_phone; end if;
  select id into v_acc from accounts where phone = v_phone;
  if v_acc is null then raise exception 'No account with phone %: ask them to sign in once first', v_phone; end if;
  insert into memberships (account_id, workspace_id, role) values (v_acc, p_workspace, p_role) returning id into v_id;
  return v_id;
end $$;

-- What identifies someone is plain ASCII in the tables themselves.
alter table public.accounts add constraint accounts_phone_plain check (phone ~ '^\+[1-9][0-9]{7,14}$' or id = 'acc_deleted');
alter table public.invitations add constraint invitations_contact_plain check (recipient_contact ~ '^(\+[1-9][0-9]{7,14})?$');
alter table public.athletes add constraint athletes_code_plain check (code ~ '^A360-[0-9]{4,}$');
alter table public.athletes add constraint athletes_sports_plain check (array_to_string(sports, '') = '' or app.key_ok(left(array_to_string(sports, ''), 40)) and array_to_string(sports, '') !~ '[^A-Za-z0-9 _-]');
alter table public.teams add constraint teams_sport_plain check (sport is null or app.key_ok(sport));

revoke all on function app.tidy(text), app.clean_name(text), app.key_ok(text), app.names_row(), app.tidy_row(), app.phone(text), app.add_staff(text,text,text) from public, anon, authenticated;
revoke all on function app.name_ok(text,int,int) from public, anon;
