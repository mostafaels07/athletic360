// Edge function: send the "your results are ready" WhatsApp messages that publishing has queued.
// The app calls it right after Publish. Each call sends everything still waiting, so a message
// whose call was lost goes out with the next one. POST JSON { recordId } -> { status }.
// Phone numbers are read here on the server and are never returned to the app.
// Secrets: TWILIO_ACCOUNT_SID, TWILIO_API_KEY, TWILIO_API_SECRET, WHATSAPP_FROM,
//          WHATSAPP_RESULTS_TEMPLATE_EN, WHATSAPP_RESULTS_TEMPLATE_AR
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { message, type Target } from '../_shared/whatsapp.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) ?? '';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const caller = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } });
  const { data: user } = await caller.auth.getUser(auth.replace(/^Bearer /i, ''));
  if (!user?.user) return json({ error: 'Sign in first' }, 401);
  const names = ['TWILIO_ACCOUNT_SID', 'TWILIO_API_KEY', 'TWILIO_API_SECRET', 'WHATSAPP_FROM', 'WHATSAPP_RESULTS_TEMPLATE_EN', 'WHATSAPP_RESULTS_TEMPLATE_AR'];
  if (names.some((n) => !env(n))) return json({ error: 'WhatsApp is not connected yet' }, 503);
  const { recordId } = await req.json().catch(() => ({})) as { recordId?: string };

  const server = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
  const { data, error } = await server.rpc('claim_result_messages');
  if (error) { console.error('claim failed', error.message); return json({ error: 'Could not read the queue' }, 500); }
  const cfg = { from: env('WHATSAPP_FROM'), templateEn: env('WHATSAPP_RESULTS_TEMPLATE_EN'), templateAr: env('WHATSAPP_RESULTS_TEMPLATE_AR') };
  const sent = new Map<string, number>();
  for (const t of (data ?? []) as Target[]) {
    sent.set(t.id, sent.get(t.id) ?? 0);
    try {
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env('TWILIO_ACCOUNT_SID')}/Messages.json`, {
        method: 'POST', headers: { Authorization: 'Basic ' + btoa(`${env('TWILIO_API_KEY')}:${env('TWILIO_API_SECRET')}`) }, body: message(t, cfg),
      });
      if (r.ok) sent.set(t.id, sent.get(t.id)! + 1); else console.error('Twilio refused a message', t.id, r.status, (await r.json().catch(() => ({}))).code);
    } catch (e) { console.error('message not sent', t.id, (e as Error).message); }
  }
  for (const [id, n] of sent) await server.rpc('finish_result_message', { p_id: id, p_sent: n });

  // The caller sees the status through the normal access rules.
  const { data: m } = recordId ? await caller.from('result_messages').select('status').eq('record_id', recordId).maybeSingle() : { data: null };
  return json({ status: m?.status ?? 'none' });
});
