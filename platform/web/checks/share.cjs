// Share / Save PDF and the results message on an Android-size screen. Usage: node checks/share.cjs OUTDIR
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

await as('Mona'); await go('/children'); ok(await p.getByRole('button', { name: SHARE }).count() >= 1, 'parent: Share PDF on the children list'); await p.screenshot({ path: path.join(out, 'children.png') });
// Lab: import, then Publish tells the owner by itself. No contact picker, no phone number on screen.
const publish = async (lang, sample, imp, review, label) => {
  await as('Ahmed Zaki', lang); await go('/import'); await p.getByRole('button', { name: sample }).click(); await p.getByRole('button', { name: imp }).click(); await p.locator('a[href="#/results"]', { hasText: review }).last().click(); await p.waitForTimeout(100);
  await p.screenshot({ path: path.join(out, `drafts-${lang}.png`) });
  const who = []; while (await p.getByRole('button', { name: /^(Review|راجع)$/ }).count()) {
    await p.getByRole('button', { name: /^(Review|راجع)$/ }).first().click(); const b2 = p.locator('.modal').getByRole('button', { name: label }); who.push(await b2.innerText());
    if (who.length === 1) await p.screenshot({ path: path.join(out, `review-${lang}.png`) }); await b2.click(); await p.waitForSelector('[data-told="simulated"]');
    if (who.length === 1) await p.screenshot({ path: path.join(out, `told-${lang}.png`) });
  }
  return who.join(' | ');
};
const en = await publish('en', 'Use a sample file', /^Import \d/, 'Review and publish', /^Publish and tell/);
ok(/tell Salma/.test(en) && /tell Omar/.test(en), 'publish names who will be told: ' + en);
let t = await p.locator('main').innerText(); ok(/new test results are ready/.test(t) && /no message was sent/.test(t) && /Simulated/i.test(t), 'shows the message and says it was not really sent'); ok(!/555 0/.test(t), 'phone number is not shown to staff');
await go('/athlete/ath_salma'); ok(!(await p.locator('[data-report-actions]').count()), 'lab has no send or share buttons');
await as('Salma'); await go('/notifications'); await p.locator('a.li', { hasText: 'New on your passport: Assessment' }).first().click(); await p.waitForTimeout(150); ok(/report\/ath_salma/.test(await p.evaluate(() => location.hash)) && /33\.0/.test(await p.locator('.rp1').innerText()), 'Salma opens the new results from her notification');
await go('/history'); ok(/Ahmed Zaki sent/.test((await p.locator('main').innerText()).replace(/\s+/g, ' ')), 'the message is in her access history');
await p.evaluate(() => localStorage.removeItem('a360-platform-db-v6')); // the same file a second time would change nothing
ok(/سلمى/.test(await publish('ar', 'استخدم ملف تجريبي', /^استيراد \d/, 'راجع وانشر', /^انشر وبلّغ/)), 'works in Arabic');
await as('Maya Samir'); await go('/athlete/ath_salma'); ok(!(await p.locator('[data-report-actions]').count()), 'coach has no share button');
await as('Salma'); await go('/passport'); await p.screenshot({ path: path.join(out, 'passport.png') }); await as('Salma', 'ar'); await go('/passport'); await p.screenshot({ path: path.join(out, 'passport-ar.png') });
ok(outside.length === 0, 'nothing was requested from any other site ' + outside.slice(0, 2));
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
})();
