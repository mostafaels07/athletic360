// Edge function: send the WhatsApp messages the database has queued (results ready, session moved or
// cancelled). The app calls it right after such an action. Each call sends everything still waiting,
// so a message whose call was lost goes out with the next one. POST JSON { recordId? } -> { status }.
// Phone numbers are read here on the server and are never returned to the app.
// Secrets: TWILIO_ACCOUNT_SID, TWILIO_API_KEY, TWILIO_API_SECRET, WHATSAPP_FROM, and one template id
//          per message and language: WHATSAPP_RESULTS_EN/_AR, WHATSAPP_MOVED_EN/_AR, WHATSAPP_CANCELLED_EN/_AR
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { message, type Target, type Templates } from '../_shared/whatsapp.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) ?? '';

const KINDS = ['WHATSAPP_RESULTS_EN', 'WHATSAPP_RESULTS_AR', 'WHATSAPP_MOVED_EN', 'WHATSAPP_MOVED_AR', 'WHATSAPP_CANCELLED_EN', 'WHATSAPP_CANCELLED_AR'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const caller = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } });
  const { data: user } = await caller.auth.getUser(auth.replace(/^Bearer /i, ''));
  if (!user?.user) return json({ error: 'Sign in first' }, 401);
  const names = ['TWILIO_ACCOUNT_SID', 'TWILIO_API_KEY', 'TWILIO_API_SECRET', 'WHATSAPP_FROM', ...KINDS];
  if (names.some((n) => !env(n))) return json({ error: 'WhatsApp is not connected yet' }, 503);
  const { recordId } = await req.json().catch(() => ({})) as { recordId?: string };

  const server = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
  const { data, error } = await server.rpc('claim_whatsapp_messages');
  if (error) { console.error('claim failed', error.message); return json({ error: 'Could not read the queue' }, 500); }
  const templates = Object.fromEntries(KINDS.map((k) => [k.slice(9).toLowerCase(), env(k)])) as Templates;
  const sent = new Map<string, number>();
  for (const t of (data ?? []) as Target[]) {
    sent.set(t.id, sent.get(t.id) ?? 0);
    try {
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env('TWILIO_ACCOUNT_SID')}/Messages.json`, {
        method: 'POST', headers: { Authorization: 'Basic ' + btoa(`${env('TWILIO_API_KEY')}:${env('TWILIO_API_SECRET')}`) }, body: message(t, env('WHATSAPP_FROM'), templates),
      });
      if (r.ok) sent.set(t.id, sent.get(t.id)! + 1); else console.error('Twilio refused a message', t.id, r.status, (await r.json().catch(() => ({}))).code);
    } catch (e) { console.error('message not sent', t.id, (e as Error).message); }
  }
  for (const [id, n] of sent) await server.rpc('finish_whatsapp_message', { p_id: id, p_sent: n });

  // The caller sees the status through the normal access rules.
  const { data: m } = recordId ? await caller.from('whatsapp_messages').select('status').eq('record_id', recordId).maybeSingle() : { data: null };
  return json({ status: m?.status ?? 'none' });
});
