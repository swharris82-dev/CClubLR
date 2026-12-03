/* Clubhouse IQ: 3D equipment views (three.js, vendored at /vendor/three.min.js).

   Any element with data-h3="<kind>" (and data-id) gets a live 3D model that
   reads the same values as the rest of the Plant screen. The central plant
   stays a 2D schematic on purpose (12/3); its 3D model (kind plant) is kept
   here but not placed on any screen.
     ahu     an air handler; multizones show the hot and cold decks and every
             zone damper, with the blades standing at the BAS position
     fcu, ef, zone, ref   fan coil, exhaust fan, zone box, walk-in
   One WebGL renderer draws every view and copies each frame into that view's
   own canvas, so a grid of cards costs one GPU context. Big views (data-big)
   can be turned with a drag and zoomed with the wheel; zones and equipment can
   be tapped. When the device can't do WebGL, or prefers reduced motion with
   no WebGL, the 2D drawings stay as they were. */
(function(){
'use strict';
const RM=matchMedia('(prefers-reduced-motion: reduce)');
let THREE=null, R=null, loading=null, failed=false, mode3d=true;
try{ mode3d=localStorage.getItem('ciq_3d_eq')!=='0'; }catch(e){}
const views=new Map();      // key -> view
let raf=0, last=0;

/* ---------- styles ---------- */
const css=document.createElement('style');
css.textContent=
'[data-h3]{position:relative;display:none}.h3on>[data-h3]{display:block}.h3on>svg,.h3on>.h3hide{display:none!important}'+
'[data-h3] canvas.h3c{display:block;width:100%;height:100%;touch-action:pan-y}'+
'[data-h3].big canvas.h3c{cursor:grab}[data-h3].big canvas.h3c:active{cursor:grabbing}'+
'.h3l{position:absolute;left:0;top:0;transform:translate(-50%,-50%);pointer-events:none;white-space:nowrap;font:700 11px Figtree,system-ui,sans-serif;color:#fff;'+
  'background:rgba(8,18,36,.72);border:1px solid rgba(160,190,230,.35);border-radius:9px;padding:3px 7px;text-align:center;line-height:1.2;'+
  'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 4px 14px rgba(0,0,0,.35);transition:opacity .3s}'+
'.h3l b{display:block;font-size:14px;font-weight:800}.h3l.sm{font-size:9.5px;padding:2px 6px}.h3l.sm b{font-size:12px}'+
'.h3l.hot{border-color:rgba(255,140,90,.6)}.h3l.hot b{color:#ffc29a}.h3l.cold{border-color:rgba(120,190,255,.6)}.h3l.cold b{color:#a9d8ff}'+
'.h3l.bad{border-color:#ff5a47;background:rgba(120,20,12,.8)}.h3l.ok b{color:#7CFF8E}.h3l.pick{pointer-events:auto;cursor:pointer}'+
'.h3l.pick:hover{border-color:#DCC27C}.h3l.sel{border-color:#DCC27C;box-shadow:0 0 0 2px rgba(220,194,124,.5)}'+
'.h3tog{display:inline-flex;border:1.5px solid var(--edge-lit);border-radius:12px;overflow:hidden;vertical-align:middle}'+
'.h3tog button{border:0;background:var(--panel);min-height:36px;padding:0 12px;font-weight:800;font-size:13px;color:var(--mid);cursor:pointer}'+
'.h3tog button.sel{background:var(--ice);color:#fff}'+
'.h3hint{position:absolute;right:10px;bottom:8px;font:600 11px Figtree,system-ui,sans-serif;color:rgba(255,255,255,.55);pointer-events:none}'+
'.pl3d{height:min(62vh,520px);border-radius:var(--r);overflow:hidden;background:radial-gradient(120% 90% at 50% 30%,#1d3a63,#0b1a33 70%);box-shadow:var(--shadow);margin-bottom:12px}'+
'.ahdet [data-h3]{height:300px;border-radius:var(--r);overflow:hidden;background:radial-gradient(120% 90% at 50% 30%,#1d3a63,#0b1a33 72%)}'+
'.ahdet [data-h3].mz{height:400px}'+
'.eqbig [data-h3]{height:240px}.ahc [data-h3]{height:128px;margin:4px -6px 2px}.eqc [data-h3]{height:112px;margin:4px -6px 2px}';
document.head.appendChild(css);

/* ---------- loading ---------- */
function webglOk(){ try{ const c=document.createElement('canvas'); return !!(c.getContext('webgl2')||c.getContext('webgl')); }catch(e){ return false; } }
function load(){
  if(THREE) return Promise.resolve(THREE);
  if(failed) return Promise.reject(new Error('3D not available'));
  if(loading) return loading;
  if(!webglOk()){ failed=true; return Promise.reject(new Error('No WebGL')); }
  loading=new Promise((ok,no)=>{
    const s=document.createElement('script'); s.src='/vendor/three.min.js'; s.async=true;
    s.onload=()=>{ THREE=window.THREE; try{ init(); ok(THREE); }catch(e){ failed=true; no(e); } };
    s.onerror=()=>{ failed=true; no(new Error('Could not load 3D')); };
    document.head.appendChild(s);
  });
  return loading;
}
function init(){
  R=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
  R.setClearColor(0x000000,0);
  R.outputEncoding=THREE.sRGBEncoding;
  R.toneMapping=THREE.ACESFilmicToneMapping; R.toneMappingExposure=1.0;
  R.domElement.addEventListener('webglcontextlost',e=>{ e.preventDefault(); failed=true; views.forEach(v=>v.host.classList.remove('h3on')); });
}

/* ---------- helpers ---------- */
const C=h=>new THREE.Color(h);
let MAT=null;
function mats(){
  if(MAT) return MAT;
  const std=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,metalness:.55,roughness:.42},o||{}));
  MAT={
    cab:std(0x2a4870,{metalness:.6,roughness:.4}), cabDark:std(0x1b3358), steel:std(0x9fb4cc,{metalness:.8,roughness:.3}),
    trim:std(0x5d7aa3), floor:new THREE.MeshLambertMaterial({color:0x0a1322}), glass:new THREE.MeshBasicMaterial({color:0x9fc7ff,transparent:true,opacity:.05,depthWrite:false}),
    blade:std(0xb9cde6,{metalness:.75,roughness:.3}), fan:std(0x8DB8E0,{metalness:.7,roughness:.28}), dark:std(0x0b1a33,{metalness:.3,roughness:.7}),
    motor:std(0x5a7fae), copper:std(0xd08a55,{metalness:.85,roughness:.3}), white:std(0xe9eef5,{metalness:.2,roughness:.6}),
    louver:std(0x6f86a6,{metalness:.5,roughness:.5}), concrete:new THREE.MeshLambertMaterial({color:0x0a1322}),
    gold:std(0xDCC27C,{metalness:.8,roughness:.3})
  };
  MAT.fin=finTex();
  return MAT;
}
function finTex(){
  const c=document.createElement('canvas'); c.width=64; c.height=64; const g=c.getContext('2d');
  g.fillStyle='#fff'; g.fillRect(0,0,64,64); g.strokeStyle='rgba(0,0,0,.35)'; g.lineWidth=2;
  for(let x=2;x<64;x+=5){ g.beginPath(); g.moveTo(x,0); g.lineTo(x,64); g.stroke(); }
  const t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(3,3); return t;
}
function box(w,h,d,m){ const g=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m); return g; }
function cyl(rt,rb,h,m,seg){ return new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,seg||28),m); }
function edges(mesh,col,op){ const e=new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry,20),new THREE.LineBasicMaterial({color:col||0x8DB8E0,transparent:true,opacity:op==null?.55:op})); mesh.add(e); return mesh; }
function at(o,x,y,z){ o.position.set(x,y,z); return o; }
function coilMat(hex){ const m=new THREE.MeshStandardMaterial({color:hex,metalness:.5,roughness:.4,map:mats().fin,emissive:hex,emissiveIntensity:.0}); return m; }
// temperature to color: 45 deep blue, 72 near white, 110+ orange red
function tcol(t,out){
  out=out||new THREE.Color();
  if(t==null||isNaN(t)) return out.set(0x8da3bf);
  const stops=[[40,0x2f7fe0],[55,0x5fb4ff],[70,0xe8f0fa],[85,0xffc27a],[110,0xff6a3d],[150,0xff3b1f]];
  if(t<=stops[0][0]) return out.set(stops[0][1]);
  for(let i=1;i<stops.length;i++) if(t<=stops[i][0]){ const k=(t-stops[i-1][0])/(stops[i][0]-stops[i-1][0]); return out.set(stops[i-1][1]).lerp(C(stops[i][1]),k); }
  return out.set(stops[stops.length-1][1]);
}
const f1=v=>v==null||isNaN(v)?'--':(Math.round(v*10)/10).toFixed(1);
const f0=v=>v==null||isNaN(v)?'--':String(Math.round(v));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

