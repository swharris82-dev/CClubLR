/* Clubhouse IQ: the property map.
   A real-scale 3D model of the grounds, drawn with the same three.js file the
   equipment views use. Course outlines, paths, courts, the pool and parking
   come from /grounds.json (OpenStreetMap, credit shown on the map). Building
   shapes are simplified, and trees and cars are only drawn.

   One finger sideways turns it (up and down still scrolls the page), two
   fingers move and zoom. With a mouse: drag turns and tilts, right-drag or
   Shift-drag moves, the wheel zooms. Tap a building or its pin to fly to it.
   It redraws only when something moves, so it costs no battery sitting still.
   Phones that can't do 3D get the same map flat, with the same pins. */
(function(){
'use strict';
// status colors and icons come from the shared look (look.css, look.js)
const tok=(n,d)=>(getComputedStyle(document.documentElement).getPropertyValue(n)||'').trim()||d;
const ST_COL={critical:tok('--late-line','#CF372E'),warn:tok('--soon-line','#E08A14'),busy:tok('--info-line','#3F7FC4'),ok:tok('--ok-line','#2F9A68')};
const ST_IC={critical:'alert',warn:'clock',busy:'info',ok:'check'}, ST_LK={critical:'late',warn:'soon',busy:'info',ok:'ok'};
const ST_LBL={critical:'Emergency',warn:'Needs attention',busy:'Open work',ok:'All clear'};
const PRI={critical:0,warn:1,busy:2,ok:3};
const REDUCED=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
const HQ=!(window.matchMedia&&matchMedia('(pointer:coarse)').matches);
// picture sizes: a laptop gets the large ones, a phone the ones it has memory for
const QL=window.GM_QUALITY||(HQ?{world:4096,fine:4096,shadow:4096}:{world:2048,fine:2560,shadow:2048});
const D2R=Math.PI/180, TOP=1.5;
const CAMPUS={x0:-82,y0:-268,x1:192,y1:84};           // drawn at the finest detail
let T=null, G=null, E=null, M=null, loading=null;

/* ---------- small helpers ---------- */
const clamp=(v,a,b)=>v<a?a:v>b?b:v, lerp=(a,b,t)=>a+(b-a)*t;
const ease=t=>t<0?0:t>1?1:t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
function angTo(a,b){ return a+(((b-a+Math.PI)%(Math.PI*2))+Math.PI*2)%(Math.PI*2)-Math.PI; }
function rnd(s){ s=s>>>0||1; return ()=>{ s=(Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296; }; }
function inPoly(x,y,p){ let c=false; for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){ if((p[i+1]>y)!==(p[j+1]>y)&&x<(p[j]-p[i])*(y-p[i+1])/(p[j+1]-p[i+1])+p[i]) c=!c; } return c; }
function script(src){ return new Promise((ok,no)=>{ const s=document.createElement('script'); s.src=src; s.onload=ok; s.onerror=()=>no(new Error('3D library')); document.head.appendChild(s); }); }
function load(){
  return loading||(loading=(async()=>{
    const r=await fetch('/grounds.json'); if(!r.ok) throw new Error('grounds'); G=await r.json();
    try{ if(!window.THREE) await script('/vendor/three.min.js'); T=window.THREE||null; }catch(e){ T=null; }
  })().catch(e=>{ loading=null; throw e; }));
}

/* ---------- where each building sits ----------
   Spots come from the mapped outlines where the building is known. "sure:0"
   marks a best guess. A manager's own placing always wins (places). */
const SPOTS=[
  [/dome|bubble/,{x:8.5,y:-199,s:'dome',sure:1}],
  [/tennis/,{x:-22.5,y:-200,s:'tennis',sure:1}],
  [/commons/,{x:-6,y:-9,s:'wing',sure:1}],
  [/fitness|gym|studio|wellness/,{x:-6,y:7,s:'wing',sure:0}],
  [/family|teen|youth|kids/,{x:-6,y:22,s:'wing',sure:0}],
  [/pool|cafe/,{x:-27.5,y:5,s:'pool',sure:1}],
  [/central plant|plant room|boiler|chiller/,{x:57,y:-9,s:'service',sure:0}],
  [/pro shop|golf shop/,{x:56,y:26,s:'north',sure:0}],
  [/clubhouse/,{x:34.5,y:2,s:'main',sure:1}],
  [/cart/,{x:149,y:-205,s:'carts',sure:0}],
  [/maint|shop|yard/,{x:112,y:-234.5,s:'shop',sure:0}],
  [/restroom|comfort/,{x:106,y:528.5,s:'rest',sure:0}],
  [/grounds|course|golf/,{x:5,y:69,s:null,sure:1,ground:1}]
];
const SPARE=[[38,-48],[52,-52],[44,-66],[58,-68],[30,-58],[50,-80],[36,-78]];
function spotFor(name,i,used){
  const n=String(name).toLowerCase(), hit=SPOTS.find(s=>s[0].test(n));
  if(hit){ const o=Object.assign({},hit[1]), k=hit[1].x+'/'+hit[1].y, c=used[k]=(used[k]||0)+1; if(c>1){ o.x+=(c-1)*7; o.y+=(c-1)*5; o.sure=0; } return o; }
  const q=SPARE[(used.spare=(used.spare||0)+1)-1]||SPARE[0]; return {x:q[0],y:q[1],s:null,sure:0,loose:1};
}
/* Which mapped building, if any, is under this point? */
function structAt(x,y){
  for(const s of G.structures) for(const p of s.parts){ const a=-(p.rot||0)*D2R, dx=x-p.x, dy=y-p.y, u=dx*Math.cos(a)-dy*Math.sin(a), v=dx*Math.sin(a)+dy*Math.cos(a);
    if(Math.abs(u)<=p.w/2+.5&&Math.abs(v)<=p.d/2+.5) return s.id; }
  return null;
}
function structTop(id){ const s=G.structures.find(q=>q.id===id); return s?Math.max.apply(null,s.parts.filter(p=>!p.chim).map(p=>p.h+(p.rh||0))):0; }
function places(data){
  const used={}, saved=data.places||{};
  return data.buildings.map((b,i)=>{
    const d=spotFor(b.name,i,used), sv=saved[b.name], o=Object.assign({},b,{i,sure:d.sure,loose:!!d.loose,ground:!!d.ground,moved:false});
    if(sv&&isFinite(sv.x)&&isFinite(sv.y)){ o.x=sv.x; o.y=sv.y; o.w=sv.w||18; o.d=sv.d||12; o.rot=sv.rot||0; o.moved=true; o.sure=1; o.loose=false; o.s=structAt(o.x,o.y); }
    else { o.x=d.x; o.y=d.y; o.s=d.s; o.w=18; o.d=12; o.rot=0; }
    setTop(o); return o;
  });
}
/* A building he puts on open ground gets a simple model of its own. */
function needsModel(o){ return o.moved&&!o.s&&!o.ground; }
function modelParts(o){
  const n=o.name.toLowerCase(), c={x:o.x,y:o.y,w:o.w,d:o.d,rot:o.rot};
  if(/dome|bubble/.test(n)) return [Object.assign(c,{h:10,roof:'dome'})];
  if(/maint|cart|barn|storage|shed/.test(n)) return [Object.assign(c,{h:4.4,roof:'gable',axis:o.w>=o.d?'x':'y',rh:1.8,wall:'metal',bays:Math.max(2,Math.round(o.w/6)),over:.7,color:'#B9C2CB',seam:1})];
  if(/plant|boiler|chiller|pump/.test(n)) return [Object.assign(c,{h:5.2,roof:'flat',wall:'brick',win:1,rtu:2})];
  return [Object.assign(c,{h:4.4,roof:'hip',axis:o.w>=o.d?'x':'y',rh:2.6,wall:'brick',win:1,over:.7})];
}
function setTop(o){ o.z=o.s?structTop(o.s):o.ground?1:needsModel(o)?modelParts(o).reduce((m,p)=>Math.max(m,p.h+(p.rh||0)),0):2; }

/* ================= painting the ground ================= */
function noiseCanvas(n,seed,lo,hi){ const c=document.createElement('canvas'); c.width=c.height=n; const x=c.getContext('2d'), d=x.createImageData(n,n), R=rnd(seed);
  for(let i=0;i<n*n;i++){ const v=lo+R()*(hi-lo); d.data[i*4]=d.data[i*4+1]=d.data[i*4+2]=v; d.data[i*4+3]=255; } x.putImageData(d,0,0); return c; }
function paint(box,W){
  const s=W/(box.x1-box.x0), H=Math.round((box.y1-box.y0)*s), cv=document.createElement('canvas'); cv.width=W; cv.height=H;
  const c=cv.getContext('2d'), X=x=>(x-box.x0)*s, Y=y=>(box.y1-y)*s; c.lineJoin=c.lineCap='round';
  const line=p=>{ c.beginPath(); c.moveTo(X(p[0]),Y(p[1])); for(let i=2;i<p.length;i+=2) c.lineTo(X(p[i]),Y(p[i+1])); };
  const poly=p=>{ line(p); c.closePath(); };
  const soft=p=>{ const n=p.length/2, closed=p[0]===p[p.length-2]&&p[1]===p[p.length-1]?n-1:n, q=i=>[X(p[(i%closed)*2]),Y(p[(i%closed)*2+1])];
    c.beginPath(); let a=q(0),b=q(1); c.moveTo((a[0]+b[0])/2,(a[1]+b[1])/2); for(let i=1;i<=closed;i++){ a=q(i); b=q(i+1); c.quadraticCurveTo(a[0],a[1],(a[0]+b[0])/2,(a[1]+b[1])/2); } c.closePath(); };
  const open=p=>{ c.beginPath(); c.moveTo(X(p[0]),Y(p[1])); for(let i=2;i<p.length-2;i+=2) c.quadraticCurveTo(X(p[i]),Y(p[i+1]),X((p[i]+p[i+2])/2),Y((p[i+1]+p[i+3])/2)); c.lineTo(X(p[p.length-2]),Y(p[p.length-1])); };
  const fill=f=>{ c.fillStyle=f; c.fill(); }, stroke=(f,w)=>{ c.strokeStyle=f; c.lineWidth=w*s; c.stroke(); };
  const wash=(seed,cells,alpha,mode)=>{ c.save(); c.globalCompositeOperation=mode||'overlay'; c.globalAlpha=alpha; c.imageSmoothingEnabled=true; c.imageSmoothingQuality='high';
    // noise is laid in world space so the fine and coarse pictures line up
    const n=noiseCanvas(64,seed,30,225), t=64*cells; for(let gx=Math.floor(box.x0/t);gx*t<box.x1;gx++) for(let gy=Math.floor(box.y0/t);gy*t<box.y1;gy++) c.drawImage(n,X(gx*t),Y((gy+1)*t),t*s+1,t*s+1); c.restore(); };
  // rough
  c.fillStyle='#5C8A38'; c.fillRect(0,0,W,H); wash(11,26,.34); wash(5,7,.26); wash(8,2.2,.2);
  // shade and leaf litter under the trees
  for(let i=0;i<G.trees.length;i+=4){ const r=G.trees[i+2]*1.75, x=X(G.trees[i]), y=Y(G.trees[i+1]); if(x<-r*s||y<-r*s||x>W+r*s||y>H+r*s) continue;
    const g=c.createRadialGradient(x,y,0,x,y,r*s); g.addColorStop(0,'rgba(38,58,22,.62)'); g.addColorStop(.55,'rgba(44,66,26,.4)'); g.addColorStop(1,'rgba(50,76,30,0)'); c.fillStyle=g; c.fillRect(x-r*s,y-r*s,2*r*s,2*r*s); }
  const stripes=(shape,ang,wid,a,b)=>{ c.save(); shape(); c.clip(); c.translate(X(0),Y(0)); c.rotate(-ang); const L=1400*s, w=wid*s; for(let i=-Math.ceil(1400/wid);i<1400/wid;i++){ c.fillStyle=i%2?a:b; c.fillRect(-L,i*w,2*L,w+.5); } c.restore(); };
  // driving range
  G.range.forEach(p=>{ soft(p); stroke('#76A54A',3); soft(p); fill('#86B455'); stripes(()=>soft(p),Math.PI/2,3.4,'rgba(255,255,220,.1)','rgba(20,60,10,.07)'); });
  // fairways with a first cut around them
  G.fairways.forEach(f=>{ soft(f.p); stroke('#72A146',7); });
  G.fairways.forEach(f=>{ soft(f.p); fill('#79AB45'); stripes(()=>soft(f.p),f.a,5.2,'rgba(240,255,200,.1)','rgba(26,70,12,.1)'); stripes(()=>soft(f.p),f.a+Math.PI/2,5.2,'rgba(240,255,200,.03)','rgba(26,70,12,.03)'); });
  // tees and greens
  G.tees.forEach(p=>{ poly(p); stroke('#79AB4A',3.4); poly(p); fill('#86B850'); stripes(()=>poly(p),.5,1.6,'rgba(255,255,225,.16)','rgba(20,60,10,.08)'); });
  G.greens.forEach((g,i)=>{ soft(g.p); stroke('#79AD4B',6); soft(g.p); stroke('#83B955',2.6); soft(g.p); fill('#93C865'); stripes(()=>soft(g.p),.6+i*.37,2,'rgba(255,255,235,.1)','rgba(30,90,20,.06)'); stripes(()=>soft(g.p),.6+i*.37+Math.PI/2,2,'rgba(255,255,235,.04)','rgba(30,90,20,.02)'); });
  // bunkers: longer grass lip, sand, shaded inner edge
  G.bunkers.forEach(p=>{ soft(p); stroke('#557F34',2.4); soft(p); fill('#EBDDB3'); c.save(); soft(p); c.clip(); c.translate(.5*s,.6*s); soft(p); stroke('rgba(134,104,52,.5)',1.5); c.restore();
    c.save(); soft(p); c.clip(); c.globalAlpha=.3; c.strokeStyle='#CDB986'; c.lineWidth=.12*s; for(let k=-40;k<40;k+=.5){ c.beginPath(); const x=X(p[0]+k),y=Y(p[1]); c.moveTo(x,y-40*s); c.lineTo(x+14*s,y+40*s); c.stroke(); } c.restore(); });
  // ponds: bank only, the water itself is a surface of its own in 3D
  G.water.forEach(p=>{ soft(p); stroke('#4E7433',5); soft(p); stroke('#7B7449',1.8); soft(p); fill('#2E6076'); });
  // cart paths, roads, parking
  G.paths.forEach(p=>{ open(p); stroke('rgba(40,60,20,.32)',3.5); }); G.paths.forEach(p=>{ open(p); stroke('#D5CBB4',2.5); });
  G.pave.forEach(p=>{ const k={deck:'#DCD3C0',walk:'#D9CFBC',yard:'#B9B2A3',asph:'#63676B'}[p.c]||'#CCC'; poly(p.p); stroke('rgba(40,50,25,.28)',1); poly(p.p); fill(k);
    if(p.c==='deck'||p.c==='walk'){ c.save(); poly(p.p); c.clip(); c.strokeStyle='rgba(120,104,76,.25)'; c.lineWidth=Math.max(.5,.07*s); for(let k2=-90;k2<80;k2+=1.5){ c.beginPath(); c.moveTo(X(k2),0); c.lineTo(X(k2),H); c.moveTo(0,Y(k2)); c.lineTo(W,Y(k2)); c.stroke(); } c.restore(); } });
  G.roads.forEach(p=>{ open(p); stroke('#CFC8B8',7.2); }); G.parking.forEach(p=>{ poly(p); stroke('#CFC8B8',1); });
  G.roads.forEach(p=>{ open(p); stroke('#5E6266',6.2); }); G.parking.forEach(p=>{ poly(p); fill('#66696D'); });
  c.strokeStyle='rgba(244,242,232,.9)'; c.lineWidth=.13*s; c.lineCap='butt'; G.stalls.forEach(q=>{ c.beginPath(); c.moveTo(X(q[0]),Y(q[1])); c.lineTo(X(q[2]),Y(q[3])); c.stroke(); });
  // courts
  G.aprons.forEach(a=>{ poly(a.p); stroke('rgba(30,45,20,.4)',.9); poly(a.p); fill({green:'#3F8A62',gray:'#5F6B70',blue:'#3F8A62'}[a.c]); });
  G.courts.forEach(q=>{ const P=[[q.p[0],q.p[1]],[q.p[2],q.p[3]],[q.p[4],q.p[5]],[q.p[6],q.p[7]]], l1=Math.hypot(P[1][0]-P[0][0],P[1][1]-P[0][1]), l2=Math.hypot(P[2][0]-P[1][0],P[2][1]-P[1][1]), K=l1>=l2?P:[P[1],P[2],P[3],P[0]];
    const at=(u,v)=>[X(lerp(lerp(K[0][0],K[1][0],u),lerp(K[3][0],K[2][0],u),v)),Y(lerp(lerp(K[0][1],K[1][1],u),lerp(K[3][1],K[2][1],u),v))];
    const ap=G.aprons.find(a=>inPoly((P[0][0]+P[2][0])/2,(P[0][1]+P[2][1])/2,a.p)), base=q.t===2?'#2F6FB0':ap&&ap.c==='gray'?'#77858B':'#4FA377';
    poly(q.p); fill(base); c.strokeStyle='rgba(255,255,255,.92)'; c.lineWidth=.1*s; const L=a=>{ c.beginPath(); a.forEach((z,i)=>{ const g=at(z[0],z[1]); i?c.lineTo(g[0],g[1]):c.moveTo(g[0],g[1]); }); c.stroke(); };
    L([[0,0],[1,0],[1,1],[0,1],[0,0]]);
    if(q.t===1){ L([[0,.125],[1,.125]]); L([[0,.875],[1,.875]]); L([[.231,.125],[.231,.875]]); L([[.769,.125],[.769,.875]]); L([[.231,.5],[.769,.5]]); }
    else { L([[.34,0],[.34,1]]); L([[.66,0],[.66,1]]); L([[0,.5],[.34,.5]]); L([[.66,.5],[1,.5]]); } });
  // pool
  poly(G.pool); stroke('#F3EEE2',1.5); poly(G.pool); fill('#37A9CF');
  return cv;
}
/* Flat drawing of the building roofs, for phones without 3D. */
function paintRoofs(cv,box){ const c=cv.getContext('2d'), s=cv.width/(box.x1-box.x0);
  G.structures.forEach(S=>S.parts.forEach(p=>{ if(p.chim||p.open) return; c.save(); c.translate((p.x-box.x0)*s,(box.y1-p.y)*s); c.rotate(-(p.rot||0)*D2R); c.shadowColor='rgba(20,30,15,.5)'; c.shadowBlur=3*s; c.shadowOffsetX=1.6*s; c.shadowOffsetY=-1.4*s;
    c.fillStyle=p.roof==='dome'?'#F4F7FA':p.color||(p.roof==='flat'?'#C9CDD1':'#5B6069'); c.fillRect(-p.w/2*s,-p.d/2*s,p.w*s,p.d*s); c.shadowColor='transparent'; if(p.rh){ c.strokeStyle='rgba(255,255,255,.3)'; c.lineWidth=.4*s; c.beginPath(); if(p.axis==='x'){ c.moveTo(-p.w/2*s,0); c.lineTo(p.w/2*s,0); } else { c.moveTo(0,-p.d/2*s); c.lineTo(0,p.d/2*s); } c.stroke(); } c.restore(); }));
}

/* ================= 3D: textures and materials ================= */
const lin=h=>new T.Color(h).convertSRGBToLinear(), WHITE='#ffffff';
function tex(cv,rx,ry,srgb){ const t=new T.CanvasTexture(cv); t.wrapS=t.wrapT=T.RepeatWrapping; if(rx) t.repeat.set(rx,ry||rx); if(srgb!==false) t.encoding=T.sRGBEncoding; t.anisotropy=Math.min(8,E.R.capabilities.getMaxAnisotropy()); return t; }
function can(w,h,f){ const c=document.createElement('canvas'); c.width=w; c.height=h; f(c.getContext('2d'),w,h); return c; }
function materials(){
  const R=rnd(77), v=(a,b)=>a+R()*(b-a);
  const brick=can(256,256,(c,w,h)=>{ c.fillStyle='#B9A797'; c.fillRect(0,0,w,h); const rh=16,bw=42.67; for(let r=0;r<16;r++) for(let i=-1;i<7;i++){ const k=v(.86,1.12); c.fillStyle='rgb('+[150*k,80*k,63*k].map(q=>q|0)+')'; c.fillRect(i*bw+(r%2?bw/2:0)+1,r*rh+1,bw-2.4,rh-2.4); } });
  const shingle=can(256,256,(c,w,h)=>{ c.fillStyle='#4B5058'; c.fillRect(0,0,w,h); for(let r=0;r<16;r++) for(let i=-1;i<9;i++){ const k=v(.82,1.16); c.fillStyle='rgb('+[86*k,92*k,101*k].map(q=>q|0)+')'; c.fillRect(i*32+(r%2?16:0)+.7,r*16+1.6,30.6,14.4); } });
  const seam=can(64,64,(c,w,h)=>{ c.fillStyle='#fff'; c.fillRect(0,0,w,h); c.fillStyle='#C4CAD0'; c.fillRect(0,0,5,h); c.fillStyle='#EDF0F2'; c.fillRect(5,0,4,h); });
  const ribs=can(64,64,(c,w,h)=>{ c.fillStyle='#F4F5F4'; c.fillRect(0,0,w,h); for(let i=0;i<4;i++){ c.fillStyle='#D5D9DA'; c.fillRect(i*16,0,4,h); } });
  const win=can(256,384,(c,w,h)=>{ c.fillStyle='#F4F0E6'; c.fillRect(0,0,w,h); const g=c.createLinearGradient(0,0,w,h); g.addColorStop(0,'#9DB8CF'); g.addColorStop(.42,'#4B6682'); g.addColorStop(.46,'#2C4058'); g.addColorStop(1,'#20303F'); c.fillStyle=g; for(let i=0;i<2;i++) for(let j=0;j<3;j++) c.fillRect(22+i*110,22+j*118,102,(j===2?342-236:110)); });
  const door=can(256,256,(c,w,h)=>{ c.fillStyle='#8D99A4'; c.fillRect(0,0,w,h); c.fillStyle='#DDE2E6'; c.fillRect(12,10,w-24,h-10); for(let i=0;i<5;i++){ c.fillStyle='#B4BDC5'; c.fillRect(12,10+i*50,w-24,5); } });
  const dome=can(512,256,(c,w,h)=>{ c.fillStyle='#FBFCFD'; c.fillRect(0,0,w,h); c.strokeStyle='rgba(150,166,184,.55)'; c.lineWidth=2.2; for(let i=-16;i<32;i++){ c.beginPath(); c.moveTo(i*32,0); c.lineTo(i*32+h*.9,h); c.moveTo(i*32,0); c.lineTo(i*32-h*.9,h); c.stroke(); } });
  const S=(o)=>new T.MeshStandardMaterial(Object.assign({vertexColors:true,roughness:.9,metalness:0},o));
  return { brick:S({map:tex(brick,1/2.56),roughness:.95}), cream:S({roughness:.85}), shingle:S({map:tex(shingle,1/3.6)}), seam:S({map:tex(seam,1/1.1),roughness:.45,metalness:.25}), metal:S({map:tex(ribs,1/2.4),roughness:.55}),
    win:S({map:tex(win),roughness:.22,metalness:.1,envMapIntensity:1.5}), door:S({map:tex(door),roughness:.6}), dome:S({map:tex(dome),roughness:.5,emissive:lin('#DDE7F2'),emissiveIntensity:.12}) };
}

/* ---------- mesh building: everything is added in metres (x east, y north, z up) ---------- */
function Mesher(){
  const B={}, memo={};
  const get=k=>B[k]||(B[k]={p:[],n:[],u:[],c:[]});
  return {
    B, quad(k,P,uv,hex,nrm){ const b=get(k), a=P[0],e=P[1],f=P[2]; let n=nrm;
      if(!n){ const ux=e[0]-a[0],uy=e[1]-a[1],uz=e[2]-a[2],vx=f[0]-a[0],vy=f[1]-a[1],vz=f[2]-a[2]; n=[uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx]; const l=Math.hypot(n[0],n[1],n[2])||1; n=[n[0]/l,n[1]/l,n[2]/l]; }
      const col=memo[hex]||(memo[hex]=lin(hex||WHITE)), idx=P.length===4?[0,1,2,0,2,3]:[0,1,2];
      idx.forEach(i=>{ const q=P[i]; b.p.push(q[0],q[2],-q[1]); b.n.push(n[0],n[2],-n[1]); const w=uv?uv[i]:[0,0]; b.u.push(w[0],w[1]); b.c.push(col.r,col.g,col.b); }); },
    group(mats,shadow){ const g=new T.Group(); for(const k in B){ const b=B[k], q=new T.BufferGeometry(); q.setAttribute('position',new T.Float32BufferAttribute(b.p,3)); q.setAttribute('normal',new T.Float32BufferAttribute(b.n,3)); q.setAttribute('uv',new T.Float32BufferAttribute(b.u,2)); q.setAttribute('color',new T.Float32BufferAttribute(b.c,3));
      const m=new T.Mesh(q,mats[k]); m.castShadow=m.receiveShadow=shadow!==false; g.add(m); } return g; }
  };
}
function addPart(Q,p){
  const a=(p.rot||0)*D2R, co=Math.cos(a), si=Math.sin(a), P=(u,v,z)=>[p.x+u*co-v*si,p.y+u*si+v*co,z];
  const W=p.w/2, H=p.d/2, h=p.h, wall={brick:['brick','#FFFFFF'],cream:['cream','#E9E1D0'],metal:['metal','#D9DDDC']}[p.wall]||['cream','#E9E1D0'];
  const rect=(k,A,B,z0,z1,hex,us)=>{ const L=Math.hypot(B[0]-A[0],B[1]-A[1]); Q.quad(k,[[A[0],A[1],z0],[B[0],B[1],z0],[B[0],B[1],z1],[A[0],A[1],z1]],us||[[0,z0],[L,z0],[L,z1],[0,z1]],hex); };
  const boxAt=(k,u0,v0,u1,v1,z0,z1,hex,top)=>{ const c=[P(u0,v0,0),P(u1,v0,0),P(u1,v1,0),P(u0,v1,0)]; for(let i=0;i<4;i++) rect(k,c[i],c[(i+1)%4],z0,z1,hex); Q.quad(top||k,[P(u0,v0,z1),P(u1,v0,z1),P(u1,v1,z1),P(u0,v1,z1)],[[u0,v0],[u1,v0],[u1,v1],[u0,v1]],hex); };
  if(p.roof==='dome'){ dome(Q,p,P,W,H,h); return; }
  const sides=[[[-W,-H],[W,-H],[0,-1]],[[W,-H],[W,H],[1,0]],[[W,H],[-W,H],[0,1]],[[-W,H],[-W,-H],[-1,0]]];
  if(p.open){ const n=Math.max(2,Math.round(p.w/3.4)), m=Math.max(2,Math.round(p.d/3.4)), cols=[]; for(let i=0;i<n;i++) cols.push([-W+.35+i*(p.w-.7)/(n-1),-H+.35],[-W+.35+i*(p.w-.7)/(n-1),H-.35]); for(let j=1;j<m-1;j++) cols.push([-W+.35,-H+.35+j*(p.d-.7)/(m-1)],[W-.35,-H+.35+j*(p.d-.7)/(m-1)]);
    cols.forEach(c=>{ const r=.26; for(let i=0;i<8;i++){ const t0=i/8*Math.PI*2,t1=(i+1)/8*Math.PI*2; rect('cream',P(c[0]+Math.cos(t0)*r,c[1]+Math.sin(t0)*r,0),P(c[0]+Math.cos(t1)*r,c[1]+Math.sin(t1)*r,0),0,h-.5,'#FBF8F0'); } });
    boxAt('cream',-W,-H,W,H,h-.55,h,p.color||'#F3EEE2');
  } else sides.forEach((q,si2)=>{
    const A=P(q[0][0],q[0][1],0), B=P(q[1][0],q[1][1],0), L=Math.hypot(B[0]-A[0],B[1]-A[1]), N=[q[2][0]*co-q[2][1]*si,q[2][0]*si+q[2][1]*co];
    rect(wall[0],A,B,0,h,wall[1]);
    if(p.chim) return;
    const out=(f,z0,z1,d,k,hex,f1,uv)=>{ const u0=f,u1=f1, a0=[lerp(A[0],B[0],u0)+N[0]*d,lerp(A[1],B[1],u0)+N[1]*d], b0=[lerp(A[0],B[0],u1)+N[0]*d,lerp(A[1],B[1],u1)+N[1]*d]; Q.quad(k,[[a0[0],a0[1],z0],[b0[0],b0[1],z0],[b0[0],b0[1],z1],[a0[0],a0[1],z1]],uv||[[0,0],[1,0],[1,1],[0,1]],hex); };
    if(p.wall!=='metal'){ out(0,0,.7,.06,'cream','#CFC6B4',1); out(0,h-.55,h,.1,'cream','#FBF8F0',1); }
    if(p.bays&&si2===2){ for(let i=0;i<p.bays;i++) out((i+.14)/p.bays,0,h*.74,.07,'door','#FFFFFF',(i+.86)/p.bays); return; }
    if(p.win){ const fl=(h-1)/p.win, n=Math.max(1,Math.floor(L/3.1)); for(let j=0;j<p.win;j++) for(let i=0;i<n;i++){ const w=.72/L, m=(i+.5)/n, z=.9+j*fl+fl*.14, tall=fl*.66; out(m-w,z,z+tall,.07,'win','#FFFFFF',m+w); } }
  });
  const ov=p.over||0, roofHex=p.color||'#FFFFFF', rk=p.seam?'seam':'shingle';
  const X0=-W-ov,X1=W+ov,Y0=-H-ov,Y1=H+ov;
  const slope=(pts)=>{ const A=pts[0],B=pts[1],L=Math.hypot(B[0]-A[0],B[1]-A[1])||1, ex=[(B[0]-A[0])/L,(B[1]-A[1])/L]; const uv=pts.map(q=>{ const dx=q[0]-A[0],dy=q[1]-A[1], along=dx*ex[0]+dy*ex[1], up=Math.hypot(dx-along*ex[0],dy-along*ex[1],q[2]-A[2]); return [along,up]; }); Q.quad(rk,pts,uv,roofHex); };
  const fascia=()=>{ const c=[P(X0,Y0,0),P(X1,Y0,0),P(X1,Y1,0),P(X0,Y1,0)]; for(let i=0;i<4;i++) rect('cream',c[i],c[(i+1)%4],h-.28,h+.02,'#F7F3E8'); Q.quad('cream',[P(X0,Y1,h-.28),P(X1,Y1,h-.28),P(X1,Y0,h-.28),P(X0,Y0,h-.28)],null,'#DAD3C4'); };
  if(p.roof==='flat'){
    const pt=p.chim?.0:.75; if(p.chim){ boxAt('cream',-W-.15,-H-.15,W+.15,H+.15,h,h+.35,'#D8CFBE'); return; }
    if(p.open){ return; }
    Q.quad('cream',[P(-W,-H,h),P(W,-H,h),P(W,H,h),P(-W,H,h)],null,p.color||'#D3D6D8');
    const t=.32, pk=p.rail?'#FFFFFF':'#EDE6D7'; [[-W,-H,W,-H+t],[-W,H-t,W,H],[-W,-H+t,-W+t,H-t],[W-t,-H+t,W,H-t]].forEach(b=>boxAt('cream',b[0],b[1],b[2],b[3],h,h+pt,pk));
    for(let i=0;i<(p.rtu||0);i++){ const u=p.w>=p.d?lerp(-W*.62,W*.62,p.rtu>1?i/(p.rtu-1):.5):0, v=p.w>=p.d?0:lerp(-H*.6,H*.6,p.rtu>1?i/(p.rtu-1):.5); boxAt('cream',u-1.5,v-1,u+1.5,v+1,h,h+1.5,'#AEB7BF'); boxAt('cream',u-.7,v-.7,u+.7,v+.7,h+1.5,h+1.75,'#59636E'); }
  } else if(p.roof==='gable'){
    fascia(); const ax=p.axis==='x', z=h+p.rh;
    if(ax){ slope([P(X0,Y0,h),P(X1,Y0,h),P(X1,0,z),P(X0,0,z)]); slope([P(X1,Y1,h),P(X0,Y1,h),P(X0,0,z),P(X1,0,z)]); if(!p.inset) [[-W,1],[W,-1]].forEach(e=>Q.quad(wall[0],e[1]>0?[P(e[0],H,h),P(e[0],-H,h),P(e[0],0,z-.15)]:[P(e[0],-H,h),P(e[0],H,h),P(e[0],0,z-.15)],[[0,0],[p.d,0],[p.d/2,p.rh]],wall[1])); }
    else { slope([P(X1,Y0,h),P(X1,Y1,h),P(0,Y1,z),P(0,Y0,z)]); slope([P(X0,Y1,h),P(X0,Y0,h),P(0,Y0,z),P(0,Y1,z)]); [[-H,1],[H,-1]].forEach(e=>{ Q.quad(wall[0],e[1]>0?[P(-W,e[0],h),P(W,e[0],h),P(0,e[0],z-.15)]:[P(W,e[0],h),P(-W,e[0],h),P(0,e[0],z-.15)],[[0,0],[p.w,0],[p.w/2,p.rh]],wall[1]);
      if(p.wall==='brick'&&p.rh>4){ const o=e[0]+(e[1]>0?-.08:.08), u=e[1]>0?1:-1; Q.quad('win',[P(-1.1*u,o,h+.9),P(1.1*u,o,h+.9),P(1.1*u,o,h+3.1),P(-1.1*u,o,h+3.1)],[[0,0],[1,0],[1,1],[0,1]]); } }); }
    if(p.dormer&&ax) for(const sgn of [-1,1]) for(let i=0;i<p.dormer;i++){ const u=lerp(-W*.5,W*.5,p.dormer>1?i/(p.dormer-1):.5), vf=sgn*H*.7, zb=h+p.rh*(1-.7)-.2, vb=sgn*H*.12, s=-sgn;
      const c=(du,v,z2)=>P(u+du*s,v,z2); Q.quad('cream',[c(1.15,vf,zb),c(-1.15,vf,zb),c(-1.15,vf,zb+2),c(1.15,vf,zb+2)].reverse(),null,'#FBF8F0'); Q.quad('cream',[c(1.15,vf,zb+2),c(-1.15,vf,zb+2),c(0,vf,zb+3)].reverse(),null,'#FBF8F0');
      const o=vf+sgn*.06; Q.quad('win',[c(.72,o,zb+.3),c(-.72,o,zb+.3),c(-.72,o,zb+1.9),c(.72,o,zb+1.9)].reverse(),[[1,0],[0,0],[0,1],[1,1]].reverse());
      const sl=(d)=>{ const A=c(1.4*d,vf+sgn*.25,zb+1.85),B=c(1.4*d,vb,zb+1.85),C=c(0,vb,zb+3.05),D=c(0,vf+sgn*.25,zb+3.05); slope(d>0?[B,A,D,C]:[A,B,C,D]); }; sl(1); sl(-1);
      for(const d of [1,-1]) Q.quad('cream',d>0?[c(1.15,vb,zb),c(1.15,vf,zb),c(1.15,vf,zb+2),c(1.15,vb,zb+2)]:[c(-1.15,vf,zb),c(-1.15,vb,zb),c(-1.15,vb,zb+2),c(-1.15,vf,zb+2)],null,'#F1ECE0'); }
  } else if(p.roof==='hip'){
    fascia(); const i=Math.min(X1-X0,Y1-Y0)/2, z=h+p.rh, lx=(X1-X0)>=(Y1-Y0), a1=lx?P(X0+i,0,z):P(0,Y0+i,z), a2=lx?P(X1-i,0,z):P(0,Y1-i,z), c=[P(X0,Y0,h),P(X1,Y0,h),P(X1,Y1,h),P(X0,Y1,h)];
    if(lx){ slope([c[0],c[1],a2,a1]); slope([c[1],c[2],a2]); slope([c[2],c[3],a1,a2]); slope([c[3],c[0],a1]); }
    else { slope([c[0],c[1],a1]); slope([c[1],c[2],a2,a1]); slope([c[2],c[3],a2]); slope([c[3],c[0],a1,a2]); }
  }
}
/* Air-supported dome: a rounded rectangle that swells up and in, seams showing. */
function dome(Q,p,P,W,H,h){
  const r=Math.min(W,H)*.5, ring=[], arc=(cx,cy,a0)=>{ for(let i=0;i<=9;i++){ const a=a0+i/9*Math.PI/2; ring.push([cx+Math.cos(a)*r,cy+Math.sin(a)*r]); } };
  arc(W-r,H-r,0); arc(-W+r,H-r,Math.PI/2); arc(-W+r,-H+r,Math.PI); arc(W-r,-H+r,-Math.PI/2);
  const N=ring.length, NV=14, f=(i,j)=>{ const q=ring[(i+N)%N], t=clamp(j,0,NV)/NV*Math.PI/2, k=Math.pow(Math.cos(t),.62); return [q[0]*k,q[1]*k,h*Math.pow(Math.sin(t),.72)]; };
  const nrm=(i,j)=>{ if(j>=NV) return [0,0,1]; const a=f(i-1,j),b=f(i+1,j),c=f(i,Math.max(0,j-.5)),d=f(i,j+.5), u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], v=[d[0]-c[0],d[1]-c[1],d[2]-c[2]]; let n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]; const l=Math.hypot(n[0],n[1],n[2])||1, g=(p.rot||0)*D2R; n=n.map(x=>x/l); return [n[0]*Math.cos(g)-n[1]*Math.sin(g),n[0]*Math.sin(g)+n[1]*Math.cos(g),n[2]]; };
  const b=Q.B.dome||(Q.B.dome={p:[],n:[],u:[],c:[]});
  for(let j=0;j<NV;j++) for(let i=0;i<N;i++) [[i,j],[i+1,j],[i+1,j+1],[i,j],[i+1,j+1],[i,j+1]].forEach(k=>{ const q=f(k[0],k[1]), w=P(q[0],q[1],q[2]), n=nrm(k[0],k[1]); b.p.push(w[0],w[2],-w[1]); b.n.push(n[0],n[2],-n[1]); b.u.push((q[0]+q[2]*.3)/26,(q[1]+q[2])/13); b.c.push(1,1,1); });
}

