// Opens every page (EN + AR) on phone and desktop; reports script errors, sideways overflow and broken links.
// Usage: node site-src/check.cjs http://localhost:8099/athletic360/ [shotsDir]
const {chromium}=require('playwright');
const base=process.argv[2],shots=process.argv[3];
const pages=['','athletes/','parents/','professionals/','organisations/','tests/','sample-report/','prices/','locations/','book/','faq/','about/','age-groups/','privacy/','terms/','delete-account/'];
(async()=>{
 const b=await chromium.launch();let bad=0;const links=new Set();
 for(const vp of [{n:'phone',w:390,h:844},{n:'desk',w:1440,h:900}]){
  const ctx=await b.newContext({viewport:{width:vp.w,height:vp.h}});
  for(const lg of ['','ar/'])for(const p of pages){
   const pg=await ctx.newPage();const errs=[];
   pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
   pg.on('console',m=>{if(m.type()==='error'&&!/fonts|favicon|net::/.test(m.text()))errs.push('console: '+m.text())});
   const url=base+lg+p;const r=await pg.goto(url,{waitUntil:'load'});
   await pg.waitForTimeout(900);
   const info=await pg.evaluate(()=>({ow:document.documentElement.scrollWidth-innerWidth,dir:document.dir,h1:(document.querySelector('h1')||{}).textContent||'',links:[...document.querySelectorAll('a[href]')].map(a=>a.href).filter(h=>h.startsWith(location.origin))}));
   info.links.forEach(l=>links.add(l.split('#')[0]));
   const prob=[];if(r.status()!==200)prob.push('status '+r.status());if(info.ow>1)prob.push('overflow '+info.ow+'px');if(lg&&info.dir!=='rtl')prob.push('not rtl');
   if(errs.length||prob.length){bad++;console.log('FAIL',vp.n,lg+p,prob.join(', '),errs.slice(0,3).join(' | '))}
   if(shots&&(vp.n==='phone'||!lg))await pg.screenshot({path:shots+'/'+vp.n+'-'+(lg?'ar-':'en-')+(p.replace('/','')||'home')+'.png',fullPage:true});
   await pg.close();
  }
  await ctx.close();
 }
 const ctx=await b.newContext();const pg=await ctx.newPage();
 for(const l of links){const r=await pg.request.get(l);if(r.status()!==200){bad++;console.log('BROKEN LINK',l,r.status())}}
 console.log(bad?bad+' problems':'ALL PAGES OK ('+links.size+' internal links checked)');await b.close();
})();
