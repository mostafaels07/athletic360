// Edge function: send a report PDF to its owner on WhatsApp.
// POST form data { athleteId, lang, pdf }. The PDF is made on the sender's own device.
// The database (called with the sender's sign-in) decides whether they may send it; the phone
// numbers are read here on the server and are never returned to the app.
// Secrets: TWILIO_ACCOUNT_SID, TWILIO_API_KEY, TWILIO_API_SECRET, WHATSAPP_FROM,
//          WHATSAPP_REPORT_TEMPLATE_EN, WHATSAPP_REPORT_TEMPLATE_AR
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { isPdf, message, type Target } from '../_shared/whatsapp.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) ?? '';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const names = ['TWILIO_ACCOUNT_SID', 'TWILIO_API_KEY', 'TWILIO_API_SECRET', 'WHATSAPP_FROM', 'WHATSAPP_REPORT_TEMPLATE_EN', 'WHATSAPP_REPORT_TEMPLATE_AR'];
  if (names.some((n) => !env(n))) return json({ error: 'WhatsApp is not connected yet' }, 503);

  let form: FormData;
  try { form = await req.formData(); } catch { return json({ error: 'Send form data' }, 400); }
  const athleteId = String(form.get('athleteId') ?? ''), lang = form.get('lang') === 'ar' ? 'ar' : 'en', file = form.get('pdf');
  if (!athleteId || !(file instanceof File)) return json({ error: 'athleteId and pdf are required' }, 400);
  if (file.size > 10_000_000) return json({ error: 'File too large (10 MB max)' }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return json({ error: 'Not a PDF' }, 400);

  const caller = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } });
  const { data: send, error } = await caller.rpc('start_report_send', { p_athlete: athleteId, p_lang: lang });
  if (error) return json({ error: error.message }, error.message.startsWith('not_allowed') ? 403 : 400);

  const server = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
  let sent = 0;
  try {
    const up = await server.storage.from('reports').upload(send.path, bytes, { contentType: 'application/pdf' });
    if (up.error) throw up.error;
    // WhatsApp fetches the file once, straight away; after an hour the link is dead.
    const link = await server.storage.from('reports').createSignedUrl(send.path, 3600);
    if (link.error) throw link.error;
    const { data: targets, error: tErr } = await server.rpc('report_send_targets', { p_send: send.id });
    if (tErr) throw tErr;
    const cfg = { from: env('WHATSAPP_FROM'), templateEn: env('WHATSAPP_REPORT_TEMPLATE_EN'), templateAr: env('WHATSAPP_REPORT_TEMPLATE_AR') };
    for (const t of (targets ?? []) as Target[]) {
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env('TWILIO_ACCOUNT_SID')}/Messages.json`, {
        method: 'POST', headers: { Authorization: 'Basic ' + btoa(`${env('TWILIO_API_KEY')}:${env('TWILIO_API_SECRET')}`) }, body: message(t, link.data.signedUrl, cfg),
      });
      if (r.ok) sent++; else console.error('Twilio refused a message', send.id, r.status, (await r.json().catch(() => ({}))).code);
    }
  } catch (e) { console.error('send-report failed', send.id, (e as Error).message); }
  await server.rpc('finish_report_send', { p_send: send.id, p_sent: sent });
  return sent ? json({ sent }) : json({ error: 'WhatsApp did not accept the message' }, 502);
});
