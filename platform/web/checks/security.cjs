// The limits and refusals of the security check (24 Dec 2026), as people meet them in the app.
// The database has the same rules and is what enforces them: supabase/tests/03_attacks.sql.
const { chromium } = require('playwright');
(async () => {
const url = 'file://' + require('path').resolve(__dirname, '../dist/index.html');
const b = await chromium.launch(); let bad = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
p.on('pageerror', (e) => ok(false, e.message)); p.on('dialog', (d) => { ok(false, 'a script ran: ' + d.message()); void d.dismiss(); });
const as = async (name) => { await p.evaluate(() => localStorage.setItem('a360-platform-session-v1', 'null')); await p.goto(url + '#/'); await p.reload(); await p.locator('button.persona', { hasText: name }).first().click(); await p.waitForTimeout(150); };
const db = () => p.evaluate(() => JSON.parse(Object.entries(localStorage).find(([k]) => /platform-db/.test(k))[1]));
const click = (t) => p.locator('main').getByRole('button', { name: t }).first().click();
const active = async () => (await db()).bookings.filter((x) => x.athleteId === 'ath_salma' && ['requested', 'confirmed'].includes(x.status));
const tryBook = async (n) => {
  await p.goto(url + '#/'); await p.goto(url + '#/book'); await click('Next');
  await p.locator('main .days button.day:not([disabled])').nth(n + 1).click(); // another day each time
  await p.locator('main .grid button.card:not([disabled])').first().click(); await click('Next');
  for (const q of await p.locator('main .seg').all()) await q.getByRole('button', { name: 'No' }).click();
  await click('Next'); await click('Confirm booking'); await p.waitForTimeout(100);
  return p.locator('body').innerText();
};
await p.goto(url); await p.evaluate(() => localStorage.clear()); await p.reload();

await as('Salma Farid');
const had = (await active()).length;
for (let i = had; i < 3; i++) await tryBook(i);
ok((await active()).length === 3, 'three sessions can be booked ahead');
const said = await tryBook(3);
ok((await active()).length === 3 && /3 sessions booked at a time/.test(said), 'the fourth is refused, with the reason');

await as('Ahmed'); await p.goto(url + '#/import');
const day = new Date().toISOString().slice(0, 10);
await p.locator('input[type=file]').setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from(`athlete_id,test_date,CMJ_height_cm\nA360-0125,${day},-5\nA360-0125,2099-01-01,30\nA360-0140,${day},41`) });
await p.waitForTimeout(150);
const text = await p.locator('main').innerText();
ok(/-5.*not a possible result/.test(text) && /2099-01-01.*not a possible date/.test(text) && /Import 1 values/.test(text), 'minus values and future dates are named and left out');
await p.locator('input[type=file]').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.alloc(5_100_000, 'x') });
await p.waitForTimeout(150); ok(/too big/.test(await p.locator('body').innerText()), 'a huge file is refused');

// A script as a name is shown as text everywhere, never run.
await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => /platform-db/.test(x)); const d = JSON.parse(localStorage[k]); d.athletes.find((a) => a.id === 'ath_salma').firstName = '<img src=x onerror=alert(1)>'; d.accounts.find((a) => a.id === 'acc_salma').name = '<script>alert(1)</script>'; localStorage[k] = JSON.stringify(d); });
await p.goto(url + '#/'); await p.reload();
for (const r of ['/', '/results', '/import', '/schedule', '/report/ath_salma']) { await p.goto(url + '#' + r); await p.waitForTimeout(150); ok(!(await p.locator('main img[src="x"]').count()), 'script in a name stays text on ' + r); }

// The secret server key, pasted by mistake.
const jwt = (role) => 'x.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.x';
for (const [key, refused] of [['sb_secret_abc', true], [jwt('service_role'), true], [jwt('anon'), false]]) {
  const q = await b.newPage(); const errs = []; q.on('pageerror', (e) => errs.push(e.message));
  await q.addInitScript((k) => { window.A360_CONFIG = { supabaseUrl: 'http://127.0.0.1:9', supabaseAnonKey: k }; }, key);
  await q.goto(url); await q.waitForTimeout(400);
  ok(errs.some((e) => /secret server key/.test(e)) === refused, refused ? 'the app refuses to start with a server key' : 'and starts with the public key'); await q.close();
}
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
})();