/* ---------- trees, cars, flags, fences ---------- */
function blobTree(pine,fine){
  const parts=[], R=rnd(pine?5:9), pos=[],nor=[],col=[], c=new T.Color();
  const push=(g,cx,cy,cz,r,sq,base,top)=>{ g=g.index?g.toNonIndexed():g; const a=g.attributes.position; const jig=new Map();
    for(let i=0;i<a.count;i++){ let x=a.getX(i),y=a.getY(i),z=a.getZ(i); const k=[x,y,z].map(q=>q.toFixed(3)).join(); if(!jig.has(k)) jig.set(k,fine?.88+R()*.2:.84+R()*.3); const j=jig.get(k); const X=cx+x*r*j, Y=cy+y*r*j*sq, Z=cz+z*r*j; pos.push(X,Y,Z);
      const nx=x*.9+X*.5, ny=y*.9+.45, nz=z*.9+Z*.5, l=Math.hypot(nx,ny,nz); nor.push(nx/l,ny/l,nz/l); const t=clamp((Y-base)/(top-base),0,1), q=.42+.62*t; c.setRGB(q,q,q); col.push(c.r,c.g,c.b); } };
  const ico=new T.IcosahedronGeometry(1,fine?2:1);
  if(pine){ [[0,1.0,0,.78,1.15],[.1,1.9,0,.62,1.15],[0,2.75,.05,.42,1.3]].forEach(b=>push(ico,b[0],b[1],b[2],b[3],b[4],.3,3.2)); }
  else { const n=fine?6:HQ?5:4; push(ico,0,1.28,0,.8,.86,.5,2.1); for(let i=0;i<n;i++){ const a=i/n*6.283+.4; push(ico,Math.cos(a)*.5,1.02+R()*.3,Math.sin(a)*.5,.52+R()*.12,.85,.5,2.1); } }
  const tr=new T.CylinderGeometry(.06,.1,pine?1:.9,6).toNonIndexed(), a=tr.attributes.position, nn=tr.attributes.normal; for(let i=0;i<a.count;i++){ pos.push(a.getX(i),a.getY(i)+.4,a.getZ(i)); nor.push(nn.getX(i),nn.getY(i),nn.getZ(i)); col.push(.5,.33,.2); }
  const g=new T.BufferGeometry(); g.setAttribute('position',new T.Float32BufferAttribute(pos,3)); g.setAttribute('normal',new T.Float32BufferAttribute(nor,3)); g.setAttribute('color',new T.Float32BufferAttribute(col,3)); return g;
}
function addTrees(scene){
  // trees around the buildings get more leaves on a laptop, where you zoom in on them
  const L=[[],[],[],[]], by=(x,y)=>HQ&&x>-95&&x<205&&y>-285&&y<110; for(let i=0;i<G.trees.length;i+=4) L[G.trees[i+3]+(by(G.trees[i],G.trees[i+1])?2:0)].push(i);
  const R=rnd(42), m=new T.Matrix4(), q=new T.Quaternion(), up=new T.Vector3(0,1,0), s=new T.Vector3(), p=new T.Vector3(), c=new T.Color();
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:1,envMapIntensity:.5});
  // leaf speckle, so crowns don't look like plastic up close
  mat.onBeforeCompile=s=>{ s.uniforms.nz={value:E.nz}; s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>','#include <begin_vertex>\nvL=(instanceMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vL;uniform sampler2D nz;').replace('#include <color_fragment>','#include <color_fragment>\nfloat l1=texture2D(nz,vL.xz*.016+vL.y*.011).r,l2=texture2D(nz,vL.zy*.03+vL.x*.007).r;diffuseColor.rgb*=.62+.5*l1+.34*l2;'); };
  const broad=['#5E8A38','#6B9640','#54803A','#789C42','#4E7A35'], pine=['#3E6636','#466F3B','#375C33'];
  L.forEach((ids,q4)=>{ if(!ids.length) return; const k=q4%2, im=new T.InstancedMesh(blobTree(k,q4>1),mat,ids.length); im.castShadow=true; im.receiveShadow=true; im.frustumCulled=false;
    ids.forEach((i,j)=>{ const r=G.trees[i+2], h=r*(.86+R()*.3); p.set(G.trees[i],0,-G.trees[i+1]); q.setFromAxisAngle(up,R()*6.283); s.set(r*(.95+R()*.1),k?h*1.05:h*1.02,r*(.95+R()*.1)); m.compose(p,q,s); im.setMatrixAt(j,m); const P=k?pine:broad; c.copy(lin(P[Math.floor(R()*P.length)])); const f=.9+R()*.22; c.r*=f; c.g*=f; c.b*=f; im.setColorAt(j,c); }); scene.add(im); });
}
function addCars(scene){
  const pos=[],nor=[],col=[]; const bx=(w,h,d,y,k,t)=>{ const g=new T.BoxGeometry(w,h,d).toNonIndexed(), a=g.attributes.position, n=g.attributes.normal; for(let i=0;i<a.count;i++){ const top=a.getY(i)>0?t:1; pos.push(a.getX(i)*top,a.getY(i)+y,a.getZ(i)*(top<1?.9:1)); nor.push(n.getX(i),n.getY(i),n.getZ(i)); col.push(k,k,k*1.02); } };
  bx(4.5,.72,1.85,.66,1,1); bx(2.5,.62,1.66,1.32,.2,.78); bx(1.85,.06,1.45,1.66,.95,1);
  const g=new T.BufferGeometry(); g.setAttribute('position',new T.Float32BufferAttribute(pos,3)); g.setAttribute('normal',new T.Float32BufferAttribute(nor,3)); g.setAttribute('color',new T.Float32BufferAttribute(col,3));
  const im=new T.InstancedMesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.35,metalness:.2}),G.cars.length), m=new T.Matrix4(), q=new T.Quaternion(), c=new T.Color(), C=['#F2F3F4','#2B3038','#9AA3AB','#C9CED2','#23395B','#7A2A26','#E9E4D8','#555D66'];
  G.cars.forEach((k,i)=>{ q.setFromAxisAngle(new T.Vector3(0,1,0),k[2]*D2R); m.compose(new T.Vector3(k[0],0,-k[1]),q,new T.Vector3(1,1,1)); im.setMatrixAt(i,m); im.setColorAt(i,lin(C[k[3]])); }); im.castShadow=im.receiveShadow=true; im.frustumCulled=false; scene.add(im);
}
function addSmall(scene){
  // flagsticks (taller than life so they read from the air)
  const Q=Mesher(), mats={pole:new T.MeshStandardMaterial({vertexColors:true,roughness:.6}),flag:new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.8}),net:new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:1})};
  G.holes.forEach(h=>{ const x=h.at[0],y=h.at[1],r=.13,z=7.5; for(let i=0;i<4;i++){ const a=i*Math.PI/2,b=a+Math.PI/2; Q.quad('pole',[[x+Math.cos(a)*r,y+Math.sin(a)*r,0],[x+Math.cos(b)*r,y+Math.sin(b)*r,0],[x+Math.cos(b)*r,y+Math.sin(b)*r,z],[x+Math.cos(a)*r,y+Math.sin(a)*r,z]],null,'#FFFFFF'); }
    Q.quad('flag',[[x,y,z],[x+3.4,y+.5,z-1],[x,y,z-2]],null,h.n<10?'#D23B2F':'#F2C230'); });
  G.courts.forEach(q=>{ const P=[0,1,2,3].map(i=>[q.p[i*2],q.p[i*2+1]]), l1=Math.hypot(P[1][0]-P[0][0],P[1][1]-P[0][1]), l2=Math.hypot(P[2][0]-P[1][0],P[2][1]-P[1][1]), K=l1>=l2?P:[P[1],P[2],P[3],P[0]], m=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2], A=m(K[0],K[1]), B=m(K[3],K[2]); Q.quad('net',[[A[0],A[1],0],[B[0],B[1],0],[B[0],B[1],1.05],[A[0],A[1],1.05]],null,'#3A4348'); Q.quad('net',[[A[0],A[1],.95],[B[0],B[1],.95],[B[0],B[1],1.1],[A[0],A[1],1.1]],null,'#FFFFFF'); });
  scene.add(Q.group(mats));
  // court fences
  const F=Mesher(); G.aprons.forEach(a=>{ for(let i=0;i<4;i++){ const j=(i+1)%4; F.quad('f',[[a.p[i*2],a.p[i*2+1],0],[a.p[j*2],a.p[j*2+1],0],[a.p[j*2],a.p[j*2+1],3],[a.p[i*2],a.p[i*2+1],3]],null,'#1F3A32'); } });
  scene.add(F.group({f:new T.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.2,side:T.DoubleSide,depthWrite:false})},false));
}

