-- Athlete 360° core platform: importing a file twice changes nothing, and one day is one session.
-- TecnoBody's devices give a file each, so a morning in the lab is several files for the same athlete:
--   a value already stored for that athlete, day, test and side is left out (whoever published it);
--   further values go into the lab's unpublished draft of that day; a newer value replaces the older one there;
--   only when there is no draft of that day is a new session made. What is published is never changed.

create or replace function public.import_results(p_rows jsonb, p_file text) returns jsonb language plpgsql security definer set search_path = public as $$
declare m memberships := app.me(); v_unmatched text[]; v_created int := 0; v_added int := 0; v_same int := 0; g record; v_ath athletes; v_new jsonb; v_draft records;
begin
  perform app.require(m.role in ('tester','lab_admin') and app.is_lab(), 'Only lab staff import results');
  perform app.require(jsonb_typeof(p_rows) = 'array', 'Rows must be a list');
  perform app.require(jsonb_array_length(p_rows) <= 50000, 'Too many rows in one file. Split it');
  select coalesce(array_agg(distinct x->>'code'), '{}') into v_unmatched from jsonb_array_elements(p_rows) x
    where not exists (select 1 from athletes a where a.code = x->>'code' and app.may_store(a.id));
  for g in select x->>'code' as code, (x->>'date')::date as d, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('metric', x->>'metric', 'value', (x->>'value')::numeric, 'side', x->>'side'))) as vals,
                  coalesce(max(x->>'device'), 'TecnoBody') as device
           from jsonb_array_elements(p_rows) x where not x->>'code' = any(v_unmatched)
           group by 1, 2 order by 1, 2 loop
    select * into v_ath from athletes where code = g.code for no key update;   -- two files at once wait for each other
    select jsonb_agg(v) into v_new from jsonb_array_elements(g.vals) v where not exists (
      select 1 from records r, jsonb_array_elements(case when jsonb_typeof(r."values") = 'array' then r."values" else '[]' end) o
      where r.athlete_id = v_ath.id and r.date = g.d and r.type = 'test_result' and r.source = 'lab' and o = v);
    v_same := v_same + jsonb_array_length(g.vals) - coalesce(jsonb_array_length(v_new), 0);
    continue when v_new is null;
    select * into v_draft from records where athlete_id = v_ath.id and date = g.d and type = 'test_result' and source = 'lab' and visibility = 'private' and workspace_id = m.workspace_id and jsonb_typeof("values") = 'array' order by label limit 1;
    if v_draft.id is not null then
      update records set device = case when position(g.device in coalesce(device, '')) > 0 then device else concat_ws(', ', device, g.device) end,
        "values" = coalesce((select jsonb_agg(o) from jsonb_array_elements("values") o where not exists (
          select 1 from jsonb_array_elements(v_new) n where n->>'metric' = o->>'metric' and n->>'side' is not distinct from o->>'side')), '[]') || v_new
        where id = v_draft.id;
      v_added := v_added + 1;
    else
      insert into records (label, athlete_id, type, title, author_account_id, workspace_id, visibility, date, sport, "values", source, device)
      values (app.next_label(v_ath.id, 'T'), v_ath.id, 'test_result', 'Assessment', m.account_id, m.workspace_id, 'private', g.d, v_ath.sports[1], v_new, 'lab', g.device);
      v_created := v_created + 1;
    end if;
  end loop;
  perform app.audit('import', 'file', left(p_file, 120), null, jsonb_array_length(p_rows) || ' rows, ' || v_created || ' sessions, ' || v_added || ' completed, ' || v_same || ' already there, ' || coalesce(array_length(v_unmatched, 1), 0) || ' unmatched');
  return jsonb_build_object('created', v_created, 'added', v_added, 'same', v_same, 'unmatched', to_jsonb(v_unmatched));
end $$;

-- Columns are now recognised by their names (functions/_shared/import.ts). A saved map holds only the exceptions.
update public.import_mappings set name = 'TecnoBody: columns are recognised by name, exceptions go here', columns = '{}', updated_at = now() where id = 'map_tecnobody_v1';
