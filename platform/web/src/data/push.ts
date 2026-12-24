// Phone notifications. Live: the phone's own service (Google, Apple, ...), sent by supabase/functions/send-push.
// Demo: this browser shows them itself, with the same words. Nobody is asked before they tap "Turn on".
import { news } from '../../../supabase/functions/_shared/news';
import { needsHomeScreen, worker } from '../pwa';
import { setting, supabase } from './backend';
import type { DB, Notification as News, PushKind } from './types';

/** home = an iPhone that has to add the app to its home screen first. */
export type PushState = 'on' | 'off' | 'refused' | 'home' | 'unsupported';
type Mode = 'demo' | 'live';
type Lang = 'en' | 'ar';

// Demo: the people who turned it on in this browser.
const KEY = 'a360-platform-push';
const people = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; } };
const setPeople = (ids: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* only for this visit */ } };

const address = async () => (await worker)?.pushManager?.getSubscription() ?? null;
async function save(a: PushSubscription, lang: Lang) {
  const { endpoint, keys } = a.toJSON();
  const { error } = await supabase().rpc('save_push', { p_endpoint: endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth, p_lang: lang });
  if (error) throw error;
}

export async function pushState(mode: Mode, accountId: string): Promise<PushState> {
  if (mode === 'live' && !setting('vapidPublicKey')) return 'unsupported';
  if (needsHomeScreen()) return 'home';
  if (!(await worker) || !('Notification' in window) || (mode === 'live' && !('PushManager' in window))) return 'unsupported';
  if (Notification.permission !== 'granted') return Notification.permission === 'denied' ? 'refused' : 'off';
  return (mode === 'live' ? await address() : people().includes(accountId)) ? 'on' : 'off';
}

/** Call it straight from the tap: phones only ask for permission then. */
export async function turnOn(mode: Mode, accountId: string, lang: Lang): Promise<PushState> {
  if (await Notification.requestPermission() !== 'granted') return pushState(mode, accountId);
  if (mode === 'live') {
    const ready = await navigator.serviceWorker.ready;
    await save(await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: setting('vapidPublicKey') }), lang);
  } else setPeople([...new Set([...people(), accountId])]);
  return 'on';
}

/** Also when the person signs out: the next one on this phone decides for themselves. */
export async function turnOff(mode: Mode, accountId: string): Promise<void> {
  if (mode === 'demo') return setPeople(people().filter((x) => x !== accountId));
  const a = await address();
  if (!a) return;
  await supabase().rpc('remove_push', { p_endpoint: a.endpoint });
  await a.unsubscribe();
}

/** On every visit: phones change their address now and then, and the words follow the language of the app. */
export async function refreshPhone(lang: Lang): Promise<void> {
  const a = await address();
  if (a) await save(a, lang).catch(() => undefined);
}

/** Demo: what this person's phone would show. The kinds are those of notifications.kind in the database. */
export async function showDemoNews(n: News, db: DB, lang: Lang): Promise<void> {
  const link = n.link ?? '/notifications';
  const kind: PushKind = link === '/passport' || link.startsWith('/report/') ? 'results' : link === '/book' ? 'booking' : ['/schedule', '/team', '/account', '/days'].includes(link) ? 'team' : 'access';
  if (!people().includes(n.accountId) || db.accounts.find((a) => a.id === n.accountId)?.pushOff?.includes(kind)) return;
  const unread = db.notifications.filter((x) => x.accountId === n.accountId && !x.read).length;
  (await worker)?.active?.postMessage(JSON.parse(news({ kind, lang, link, unread }, location.origin + location.pathname)));
}

/** The number on the app's icon. */
export function badge(unread: number): void {
  void (unread ? navigator.setAppBadge?.(unread) : navigator.clearAppBadge?.())?.catch(() => undefined);
}