/* ---------- the scene ---------- */
function shapeOf(p){ const n=p[0]===p[p.length-2]&&p[1]===p[p.length-1]?p.length-2:p.length, s=new T.Shape(); for(let i=0;i<n;i+=2) i?s.lineTo(p[i],p[i+1]):s.moveTo(p[i],p[i+1]); return s; }
function smooth(p){ const n=(p[0]===p[p.length-2]&&p[1]===p[p.length-1]?p.length-2:p.length)/2,o=[]; for(let i=0;i<n;i++){ const a=[p[i*2],p[i*2+1]],j=(i+1)%n,b=[p[j*2],p[j*2+1]]; o.push(a[0]*.75+b[0]*.25,a[1]*.75+b[1]*.25,a[0]*.25+b[0]*.75,a[1]*.25+b[1]*.75); } return o; }
function flatGeo(p){ const g=new T.ShapeGeometry(shapeOf(p)), a=g.attributes.position, n=g.attributes.normal; for(let i=0;i<a.count;i++){ const y=a.getY(i); a.setXYZ(i,a.getX(i),0,-y); n.setXYZ(i,0,1,0); } return g; }
function bounds(p){ let a=1e9,b=1e9,c=-1e9,d=-1e9; for(let i=0;i<p.length;i+=2){ a=Math.min(a,p[i]);c=Math.max(c,p[i]);b=Math.min(b,p[i+1]);d=Math.max(d,p[i+1]); } return {x0:a,y0:b,x1:c,y1:d}; }
function build(){
  const canvas=document.createElement('canvas'); canvas.className='gm-cv';
  const R=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});
  R.outputEncoding=T.sRGBEncoding; R.toneMapping=T.ACESFilmicToneMapping; R.toneMappingExposure=.9; R.shadowMap.enabled=true; R.shadowMap.type=T.PCFSoftShadowMap; R.shadowMap.autoUpdate=false; R.setClearColor(0,0);
  const scene=new T.Scene(), cam=new T.PerspectiveCamera(30,1,5,5000);
  E={canvas,R,scene,cam,ray:new T.Raycaster(),structs:{},own:new T.Group(),glow:new T.Group(),dirty:true};
  // soft sky light
  const sky=new T.Scene(), sg=new T.SphereGeometry(50,24,16), sc=[], a=sg.attributes.position, hi=lin('#8FB8E6'), mid=lin('#F3EFE4'), lo=lin('#6E7F55'), k=new T.Color(); for(let i=0;i<a.count;i++){ const y=a.getY(i)/50; k.copy(mid).lerp(y>0?hi:lo,Math.pow(Math.abs(y),.55)); sc.push(k.r,k.g,k.b); } sg.setAttribute('color',new T.Float32BufferAttribute(sc,3)); sky.add(new T.Mesh(sg,new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide})));
  const pm=new T.PMREMGenerator(R); scene.environment=pm.fromScene(sky,.03).texture; pm.dispose();
  const sun=new T.DirectionalLight('#FFF0D2',1.95); sun.castShadow=true; sun.shadow.mapSize.set(QL.shadow,QL.shadow); sun.shadow.bias=-.0006; sun.shadow.normalBias=.35; sun.shadow.radius=HQ?2.4:1.6; scene.add(sun,sun.target); E.sun=sun;
  scene.add(new T.HemisphereLight('#D6E6FF','#7B8C55',.3));
  // ground: one surface, two pictures. The fine one covers the buildings.
  const SB=E.SB=bounds(G.slab), big=Math.min(R.capabilities.maxTextureSize,QL.world), t0=new T.CanvasTexture(paint(SB,big)), t1=new T.CanvasTexture(paint(CAMPUS,Math.min(R.capabilities.maxTextureSize,QL.fine)));
  [t0,t1].forEach(t=>{ t.encoding=T.sRGBEncoding; t.anisotropy=Math.min(16,R.capabilities.getMaxAnisotropy()); });
  const nz=new T.CanvasTexture(noiseCanvas(256,3,0,255)); nz.wrapS=nz.wrapT=T.RepeatWrapping; E.nz=nz;
  const gm=new T.MeshStandardMaterial({map:t0,roughness:1,envMapIntensity:.32,color:new T.Color(.84,.84,.82)});
  gm.onBeforeCompile=s=>{ s.uniforms.fine={value:t1}; s.uniforms.nz={value:nz}; s.uniforms.fb={value:new T.Vector4(CAMPUS.x0,CAMPUS.y0,CAMPUS.x1-CAMPUS.x0,CAMPUS.y1-CAMPUS.y0)};
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vG;').replace('#include <begin_vertex>','#include <begin_vertex>\nvG=vec2(position.x,-position.z);');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vG;uniform sampler2D fine;uniform sampler2D nz;uniform vec4 fb;').replace('#include <map_fragment>',
      'vec4 gc=texture2D(map,vUv);vec2 fq=(vG-fb.xy)/fb.zw;vec2 fe=min(fq,1.-fq);float fm=smoothstep(0.,.02,min(fe.x,fe.y));if(fm>0.)gc=mix(gc,texture2D(fine,clamp(fq,0.,1.)),fm);'+
      'float gr=smoothstep(.0,.05,gc.g-max(gc.r,gc.b));float n1=texture2D(nz,vG*.11).r,n2=texture2D(nz,vG*.031+.3).r,n3=texture2D(nz,vG*.5).r;gc.rgb*=1.+gr*((n1-.5)*.34+(n2-.5)*.3+(n3-.5)*.22);diffuseColor*=vec4(gc.rgb,1.);'); };
  const gg=flatGeo(G.slab), gp=gg.attributes.position, gu=gg.attributes.uv; for(let i=0;i<gp.count;i++) gu.setXY(i,(gp.getX(i)-SB.x0)/(SB.x1-SB.x0),(-gp.getZ(i)-SB.y0)/(SB.y1-SB.y0));
  const ground=new T.Mesh(gg,gm); ground.receiveShadow=true; scene.add(ground); E.ground=ground;
  // cut edge of the model
  const S=Mesher(), n=G.slab.length/2, sgn=T.ShapeUtils.isClockWise(shapeOf(G.slab).getPoints())?-1:1; const bands=[[0,-1.4,'#5C7F38','#4E6B30'],[-1.4,-5,'#8A6A48','#7A5C3E'],[-5,-20,'#745638','#4F3A28']];
  for(let i=0;i<n;i++){ const j=(i+1)%n, A=[G.slab[i*2],G.slab[i*2+1]],B=[G.slab[j*2],G.slab[j*2+1]], P=sgn>0?[A,B]:[B,A]; bands.forEach(b=>S.quad('e',[[P[0][0],P[0][1],b[1]],[P[1][0],P[1][1],b[1]],[P[1][0],P[1][1],b[0]],[P[0][0],P[0][1],b[0]]],null,b[2])); }
  scene.add(S.group({e:new T.MeshStandardMaterial({vertexColors:true,roughness:1})},false));
  // soft shadow under the model
  const sw=512, pad=150, sh=can(sw,sw,(c,w)=>{ const s=w/(Math.max(SB.x1-SB.x0,SB.y1-SB.y0)+2*pad), cx=(SB.x0+SB.x1)/2, cy=(SB.y0+SB.y1)/2; c.shadowColor='rgba(20,34,58,.55)'; c.shadowBlur=34; c.shadowOffsetX=2000; c.translate(-2000,0); c.beginPath(); for(let i=0;i<G.slab.length;i+=2) c.lineTo(w/2+(G.slab[i]-cx)*s,w/2-(G.slab[i+1]-cy)*s); c.fill(); });
  const sz=Math.max(SB.x1-SB.x0,SB.y1-SB.y0)+2*pad, sp=new T.Mesh(new T.PlaneGeometry(sz,sz),new T.MeshBasicMaterial({map:new T.CanvasTexture(sh),transparent:true,depthWrite:false,toneMapped:false})); sp.rotation.x=-Math.PI/2; sp.position.set((SB.x0+SB.x1)/2+14,-21,-(SB.y0+SB.y1)/2-10); scene.add(sp);
  // water
  const rip=can(256,256,(c,w,h)=>{ const d=c.createImageData(w,h), f=(x,y)=>{ let v=0; [[3,2,1,.3],[5,-4,.6,1.7],[-7,6,.42,4],[9,11,.28,2.2],[2,-9,.5,5]].forEach(q=>v+=q[2]*Math.sin((x*q[0]+y*q[1])/w*6.283+q[3])); return v; }; for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const dx=f(x+1,y)-f(x-1,y),dy=f(x,y+1)-f(x,y-1),i=(y*w+x)*4; d.data[i]=128-dx*190; d.data[i+1]=128-dy*190; d.data[i+2]=255; d.data[i+3]=255; } c.putImageData(d,0,0); });
  const wat=(p,hex,rep,y,rough)=>{ const g=flatGeo(smooth(p)), a=g.attributes.position,u=g.attributes.uv; for(let i=0;i<a.count;i++) u.setXY(i,a.getX(i)/rep,-a.getZ(i)/rep); const nm=new T.CanvasTexture(rip); nm.wrapS=nm.wrapT=T.RepeatWrapping; const m=new T.Mesh(g,new T.MeshStandardMaterial({color:lin(hex),roughness:rough,metalness:.05,normalMap:nm,normalScale:new T.Vector2(.22,.22),envMapIntensity:1.5})); m.position.y=y; m.receiveShadow=true; scene.add(m); };
  G.water.forEach(p=>wat(p,'#2C6C86',16,.12,.1));
  { const g=flatGeo(G.pool), a=g.attributes.position,u=g.attributes.uv; for(let i=0;i<a.count;i++) u.setXY(i,a.getX(i)/7,-a.getZ(i)/7); const nm=new T.CanvasTexture(rip); nm.wrapS=nm.wrapT=T.RepeatWrapping; const m=new T.Mesh(g,new T.MeshStandardMaterial({color:lin('#2FB3DA'),roughness:.12,normalMap:nm,normalScale:new T.Vector2(.18,.18),envMapIntensity:1.2})); m.position.y=.1; m.receiveShadow=true; scene.add(m); }
  // buildings
  const base=E.mats=materials();
  G.structures.forEach(s=>{ const Q=Mesher(); s.parts.forEach(p=>addPart(Q,p)); const mats={}; for(const k in base) mats[k]=base[k].clone(); const g=Q.group(mats); g.userData={id:s.id,mats}; g.traverse(o=>{ if(o.isMesh) o.userData.sid=s.id; }); scene.add(g); E.structs[s.id]=g; });
  scene.add(E.own,E.glow); addTrees(scene); addCars(scene); addSmall(scene);
  canvas.addEventListener('webglcontextlost',e=>{ e.preventDefault(); const h=M&&M.host,d=M&&M.data; E=null; M=null; if(h&&h.isConnected) setTimeout(()=>map3dMount(h,d),400); });
  return E;
}
/* His own placed buildings, and the colored glow on the ground. */
function syncModels(){
  if(!E||!M) return;
  const wipe=g=>{ while(g.children.length){ const c=g.children[0]; g.remove(c); c.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); } }; wipe(E.own); wipe(E.glow);
  M.P.filter(needsModel).forEach(o=>{ const Q=Mesher(); modelParts(o).forEach(p=>addPart(Q,p)); const mats={}; for(const k in E.mats) mats[k]=E.mats[k].clone(); const g=Q.group(mats); g.userData={id:null,mats,place:o}; g.traverse(q=>{ if(q.isMesh) q.userData.place=o; }); E.own.add(g); });
  const worst=id=>M.P.filter(o=>o.s===id).sort((a,b)=>PRI[a.status]-PRI[b.status])[0];
  const glow=(parts,hex,str)=>parts.filter(p=>!p.chim).forEach(p=>{ const pad=6.5, g=new T.PlaneGeometry(p.w+2*pad,p.d+2*pad), m=new T.Mesh(g,new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{c:{value:new T.Color(hex)},s:{value:new T.Vector2(p.w/2,p.d/2)},a:{value:str}},vertexShader:'varying vec2 q;void main(){q=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 q;uniform vec2 s;uniform vec3 c;uniform float a;void main(){vec2 d=abs(q)-s;float f=length(max(d,0.));gl_FragColor=vec4(c,a*pow(max(0.,1.-f/6.5),1.8));}'})); m.rotation.set(-Math.PI/2,0,(p.rot||0)*D2R); m.position.set(p.x,.3,-p.y); m.renderOrder=2; E.glow.add(m); });
  G.structures.forEach(s=>{ const w=worst(s.id), sel=M.sel&&M.sel.s===s.id; if(sel) glow(s.parts,'#FFE08A',.8); else if(w&&w.status!=='ok') glow(s.parts,ST_COL[w.status],.62); tint(E.structs[s.id],w&&M.tint?ST_COL[w.status]:null); });
  E.own.children.forEach(g=>{ const o=g.userData.place; if(M.sel===o) glow(modelParts(o),'#FFE08A',.8); else if(o.status!=='ok') glow(modelParts(o),ST_COL[o.status],.62); tint(g,M.tint?ST_COL[o.status]:null); });
  E.R.shadowMap.needsUpdate=true; kick();
}
function tint(g,hex){ const m=g.userData.mats; for(const k in m){ if(hex){ m[k].color.copy(lin(hex)).lerp(new T.Color('#fff'),.3); m[k].emissive.copy(lin(hex)); m[k].emissiveIntensity=.16; } else { m[k].color.set('#fff'); m[k].emissive.copy(E.mats[k].emissive); m[k].emissiveIntensity=E.mats[k].emissiveIntensity; } } }

