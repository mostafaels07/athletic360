import { news } from './news.ts';
import { encrypt, fromB64, push, signature, toB64, type Keys } from './webpush.ts';
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };

// The worked example of RFC 8291, section 5.
const phone = { endpoint: 'https://push.example.net/push/1', p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
const example = { salt: 'DGv6ra1nlYgDCS1FRnbzlw', publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' };
Deno.test('encrypts exactly like the example of the standard', async () => {
  eq(toB64(await encrypt('When I grow up, I want to be a watermelon', phone, example)),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
Deno.test('real messages never repeat a key', async () => {
  const [a, b] = [await encrypt('x', phone), await encrypt('x', phone)];
  eq(a.length, b.length); eq(toB64(a) === toB64(b), false);
});

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const keys: Keys = { publicKey: toB64(await crypto.subtle.exportKey('raw', pair.publicKey)), privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d!, subject: 'https://example.org' };
Deno.test('the signature names the push service, lasts under a day and is reused', async () => {
  const now = Date.now(), h = await signature('https://web.push.apple.com/abc', keys, now);
  const [, head, claims, sig] = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=/.exec(h)!;
  const c = JSON.parse(new TextDecoder().decode(fromB64(claims)));
  eq([c.aud, c.sub], ['https://web.push.apple.com', 'https://example.org']);
  eq(c.exp * 1000 > now + 6 * 36e5 && c.exp * 1000 <= now + 12 * 36e5, true);
  eq(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, fromB64(sig), new TextEncoder().encode(`${head}.${claims}`)), true);
  eq(await signature('https://web.push.apple.com/other', keys, now + 1000), h);
});
Deno.test('the lock screen shows the kind of news, in the language of the phone, and opens the right page', () => {
  const m = JSON.parse(news({ kind: 'results', lang: 'ar', link: '/report/ath_1', unread: 3 }, 'https://a.example/platform/'));
  eq([m.web_push, m.notification.navigate.replace(/n=\w+/, 'n=…'), m.notification.dir, m.notification.tag, m.notification.app_badge], [8030, 'https://a.example/platform/?n=…#/report/ath_1', 'rtl', 'results', '3']);
  eq(m.notification.title, 'فيه جديد في الجواز');
});
Deno.test('a phone that is gone, a refusal and a success are told apart', async () => {
  const real = globalThis.fetch; const seen: Request[] = []; let status = 201;
  globalThis.fetch = ((u: string, i: RequestInit) => { seen.push(new Request(u, i)); return Promise.resolve(new Response(null, { status })); }) as typeof fetch;
  try {
    const out = [];
    for (status of [201, 410, 404, 429]) out.push(await push(phone, '{}', 'results', keys));
    eq(out, [true, 'gone', 'gone', false]);
    eq(['ttl', 'topic', 'urgency', 'content-encoding'].map((h) => seen[0].headers.get(h)), ['86400', 'results', 'normal', 'aes128gcm']);
  } finally { globalThis.fetch = real; }
});
