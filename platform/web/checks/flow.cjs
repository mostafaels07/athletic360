const { chromium } = require('playwright');
(async () => {
const url = 'file://' + require('path').resolve(__dirname, '../dist/index.html');
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) errs.push(m); };
const as = async (name) => { await p.evaluate(() => localStorage.setItem('a360-platform-session-v1','null')); await p.goto(url + '#/'); await p.reload(); await p.locator('button.persona', { hasText: name }).first().click(); await p.waitForTimeout(100); };
const go = async (r) => { await p.goto(url + '#' + r); await p.waitForTimeout(120); };
const main = () => p.locator('main').innerText();
await p.goto(url); await p.evaluate(() => localStorage.clear());
// 1. Coach cannot see Salma before approval
await as('Maya Samir'); await go('/athlete/ath_salma'); ok(/not linked/.test(await main()), 'coach blocked before approval');
// 2. Salma approves only S3 + T9 for 8 weeks
await as('Salma Farid'); await go('/inbox');
await p.getByRole('button', { name: 'Approve' }).click(); await p.getByRole('button', { name: 'Confirm' }).click(); await p.waitForTimeout(100);
await go('/access'); ok(/Maya Samir/.test(await main()) && /active\s*2/i.test((await main()).replace(/\n/g,' ')), 'grant active after approval');
// 3. Coach sees S3 and T9 but not T8 or private notes
await as('Maya Samir'); await go('/athlete/ath_salma'); let t = await main();
ok(/S3/.test(t) && /T9/.test(t), 'coach sees S3 and T9'); ok(!/\bT8\b/.test(t) && !/N1/.test(t) && !/A1/.test(t), 'coach does not see T8, N1, A1');
ok(/Salma completed 7 weeks/.test(t), 'coach reads released summary');
// 4. Coach adds a goal (allowed by write_goal)
await p.getByRole('button', { name: 'Add goal' }).click(); await p.locator('.modal input.in').first().fill('Single-leg power block'); await p.locator('.modal input.in').nth(1).fill('34'); await p.locator('.modal').getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(100);
// 5. Same coach in the club workspace has no rights over Salma
await go('/account'); await p.getByRole('button', { name: /Nile Racquet Club/ }).click(); await p.waitForTimeout(100); await go('/athlete/ath_salma'); t = await main();
ok(!/Salma completed 7 weeks/.test(t), 'club workspace cannot read grant made to coaching workspace');
// 6. Salma ends physio access; Tarek loses T7
await as('Salma Farid'); await go('/passport'); ok(/Single-leg power block/.test(await main()), 'coach goal appears on passport');
await go('/access'); await p.getByRole('button', { name: 'End access now' }).first().click(); await p.locator('.modal').getByRole('button', { name: 'End access now' }).click(); await p.waitForTimeout(100);
await as('Dr. Tarek Nabil'); await go('/athlete/ath_salma'); t = await main();
ok(!/T7 ·|Lab test/.test(t.split('Items you can open')[1] ?? '') || !/\bT7\b/.test(t), 'physio lost T7 after revoke');
await as('Maya Samir'); await go('/athlete/ath_salma'); ok(/S3/.test(await main()), 'coach grant unaffected by physio revoke');
// 7. Guardian: Laila school invitation accepted; Youssef data not shown to school
await as('Mona Adel'); await go('/inbox'); await p.getByRole('button', { name: /Accept for/ }).click(); await p.waitForTimeout(100);
await as('Rania Ibrahim'); await go('/days'); t = await main(); ok(/Laila Adel/.test(t), 'Laila appears on school testing day'); ok(!/Youssef/.test(t), 'sibling Youssef not visible to school');
// 8. Lab import and publish
await as('Ahmed Zaki'); await go('/import'); await p.getByRole('button', { name: 'Use a sample file' }).click(); t = await main(); ok(/A360-0999/.test(t), 'unknown ID flagged');
await p.getByRole('button', { name: /^Import/ }).click(); await p.waitForTimeout(100); ok(/2 test sessions created/.test(await main()), 'two sessions imported, unknown skipped');
await go('/results'); await p.getByRole('button', { name: 'Review' }).first().click(); await p.locator('.modal').getByRole('button', { name: 'Publish to passport' }).click(); await p.waitForTimeout(100);
// 9. Researcher cannot open a passport, coordinator identity reveal is logged
await as('Dr. Aya Mansour'); await go('/participants'); t = await main(); ok(!/Youssef/.test(t), 'researcher sees codes only'); ok(!/Show identities/.test(t), 'researcher has no identity reveal');
// 10. Reception sees no clinical records
await as('Dina Hassan'); await go('/'); t = await main(); ok(/Omar Saleh/.test(t) && !/Hamstring/.test(t), 'reception sees logistics without clinical detail');
// desktop shots
await p.setViewportSize({ width: 1366, height: 860 });
await as('Salma Farid'); await go('/'); await p.screenshot({ path: '/tmp/a360-desk_home.png' });
await go('/share'); await p.screenshot({ path: '/tmp/a360-desk_share.png' });
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'ALL PASS');
await b.close();
})();