/* ================= camera ================= */
const V3=(x,z,y)=>new T.Vector3(x,z,-y);
function place(c){ const cp=Math.cos(c.pitch); E.cam.position.set(c.x-Math.sin(c.yaw)*cp*c.dist,c.dist*Math.sin(c.pitch),-(c.y)+Math.cos(c.yaw)*cp*c.dist); E.cam.up.set(0,1,0); if(c.pitch>1.45) E.cam.up.set(Math.sin(c.yaw),0,-Math.cos(c.yaw)); E.cam.near=Math.max(2,c.dist*.06); E.cam.far=c.dist*4+2400; E.cam.lookAt(c.x,0,-c.y); E.cam.updateProjectionMatrix(); E.cam.updateMatrixWorld(); }
/* Camera that frames a set of [x,y,z] points at this angle, inside the free part of the screen. */
function fit(pts,yaw,pitch,pad){
  pad=pad||{t:46,r:14,b:20,l:14}; const c={x:0,y:0,yaw,pitch,dist:600}; pts.forEach(p=>{ c.x+=p[0]/pts.length; c.y+=p[1]/pts.length; }); const v=new T.Vector3(), W=M.cw,H=M.ch;
  for(let k=0;k<14;k++){ place(c); let a=1e9,b=1e9,d=-1e9,e=-1e9; pts.forEach(p=>{ v.set(p[0],p[2]||0,-p[1]).project(E.cam); const x=(v.x+1)/2*W,y=(1-v.y)/2*H; a=Math.min(a,x);d=Math.max(d,x);b=Math.min(b,y);e=Math.max(e,y); });
    const s=Math.max((d-a)/(W-pad.l-pad.r),(e-b)/(H-pad.t-pad.b)); const ppm=H/(2*Math.tan(E.cam.fov*D2R/2)*c.dist), mx=((a+d)/2-(pad.l+(W-pad.l-pad.r)/2))/ppm, my=((b+e)/2-(pad.t+(H-pad.t-pad.b)/2))/ppm/Math.max(.35,Math.sin(pitch)); c.x+=mx*Math.cos(yaw)-my*Math.sin(yaw); c.y+=-mx*Math.sin(yaw)-my*Math.cos(yaw); c.dist=clamp(c.dist*s,40,4200); }
  return c;
}
const BOX=[[-58,-205,0],[-58,36,0],[74,36,0],[74,-20,0],[30,-212,0],[36,0,16],[168,-180,0],[92,-250,0],[136,-240,0],[8,-200,10]];
function campusPts(){ return BOX.concat(M.P.filter(o=>(o.moved||M.edit)&&!/rest/.test(o.s||'')&&Math.abs(o.x)<330&&Math.abs(o.y)<330).map(o=>[o.x,o.y,o.z])); }
function slabPts(){ const o=[]; for(let i=0;i<G.slab.length;i+=6) o.push([G.slab[i],G.slab[i+1],0]); return o; }
function home(mode,pitch,yaw){ return mode==='all'?fit(slabPts(),yaw==null?-.3:yaw,pitch||.86,{t:26,r:10,b:26,l:10}):fit(campusPts(),yaw==null?M.yaw0:yaw,pitch||M.pitch0,{t:M.cw<560?84:66,r:M.cw<560?16:78,b:M.cw<560?54:50,l:16}); }
function go(to,ms,done){ const f=Object.assign({},M.cam); if(to.yaw!==undefined) to.yaw=angTo(f.yaw,to.yaw); M.tw={f,to,t0:performance.now(),ms:REDUCED?1:ms||900,done}; M.spin=false; kick(); }
function step(now){ const w=M.tw; if(!w) return; const t=ease((now-w.t0)/w.ms), c=M.cam; ['x','y','yaw','pitch'].forEach(k=>{ if(w.to[k]!==undefined) c[k]=lerp(w.f[k],w.to[k],t); }); if(w.to.dist) c.dist=Math.exp(lerp(Math.log(w.f.dist),Math.log(w.to.dist),t)); if(now-w.t0>=w.ms){ M.tw=null; if(w.done) w.done(); } }
function limit(){ const c=M.cam,S=E?E.SB:bounds(G.slab); c.x=clamp(c.x,S.x0,S.x1); c.y=clamp(c.y,S.y0,S.y1); c.dist=clamp(c.dist,45,M.maxD||3600); c.pitch=clamp(c.pitch,.22,TOP); }
function sunAt(){ const c=M.cam, h=clamp(c.dist*.52,120,760), s=E.sun; if(E.sh&&Math.abs(E.sh.h/h-1)<.22&&Math.hypot(E.sh.x-c.x,E.sh.y-c.y)<h*.18) return; E.sh={x:c.x,y:c.y,h}; s.target.position.set(c.x,0,-c.y); s.position.set(c.x-.62*900,.78*900,-c.y+.5*900); const k=s.shadow.camera; k.left=k.bottom=-h*1.25; k.right=k.top=h*1.25; k.near=100; k.far=2200; k.updateProjectionMatrix(); s.target.updateMatrixWorld(); s.updateMatrixWorld(); s.shadow.normalBias=clamp(h/420,.3,1.4); E.R.shadowMap.needsUpdate=true; }

