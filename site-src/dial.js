/* ---- hero dial: one full turn is 20 metres. Driven by the same sprint model as the timing-gate panel. ---- */
(function(){
 const svg=document.getElementById('dialSvg');if(!svg)return;
 const ar=(window.SITE&&SITE.lang)==='ar',C=400,D=Math.PI/180;
 const pt=(a,r,cx,cy)=>[(cx==null?C:cx)+r*Math.sin(a*D),(cy==null?C:cy)-r*Math.cos(a*D)];
 const ln=(a,r1,r2,cx,cy)=>{const p=pt(a,r1,cx,cy),q=pt(a,r2,cx,cy);return 'M'+p.map(f1)+'L'+q.map(f1)};
 const lab=(x,y,s,sz,c)=>'<text x="'+x+'" y="'+y+'" text-anchor="middle" fill="'+(c||'#b4b7b2')+'" style="font:400 '+sz+'px '+(ar?'Cairo':'Inter')+',sans-serif">'+s+'</text>';
 let s='<defs><radialGradient id="dSub"><stop offset="0" stop-color="#1a1c20"/><stop offset=".8" stop-color="#0c0d10"/><stop offset="1" stop-color="#08090b"/></radialGradient>'
  +'<filter id="dSh" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="7" stdDeviation="5" flood-color="#000" flood-opacity=".6"/></filter></defs>';
 /* degree ring: 360 marks, one for every degree */
 let a1='',a5='',a30='';for(let a=0;a<360;a++){if(a%30===0)a30+=ln(a,370,388);else if(a%5===0)a5+=ln(a,375,388);else a1+=ln(a,381,388)}
 s+='<path d="'+a1+'" stroke="#f3f3f0" stroke-opacity=".34" stroke-width="1"/><path d="'+a5+'" stroke="#f3f3f0" stroke-opacity=".7" stroke-width="1.2"/><path d="'+a30+'" stroke="#f3f3f0" stroke-width="2"/>';
 for(let a=30;a<=360;a+=30){const p=pt(a,344),top=a===360;s+='<text x="'+f1(p[0])+'" y="'+f1(p[1]+8)+'" text-anchor="middle" fill="'+(top?'#c8f03c':'#d9dbd6')+'" font-size="'+(top?31:23)+'" font-weight="500">'+a+(top?'°':'')+'</text>'}
 /* metre track inside the face: 20 m once round */
 let m1='';for(let i=0;i<100;i++)m1+=ln(i*3.6,i%5?291:286,296);
 s+='<path d="'+m1+'" stroke="#f3f3f0" stroke-opacity=".5" stroke-width="1"/>';
 for(let m=0;m<20;m++){if(m===5||m===10||m===15)continue;const a=m*18,w=m?3:5;s+='<path d="'+ln(a,m?252:240,279)+'" stroke="#dcded8" stroke-width="'+w+'" filter="url(#dSh)"/>'}
 /* two registers */
 const SUB=[{x:258,y:400,id:0,en:'Jump cm',ar:'القفز سم',lo:0,hi:40},{x:542,y:400,id:2,en:'Throw W',ar:'الرمي واط',lo:0,hi:500}];
 SUB.forEach((u,i)=>{s+='<circle cx="'+u.x+'" cy="'+u.y+'" r="92" fill="url(#dSub)" stroke="#8d918f" stroke-opacity=".55"/>';
  for(let r=8;r<74;r+=4)s+='<circle cx="'+u.x+'" cy="'+u.y+'" r="'+r+'" fill="none" stroke="#fff" stroke-opacity=".028"/>';
  let t='',t2='';for(let k=0;k<60;k++){if(k%5)t+=ln(k*6,84,88,u.x,u.y);else t2+=ln(k*6,79,88,u.x,u.y)}
  s+='<path d="'+t+'" stroke="#f3f3f0" stroke-opacity=".4"/><path d="'+t2+'" stroke="#f3f3f0" stroke-opacity=".9" stroke-width="1.3"/>';
  s+=lab(u.x,u.y-30,ar?u.ar:u.en,13.5)+'<text class="dsv" x="'+u.x+'" y="'+(u.y+52)+'" text-anchor="middle" fill="#f3f3f0" font-size="30" font-weight="500">0</text>';
  s+='<g class="dsh"><path d="M'+u.x+' '+(u.y+14)+'L'+u.x+' '+(u.y-74)+'" stroke="#eceee8" stroke-width="2.4" stroke-linecap="round"/></g><circle cx="'+u.x+'" cy="'+u.y+'" r="5" fill="#eceee8"/>'});
 /* the time, low on the face, clear of the hand at rest */
 s+=lab(400,522,ar?'عدو ٢٠ متراً':'20 m sprint',16)+'<text id="dT" x="400" y="598" text-anchor="middle" fill="#f3f3f0" font-size="82" font-weight="500">0.00</text>';
 /* split marks at 5, 10 and 20 metres */
 [5,10].forEach((m,i)=>{const p=pt(m*18,i?266:270);s+='<circle class="dsp" cx="'+p[0]+'" cy="'+p[1]+'" r="6" fill="#5d626d"/>'});
 /* main hand */
 s+='<path id="dArc" fill="none" stroke="#c8f03c" stroke-width="2.5"/><g id="dH" filter="url(#dSh)"><path d="M398.2 470L399.2 110H400.8L401.8 470Z" fill="#c8f03c"/><path d="M394 452H406V484H394Z" fill="#c8f03c"/></g><circle cx="400" cy="400" r="11" fill="#c8f03c"/><circle cx="400" cy="400" r="4.5" fill="#0b0c0f"/>';
 svg.innerHTML=s;
 const H=svg.querySelector('#dH'),A=svg.querySelector('#dArc'),TT=svg.querySelector('#dT'),sp=svg.querySelectorAll('.dsp'),sh=svg.querySelectorAll('.dsh'),sv=svg.querySelectorAll('.dsv'),src=SUB.map(u=>document.getElementById('hv'+(u.id+1)));
 const cur=SUB.map(()=>0);
 window.DIAL=function(m,T,t,r,rest){
  const T20=r.g[3];let a=Math.min(360,Math.max(0,m)*18);
  if(!rest&&t>T20+1.2)a=360*(1-smooth((t-T20-1.2)/.35)); /* fly back to zero, like a chronograph */
  H.setAttribute('transform','rotate('+a.toFixed(2)+' 400 400)');
  const q=pt(Math.min(a,359.9),307);A.setAttribute('d',a<.5?'':'M400 93A307 307 0 '+(a>180?1:0)+' 1 '+q.map(f1));
  TT.textContent=T.toFixed(2);
  sp.forEach((e,i)=>e.setAttribute('fill',T>=r.g[i+1]-1e-6&&a>1?'#c8f03c':'#5d626d'));
  SUB.forEach((u,i)=>{const v=parseFloat(src[i].textContent)||0;cur[i]=rest?v:cur[i]+(v-cur[i])*.16;sv[i].textContent=src[i].textContent;
   sh[i].setAttribute('transform','rotate('+f1(360*(cur[i]-u.lo)/(u.hi-u.lo))+' '+u.x+' '+u.y+')')});
 };
})();
/* phone: the booking bar appears once the first screen has been scrolled past */
(function(){const b=document.querySelector('.pg-home .mbar'),h=document.querySelector('.hero .cta');if(!b||!h||!window.IntersectionObserver)return;
 const w=document.getElementById('waBtn');new IntersectionObserver(e=>[b,w].forEach(x=>x&&x.classList.toggle('wait',e[0].isIntersecting))).observe(h)})();
