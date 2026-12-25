const { chromium } = require('playwright');
(async () => {
const url = 'file://' + require('path').resolve(__dirname, '../dist/index.html');
const personas = ['acc_salma','acc_mona','acc_omar','acc_maya','acc_karim','acc_hany','acc_rania','acc_tarek','acc_dina','acc_sherif','acc_aya','acc_hesham','acc_ahmed','acc_nadia','acc_khaled'];
const extra = { acc_salma:['/record/r_s_t9','/share','/history','/goals','/consents','/report/ath_salma','/notifications'], acc_mona:['/children','/report/ath_youssef'], acc_maya:['/athlete/ath_omar','/athlete/ath_salma'], acc_tarek:['/episode/ep_e7','/athlete/ath_salma'], acc_hany:['/family-report/ath_youssef'], acc_nadia:['/people/accounts','/people/organisations','/people/studies','/people/activity','/athlete/ath_salma','/share/ath_omar','/report/ath_salma','/episode/ep_e7'], acc_khaled:['/people/studies','/athlete/ath_laila'] };
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
const errs = [];
p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
p.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
await p.goto(url);
for (const lang of ['en','ar']) {
  await p.evaluate(l => { localStorage.clear(); localStorage.setItem('a360-platform-lang', JSON.stringify(l)); }, lang);
  for (const id of personas) {
    await p.evaluate(id => { const s = { accountId: id, membershipId: null }; localStorage.setItem('a360-platform-session-v1', 'null'); }, id);
    await p.goto(url + '#/'); await p.reload();
    // sign in through the persona button
    const name = await p.evaluate(id => JSON.parse(localStorage.getItem('a360-platform-db-v6')||'null')?.accounts?.find(a=>a.id===id)?.name, id);
    await p.locator('button.persona', { hasText: name }).first().click();
    await p.waitForTimeout(150);
    const links = await p.$$eval('nav.tabs a', as => as.map(a => a.getAttribute('href')));
    const all = [...new Set([...links.map(h => h.slice(1)), ...(extra[id]||[])])];
    for (const r of all) {
      await p.goto(url + '#' + r); await p.waitForTimeout(120);
      const txt = await p.locator('main').innerText().catch(() => '');
      if (!txt || /not available for your current role|مش متاحة للدور/.test(txt)) errs.push(`EMPTY/NA ${lang} ${id} ${r}`);
      if (lang === 'en' && ['acc_salma','acc_mona','acc_maya','acc_ahmed','acc_karim','acc_aya'].includes(id)) await p.screenshot({ path: `/tmp/a360-${id}${r.replace(/\//g,'_')}.png`, fullPage: false });
      if (lang === 'ar' && id === 'acc_salma' && r === '/') await p.screenshot({ path: `/tmp/a360-ar_home.png` });
    }
    await p.evaluate(() => localStorage.setItem('a360-platform-session-v1','null'));
  }
}
console.log(errs.length ? errs.join('\n') : 'NO ERRORS');
await b.close();
})();