/* ================= pins ================= */
function toScreen(x,y,z){
  if(M.flat){ const f=M.flat; return [(x-f.box.x0)/(f.box.x1-f.box.x0)*M.cw,(f.box.y1-y)/(f.box.y1-f.box.y0)*M.ch,true]; }
  const v=M.v.set(x,z,-y).project(E.cam); return [(v.x+1)/2*M.cw,(1-v.y)/2*M.ch,v.z<1];
}
function makePins(){
  M.layer.innerHTML='';
  M.P.forEach(o=>{ const b=document.createElement('button'); b.type='button'; b.className='gm-pin st-'+o.status+(o.sure?'':' guess'); b.setAttribute('aria-label',o.name+', '+ST_LBL[o.status]+(o.open?', '+o.open+' open':''));
    b.innerHTML='<i>'+LK.icon(ST_IC[o.status])+'</i><b></b>'+(o.open?'<em>'+(o.open>99?'99+':o.open)+'</em>':''); b.querySelector('b').textContent=o.name;
    const s=document.createElement('span'); s.className='gm-stem st-'+o.status; M.layer.append(s,b); o.el=b; o.stem=s; o.lv=0;
    b.addEventListener('click',e=>{ e.stopPropagation(); if(M.edit||M.hush) return; focus(o,true); }); if(M.edit) dragPin(o); });
  M.H=M.flat?[]:G.holes.map(h=>{ const d=document.createElement('span'); d.className='gm-hole'; d.textContent=h.n; M.layer.append(d); return {h,d}; });
  requestAnimationFrame(()=>{ M&&M.P.forEach(o=>{ o.el.classList.remove('dot'); o.bw=o.el.offsetWidth; o.bh=o.el.offsetHeight; }); blocksAt(); M&&(M.sized=true); kick(); });
}
/* Each name takes the cheapest free spot around its building: close by, off the
   buildings, off other buildings' spots and off the buttons. When there is no
   good spot an all-clear building shrinks to its check mark. */
