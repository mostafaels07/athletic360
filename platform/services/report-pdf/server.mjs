// Report PDF service. Prints the same 2-page report the app shows, on the server, with the
// caller's own sign-in: the database rules decide what goes in, exactly as in the app.
//
// POST /report  { "athleteId": "ath_...", "lang": "en" | "ar" }   Authorization: Bearer <user access token>
// -> application/pdf. If SUPABASE_SERVICE_ROLE_KEY is set, the file is also saved in the private
//    "reports" bucket as reports/<athleteId>/<timestamp>-<lang>.pdf and registered for the passport.
//
// Environment: PLATFORM_URL (the deployed platform page), SUPABASE_URL, SUPABASE_ANON_KEY,
// SUPABASE_SERVICE_ROLE_KEY (optional, never sent to browsers), PORT (default 8080).
import http from 'node:http';
import { chromium } from 'playwright';

const { PLATFORM_URL, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, PORT = '8080', CHROMIUM_PATH } = process.env;
if (!PLATFORM_URL || !SUPABASE_URL || !SUPABASE_ANON_KEY) { console.error('Set PLATFORM_URL, SUPABASE_URL and SUPABASE_ANON_KEY'); process.exit(1); }

const browser = await chromium.launch(CHROMIUM_PATH ? { executablePath: CHROMIUM_PATH, args: ['--no-sandbox'] } : {});
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };

export async function renderReport({ accessToken, athleteId, lang }) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 1200 } });
  try {
    await ctx.addInitScript(([url, anon, token, id, l]) => {
      window.A360_CONFIG = { supabaseUrl: url, supabaseAnonKey: anon };
      window.__A360_PRINT__ = { accessToken: token, athleteId: id, lang: l };
    }, [SUPABASE_URL, SUPABASE_ANON_KEY, accessToken, athleteId, lang]);
    const page = await ctx.newPage();
    await page.goto(PLATFORM_URL, { waitUntil: 'load' });
    await page.waitForSelector('.rp1[data-ready], .empty, [data-empty]', { timeout: 20000 });
    if (!(await page.locator('.rp1[data-ready]').count())) return null;   // not found, or not allowed to see it
    await page.emulateMedia({ media: 'print' });
    return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  } finally { await ctx.close(); }
}

async function store(pdf, { accessToken, athleteId, lang }) {
  if (!SUPABASE_SERVICE_ROLE_KEY) return null;
  const path = `${athleteId}/${new Date().toISOString().replace(/[:.]/g, '-')}-${lang}.pdf`;
  const up = await fetch(`${SUPABASE_URL}/storage/v1/object/reports/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, 'content-type': 'application/pdf' }, body: pdf });
  if (!up.ok) throw new Error('Upload failed: ' + (await up.text()));
  // Registered with the caller's own token, so the database checks they may do this.
  const reg = await fetch(`${SUPABASE_URL}/rest/v1/rpc/register_report_file`, { method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_athlete: athleteId, p_record: null, p_path: path, p_lang: lang }) });
  if (!reg.ok) throw new Error('Register failed: ' + (await reg.text()));
  return path;
}

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
  if (req.method !== 'POST' || req.url !== '/report') return send(res, 404, { error: 'POST /report' });
  const accessToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!accessToken) return send(res, 401, { error: 'Sign in first' });
  let body = '';
  for await (const c of req) { body += c; if (body.length > 10000) return send(res, 413, { error: 'Too large' }); }
  let input; try { input = JSON.parse(body); } catch { return send(res, 400, { error: 'Send JSON' }); }
  const athleteId = String(input.athleteId || ''); const lang = input.lang === 'ar' ? 'ar' : 'en';
  if (!/^[\w-]{3,64}$/.test(athleteId)) return send(res, 400, { error: 'athleteId required' });
  try {
    const pdf = await renderReport({ accessToken, athleteId, lang });
    if (!pdf) return send(res, 404, { error: 'No report you can see for this athlete' });
    const path = await store(pdf, { accessToken, athleteId, lang });
    res.setHeader('x-report-path', path ?? '');
    return send(res, 200, pdf, 'application/pdf');
  } catch (e) { console.error(e); return send(res, 500, { error: 'Could not make the PDF' }); }
}).listen(Number(PORT), () => console.log('report-pdf listening on ' + PORT));
