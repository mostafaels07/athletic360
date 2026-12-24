// The platform on a phone: opens without a connection, and shows the notifications.
// The page is a single file, so that file and the icons are all it keeps. The database is never touched.
const CACHE = 'a360-platform-1';
const HOME = new URL('./', location).pathname;
const FILES = ['manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'badge.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll([HOME, ...FILES])).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k.startsWith('a360-platform-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin) return;
  if (pathname === HOME || pathname === HOME + 'index.html') e.respondWith(page(e));
  else if (FILES.includes(pathname.slice(HOME.length))) e.respondWith(caches.match(pathname).then((r) => r ?? fetch(e.request)));
});

// The newest page. The saved one when there is no connection, or when it takes longer than 4 seconds.
async function page(e) {
  const cache = await caches.open(CACHE), saved = await cache.match(HOME);
  const fresh = fetch(e.request).then((r) => { if (r.ok) e.waitUntil(cache.put(HOME, r.clone())); return r; });
  if (!saved) return fresh;
  return Promise.race([fresh, new Promise((ok) => setTimeout(ok, 4000, saved))]).catch(() => saved);
}

// What to show comes from supabase/functions/_shared/news.ts. Safari reads the same fields by itself.
async function show(news) {
  const n = news?.notification ?? {};
  await self.registration.showNotification(n.title ?? 'Athlete 360°', { body: n.body, lang: n.lang, dir: n.dir, tag: n.tag, renotify: !!n.tag, icon: 'icon-192.png', badge: 'badge.png', data: n.navigate });
  await self.navigator.setAppBadge?.(Number(n.app_badge) || undefined);
}
self.addEventListener('push', (e) => { let news; try { news = e.data.json(); } catch { /* shown without words */ } e.waitUntil(show(news)); });
self.addEventListener('message', (e) => e.waitUntil(show(e.data))); // the preview has no server that sends
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data ?? HOME;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async ([open]) => (open ? (await open.focus()).navigate(url) : self.clients.openWindow(url))));
});