function structBoxes(){
  if(M.flat) return []; const L=G.structures.map(s=>s.parts).concat(M.P.filter(needsModel).map(modelParts));
  return L.map(ps=>{ let a=1e9,b=1e9,c=-1e9,d=-1e9; ps.forEach(p=>{ if(p.chim) return; const r=(p.rot||0)*D2R,co=Math.cos(r),si=Math.sin(r); for(const u of [-1,1]) for(const v of [-1,1]) for(const z of [0,p.h+(p.rh||0)*.6]){ const x=u*p.w/2,y=v*p.d/2,q=toScreen(p.x+x*co-y*si,p.y+x*si+y*co,z); if(!q[2]) return; a=Math.min(a,q[0]);c=Math.max(c,q[0]);b=Math.min(b,q[1]);d=Math.max(d,q[1]); } }); return [a,b,c,d]; });
}
function layoutPins(){
  const W=M.cw,H=M.ch, used=(M.blocks||[]).slice(), hit=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3], small=W<560, far=!M.flat&&M.cam.dist>(small?1150:900);
  const over=(a,b)=>Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
  const L=M.P.map(o=>{ const q=toScreen(o.x,o.y,o.z); o.sx=q[0]; o.sy=q[1]; o.on=q[2]&&q[0]>-20&&q[0]<W+20&&q[1]>-10&&q[1]<H+40; return o; }).sort((a,b)=>(b===M.sel)-(a===M.sel)||PRI[a.status]-PRI[b.status]||a.i-b.i);
  const SB2=far?[]:structBoxes(), spots=L.filter(o=>o.on).map(o=>[o.sx-7,o.sy-7,o.sx+7,o.sy+7,o]);
  L.forEach(o=>{ o.el.style.display=o.stem.style.display=o.on?'':'none'; if(!o.on) return;
    const bw=(o.bw||120)+2, bh=(o.bh||30), sel=o===M.sel, ok=o.status==='ok'&&!sel, full=sel||(M.labels&&!(far&&(ok||small&&o.status!=='critical'))); let got=null, best=ok?(small?2.2:3.6):1e9;
    if(full) for(let up=-4;up<8;up++) for(const k of [0,-.5,.5,-.95,.95]){ let c=(up>=0?up*.75:.35-up*.75)+Math.abs(k)*.7; if(c>=best) continue;
      const x=clamp(o.sx+k*bw*.8,bw/2+6,W-bw/2-6), y=up>=0?o.sy-15-up*(bh+5):o.sy+15+bh-(up+1)*(bh+5), r=[x-bw/2-3,y-bh-3,x+bw/2+3,y+3]; if(r[1]<3||r[3]>H-3||used.some(u=>hit(r,u))) continue;
      const area=bw*bh; SB2.forEach(b=>{ c+=over(r,b)/area*2.4; }); spots.forEach(q=>{ if(q[4]!==o&&hit(r,q)) c+=1.3; }); if(M.edit) c=Math.abs(k)+Math.abs(up)*.5+(up<0?.2:0);
      if(c<best){ best=c; got={x,y,r,low:up<0}; } }
    o.el.classList.toggle('dot',!got); o.el.classList.toggle('gone',!got&&far);
    if(got) used.push(got.r); else { let x=o.sx,y=o.sy-8; for(const k of [0,27,-27,54,-54]){ const r=[o.sx+k-13,y-26,o.sx+k+13,y]; if(!used.some(u=>hit(r,u))){ x=o.sx+k; break; } } used.push([x-13,y-26,x+13,y]); got={x,y,dot:1}; }
    const w=got.dot?26:bw-2, h=got.dot?26:bh; o.el.style.transform='translate('+(got.x-w/2).toFixed(1)+'px,'+(got.y-h).toFixed(1)+'px)';
    const ay=got.low?got.y-bh:got.y, dx=o.sx-got.x, dy=o.sy-ay, len=Math.hypot(dx,dy); o.stem.style.height=len.toFixed(1)+'px'; o.stem.style.transform='translate('+(got.x-.75).toFixed(1)+'px,'+ay.toFixed(1)+'px) rotate('+(-Math.atan2(dx,dy)).toFixed(3)+'rad)';
    o.el.classList.toggle('sel',sel); o.el.classList.toggle('fade',!!M.sel&&!sel&&!M.edit); });
  M.H.forEach(({h,d})=>{ const q=toScreen(h.at[0],h.at[1],8), r=[q[0]-9,q[1]-20,q[0]+9,q[1]]; const show=q[2]&&q[0]>6&&q[0]<W-6&&q[1]>20&&q[1]<H-4&&M.cam.dist>380&&!used.some(u=>hit(r,u)); d.style.display=show?'':'none'; if(show) d.style.transform='translate('+(q[0]-9).toFixed(1)+'px,'+(q[1]-20).toFixed(1)+'px)'; });
  const n=M.root.querySelector('.gm-n'); if(n&&!M.flat) n.style.transform='rotate('+(-M.cam.yaw)+'rad)';
}