/* air or water moving along polylines, drawn as small glowing beads */
class Flow{
  constructor(scene,paths,n,size){
    this.paths=paths.map(p=>{ const pts=p.map(q=>q.isVector3?q:new THREE.Vector3(q[0],q[1],q[2])); const L=[0]; for(let i=1;i<pts.length;i++) L.push(L[i-1]+pts[i].distanceTo(pts[i-1])); return {pts,L,len:L[L.length-1]}; });
    this.n=n; this.mesh=new THREE.InstancedMesh(new THREE.SphereGeometry(size||.05,8,6),new THREE.MeshBasicMaterial({transparent:true,opacity:.95,toneMapped:false}),n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled=false;
    this.p=[]; for(let i=0;i<n;i++) this.p.push({k:i%this.paths.length,s:Math.random()});
    this.m=new THREE.Matrix4(); this.v=new THREE.Vector3(); this.c=new THREE.Color(); scene.add(this.mesh);
    this.pick=null; this.color=()=>C(0xffffff); this.speed=1; this.on=true;
  }
  step(dt){
    const sc=this.on?1:0;
    for(let i=0;i<this.n;i++){
      const q=this.p[i];
      if(this.on){ const P=this.paths[q.k]; q.s+=dt*this.speed/Math.max(P.len,.01); if(q.s>1){ q.s-=1; if(this.pick) q.k=this.pick(i); } }
      const P=this.paths[q.k], d=q.s*P.len; let j=1; while(j<P.L.length-1&&P.L[j]<d) j++;
      const a=P.pts[j-1], b=P.pts[j], seg=(P.L[j]-P.L[j-1])||1; this.v.copy(a).lerp(b,(d-P.L[j-1])/seg);
      this.m.makeScale(sc,sc,sc).setPosition(this.v); this.mesh.setMatrixAt(i,this.m);
      this.mesh.setColorAt(i,this.color(q.k,q.s,this.c));
    }
    this.mesh.instanceMatrix.needsUpdate=true; if(this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate=true;
  }
}
function pipe(scene,pts,r,m){
  const curve=new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(p[0],p[1],p[2])),false,'catmullrom',0.05);
  const mesh=new THREE.Mesh(new THREE.TubeGeometry(curve,Math.max(24,pts.length*12),r,10,false),m); scene.add(mesh); return mesh;
}
function lights(scene,strong){
  scene.add(new THREE.HemisphereLight(0xbcd4f5,0x0b1424,strong?.75:.7));
  const d=new THREE.DirectionalLight(0xfff4e6,strong?1.25:1.1); d.position.set(5,9,7); scene.add(d);
  const r=new THREE.DirectionalLight(0x9fc0ff,.5); r.position.set(-6,4,-5); scene.add(r);
}
function fanWheel(r,blades,m){
  const g=new THREE.Group();
  for(let i=0;i<blades;i++){ const b=box(r*.9,r*.08,r*.42,m); b.position.x=r*.48; const p=new THREE.Group(); p.add(b); p.rotation.y=i*Math.PI*2/blades; b.rotation.x=.45; g.add(p); }
  const hub=cyl(r*.18,r*.18,r*.3,mats().steel); g.add(hub); return g;
}
function louverBlades(n,w,h,d,axis){
  const g=new THREE.Group(), bl=[];
  for(let i=0;i<n;i++){ const b=box(w,h/n*.9,d*.08,mats().blade); const p=new THREE.Group(); p.add(b); p.position.y=-h/2+h/n*(i+.5); g.add(p); bl.push(p); }
  g.userData.blades=bl; return g;
}

