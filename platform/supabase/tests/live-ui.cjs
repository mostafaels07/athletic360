// LOCAL TESTS ONLY. Drives the real platform build in "live" mode against a local Postgres served by PostgREST
// (the same API Supabase uses), signed in as demo personas. Run by live.sh: node live-ui.cjs DB PGRST_PORT SEND_PUSH_PORT
const crypto = require('crypto'), http = require('http'), path = require('path'), { execFileSync, spawn } = require('child_process');
const [DB, PGRST, PUSH] = process.argv.slice(2);

// A made-up phone: its keys, the messages that reach it, and how it reads them (RFC 8291, written apart from webpush.ts).
const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); const auth = crypto.randomBytes(16), received = [];
const phone = { endpoint: 'https://fcm.googleapis.com/fcm/send/test-phone', keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') } };
const read = (m) => {
  const ours = m.subarray(21, 21 + m[20]), sealed = m.subarray(21 + m[20]), hkdf = (from, salt, info, n) => Buffer.from(crypto.hkdfSync('sha256', from, salt, info, n));
  const start = hkdf(ecdh.computeSecret(ours), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), ours]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm', hkdf(start, m.subarray(0, 16), 'Content-Encoding: aes128gcm\0', 16), hkdf(start, m.subarray(0, 16), 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(sealed.subarray(-16)); const t = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
  return JSON.parse(t.subarray(0, t.lastIndexOf(2)));
};

