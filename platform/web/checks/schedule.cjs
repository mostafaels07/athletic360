// Schedule and team on an Android-size screen. Usage: node checks/schedule.cjs OUTDIR
const { chromium, devices } = require('playwright'); const path = require('path');
(async () => {
const url = 'file://' + path.resolve(__dirname, '../dist/index.html'); const out = process.argv[2] || '.';
const b = await chromium.launch(); const p = await (await b.newContext({ ...devices['Pixel 7'] })).newPage(); p.setDefaultTimeout(6000);
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
p.on('pageerror', (e) => ok(false, 'page error: ' + e.message));
await p.goto(url); await p.evaluate(() => localStorage.clear());
const as = async (who, lang = 'en') => { await p.evaluate((l) => { localStorage.setItem('a360-platform-session-v1', 'null'); localStorage.setItem('a360-platform-lang', JSON.stringify(l)); }, lang); await p.goto(url + '#/'); await p.reload(); await p.locator('button.persona', { hasText: who }).first().click(); await p.waitForTimeout(100); };
const go = async (r) => { await p.goto(url + '#' + r); await p.waitForTimeout(120); };
const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('a360-platform-db-v6')));
const main = () => p.locator('main').innerText(); const shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
const click = async (n, scope = p) => { await scope.getByRole('button', { name: n }).first().click(); await p.waitForTimeout(80); };
const wide = async (n) => ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), n + ': nothing runs off the screen');