/* ---------- view plumbing ---------- */
class View{
  constructor(host,opts){
    this.host=host; this.key=opts.key; this.big=!!opts.big; this.fps=opts.fps||(this.big?60:24);
    this.scene=new THREE.Scene(); this.camera=new THREE.PerspectiveCamera(opts.fov||32,1,.1,200);
    this.target=new THREE.Vector3(...(opts.target||[0,0,0])); this.az=opts.az==null?-.6:opts.az; this.el=opts.el==null?.42:opts.el; this.dist=opts.dist||10;
    this.minD=this.dist*.45; this.maxD=this.dist*1.8; this.az0=this.az; this.t=0; this.acc=0; this.labels=[]; this.pickables=[];
    this.cv=document.createElement('canvas'); this.cv.className='h3c'; this.ctx=this.cv.getContext('2d');
    this.update=()=>{}; this.state=opts.state||(()=>({})); this.sway=!this.big; this.visible=true;
    lights(this.scene,this.big);
    this.mount(host);
  }
  mount(host){
    this.host=host; host.innerHTML=''; host.appendChild(this.cv); this.labels.forEach(l=>host.appendChild(l.el));
    if(this.big){ host.classList.add('big'); const h=document.createElement('div'); h.className='h3hint'; h.textContent='Drag to turn'; host.appendChild(h); this.wire(); }
    try{ (this.io=this.io||new IntersectionObserver(es=>es.forEach(e=>this.visible=e.isIntersecting))).observe(host); }catch(e){}
    host.parentElement&&host.parentElement.classList.add('h3on');
  }
  label(html,pos,cls,onClick){
    const el=document.createElement('div'); el.className='h3l '+(cls||''); el.innerHTML=html; this.host.appendChild(el);
    const l={el,pos:pos.isVector3?pos:new THREE.Vector3(...pos),html}; if(onClick){ el.classList.add('pick'); el.addEventListener('click',ev=>{ ev.stopPropagation(); onClick(); }); }
    this.labels.push(l); return l;
  }
  setLabel(l,html,cls){ if(l.html!==html){ l.el.innerHTML=html; l.html=html; } if(cls!=null&&l.cls!==cls){ l.el.className='h3l '+cls+(l.el.classList.contains('pick')?' pick':''); l.cls=cls; } }
  wire(){
    const cv=this.cv; let down=null;
    cv.addEventListener('pointerdown',e=>{ down={x:e.clientX,y:e.clientY,az:this.az,el:this.el,moved:false}; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove',e=>{ if(!down) return; const dx=e.clientX-down.x, dy=e.clientY-down.y; if(Math.hypot(dx,dy)>4) down.moved=true;
      if(down.moved){ this.az=down.az-dx*.008; this.el=clamp(down.el+dy*.006,.08,1.25); this.userTurned=true; } });
    cv.addEventListener('pointerup',e=>{ if(down&&!down.moved) this.pick(e); down=null; });
    cv.addEventListener('wheel',e=>{ e.preventDefault(); this.dist=clamp(this.dist*(1+Math.sign(e.deltaY)*.08),this.minD,this.maxD); },{passive:false});
  }
  pick(e){
    if(!this.pickables.length) return;
    const r=this.cv.getBoundingClientRect(), m=new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-((e.clientY-r.top)/r.height)*2+1);
    const ray=new THREE.Raycaster(); ray.setFromCamera(m,this.camera);
    const hit=ray.intersectObjects(this.pickables.map(p=>p.obj),true)[0]; if(!hit) return;
    let o=hit.object; while(o&&!o.userData.pick) o=o.parent; if(o&&o.userData.pick) o.userData.pick();
  }
  frame(dt,now){
    const w=this.host.clientWidth, h=this.host.clientHeight; if(!w||!h) return;
    this.t+=dt;
    if(this.sway&&!RM.matches) this.az=this.az0+Math.sin(this.t*.25)*.18;
    const ce=Math.cos(this.el), p=this.camera.position;
    p.set(this.target.x+this.dist*ce*Math.sin(this.az),this.target.y+this.dist*Math.sin(this.el),this.target.z+this.dist*ce*Math.cos(this.az));
    this.camera.lookAt(this.target);
    let S; try{ S=this.state(); }catch(e){ S=null; }
    if(S) try{ this.update(S,RM.matches?0:dt,this.t); }catch(e){ console.warn('3D update',e); }
    const dpr=Math.min(window.devicePixelRatio||1,this.big?2:1.5), pw=Math.round(w*dpr), ph=Math.round(h*dpr);
    if(this.cv.width!==pw||this.cv.height!==ph){ this.cv.width=pw; this.cv.height=ph; }
    this.camera.aspect=w/h; this.camera.updateProjectionMatrix();
    if(R.domElement.width!==pw||R.domElement.height!==ph) R.setSize(pw,ph,false);
    R.render(this.scene,this.camera);
    this.ctx.clearRect(0,0,pw,ph); this.ctx.drawImage(R.domElement,0,0);
    const v=new THREE.Vector3();
    this.labels.forEach(l=>{ v.copy(l.pos).project(this.camera); const on=v.z<1&&v.z>-1; l.el.style.opacity=on&&!l.hide?'1':'0';
      l.el.style.left=((v.x+1)/2*w).toFixed(1)+'px'; l.el.style.top=((1-v.y)/2*h).toFixed(1)+'px'; });
  }
  dispose(){ try{ this.io&&this.io.disconnect(); }catch(e){} this.scene.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); }
}
function loop(now){
  raf=requestAnimationFrame(loop);
  const dt=Math.min(.1,(now-(last||now))/1000); last=now;
  views.forEach((v,k)=>{
    if(!v.host.isConnected){ if(!v.gone) v.gone=now; else if(now-v.gone>20000){ v.dispose(); views.delete(k); } return; }
    v.gone=0; if(!v.visible||document.hidden) return;
    v.acc+=dt; if(v.acc<1/v.fps-.002) return; const d=v.acc; v.acc=0; v.frame(d,now);
  });
  if(!views.size){ cancelAnimationFrame(raf); raf=0; }
}

/* ---------- state lookups (same view models as the 2D drawings) ---------- */
const S={
  plant:()=>typeof plView==='function'?plView():null,
  ahu:id=>()=>{
    const a=typeof ahuVals==='function'?ahuVals().find(x=>String(x.dev)===String(id)):null; if(!a) return null;
    const zones=typeof eqVals==='function'?eqVals().filter(e=>e.kind==='zone'&&String(e.ahu)===String(id)):[];
    const ov=typeof CTL_DEMO_DMP!=='undefined'&&typeof PLMODE!=='undefined'&&PLMODE==='demo'?CTL_DEMO_DMP:{};
    zones.forEach(z=>{ if(ov[z.id]!=null) z.v=Object.assign({},z.v,{damper:ov[z.id]}); });
    let oa=null; try{ oa=plView().oaDb; }catch(e){}
    return {a,x:a.v||{},zones,oa,on:typeof ahuOn==='function'?ahuOn(a.v||{}):false};
  },
  eq:id=>()=>{ const e=typeof eqVals==='function'?eqVals().find(x=>x.id===id):null; if(!e) return null; return {e,x:e.v||{},on:typeof eqFanOn==='function'?eqFanOn(e):false}; }
};

/* ================= models ================= */

