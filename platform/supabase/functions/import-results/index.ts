// Edge function: import a device's export file without the lab's screen, for example from a script on the
// device's own computer. The file is read exactly as on the screen (_shared/table.ts, _shared/import.ts).
// POST JSON { fileName, content | base64, date?, dayFirst?, code?, mappingId? }
//   content = a text file (CSV, TSV); base64 = any file, also Excel (.xlsx)
//   date (YYYY-MM-DD) when the file has none; dayFirst: false when 01/02/2026 is 2 January; code = the Athlete ID when the
//   file has none; mappingId = a saved map (import_mappings) for columns whose names do not say enough.
// Runs with the caller's own sign-in, so the database rules still decide: only lab staff can import, and results
// arrive as private drafts. What cannot be used comes back in `skipped`; nothing is guessed.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { cors, env, json } from '../_shared/http.ts';
import { choose, codeIn, readFile, toRows, type Choices } from '../_shared/import.ts';
import { readTables } from '../_shared/table.ts';

const MAX_FILE = 5_000_000;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  let body: { fileName?: string; content?: string; base64?: string; date?: string; dayFirst?: boolean; code?: string; mappingId?: string };
  try { body = await req.json(); } catch { return json({ error: 'Send JSON' }, 400); }
  if (!body.fileName || !(body.content || body.base64)) return json({ error: 'fileName and content (or base64) are required' }, 400);
  if ((body.content?.length ?? 0) > MAX_FILE || (body.base64?.length ?? 0) > MAX_FILE * 4 / 3 + 4) return json({ error: 'File too large (5 MB max)' }, 413);

  const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } });
  let choices: Choices = {};
  if (body.mappingId) {
    const { data: map, error } = await sb.from('import_mappings').select('columns').eq('id', body.mappingId).maybeSingle();
    if (error) return json({ error: error.message }, 400);
    if (!map) return json({ error: 'Mapping not found, or you are not lab staff' }, 403);
    choices = Object.fromEntries(Object.entries(map.columns as Record<string, { metric: string; side?: string }>).map(([name, to]) => [name, [to.metric, to.side].filter(Boolean).join(' ')]));
  }

  let read;
  try {
    const bytes = body.base64 ? Uint8Array.from(atob(body.base64), (c) => c.charCodeAt(0)) : new TextEncoder().encode(body.content);
    read = toRows(choose(readFile(await readTables(bytes)), choices), { date: body.date, code: codeIn(body.code ?? body.fileName), order: body.dayFirst == null ? undefined : body.dayFirst ? 'DMY' : 'MDY' });
  } catch (e) { return json({ error: `Cannot read this file: ${(e as Error).message}` }, 422); }
  const { rows, skipped, people, needsDate, sureOrder, order } = read;
  const asks = { skipped, withoutId: people, needsDate, dayFirst: order === 'DMY', dayFirstIsSure: sureOrder };
  if (!rows.length) return json({ created: 0, added: 0, same: 0, unmatched: [], values: 0, ...asks }, 422);
  const { data, error } = await sb.rpc('import_results', { p_rows: rows, p_file: body.fileName });
  if (error) return json({ error: error.message, ...asks }, error.message.startsWith('not_allowed') ? 403 : 400);
  return json({ ...(data as object), values: rows.length, ...asks });
});
