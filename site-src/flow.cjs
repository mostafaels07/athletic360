// Clicks through the main journeys. Usage: node site-src/flow.cjs http://localhost:8099/athletic360/
const {chromium}=require('playwright');const base=process.argv[2];
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));let ok=0,bad=0;
 const t=(n,c)=>{c?ok++:bad++;console.log((c?'PASS ':'FAIL ')+n)};
 await p.goto(base);await p.waitForTimeout(800);
 t('home has Sign in to platform',await p.locator('nav a.nsign').getAttribute('href')==='platform/');
 await p.locator('#evs [data-book]').first().click();await p.waitForURL(/book\//);await p.waitForTimeout(600);
 const st=await p.evaluate(()=>JSON.parse(localStorage.getItem('lab-form')||'{}'));t('testing day carried to booking',!!(st.v&&st.v.tday));
 await p.goto(base+'prices/');await p.waitForTimeout(500);await p.locator('#pk a[data-pk="track"]').click();await p.waitForURL(/book\//);
 const st2=await p.evaluate(()=>JSON.parse(localStorage.getItem('lab-form')||'{}'));t('package carried to booking',st2.v&&st2.v.package==='track');
 await p.locator('#role-athlete').check({force:true});await p.locator('#next').click();await p.waitForTimeout(300);t('booking form moves to step 2',/2 \//.test(await p.locator('#stpCount').textContent()));
 await p.goto(base+'organisations/');await p.locator('#orgForm button[type=submit]').click();t('org form blocks empty',await p.locator('#orgForm .err').count()>=5);
 await p.fill('#oName','Test Academy');await p.selectOption('#oType','academy');await p.fill('#oContact','Coach');await p.fill('#oPhone','01001234567');await p.fill('#oSize','40');await p.selectOption('#oWhere','ground');
 await p.locator('#orgForm button[type=submit]').click();t('org request saved with WhatsApp link',await p.locator('#orgDone a[href^="https://wa.me/"]').count()===1);
 await p.goto(base+'parents/');await p.locator('#langBtn').click();await p.waitForURL(/ar\/parents\//);await p.waitForTimeout(500);t('language switch keeps page',await p.evaluate(()=>document.dir)==='rtl');
 t('arabic text rendered',/[\u0600-\u06FF]/.test(await p.locator('h1').textContent()));
 await p.locator('nav a.nsign').click();await p.waitForURL(/platform\//);t('sign in opens platform',true);
 t('no script errors',errs.length===0);if(errs.length)console.log(errs.slice(0,3));
 console.log(bad?bad+' FAILED':'ALL '+ok+' PASS');await b.close()})();
