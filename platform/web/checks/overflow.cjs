// Nothing may run wider than a phone: opens every screen of every role, in both languages, at common
// phone widths, and reports any page or part of a page that scrolls sideways, sticks out or is cut off, and words split in two.
// Then presses each button that opens a window or a form (sample data starts afresh each time).
// Usage: node checks/overflow.cjs [OUTDIR for screenshots of the failures]
const { chromium } = require('playwright');
const url = 'file://' + require('path').resolve(__dirname, '../dist/index.html');
const out = process.argv[2];
const WIDTHS = [320, 360, 390, 430];
const personas = ['acc_salma', 'acc_mona', 'acc_omar', 'acc_maya', 'acc_karim', 'acc_hany', 'acc_rania', 'acc_tarek', 'acc_dina', 'acc_sherif', 'acc_aya', 'acc_hesham', 'acc_ahmed', 'acc_nadia', 'acc_khaled'];
const extra = {
  acc_salma: ['/join/g5b0c9e2a7d4f41c8a36e', '/join/not-a-link', '/record/r_s_t9', '/share', '/history', '/goals', '/consents', '/report/ath_salma'],
  acc_mona: ['/children', '/join/g5b0c9e2a7d4f41c8a36e', '/report/ath_youssef', '/share', '/history', '/goals', '/consents'],
  acc_maya: ['/join/g5b0c9e2a7d4f41c8a36e', '/athlete/ath_omar', '/athlete/ath_salma'], acc_tarek: ['/episode/ep_e7', '/athlete/ath_salma'],
  acc_hany: ['/family-report/ath_youssef'], acc_ahmed: ['/athlete/ath_salma'],
  acc_nadia: ['/people/accounts', '/people/organisations', '/people/organisations/ws_academy', '/people/studies', '/people/activity', '/athlete/ath_salma', '/athlete/ath_youssef', '/share/ath_omar', '/report/ath_salma', '/report/ath_salma/r_s_t7', '/episode/ep_e7'], acc_khaled: ['/athlete/ath_laila', '/people/accounts'],
};
const everyone = ['/account', '/notifications', '/delete-account', '/onboard'];

function measure() {
  const w = document.documentElement.clientWidth, bad = [];
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')} "${(e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)}"`;
  // innerWidth grows when a phone zooms out to fit content that is too wide.
  if (document.documentElement.scrollWidth > w || innerWidth > w) bad.push(`PAGE ${Math.max(document.documentElement.scrollWidth, innerWidth)} > ${w}`);
  for (const e of document.querySelectorAll('#root *')) {
    if (e.closest('svg') && e.tagName !== 'svg') continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || e.closest('.pdfpage')) continue;
    if (r.right > w + 1 || r.left < -1) bad.push(`OUT ${name(e)} ${Math.round(r.left)}..${Math.round(r.right)}`);
    const st = getComputedStyle(e);
    if (e.scrollWidth > e.clientWidth + 1 && st.overflowX !== 'visible' && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) bad.push(`${st.textOverflow === 'ellipsis' ? 'CUT' : 'SCROLL'} ${name(e)} ${e.scrollWidth} > ${e.clientWidth}`);
    // Text wider than the box it sits in, for example a label sticking out of its button.
    else if (st.display !== 'inline' && e.clientWidth && e.scrollWidth > e.clientWidth + 2 && !/^(INPUT|SELECT|TEXTAREA|svg)$/.test(e.tagName)) bad.push(`SPILL ${name(e)} ${e.scrollWidth} > ${e.clientWidth}`);
  }
  // A word split over two lines reads badly: "Invitation" + "s".
  const texts = document.createTreeWalker(document.getElementById('root'), NodeFilter.SHOW_TEXT);
  for (let n; (n = texts.nextNode());) {
    if (n.parentElement.closest('svg, .pdfpage, .code, option, [dir=ltr], u')) continue;
    for (const m of n.data.matchAll(/[\p{L}\p{M}’]{3,}/gu)) {
      const range = document.createRange(); range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const tops = [...range.getClientRects()].map((r) => r.top);
      if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 5) bad.push(`BROKEN WORD ${m[0]} in ${name(n.parentElement)}`);
    }
  }
  return bad;
}

// One pass per browser, side by side: every width, and the buttons at the most common width.
const PASSES = ['en', 'ar'].flatMap((lang) => [{ lang, widths: WIDTHS }, ...[0, 1].map((half) => ({ lang, widths: [360], half }))]);

