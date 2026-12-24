// What Apple and Google ask for: delete my account, notifications only when wanted, report and block, links, the
// home screen and no connection. In English and Arabic, on dist/ served like a real site. Usage: node checks/stores.cjs OUTDIR
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2] || '.', dist = path.resolve(__dirname, '../dist'), base = '/athletic360/platform/';
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let fails = 0; const ok = (c, what) => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${what}`); };
const serve = () => new Promise((done) => {
  const s = http.createServer((q, r) => {
    const f = path.join(dist, new URL(q.url, 'http://x').pathname.replace(base, '/').replace(/\/$/, '/index.html'));
    if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] }); fs.createReadStream(f).pipe(r);
  }).listen(0, 'localhost', () => done({ url: `http://localhost:${s.address().port}${base}`, stop: () => { s.closeAllConnections(); return new Promise((d) => s.close(d)); } }));
});

(async () => {
  const b = await chromium.launch({ channel: 'chromium' }); // the full browser: the small one has no notifications
  const open = async (url, lang) => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 } }); await c.grantPermissions(['notifications'], { origin: new URL(url).origin });
    const p = await c.newPage(), errs = []; p.setDefaultTimeout(6000); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(url); await p.evaluate((l) => localStorage.setItem('a360-platform-lang', JSON.stringify(l)), lang); await p.reload();
    const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('a360-platform-db-v5')));
    const go = async (r) => { await p.goto(`${url}#${r}`); await p.waitForTimeout(90); };
    const out_ = async () => { await p.evaluate(() => localStorage.setItem('a360-platform-session-v1', 'null')); await p.goto(url + '#/'); await p.reload(); };
    const as = async (id, to = '/') => { await out_(); await p.locator('button.persona', { hasText: (await db()).accounts.find((a) => a.id === id).name }).first().click(); await go(to); };
    const text = async () => (await p.locator('#root').innerText()).replace(/\s+/g, ' ');
    const click = async (en, ar, scope = p) => { await scope.getByRole('button', { name: lang === 'ar' ? ar : en, exact: true }).first().click(); await p.waitForTimeout(120); };
    const shot = async (n) => { ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang}: ${n} fits the screen`); await p.screenshot({ path: path.join(out, `${n}-${lang}.png`), fullPage: true }); };
    return { c, p, errs, db, go, out: out_, as, text, click, shot };
  };

  const everything = async (lang) => {
    const sv = await serve(), t = await open(sv.url, lang), { p } = t, T = (en, ar) => (lang === 'ar' ? ar : en), say = (c, w) => ok(c, `${lang}: ${w}`);
    // links
    const links = () => p.$$eval('a[target=_blank]', (x) => x.map((a) => a.href.replace(/.*athletic360\//, '')).sort().join());
    const want = ['faq/', 'privacy/', 'terms/'].map((x) => T('', 'ar/') + x).join();
    say(await links() === want, 'help, privacy and terms on the sign-in page');
    await t.shot('start');
    // notifications: nothing until the person asks, no names on the lock screen, one kind at a time
    const shown = () => p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => `${n.title} | ${n.body}`));
    const publish = async () => { await t.as('acc_ahmed', '/results'); const li = p.locator('.li', { hasText: T('Youssef', 'يوسف') }).first(); await li.getByRole('button').click(); await p.locator('.modal .btn.pri').click(); await p.waitForTimeout(400); };
    const draft = async () => { await t.as('acc_ahmed', '/import'); await t.click('Use a sample file', 'استخدم ملف تجريبي'); await p.getByRole('button', { name: /^(Import|استيراد)/ }).click(); await p.waitForTimeout(150); };
    await t.as('acc_mona', '/account'); say(await links() === want, 'and in Account'); await t.shot('account');
    say(await p.locator('[data-phone]').getAttribute('data-phone') === 'off', 'notifications are off at first');
    await t.click('Turn on', 'شغلها'); say(await p.locator('[data-phone]').getAttribute('data-phone') === 'on', 'on after one tap'); await t.shot('phone');
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('a360-platform-db-v5')); const r = d.records.find((x) => x.athleteId === 'ath_youssef' && x.type === 'test_result'); for (const i of [1, 2]) d.records.push({ ...r, id: 'draft' + i, label: 'T9' + i, visibility: 'private', publishedAt: undefined }); localStorage.setItem('a360-platform-db-v5', JSON.stringify(d)); }); await p.reload();
    await publish(); const one = await shown();
    say(one.length === 1 && one[0] === T('New in the passport | Open Athlete 360° to see it.', 'فيه جديد في الجواز | افتح Athlete 360° علشان تشوفه.'), `new results reach the phone without a name: ${one}`);
    await p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
    await t.as('acc_mona', '/account'); await p.locator('[data-phone] label', { hasText: T('New results', 'نتايج') }).click(); await publish();
    say((await shown()).length === 0, 'not when that kind is switched off');
    await t.as('acc_mona', '/notifications'); await p.locator('main a.li').first().click(); await p.waitForTimeout(150); say(/report\/ath_youssef/.test(p.url()), 'the app itself still lists it');

    // report: a note, read and taken down by head office
    await t.as('acc_salma', '/record/r_s_s3'); await t.click('Report a problem', 'بلّغ عن مشكلة'); await t.shot('report');
    await p.locator('.modal .chk').first().click(); await p.locator('.modal textarea').fill('Not my knee'); await t.click('Send report', 'ابعت البلاغ'); say(/Sent\.|اتبعت/.test(await t.text()), 'report sent');
    await t.as('acc_nadia', '/team'); say(/Not my knee/.test(await t.text()), 'head office reads what it said and why'); await t.shot('reports');
    await t.click('Take it down', 'شيله خالص'); await t.click('Take it down', 'شيله خالص', p.locator('.modal')); say(!(await t.db()).records.some((r) => r.id === 'r_s_s3') && !await p.locator('[data-reports]').count(), 'taken down for everyone');
    await t.as('acc_salma', '/notifications'); say(/The item was removed|العنصر اتشال/.test(await t.text()), 'the person who reported is told');
    await t.go('/report/ath_salma'); say(!await p.locator('[data-screen-error]').count(), 'the assessment report still opens');
    // block
    await t.as('acc_mona', '/inbox'); await t.click('Report a problem', 'بلّغ عن مشكلة'); await p.locator('.modal .btn.danger').click(); await p.waitForTimeout(150);
    say(!/Rania/.test(await p.locator('main').innerText()), 'nothing more from a blocked person'); await t.go('/account'); say(/Rania/.test(await p.locator('[data-blocked]').innerText()), 'the list of blocked people'); await t.shot('blocked');
    await t.as('acc_rania', '/invites'); say(!/blocked|حظر/i.test(await t.text()), 'the blocked person is not told');
    await t.go('/days'); await t.click('Request a new testing day', 'اطلب يوم قياس جديد'); await p.locator('.modal textarea').fill('March, 40 pupils'); await t.click('Send request', 'ابعت الطلب');
    await t.as('acc_nadia', '/notifications'); say(/40 pupils/.test(await t.text()), 'a request for a testing day reaches head office');
    await t.as('acc_mona', '/account'); await t.click('Unblock', 'فك الحظر'); say(!await p.locator('[data-blocked]').count(), 'unblocked');

    // consent: a study is read before the answer, can be left, and storing results can be stopped
    const who = (code) => t.db().then((d) => d.identityLinks.find((l) => l.enrollmentId === d.enrollments.find((e) => e.participantCode === code)?.id)?.athleteId), study = p.locator('[data-study-invite]');
    await t.as('acc_mona', '/inbox'); say(/2026-114/.test(await study.innerText()) && (await study.innerText()).length > 900 && await study.locator('.btn.pri').isDisabled(), 'a study invitation says what it is, the risks and who approved it'); await t.shot('study-invite');
    await study.locator('.chk').click(); await study.locator('.btn.pri').click(); await p.waitForTimeout(120); say(await who('P-015') === 'ath_laila' && !await study.count(), 'a parent agrees with a tick, for the child who is not in it yet');
    await t.as('acc_aya', '/participants'); say(/P-015/.test(await t.text()) && !/Laila|ليلى/.test(await t.text()), 'the researcher sees a code'); await t.as('acc_hesham', '/notifications'); say(/P-015/.test(await t.text()), 'the coordinator is told');
    const acting = (id) => p.evaluate((x) => { const s = JSON.parse(localStorage.getItem('a360-platform-session-v1')); localStorage.setItem('a360-platform-session-v1', JSON.stringify({ ...s, activeAthleteId: x })); }, id).then(() => p.reload());
    await t.as('acc_mona', '/consents'); await acting('ath_laila'); await t.click('Read it', 'اقراها'); await t.shot('consents'); await t.click('Leave', 'اخرج'); await t.click('Leave the study', 'اخرج من الدراسة'); say((await t.db()).enrollments.find((e) => e.participantCode === 'P-015').status === 'withdrawn', 'and can leave the study again');
    await t.as('acc_salma', '/consents'); const off = p.locator('main .card', { hasText: T('Storing and processing', 'حفظ ومعالجة') }).locator('.seg button').last(); await off.click(); await t.shot('stop-storing'); await p.locator('.modal .btn.pri').click(); await draft();
    say(/A360-0125/.test(await p.locator('main .banner.sp').innerText()), 'after consent to store results is taken back, the import leaves that athlete out');
    await t.as('acc_hesham', '/account'); await p.getByRole('button', { name: /Study:|دراسة:/ }).click(); await t.go('/'); await t.click('Show', 'اظهر'); await t.shot('study-home'); await t.click('Write', 'اكتب'); const field = p.locator('.modal textarea').first(); await field.fill('New text'); await t.click('Save', 'احفظ'); say(/already agreed|وافقت على النسخة/.test(await t.text()), 'a text that people agreed to never changes under the same version');
    await t.shot('study-text'); await p.locator('.modal input').fill('1.3'); await t.click('Save', 'احفظ'); say((await t.db()).studies[0].protocolVersion === '1.3' && !await p.locator('.modal').count(), 'it does with a new one');

    // delete: from the link that the stores show, with a sign-in on the way
    const erase = async () => { await p.locator('[data-plan] input').fill(T('delete', 'إمسح')); await p.locator('[data-plan] .btn.pri').last().click(); await p.waitForTimeout(250); };
    const walk = async (ids) => { for (const id of ids) { await t.as(id); for (const h of await p.$$eval('nav.tabs a', (x) => x.map((a) => a.getAttribute('href').slice(1)))) { await t.go(h); if (await p.locator('[data-screen-error]').count() || !await p.locator('main').count()) return `${id} ${h}`; } } return ''; };
    await t.out(); await t.go('/delete-account'); await t.shot('delete-start'); await t.click('Sign in to continue', 'ادخل علشان تكمل');
    await p.locator('button.persona', { hasText: 'Mona' }).click(); await p.waitForTimeout(150);
    say(await p.locator('[data-plan]').count() === 1, 'after signing in, back on the delete page'); await t.shot('delete');
    say(await p.locator('[data-plan] .btn.pri').last().isDisabled(), 'cannot be tapped by mistake'); await erase();
    const s1 = JSON.stringify(await t.db()); say(/Your account is deleted|حسابك اتمسح/i.test(await t.text()) && !/ath_youssef|ath_laila|acc_mona|Mona Adel|Youssef/.test(s1), 'gone at once: nothing about her or her children is left'); await t.shot('deleted');
    let broken = await walk(['acc_hany', 'acc_rania', 'acc_ahmed', 'acc_nadia']); say(!broken, `everyone else’s screens still work ${broken}`);
    for (const id of ['acc_maya', 'acc_tarek', 'acc_sherif', 'acc_ahmed', 'acc_khaled']) { await t.as(id, '/delete-account'); await erase(); }
    await t.as('acc_salma', '/passport'); say(/T9/.test(await t.text()), 'results stay with the athlete when the tester, coach and physio leave');
    await p.goto(`${sv.url}#/record/${(await t.db()).records.find((r) => r.athleteId === 'ath_salma' && r.authorAccountId === 'acc_deleted').id}`); await p.waitForTimeout(100); say(/Deleted account|حساب محذوف/.test(await t.text()), 'signed "Deleted account"'); await t.shot('signed');
    broken = await walk(['acc_salma', 'acc_omar', 'acc_karim', 'acc_dina', 'acc_hesham', 'acc_nadia']); say(!broken, `still no broken screen ${broken}`);
    await t.as('acc_nadia', '/delete-account'); say(!await p.locator('[data-plan] input').count(), 'the only person in head office has to hand over first'); await t.shot('delete-head-office');

    // accounts are for adults, to the day
    await t.out(); await t.click('Create account', 'حساب جديد'); say(/18/.test(await t.text()), 'says who may have an account');
    await p.locator('input[autocomplete=name]').fill('Test Person'); await p.locator('input[inputmode=tel]').fill('0100 111 2233'); await p.locator('.auth .btn.pri').click(); await p.locator('input[inputmode=numeric]').fill('123456'); await p.locator('.auth .btn.pri').click(); await p.waitForTimeout(150); await p.locator('main .btn.pri').click();
    const born = async (days) => { const d = new Date(); d.setFullYear(d.getFullYear() - 18); d.setDate(d.getDate() + days); await p.locator('input[type=date]').fill(d.toLocaleDateString('en-CA')); return p.locator('main .btn.pri').isEnabled(); };
    say(!await born(1) && await born(0), '18 today is fine, 18 tomorrow is not');
    await p.locator('main .btn.pri').click(); const make = p.locator('main .btn.pri'); say(await make.isDisabled(), 'no passport without a tick to agree'); await p.locator('main .chk').click(); await t.shot('agree'); await make.click(); await p.waitForTimeout(150);
    const d = await t.db(), mine = d.athletes.find((a) => a.lastName === 'Person')?.id; say(!!mine && d.consents.some((c) => c.subjectAthleteId === mine && c.purpose === 'data_processing' && !c.withdrawnAt), 'then it is made, and the agreement is kept');
    say(!t.errs.length, `no errors in the browser ${t.errs}`); await t.c.close(); await sv.stop();
  };

  const phone = async () => {
    const sv = await serve(), { p, c, text } = await open(sv.url, 'en'); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload();
    const cdp = await c.newCDPSession(p), m = await cdp.send('Page.getAppManifest'), i = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map((x) => x.errorId);
    ok(!m.errors.length && !i.filter((x) => x !== 'in-incognito').length, `can be added to the home screen ${i}`);
    // a real push message, as functions/send-push writes it
    await cdp.send('ServiceWorker.enable'); let id; cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { id = e.registrations[0]?.registrationId ?? id; }); await cdp.send('ServiceWorker.disable'); await cdp.send('ServiceWorker.enable'); await p.waitForTimeout(200);
    const news = { web_push: 8030, notification: { title: 'New in the passport', body: 'Open Athlete 360° to see it.', navigate: `${sv.url}?n=1#/passport`, lang: 'en', dir: 'ltr', tag: 'results', app_badge: '2' } };
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(sv.url).origin, registrationId: id, data: JSON.stringify(news) }); await p.waitForTimeout(300);
    const n = await p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((x) => ({ t: x.title, d: x.data, i: x.icon })));
    ok(n.length === 1 && n[0].t === news.notification.title && n[0].d === news.notification.navigate && /icon-192/.test(n[0].i), 'a push message is shown and opens the right page');
    await sv.stop(); await p.reload(); await p.waitForTimeout(300);
    ok(/Salma Farid/.test(await text()), 'opens without a connection'); await c.close();
  };
  await Promise.all([everything('en'), everything('ar'), phone()]);
  console.log(fails ? `${fails} FAILED` : 'ALL PASS'); await b.close(); process.exit(fails ? 1 : 0);
})();
