import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Where the live database is. Set at build time (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
// or, without rebuilding, by the hosting page before the app loads:
//   <script>window.A360_CONFIG = { supabaseUrl: '...', supabaseAnonKey: '...' }</script>
// With neither, the app runs in demo mode on sample data in the browser.
// The anon key is public by design; the database rules protect the data.

declare global {
  interface Window {
    A360_CONFIG?: { supabaseUrl?: string; supabaseAnonKey?: string; reportPdfUrl?: string };
    /** Set only by the PDF service: print one report with the caller's own sign-in. */
    __A360_PRINT__?: { accessToken: string; athleteId: string; lang: 'en' | 'ar' };
  }
}

export function backendConfig(): { url: string; anonKey: string } | null {
  const w = typeof window !== 'undefined' ? window.A360_CONFIG : undefined;
  const url = w?.supabaseUrl || import.meta.env.VITE_SUPABASE_URL;
  const anonKey = w?.supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  const c = backendConfig();
  if (!c) throw new Error('No backend configured');
  if (!client) {
    const print = typeof window !== 'undefined' ? window.__A360_PRINT__ : undefined;
    client = print
      ? createClient(c.url, c.anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${print.accessToken}` } } })
      : createClient(c.url, c.anonKey, { auth: { persistSession: true, storageKey: 'a360-auth' } });
  }
  return client;
}

/** Live mode with the PDF service: returns the 2-page report PDF made on the server. */
export async function serverPdf(athleteId: string, lang: 'en' | 'ar'): Promise<Blob | null> {
  const url = (typeof window !== 'undefined' && window.A360_CONFIG?.reportPdfUrl) || import.meta.env.VITE_REPORT_PDF_URL;
  if (!url || !backendConfig()) return null;
  const { data } = await supabase().auth.getSession();
  if (!data.session) return null;
  const r = await fetch(url.replace(/\/$/, '') + '/report', { method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ athleteId, lang }) });
  return r.ok ? await r.blob() : null;
}
