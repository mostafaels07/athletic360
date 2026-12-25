// The invitation link from end to end in the preview: an academy shares a group link, a new parent and a
// member with a passport ask to join, the academy answers; then private links from an office and a clinician.
// Usage: node checks/invite.cjs [OUTDIR for phone screenshots]
const { chromium } = require('playwright');
const url = 'file://' + require('path').resolve(__dirname, '../dist/index.html');
const out = process.argv[2];
let bad = 0;
const ok = (name, yes) => { if (!yes) bad++; console.log(yes ? 'PASS' : 'FAIL', name); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => ok('no page error: ' + e.message, false));
  let shots = 0;
  const shot = async (n) => { if (out) await p.screenshot({ path: `${out}/${String(++shots).padStart(2, '0')}-${n}.png`, fullPage: true }); };
  const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('a360-platform-db-v6')));
  const at = async (hash) => { await p.goto(url + '#' + hash); await p.reload(); await p.waitForTimeout(150); };
  const out_ = () => p.evaluate(() => localStorage.setItem('a360-platform-session-v1', 'null'));
  const as = async (id, hash) => {
    await p.evaluate((i) => { const d = JSON.parse(localStorage.getItem('a360-platform-db-v6')); const m = d.memberships.find((x) => x.accountId === i && x.status === 'active'); localStorage.setItem('a360-platform-session-v1', JSON.stringify({ accountId: i, membershipId: m.id })); }, id);
    await at(hash);
  };
  const button = (t) => p.getByRole('button', { name: t, exact: true });
  const wa = async () => { const h = await p.locator('[data-whatsapp]').first().getAttribute('href'); return { h, text: decodeURIComponent(h.split('text=')[1]) }; };
  const codeSignIn = async (phone, name) => {
    await p.getByLabel('Mobile number').fill(phone); await p.getByRole('button', { name: /Send code/ }).click();
    await p.getByLabel('6-digit code').fill('123456'); await button('Verify and continue').click();
    if (name) { await p.getByLabel('Full name').fill(name); await button('Verify and continue').click(); }
    await p.waitForTimeout(150);
  };
  const passport = async (first, last, dob) => {
    await p.getByLabel('First name').fill(first); await p.getByLabel('Family name').fill(last); await p.getByLabel('Date of birth').fill(dob);
    await button('Continue').click(); await p.locator('.chk input').check(); await button('Create passport').click(); await p.waitForTimeout(150);
  };
  await p.goto(url);
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('a360-platform-lang', '"en"'); }); await p.reload(); await p.waitForTimeout(200);

  // The academy makes a link for everyone.
  await as('acc_hany', '/');
  ok('the overview says that names are waiting', await p.locator('[data-waiting-names]').count() === 1);
  await as('acc_hany', '/invites'); await shot('academy-invitations');
  await p.getByLabel('Who is it for?').selectOption(''); await button('Make the link').click();
  let m = await wa();
  const code = (await db()).inviteLinks.find((l) => !l.teamId && l.workspaceId === 'ws_academy').id;
  ok('WhatsApp opens without a number, so the sender picks the group', m.h.startsWith('https://wa.me/?text='));
  ok('the message ends with the link', m.text.endsWith('#/join/' + code) && m.text.includes('invites you to join'));
  await p.getByLabel('Message', { exact: true }).fill('Our own words'); m = await wa();
  ok('the message can be changed and keeps the link', m.text.startsWith('Our own words\n') && m.text.endsWith(code));

  // A new parent opens it.
  await out_(); await at('/join/' + code); await shot('link-before-sign-in');
  ok('the link says who invites, before signing in', await p.getByRole('heading', { name: /^Join / }).count() === 1);
  await codeSignIn('010 9999 1111', 'Heba Farouk');
  ok('a new parent lands on the invitation, not elsewhere', p.url().endsWith('/join/' + code)); await shot('choose-who');
  await button('For my child').click(); await passport('Adam', 'Farouk', '2014-05-05');
  ok('the new passport is already ticked', await p.locator('.chk.on').count() === 1); await shot('ready-to-ask');
  await button('Ask to join').click(); await p.waitForTimeout(150); await shot('waiting');
  ok('then it says that the academy will answer', await p.locator('[data-asked]').count() === 1);
  let d = await db(); const adam = d.athletes.find((a) => a.firstName === 'Adam');
  ok('asking does not join', d.joinRequests.some((j) => j.athleteId === adam.id && j.status === 'pending') && !d.affiliations.some((a) => a.athleteId === adam.id));
  const heba = d.accounts.find((a) => a.name === 'Heba Farouk').id;
  await at('/access'); await shot('parent-access'); ok('the parent sees the open request under who has access', await p.locator('[data-organisations]').getByText('waiting for their approval').count() === 1);

  // Someone with a passport is linked, not made twice.
  const before = d.athletes.length; await out_(); await at('/join/' + code); await codeSignIn('100 555 0125');
  await p.locator('.chk input').first().check(); await button('Ask to join').click(); await p.waitForTimeout(150); d = await db();
  ok('an existing passport is used again', d.athletes.length === before && d.joinRequests.some((j) => j.athleteId === 'ath_salma' && j.status === 'pending'));

  // The academy answers.
  await as('acc_hany', '/invites'); const list = p.locator('[data-waiting]'); await shot('academy-approves');
  ok('three names wait', await list.locator('.chk').count() === 3);
  await list.locator('.chk', { hasText: 'Adam' }).locator('input').check(); await p.getByLabel('Put them in').selectOption({ index: 1 }); await list.getByRole('button', { name: /^Approve/ }).click(); await p.waitForTimeout(150);
  await list.locator('.chk', { hasText: 'Salma' }).locator('input').check(); await list.getByRole('button', { name: 'Do not approve' }).click(); await p.waitForTimeout(150); d = await db();
  ok('one is in, with a team; the other is not', d.affiliations.some((a) => a.athleteId === adam.id && a.status === 'accepted' && a.teamId) && !d.affiliations.some((a) => a.athleteId === 'ath_salma' && a.workspaceId === 'ws_academy' && a.status === 'accepted'));
  ok('approving opens no results', !d.grants.some((g) => g.athleteId === adam.id));
  ok('the parent is told', d.notifications.some((n) => n.accountId === heba && /approved Adam/.test(n.text)));

  // The family leaves.
  await as(heba, '/access'); await button('Leave').click(); await button('Leave now').click(); await p.waitForTimeout(150); d = await db();
  ok('the family can leave', d.affiliations.find((a) => a.athleteId === adam.id).status === 'ended');

  // Stop the link.
  await as('acc_hany', '/invites'); await p.getByLabel('Who is it for?').selectOption(''); await button('Stop this link').click(); await button('Stop it now').click(); await p.waitForTimeout(100);
  await out_(); await at('/join/' + code); ok('a stopped link says so', await p.locator('[data-link=closed]').count() === 1); await shot('stopped-link');
  await at('/join/nonsense'); ok('a wrong link says so', await p.locator('[data-link=closed]').count() === 1);

  // A private link from the office.
  await as('acc_hany', '/invites'); const form = p.locator('[data-person-link]');
  await form.getByLabel('Name').fill('Omar'); await form.getByLabel(/^Mobile/).fill('0100 777 8888'); await button('Make the private link').click(); await shot('private-link-ready');
  const mine = p.locator('[data-person-ready]'); const h = await mine.locator('[data-whatsapp]').getAttribute('href');
  ok('WhatsApp opens on that number', h.startsWith('https://wa.me/201007778888?text='));
  const priv = decodeURIComponent(h).split('/join/')[1];
  await as('acc_mona', '/join/' + priv); ok('another person cannot answer it', await p.locator('[data-link=other]').count() === 1 && await button('Accept').count() === 0);
  await out_(); await at('/join/' + priv); ok('it names the last two digits only', /ending in 88/.test(await p.innerText('.auth')) && !/7778888/.test(await p.innerText('.auth')));
  await codeSignIn('01007778888', 'Omar Adel'); await button('For my child').click(); await passport('Nour', 'Adel', '2013-03-03'); await button('Accept').click(); await p.waitForTimeout(150); await shot('accepted'); d = await db();
  ok('the right person accepts and is in at once', d.affiliations.some((a) => a.workspaceId === 'ws_academy' && a.status === 'accepted' && d.athletes.find((x) => x.id === a.athleteId)?.firstName === 'Nour'));
  await at('/join/' + priv); ok('it works once', await p.locator('[data-link=closed]').count() === 1);

  // A clinician.
  await as('acc_tarek', '/invite'); await p.locator('[data-person-link]').getByLabel(/^Mobile/).fill('0100 777 8888'); await button('Make the private link').click();
  const clinic = decodeURIComponent(await p.locator('[data-whatsapp]').getAttribute('href')).split('/join/')[1];
  const omar = d.accounts.find((a) => a.name === 'Omar Adel').id;
  await as(omar, '/'); ok('it also shows on the home page', await p.locator(`[data-open-link="${clinic}"]`).count() === 1);
  await p.locator(`[data-open-link="${clinic}"]`).click(); await p.waitForTimeout(150); await shot('clinic-link'); await p.locator('.chk input').first().check(); await button('Accept').click(); await p.waitForTimeout(150); d = await db();
  const g = d.grants.find((x) => x.approvedBy === omar);
  ok('the clinician may write a treatment file, and gets no earlier results', g?.actions.join() === 'read,write_episode' && !g.itemIds.length && !!g.expiry);

  // A coach who is also a parent, and the lab.
  await as('acc_hany', '/invites'); await p.getByLabel('Who is it for?').selectOption(''); await button('Make the link').click(); const again = (await db()).inviteLinks.slice(-1)[0].id;
  await as('acc_maya', '/join/' + again); await shot('coach-opens-it'); await button('My child').click(); await p.waitForTimeout(150);
  ok('someone with a work role gets their own space', await p.locator('[data-join=group]').count() === 1);
  await as('acc_nadia', '/people'); ok('the lab sees whose names wait', await p.locator('[data-names-waiting]').count() === 1);
  await p.locator('[data-names-waiting] a').first().click(); await p.waitForTimeout(150); await shot('lab'); ok('and can approve there', await p.locator('[data-waiting]').count() === 1 && await p.locator('[data-group-link]').count() === 1);
  // Paste a link.
  await as(omar, '/onboard'); await p.getByLabel(/Invitation link/).fill('https://example.org/platform/#/join/' + again); await button('Open the invitation').click(); await p.waitForTimeout(150);
  ok('a pasted link opens', p.url().endsWith('/join/' + again));
  // Arabic, for the pictures.
  await p.evaluate(() => localStorage.setItem('a360-platform-lang', '"ar"')); await out_(); await at('/join/' + again); await shot('ar-link'); await as('acc_hany', '/invites'); await shot('ar-academy');
  await b.close();
  console.log(bad ? `${bad} failed` : 'All good');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 900)); process.exit(1); });