(async () => {
  const { base, sql, errors, as: signIn, settle, text, jwt, stop } = await require('./live-server.cjs')(DB, PGRST, (req, res) => {
    const f = req.url.match(/^\/functions\/v1\/(.+)$/)?.[1];
    if (f === 'send-push') req.pipe(http.request({ host: 'localhost', port: PUSH, path: '/', method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }));
    else if (f) { res.writeHead(503); res.end('{}'); } // WhatsApp is not connected
    else if (req.url === '/phone') { const parts = []; req.on('data', (d) => parts.push(d)).on('end', () => { received.push(read(Buffer.concat(parts)).notification); res.writeHead(201); res.end(); }); } else return false;
    return true;
  });
  let pass = 0, fail = 0; const t = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra && !ok ? '  [' + extra + ']' : '')); };
  const as = async (account, membership, options) => { const x = await signIn(account, membership, options); await x.p.goto(base); await settle(x.p); return x; };
  const keys = Object.fromEntries(execFileSync('node', [path.join(__dirname, '../scripts/make-push-keys.mjs')]).toString().trim().split('\n').map((l) => l.split(/=(.*)/)));
  const sender = spawn(process.env.DENO || 'deno', ['run', '--allow-net', '--allow-env', path.join(__dirname, 'send-push-server.ts')], { stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ...keys, DENO_NO_UPDATE_CHECK: '1', VAPID_SUBJECT: 'https://example.org', APP_URL: base, PHONE: `${base}phone`, SUPABASE_URL: base.slice(0, -1), SUPABASE_ANON_KEY: jwt({ role: 'anon' }), SUPABASE_SERVICE_ROLE_KEY: jwt({ role: 'service_role' }), DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${PUSH}` } });

  // Salma: her passport and the 2-page report come from the database.
  let { p, ctx } = await as('acc_salma', 'm1');
  t('live: Salma is signed in from the database', /Salma/.test(await text(p)));
  await p.goto(base + '#/report/ath_salma'); await p.waitForTimeout(500);
  const rows = await p.evaluate(() => ({ a: [...document.querySelectorAll('.rp1 tr[data-k]')].map((r) => r.dataset.k + r.dataset.ch).join(), b: [...document.querySelectorAll('.rp2 tr[data-k]')].map((r) => r.dataset.k + r.dataset.ch).join() }));
  t('live: report has both pages and they agree', rows.a.length > 0 && rows.a === rows.b, JSON.stringify(rows));
  t('live: the private clinical note is not sent to Salma at all', !(await p.evaluate(() => document.body.innerText)).includes('Week 6 note') && sql("select count(*) from records where id='r_s_n1'") === '1');
  // Approve Maya's request through the screens.
  await p.goto(base + '#/inbox'); await p.waitForTimeout(800);
  await p.getByRole('button', { name: 'Approve' }).first().click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Confirm' }).click(); await p.waitForTimeout(1800);
  t('live: Salma approves the coach request in the app; the database grant is active', sql("select status from grants where id='g_c1'") === 'active', sql("select status from grants where id='g_c1'"));
  await ctx.close();

  // Maya sees exactly what was approved.
  ({ p, ctx } = await as('acc_maya', 'm4'));
  await p.goto(base + '#/athlete/ath_salma'); await p.waitForTimeout(1200);
  const seen = await p.evaluate(() => document.body.innerText);
  t('live: coach sees the approved test T9', /T9/.test(seen));
  t('live: coach does not see unshared tests (T5)', !/\bT5\b/.test(seen));
  await ctx.close();

  // Reception: no passports reach the browser.
  ({ p, ctx } = await as('acc_dina', 'm11'));
  const recCount = await p.evaluate(async () => { const r = await fetch('/rest/v1/records?select=id', { headers: { apikey: window.A360_CONFIG.supabaseAnonKey, Authorization: 'Bearer ' + JSON.parse(localStorage.getItem('a360-auth')).access_token } }); return (await r.json()).length; });
  t('live: reception gets zero records from the API', recCount === 0, String(recCount));
  await ctx.close();

  // Lab: import through the screen, then publish.
  ({ p, ctx } = await as('acc_ahmed', 'm16'));
  await p.goto(base + '#/import'); await p.waitForTimeout(800);
  await p.locator('button', { hasText: 'Use a sample file' }).click(); await p.waitForTimeout(300);
  await p.locator('button', { hasText: /^Import/ }).click(); await p.waitForTimeout(1500);
  t('live: lab import creates a private draft in the database', sql("select count(*) from records where athlete_id='ath_salma' and visibility='private' and type='test_result'") === '1');
  t('live: unknown codes are reported, not guessed', /skipped/.test(await text(p)));
  await p.goto(base + '#/results'); await p.waitForTimeout(500);
  await p.locator('.li', { hasText: 'Salma' }).locator('button', { hasText: 'Review' }).first().click();
  await p.locator('.modal button', { hasText: 'Publish and tell Salma' }).click(); await p.waitForSelector('[data-told="waiting"]', { timeout: 8000 });
  t('live: publishing queues one WhatsApp message; with no sender connected the screen says it is waiting', sql("select count(*) from whatsapp_messages where athlete_id='ath_salma' and status='queued'") === '1');
  await ctx.close();

  // Schedule: head office puts the tester in charge of one location; the tester blocks a time there.
  ({ p, ctx } = await as('acc_khaled', 'm19'));
  const see = async (r) => { await p.goto(base + '#' + r); await p.waitForTimeout(900); return text(p); };
  t('live: lab reception sees every account with its phone number', /Mona Adel\s+\+20\s?122\s?555\s?0131/.test(await see('/people/accounts')));
  const page = await see('/athlete/ath_salma');
  t('live: and an athlete with the private notes, nothing to request', /Initial assessment notes/.test(page) && !/Request access/i.test(page));
  await see('/share/ath_omar'); await p.locator('main button.li', { hasText: 'Dr. Tarek Nabil' }).click();
  const next = (n) => p.locator('main').getByRole('button', { name: n }).click();
  await next('Next'); await p.locator('main .chk input').first().check(); await next('Next'); await next('Preview'); await next('Give access now'); await p.waitForTimeout(1500);
  t('live: and gives access that starts at once', sql("select count(*) from grants where athlete_id = 'ath_omar' and recipient_account_id = 'acc_tarek' and status = 'active' and approved_by = 'acc_khaled'") === '1');
  await ctx.close();

  ({ p, ctx } = await as('acc_nadia', 'm17'));
  await p.goto(base + '#/team'); await p.locator('[data-person="acc_ahmed"] label', { hasText: 'Sheikh Zayed' }).click(); await p.waitForTimeout(1200);
  t('live: head office puts someone in charge of a location', sql("select count(*) from schedule_managers where account_id='acc_ahmed' and location_id='loc_zayed'") === '1');
  await ctx.close();
  ({ p, ctx } = await as('acc_ahmed', 'm16'));
  await p.goto(base + '#/schedule'); await p.waitForTimeout(400);
  t('live: the schedule page shows who is in charge', /You run this schedule/.test(await text(p)) && /Ahmed Zaki/.test(await text(p)));
  await p.locator('button', { hasText: 'Block time' }).click(); await p.locator('.modal .btn.pri').click(); await p.waitForTimeout(1200);
  t('live: blocking a day reaches the database', sql("select count(*) from schedule_blocks where location_id='loc_zayed' and created_by='acc_ahmed'") === '1');
  await p.locator('button', { hasText: 'Opening hours' }).click(); await p.locator('.modal label', { hasText: 'Sunday' }).locator('input').check(); await p.locator('.modal .btn.pri').click(); await p.waitForTimeout(1500);
  t('live: new opening hours make slots', Number(sql("select count(*) from slots where location_id='loc_zayed' and extract(dow from start at time zone 'Africa/Cairo')=0")) > 3);
  await ctx.close();

  // Arabic, as a guardian.
  ({ p, ctx } = await as('acc_mona', 'm2', { lang: 'ar' }));
  t('live: Arabic guardian view loads', (await p.evaluate(() => document.documentElement.dir)) === 'rtl' && /يوسف|ليلى/.test(await text(p)));
  await ctx.close();

  // Notifications: from the tap, through the real sender, to what the phone can read.
  const config = { vapidPublicKey: keys.VAPID_PUBLIC_KEY };
  const withPhone = async (ctx) => {
    await ctx.grantPermissions(['notifications'], { origin: base.slice(0, -1) });
    await ctx.addInitScript(([phone, key]) => { // the browser's own push service cannot be reached from a test
      let on = false; const address = { ...phone, toJSON: () => phone, unsubscribe: async () => { on = false; return true; } };
      PushManager.prototype.getSubscription = async () => (on ? address : null);
      PushManager.prototype.subscribe = async (o) => { if (o.applicationServerKey !== key || !o.userVisibleOnly) throw new Error('wrong key'); on = true; return address; };
    }, [phone, keys.VAPID_PUBLIC_KEY]);
  };
  const mona = await as('acc_mona', 'm2', { config, before: withPhone });
  await mona.p.goto(base + '#/account'); await mona.p.getByRole('button', { name: 'Turn on' }).click(); await mona.p.waitForSelector('[data-phone=on]');
  t('live: one tap puts this phone on the list', sql("select account_id || lang from push_subscriptions") === 'acc_monaen');
  sql(`insert into records(label, athlete_id, type, title, author_account_id, workspace_id, visibility, date, source, "values")
       select 'T8', athlete_id, type, title, 'acc_ahmed', 'ws_lab', 'private', current_date, 'lab', "values" from records where athlete_id = 'ath_youssef' and type = 'test_result' limit 1`);
  ({ p, ctx } = await as('acc_ahmed', 'm16', { config }));
  await p.goto(base + '#/results'); await p.locator('.li', { hasText: 'Youssef' }).locator('button', { hasText: 'Review' }).first().click();
  await p.locator('.modal .btn.pri').click(); for (let i = 0; i < 40 && !received.length; i++) await p.waitForTimeout(250);
  const news = received[0] ?? {};
  t('live: the parent\'s phone gets it, unlocked only by that phone, with no name or result', received.length === 1 && news.title === 'New in the passport' && news.navigate.startsWith(`${base}?n=`) && news.navigate.endsWith('#/report/ath_youssef') && !/Youssef|T8/.test(news.title + news.body), JSON.stringify(received));
  t('live: the number on the icon is the number of unread notifications', news.app_badge === sql("select count(*) from notifications where account_id = 'acc_mona' and not read"), news.app_badge);
  t('live: each notification is sent once', sql("select count(*) from notifications where account_id = 'acc_mona' and link = '/report/ath_youssef' and pushed_at is not null and push_tries = 1") === '1');
  await ctx.close();

  // Report a problem; head office takes it down. Block someone. Ask for a testing day.
  ({ p, ctx } = await as('acc_salma', 'm1'));
  await p.goto(base + '#/record/r_s_s3'); await p.getByRole('button', { name: 'Report a problem' }).click(); await p.locator('.modal .chk').first().click(); await p.locator('.modal textarea').fill('Not my knee');
  await p.getByRole('button', { name: 'Send report' }).click(); await p.getByText('Sent. We tell you').waitFor();
  t('live: a report reaches the database', sql("select reason || note from content_reports where target_id = 'r_s_s3' and closed_at is null") === 'wrongNot my knee');
  await ctx.close();
  ({ p, ctx } = await as('acc_nadia', 'm17'));
  await p.goto(base + '#/team'); await p.locator('[data-reports] button', { hasText: 'Take it down' }).click(); await p.locator('.modal button', { hasText: 'Take it down' }).click(); await settle(p);
  t('live: head office takes it down and the person who reported it is told', sql("select count(*) from records where id = 'r_s_s3'") === '0' && sql("select count(*) from notifications where account_id = 'acc_salma' and text like '%item was removed%'") === '1' && !await p.locator('[data-reports]').count());
  await p.goto(base + '#/delete-account'); await p.locator('[data-plan]').waitFor();
  t('live: the only person in head office has to hand over first', /only person in head office/.test(await text(p)) && !await p.locator('[data-plan] input').count());
  await ctx.close();
  await mona.p.goto(base + '#/inbox'); await mona.p.getByRole('button', { name: 'Report a problem' }).first().click(); await mona.p.locator('.modal .btn.danger').click(); await settle(mona.p);
  t('live: a blocked person disappears from the inbox', sql("select blocked_account_id from account_blocks where account_id = 'acc_mona'") === 'acc_rania' && !/Rania/.test(await mona.p.locator('main').innerText()));
  ({ p, ctx } = await as('acc_rania', 'm9'));
  await p.goto(base + '#/days'); await p.getByRole('button', { name: 'Request a new testing day' }).click(); await p.locator('.modal textarea').fill('March, 40 pupils'); await p.getByRole('button', { name: 'Send request' }).click(); await settle(p);
  t('live: a request for a testing day reaches head office', sql("select count(*) from notifications where account_id = 'acc_nadia' and text like '%March, 40 pupils%'") === '1');
  await ctx.close();

  // Consent: the coordinator invites, the parent reads and agrees, and leaves again; storing results can be stopped.
  const code = (c) => sql(`select e.status || ' ' || e.consent_version || ' ' || l.athlete_id from enrollments e join identity_links l on l.enrollment_id = e.id where e.participant_code = '${c}'`);
  await mona.p.goto(base + '#/inbox'); const study = mona.p.locator('[data-study-invite]'); const about = await study.innerText();
  t('live: a parent reads what the study is, its risks and who approved it', /Eastern Sports University/.test(about) && /Risks and discomfort\s+Tired/i.test(about) && /2026-114/.test(about) && await study.locator('.btn.pri').isDisabled(), about);
  await study.locator('.chk').click(); await study.locator('.btn.pri').click(); await settle(mona.p);
  t('live: agreeing gives the child a code', code('P-015') === 'enrolled 1.2 ath_laila' && !await study.count(), code('P-015'));
  ({ p, ctx } = await as('acc_aya', 'm13')); await p.goto(base + '#/participants'); await settle(p);
  t('live: the researcher sees the code and no name', /P-015/.test(await text(p)) && !/Laila/.test(await text(p)));
  await ctx.close();
  ({ p, ctx } = await as('acc_hesham', 'm15'));
  await p.goto(base + '#/'); await p.getByRole('button', { name: 'Write' }).click(); await p.locator('.modal textarea').first().fill('How children grow and jump'); await p.locator('.modal .btn.pri').click(); await p.getByText('already agreed').waitFor();
  errors.splice(errors.findIndex((e) => /403.*save_study_info/.test(e)), 1); // refused on purpose
  await p.locator('.modal input').fill('1.3'); await p.locator('.modal .btn.pri').click(); await settle(p);
  t('live: a changed text needs a new version', sql("select protocol_version || (info #>> '{en,purpose}') from studies") === '1.3How children grow and jump');
  await p.goto(base + '#/participants'); await p.locator('input[dir=ltr]').fill('+20 111 555 0140'); await p.getByRole('button', { name: 'Send invitation' }).click(); await settle(p);
  t('live: an invitation to a study reaches the person', sql("select count(*) from notifications where account_id = 'acc_omar' and link = '/inbox' and text like '%take part in a study%'") === '1');
  await ctx.close();
  await mona.p.evaluate(() => { location.hash = '#/'; }); await mona.p.locator('select[aria-label="Whose passport"]').selectOption({ label: 'Laila Adel' }); await settle(mona.p);
  await mona.p.goto(base + '#/consents'); await mona.p.getByRole('button', { name: 'Leave' }).click(); await mona.p.locator('.modal .btn.pri').click(); await settle(mona.p);
  t('live: and she can leave again', code('P-015') === 'withdrawn 1.2 ath_laila', code('P-015'));
  await mona.p.locator('main .card', { hasText: 'Storing and processing' }).getByRole('button', { name: 'Off' }).click(); await mona.p.locator('.modal .btn.pri').click(); await settle(mona.p);
  t('live: storing results is stopped after one more question', sql("select withdrawn_at is not null from consents where subject_athlete_id = 'ath_laila' and purpose = 'data_processing'") === 't');
  await mona.p.goto(base + '#/onboard'); await mona.p.locator('main .btn.pri').click(); await mona.p.locator('main input.in').nth(0).fill('Nour'); await mona.p.locator('main input.in').nth(1).fill('Adel'); await mona.p.locator('input[type=date]').fill('2016-05-04'); await mona.p.locator('main .btn.pri').click();
  const create = mona.p.locator('main .btn.pri'), locked = await create.isDisabled(); await mona.p.locator('main .chk').click(); await create.click(); await settle(mona.p); const nour = sql("select id from athletes where first_name = 'Nour'");
  t('live: a passport is made after the tick, and the agreement is kept', locked && sql(`select purpose || given_by from consents where subject_athlete_id = '${nour}'`) === 'data_processingacc_mona', nour);

  // Invitation link: the academy makes it, a parent asks, the academy approves, and the parent leaves again. The link answers before sign-in.
  ({ p, ctx } = await as('acc_hany', 'm7'));
  await p.goto(base + '#/invites'); await p.getByLabel('Who is it for?').selectOption(''); await p.getByRole('button', { name: 'Make the link' }).click(); await p.locator('[data-whatsapp]').first().waitFor(); await settle(p);
  const link = sql("select id from invite_links where team_id is null and workspace_id = 'ws_academy'"), sent = decodeURIComponent(await p.locator('[data-whatsapp]').first().getAttribute('href'));
  t('live: the academy makes a group link and WhatsApp gets it with a message', /^g[0-9a-f]{20}$/.test(link) && sent.startsWith('https://wa.me/?text=') && sent.endsWith('#/join/' + link), sent);
  const guest = await mona.ctx.browser().newContext(); await guest.addInitScript((c) => { window.A360_CONFIG = c; }, { supabaseUrl: base.slice(0, -1), supabaseAnonKey: jwt({ role: 'anon' }) }); const g = await guest.newPage(); await g.goto(base + '#/join/' + link); await g.getByRole('heading', { name: 'Join Delta Squash Academy' }).waitFor({ timeout: 8000 }).catch(() => {});
  t('live: anyone with the link sees who invites, before signing in', await g.locator('[data-link=open]').count() === 1 && !/Hany|Laila|Youssef/.test(await text(g)), await text(g));
  await g.goto(base + '#/join/nothing'); await g.locator('[data-link=closed]').waitFor({ timeout: 8000 }).catch(() => {}); t('live: a wrong link says so', await g.locator('[data-link=closed]').count() === 1); await guest.close();
  await mona.p.goto(base + '#/join/' + link); await settle(mona.p); await mona.p.locator('[data-join=group]').waitFor();
  t('live: a member is not asked again, and the sample request waits', /Already a member/.test(await text(mona.p)) && /Waiting/.test(await text(mona.p)));
  await mona.p.getByRole('button', { name: 'Take back' }).click(); await settle(mona.p); await mona.p.locator('.chk', { hasText: 'Laila' }).locator('input').check(); await mona.p.getByRole('button', { name: 'Ask to join' }).click(); await settle(mona.p); await mona.p.locator('[data-asked]').waitFor({ timeout: 8000 }).catch(() => {});
  t('live: she takes the request back and asks with the new link', sql(`select status from join_requests where link_id = '${link}' and athlete_id = 'ath_laila'`) === 'pending' && sql("select status from join_requests where id = 'jr1'") === 'withdrawn');
  await p.reload(); await settle(p); await p.locator('[data-waiting] .chk', { hasText: 'Laila' }).locator('input').check(); await p.getByRole('button', { name: /^Approve/ }).click(); await settle(p);
  t('live: the academy reads the name and approves it', sql("select status from affiliations where athlete_id = 'ath_laila' and workspace_id = 'ws_academy'") === 'accepted');
  const priv = async (name, number) => { await p.goto(base + '#/invites'); const f = p.locator('[data-person-link]'); await f.getByLabel('Name').fill(name); await f.getByLabel(/^Mobile/).fill(number); await f.getByRole('button').click(); await p.locator('[data-person-ready]').waitFor(); return decodeURIComponent(await p.locator('[data-person-ready] [data-whatsapp]').getAttribute('href')); };
  const to = await priv('Omar', '0111 555 0140'), one = to.split('/join/')[1]; await ctx.close();
  t('live: a private link opens WhatsApp on that number', to.startsWith('https://wa.me/201115550140?text='), to);
  await mona.p.goto(base + '#/join/' + one); await mona.p.locator('[data-link=other]').waitFor({ timeout: 8000 }).catch(() => {}); t('live: someone else cannot answer it', await mona.p.locator('[data-link=other]').count() === 1);
  ({ p, ctx } = await as('acc_omar', 'm3')); await p.locator(`[data-open-link="${one}"]`).click(); await p.locator('.chk input').first().check(); await p.getByRole('button', { name: 'Accept' }).click(); await p.locator('[data-answered=yes]').waitFor({ timeout: 8000 }).catch(() => {});
  t('live: the right person accepts and is in', sql("select status from affiliations where athlete_id = 'ath_omar' and workspace_id = 'ws_academy'") === 'accepted' && sql(`select status from invitations where id = '${one}'`) === 'accepted');
  await ctx.close();
  await mona.p.evaluate(() => { location.hash = '#/'; }); await settle(mona.p); await mona.p.locator('select[aria-label="Whose passport"]').selectOption({ label: 'Laila Adel' }); await settle(mona.p); await mona.p.goto(base + '#/access'); await mona.p.locator('[data-organisations] .li', { hasText: 'Delta' }).getByRole('button', { name: 'Leave' }).click(); await mona.p.getByRole('button', { name: 'Leave now' }).click(); await settle(mona.p);
  t('live: the parent takes her child out again', sql("select status from affiliations where athlete_id = 'ath_laila' and workspace_id = 'ws_academy'") === 'ended');
  // The coach has only a work role: the link gives them a space of their own.
  ({ p, ctx } = await as('acc_maya', 'm4')); await p.goto(base + '#/join/' + link); await p.locator('[data-own-space]').waitFor(); await p.getByRole('button', { name: 'My child' }).click(); await p.locator('[data-join=group]').waitFor({ timeout: 8000 }).catch(() => {});
  t('live: someone with a work role gets their own space and stays on the invitation', await p.locator('[data-join=group]').count() === 1 && sql("select count(*) from memberships where account_id = 'acc_maya' and role = 'guardian'") === '1');
  await ctx.close();

  // No connection: it says so, changes nothing, opens anyway, and comes back by itself.
  ({ p, ctx } = await as('acc_salma', 'm1')); const before = sql("select count(*) from grants where status = 'active'");
  await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await settle(p); await ctx.setOffline(true);
  await p.goto(base + '#/access'); await p.getByRole('button', { name: /Revoke|End/ }).first().click(); await p.waitForTimeout(200); if (await p.locator('.modal .btn.pri').count()) await p.locator('.modal .btn.pri').click();
  await p.getByText('Nothing was changed').waitFor({ timeout: 5000 }).catch(() => {});
  t('live: without a connection nothing is changed, and it says so', /Nothing was changed/.test(await text(p)) && sql("select count(*) from grants where status = 'active'") === before);
  await p.reload(); await p.locator('[data-offline]').waitFor({ timeout: 8000 }).catch(() => {});
  t('live: it opens without a connection', await p.locator('[data-offline]').count() === 1);
  await ctx.setOffline(false); await p.getByText('Salma').first().waitFor({ timeout: 8000 }).catch(() => {});
  t('live: and continues when the connection is back', /Salma/.test(await text(p)));
  await ctx.close();

  // Delete my account, on the phone that gets the notifications.
  const hers = sql(`select json_build_array('acc_mona', name, substr(phone, 4), auth_user_id, 'ath_youssef', 'ath_laila', '${nour}') from accounts where id = 'acc_mona'`).replace(/^\[|\]$/g, '').replace(/"/g, "'");
  await mona.p.goto(base + '#/delete-account'); await mona.p.locator('[data-plan] input').fill('delete'); await mona.p.locator('[data-plan] .btn.pri').last().click(); await mona.p.getByText('Your account is deleted').waitFor({ timeout: 8000 }).catch(() => {});
  t('live: deleted, and signed out on this phone', /your account is deleted/i.test(await text(mona.p)) && !await mona.p.evaluate(() => localStorage.getItem('a360-auth')));
  t('live: nothing about her or her children is left in any table, her sign-in included', sql(`select coalesce(test.traces(array[${hers}]::text[]), 'nothing')`) === 'nothing', sql(`select test.traces(array[${hers}]::text[])`));
  t('live: her phone is off the list', sql('select count(*) from push_subscriptions') === '0');
  await mona.ctx.close();
  ({ p, ctx } = await as('acc_salma', 'm1')); await p.goto(base + '#/passport'); await settle(p);
  t('live: everyone else carries on', /T9/.test(await text(p)));
  await ctx.close();

  console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no script errors');
  console.log(`${pass} passed, ${fail} failed`);
  sender.kill(); await stop();
  process.exit(fail || errors.length ? 1 : 0);
})();
