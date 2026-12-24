import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Settings of the live platform. Given at build time (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, ...)
// or, without rebuilding, by the hosting page before the app loads:
//   <script>window.A360_CONFIG = { supabaseUrl: '...', supabaseAnonKey: '...', vapidPublicKey: '...' }</script>
// Without a database address, the app runs in demo mode on sample data in the browser.
// The anon key and the notification key are public by design; the database rules protect the data.

interface Settings {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  vapidPublicKey?: string;   // phone notifications; without it the app does not offer them
  siteUrl?: string;          // the public website (privacy, terms, help)
}
declare global {
  interface Window {
    A360_CONFIG?: Settings;
    /** Set only by the PDF service: print one report with the caller's own sign-in. */
    __A360_PRINT__?: { accessToken: string; athleteId: string; lang: 'en' | 'ar' };
  }
}

const env = import.meta.env;
const built: Settings = { supabaseUrl: env.VITE_SUPABASE_URL, supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY, vapidPublicKey: env.VITE_VAPID_PUBLIC_KEY, siteUrl: env.VITE_SITE_URL };
export const setting = (k: keyof Settings): string => window.A360_CONFIG?.[k] || built[k] || '';

/** The server key opens the whole database. If someone pastes it here by mistake, the app refuses to start with it. */
export function isServerKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  try { return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; }
}

export function backendConfig(): { url: string; anonKey: string } | null {
  const url = setting('supabaseUrl'), anonKey = setting('supabaseAnonKey');
  if (isServerKey(anonKey)) throw new Error('This is the secret server key. Use the public (anon or publishable) key here, and replace the secret one in Supabase now.');
  return url && anonKey ? { url, anonKey } : null;
}

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  const c = backendConfig();
  if (!c) throw new Error('No backend configured');
  if (!client) {
    const print = window.__A360_PRINT__;
    client = print
      ? createClient(c.url, c.anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${print.accessToken}` } } })
      : createClient(c.url, c.anonKey, { auth: { persistSession: true, storageKey: 'a360-auth' } });
  }
  return client;
}
