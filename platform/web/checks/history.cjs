// Ten years of tests: every one opens as its own two-page report, as it was on that day.   Usage: node checks/history.cjs [OUTDIR]
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
const url = 'file://' + require('path').resolve(__dirname, '../dist/index.html'), out = process.argv[2];
const b = await chromium.launch(); let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const p = await b.newPage({ viewport: { width: 360, height: 780 } }); p.on('pageerror', (e) => ok(false, e.message));
const as = async (name) => { await p.evaluate(() => localStorage.setItem('a360-platform-session-v1', 'null')); await p.goto(url + '#/'); await p.reload(); await p.locator('button.persona', { hasText: name }).first().click(); await p.waitForTimeout(150); };
const at = async (r) => { await p.goto(url + '#' + r); await p.waitForTimeout(150); return p.locator('main').innerText(); };
const wide = () => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth || [...document.querySelectorAll('main *')].some((e) => !e.closest('svg') && e.getBoundingClientRect().width && e.getBoundingClientRect().right > innerWidth + 1));
await p.goto(url); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('a360-platform-lang', '"en"'); }); await p.reload(); await as('Nadia Fahmy');
// Omar: 30 tests from 2017 to 2026, one still a draft.
await p.evaluate(() => {
  const k = Object.keys(localStorage).find((x) => /platform-db/.test(x)), d = JSON.parse(localStorage[k]), base = d.records.find((r) => r.id === 'r_o_t2');
  d.records = d.records.filter((r) => !['r_o_t1', 'r_o_t2'].includes(r.id));
  for (let i = 0; i < 30; i++) d.records.push({ ...base, id: 'h' + (i + 1), label: 'T' + (i + 1), date: `${2017 + Math.floor(i / 3)}-0${1 + (i % 3) * 4}-10`, publishedAt: undefined, values: base.values.map((v) => ({ ...v, value: v.metric === 'cmj' ? 20 + i : v.value })) });
  d.records.push({ ...base, id: 'draft', label: 'T31', date: '2026-12-01', visibility: 'private' });
  d.records.push({ ...base, id: 'w5', label: 'R5', type: 'report', title: 'Report', text: 'Words of test five.', date: '2018-05-11', values: undefined });
  localStorage[k] = JSON.stringify(d);
});
await p.reload();
let t = await at('/athlete/ath_omar'); ok(/reports 30/i.test(t.replace(/\s+/g, ' ')) && !/T31 ·/.test(t), 'the lab sees all 30 reports counted');
await p.getByRole('button', { name: 'Show all 30' }).click(); t = await p.locator('[data-reports]').innerText(); ok(/2017/.test(t) && /2026/.test(t) && await p.locator('[data-reports] a').count() === 30, 'listed by year from 2017 to 2026'); ok(!(await wide()), 'and fits the phone');
if (out) await p.locator('[data-reports]').screenshot({ path: `${out}/list.png` });
t = await at('/report/ath_omar'); ok(/T30/.test(t) && !/older report/i.test(t), 'the newest opens first');
t = await at('/report/ath_omar/h5'); if (out) await p.screenshot({ path: `${out}/old.png` });
ok(/An older report/.test(t) && /10 May 2018|May 10, 2018/i.test(t) && /Words of test five/.test(t), 'test 5 of 2018 opens with its own date and its tester’s words');
const row = await p.evaluate(() => { const r = document.querySelector('.rp1 tr[data-k=cmj]'); return [r.dataset.prev, r.dataset.cur].join(); }); ok(row === '23,24', 'its numbers: test 5 against test 4 ' + row);
ok(/\(12\)/.test(await p.locator('.rp1').innerText()) && !/Progress update|10 m split/.test(await p.locator('.rp1').innerText()), 'his age on that day, and no goal set years later');
ok(!(await wide()), 'and fits the phone');
await p.getByRole('button', { name: 'Newer' }).click(); await p.waitForTimeout(150); ok(/#\/report\/ath_omar\/h6$/.test(p.url()) && !/Words of test five/.test(await p.locator('main').innerText()), 'Newer goes to test 6, without test 5’s words');
await p.locator('[data-report-picker] select').selectOption('h1'); await p.waitForTimeout(150); t = await p.locator('main').innerText(); ok(/First test/.test(t) && await p.getByRole('button', { name: 'Older' }).isDisabled(), 'the list jumps to the very first');
ok(/not available/.test(await at('/report/ath_omar/draft')), 'a draft has no report');
await as('Omar Saleh'); t = await at('/passport'); ok(await p.locator('[data-reports] a').count() === 6 && !(await wide()), 'Omar sees his list too');
await at('/report/ath_omar/h5'); const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Save PDF' }).click()]);
const pdf = fs.readFileSync(await dl.path()).toString('latin1'); ok(/T5/.test(dl.suggestedFilename()) && (pdf.match(/\/Type\s*\/Page\b/g) ?? []).length === 2, 'and saves the old one as a two-page PDF ' + dl.suggestedFilename());
for (const id of ['h30', 'h15']) { await at('/report/ath_omar/' + id); const [d2] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Save PDF' }).click()]); ok((fs.readFileSync(await d2.path()).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length === 2, id + ' is two pages too'); }
await as('Salma Farid'); t = await at('/report/ath_omar/h5'); ok(!/T5/.test(t), 'Salma cannot open Omar’s report');
await p.evaluate(() => localStorage.setItem('a360-platform-lang', '"ar"')); await as('Nadia Fahmy'); t = await at('/report/ath_omar/h5'); ok(/تقرير قديم/.test(t) && !(await wide()), 'Arabic too'); if (out) await p.screenshot({ path: `${out}/old-ar.png` });
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
})();