// Khaled runs New Cairo only
await as('Khaled Rizk'); ok(await p.locator('nav.tabs a').count() === 5 && !/Publish|Import/.test(await p.locator('nav.tabs').innerText()), 'reception and location managers see everything but do not publish or import');
await go('/schedule'); ok(/You run this schedule/.test(await main()), 'Khaled runs New Cairo'); await wide('schedule'); await shot('sched');
await click('Sheikh Zayed'); ok(/View only/.test(await main()) && !(await p.getByRole('button', { name: 'Block time' }).count()), 'and can only look at Sheikh Zayed'); await click('New Cairo');
// the day of Salma's booking
const sb = async () => { const d = await db(); const x = d.bookings.find((q) => q.id === 'bk2'); return { b: x, s: d.slots.find((q) => q.id === x.slotId) }; };
const label = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' }).replace(',', '');
const s0 = await sb(); await p.getByRole('button', { name: new RegExp(label(s0.s.start).replace(/ /g, ',? ')) }).first().click(); await p.waitForTimeout(80);
ok(/Salma Farid/.test(await main()), 'sees who is booked');
await click('Block time'); await p.locator('.modal input.in').last().fill('Device repair'); ok(/3 slots will close/.test(await p.locator('.modal').innerText()) && /booked people/.test(await p.locator('.modal').innerText()), 'blocking a day says what closes and who is booked'); await shot('block');
await p.locator('.modal .btn.pri').click(); await p.waitForTimeout(100); ok(await p.locator('[data-stuck]').count() === 1, 'people booked in the blocked day are listed'); await shot('blocked');
await click('Move', p.locator('[data-booking="bk2"]')); await p.locator('.modal select').selectOption({ index: 2 }); await shot('move'); await click('Move and tell them', p.locator('.modal'));
const s1 = await sb(); ok(s1.b.slotId !== s0.b.slotId && !s1.s.blocked, 'Salma moved to an open time'); ok(/WhatsApp is simulated/.test(await p.locator('.toast').innerText()), 'says the WhatsApp message is simulated');
await click('Cancel', p.locator('[data-booking="bk3"]')); await click('Cancel and tell them', p.locator('.modal')); ok((await db()).bookings.find((x) => x.id === 'bk3').status === 'cancelled', 'Omar’s booking cancelled');
// places and an extra slot
await p.locator('main .btn.sm', { hasText: 'Unblock' }).last().click(); await p.waitForTimeout(80); ok(!(await db()).slots.some((x) => x.blocked), 'unblocked');
const t0 = (await db()).slots.length; await click('Add a slot'); await p.locator('.modal input[type=time]').fill('17:00'); await click('Add slot', p.locator('.modal')); ok(/overlaps/.test(await p.locator('.toast').innerText()), 'an overlapping slot is refused'); await p.locator('.modal input[type=time]').fill('10:00'); await click('Add slot', p.locator('.modal')); ok((await db()).slots.length === t0 + 1, 'extra slot added');
await click('One place more', p.locator('[data-slot="10:00"]')); ok((await db()).slots.find((x) => x.manual).capacity === 5, 'places changed');
// opening hours: open Friday mornings
await click('Opening hours'); await p.locator('.modal label', { hasText: 'Friday' }).locator('input').check(); await p.getByLabel('Friday from').fill('09:00'); await p.getByLabel('Friday to').fill('12:00'); await shot('hours'); ok(/20 slots and 80 places a week/.test(await p.locator('.modal').innerText()), 'hours show what they give per week'); await click('Save hours', p.locator('.modal'));
let d = await db(); ok(d.slots.some((x) => new Date(x.start).getUTCDay() === 5 && x.locationId === 'loc_newcairo'), 'Friday slots appear'); ok(d.bookings.find((x) => x.id === 'bk2').slotId === s1.b.slotId && d.slots.some((x) => x.id === s1.b.slotId), 'existing bookings stay');
// Athletes
await as('Omar Saleh'); await go('/notifications'); ok(/cancelled by the lab/.test(await main()), 'Omar is told'); await as('Salma'); await go('/notifications'); ok(/was moved to/.test(await main()), 'Salma is told');
await go('/book'); await click('Next'); ok(/Sheikh Zayed/.test(await main()), 'athletes choose a location'); await click('Sheikh Zayed'); await shot('book'); await p.locator('main button.card:not([disabled])').first().click(); await click('Next'); for (const n of await p.getByRole('button', { name: 'No' }).all()) await n.click(); await click('Next'); ok(/Lab, Sheikh Zayed/.test(await main()), 'the right place is confirmed'); await click('Confirm booking'); ok((await db()).bookings.length === 4, 'booked at Sheikh Zayed');
await as('Ahmed Zaki'); await go('/schedule'); ok(/View only/.test(await main()), 'tester only looks'); await go('/team'); ok(/not available/.test(await main()), 'tester has no Team page');
// Head of technology
await as('Nadia Fahmy'); await go('/team'); await wide('team'); await shot('team'); await p.locator('[data-person="acc_ahmed"] label', { hasText: 'Sheikh Zayed' }).click(); await p.locator('[data-person="acc_khaled"] label', { hasText: 'New Cairo' }).click(); await p.waitForTimeout(100);
await p.locator('input[inputmode=tel]').fill('0111 555 0140'); await p.locator('main .chk', { hasText: 'New Cairo' }).last().click(); await click('Invite'); ok(/not joined yet/i.test(await main()), 'invited by mobile number');
await click('Add a location'); for (const [i, v] of ['Lab Alexandria', 'معمل الإسكندرية', 'Alexandria', 'الإسكندرية'].entries()) await p.locator('.modal input').nth(i).fill(v); await p.locator('.modal .btn.pri').click(); await go('/schedule'); await click('Alexandria'); ok(/You run this schedule/.test(await main()) && /Closed/.test(await main()), 'new location, no hours yet'); await click('Opening hours'); await p.locator('.modal label', { hasText: 'Saturday' }).locator('input').check(); await click('Save hours', p.locator('.modal')); ok((await db()).slots.some((x) => /^loc_/.test(x.locationId) && !['loc_newcairo', 'loc_zayed'].includes(x.locationId)), 'its hours make slots');
await as('Khaled Rizk'); await go('/schedule'); ok(/View only/.test(await main()), 'Khaled lost New Cairo at once'); await as('Ahmed Zaki'); await go('/schedule'); ok(/You run this schedule/.test(await main()) && /Sheikh Zayed/.test(await main()), 'Ahmed now runs Sheikh Zayed');
await as('Omar Saleh'); await go('/account'); ok(/Join the lab team/i.test(await main()), 'Omar sees the invitation'); await shot('join'); await click('Join'); await p.getByRole('button', { name: /Athlete 360° Lab/ }).click(); await go('/schedule'); ok(/You run this schedule/.test(await main()), 'joins and runs New Cairo');
await as('Nadia Fahmy', 'ar'); await go('/team'); await wide('team ar'); await shot('team-ar'); await go('/schedule'); await wide('schedule ar'); await shot('sched-ar'); await p.getByRole('button', { name: 'ساعات العمل' }).click(); await shot('hours-ar');
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL stopped: ' + e.message.split('\n').slice(0, 4).join(' ')); process.exit(1); });
