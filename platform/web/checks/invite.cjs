// The invitation page from end to end in the preview, in both brands: a new parent goes from the number to the yes, somebody with
// a passport, private links, people who work there, an academy that changes its look, and the lab team adding an academy.
// Usage: node checks/invite.cjs [OUTDIR for phone screenshots]
const { chromium } = require('playwright');
const url = 'file://' + require('path').resolve(__dirname, '../dist/index.html');
const out = process.argv[2], KEY = 'a360-platform-db-v7', SESSION = 'a360-platform-session-v1';
let bad = 0;
const ok = (name, yes) => { if (!yes) bad++; console.log(yes ? 'PASS' : 'FAIL', name); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage(); p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => ok('no page error: ' + e.message, false));
  let shots = 0;
  const shot = async (n) => { if (!out) return; await p.waitForTimeout(700); await p.screenshot({ path: `${out}/${String(++shots).padStart(2, '0')}-${n}.png`, fullPage: true }); };
  const db = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  const at = async (hash) => { await p.goto(url + '#' + hash); await p.reload(); await p.waitForTimeout(150); };
  const leave = () => p.evaluate((k) => { localStorage.setItem(k, 'null'); localStorage.removeItem('a360-join'); }, SESSION);
  const as = async (id, hash) => {
    await p.evaluate(([i, k, s]) => { const m = JSON.parse(localStorage.getItem(k)).memberships.find((x) => x.accountId === i && x.status === 'active'); localStorage.setItem(s, JSON.stringify({ accountId: i, membershipId: m.id })); }, [id, KEY, SESSION]);
    await at(hash);
  };
  const button = (t) => p.getByRole('button', { name: t, exact: true });
  const stage = (x) => p.locator(`.wel[data-stage=${x}]`).waitFor({ timeout: 4000 }).then(() => true, () => false);
  const turn = async () => +(await p.locator('.wel .dial').getAttribute('data-turn'));
  const say = () => p.locator('.wel [role=alert]').innerText().catch(() => '');
  const go = () => p.locator('.wel .btn.pri').click();
  const number = async (n) => { await p.locator('input[name=tel]').fill(n); await go(); };
  const code = async () => { await p.locator('input[name=code]').fill('123456'); await p.waitForTimeout(150); };
  const person = async (first, last, [d, m, y], sex, mine) => {
    if (mine) await p.locator('.wel input[autocomplete=name]').fill(mine);
    await p.locator('.wel-two input').nth(0).fill(first); await p.locator('.wel-two input').nth(1).fill(last);
    for (const [n, v] of [d, m, y].entries()) await p.locator('.wel-birth input').nth(n).fill(v);
    await p.getByRole('radio', { name: sex }).click(); await p.locator('.wel-agree input').check();
  };
  await p.goto(url);
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('a360-platform-lang', '"en"'); }); await p.reload(); await p.waitForTimeout(200);

  // The academy shares one link.
  await as('acc_hany', '/'); ok('the overview says that names are waiting', await p.locator('[data-waiting-names]').count() === 1);
  await as('acc_hany', '/invites'); await p.locator('[data-brand-card] .dial img').waitFor(); await shot('academy-invitations');
  await p.getByLabel('Who is it for?').selectOption('');
  const wa = async () => { const h = await p.locator('[data-whatsapp]').first().getAttribute('href'); return { h, text: decodeURIComponent(h.split('text=')[1]) }; };
  let m = await wa(); const link = 'squashacademy';
  ok('WhatsApp opens without a number, so the sender picks the group', m.h.startsWith('https://wa.me/?text='));
  ok('the message ends with the link', m.text.endsWith('#/join/' + link) && m.text.includes('The Squash Academy'));
  await p.getByLabel('Message', { exact: true }).fill('Our own words'); m = await wa();
  ok('the message can be changed and keeps the link', m.text.startsWith('Our own words\n') && m.text.endsWith(link));
  await p.locator('[data-see-page]').click(); ok('the office can look at its page', await stage('look')); await shot('office-looks');

  // A new parent, from the link to the yes, without leaving the page.
  await leave(); await at('/join/' + link); ok('the page opens with their crest and their name, before signing in', await stage('number') && /^The Squash Academy/.test(await p.locator('.wel h1').innerText()) && (await p.locator('.dial .d-crest img').getAttribute('src')).startsWith('data:image/'));
  ok('the dial has their colour and stands at zero', await p.locator('.dial').evaluate((x) => x.style.getPropertyValue('--own')) === '#1034a6' && await turn() === 0); await shot('number');
  await number('010 123'); ok('half a number is refused in words', /whole mobile number/.test(await say()) && await stage('number'));
  await number('010 9999 1111'); ok('the number is a quarter turn', await stage('code') && await turn() === 90); await shot('code');
  await p.reload(); ok('a phone that closed the page comes back to the code', await stage('code') && /010 9999 1111/.test(await p.innerText('.wel')));
  await button('Change').click(); ok('the number can be changed', await stage('number')); await number('٠١٠٩٩٩٩١١١١'); await stage('code');
  await code(); let d = await db();
  ok('the code is half a turn, and makes no account yet', await stage('who') && await turn() === 180 && !d.accounts.some((a) => /99991111/.test(a.phone ?? '')));
  await go(); ok('an empty page says what is missing', /your own name/.test(await say())); await shot('missing');
  await person('Adam', 'Farouk', ['5', '5', '1994'], 'Boy', 'Heba Farouk'); await go(); ok('a parent cannot add an adult', /children of 4 to 17/.test(await say()));
  await p.locator('.wel-birth input').nth(2).fill('2014'); await shot('who'); await go();
  ok('one tap, three quarters of a turn: waiting for the academy', await stage('waiting') && await turn() === 270); await shot('waiting');
  d = await db(); const heba = d.accounts.find((a) => a.name === 'Heba Farouk'), adam = d.athletes.find((a) => a.firstName === 'Adam' && a.lastName === 'Farouk');
  ok('it made the account, the passport and the yes to keeping the data', heba.phone.replace(/\D/g, '') === '201099991111' && adam.sports.join() === 'squash' && d.consents.some((c) => c.subjectAthleteId === adam.id && c.givenBy === heba.id && c.purpose === 'data_processing'));
  ok('asking does not join', d.joinRequests.some((j) => j.athleteId === adam.id && j.status === 'pending') && !d.affiliations.some((a) => a.athleteId === adam.id));
  await button('Add another person').click(); await stage('who'); await person('Lina', 'Farouk', ['9', '9', '2016'], 'Girl'); await go(); await stage('waiting');
  ok('a second child comes to the same page', await p.locator('.wel-people > div').count() === 2); await p.locator('.wel-people > div', { hasText: 'Lina' }).getByRole('button', { name: 'Take back' }).click(); await p.waitForTimeout(150);
  ok('and the name can be taken back', (await db()).joinRequests.filter((j) => j.status === 'pending' && j.askedBy === heba.id).length === 1);
  await go(); await p.waitForTimeout(200); ok('the passport is open while they wait, and says so', await p.locator('[data-asked-card]').count() === 1); await shot('home-waiting');
  await at('/access'); ok('the parent sees the open request under who has access', await p.locator('[data-organisations]').getByText('waiting for their approval').count() === 1);

  // Someone with a passport is linked, not made twice.
  const before = d.athletes.length + 1; await leave(); await at('/join/' + link); await number('100 555 0125'); await code(); await stage('who'); await shot('has-a-passport'); await go(); ok('an existing passport asks with one tap', await stage('waiting'));
  d = await db(); ok('and is used again', d.athletes.length === before && d.joinRequests.some((j) => j.athleteId === 'ath_salma' && j.status === 'pending'));

  // The academy answers, and the same page shows it.
  await as('acc_hany', '/invites'); const list = p.locator('[data-waiting]'); await shot('academy-approves');
  ok('three names wait', await list.locator('.chk').count() === 3);
  await list.locator('.chk', { hasText: 'Adam' }).locator('input').check(); await p.getByLabel('Put them in').selectOption({ index: 1 }); await list.getByRole('button', { name: /^Approve/ }).click(); await p.waitForTimeout(150);
  await list.locator('.chk', { hasText: 'Salma' }).locator('input').check(); await list.getByRole('button', { name: 'Do not approve' }).click(); await p.waitForTimeout(150); d = await db();
  ok('one is in, with a team; the other is not', d.affiliations.some((a) => a.athleteId === adam.id && a.status === 'accepted' && a.teamId) && !d.affiliations.some((a) => a.athleteId === 'ath_salma' && a.workspaceId === 'ws_academy' && a.status === 'accepted'));
  ok('approving opens no results', !d.grants.some((g) => g.athleteId === adam.id));
  ok('the parent is told, and the news opens the page', d.notifications.some((n) => n.accountId === heba.id && /approved Adam/.test(n.text) && n.link === '/join/' + link));
  await as(heba.id, '/join/' + link); ok('there the circle is closed', await stage('accepted') && await turn() === 360); await shot('accepted');
  await as('acc_salma', '/join/' + link); ok('a no is said plainly', await stage('declined') && /did not say yes/.test(await p.innerText('.wel'))); await shot('not-approved');

  // The family leaves. Then the link is stopped.
  await as(heba.id, '/access'); await button('Leave').click(); await button('Leave now').click(); await p.waitForTimeout(150); d = await db();
  ok('the family can leave', d.affiliations.find((a) => a.athleteId === adam.id).status === 'ended');
  await as('acc_hany', '/invites'); await p.getByLabel('Who is it for?').selectOption(''); await button('Stop this link').click(); await button('Stop it now').click(); await p.waitForTimeout(100);
  await leave(); await at('/join/' + link); ok('a stopped link says so', await stage('closed') && /has ended/.test(await p.innerText('.wel'))); await shot('stopped-link');
  await at('/join/nonsense'); ok('a wrong link says so', await stage('closed') && /not right/.test(await p.innerText('.wel')));

  // A private link from the office.
  const priv = async () => { const h = await p.locator('[data-person-ready] [data-whatsapp]').getAttribute('href'); return [h, decodeURIComponent(h).split('/join/')[1]]; };
  await as('acc_hany', '/invites'); const form = p.locator('[data-person-link]');
  await form.getByLabel('Name').fill('Omar'); await form.getByLabel(/^Mobile/).fill('0100 777 8888'); await button('Make the private link').click(); await shot('private-link-ready');
  const [h, one] = await priv(); ok('WhatsApp opens on that number', h.startsWith('https://wa.me/201007778888?text='));
  await as('acc_mona', '/join/' + one); ok('another person cannot answer it', await stage('other') && await button('Accept').count() === 0);
  await leave(); await at('/join/' + one); await stage('number'); ok('it names the last two digits only', /ending in 88/.test(await p.innerText('.wel')) && !/7778888/.test(await p.innerText('.wel')));
  await number('010 9999 1111'); ok('another number gets no code', /ending in 88/.test(await say()) && await stage('number'));
  await number('01007778888'); await code(); await stage('who'); await person('Nour', 'Adel', ['3', '3', '2013'], 'Girl', 'Omar Adel'); await go(); ok('the right person accepts', await stage('accepted')); await shot('private-accepted'); d = await db();
  ok('and is in at once', d.affiliations.some((a) => a.workspaceId === 'ws_academy' && a.status === 'accepted' && d.athletes.find((x) => x.id === a.athleteId)?.firstName === 'Nour'));
  await leave(); await at('/join/' + one); ok('it works once', await stage('closed') && /Already answered/.test(await p.innerText('.wel')));

  // A clinician.
  await as('acc_tarek', '/invite'); await p.locator('[data-person-link]').getByLabel(/^Mobile/).fill('0100 777 8888'); await button('Make the private link').click(); const [, clinic] = await priv();
  const omar = d.accounts.find((a) => a.name === 'Omar Adel').id;
  await as(omar, '/'); ok('it also shows on the home page', await p.locator(`[data-open-link="${clinic}"]`).count() === 1);
  await p.locator(`[data-open-link="${clinic}"]`).click(); await stage('who'); await shot('clinic-link'); await go(); await stage('accepted'); d = await db();
  const g = d.grants.find((x) => x.approvedBy === omar);
  ok('the clinician may write a treatment file, and gets no earlier results', g?.actions.join() === 'read,write_episode' && !g.itemIds.length && !!g.expiry);

  // People who work there: a coach.
  await as('acc_hany', '/staff'); await form.getByLabel('Name').fill('Nour'); await form.getByLabel(/^Mobile/).fill('0100 333 4444'); await form.getByLabel('Role').selectOption('coach'); await button('Make the private link').click(); await shot('staff-link-ready'); const [, work] = await priv();
  await leave(); await at('/join/' + work); ok('a coach sees what they are asked to do', await stage('number') && /on the team[^]*Coach/.test(await p.innerText('.wel'))); await shot('staff-number');
  await number('0100 333 4444'); await code(); await stage('staff'); await go(); ok('the coach has to give a name', /your name/.test(await say()));
  await p.locator('.wel input[autocomplete=name]').fill('Nour Ali'); await shot('staff-answer'); await go(); ok('the coach is in', await stage('accepted')); d = await db(); const coach = d.accounts.find((a) => a.name === 'Nour Ali').id;
  ok('with that role, no space of their own, and no results', d.memberships.filter((x) => x.accountId === coach).map((x) => x.role + x.workspaceId).join() === 'coachws_academy' && !d.grants.some((x) => x.recipientAccountId === coach));
  await go(); await p.waitForTimeout(150); ok('and starts at the roster', await p.getByRole('heading', { level: 1 }).count() === 1 && !/join/.test(p.url()));

  // The academy changes its look.
  const logo = async (c) => Buffer.from((await p.evaluate((c) => { const k = document.createElement('canvas'); k.width = k.height = 300; const x = k.getContext('2d'); x.fillStyle = c; x.beginPath(); x.arc(150, 150, 90, 0, 7); x.fill(); return k.toDataURL('image/png'); }, c)).split(',')[1], 'base64');
  await as('acc_hany', '/invites'); await p.locator('[data-brand-card] .dial img').waitFor(); await button('Logo and colour').click();
  await p.locator('[data-logo-file]').setInputFiles({ name: 'logo.txt', mimeType: 'text/plain', buffer: Buffer.from('not a picture') }); ok('a file that is no picture is refused in words', await p.locator('[data-brand-fields] [role=alert]').waitFor().then(() => true, () => false));
  await p.locator('[data-logo-file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await logo('#8a1538') }); await p.waitForTimeout(400); await shot('new-look'); await button('Save').click(); await p.waitForTimeout(200); d = await db();
  const look = d.brands.find((x) => x.workspaceId === 'ws_academy'); ok('the colour comes from the logo', look.colour === '#8a1538' && look.logo.length < 20000);
  await p.getByLabel('Who is it for?').selectOption(''); await button('Make the link').click(); const again = (await db()).inviteLinks.slice(-1)[0].id;
  await leave(); await at('/join/' + again); await stage('number'); ok('the next visitor sees the new look', await p.locator('.dial').evaluate((x) => x.style.getPropertyValue('--own')) === '#8a1538');
  await as('acc_maya', '/join/' + again); ok('a coach who is also a parent can join from here', await stage('who')); await person('Lina', 'Samir', ['1', '2', '2017'], 'Girl'); await go(); await stage('waiting'); d = await db();
  ok('from a space of their own', d.memberships.some((x) => x.accountId === 'acc_maya' && x.role === 'guardian'));
  await as('acc_mona', '/invites'); ok('a parent has no such page', await p.locator('[data-brand-card]').count() === 0);

  // The lab team.
  await as('acc_nadia', '/people'); ok('the lab sees whose names wait', await p.locator('[data-names-waiting]').count() === 1);
  await p.locator('[data-names-waiting] a').first().click(); await p.waitForTimeout(150); await shot('lab'); ok('and can approve there', await p.locator('[data-waiting]').count() === 1 && await p.locator('[data-group-link]').count() === 1);
  await at('/people/organisations'); await p.locator('[data-add-org]').click(); const f = p.locator('[data-org-form]'), names = f.locator('input.in'), add = button('Add and make their link');
  await names.nth(0).fill('The Squash Academy'); ok('an academy that is here is not added twice', /already here/.test(await f.locator('[role=alert]').innerText()) && await add.isDisabled());
  await names.nth(0).fill('Nile Squash School'); await names.nth(1).fill('مدرسة النيل للإسكواش'); await button('Squash').click(); await f.locator('[data-logo-file]').setInputFiles({ name: 'l.png', mimeType: 'image/png', buffer: await logo('#0b6b3a') }); await p.waitForTimeout(400);
  await names.nth(2).fill('Sara Adel'); ok('the lab cannot finish without the number of whoever runs it', await add.isDisabled()); await names.nth(3).fill('0100 555 9988'); await shot('lab-adds'); await add.click(); await p.locator('[data-org-added]').waitFor(); await shot('lab-added');
  const runs = decodeURIComponent(await p.locator('[data-org-added] [data-whatsapp]').getAttribute('href')); ok('their private link is ready for WhatsApp', runs.startsWith('https://wa.me/201005559988?text='));
  await leave(); await at('/join/' + runs.split('/join/')[1]); ok('it opens in the look of the new academy', await stage('number') && /^Nile Squash School is ready/.test(await p.locator('.wel h1').innerText()) && await p.locator('.dial').evaluate((x) => x.style.getPropertyValue('--own')) === '#0b6b3a'); await shot('administrator-opens');
  await number('0100 555 9988'); await code(); await stage('staff'); await p.locator('.wel input[autocomplete=name]').fill('Sara Adel'); await go(); await stage('accepted'); await at('/invites');
  ok('the administrator runs the new academy', await p.locator('[data-brand-card]').count() === 1 && await p.locator('[data-group-link]').count() === 1); d = await db(); const sara = d.accounts.find((a) => a.name === 'Sara Adel').id, org = d.workspaces.find((w) => w.name === 'Nile Squash School').id;
  await as('acc_nadia', '/people/organisations/' + org); await p.locator('[data-staff]').getByRole('button', { name: 'End access' }).click(); await p.getByRole('dialog').getByRole('button', { name: 'End access' }).click(); await p.waitForTimeout(150); d = await db();
  ok('the lab can end a wrong administrator', d.memberships.find((x) => x.accountId === sara).status === 'ended');

  // Paste a link. Then Arabic, for the pictures.
  await as(omar, '/onboard'); await p.getByLabel(/Invitation link/).fill('https://example.org/platform/#/join/' + again); await button('Open the invitation').click(); ok('a pasted link opens', await stage('accepted') && p.url().endsWith('/join/' + again));
  await p.evaluate(() => localStorage.setItem('a360-platform-lang', '"ar"')); await leave(); await at('/join/' + again); ok('in Arabic too', /^أكاديمية الإسكواش مستنياك/.test(await p.locator('.wel h1').innerText())); await shot('ar-number'); await as('acc_hany', '/invites'); await shot('ar-academy');
  await b.close();
  console.log(bad ? `${bad} failed` : 'All good');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 900)); process.exit(1); });
