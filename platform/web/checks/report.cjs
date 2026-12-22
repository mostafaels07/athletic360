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
  await p.screenshot({ path: path.join(out, `report-${id}-${lang}.png`), fullPage: true });
  await p.emulateMedia({ media: 'print' });
  await p.pdf({ path: path.join(out, `report-${id}-${lang}.pdf`), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await p.emulateMedia({ media: 'screen' });
}
console.log(errs.length ? 'ERRORS ' + errs.join(' | ') : 'OK'); await b.close();
})();
