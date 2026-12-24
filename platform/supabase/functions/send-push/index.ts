// Edge function: put the waiting notifications on people's phones. The app calls it right after an action that
// notifies someone. Each call sends everything still waiting, so nothing is lost with one missed call.
// POST -> { sent }. Nothing about whom or where goes back to the app.
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (supabase/scripts/make-push-keys.mjs), VAPID_SUBJECT, APP_URL (where the platform opens)
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { cors, env, json } from '../_shared/http.ts';
import { news, type News } from '../_shared/news.ts';
import { push } from '../_shared/webpush.ts';

interface Waiting { phone: string; endpoint: string; p256dh: string; auth: string; lang: 'en' | 'ar'; kind: News; link: string; unread: number; ids: string[] }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const { data: user } = await createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).auth.getUser(auth.replace(/^Bearer /i, ''));
  if (!user?.user) return json({ error: 'Sign in first' }, 401);
  const keys = { publicKey: env('VAPID_PUBLIC_KEY'), privateKey: env('VAPID_PRIVATE_KEY'), subject: env('VAPID_SUBJECT') };
  if (Object.values(keys).some((k) => !k) || !env('APP_URL')) return json({ error: 'Phone notifications are not connected yet' }, 503);

  const server = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
  const { data, error } = await server.rpc('claim_push');
  if (error) { console.error('claim failed', error.message); return json({ error: 'Could not read the queue' }, 500); }
  const waiting = (data ?? []) as Waiting[], reached = new Set<string>(), gone: string[] = [];
  await Promise.all(waiting.map(async (t) => {
    const r = await push(t, news(t, env('APP_URL')), t.kind, keys).catch((e) => { console.error('push not sent', (e as Error).message); return false as const; });
    if (r === 'gone') gone.push(t.phone); else if (r) t.ids.forEach((id) => reached.add(id));
  }));
  const failed = [...new Set(waiting.flatMap((t) => t.ids))].filter((id) => !reached.has(id));
  if (failed.length || gone.length) await server.rpc('finish_push', { p_failed: failed, p_gone: gone });
  return json({ sent: reached.size });
});
