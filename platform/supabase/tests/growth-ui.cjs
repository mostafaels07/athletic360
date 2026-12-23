// LOCAL TESTS ONLY. The app in live mode with thousands of made-up athletes, through PostgREST with
// db-max-rows = 1000 (Supabase's default). Setup: the same as live-ui.cjs, plus growth-seed.sql.
// Usage: node supabase/tests/growth-ui.cjs DB PGRST_PORT [page.html]   (PGHOST, PGPORT, PGUSER set)
const { chromium } = require('playwright');
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const [DB, PGRST, page = path.join(__dirname, '../../web/dist/index.html')] = process.argv.slice(2);
const SECRET = 'local-test-secret-local-test-secret-123', personas = require('./personas.json'), html = fs.readFileSync(page);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (c) => { const x = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(c)}`; return `${x}.${crypto.createHmac('sha256', SECRET).update(x).digest('base64url')}`; };
const sql = (q) => execFileSync('psql', ['-q', '-At', '-d', DB, '-c', q]).toString().trim();
let asked = [], bytes = 0;
const server = http.createServer((req, res) => {
  const m = req.url.match(/^\/rest\/v1(\/.*)$/);
  if (!m) { res.writeHead(req.url === '/' ? 200 : 404, { 'content-type': 'text/html' }); return res.end(req.url === '/' ? html : ''); }
  asked.push(m[1].split('?')[0]);
  req.pipe(http.request({ host: 'localhost', port: PGRST, path: m[1], method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.on('data', (d) => { bytes += d.length; }); r.pipe(res); }));
});
(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}/`, b = await chromium.launch();
  let fail = 0; const errors = [];
  const t = (name, ok, extra = '') => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}  [${extra}]`); };
  async function as(account, membership) {
    sql(`update accounts set active_membership_id = '${membership}' where id = '${account}'`);
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }), sub = personas[account];
    await ctx.addInitScript(([url, token, sub]) => {
      window.A360_CONFIG = { supabaseUrl: url, supabaseAnonKey: token };
      localStorage.setItem('a360-auth', JSON.stringify({ access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: sub, aud: 'authenticated', role: 'authenticated' } }));
      localStorage.setItem('a360-platform-lang', '"en"');
    }, [base.slice(0, -1), jwt({ sub, role: 'authenticated', aud: 'authenticated', exp: 4102444800 }), sub]);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    return { p, ctx };
  }
  const settle = async (p) => { let n = -1; while (n !== bytes) { n = bytes; await p.waitForTimeout(700); } };
  const text = (p) => p.evaluate(() => document.body.innerText);

  let { p, ctx } = await as('acc_ahmed', 'm16');
  let t0 = Date.now(); await p.goto(base + '#/results');
  await p.waitForFunction(() => /review and publish/i.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
  const ms = Date.now() - t0; await settle(p);
  t('the Publish screen opens', /review and publish/i.test(await text(p)), `${ms} ms, ${asked.length} requests, ${(bytes / 1e6).toFixed(2)} MB`);
  t('the newest athlete\'s new result is there', /Newest Athlete/.test(await text(p)));
  await p.goto(base + '#/athlete/ath_x7'); await settle(p);
  t('opening an athlete shows their old tests too', /T1\b/.test(await text(p)) && /T3\b/.test(await text(p)));

  await p.goto(base + '#/'); await settle(p);
  const rows = await p.locator('.li button').count();
  t('check-in lists every booking', rows >= 1500, `${rows}`);
  asked = []; bytes = 0; t0 = Date.now();
  await p.locator('.li button').first().click(); await settle(p);
  t('one check-in reads only what it changed', asked.length <= 6, `${asked.length} requests, ${(bytes / 1e6).toFixed(2)} MB: ${asked.join(' ')}`);
  t('and it shows as checked in', /checked in/i.test(await text(p)));
  asked = []; await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await settle(p);
  t('coming straight back to the app reads nothing', asked.length === 0, `${asked.length} requests`);

  // Someone registers and is tested while the page is open.
  sql(`insert into athletes(id,code,first_name,last_name,dob,sex,sports) values ('ath_walkin','A360-WALK','Walkin','Today','2000-01-01','F','{Squash}');
       insert into records(label,athlete_id,type,title,author_account_id,workspace_id,visibility,date,source,"values") values ('T1','ath_walkin','test_result','Lab test','acc_ahmed','ws_lab','private',current_date,'lab','[]')`);
  await p.goto(base + '#/results'); await p.waitForTimeout(400);
  await p.locator('.li', { hasText: 'Newest' }).locator('button').first().click();
  await p.locator('.modal button', { hasText: 'Publish' }).click(); await settle(p);
  t('publishing works', sql("select visibility from records where id='r_newest'") === 'published');
  t('an athlete registered meanwhile appears, with no blank screen', /Walkin Today/.test(await text(p)));
  await ctx.close();
  t('no script errors', !errors.length, [...new Set(errors)].join(' | ').slice(0, 200));
  console.log(fail ? `${fail} FAILED` : 'ALL PASS');
  await b.close(); server.close(); process.exit(fail ? 1 : 0);
})();
