-- Athlete 360° core platform: what a new, empty project needs on day one.

-- The lab itself.
insert into public.workspaces (id, kind, name, name_ar, verified_at)
values ('ws_lab', 'lab', 'Athlete 360° Lab', 'معمل Athlete 360°', now()) on conflict (id) do nothing;

-- A starting column map for TecnoBody exports. It matches the sample file in the lab screen and is
-- edited once the real export arrives (Import screen, or update this row).
insert into public.import_mappings (id, name, device, code_column, date_column, date_format, columns)
values ('map_tecnobody_v1', 'TecnoBody export (draft until the real file arrives)', 'TecnoBody', 'athlete_id', 'test_date', 'YYYY-MM-DD',
  '{"CMJ_height_cm":{"metric":"cmj"},"SJ_height_cm":{"metric":"sj"},"Sway_area_mm2":{"metric":"sway"},"Knee_ext_L_Nkg":{"metric":"kneeExt","side":"L"},"Knee_ext_R_Nkg":{"metric":"kneeExt","side":"R"},"Reaction_ms":{"metric":"reaction"}}')
on conflict (id) do nothing;

-- Lab managers keep the column maps up to date.
create or replace function public.save_import_mapping(p_id text, p_name text, p_device text, p_code_column text, p_date_column text, p_date_format text, p_columns jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  perform app.require(app.my_role() = 'lab_admin' and app.is_lab(), 'Only the lab manager edits import maps');
  perform app.require(p_date_format in ('YYYY-MM-DD','DD/MM/YYYY','MM/DD/YYYY','DD.MM.YYYY'), 'Unknown date format');
  perform app.require(jsonb_typeof(p_columns) = 'object', 'Columns must be an object');
  insert into import_mappings (id, name, device, code_column, date_column, date_format, columns)
  values (coalesce(p_id, app.new_id('map')), p_name, p_device, p_code_column, p_date_column, p_date_format, p_columns)
  on conflict (id) do update set name = excluded.name, device = excluded.device, code_column = excluded.code_column,
    date_column = excluded.date_column, date_format = excluded.date_format, columns = excluded.columns, updated_at = now()
  returning id into v_id;
  perform app.audit('update', 'import_mapping', v_id);
  return v_id;
end $$;
revoke all on function public.save_import_mapping(text,text,text,text,text,text,jsonb) from public, anon;
grant execute on function public.save_import_mapping(text,text,text,text,text,text,jsonb) to authenticated;

-- Staff are added by the owner from the Supabase SQL editor (runs as the database owner, not from the apps):
--   select app.add_staff('+201001234567', 'ws_lab', 'lab_admin');
-- The person must have signed in once with that phone so their account exists.
create or replace function app.add_staff(p_phone text, p_workspace text, p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare v_acc text; v_id text;
begin
  select id into v_acc from accounts where phone = p_phone;
  if v_acc is null then raise exception 'No account with phone %: ask them to sign in once first', p_phone; end if;
  insert into memberships (account_id, workspace_id, role) values (v_acc, p_workspace, p_role) returning id into v_id;
  return v_id;
end $$;
revoke all on function app.add_staff(text,text,text) from public, anon, authenticated;
