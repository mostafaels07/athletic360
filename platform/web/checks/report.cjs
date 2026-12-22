// Saves the 2-page report as PDF for a sample athlete. Usage: node checks/report.cjs OUTDIR
const { chromium } = require('playwright'); const path = require('path');
(async () => {
const url = 'file://' + path.resolve(__dirname, '../dist/index.html'); const out = process.argv[2] || '.';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 900, height: 1200 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(url); await p.evaluate(() => localStorage.clear());
for (const [who, id, lang] of [['Salma Farid', 'ath_salma', 'en'], ['Mona Adel', 'ath_youssef', 'en'], ['Mona Adel', 'ath_youssef', 'ar'], ['Salma Farid', 'ath_salma', 'ar']]) {
  await p.evaluate((l) => { localStorage.setItem('a360-platform-session-v1', 'null'); localStorage.setItem('a360-platform-lang', JSON.stringify(l)); }, lang);
  await p.goto(url + '#/'); await p.reload(); await p.locator('button.persona', { hasText: who }).first().click(); await p.waitForTimeout(150);
  await p.goto(url + '#/report/' + id); await p.waitForTimeout(400);
  const cmp = await p.evaluate(() => {
    const rd = (sel) => [...document.querySelectorAll(sel + ' tr[data-k]')].map((r) => [r.dataset.k, r.dataset.prev, r.dataset.cur, r.dataset.ch].join('|'));
    const a = rd('.rp1'), b = rd('.rp2');
    const cls = [...document.querySelectorAll('.rp1 tr[data-k]')].map((r) => { const d = r.querySelector('.delta'); const c = d ? (d.classList.contains('up') ? 'improved' : d.classList.contains('down') ? 'declined' : 'unchanged') : ''; return c === r.dataset.ch || (!r.dataset.ch && !d) || (r.dataset.ch === 'unchanged' && d && d.textContent.startsWith('±')); });
    const counts = [...document.querySelectorAll('.rp-counts b')].map((x) => +x.textContent);
    const want = ['improved', 'unchanged', 'declined'].map((c) => b.filter((x) => x.endsWith('|' + c)).length);
    return { same: a.length > 0 && a.join() === b.join(), colours: cls.every(Boolean), counts: counts.join() === want.join(), n: a.length };
  });
  if (!cmp.same || !cmp.colours || !cmp.counts) errs.push(`${id} ${lang} pages disagree ${JSON.stringify(cmp)}`); else console.log(`pages agree: ${id} ${lang}, ${cmp.n} tests`);
  await p.screenshot({ path: path.join(out, `report-${id}-${lang}.png`), fullPage: true });
  await p.emulateMedia({ media: 'print' });
  await p.pdf({ path: path.join(out, `report-${id}-${lang}.pdf`), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await p.emulateMedia({ media: 'screen' });
}
console.log(errs.length ? 'ERRORS ' + errs.join(' | ') : 'OK'); await b.close();
})();