/* ----- air handler (single zone or multizone with zone dampers) ----- */
let BH=null,BC=null;
function ctxBladeHot(){ return BH||(BH=new THREE.MeshStandardMaterial({color:0xf0a07a,metalness:.65,roughness:.32,emissive:0xe2603a,emissiveIntensity:.18})); }
function ctxBladeCold(){ return BC||(BC=new THREE.MeshStandardMaterial({color:0x8cc4f5,metalness:.65,roughness:.32,emissive:0x3d8fd6,emissiveIntensity:.18})); }
function buildAhu(v,a,zones){
  const M=mats(), sc=v.scene, mz=!!a.mz, N=mz?Math.max(zones.length,2):0;
  const D=mz?Math.max(1.8,N*.62):1.6, H=1.7, L=mz?5.2:6.2, root=new THREE.Group(); sc.add(root);
  root.position.set(-L/2,0,0);
  // base, back wall, floor
  root.add(at(box(L,.08,D+.2,M.cabDark),L/2,-.04,0));
  const back=at(box(L,H,.05,M.cab),L/2,H/2,-D/2); root.add(edges(back,0x5d7aa3,.4));
  const top=at(box(L,.04,D,M.glass),L/2,H,0); root.add(top);
  const front=at(box(L,H,.02,M.glass),L/2,H/2,D/2); root.add(front);
  const frame=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(L,H,D)),new THREE.LineBasicMaterial({color:0x8DB8E0,transparent:true,opacity:.55})); frame.position.set(L/2,H/2,0); root.add(frame);
  // outside air louver + damper at x=0
  const oaFrame=at(box(.08,H*.7,D*.9,M.trim),0,H*.4,0); root.add(oaFrame);
  const oa=louverBlades(6,.04,H*.66,D*.86); oa.position.set(0,H*.4,0); oa.userData.blades.forEach(b=>{ b.children[0].geometry=new THREE.BoxGeometry(.05,H*.66/6*.85,D*.84); }); root.add(oa);
  // return air duct on top
  const ra=at(box(.7,.7,D*.7,M.cab),.75,H+.35,0); root.add(edges(ra,0x8DB8E0,.4));
  // filter
  const fil=at(box(.12,H*.9,D*.92,new THREE.MeshStandardMaterial({color:0xd8dfe8,roughness:.9,map:M.fin})),1.25,H/2,0); root.add(fil);
  // supply fan
  const fx=2.2, hous=at(cyl(.62,.62,D*.55,M.dark,32),fx,H*.48,0); hous.rotation.x=Math.PI/2; root.add(edges(hous,0x5d7aa3,.5));
  const wheel=fanWheel(.55,9,M.fan); wheel.rotation.x=Math.PI/2; wheel.position.set(fx,H*.48,D*.05); root.add(wheel);
  const motor=at(cyl(.2,.2,.45,M.motor),fx+.1,.22,D*.36); motor.rotation.z=Math.PI/2; root.add(motor);
  const flows=[], ctx={root,wheel,oa,L,D,H,mz,zones:[],labels:{}};
  if(mz){
    // deck divider, hot deck (top) and cold deck (bottom) coils
    root.add(at(box(L-2.9,.05,D*.98,M.steel),2.9+(L-2.9)/2,H/2,0));
    ctx.hc=at(box(.22,H*.42,D*.92,coilMat(0xe2603a)),3.3,H*.75,0); root.add(edges(ctx.hc,0xffb08a,.5));
    ctx.cc=at(box(.22,H*.42,D*.92,coilMat(0x3d8fd6)),3.3,H*.25,0); root.add(edges(ctx.cc,0xa9d8ff,.5));
    // zone damper bank at x=L: one section per zone, hot blades over cold blades
    const zw=D/N;
    for(let i=0;i<N;i++){
      const z=zones[i]||null, cz=-D/2+zw*(i+.5), g=new THREE.Group(); g.position.set(L,0,cz);
      const fr=box(.06,H,zw*.96,M.trim); fr.position.y=H/2; g.add(fr);
      const hot=[],cold=[];
      for(let k=0;k<3;k++){
        const mk=(y,arr,m)=>{ const p=new THREE.Group(); p.position.set(.08,y,0); const b=box(.05,H*.42/3*.82,zw*.85,m); p.add(b); g.add(p); arr.push(p); };
        mk(H*.55+H*.42/3*(k+.5),hot,ctxBladeHot()); mk(H*.04+H*.42/3*(k+.5),cold,ctxBladeCold());
      }
      // zone branch duct
      const duct=box(1.2,.42,zw*.62,new THREE.MeshStandardMaterial({color:0x2a4870,metalness:.5,roughness:.4,transparent:true,opacity:.38,depthWrite:false})); duct.position.set(.85,H*.5,0); g.add(edges(duct,0x8DB8E0,.5));
      g.userData.pick=()=>{ const cur=ctx.zones[i]&&ctx.zones[i].z; if(v.onZone&&cur) v.onZone(cur); }; fr.userData.pick=g.userData.pick; duct.userData.pick=g.userData.pick;
      root.add(g); v.pickables.push({obj:g});
      const lab=v.label('',new THREE.Vector3(-L/2+L+1.45,i%2?H*.5-.75:H*.5+.75,cz),'sm',v.big&&z?()=>{ const cur=ctx.zones[i]&&ctx.zones[i].z; if(v.onZone&&cur) v.onZone(cur); }:null);
      ctx.zones.push({z,g,hot,cold,cz,lab,cur:null});
    }
    // flows: through the fan, then split to decks, then to each zone
    const paths=[];
    for(let i=0;i<N;i++){
      const cz=ctx.zones[i].cz;
      paths.push([[-.6,H*.4,0],[1.2,H*.45,cz*.4],[fx,H*.5,cz*.5],[2.9,H*.78,cz],[L,H*.78,cz],[L+.2,H*.55,cz],[L+1.4,H*.5,cz]]); // via hot deck
      paths.push([[-.6,H*.4,0],[1.2,H*.45,cz*.4],[fx,H*.5,cz*.5],[2.9,H*.22,cz],[L,H*.22,cz],[L+.2,H*.45,cz],[L+1.4,H*.5,cz]]); // via cold deck
    }
    const fl=new Flow(root,paths,Math.min(260,80+N*22),.055);
    fl.pick=i=>{ const zi=Math.floor(Math.random()*N), zz=ctx.zones[zi], hp=zz.cur==null?.5:clamp(zz.cur/100,0,1); return zi*2+(Math.random()<hp?0:1); };
    fl.p.forEach((q,i)=>q.k=fl.pick(i)); flows.push(fl); ctx.flow=fl;
  }else{
    ctx.hwc=at(box(.18,H*.85,D*.9,coilMat(0xe2603a)),3.3,H/2,0); root.add(ctx.hwc);
    ctx.cc=at(box(.22,H*.85,D*.9,coilMat(0x3d8fd6)),3.75,H/2,0); root.add(edges(ctx.cc,0xa9d8ff,.5));
    const sd=at(box(1.4,.75,D*.7,M.cab),L+.7,H*.5,0); root.add(edges(sd,0x8DB8E0,.35));
    const paths=[]; for(let i=0;i<5;i++){ const z=(i-2)*D*.17, y=H*(.25+.12*i); paths.push([[-.6,y,z],[1.25,y,z],[fx-.3,H*.48,z*.3],[fx+.6,y,z],[3.75,y,z],[L,y*.6+H*.2,z*.6],[L+1.4,H*.5,z*.4]]); }
    const fl=new Flow(root,paths,110,.06); flows.push(fl); ctx.flow=fl;
  }
  // labels
  ctx.labels.oa=v.label('',new THREE.Vector3(-L/2-.2,H+.35,D/2),'sm');
  ctx.labels.mat=v.label('',new THREE.Vector3(-L/2+1.7,H+.25,D/2),'sm');
  if(mz){ ctx.labels.hd=v.label('',new THREE.Vector3(-L/2+3.9,H*.75,D/2+.2),'sm hot'); ctx.labels.cd=v.label('',new THREE.Vector3(-L/2+3.9,H*.25,D/2+.2),'sm cold'); }
  else ctx.labels.sa=v.label('',new THREE.Vector3(-L/2+L+1.4,H*.5+.6,0),'sm cold');
  if(!v.big) Object.values(ctx.labels).forEach(l=>l.hide=true);
  if(!v.big) ctx.zones.forEach(z=>z.lab.hide=true);
  ctx.flows=flows; return ctx;
}
function mountAhu(host,id,big){
  const get=S.ahu(id), s0=get(); if(!s0) return null;
  const mz=!!s0.a.mz, N=mz?Math.max(s0.zones.length,2):0;
  const v=new View(host,{key:'ahu.'+id+(big?'.b':''),big,state:get,dist:mz?Math.max(9.5,7.5+N*.55):9.5,target:[mz?1.6:.6,.6,0],az:mz?1.12:-.75,el:mz?.3:.38,fov:big?34:30});
  if(mz) host.classList.add('mz');
  v.onZone=z=>{ if(typeof h3ZoneTap==='function') h3ZoneTap(z,id); };
  let ctx=buildAhu(v,s0.a,s0.zones), nz=s0.zones.length;
  const tmp=new THREE.Color(), tmp2=new THREE.Color();
  v.update=(s,dt,t)=>{
    if(s.zones.length!==nz){ // zone list arrived after first draw: rebuild
      v.scene.clear(); v.labels.forEach(l=>l.el.remove()); v.labels=[]; v.pickables=[]; lights(v.scene,v.big); ctx=buildAhu(v,s.a,s.zones); nz=s.zones.length; }
    const x=s.x, on=s.on;
    ctx.wheel.rotation.y+=on?dt*14:0;
    const oaAng=x.oa_dmp==null?Math.PI*.42:(1-clamp(x.oa_dmp,0,100)/100)*Math.PI*.46;
    ctx.oa.userData.blades.forEach(b=>b.rotation.z+=(oaAng-b.rotation.z)*Math.min(1,dt*3));
    const ci=x.chw_vlv==null?.0:clamp(x.chw_vlv/100,0,1), hi=x.hw_vlv==null?0:clamp(x.hw_vlv/100,0,1);
    if(ctx.cc){ ctx.cc.material.emissiveIntensity=.12+ci*.8+(ci>.05?Math.sin(t*3)*.08:0); }
    if(ctx.hc){ ctx.hc.material.emissiveIntensity=.12+hi*.8+(hi>.05?Math.sin(t*3)*.08:0); }
    if(ctx.hwc){ ctx.hwc.visible=x.hw_vlv!=null; ctx.hwc.material.emissiveIntensity=.1+hi*.8; }
    const fl=ctx.flow; fl.on=on; fl.speed=on?2.2:0;
    const mat=x.mat, cd=x.cd, hd=x.hd;
    if(ctx.mz){
      ctx.zones.forEach((zz,i)=>{
        if(s.zones[i]) zz.z=s.zones[i];
        const zv=zz.z?zz.z.v||{}:{}, dp=zv.damper==null?null:clamp(+zv.damper,0,100);
        zz.cur=zz.cur==null?(dp==null?50:dp):zz.cur+((dp==null?50:dp)-zz.cur)*Math.min(1,dt*2.5);
        const hk=zz.cur/100; zz.hot.forEach(b=>b.rotation.z=(1-hk)*Math.PI*.46); zz.cold.forEach(b=>b.rotation.z=hk*Math.PI*.46);
        if(zz.z){
          const sat=zv.sat!=null?zv.sat:(cd!=null&&hd!=null?cd+(hd-cd)*hk:null), sp=zv.space_sp, sp0=zv.space;
          const cls=sp0!=null&&sp!=null?(sp0-sp>2?'hot':sp-sp0>2?'cold':'ok'):'';
          v.setLabel(zz.lab,esc3(zz.z.tag.replace(/^Z-/,''))+'<b>'+(dp==null?'--':Math.round(dp)+'%')+'</b>'+(sp0!=null?f1(sp0)+'°':'')+(sat!=null&&v.big?'<br>'+f0(sat)+'° air':''),'sm '+cls);
        }else v.setLabel(zz.lab,'No zone data','sm');
      });
      fl.color=(k,u,c)=>{ const zi=k>>1, hot=!(k&1), zz=ctx.zones[zi], zv=zz.z?zz.z.v||{}:{};
        if(u<.35) return tcol(mat,c); if(u<.78) return tcol(hot?hd:cd,c);
        const mix=zv.sat!=null?zv.sat:(cd!=null&&hd!=null?cd+(hd-cd)*(zz.cur/100):null); return tcol(mix,c); };
      v.setLabel(ctx.labels.hd,'Hot deck<b>'+f1(hd)+'°</b>HW '+f0(x.hw_vlv)+'%','sm hot');
      v.setLabel(ctx.labels.cd,'Cold deck<b>'+f1(cd)+'°</b>CHW '+f0(x.chw_vlv)+'%','sm cold');
    }else{
      fl.color=(k,u,c)=>u<.55?tcol(mat,c):tcol(cd,c);
      v.setLabel(ctx.labels.sa,'Supply<b>'+f1(cd)+'°</b>CHW '+f0(x.chw_vlv)+'%','sm cold');
    }
    v.setLabel(ctx.labels.oa,'OA damper<b>'+f0(x.oa_dmp)+'%</b>'+(s.oa!=null?f0(s.oa)+'° out':''),'sm');
    v.setLabel(ctx.labels.mat,'Mixed<b>'+f1(mat)+'°</b>Fan '+(on?'ON':'OFF'),'sm '+(on?'ok':''));
    ctx.flows.forEach(f=>f.step(dt));
  };
  return v;
}
function esc3(s){ return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

/* ----- fan coil, exhaust fan, zone box, walk-in ----- */
function mountEq(host,id,big){
  const get=S.eq(id), s0=get(); if(!s0) return null;
  const k=s0.e.kind, M=mats();
  const v=new View(host,{key:'eq.'+id+(big?'.b':''),big,state:get,dist:k==='ef'?6.5:7,target:[0,.5,0],az:-.7,el:.42});
  const sc=v.scene, base=at(box(5.4,.06,2.6,M.floor),0,-.03,0); sc.add(base);
  let upd=()=>{};
  if(k==='fcu'){
    const cab=at(box(3.6,1.1,1.5,M.glass),0,.6,0); sc.add(cab);
    const fr=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(3.6,1.1,1.5)),new THREE.LineBasicMaterial({color:0x8DB8E0,transparent:true,opacity:.6})); fr.position.set(0,.6,0); sc.add(fr);
    sc.add(at(box(3.6,.05,1.5,M.cab),0,.05,0)); sc.add(at(box(3.6,1.1,.04,M.cab),0,.6,-.75));
    const grille=at(box(.06,.9,1.3,M.louver),-1.8,.6,0); sc.add(grille);
    const fil=at(box(.08,.9,1.3,new THREE.MeshStandardMaterial({color:0xd8dfe8,roughness:.9,map:M.fin})),-1.5,.6,0); sc.add(fil);
    const hous=at(cyl(.42,.42,.9,M.dark),-.6,.58,0); hous.rotation.x=Math.PI/2; sc.add(hous);
    const wh=fanWheel(.36,8,M.fan); wh.rotation.x=Math.PI/2; wh.position.set(-.6,.58,.1); sc.add(wh);
    const cc=at(box(.16,.9,1.3,coilMat(0x3d8fd6)),.55,.6,0), hc=at(box(.12,.9,1.3,coilMat(0xe2603a)),.85,.6,0); sc.add(cc); sc.add(hc);
    const out=at(box(.06,.8,1.2,M.louver),1.8,.6,0); sc.add(out);
    const paths=[]; for(let i=0;i<4;i++){ const z=(i-1.5)*.3, y=.3+i*.15; paths.push([[-2.4,y,z],[-1.5,y,z],[-.6,.58,z*.3],[.2,y,z],[1.8,y,z],[2.6,.6,z]]); }
    const fl=new Flow(sc,paths,50,.045);
    const lab=v.label('',[2.4,1.5,0],'sm');
    upd=(s,dt,t)=>{ const x=s.x; wh.rotation.y+=s.on?dt*16:0; fl.on=s.on; fl.speed=1.8;
      cc.material.emissiveIntensity=.1+clamp((x.chw_vlv||0)/100,0,1)*.9; hc.material.emissiveIntensity=.1+clamp((x.hw_vlv||0)/100,0,1)*.9; hc.visible=x.hw_vlv!=null;
      fl.color=(kk,u,c)=>u<.55?tcol(x.space,c):tcol(x.sat,c); fl.step(dt);
      v.setLabel(lab,'Supply<b>'+f1(x.sat)+'°</b>Room '+f1(x.space)+'°','sm '+(x.sat!=null&&x.space!=null&&x.sat<x.space?'cold':'hot')); lab.hide=!v.big; };
  }else if(k==='ef'){
    sc.add(at(box(2.4,.5,2.4,M.cabDark),0,.25,0));
    const curb=at(cyl(.85,.95,.5,M.cab),0,.75,0); sc.add(edges(curb,0x8DB8E0,.4));
    const hood=new THREE.Mesh(new THREE.SphereGeometry(1.15,32,16,0,Math.PI*2,0,Math.PI/2.2),new THREE.MeshStandardMaterial({color:0x5a7fae,metalness:.6,roughness:.35,transparent:true,opacity:.55,side:THREE.DoubleSide}));
    hood.position.y=1.15; sc.add(hood);
    const wh=fanWheel(.7,8,M.fan); wh.position.y=1.08; sc.add(wh);
    const paths=[]; for(let i=0;i<8;i++){ const a=i/8*Math.PI*2; paths.push([[Math.cos(a)*.2,.3,Math.sin(a)*.2],[Math.cos(a)*.3,1.05,Math.sin(a)*.3],[Math.cos(a)*1.0,1.2,Math.sin(a)*1.0],[Math.cos(a)*1.6,.9,Math.sin(a)*1.6]]); }
    const fl=new Flow(sc,paths,56,.045); fl.color=(kk,u,c)=>c.set(0xd7e6f7);
    const lab=v.label('',[0,2.3,0],'sm');
    upd=(s,dt)=>{ wh.rotation.y+=s.on?dt*18:0; fl.on=s.on; fl.speed=1.6; fl.step(dt);
      const x=s.x, alarm=x.cmd===1&&x.status===0; v.setLabel(lab,(alarm?'NOT PROVEN':s.on?'RUNNING':'OFF')+(x.temp!=null?'<b>'+f1(x.temp)+'°</b>':''),'sm '+(alarm?'bad':s.on?'ok':'')); lab.hide=!v.big&&!alarm; };
  }else if(k==='zone'){
    const duct=at(box(3.8,.8,1.1,M.glass),0,.7,0); sc.add(duct);
    const fr=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(3.8,.8,1.1)),new THREE.LineBasicMaterial({color:0x8DB8E0,transparent:true,opacity:.6})); fr.position.set(0,.7,0); sc.add(fr);
    const hotIn=at(box(1,.36,1,M.cab),-1.4,1.3,0), coldIn=at(box(1,.36,1,M.cab),-1.4,.1,0); sc.add(hotIn); sc.add(coldIn);
    const mk=(y)=>{ const p=new THREE.Group(); p.position.set(-.85,y,0); p.add(box(.04,.3,.95,M.blade)); sc.add(p); return p; };
    const hb=[mk(1.15),mk(1.45)], cb=[mk(-.05),mk(.25)];
    sc.add(at(box(.05,.22,1,coilMat(0xe2603a)),-1.85,1.3,0)); sc.add(at(box(.05,.22,1,coilMat(0x3d8fd6)),-1.85,.1,0));
    const paths=[[[-2.2,1.3,0],[-.85,1.3,0],[-.4,.8,0],[2.3,.7,0]],[[-2.2,.1,0],[-.85,.1,0],[-.4,.6,0],[2.3,.7,0]]];
    const fl=new Flow(sc,paths,40,.045); let cur=50;
    fl.pick=()=>Math.random()<cur/100?0:1;
    const lab=v.label('',[1.6,1.55,0],'sm');
    upd=(s,dt)=>{ const x=s.x, dp=x.damper==null?50:clamp(x.damper,0,100); cur+=(dp-cur)*Math.min(1,dt*2.5); const hk=cur/100;
      hb.forEach(b=>b.rotation.z=(1-hk)*Math.PI*.46); cb.forEach(b=>b.rotation.z=hk*Math.PI*.46);
      fl.on=true; fl.speed=1.4; fl.color=(kk,u,c)=>u<.5?c.set(kk?0x5fb4ff:0xff8a5a):tcol(x.sat,c); fl.step(dt);
      v.setLabel(lab,(x.damper==null?'--':Math.round(x.damper)+'% hot')+'<b>'+f1(x.space)+'°</b>'+(x.space_sp!=null?'SP '+f1(x.space_sp)+'°':''),'sm'); lab.hide=!v.big; };
  }else{ // walk-in / refrigeration
    const b=at(box(3,1.8,2,M.white),0,.9,0); sc.add(edges(b,0x8DB8E0,.4));
    const door=at(box(.9,1.5,.06,M.steel),.6,.78,1.03); sc.add(door);
    const glow=at(box(.5,.3,.05,new THREE.MeshBasicMaterial({color:0x5fb4ff,toneMapped:false})),-.8,1.3,1.03); sc.add(glow);
    const cu=at(box(1,.5,.7,M.cab),0,2.05,0); sc.add(cu); const wh=fanWheel(.22,6,M.fan); wh.position.set(0,2.32,0); sc.add(wh);
    const lab=v.label('',[0,2.8,0],'sm');
    upd=(s,dt,t)=>{ const x=s.x, hi=s.e.hi, warm=x.temp!=null&&hi!=null&&x.temp>hi; wh.rotation.y+=dt*10;
      glow.material.color.set(warm?0xff5a47:0x5fb4ff); v.setLabel(lab,'Box<b>'+f1(x.temp)+'°</b>'+(hi!=null?'limit '+hi+'°':''),'sm '+(warm?'bad':'cold')); lab.hide=!v.big&&!warm; };
  }
  v.update=upd; return v;
}