async function pass({ lang, widths, half }, found, count) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: widths[0], height: 780 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => found.set('PAGEERR ' + e.message, []));
  const look = async (where) => {
    for (const width of widths) {
      if (widths.length > 1) await p.setViewportSize({ width, height: 780 });
      count.n++;
      const bad = await p.evaluate(measure);
      for (const x of bad) { const k = x.replace(/ -?\d+(\.\.| > )\d+$/, ''); found.set(k, [...(found.get(k) ?? []), `${where} ${width}`]); }
      if (out && (bad.length ? count.shots++ < 80 : process.env.ALL && width === 360)) await p.screenshot({ path: `${out}/${where.replace(/[^\w\u0600-\u06ff]+/g, '_')}_${width}.png`, fullPage: !!process.env.ALL });
    }
  };
  await p.goto(url);
  await p.evaluate((l) => { localStorage.clear(); localStorage.setItem('a360-platform-lang', JSON.stringify(l)); }, lang);
  await p.reload(); await p.waitForTimeout(150);
  if (half === undefined) {
    await look(`${lang} sign-in`);
    // The invitation page, step by step.
    const step = async (n) => { await p.locator(`.wel[data-stage=${n}]`).waitFor({ timeout: 4000 }); await p.waitForTimeout(150); await look(`${lang} invitation ${n}`); }, go = () => p.locator('.wel .btn.pri').click();
    for (const l of ['not-a-link', 'g5b0c9e2a7d4f41c8a36e', 'squashacademy']) { await p.goto(url + '#/join/' + l); await p.reload(); await step(l === 'not-a-link' ? 'closed' : 'number'); }
    await p.locator('input[name=tel]').fill('010'); await go(); await look(`${lang} invitation half a number`);
    await p.locator('input[name=tel]').fill('010 9999 1111'); await go(); await step('code'); await p.locator('input[name=code]').fill('123456'); await step('who'); await go(); await look(`${lang} invitation missing`);
    await p.locator('.wel input[autocomplete=name]').fill('Heba Abdelrahman'); for (const n of [0, 1]) await p.locator('.wel-two input').nth(n).fill('Abdelrahman'); for (const [n, v] of ['5', '5', '2014'].entries()) await p.locator('.wel-birth input').nth(n).fill(v);
    await p.locator('.wel-choice').nth(1).locator('button').first().click(); await p.locator('.wel-agree input').check(); await go(); await step('waiting'); await p.locator('[data-preview-yes]').click(); await step('accepted');
  }
  for (const id of personas.filter((_, i) => half === undefined || i % 2 === half)) {
    await p.evaluate(() => localStorage.setItem('a360-platform-session-v1', 'null'));
    await p.goto(url + '#/'); await p.reload();
    const name = await p.evaluate((i) => JSON.parse(localStorage.getItem('a360-platform-db-v7')).accounts.find((a) => a.id === i).name, id);
    await p.locator('button.persona', { hasText: name }).first().click();
    await p.waitForTimeout(80);
    const links = await p.$$eval('.side nav a', (as) => as.map((a) => a.getAttribute('href').slice(1)));
    const saved = await p.evaluate(() => JSON.stringify({ ...localStorage }));
    for (const r of new Set([...links, ...(extra[id] ?? []), ...everyone])) {
      const open = async () => {
        await p.evaluate((s) => { localStorage.clear(); for (const [k, v] of Object.entries(JSON.parse(s))) localStorage.setItem(k, v); }, saved);
        await p.goto(url + '#' + r); await p.reload(); await p.waitForTimeout(40);
      };
      if (half === undefined) { await p.goto(url + '#' + r); await p.waitForTimeout(60); await look(`${lang} ${id} ${r}`); continue; }
      await open();
      const labels = await p.$$eval('main button:not([disabled]):not(.day)', (bs) => bs.map((x) => x.textContent.trim()));
      const seen = new Set(['ع', 'EN']);
      for (let i = 0; i < labels.length; i++) {
        if (seen.has(labels[i])) continue;
        seen.add(labels[i]);
        await p.locator('main button:not([disabled]):not(.day)').nth(i).click({ timeout: 1500 }).catch(() => {});
        await p.waitForTimeout(40); await look(`${lang} ${id} ${r} [${labels[i].slice(0, 24)}]`);
        // Then on through the steps of a form, as far as the main button goes.
        for (let n = 1, was = ''; n < 5 && await p.locator('main').count(); n++) { // no main: signed out
          const now = await p.locator('main').innerText(), main = p.locator('main .btn.pri:not([disabled])').last();
          if (now === was || !(await main.count())) break;
          was = now;
          await p.$$eval('main input:not([type=checkbox]):not([hidden]), main textarea', (es) => es.forEach((e) => { if (e.value || e.type === 'file') return; const v = { date: '2000-01-15', time: '16:00', number: '4', tel: '+20 100 555 0199' }[e.type] ?? '100 555 0199'; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }));
          await main.click({ timeout: 800 }).catch(() => {});
          await p.waitForTimeout(40); await look(`${lang} ${id} ${r} [${labels[i].slice(0, 24)}] step ${n}`);
        }
        await open();
      }
    }
  }
  await b.close();
}

(async () => {
  const found = new Map(), count = { n: 0, shots: 0 };
  await Promise.all(PASSES.map((x) => pass(x, found, count)));
  for (const [k, v] of found) console.log(`${k}\n    ${v.length}x: ${v.slice(0, 3).join(' | ')}`);
  console.log(`${count.n} screens looked at; ${found.size ? found.size + ' PROBLEMS' : 'NOTHING RUNS WIDER THAN THE PHONE'}`);
  process.exitCode = found.size ? 1 : 0;
})();
