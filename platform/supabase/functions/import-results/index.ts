// Edge function: import a TecnoBody export file with a saved column mapping.
// POST JSON { fileName, content, mappingId }  (content = the CSV/TSV text; Excel files are
// saved as CSV by the lab screen before upload). Runs with the caller's own sign-in, so the
// database rules still decide: only lab staff can import, and results arrive as private drafts.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { mapRows, parseDelimited, type Mapping } from '../_shared/import.ts';

const METRICS = ['sprint10', 'sprint20', 'cod505', 'cmj', 'sj', 'peakPower', 'mbThrow', 'reaction', 'sway', 'kneeExt', 'hipRom', 'ankleRom', 'height', 'pah'];
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  let body: { fileName?: string; content?: string; mappingId?: string };
  try { body = await req.json(); } catch { return json({ error: 'Send JSON' }, 400); }
  if (!body.content || !body.mappingId || !body.fileName) return json({ error: 'fileName, content and mappingId are required' }, 400);
  if (body.content.length > 5_000_000) return json({ error: 'File too large (5 MB max)' }, 413);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: map, error: mapErr } = await sb.from('import_mappings').select('code_column,date_column,date_format,device,columns').eq('id', body.mappingId).maybeSingle();
  if (mapErr) return json({ error: mapErr.message }, 400);
  if (!map) return json({ error: 'Mapping not found, or you are not lab staff' }, 403);

  const { rows, skipped } = mapRows(parseDelimited(body.content), map as Mapping, METRICS);
  if (!rows.length) return json({ created: 0, unmatched: [], skipped }, 422);
  const { data, error } = await sb.rpc('import_results', { p_rows: rows, p_file: body.fileName });
  if (error) return json({ error: error.message, skipped }, error.message.startsWith('not_allowed') ? 403 : 400);
  return json({ ...(data as object), values: rows.length, skipped });
});