/* ----- central plant ----- */
function mountPlant(host){
  const v=new View(host,{key:'plant',big:true,state:S.plant,dist:27,target:[1.2,.6,.4],az:-.5,el:.55,fov:36,fps:45});
  v.minD=9; v.maxD=34;
  const M=mats(), sc=v.scene;
  sc.add(at(box(24,.3,13,M.concrete),0,-.15,0));
  const grid=new THREE.GridHelper(24,24,0x2a4366,0x1c2f4c); grid.position.y=.01; sc.add(grid);
  // chiller: evaporator (lower) and condenser (upper) shells, compressor and motor on top
  const CH=new THREE.Group(); CH.position.set(0,0,0); sc.add(CH);
  const evap=cyl(.6,.6,4,new THREE.MeshStandardMaterial({color:0x2f6fb0,metalness:.6,roughness:.35,emissive:0x2f7fe0,emissiveIntensity:0}),32); evap.rotation.z=Math.PI/2; evap.position.set(0,.75,.45); CH.add(evap);
  const cond=cyl(.55,.55,4,new THREE.MeshStandardMaterial({color:0x2f8c94,metalness:.6,roughness:.35,emissive:0x2fb0a0,emissiveIntensity:0}),32); cond.rotation.z=Math.PI/2; cond.position.set(0,.75,-.75); CH.add(cond);
  [-1.7,1.7].forEach(x=>CH.add(at(box(.15,.2,2.2,M.cabDark),x,.1,-.15)));
  const comp=cyl(.45,.45,1.3,M.steel); comp.rotation.z=Math.PI/2; comp.position.set(-.3,1.75,-.15); CH.add(comp);
  const mot=cyl(.38,.38,1,new THREE.MeshStandardMaterial({color:0x5a7fae,metalness:.5,roughness:.4,emissive:0x4ee08f,emissiveIntensity:0})); mot.rotation.z=Math.PI/2; mot.position.set(1.0,1.75,-.15); CH.add(mot);
  const panel=at(box(.6,1.4,.35,M.white),2.3,.7,.9); CH.add(panel);
  const lamp=at(new THREE.Mesh(new THREE.SphereGeometry(.09,12,8),new THREE.MeshBasicMaterial({color:0x8592a3,toneMapped:false})),2.3,1.25,1.09); CH.add(lamp);
  // cooling tower
  const TW=new THREE.Group(); TW.position.set(-8,0,-2.5); sc.add(TW);
  const twb=at(box(3,2.6,3,new THREE.MeshStandardMaterial({color:0x5f7590,metalness:.3,roughness:.6,map:(()=>{const t=mats().fin.clone();t.repeat.set(1,8);t.rotation=Math.PI/2;t.needsUpdate=true;return t})()})),0,1.3,0); TW.add(edges(twb,0x8DB8E0,.35));
  TW.add(at(box(3.2,.25,3.2,M.cabDark),0,.12,0));
  const shroud=at(cyl(1.15,1.2,.7,M.cab,36),0,2.95,0); TW.add(shroud);
  const twFan=fanWheel(1.05,7,M.fan); twFan.position.y=3.15; TW.add(twFan);
  // pumps
  function pump(x,z,col){ const g=new THREE.Group(); g.position.set(x,0,z); sc.add(g);
    g.add(at(box(1.3,.18,.6,M.cabDark),0,.09,0)); const body=cyl(.32,.32,.35,new THREE.MeshStandardMaterial({color:col,metalness:.5,roughness:.4}),24); body.rotation.x=Math.PI/2; body.position.set(-.35,.5,0); g.add(body);
    const m=cyl(.24,.24,.7,M.motor); m.rotation.z=Math.PI/2; m.position.set(.3,.5,0); g.add(m);
    const cpl=new THREE.Group(); cpl.position.set(-.05,.5,0); const c1=box(.12,.36,.08,M.gold); cpl.add(c1); const c2=box(.12,.08,.36,M.gold); cpl.add(c2); g.add(cpl);
    const led=at(new THREE.Mesh(new THREE.SphereGeometry(.07,10,8),new THREE.MeshBasicMaterial({color:0x5d6b7d,toneMapped:false})),.3,.82,0); g.add(led); return {g,cpl,led}; }
  const cwp=pump(-4.2,1.6,0x2f8c94), chwp=pump(4.5,2.4,0x2f6fb0), hwp=pump(7.6,-2.2,0xc0552f);
  // PHX-1 plate heat exchanger
  const PX=new THREE.Group(); PX.position.set(-4.3,0,-3.9); sc.add(PX);
  for(let i=0;i<9;i++) PX.add(at(box(.07,1.3,.9,i%2?M.steel:M.trim),-.35+i*.09,.85,0));
  PX.add(at(box(1.2,.12,1.1,M.cabDark),0,.12,0)); const pxGlow=at(box(.95,1.4,1,new THREE.MeshBasicMaterial({color:0x4ee08f,transparent:true,opacity:0,toneMapped:false,depthWrite:false})),0,.85,0); PX.add(pxGlow);
  // boilers
  function boiler(x,z){ const g=new THREE.Group(); g.position.set(x,0,z); sc.add(g);
    const b=at(box(1.5,1.9,1.2,new THREE.MeshStandardMaterial({color:0xb8c4d2,metalness:.4,roughness:.45})),0,.95,0); g.add(edges(b,0x8DB8E0,.3));
    const win=at(box(.5,.35,.04,new THREE.MeshBasicMaterial({color:0x331a10,toneMapped:false})),0,.75,.62); g.add(win);
    const flue=at(cyl(.16,.16,1.1,M.steel),.4,2.45,-.3); g.add(flue); return {g,win}; }
  const b1=boiler(8.6,.6), b2=boiler(10.4,.6);
  // the building the loops serve
  const BL=new THREE.Group(); BL.position.set(8.8,0,4.6); sc.add(BL);
  const bld=at(box(4.4,2.2,1.8,new THREE.MeshStandardMaterial({color:0x8a7a68,metalness:.1,roughness:.85})),0,1.1,0); BL.add(bld);
  const roof=at(new THREE.Mesh(new THREE.ConeGeometry(2.9,1,4),new THREE.MeshStandardMaterial({color:0x3b3f48,roughness:.8})),0,2.7,0); roof.rotation.y=Math.PI/4; roof.scale.z=.45; BL.add(roof);
  const winMat=new THREE.MeshBasicMaterial({color:0xffd58a,toneMapped:false,transparent:true,opacity:.25});
  for(let i=0;i<5;i++) for(let j=0;j<2;j++) BL.add(at(box(.45,.5,.03,winMat),-1.7+i*.85,.7+j*.85,.92));
  // pipes
  const pm=c=>new THREE.MeshStandardMaterial({color:c,metalness:.45,roughness:.4,emissive:c,emissiveIntensity:.15});
  const P={
    cws:[[-6.4,2.2,-1.2],[-6.4,1.2,1.6],[-4.6,.5,1.6],[-3.8,.5,1.6],[-2.6,.5,-.75],[-2,.75,-.75]],                 // tower basin to pump to condenser
    cwr:[[2,.75,-.75],[2.6,.75,-1.9],[1,2.9,-1.9],[-5.5,2.9,-1.9],[-6.8,2.6,-2.5]],                                  // condenser back to tower top
    chs:[[2,.75,.45],[3.4,.6,1.2],[4.1,.5,2.4],[4.9,.5,2.4],[6.4,.5,3.4],[7,.9,4.2]],                                 // evaporator to CHW pump to building
    chr:[[10.6,.9,4.2],[11.6,.4,3.2],[11.6,.35,-3.6],[-1,.35,-3.6],[-2.4,.75,.45],[-2,.75,.45]]                       // building back to evaporator
  };
  P.hws=[[9.5,1.9,.1],[9.5,2.3,2.4],[9.6,2.3,3.6]];
  P.hwr=[[11.0,1.4,3.7],[12,1.2,2],[12,.5,-2.2],[8.1,.5,-2.2],[7.3,.5,-2.2],[8.6,.4,.1],[10.4,.4,.1]];
  const pxc=[[-3.8,.5,1.6],[-4.3,.6,-3.4]], pxh=[[-4.3,1.2,-3.4],[-1,.35,-3.6]];
  const meshes={}; const cols={cws:0x2f8c94,cwr:0xd08a55,chs:0x3d8fd6,chr:0x6aa7e0,hws:0xe2603a,hwr:0xc98a6a};
  Object.entries(P).forEach(([k,pts])=>{ if(!Array.isArray(pts)) return; meshes[k]=pipe(sc,pts,.12,pm(cols[k])); });
  meshes.pxc=pipe(sc,pxc,.08,pm(0x5f7590)); meshes.pxh=pipe(sc,pxh,.08,pm(0x5f7590));
  const flows={};
  [['cw',['cws','cwr']],['chw',['chs','chr']],['hw',['hws','hwr']]].forEach(([k,ks])=>{ flows[k]=new Flow(sc,ks.map(n=>P[n]),70,.075); });
  flows.px=new Flow(sc,[pxc,pxh],16,.06);
  const vapor=new Flow(sc,Array.from({length:6},(_,i)=>{const a=i/6*Math.PI*2;return [[-8+Math.cos(a)*.6,3.3,-2.5+Math.sin(a)*.6],[-8+Math.cos(a)*.9,4.6,-2.5+Math.sin(a)*.9],[-8+Math.cos(a)*1.4,6,-2.5+Math.sin(a)*1.4]];}),40,.14);
  vapor.mesh.material.opacity=.22; vapor.mesh.scale.setScalar(1); vapor.color=(k,u,c)=>c.set(0xe8f0fa);
  const flue=new Flow(sc,[[[8.95,3,.3],[9.1,4.4,.3]],[[10.75,3,.3],[10.9,4.4,.3]]],18,.1); flue.mesh.material.opacity=.3;
  // labels
  const L={
    ch:v.label('',[0,3.1,.4]), tw:v.label('',[-8,4.9,-2.5]), cwp:v.label('',[-4.2,1.5,1.6],'sm'), chwp:v.label('',[4.5,1.5,2.4],'sm'),
    hwp:v.label('',[7.6,1.4,-2.2],'sm'), px:v.label('',[-4.3,2.2,-3.9],'sm'), b1:v.label('',[8.6,2.9,.6],'sm'), b2:v.label('',[10.4,2.9,.6],'sm'),
    bl:v.label('',[8.8,3.9,4.6]), walk:v.label('',[-1.5,.2,3.6],'sm')
  };
  // tap a machine to open its details on the schematic tools
  const tap=(obj,fn)=>{ obj.userData.pick=fn; v.pickables.push({obj}); };
  tap(CH,()=>typeof plOpenEquip==='function'?plOpenEquip('chiller'):null);
  tap(TW,()=>typeof plOpenEquip==='function'?plOpenEquip('tower'):null);
  const tmp=new THREE.Color();
  v.update=(V,dt,t)=>{
    const run=!!V.run, fault=!!V.fault, cw=!!V.cwp, chw=!!V.chwp&&(V.flow==null||V.flow>50), hz=V.hz||0, hwOn=V.hwp!=null?!!V.hwp:false;
    // chiller
    const fla=V.fla==null?(run?60:0):V.fla;
    evap.material.emissiveIntensity=run?.15+.35*clamp(fla/100,0,1):0; cond.material.emissiveIntensity=run?.12+.3*clamp(fla/100,0,1):0;
    mot.material.emissiveIntensity=run&&!fault?.25+Math.sin(t*6)*.08:0;
    lamp.material.color.set(fault?0xff5a47:run?0x4ee08f:0x8592a3);
    comp.rotation.x+=run?dt*0:0;
    v.setLabel(L.ch,'Chiller '+(fault?'TRIPPED':run?'RUNNING':'OFF')+'<b>'+f1(V.lchw)+'°</b>'+(run&&V.fla!=null?Math.round(V.fla)+'% FLA':'leaving CHW'),fault?'bad':run?'ok':'');
    // tower
    twFan.rotation.y+=hz>1?dt*hz*.35:0; vapor.on=cw&&hz>1; vapor.speed=1.1; vapor.step(dt);
    v.setLabel(L.tw,'Tower<b>'+f1(V.ecwt)+'°</b>'+(hz>1?Math.round(hz)+' Hz':'fan off')+(V.oaWb!=null?' · WB '+f0(V.oaWb)+'°':''),'cold');
    // pumps
    [[cwp,cw,L.cwp,'CW pump'],[chwp,!!V.chwp,L.chwp,'CHW pump'],[hwp,hwOn,L.hwp,'HW pump']].forEach(([p,on,l,n])=>{ p.cpl.rotation.x+=on?dt*20:0; p.led.material.color.set(on?0x4ee08f:0x5d6b7d); v.setLabel(l,n+'<b>'+(on?'ON':'OFF')+'</b>','sm '+(on?'ok':'')); });
    // PHX-1
    pxGlow.material.opacity=V.phx?.18+Math.sin(t*2)*.06:0; flows.px.on=!!V.phx; flows.px.speed=2; flows.px.color=(k,u,c)=>tcol(k?V.phxOut:V.ecwt,c); flows.px.step(dt);
    v.setLabel(L.px,'PHX-1<b>'+(V.phx?'FREE COOLING':'OFF')+'</b>','sm '+(V.phx?'ok':''));
    // boilers
    const fire=f=>f!=null&&f>2;
    [[b1,V.b1,L.b1,'B-1',V.bLock1],[b2,V.b2,L.b2,'B-2',V.bLock2]].forEach(([b,f,l,n,lock])=>{ const on=fire(f); b.win.material.color.set(on?C(0xff7a2a).lerp(C(0xffd27a),.4+.3*Math.sin(t*9+(n==='B-2'?1:0))):C(0x331a10));
      v.setLabel(l,n+'<b>'+(lock?'LOCKOUT':on?Math.round(f)+'%':'OFF')+'</b>','sm '+(lock?'bad':on?'hot':'')); });
    flue.on=fire(V.b1)||fire(V.b2); flue.speed=.8; flue.color=(k,u,c)=>c.set(0xcfd6df); flue.step(dt);
    // loops
    flows.cw.on=cw; flows.cw.speed=3; flows.cw.color=(k,u,c)=>tcol(k?V.lcwt:V.ecwt,c); flows.cw.step(dt);
    flows.chw.on=chw; flows.chw.speed=clamp((V.flow||400)/140,1.2,5); flows.chw.color=(k,u,c)=>tcol(k?V.chwr:(V.chws!=null?V.chws:V.lchw),c); flows.chw.step(dt);
    flows.hw.on=hwOn; flows.hw.speed=2.4; flows.hw.color=(k,u,c)=>tcol(k?V.hwr:V.hws,c); flows.hw.step(dt);
    meshes.cws.material.emissive=tcol(V.ecwt,tmp).clone(); meshes.cwr.material.emissive=tcol(V.lcwt,tmp).clone();
    meshes.chs.material.emissive=tcol(V.chws!=null?V.chws:V.lchw,tmp).clone(); meshes.chr.material.emissive=tcol(V.chwr,tmp).clone();
    meshes.hws.material.emissive=tcol(V.hws,tmp).clone(); meshes.hwr.material.emissive=tcol(V.hwr,tmp).clone();
    ['cws','cwr'].forEach(k=>meshes[k].material.emissiveIntensity=cw?.35:.08); ['chs','chr'].forEach(k=>meshes[k].material.emissiveIntensity=chw?.35:.08); ['hws','hwr'].forEach(k=>meshes[k].material.emissiveIntensity=hwOn?.35:.08);
    // building
    const h=V.hour==null?12:V.hour, night=h<7||h>18.5; winMat.opacity=night?.85:.25;
    v.setLabel(L.bl,'Building<b>'+f1(V.chws!=null?V.chws:V.lchw)+'° / '+f1(V.chwr)+'°</b>CHW supply / return'+(V.hws!=null?' · HW '+f0(V.hws)+'°':''),'cold');
    v.setLabel(L.walk,'Walk-in<b>'+f1(V.walk)+'°</b>','sm '+(V.walk>41?'bad':'cold')); L.walk.hide=V.walk==null;
  };
  return v;
}