/* ================= loop ================= */
function seen(){ return M&&M.root.isConnected&&M.root.offsetParent!==null||M&&M.root.classList.contains('full'); }
function kick(){ if(M&&!M.raf) M.raf=requestAnimationFrame(frame); }
function frame(now){
  if(!M) return; M.raf=0; if(!seen()||document.hidden) return;
  if(M.flat){ layoutPins(); return; }
  step(now); if(M.spin&&!M.drag){ M.cam.yaw+=Math.min(60,now-(M.last||now))/1000*.14; } M.last=now;
  const v=M.vel, dt=Math.min(80,now-(M.lt||now)); if(v&&!M.drag){ M.cam.yaw+=v*dt/16; M.vel=Math.abs(v)<.0008?0:v*Math.exp(-dt/210); } M.lt=now;
  // an older phone that can't keep up gets a softer picture, not a slow one
  if(M.t0&&(M.tw||M.drag||M.spin)&&!window.GM_QUALITY){ const dt=now-M.t0; if(dt<400){ M.fs=(M.fs||0)+dt; M.fn=(M.fn||0)+1; if(M.fn>=14){ if(M.fs/M.fn>48&&(E.pr||9)>1){ E.pr=Math.max(1,E.R.getPixelRatio()*.72); E.R.setPixelRatio(E.pr); } M.fs=M.fn=0; } } } M.t0=now;
  limit(); place(M.cam); if(!M.tw&&!M.drag||!E.sh) sunAt(); E.R.render(E.scene,E.cam); layoutPins();
  if(M.tw||M.spin||M.vel) kick();
}
function size(){
  if(!M) return; const full=M.root.classList.contains('full'), w=M.root.clientWidth||340, h=full?window.innerHeight:Math.round(w<560?clamp(w*1.2,380,560):clamp(window.innerHeight-290,460,760));
  M.cw=w; M.ch=h; M.root.style.height=full?'':h+'px';
  if(M.flat){ const b=M.flat.box, k=w/(b.x1-b.x0); M.ch=Math.round((b.y1-b.y0)*k); M.root.style.height=M.ch+'px'; M.flat.cv.style.cssText='width:100%;height:100%;display:block'; }
  else { E.R.setPixelRatio(Math.min(HQ?2:2.25,window.devicePixelRatio||1,E.pr||9)); E.R.setSize(w,h,false); E.canvas.style.width=w+'px'; E.canvas.style.height=h+'px'; E.cam.aspect=w/h; E.cam.updateProjectionMatrix(); M.yaw0=w<560?-.42:.86; M.pitch0=w<560?.8:.58; M.maxD=fit(slabPts(),0,1.2).dist*1.15; }
  blocksAt(); kick();
}
function blocksAt(){ const r=M.root.getBoundingClientRect(); M.blocks=[...M.root.querySelectorAll('.gm-tools,.gm-seg,.gm-compass')].map(e=>{ const q=e.getBoundingClientRect(); return [q.left-r.left-3,q.top-r.top-3,q.right-r.left+3,q.bottom-r.top+3]; }); }

/* ================= touch and mouse ================= */
function groundAt(x,y){ if(M.flat){ const b=M.flat.box; return [b.x0+x/M.cw*(b.x1-b.x0),b.y1-y/M.ch*(b.y1-b.y0)]; } E.ray.setFromCamera({x:x/M.cw*2-1,y:1-y/M.ch*2},E.cam); const o=E.ray.ray.origin,d=E.ray.ray.direction,t=-o.y/d.y; return t>0?[o.x+d.x*t,-(o.z+d.z*t)]:null; }
function pick(x,y){
  if(M.flat){ const g=groundAt(x,y), s=structAt(g[0],g[1]); return s?nearest(M.P.filter(o=>o.s===s),g):null; }
  E.ray.setFromCamera({x:x/M.cw*2-1,y:1-y/M.ch*2},E.cam); const h=E.ray.intersectObjects(Object.values(E.structs).concat(E.own.children),true)[0]; if(!h) return null;
  if(h.object.userData.place) return h.object.userData.place; return nearest(M.P.filter(o=>o.s===h.object.userData.sid),[h.point.x,-h.point.z]);
}
function nearest(L,g){ return L.sort((a,b)=>Math.hypot(a.x-g[0],a.y-g[1])-Math.hypot(b.x-g[0],b.y-g[1]))[0]||null; }
function pan(dx,dy,b){ const ppm=M.ch/(2*Math.tan(E.cam.fov*D2R/2)*b.dist), sp=Math.max(.3,Math.sin(b.pitch)), rx=-dx/ppm, ry=dy/ppm/sp; M.cam.x=b.x+rx*Math.cos(b.yaw)+ry*Math.sin(b.yaw); M.cam.y=b.y-rx*Math.sin(b.yaw)+ry*Math.cos(b.yaw); }
function wire(cv){
  const pts=new Map(); let st=null, pin=null, moved=false, lastX=0;
  const loc=e=>{ const r=M.root.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top]; }, two=()=>{ const q=[...pts.values()],a=q[0],b=q[1]; return {d:Math.hypot(a[0]-b[0],a[1]-b[1])||1,mx:(a[0]+b[0])/2,my:(a[1]+b[1])/2,ang:Math.atan2(b[1]-a[1],b[0]-a[0])}; };
  // fingers often land on a name, so names take part in turning and zooming too
  const box=M.root, grab=e=>{ try{ cv.setPointerCapture(e.pointerId); }catch(_){} };
  box.onpointerdown=e=>{ const onPin=e.target.closest('.gm-pin'); if(e.target!==cv&&!onPin) return; pts.set(e.pointerId,loc(e)); if(pts.size===1) moved=false; M.tw=null; M.vel=0; M.drag=true; lastX=loc(e)[0]; const base=Object.assign({},M.cam);
    if(pts.size===1) st={p:loc(e),b:base,mouse:e.pointerType==='mouse',pan:e.button===2||e.shiftKey||!!M.edit}; if(pts.size===2&&!M.flat) pin=Object.assign(two(),{b:base}); M.hush=false; if(st&&pts.size===1) st.pin=!!onPin; if(!onPin) grab(e); };
  box.onpointermove=e=>{ if(!pts.has(e.pointerId)) return; pts.set(e.pointerId,loc(e)); if(M.flat) return;
    if(pin&&pts.size>=2){ const n=two(); if(!moved) [...pts.keys()].forEach(i=>grab({pointerId:i})); moved=M.hush=true; const b=Object.assign({},pin.b,{dist:clamp(pin.b.dist*pin.d/n.d,45,M.maxD)}); M.cam.dist=b.dist; M.cam.yaw=b.yaw=M.edit?b.yaw:pin.b.yaw-angTo(0,n.ang-pin.ang); pan(n.mx-pin.mx,n.my-pin.my,b); kick(); return; }
    if(!st) return; const p=loc(e), dx=p[0]-st.p[0], dy=p[1]-st.p[1]; if(Math.hypot(dx,dy)>6&&!moved){ moved=M.hush=true; grab(e); } if(!moved) return; M.spin=false;
    if(st.pan) pan(dx,dy,st.b); else { M.cam.yaw=st.b.yaw+dx*.0068; if(st.mouse||M.root.classList.contains('full')) M.cam.pitch=clamp(st.b.pitch+dy*.005,.22,TOP); M.vel=clamp((p[0]-lastX)*.0045,-.05,.05); } lastX=p[0]; btns(); kick(); };
  const up=e=>{ if(!pts.has(e.pointerId)) return; const tap=pts.size===1&&!moved&&st&&!st.pin&&e.type==='pointerup', p=loc(e); pts.delete(e.pointerId); if(pts.size<2) pin=null; if(pts.size===1){ st={p:[...pts.values()][0],b:Object.assign({},M.cam),mouse:false,pan:!!M.edit}; } if(!pts.size){ M.drag=false; st=null; if(e.pointerType==='mouse'||e.type==='pointercancel'||REDUCED) M.vel=0; }
    if(tap&&!M.edit){ const o=pick(p[0],p[1]); o?focus(o,true):M.sel&&unfocus(); } else if(tap&&M.edit) choose(null); kick(); };
  box.onpointerup=box.onpointercancel=up; cv.oncontextmenu=e=>e.preventDefault();
  box.onwheel=e=>{ if(M.flat) return; e.preventDefault(); M.tw=null; const f=Math.exp(clamp(e.deltaY,-120,120)*.0016), g=groundAt.apply(null,loc(e)), d0=M.cam.dist; M.cam.dist=clamp(d0*f,45,M.maxD); const k=1-M.cam.dist/d0; if(g&&k>0){ M.cam.x+=(g[0]-M.cam.x)*k; M.cam.y+=(g[1]-M.cam.y)*k; } kick(); clearTimeout(M.wt); M.wt=setTimeout(kick,120); };
}
function focus(o,open){
  M.sel=o; syncModels(); info(o);
  const done=()=>{ if(open&&typeof buildingSheet==='function') buildingSheet(o.name); }; if(M.flat){ kick(); done(); return; }
  const near=o.s==='main'||o.s==='wing'||o.s==='north'||o.s==='service'?150:o.s==='carts'||o.s==='shop'?140:115; const yw=M.cam.pitch>1.3?M.yaw0:M.cam.yaw, f=near*(M.cw<560?.13:.05); go({x:o.x+Math.sin(yw)*f,y:o.y+Math.cos(yw)*f,dist:M.cw<560?near*1.12:near,pitch:.52,yaw:M.cam.pitch>1.3?M.yaw0:M.cam.yaw},950,done); btns();
}
function unfocus(){ M.sel=null; info(null); syncModels(); if(!M.flat) go(home(M.mode),900); }
function info(o){ const el=M.root.querySelector('.gm-info'); if(!o){ el.classList.remove('on'); return; } el.innerHTML='<b></b>'+LK.status(ST_LK[o.status],ST_LBL[o.status])+'<span>'+esc([o.equipment+' equipment',o.open?o.open+' open':''].filter(Boolean).join(' · '))+'</span>'; el.firstChild.textContent=o.name; el.classList.add('on'); }
function btns(){ const q=s=>M.root.querySelector(s), on=(s,v)=>{ const e=q(s); if(e) e.classList.toggle('on',!!v); }; on('[data-k=spin]',M.spin); on('[data-k=labels]',M.labels); on('[data-k=tint]',M.tint); on('[data-k=campus]',M.mode==='campus'); on('[data-k=all]',M.mode==='all'); const t=q('[data-k=top]'); if(t) t.textContent=M.cam.pitch>1.3?'3D':'Top'; }

