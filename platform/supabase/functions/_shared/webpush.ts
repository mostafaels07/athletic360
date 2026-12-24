// One phone notification: encrypted so that only that phone can read it (RFC 8291) and signed with our
// key (VAPID, RFC 8292). Only the built-in cryptography, no library.
export interface Phone { endpoint: string; p256dh: string; auth: string }
/** VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (a web address or mailto: that the push services can reach us at). */
export interface Keys { publicKey: string; privateKey: string; subject: string }
type Bytes = Uint8Array<ArrayBuffer>;

const utf8 = (s: string) => new TextEncoder().encode(s) as Bytes;
const join = (...parts: Bytes[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
export const toB64 = (b: ArrayBuffer | Bytes) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)) as Bytes;
const jwk = (publicKey: string, privateKey: string): JsonWebKey => { const p = fromB64(publicKey); return { kty: 'EC', crv: 'P-256', x: toB64(p.slice(1, 33)), y: toB64(p.slice(33)), d: privateKey }; };

const EC = { name: 'ECDH', namedCurve: 'P-256' };
async function derive(from: Bytes, salt: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', from, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** `fixed` is only for the test with the example of the standard: every real message gets a new salt and key. */
export async function encrypt(text: string, phone: Phone, fixed?: { salt: string; publicKey: string; privateKey: string }): Promise<Bytes> {
  const salt = fixed ? fromB64(fixed.salt) : crypto.getRandomValues(new Uint8Array(16));
  const pair = fixed ? null : await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const ours = fixed ? fromB64(fixed.publicKey) : new Uint8Array(await crypto.subtle.exportKey('raw', pair!.publicKey));
  const secret = fixed ? await crypto.subtle.importKey('jwk', jwk(fixed.publicKey, fixed.privateKey), EC, false, ['deriveBits']) : pair!.privateKey;
  const theirs = fromB64(phone.p256dh);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, EC, false, []) }, secret, 256);
  const start = await derive(new Uint8Array(shared), fromB64(phone.auth), join(utf8('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await derive(start, salt, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await derive(start, salt, utf8('Content-Encoding: nonce\0'), 12);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), new Uint8Array([2])));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, new Uint8Array(body)); // salt, record size 4096, our key, message
}

// One signature per push service, valid 6 to 12 hours: Apple asks not to send a new one with every message.
const signed = new Map<string, { until: number; header: string }>();
export async function signature(endpoint: string, keys: Keys, now = Date.now()): Promise<string> {
  const aud = new URL(endpoint).origin;
  const had = signed.get(aud);
  if (had && had.until > now) return had.header;
  const exp = (Math.floor(now / 216e5) + 2) * 21600;
  const part = (o: unknown) => toB64(utf8(JSON.stringify(o)));
  const claims = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp, sub: keys.subject })}`;
  const key = await crypto.subtle.importKey('jwk', jwk(keys.publicKey, keys.privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = `vapid t=${claims}.${toB64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(claims)))}, k=${keys.publicKey}`;
  signed.set(aud, { until: exp * 1000 - 216e5, header });
  return header;
}

export type News = 'results' | 'booking' | 'access' | 'team';
/** The words on the lock screen: the kind of news, never a name or a result. */
const WORDS: Record<News, Record<'en' | 'ar', [string, string]>> = {
  results: { en: ['New in the passport', 'Open Athlete 360° to see it.'], ar: ['فيه جديد في الجواز', 'افتح Athlete 360° علشان تشوفه.'] },
  booking: { en: ['A change to your session', 'Open Athlete 360° for the details.'], ar: ['فيه تغيير في جلستك', 'افتح Athlete 360° علشان تشوف التفاصيل.'] },
  access: { en: ['Sharing and requests', 'Something is waiting for you in Athlete 360°.'], ar: ['المشاركة والطلبات', 'فيه حاجة مستنياك في Athlete 360°.'] },
  team: { en: ['News for your team', 'Open Athlete 360° to see it.'], ar: ['فيه جديد لفريقك', 'افتح Athlete 360° علشان تشوفه.'] },
};
/** Safari shows this format by itself; in other browsers public/sw.js reads the same fields. */
export function news(t: { kind: News; lang: 'en' | 'ar'; link: string; unread: number }, app: string): string {
  const [title, body] = WORDS[t.kind][t.lang];
  return JSON.stringify({ web_push: 8030, notification: { title, body, navigate: `${app}#${t.link}`, lang: t.lang, dir: t.lang === 'ar' ? 'rtl' : 'ltr', tag: t.kind, app_badge: String(t.unread) } });
}

/** 'gone' = this phone no longer takes messages; false = not now, try again later. */
export async function push(phone: Phone, text: string, topic: string, keys: Keys): Promise<boolean | 'gone'> {
  const r = await fetch(phone.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), body: await encrypt(text, phone),
    headers: { Authorization: await signature(phone.endpoint, keys), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal', Topic: topic },
  });
  await r.body?.cancel();
  if (r.status === 404 || r.status === 410) return 'gone';
  if (!r.ok) console.error('push refused', new URL(phone.endpoint).host, r.status);
  return r.ok;
}