/* ---------- mounting ---------- */
function mountOne(el){
  if(el.dataset.h3done) return; el.dataset.h3done='1';
  if(!mode3d) return;
  load().then(()=>{
    if(!el.isConnected) return;
    const kind=el.dataset.h3, id=el.dataset.id, big=el.dataset.big==='1';
    const key=kind==='plant'?'plant':kind==='ahu'?'ahu.'+id+(big?'.b':''):'eq.'+id+(big?'.b':'');
    let v=views.get(key);
    if(v&&!v.host.isConnected){ v.mount(el); }
    else{ if(v){ v.dispose(); views.delete(key); }
      v=kind==='plant'?mountPlant(el):kind==='ahu'?mountAhu(el,id,big):mountEq(el,id,big); }
    if(!v) return; views.set(key,v);
    if(!raf){ last=0; raf=requestAnimationFrame(loop); }
  }).catch(()=>{});
}
function scan(root){ (root||document).querySelectorAll('[data-h3]:not([data-h3done])').forEach(mountOne); }
new MutationObserver(ms=>{ for(const m of ms) for(const n of m.addedNodes) if(n.nodeType===1){ if(n.matches&&n.matches('[data-h3]')) mountOne(n); else if(n.querySelector&&n.querySelector('[data-h3]')) scan(n); } })
  .observe(document.documentElement,{childList:true,subtree:true});
if(document.readyState!=='loading') scan(); else document.addEventListener('DOMContentLoaded',()=>scan());

window.H3={
  on:()=>mode3d&&!failed,
  set(on){ mode3d=!!on; try{ localStorage.setItem('ciq_3d_eq',on?'1':'0'); }catch(e){}
    if(!on){ views.forEach(v=>{ v.host.parentElement&&v.host.parentElement.classList.remove('h3on'); v.dispose(); }); views.clear(); document.querySelectorAll('[data-h3done]').forEach(e=>{ delete e.dataset.h3done; e.innerHTML=''; }); }
    else scan(); },
  toggleHtml(){ return '<span class="h3tog" role="group" aria-label="Drawing style"><button class="'+(mode3d?'sel':'')+'" onclick="H3.set(1);plBuilt=\'\';drawPlant()">3D</button><button class="'+(mode3d?'':'sel')+'" onclick="H3.set(0);plBuilt=\'\';drawPlant()">Schematic</button></span>'; },
  holder(kind,id,big){ return '<div data-h3="'+kind+'"'+(id!=null?' data-id="'+esc3(id)+'"':'')+(big?' data-big="1"':'')+'></div>'; }
};
})();
