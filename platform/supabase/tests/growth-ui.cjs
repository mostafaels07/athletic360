// LOCAL TESTS ONLY. The app in live mode with thousands of made-up athletes, through PostgREST with
// db-max-rows = 1000 (Supabase's default). Run by live.sh: node growth-ui.cjs DB PGRST_PORT
const [DB, PGRST] = process.argv.slice(2);
(async () => {
  const { base, sql, net, errors, as, settle, text, stop } = await require('./live-server.cjs')(DB, PGRST);
  let fail = 0;
  const t = (name, ok, extra = '') => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}  [${extra}]`); };

  let { p, ctx } = await as('acc_ahmed', 'm16');
  let t0 = Date.now(); await p.goto(base + '#/results');
  await p.waitForFunction(() => /review and publish/i.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
  const ms = Date.now() - t0; await settle(p);
  t('the Publish screen opens', /review and publish/i.test(await text(p)), `${ms} ms, ${net.asked.length} requests, ${(net.bytes / 1e6).toFixed(2)} MB`);
  t('the newest athlete\'s new result is there', /Newest Athlete/.test(await text(p)));
  await p.goto(base + '#/people'); await p.locator('main input').fill('A360'); t0 = Date.now(); await p.locator('main input').fill('Newest'); await p.waitForFunction(() => document.querySelectorAll('main a.li').length < 5, null, { timeout: 5000 });
  t('the lab finds one athlete among thousands', /Newest Athlete/.test(await text(p)), `${Date.now() - t0} ms`);
  await p.goto(base + '#/people/accounts'); t0 = Date.now(); await p.waitForSelector('[data-account]'); t('and every account opens', /Show more/.test(await text(p)), `${Date.now() - t0} ms`);
  await p.goto(base + '#/athlete/ath_x7'); await settle(p);
  t('opening an athlete shows their old tests too', /T1\b/.test(await text(p)) && /T3\b/.test(await text(p)));

  await p.goto(base + '#/'); await settle(p);
  const rows = await p.locator('.li button').count();
  t('check-in lists every booking', rows >= 1500, `${rows}`);
  net.asked = []; net.bytes = 0; t0 = Date.now();
  await p.locator('.li button').first().click(); await settle(p);
  t('one check-in reads only what it changed', net.asked.length <= 6, `${net.asked.length} requests, ${(net.bytes / 1e6).toFixed(2)} MB: ${net.asked.join(' ')}`);
  t('and it shows as checked in', /checked in/i.test(await text(p)));
  net.asked = []; await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await settle(p);
  t('coming straight back to the app reads nothing', net.asked.length === 0, `${net.asked.length} requests`);

  // Someone registers and is tested while the page is open.
  sql(`insert into athletes(id,code,first_name,last_name,dob,sex,sports) values ('ath_walkin','A360-888888','Walkin','Today','2000-01-01','F','{Squash}');
       insert into records(label,athlete_id,type,title,author_account_id,workspace_id,visibility,date,source,"values") values ('T1','ath_walkin','test_result','Lab test','acc_ahmed','ws_lab','private',current_date,'lab','[]')`);
  await p.goto(base + '#/results'); await p.waitForTimeout(400);
  await p.locator('.li', { hasText: 'Newest' }).locator('button').first().click();
  await p.locator('.modal button', { hasText: 'Publish' }).click(); await settle(p);
  t('publishing works', sql("select visibility from records where id='r_newest'") === 'published');
  t('an athlete registered meanwhile appears, with no blank screen', /Walkin Today/.test(await text(p)));
  await ctx.close();
  t('no script errors', !errors.length, [...new Set(errors)].join(' | ').slice(0, 200));
  console.log(fail ? `${fail} FAILED` : 'ALL PASS');
  await stop(); process.exit(fail ? 1 : 0);
})();
