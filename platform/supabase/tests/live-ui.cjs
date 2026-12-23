// LOCAL TESTS ONLY. Drives the real platform build in "live" mode against a local Postgres
// served by PostgREST (the same API Supabase uses), signing in as demo personas with locally
// minted tokens. Usage: node supabase/tests/live-ui.cjs  (PostgREST on :3001, see README)
const { chromium } = require('playwright');
const http = require('http'); const crypto = require('crypto'); const fs = require('fs'); const path = require('path');
const { execSync } = require('child_process');
const SECRET = 'local-test-secret-local-test-secret-123';
const personas = require('./personas.json');
const html = fs.readFileSync(path.join(__dirname, '../../web/dist/index.html'), 'utf8');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => { const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64(claims); return `${h}.${p}.${crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`; };
const ANON = jwt({ role: 'anon', iss: 'local', exp: 4102444800 });
const sql = (q) => execSync(`psql -q -At -h /tmp/pg -p 5433 -U postgres -d live -c "${q.replace(/"/g, '\\"')}"`).toString().trim();

// Tiny stand-in for the Supabase gateway: /rest/v1 -> PostgREST.
const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/index.html')) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html); }
  const m = req.url.match(/^\/rest\/v1(\/.*)$/);
  if (!m) { res.writeHead(404); return res.end(); }
  const p = http.request({ host: 'localhost', port: 3001, path: m[1], method: req.method, headers: { ...req.headers, host: 'localhost:3001' } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  req.pipe(p);
});

(async () => {
  await new Promise((r) => server.listen(54321, r));
  const base = 'http://localhost:54321/';
  const b = await chromium.launch();
  let pass = 0, fail = 0; const t = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra && !ok ? '  [' + extra + ']' : '')); };
  const errors = [];
  async function as(account, membership, lang = 'en') {
    sql(`update accounts set active_membership_id = '${membership}' where id = '${account}'`);
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    const sub = personas[account];
    const token = jwt({ sub, role: 'authenticated', aud: 'authenticated', iss: 'local', exp: 4102444800 });
    await ctx.addInitScript(([anon, token, sub, lang]) => {
      window.A360_CONFIG = { supabaseUrl: 'http://localhost:54321', supabaseAnonKey: anon };
      localStorage.setItem('a360-auth', JSON.stringify({ access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: sub, aud: 'authenticated', role: 'authenticated' } }));
      localStorage.setItem('a360-platform-lang', JSON.stringify(lang));
    }, [ANON, token, sub, lang]);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(account + ': ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(account + ' console: ' + m.text()); });
    await p.goto(base); await p.waitForTimeout(1200);
    return { p, ctx };
  }
  const text = (p) => p.evaluate(() => document.body.innerText);

  // Salma: her passport and the 2-page report come from the database.
  let { p, ctx } = await as('acc_salma', 'm1');
  t('live: Salma is signed in from the database', /Salma/.test(await text(p)));
  await p.goto(base + '#/report/ath_salma'); await p.waitForTimeout(1200);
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
  const recCount = await p.evaluate(async () => { const r = await fetch('http://localhost:54321/rest/v1/records?select=id', { headers: { apikey: window.A360_CONFIG.supabaseAnonKey, Authorization: 'Bearer ' + JSON.parse(localStorage.getItem('a360-auth')).access_token } }); return (await r.json()).length; });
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
  ({ p, ctx } = await as('acc_mona', 'm2', 'ar'));
  t('live: Arabic guardian view loads', (await p.evaluate(() => document.documentElement.dir)) === 'rtl' && /يوسف|ليلى/.test(await text(p)));
  await ctx.close();

  console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no script errors');
  console.log(`${pass} passed, ${fail} failed`);
  await b.close(); server.close();
  process.exit(fail || errors.length ? 1 : 0);
})();