/* ================= arranging ================= */
function dragPin(o){ const b=o.el; let s=null; b.onpointerdown=e=>{ e.stopPropagation(); e.preventDefault(); b.setPointerCapture(e.pointerId); const r=M.root.getBoundingClientRect(); s={dx:e.clientX-r.left-o.sx,dy:e.clientY-r.top-o.sy,m:false}; choose(o); };
  b.onpointermove=e=>{ if(!s) return; const r=M.root.getBoundingClientRect(), g=groundAt(e.clientX-r.left-s.dx,e.clientY-r.top-s.dy); if(!g) return; s.m=true; const S=bounds(G.slab); o.x=Math.round(clamp(g[0],S.x0,S.x1)*10)/10; o.y=Math.round(clamp(g[1],S.y0,S.y1)*10)/10; o.moved=true; o.loose=false; o.sure=1; o.s=structAt(o.x,o.y); o.z=0; b.classList.remove('guess'); kick(); };
  b.onpointerup=b.onpointercancel=()=>{ if(s&&s.m){ setTop(o); if(M.edit) o.z=0; syncModels(); choose(o); } s=null; }; }
function choose(o){ M.sel=o; const el=document.getElementById('gmEdit'); if(el){ const own=o&&needsModel(o); el.innerHTML=!o?'<span class="dim">Drag a pin to where that building really is. A dashed outline means the spot is a guess.</span>':'<b></b><span class="dim">'+(o.s?'On a building that is already drawn.':o.ground?'A spot on the course.':own?'On open ground, so it gets its own building.':'Drag it into place.')+'</span>'+(own?'<span class="gm-ed"><button class="btn-2" onclick="map3dEdit(\'rot\',-15)">Turn left</button><button class="btn-2" onclick="map3dEdit(\'rot\',15)">Turn right</button><button class="btn-2" onclick="map3dEdit(\'size\',1.15)">Bigger</button><button class="btn-2" onclick="map3dEdit(\'size\',.87)">Smaller</button></span>':''); if(o) el.firstChild.textContent=o.name; } syncModels(); kick(); }

/* ================= public ================= */
const ICO={in:'<path d="M12 5v14M5 12h14"/>',out:'<path d="M5 12h14"/>',spin:'<path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/>',labels:'<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h7L20 12l-6.5 7h-7A2.5 2.5 0 0 1 4 16.5z"/><circle cx="8.6" cy="12" r="1.2"/>',tint:'<path d="M12 3.5s6.5 6.6 6.5 11a6.5 6.5 0 0 1-13 0c0-4.4 6.5-11 6.5-11z"/><path d="M12 19a4.5 4.5 0 0 0 4.5-4.5" />',full:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',more:'<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>'};
const ic=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+ICO[k]+'</svg>';
window.map3dMount=async function(host,data,opt){
  opt=opt||{}; const keep=M&&M.cam&&!opt.edit&&!M.edit?{cam:M.cam,labels:M.labels,tint:M.tint,mode:M.mode}:null; if(M&&M.raf) cancelAnimationFrame(M.raf); if(M) M.raf=0;
  host.innerHTML='<div class="gm gm-load"><div class="gm-wait"><span class="spin"></span>Drawing the grounds</div></div>'; const root=host.firstChild; root.style.height=Math.round(clamp((host.clientWidth||340)*1.22,380,560))+'px';
  try{ await load(); }catch(e){ root.innerHTML='<div class="gm-wait">The map could not load. Check the signal and open it again.</div>'; return; }
  if(!host.isConnected||!root.isConnected) return; await new Promise(r=>setTimeout(r,30));
  let flat=null; if(!E&&T){ try{ build(); }catch(e){ E=null; } }
  if(!E){ const box=CAMPUS, cv=paint(box,1600); paintRoofs(cv,box); flat={box,cv}; }
  root.className='gm'+(opt.edit?' edit':'')+(flat?' flat':''); const cv=flat?flat.cv:E.canvas;
  root.innerHTML='<div class="gm-pins"></div><div class="gm-info" role="status"></div>'+(flat?'':'<button type="button" class="gm-compass" data-k="north" title="Turn north up" aria-label="Turn north up"><span class="gm-n"><svg viewBox="0 0 40 40"><path d="M20 5l5.5 15h-11z" fill="#C8372D"/><path d="M20 35l5.5-15h-11z" fill="#17325C"/></svg></span></button>'+
    (opt.edit?'':'<div class="gm-seg"><button type="button" data-k="campus">Buildings</button><button type="button" data-k="all">Whole club</button></div>')+
    '<div class="gm-tools">'+(opt.edit?'':'<div class="gm-extra"><button type="button" data-k="labels" title="Names" aria-label="Show or hide names">'+ic('labels')+'</button><button type="button" data-k="tint" title="Color buildings by status" aria-label="Color buildings by status">'+ic('tint')+'</button><button type="button" data-k="spin" title="Turn slowly" aria-label="Turn slowly">'+ic('spin')+'</button></div><button type="button" data-k="full" title="Full screen" aria-label="Full screen">'+ic('full')+'</button><button type="button" data-k="top" title="Top view or 3D">Top</button>')+
    '<button type="button" class="zm" data-k="in" title="Zoom in" aria-label="Zoom in">'+ic('in')+'</button><button type="button" class="zm" data-k="out" title="Zoom out" aria-label="Zoom out">'+ic('out')+'</button></div>')+'<a class="gm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" data-noi18n>© OpenStreetMap</a>';
  cv.className='gm-cv'; cv.setAttribute('role','img'); cv.setAttribute('aria-label','3D map of the club grounds. Tap a building or its name.'); root.prepend(cv);
  M={host,root,data,flat,layer:root.querySelector('.gm-pins'),v:T?new T.Vector3():null,P:places(data),edit:!!opt.edit,labels:keep?keep.labels:true,tint:keep?keep.tint:false,mode:keep?keep.mode:'campus',spin:false,sel:null,H:[],cam:{x:0,y:-90,yaw:0,pitch:.7,dist:600}};
  if(M.edit) M.P.forEach(o=>{ o.z=0; }); size();
  if(!flat){ if(keep) M.cam=keep.cam; else if(M.edit) M.cam=home('campus',TOP,0); else { M.cam=home('campus'); if(!REDUCED&&!window.__gmStill){ const h=M.cam; M.cam=Object.assign({},h,{dist:h.dist*1.55,yaw:h.yaw-.55,pitch:Math.min(1.1,h.pitch+.25)}); go(h,1700); } } }
  root.addEventListener('click',e=>{ const b=e.target.closest('[data-k]'); if(b) act(b.dataset.k); });
  wire(cv); makePins(); syncModels(); btns(); if(M.edit) choose(null);
  window.removeEventListener('resize',window._gmRs); window._gmRs=()=>{ clearTimeout(window._gmT); window._gmT=setTimeout(()=>{ if(!M||!M.root.isConnected) return; const w=M.cw; size(); if(!M.flat&&!M.sel&&Math.abs(M.cw-w)>20) M.cam=home(M.mode,M.edit?TOP:null,M.edit?0:null); },120); }; window.addEventListener('resize',window._gmRs);
  document.removeEventListener('visibilitychange',window._gmVis); window._gmVis=()=>kick(); document.addEventListener('visibilitychange',window._gmVis);
  if(window.IntersectionObserver){ const io=new IntersectionObserver(x=>{ if(!M||M.root!==root){ io.disconnect(); return; } if(x[0].isIntersecting) kick(); }); io.observe(root); }
  // give the memory back when the map has been closed for a while
  clearInterval(window._gmGc); let gone=0; window._gmGc=setInterval(()=>{ if(seen()){ gone=0; return; } if(++gone>=8&&E){ clearInterval(window._gmGc); E.R.dispose(); E.R.forceContextLoss(); E=null; M=null; } },15000);
};
function act(k){
  const c=M.cam; if(k==='in'||k==='out') go({dist:clamp(c.dist*(k==='in'?.68:1.47),45,M.maxD)},320); if(k==='north') go({yaw:0},700);
  if(k==='top'){ const t=c.pitch<1.3; if(M.sel) go({pitch:t?TOP:.52},800,btns); else go(home(M.mode,t?TOP:null,t?0:null),900,btns); }
  if(k==='spin'){ M.spin=!M.spin; M.last=0; } if(k==='labels') M.labels=!M.labels; if(k==='tint'){ M.tint=!M.tint; syncModels(); }
  if(k==='campus'||k==='all'){ M.mode=k; M.sel=null; info(null); syncModels(); go(home(k),1300,btns); }
  if(k==='full'){ const on=M.root.classList.toggle('full'); document.documentElement.style.overflow=on?'hidden':''; size(); if(!M.sel) M.cam=home(M.mode); }
  btns(); kick();
}
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&M&&M.root.classList.contains('full')) act('full'); });
window.map3dEdit=(k,v)=>{ const o=M&&M.sel; if(!o) return; if(k==='rot') o.rot=(o.rot+v)%360; else { o.w=Math.round(clamp(o.w*v,6,80)*10)/10; o.d=Math.round(clamp(o.d*v,5,60)*10)/10; } syncModels(); };
window.map3dPlaces=()=>{ const o={}; M&&M.P.forEach(p=>{ if(p.moved) o[p.name]={x:p.x,y:p.y,w:p.w,d:p.d,rot:p.rot}; }); return o; };
window.map3dFocus=name=>{ if(!M) return; const o=M.P.find(p=>p.name===name); if(o){ M.root.scrollIntoView({behavior:REDUCED?'auto':'smooth',block:'center'}); focus(o,false); } };
window.map3dRelease=()=>{ if(M&&M.raf) cancelAnimationFrame(M.raf); if(E){ E.R.dispose(); E.R.forceContextLoss(); } E=null; M=null; };
window.__gm=()=>({M,E});
})();
