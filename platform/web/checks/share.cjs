// Share / Send / Save PDF on an Android-size screen. Usage: node checks/share.cjs OUTDIR
const { chromium, devices } = require('playwright'); const path = require('path'); const fs = require('fs');
(async () => {
const url = 'file://' + path.resolve(__dirname, '../dist/index.html'); const out = process.argv[2] || '.';
const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'], acceptDownloads: true });
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const p = await ctx.newPage(); p.on('pageerror', (e) => ok(false, 'page error: ' + e.message));
const outside = []; p.on('request', (r) => { if (/^https?:/.test(r.url())) outside.push(r.url()); });
// Stand-in for the phone's share menu: needs a live tap, like a real phone, and keeps the file it was given.
await p.addInitScript(() => {
  window.__mode = 'ok'; window.__shared = [];
  navigator.canShare = (d) => window.__mode !== 'none' && !!d.files?.length;
  navigator.share = async (d) => {
    if (window.__mode === 'late') { window.__mode = 'ok'; throw new DOMException('late', 'NotAllowedError'); }
    if (window.__mode === 'closed') throw new DOMException('closed', 'AbortError');
    if (!navigator.userActivation.isActive) throw new DOMException('no tap', 'NotAllowedError');
    const f = d.files[0]; const u = new Uint8Array(await f.arrayBuffer()); let s = ''; for (const x of u) s += String.fromCharCode(x);
    window.__shared.push({ name: f.name, type: f.type, size: f.size, n: d.files.length, b64: btoa(s) });
  };
});
await p.goto(url); await p.evaluate(() => localStorage.clear());
const as = async (who, lang = 'en') => { await p.evaluate((l) => { localStorage.setItem('a360-platform-session-v1', 'null'); localStorage.setItem('a360-platform-lang', JSON.stringify(l)); }, lang); await p.goto(url + '#/'); await p.reload(); await p.locator('button.persona', { hasText: who }).first().click(); await p.waitForTimeout(100); };
const go = async (r) => { await p.goto(url + '#' + r); await p.waitForTimeout(100); };
const shared = () => p.evaluate(() => window.__shared);
const toast = () => p.locator('.toast').innerText().catch(() => '');
const btn = (re, id) => p.locator(id ? `[data-report-actions="${id}"]` : '[data-report-actions]').first().getByRole('button', { name: re });
const SHARE = /Share PDF|شارك PDF/, SAVE = /Save PDF|احفظ PDF/;

for (const [who, id, lang] of [['Salma', 'ath_salma', 'en'], ['Salma', 'ath_salma', 'ar'], ['Mona', 'ath_youssef', 'en'], ['Mona', 'ath_youssef', 'ar']]) {
  await as(who, lang); await go('/passport');
  const t = Date.now(); await btn(SHARE).click(); await p.waitForFunction(() => window.__shared.length, null, { timeout: 20000 });
  const [f] = await shared(); const pdf = Buffer.from(f.b64, 'base64');
  fs.writeFileSync(path.join(out, `shared-${id}-${lang}.pdf`), pdf);
  ok(f.n === 1 && f.type === 'application/pdf' && f.name.endsWith(`-${lang}.pdf`) && pdf.toString('latin1').includes('/Count 2 '), `${id} ${lang}: one tap from the passport shares one 2-page PDF (${f.name}, ${Math.round(f.size / 1024)} KB, ${Date.now() - t} ms from the tap)`);
  ok(!/report/.test(await p.evaluate(() => location.hash)), `${id} ${lang}: the report was not opened`);
}
await as('Salma'); await p.waitForTimeout(2500);
await p.evaluate(() => { const o = navigator.share; navigator.share = (d) => { window.__at = performance.now(); return o(d); }; document.addEventListener('click', () => { window.__tap = performance.now(); }, true); });
await btn(SHARE).click(); await p.waitForFunction(() => window.__shared.length);
const ms = await p.evaluate(() => window.__at - window.__tap); ok(ms < 60, `home card: file is ready before the tap, share menu opens ${ms.toFixed(1)} ms after it`);
await p.evaluate(() => { window.__shared = []; window.__mode = 'late'; }); await btn(SHARE).click(); await p.waitForTimeout(150);
ok(/Tap Share again/.test(await toast()), 'phone refuses a late tap: asks to tap again'); await btn(SHARE).click(); await p.waitForTimeout(150); ok((await shared()).length === 1, 'second tap shares');
await p.evaluate(() => { window.__shared = []; window.__mode = 'closed'; }); let dl = 0; p.on('download', () => dl++); await btn(SHARE).click(); await p.waitForTimeout(300); ok(dl === 0, 'closing the share menu does nothing');
await p.evaluate(() => { window.__mode = 'none'; }); let [d] = await Promise.all([p.waitForEvent('download'), btn(SHARE).click()]); ok(/\.pdf$/.test(d.suggestedFilename()), 'no share menu in the browser: the PDF downloads (' + d.suggestedFilename() + ')');
await go('/report/ath_salma'); [d] = await Promise.all([p.waitForEvent('download'), btn(SAVE).click()]); ok(/\.pdf$/.test(d.suggestedFilename()), 'Save PDF on the report page downloads it');
await btn(/Send to my WhatsApp/).click(); await p.waitForTimeout(3000); ok(await btn(/Sent \(simulated\)/).isVisible(), 'athlete: send to my own WhatsApp (simulated)');
await as('Mona'); await go('/children'); ok(await p.getByRole('button', { name: SHARE }).count() >= 1, 'parent: Share PDF on the children list'); await p.screenshot({ path: path.join(out, 'children.png') });
// Lab staff: the recipient comes from the open athlete, drafts stay out, no phone number on screen.
await as('Ahmed Zaki');
await go('/athlete/ath_salma'); ok(await btn(/Send to Salma$/).isVisible(), 'tester with Salma open: "Send to Salma"'); ok(!(await btn(SHARE).count()), 'tester has no Share to others');
await btn(/Send to Salma$/).click(); await p.waitForFunction(() => /simulated/.test(document.body.innerText), null, { timeout: 15000 }); ok(/no WhatsApp message was sent/i.test(await toast()), 'clearly says nothing was really sent'); await p.screenshot({ path: path.join(out, 'tester-sent.png') });
ok(!/555 0125/.test(await p.locator('body').innerText()), 'phone number is not shown to staff');
await go('/athlete/ath_youssef'); ok(await btn(/Send to Youssef’s parent/).isVisible(), 'child open: goes to the parent');
await go('/results'); await p.screenshot({ path: path.join(out, 'results.png'), fullPage: true });
await as('Salma'); await go('/notifications'); ok(/sent Salma Farid's report/.test(await p.locator('main').innerText()), 'Salma gets the in-app notice');
await as('Maya Samir'); await go('/athlete/ath_salma'); ok(!(await p.locator('[data-report-actions]').count()), 'coach has neither button');
await as('Salma'); await go('/passport'); await p.screenshot({ path: path.join(out, 'passport.png') }); await as('Salma', 'ar'); await go('/passport'); await p.screenshot({ path: path.join(out, 'passport-ar.png') });
ok(outside.length === 0, 'nothing was requested from any other site ' + outside.slice(0, 2));
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
})();
