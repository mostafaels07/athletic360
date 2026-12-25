// Who sees what, on the screens: the lab team sees everything and gives access, nobody else gains a page.
// The same rules in the database: supabase/tests/04_who_sees_what.sql.   Usage: node checks/access.cjs [OUTDIR for screenshots]
const { chromium } = require('playwright');
(async () => {
const url = 'file://' + require('path').resolve(__dirname, '../dist/index.html'), out = process.argv[2];
const b = await chromium.launch(); let bad = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
p.on('pageerror', (e) => ok(false, e.message));
const as = async (name) => { await p.evaluate(() => localStorage.setItem('a360-platform-session-v1', 'null')); await p.goto(url + '#/'); await p.reload(); await p.locator('button.persona', { hasText: name }).first().click(); await p.waitForTimeout(150); };
const at = async (r, shot) => { await p.goto(url + '#' + r); await p.waitForTimeout(150); if (out && shot) await p.screenshot({ path: `${out}/${shot}.png`, fullPage: true }); return p.locator('main').innerText(); };
const press = async (t) => { await p.locator('main').getByRole('button', { name: t }).first().click(); await p.waitForTimeout(120); };
await p.goto(url); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('a360-platform-lang', '"en"'); }); await p.reload();

for (const who of ['Nadia Fahmy', 'Ahmed Zaki', 'Khaled Rizk']) {
  await as(who);
  let t = await at('/people', who === 'Nadia Fahmy' && 'people');
  ok(['Salma', 'Omar', 'Youssef', 'Laila'].every((n) => t.includes(n)) && /Asking for access/i.test(t), `${who}: every athlete, and who is asking`);
  t = await at('/people/accounts', who === 'Nadia Fahmy' && 'accounts'); ok(/Dr. Tarek Nabil/.test(t) && /Mona Adel/.test(t) && /\+20 122 555 0131/.test(t), `${who}: every account with its role and number`);
  t = await at('/people/studies'); ok(/Youssef Adel/.test(t) && /P-0/.test(t), `${who}: who takes part in the study`);
  t = await at('/athlete/ath_salma', who === 'Nadia Fahmy' && 'athlete');
  ok(/Session note|Working note|N\d/i.test(t) && /Care episodes/i.test(t) && /Give access/i.test(t) && !/Request access/.test(t), `${who}: Salma's page with notes and care, and no Request access`);
  t = await at('/episode/ep_e7'); ok(/Left knee/i.test(t) && !/No notes\./i.test(t), `${who}: the physio's episode with its private notes`);
}
let t = await at('/results'); ok(/not available/.test(t), 'reception cannot publish');
t = await at('/import'); ok(/not available/.test(t), 'or import');

await as('Khaled Rizk'); await at('/share/ath_omar');
await p.locator('main button.li', { hasText: 'Dr. Tarek Nabil' }).click(); await press('Next');
await p.locator('main .chk input').first().check(); if (out) await p.screenshot({ path: `${out}/give.png`, fullPage: true }); await press('Next'); await press('Preview'); await press('Give access now');
t = await p.locator('main').innerText(); ok(/Dr. Tarek Nabil/.test(t) && /Active/.test(t), 'reception gives a physio access at once');
await as('Dr. Tarek'); t = await at('/athlete/ath_omar'); ok(/Your access/i.test(t) && !/Nothing shared/.test(t), 'the physio opens it');
await as('Omar Saleh'); t = await at('/notifications'); ok(/lab gave Dr. Tarek Nabil access/.test(t), 'the athlete is told');
t = await at('/access', 'omar-access'); ok(/Dr. Tarek Nabil/.test(t) && /lab team sees the whole passport/.test(t), 'and sees it under Who has access');
await as('Nadia Fahmy'); await at('/athlete/ath_omar'); await p.locator('main .card', { hasText: 'Dr. Tarek Nabil' }).getByRole('button', { name: 'End access now' }).last().click(); await press('Yes, end it');
await as('Dr. Tarek'); t = await at('/athlete/ath_omar'); ok(/not linked/.test(t), 'head office ends it and the physio is out');
await as('Nadia Fahmy'); await at('/athlete/ath_salma'); await press('Approve'); await press('Confirm');
await as('Maya Samir'); t = await at('/athlete/ath_salma'); ok(!/No active access/.test(t), 'head office approves the coach’s request');

for (const who of ['Salma Farid', 'Mona Adel', 'Omar Saleh', 'Maya Samir', 'Karim Fouad', 'Hany Mostafa', 'Rania Ibrahim', 'Dr. Tarek', 'Dina Hassan', 'Dr. Sherif', 'Dr. Aya', 'Prof. Hesham']) {
  await as(who); const got = [];
  for (const r of ['/people', '/people/accounts', '/team', '/results', '/import']) if (!/not available for your current role/.test(await at(r))) got.push(r);
  for (const a of ['salma', 'omar', 'youssef', 'laila']) { const x = await at(`/athlete/ath_${a}`); if (/Give access|Account holder|Parent or guardian/i.test(x)) got.push(a); }
  ok(!got.length, `${who}: no lab page opens ${got}`);
}
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
})();
