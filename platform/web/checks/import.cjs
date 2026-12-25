// The lab's import screen on a phone, with made-up files. Usage: node checks/import.cjs OUTDIR
const { chromium } = require('playwright'); const path = require('path');
(async () => {
const { xlsx } = await import('../../supabase/functions/_shared/table_fixture.ts');
const url = 'file://' + path.resolve(__dirname, '../dist/index.html'); const out = process.argv[2] || '.';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 320, height: 700 } }); p.setDefaultTimeout(6000);
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
p.on('pageerror', (e) => ok(false, 'page error: ' + e.message));
const main = async () => (await p.locator('main').innerText()).replace(/\s+/g, ' ');
const records = () => p.evaluate(() => JSON.parse(localStorage.getItem('a360-platform-db-v6')).records.filter((r) => r.source === 'lab' && r.visibility === 'private').map((r) => ({ who: r.athleteId, date: r.date, device: r.device, values: r.values.map((v) => v.metric + (v.side ?? '') + ' ' + v.value) })));
const open = async (name, content) => { await p.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(content) }); await p.waitForTimeout(120); };
const send = async () => { await p.getByRole('button', { name: /^Import \d/ }).click(); await p.waitForTimeout(100); };
const shot = async (n) => { ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), n + ': nothing runs off the screen'); await p.screenshot({ path: path.join(out, `import_${n}.png`), fullPage: true }); };
await p.goto(url); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('a360-platform-lang', '"en"'); }); await p.reload();
await p.locator('button.persona', { hasText: 'Ahmed Zaki' }).first().click(); await p.goto(url + '#/import');

// A file saved on an Italian computer, twice
const sample = async () => { await p.getByRole('button', { name: 'Use a sample file' }).click(); await p.waitForTimeout(100); };
await sample(); ok(/Import 10 values/.test(await main()) && /A360-0999/.test(await main()), 'the sample: ten values, one unknown ID'); await shot('sample'); await send();
const first = await records();
ok(first.length === 2 && first[0].values.join() === 'cmj 33,swayL 312.4,swayR 280.2,kneeExtL 2.46,kneeExtR 2.579,reaction 389', 'decimal commas, left and right, Nm by body weight, seconds as ms');
await sample(); await send(); ok(/already there: 10/.test(await main()) && JSON.stringify(await records()) === JSON.stringify(first), 'the same file again changes nothing');

// A jump file that names a person but no ID, and does not say which jump
await open('jump.csv', 'Name;Farid Salma\nWeight [kg];58\nDate;04/12/2026\n\nTrial;Jump height (m);Max relative power (W/kg);Max absolute power (W);Max force (N)\n1;0,31;38,2;2215;1180\n2;0,33;39,9;2314;1210');
ok(/does not say which jump/.test(await main()) && await p.getByRole('button', { name: /^Import 0/ }).isDisabled(), 'asks which jump it was, saves nothing before'); await shot('jump');
await p.getByLabel('Jump height (m)').selectOption('cmj'); await p.getByLabel('Max relative power (W/kg)').selectOption('peakPower');
ok(/Whose results are these\? Farid Salma/.test(await main()) && await p.getByRole('button', { name: /^Import 0/ }).isDisabled(), 'asks whose they are');
await p.locator('[data-who] button', { hasText: 'A360-0125' }).click(); await p.getByRole('button', { name: '12 Apr 2026' }).click(); await p.getByRole('button', { name: '4 Dec 2026' }).click(); await send();
ok((await records()).some((r) => r.date === '2026-12-04' && r.values.join() === 'cmj 33,peakPower 39.9'), 'the best of two jumps, on 4 December');

// A second device on the same day, as an Excel file, with no date inside. The choice for "Jump height" is remembered.
const cells = (n, list) => `<row r="${n}">${list.map((v, i) => `<c r="${'ABC'[i]}${n}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`;
await open('dwall.xlsx', await xlsx([cells(1, ['ID', 'Jump height (m)', 'Device']) + cells(2, ['A360-0125', '0.34', 'D-Wall'])]));
ok(/When was the test/.test(await main()), 'asks for the day'); await p.locator('input[type=date]').fill('2026-12-04'); await send();
const day = (await records()).filter((r) => r.date === '2026-12-04');
ok(day.length === 1 && day[0].values.join() === 'peakPower 39.9,cmj 34' && day[0].device === 'TecnoBody, D-Wall' && /same day completed: 1/.test(await main()), 'one day stays one session; the newer jump counts');

// Files that cannot be used say why
await open('report.pdf', '%PDF-1.7'); ok(/choose Export/.test(await main()), 'a PDF says what to do');
await open('walk.csv', 'Athlete ID,Date,Step length L (cm),Cadence (step/min)\nA360-0125,24/12/2025,61,112'); ok(/Walking files/.test(await main()) && await p.getByRole('button', { name: /^Import 0/ }).isDisabled(), 'a walking file has nothing we store');
await open('wrong.csv', 'ID,Date,CMJ (cm)\nA360-0125,24/12/2025,-5\nA360-0125,31/02/2026,30'); ok(/not a possible result/.test(await main()) && /not a possible date/.test(await main()), 'impossible cells are listed'); await shot('wrong');

// From the file to the finished report: tests with only a left and a right result are in the table, the same on both pages
await p.goto(url + '#/results'); const review = p.getByRole('button', { name: 'Review', exact: true });
while (await review.count()) { await review.first().click(); await p.locator('.modal').getByRole('button', { name: /^Publish/ }).click(); await p.waitForSelector('[data-told="simulated"]'); }
await p.goto(url + '#/report/ath_salma'); await p.waitForTimeout(300);
const rows = (page) => p.evaluate((q) => [...document.querySelectorAll(q + ' tr[data-k]')].map((r) => [r.dataset.k, r.dataset.prev, r.dataset.cur, r.dataset.ch, /average of both sides/.test(r.innerText) ? 'both' : 'one'].join(' ')).join(', '), page);
const want = 'cmj 32.1 33 unchanged one, reaction 395 389 unchanged one, sway 286 296.3 unchanged both, kneeExt 2.49 2.52 unchanged both', got = [await rows('.rp1'), await rows('.rp2')];
ok(got.every((g) => g === want), 'the report shows left and right as one average, against the last result of that test' + (got.every((g) => g === want) ? '' : ': ' + got.join(' / '))); await shot('report');
await p.evaluate(() => localStorage.setItem('a360-platform-session-v1', 'null')); await p.goto(url + '#/'); await p.reload(); await p.locator('button.persona', { hasText: 'Salma Farid' }).first().click(); await p.goto(url + '#/report/ath_salma');
const [pdf] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.getByRole('button', { name: 'Save PDF' }).click()]); const file = path.join(out, 'import_report.pdf'); await pdf.saveAs(file);
ok(require('fs').readFileSync(file, 'latin1').includes('/Count 2 '), 'and the PDF she saves is still two pages');
await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
})();
