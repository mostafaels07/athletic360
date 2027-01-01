// LOCAL TESTS ONLY. What live-ui.cjs and growth-ui.cjs share: the built app served like a real site, a stand-in for
// the Supabase gateway in front of PostgREST, and signing in as a demo persona with a locally minted token.
const { chromium } = require('playwright');
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const SECRET = 'local-test-secret-local-test-secret-123', dist = path.resolve(__dirname, '../../web/dist'), personas = require('./personas.json');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const hmac = (x) => crypto.createHmac('sha256', SECRET).update(x).digest('base64url');
const jwt = (c) => { const x = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: 4102444800, ...c })}`; return `${x}.${hmac(x)}`; };
const who = (auth = '') => { const [h, c, s] = auth.replace(/^Bearer /i, '').split('.'); return s && hmac(`${h}.${c}`) === s ? JSON.parse(Buffer.from(c, 'base64url')) : null; };

/** `extra(req, res)` may answer a request itself (true). `asked` and `bytes` count what goes through PostgREST. */
module.exports = async function live(db, pgrst, extra = () => false) {
  const sql = (q) => execFileSync('psql', ['-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db, '-c', q]).toString().trim();
  const net = { asked: [], bytes: 0 }, errors = [];
  const say = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body && JSON.stringify(body)); };
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname.startsWith('/rest/v1/')) {
      net.asked.push(pathname.slice(8));
      return req.pipe(http.request({ host: 'localhost', port: pgrst, path: req.url.slice(8), method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.on('data', (d) => { net.bytes += d.length; }); r.pipe(res); }));
    }
    if (pathname === '/auth/v1/user') { const u = who(req.headers.authorization); return u?.sub && sql(`select 1 from auth.users where id = '${u.sub}'`) ? say(res, 200, { id: u.sub, aud: 'authenticated', role: 'authenticated' }) : say(res, 403, { error_code: 'user_not_found' }); }
    if (pathname === '/auth/v1/logout') return say(res, 204);
    // Signing in with a number: the code is always 246810. Like the real service, it keeps a number without its plus.
    if (pathname === '/auth/v1/otp' || pathname === '/auth/v1/verify') { let sent = ''; req.on('data', (d) => { sent += d; }).on('end', () => {
      const { phone, token } = JSON.parse(sent), n = phone.replace(/\D/g, ''), id = () => sql(`select id from auth.users where ltrim(phone, '+') = '${n}'`);
      if (pathname.endsWith('otp')) { if (!id()) sql(`insert into auth.users (id, phone) values (gen_random_uuid(), '${n}')`); return say(res, 200, { message_id: 'x' }); }
      if (token !== '246810' || !id()) return say(res, 403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      sql(`update auth.users set phone_confirmed_at = now() where id = '${id()}'`); const user = { id: id(), aud: 'authenticated', role: 'authenticated', phone: n };
      return say(res, 200, { access_token: jwt({ sub: user.id, role: 'authenticated', aud: 'authenticated' }), refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user });
    }); return undefined; }
    if (extra(req, res)) return undefined;
    const f = path.join(dist, pathname === '/' ? 'index.html' : path.basename(pathname));
    if (!fs.existsSync(f)) return say(res, 404);
    res.writeHead(200, { 'content-type': TYPE[path.extname(f)] }); return fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}/`, b = await chromium.launch({ channel: 'chromium' }); // the full browser: the small one has no notifications
  async function as(account, membership, { lang = 'en', width = 1280, config = {}, before } = {}) {
    sql(`update accounts set active_membership_id = '${membership}' where id = '${account}'`);
    const ctx = await b.newContext({ viewport: { width, height: 900 } }), sub = personas[account];
    await ctx.addInitScript(([config, token, sub, lang]) => {
      window.A360_CONFIG = config;
      if (sessionStorage.getItem('test-in')) return;
      sessionStorage.setItem('test-in', '1');
      localStorage.setItem('a360-auth', JSON.stringify({ access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: sub, aud: 'authenticated', role: 'authenticated' } }));
      localStorage.setItem('a360-platform-lang', JSON.stringify(lang));
    }, [{ supabaseUrl: base.slice(0, -1), supabaseAnonKey: jwt({ role: 'anon' }), ...config }, jwt({ sub, role: 'authenticated', aud: 'authenticated' }), sub, lang]);
    if (before) await before(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`${account}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED/.test(m.text()) && !/functions\/v1/.test(m.location().url)) errors.push(`${account} console: ${m.text()} ${m.location().url}`); });
    return { p, ctx };
  }
  /** Waits until nothing more is being read. */
  const settle = async (p) => { let n = -1; while (n !== net.asked.length + net.bytes) { n = net.asked.length + net.bytes; await p.waitForTimeout(400); } };
  const text = (p) => p.evaluate(() => document.body.innerText);
  return { base, sql, net, errors, as, settle, text, jwt, stop: async () => { await b.close(); server.closeAllConnections(); server.close(); } };
};
