/* Clubhouse IQ: 3D equipment and plant views (three.js r149, vendored at /vendor/three.min.js).

   Any element with data-h3="<kind>" (and data-id) gets a live 3D model that
   reads the same values as the rest of the Plant screen.
     plant   the central plant: tower, York YK chiller, pumps, PHX-1, boilers,
             walk-in and the clubhouse, all piped together
     ahu     an air handler: OA hood and damper, return damper, filter, coils
             with their control valves, blower and motor; multizones show the
             hot and cold decks and every zone damper at its BAS position
     fcu, ef, zone, ref   fan coil, exhaust fan, zone mixing box, walk-in
     blr     boiler rooms: id "heat" (B-1/B-2 heating) or "dhw" (domestic)
   Every view turns by hand (1/2): drag sideways to spin it (on a phone, up
   and down still scrolls the page); with a mouse, drag up and down to tilt.
   Pinch, or the + and - buttons, zoom. It stays framed at every angle,
   labels included, and "Reset view" or a double tap puts it back. Nothing
   turns on its own. Small cards turn too and swing back after a few seconds.
   Water and air move as glowing streaks colored by their real temperature, dampers and valves stand
   at their BAS positions, fans and pumps spin when proven running.
   One WebGL renderer draws every view and copies each frame into that view's
   own canvas, so a grid of cards costs one GPU context. Parts that never move
   are merged into a few meshes when a model is finished (see bake), so any
   part that is moved later must be made with dyn(). When the device can't
   do WebGL the 2D drawings stay as they were. */
(function(){
'use strict';
const RM=matchMedia('(prefers-reduced-motion: reduce)');
const HQ=!matchMedia('(pointer:coarse)').matches; // mouse devices (the HVAC PC, laptops) render sharper
let THREE=null, R=null, ENV=null, loading=null, failed=false, GL=null;
let mode3d=true, plant3d=true;
try{ mode3d=localStorage.getItem('ciq_3d_eq')!=='0'; plant3d=localStorage.getItem('ciq_3d_plant')!=='0'; }catch(e){}
const views=new Map();
let raf=0, last=0;

/* ---------- styles ---------- */
const css=document.createElement('style');
css.textContent=
'[data-h3]{position:relative;display:none;overflow:hidden;background:#0a1628}.h3on>[data-h3]{display:block}.h3on>svg,.h3on>.h3hide{display:none!important}'+
'[data-h3] canvas.h3c{display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab;outline:none}[data-h3] canvas.h3c:active{cursor:grabbing}'+
'[data-h3] canvas.h3c:focus-visible{box-shadow:inset 0 0 0 2px #DCC27C}'+
'.h3lead{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block!important}.h3lead line{stroke:rgba(190,212,240,.55);stroke-width:1}.h3lead circle{fill:#dcebff;stroke:rgba(8,18,36,.8);stroke-width:1}'+
'.h3l{position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;font:600 10.5px Figtree,system-ui,sans-serif;color:#c3d3e8;will-change:transform;'+
  'background:linear-gradient(180deg,rgba(16,30,54,.9),rgba(8,17,33,.9));border:1px solid rgba(150,180,220,.28);border-left:3px solid #7f97b5;border-radius:7px;padding:4px 9px 4px 8px;text-align:left;line-height:1.25;'+
  'box-shadow:0 6px 16px rgba(0,0,0,.4);transition:opacity .25s}'+
'.h3l b{display:block;font-size:14px;font-weight:800;color:#fff;font-variant-numeric:tabular-nums}.h3l.sm{font-size:9.5px;padding:3px 7px 3px 6px}.h3l.sm b{font-size:12.5px}.h3l i{font-style:normal;color:#DCC27C}'+
'.h3l.hot{border-left-color:#ff7a45}.h3l.hot b{color:#ffc3a0}.h3l.cold{border-left-color:#4aa3ff}.h3l.cold b{color:#b5dcff}.h3l.cw{border-left-color:#35c9a5}.h3l.cw b{color:#b4f0df}'+
'.h3l.bad{border-color:#ff5a47;background:rgba(120,20,12,.9);color:#ffe1dc}.h3l.bad b{color:#fff}.h3l.ok{border-left-color:#45d483}.h3l.ok b{color:#8ff0b9}.h3l.pick{pointer-events:auto;cursor:pointer}'+
'.h3dead canvas.h3c{filter:grayscale(1) brightness(.6)}.h3dead .h3l{filter:grayscale(1) brightness(.75)}'+
'.h3sign{position:absolute;left:50%;top:8px;transform:translateX(-50%);z-index:3;background:#b3362d;color:#fff;font:800 11.5px Figtree,system-ui,sans-serif;letter-spacing:.3px;padding:4px 10px;border-radius:99px;white-space:nowrap;pointer-events:none}'+
'.h3l.pick:hover{border-color:#DCC27C}.h3l.sel{border-color:#DCC27C;box-shadow:0 0 0 2px rgba(220,194,124,.5)}'+
'.h3ui{position:absolute;right:8px;bottom:8px;z-index:4;display:flex;gap:6px;align-items:center}'+
'.h3ui button{min-width:38px;height:38px;padding:0 11px;border:1px solid rgba(160,190,230,.35);border-radius:10px;background:rgba(9,19,37,.82);color:#e4eefb;font:700 12.5px Figtree,system-ui,sans-serif;cursor:pointer}'+
'.h3ui button:hover,.h3ui button:focus-visible{border-color:#DCC27C;outline:none}.h3ui button[hidden]{display:none}.h3ui .zz{font-size:19px;line-height:1;padding:0}'+
'.h3o{position:absolute;left:10px;bottom:10px;z-index:3;display:flex;align-items:center;gap:6px;color:#a9bdd6;font:600 11.5px Figtree,system-ui,sans-serif;pointer-events:none;transition:opacity .5s}.h3o svg{width:18px;height:18px;display:block!important}.h3o.gone{opacity:0}'+
'.h3key{position:absolute;left:10px;top:10px;z-index:3;display:flex;flex-wrap:wrap;gap:4px 12px;max-width:calc(100% - 20px);color:#c3d3e8;font:600 11px Figtree,system-ui,sans-serif;pointer-events:none}.h3key i{display:inline-block;width:14px;height:5px;border-radius:3px;margin-right:5px;vertical-align:2px}'+
'.h3tog{display:inline-flex;border:1.5px solid var(--edge-lit);border-radius:12px;overflow:hidden;vertical-align:middle}'+
'.h3tog button{border:0;background:var(--panel);min-height:36px;padding:0 12px;font-weight:800;font-size:13px;color:var(--mid);cursor:pointer}'+
'.h3tog button.sel{background:var(--ice);color:#fff}'+
'.plfig.pl3on>svg,.plfig.pl3on>.fxc,.plfig.pl3on>.fxlight,.plfig.pl3on>.fxlbl,.plfig.pl3on>.fxnote,.plfig.pl3on+.plhint{display:none!important}'+
'.plfig.pl3on{overflow:hidden}.plfig.pl3on>[data-h3]{display:block;height:min(74vh,720px)}'+
'@media(max-width:640px){.plfig.pl3on{margin-left:-6px;margin-right:-6px}.plfig.pl3on>[data-h3]{width:auto;height:min(150vw,76vh)}}'+
'#plWall .plfig.pl3on>[data-h3]{width:100%;height:100%}'+
'.blr3{border-radius:var(--r);overflow:hidden;box-shadow:var(--shadow);margin-bottom:12px}.blr3>[data-h3]{display:block;height:min(62vh,500px)}'+
'.ahdet [data-h3]{height:min(56vh,440px);border-radius:var(--r)}.ahdet [data-h3].mz{height:min(62vh,500px)}'+
'.eqbig [data-h3]{height:min(52vh,400px);border-radius:var(--r)}'+
'.ahc [data-h3],.eqc [data-h3]{height:140px;margin:4px -6px 2px;border-radius:10px}';
document.head.appendChild(css);

/* ---------- loading ---------- */
function webglOk(){ if(GL!=null) return GL; try{ const c=document.createElement('canvas'); GL=!!(c.getContext('webgl2')||c.getContext('webgl')); }catch(e){ GL=false; } return GL; }
function load(){
  if(THREE) return Promise.resolve(THREE);
  if(failed) return Promise.reject(new Error('3D not available'));
  if(loading) return loading;
  if(!webglOk()){ failed=true; return Promise.reject(new Error('No WebGL')); }
  loading=new Promise((ok,no)=>{
    const go=()=>{ THREE=window.THREE; try{ init(); ok(THREE); }catch(e){ console.warn('3D init',e); failed=true; no(e); } };
    if(window.THREE){ go(); return; }
    const s=document.createElement('script'); s.src='/vendor/three.min.js'; s.async=true;
    s.onload=go; s.onerror=()=>{ failed=true; no(new Error('Could not load 3D')); };
    document.head.appendChild(s);
  });
  return loading;
}
function init(){
  // read hex colors as the screen colors they look like; without this every surface came out pale
  if(THREE.ColorManagement&&'legacyMode' in THREE.ColorManagement) THREE.ColorManagement.legacyMode=false;
  R=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});
  R.setClearColor(0x0a1628,1);
  R.outputEncoding=THREE.sRGBEncoding;
  R.toneMapping=THREE.ACESFilmicToneMapping; R.toneMappingExposure=1.12;
  R.shadowMap.enabled=true; R.shadowMap.type=THREE.PCFSoftShadowMap;
  R.domElement.addEventListener('webglcontextlost',e=>{ e.preventDefault(); lost(); });
  ENV=makeEnv();
}
/* Phones take the graphics context away when the app sits in the background or
   memory runs short. The 2D drawings show meanwhile, then every view is built
   again on a new context. After four losses in ten minutes it stays 2D. */
let losses=[];
function lost(){
  drop(()=>true); RW=RH=0; R=null; ENV=null; THREE=null; loading=null;
  losses=losses.filter(t=>Date.now()-t<600000); losses.push(Date.now());
  if(losses.length>4){ failed=true; if(typeof plRefresh==='function'&&typeof plBuilt!=='undefined'&&typeof TAB!=='undefined'&&TAB==='plant'){ plBuilt=''; drawPlant(); } return; }
  const again=()=>{ if(document.hidden){ document.addEventListener('visibilitychange',again,{once:true}); return; }
    document.querySelectorAll('[data-h3done]').forEach(e=>{ delete e.dataset.h3done; e.innerHTML=''; }); scan(); };
  setTimeout(again,800);
}
/* A small studio, blurred into an environment map: big soft key light
   overhead, a warm wall on one side and a cool one on the other. It gives
   metal and glass something to reflect. */
function makeEnv(){
  const s=new THREE.Scene(), g=new THREE.BoxGeometry(1,1,1);
  s.add(new THREE.Mesh(new THREE.BoxGeometry(40,16,40),new THREE.MeshBasicMaterial({color:0x0c1626,side:THREE.BackSide})));
  const lamp=(r,gg,b,x,y,z,sx,sy,sz)=>{ const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:new THREE.Color(r,gg,b)})); m.position.set(x,y,z); m.scale.set(sx,sy,sz); s.add(m); };
  // two overhead strips with a dark gap between them: metal shows a clean highlight edge
  lamp(6,6,6.4, -6,7.8,0, 1.7,.2,18); lamp(4.5,4.5,5, 6,7.8,2, 1.2,.2,14);
  lamp(3.4,2.4,1.5, -19.8,2.6,4, .2,4,5);
  lamp(.8,1.6,3.6, 19.8,4,-5, .2,6,6);
  lamp(1.6,1.7,2.0, 3,3.4,19.8, 7,2,.2);
  lamp(.7,1.1,2.2, 0,5,-19.8, 18,.9,.2);
  lamp(.03,.045,.07, 0,-7.9,0, 40,.2,40);
  const pm=new THREE.PMREMGenerator(R); const rt=pm.fromScene(s,.03); pm.dispose();
  return rt.texture;
}

/* ---------- small helpers ---------- */
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const f1=v=>v==null||isNaN(v)?'--':(Math.round(v*10)/10).toFixed(1);
const f0=v=>v==null||isNaN(v)?'--':String(Math.round(v));
const num=v=>v==null||v===''||isNaN(+v)?null:+v;
function esc3(s){ return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
let V3=null, C=null;
function rnd(seed){ let s=seed||1; return ()=>{ s=(s*16807)%2147483647; return (s-1)/2147483646; }; }

/* ---------- textures ---------- */
const TX={};
function ctex(w,h,draw,rep){
  const c=document.createElement('canvas'); c.width=w; c.height=h; const g=c.getContext('2d'); draw(g,w,h);
  const t=new THREE.CanvasTexture(c); t.encoding=THREE.sRGBEncoding; t.anisotropy=4;
  if(rep){ t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(rep[0],rep[1]); }
  return t;
}
function texs(){
  if(TX.ok) return TX; TX.ok=1;
  TX.streak=ctex(128,32,(g,w,h)=>{ const id=g.createImageData(w,h);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const u=x/(w-1), v=(y-(h-1)/2)/((h-1)/2);
      let a=Math.pow(u,2.4)*(u>.86?(1-u)/.14:1); a=Math.min(1,a*1.25)*Math.exp(-v*v*3.4);
      const k=(y*w+x)*4; id.data[k]=id.data[k+1]=id.data[k+2]=255; id.data[k+3]=Math.round(a*255); }
    g.putImageData(id,0,0); });
  // studio backdrop, drawn in the 3D scene so glass and glow blend against it
  TX.back=ctex(256,256,(g,w,h)=>{ const a=g.createLinearGradient(0,0,0,h); a.addColorStop(0,'#16294a'); a.addColorStop(.55,'#0e1d37'); a.addColorStop(1,'#081223'); g.fillStyle=a; g.fillRect(0,0,w,h);
    const r=g.createRadialGradient(w/2,h*.45,0,w/2,h*.45,w*.62); r.addColorStop(0,'rgba(74,118,180,.5)'); r.addColorStop(1,'rgba(74,118,180,0)'); g.fillStyle=r; g.fillRect(0,0,w,h); });
  // floor disc: fine grid that fades out at the rim
  TX.disc=ctex(1024,1024,(g,w)=>{ const c=w/2; const a=g.createRadialGradient(c,c,0,c,c,c); a.addColorStop(0,'rgba(58,84,122,.95)'); a.addColorStop(.5,'rgba(33,52,82,.9)'); a.addColorStop(.86,'rgba(20,35,60,.55)'); a.addColorStop(1,'rgba(14,26,48,0)'); g.fillStyle=a; g.fillRect(0,0,w,w);
    g.strokeStyle='rgba(150,186,232,.13)'; g.lineWidth=1.5; for(let i=0;i<=32;i++){ const p=i*w/32; g.beginPath(); g.moveTo(p,0); g.lineTo(p,w); g.moveTo(0,p); g.lineTo(w,p); g.stroke(); }
    g.globalCompositeOperation='destination-in'; const m=g.createRadialGradient(c,c,c*.55,c,c,c); m.addColorStop(0,'rgba(0,0,0,1)'); m.addColorStop(1,'rgba(0,0,0,0)'); g.fillStyle=m; g.fillRect(0,0,w,w); });
  // water in a pipe: soft arrowheads that point the way it flows
  TX.flow=ctex(128,64,(g,w,h)=>{ const id=g.createImageData(w,h);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const v=Math.abs(((y/h*2)%1)*2-1), u=((x/w)+(v)*.3+1)%1; // two arrowheads around the pipe
      const a=Math.pow(Math.max(0,1-Math.abs(u-.62)/(u<.62?.5:.1)),1.5), k=(y*w+x)*4; id.data[k]=id.data[k+1]=id.data[k+2]=255; id.data[k+3]=Math.round(a*255); }
    g.putImageData(id,0,0); },[1,1]);
  TX.soft=ctex(64,64,g=>{ const gr=g.createRadialGradient(32,32,0,32,32,32); gr.addColorStop(0,'rgba(255,255,255,1)'); gr.addColorStop(.3,'rgba(255,255,255,.6)'); gr.addColorStop(1,'rgba(255,255,255,0)'); g.fillStyle=gr; g.fillRect(0,0,64,64); });
  TX.puff=ctex(128,128,g=>{ const r=rnd(7); for(let i=0;i<14;i++){ const x=40+r()*48, y=40+r()*48, rr=18+r()*26; const gr=g.createRadialGradient(x,y,0,x,y,rr); gr.addColorStop(0,'rgba(255,255,255,.34)'); gr.addColorStop(1,'rgba(255,255,255,0)'); g.fillStyle=gr; g.fillRect(0,0,128,128); }
    const gr=g.createRadialGradient(64,64,30,64,64,64); gr.addColorStop(0,'rgba(0,0,0,0)'); gr.addColorStop(1,'rgba(0,0,0,1)'); g.globalCompositeOperation='destination-out'; g.fillStyle=gr; g.fillRect(0,0,128,128); });
  TX.fin=ctex(64,64,g=>{ g.fillStyle='#fff'; g.fillRect(0,0,64,64); g.strokeStyle='rgba(0,0,0,.3)'; g.lineWidth=1.3; for(let x=1;x<64;x+=4){ g.beginPath(); g.moveTo(x,0); g.lineTo(x,64); g.stroke(); }
    g.fillStyle='rgba(120,60,20,.35)'; for(let y=6;y<64;y+=16) for(let x=6;x<64;x+=16){ g.beginPath(); g.arc(x,y,2.2,0,7); g.fill(); } },[3,3]);
  TX.rib=ctex(64,64,g=>{ for(let y=0;y<64;y++){ const k=.6+.4*Math.abs(Math.sin(y/64*Math.PI*8)); g.fillStyle='rgb('+Math.round(255*k)+','+Math.round(255*k)+','+Math.round(255*k)+')'; g.fillRect(0,y,64,1); } },[1,1]);
  TX.corr=ctex(64,64,g=>{ for(let x=0;x<64;x++){ const k=.7+.3*Math.sin(x/64*Math.PI*8); g.fillStyle='rgb('+Math.round(255*k)+','+Math.round(255*k)+','+Math.round(255*k)+')'; g.fillRect(x,0,1,64); } },[5,1]);
  TX.pleat=ctex(64,64,g=>{ for(let x=0;x<64;x++){ const k=.62+.38*Math.abs(((x%16)/8)-1); g.fillStyle='rgb('+Math.round(250*k)+','+Math.round(244*k)+','+Math.round(228*k)+')'; g.fillRect(x,0,1,64); } },[5,1]);
  TX.floor=ctex(256,256,g=>{ g.fillStyle='#8a929c'; g.fillRect(0,0,256,256); const r=rnd(3); for(let i=0;i<2600;i++){ const v=Math.round(110+r()*60); g.fillStyle='rgba('+v+','+v+','+(v+6)+',.25)'; g.fillRect(r()*256,r()*256,2,2); }
    g.strokeStyle='rgba(0,0,0,.16)'; g.lineWidth=2; g.strokeRect(1,1,254,254); },[6,4]);
  TX.block=ctex(128,128,g=>{ g.fillStyle='#a5aab2'; g.fillRect(0,0,128,128); g.strokeStyle='rgba(60,64,72,.55)'; g.lineWidth=2;
    for(let row=0;row<4;row++){ const y=row*32; g.beginPath(); g.moveTo(0,y); g.lineTo(128,y); g.stroke(); const o=row%2?32:0; for(let x=o;x<=128;x+=64){ g.beginPath(); g.moveTo(x,y); g.lineTo(x,y+32); g.stroke(); } } },[6,2]);
  TX.grass=ctex(128,128,g=>{ g.fillStyle='#2d4a2f'; g.fillRect(0,0,128,128); const r=rnd(11); for(let i=0;i<2200;i++){ const v=r(); g.fillStyle='rgba('+Math.round(40+v*40)+','+Math.round(70+v*60)+','+Math.round(40+v*30)+',.5)'; g.fillRect(r()*128,r()*128,1.5,3); } },[14,10]);
  TX.stone=ctex(256,128,g=>{ g.fillStyle='#e9dfcb'; g.fillRect(0,0,256,128); const r=rnd(5); g.strokeStyle='rgba(120,104,80,.45)'; g.lineWidth=1.5;
    for(let row=0;row<8;row++){ const y=row*16; g.beginPath(); g.moveTo(0,y); g.lineTo(256,y); g.stroke(); let x=row%2?-20:0; while(x<256){ const w=28+r()*30; g.beginPath(); g.moveTo(x,y); g.lineTo(x,y+16); g.stroke(); g.fillStyle='rgba('+(200+Math.round(r()*40))+','+(186+Math.round(r()*36))+','+(160+Math.round(r()*30))+',.35)'; g.fillRect(x+1,y+1,w-2,14); x+=w; } } },[3,2]);
  TX.roof=ctex(64,64,g=>{ g.fillStyle='#3b4250'; g.fillRect(0,0,64,64); g.strokeStyle='rgba(0,0,0,.45)'; g.lineWidth=2; for(let y=0;y<64;y+=8){ g.beginPath(); g.moveTo(0,y); g.lineTo(64,y); g.stroke(); for(let x=(y/8)%2?0:8;x<64;x+=16){ g.beginPath(); g.moveTo(x,y); g.lineTo(x,y+8); g.stroke(); } } },[10,5]);
  TX.fill=ctex(64,64,g=>{ g.fillStyle='#e8eef4'; g.fillRect(0,0,64,64); g.strokeStyle='rgba(60,80,100,.35)'; g.lineWidth=2; for(let i=-64;i<64;i+=8){ g.beginPath(); g.moveTo(i,0); g.lineTo(i+64,64); g.stroke(); g.beginPath(); g.moveTo(i+64,0); g.lineTo(i,64); g.stroke(); } },[3,3]);
  TX.water=ctex(128,128,g=>{ g.fillStyle='#1d5f8f'; g.fillRect(0,0,128,128); const r=rnd(9); for(let i=0;i<60;i++){ g.strokeStyle='rgba(180,225,255,'+(.15+r()*.3)+')'; g.lineWidth=1+r()*1.5; g.beginPath(); const x=r()*128,y=r()*128; g.arc(x,y,6+r()*16,0,Math.PI*(0.4+r()*.6)); g.stroke(); } },[2,2]);
  TX.ceil=ctex(64,64,g=>{ g.fillStyle='#dfe3e8'; g.fillRect(0,0,64,64); g.strokeStyle='#9aa3ad'; g.lineWidth=3; g.strokeRect(0,0,64,64); },[6,4]);
  return TX;
}

/* ---------- materials ---------- */
let M=null;
function mats(){
  if(M) return M; const T=texs();
  const S=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,metalness:.35,roughness:.5},o||{}));
  const G=(c,op,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,metalness:.2,roughness:.06,transparent:true,opacity:op,depthWrite:false,side:THREE.DoubleSide,envMapIntensity:1.6},o||{}));
  M={
    galv:S(0x9fabb9,{metalness:.82,roughness:.36}), galvDark:S(0x5f6c7d,{metalness:.78,roughness:.42}), steel:S(0xb4bfcc,{metalness:.95,roughness:.2}),
    dark:S(0x18212e,{metalness:.5,roughness:.5}), black:S(0x0b0f16,{metalness:.3,roughness:.5}), paint:S(0x2b4f7a,{metalness:.35,roughness:.36}),
    cab:S(0x8796a8,{metalness:.55,roughness:.38}), cabIn:S(0x46566b,{metalness:.5,roughness:.5}), rail:S(0x223047,{metalness:.6,roughness:.4}),
    york:S(0x2c6691,{metalness:.42,roughness:.3}), yorkDark:S(0x173a5a,{metalness:.42,roughness:.36}), valve:S(0x2a3d58,{metalness:.5,roughness:.36}),
    motor:S(0x41566f,{metalness:.55,roughness:.36,map:T.rib}), orange:S(0xe86f16,{metalness:.15,roughness:.4}), yellow:S(0xe9b522,{metalness:.2,roughness:.42}),
    red:S(0xa8322a,{metalness:.35,roughness:.32}), boiler:S(0x8f2a24,{metalness:.5,roughness:.26}), white:S(0xc9d2dc,{metalness:.15,roughness:.42}),
    cream:S(0xd9d2c3,{metalness:0,roughness:.7}), copper:S(0xc9774a,{metalness:1,roughness:.24}), brass:S(0xbf9440,{metalness:.95,roughness:.28}),
    rubber:S(0x101318,{metalness:0,roughness:.85}), concrete:S(0x5b6675,{metalness:0,roughness:.9,map:T.floor}), floor:S(0x4a586b,{metalness:.1,roughness:.6,map:T.floor}),
    pad:S(0x39475b,{metalness:.1,roughness:.75}),
    block:S(0x7c8899,{metalness:0,roughness:.95,map:T.block}), stone:S(0xcfc3ad,{metalness:0,roughness:.85,map:T.stone}),
    roof:S(0x48536a,{metalness:.1,roughness:.75,map:T.roof}), corr:S(0x95a2b2,{metalness:.8,roughness:.34,map:T.corr}), fill:S(0xaebccb,{metalness:0,roughness:.85,map:T.fill}),
    fin:S(0xaab7c6,{metalness:.75,roughness:.32,map:T.fin}), pleat:S(0xe0d6bd,{metalness:0,roughness:.95,map:T.pleat}), blade:S(0xaebbcb,{metalness:.9,roughness:.24}),
    green:S(0x24674a,{metalness:.35,roughness:.34}), brick:S(0x7f4233,{metalness:0,roughness:.9}), wood:S(0x4c3524,{metalness:0,roughness:.7}),
    casing:G(0xbcd3f0,.07), ductGlass:G(0xa8c4e8,.13,{roughness:.12}), housingGlass:G(0x8fb4e0,.16), tankGlass:G(0xd8e6f6,.12), hoodGlass:G(0xb6c6da,.22,{metalness:.6}),
    roofGlass:G(0xc4d8f0,.05), water:new THREE.MeshStandardMaterial({color:0x1f6fb0,metalness:.1,roughness:.05,map:T.water,transparent:true,opacity:.86,emissive:0x0d3a66,emissiveIntensity:.5})
  };
  return M;
}

/* ---------- geometry helpers ---------- */
function grp(p,x,y,z){ const g=new THREE.Group(); if(x!=null) g.position.set(x,y,z); if(p) p.add(g); return g; }
function add(p,o,x,y,z){ if(x!=null) o.position.set(x,y,z); p.add(o); return o; }
/* A box with softened edges: real sheet metal never has a razor corner, and the
   small bevel is what catches the light. Textured and very thin boxes stay plain. */
function box(w,h,d,m){
  const mn=Math.min(w,h,d); if((m&&m.map)||mn<.035) return new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);
  const r=Math.min(.035,mn*.28), g=new THREE.BoxGeometry(w,h,d,3,3,3), P=g.attributes.position, N=g.attributes.normal, hx=w/2-r, hy=h/2-r, hz=d/2-r;
  const sn=v=>v>1e-6?1:v<-1e-6?-1:0, sx=w/6+1e-5, sy=h/6+1e-5, sz=d/6+1e-5;
  for(let i=0;i<P.count;i++){ // the 4x4 grid on each face: outer ring goes to the edge, inner points to where the bevel starts
    const nx=N.getX(i), ny=N.getY(i), nz=N.getZ(i); let x=P.getX(i), y=P.getY(i), z=P.getZ(i), ex=0, ey=0, ez=0;
    if(!nx){ if(Math.abs(x)>sx) ex=sn(x); x=sn(x)*hx; } else x=sn(x)*hx;
    if(!ny){ if(Math.abs(y)>sy) ey=sn(y); y=sn(y)*hy; } else y=sn(y)*hy;
    if(!nz){ if(Math.abs(z)>sz) ez=sn(z); z=sn(z)*hz; } else z=sn(z)*hz;
    const vx=nx+ex, vy=ny+ey, vz=nz+ez, L=Math.hypot(vx,vy,vz)||1;
    P.setXYZ(i,x+vx/L*r,y+vy/L*r,z+vz/L*r); N.setXYZ(i,vx/L,vy/L,vz/L);
  }
  return new THREE.Mesh(g,m);
}
/* Mark a part that moves after the model is finished. Everything else is merged. */
function dyn(o){ o.userData.dyn=true; return o; }
/* Merge every part that never moves into one mesh per material, so a detailed
   model costs a few dozen draws and not several hundred. */
function bake(root){
  const cells=[];
  const walk=(o,cell)=>{
    if(o!==root&&(o.userData.dyn||o.userData.pick)){ cell={o,m:new Map()}; cells.push(cell); }
    if(o.isMesh&&!o.isInstancedMesh&&o.visible&&!Array.isArray(o.material)&&o.geometry.attributes.position&&o!==cell.o){
      const k=o.material.uuid+(o.userData.nofit?'n':'')+(o.castShadow?'c':'')+(o.receiveShadow?'r':'')+o.renderOrder;
      if(!cell.m.has(k)) cell.m.set(k,[]); cell.m.get(k).push(o);
    }
    o.children.forEach(c=>walk(c,cell));
  };
  const top={o:root,m:new Map()}; cells.push(top); root.updateMatrixWorld(true); walk(root,top);
  const inv=new THREE.Matrix4(), mx=new THREE.Matrix4(), nm=new THREE.Matrix3(), v=new THREE.Vector3();
  cells.forEach(c=>{ inv.copy(c.o.matrixWorld).invert(); c.m.forEach(L=>{
    if(L.length<2) return;
    let n=0, ni=0; L.forEach(o=>{ const g=o.geometry; n+=g.attributes.position.count; ni+=g.index?g.index.count:g.attributes.position.count; });
    const P=new Float32Array(n*3), N=new Float32Array(n*3), U=new Float32Array(n*2), I=n>65535?new Uint32Array(ni):new Uint16Array(ni); let a=0, b=0;
    L.forEach(o=>{ const g=o.geometry, p=g.attributes.position, q=g.attributes.normal, u=g.attributes.uv; mx.multiplyMatrices(inv,o.matrixWorld); nm.getNormalMatrix(mx);
      for(let i=0;i<p.count;i++){ v.fromBufferAttribute(p,i).applyMatrix4(mx); P[(a+i)*3]=v.x; P[(a+i)*3+1]=v.y; P[(a+i)*3+2]=v.z;
        if(q){ v.fromBufferAttribute(q,i).applyMatrix3(nm).normalize(); N[(a+i)*3]=v.x; N[(a+i)*3+1]=v.y; N[(a+i)*3+2]=v.z; } if(u){ U[(a+i)*2]=u.getX(i); U[(a+i)*2+1]=u.getY(i); } }
      const flip=mx.determinant()<0, cnt=g.index?g.index.count:p.count; for(let i=0;i<cnt;i++){ const j=flip?i-i%3+(2-i%3):i; I[b+i]=a+(g.index?g.index.getX(j):j); }
      a+=p.count; b+=cnt; });
    const G=new THREE.BufferGeometry(); G.setAttribute('position',new THREE.BufferAttribute(P,3)); G.setAttribute('normal',new THREE.BufferAttribute(N,3)); G.setAttribute('uv',new THREE.BufferAttribute(U,2)); G.setIndex(new THREE.BufferAttribute(I,1));
    const f=L[0], M1=new THREE.Mesh(G,f.material); M1.castShadow=f.castShadow; M1.receiveShadow=f.receiveShadow; M1.renderOrder=f.renderOrder; if(f.userData.nofit) M1.userData.nofit=true;
    L.forEach(o=>{ if(o.children.length){ const h=new THREE.Group(); h.position.copy(o.position); h.quaternion.copy(o.quaternion); h.scale.copy(o.scale); o.children.slice().forEach(x=>h.add(x)); o.parent.add(h); } o.parent.remove(o); o.geometry.dispose(); });
    c.o.add(M1);
  }); });
  // empty groups left behind cost matrix work every frame
  const prune=o=>{ o.children.slice().forEach(prune); if(o!==root&&o.type==='Group'&&!o.children.length&&!o.userData.dyn&&!o.userData.keep&&o.parent) o.parent.remove(o); }; prune(root);
}
function cyl(r1,r2,h,m,ax,seg,open){ const g=new THREE.CylinderGeometry(r1,r2,h,seg||24,1,!!open); if(ax==='x') g.rotateZ(-Math.PI/2); else if(ax==='z') g.rotateX(Math.PI/2); return new THREE.Mesh(g,m); }
function sph(r,m,sx,sy,sz){ const s=new THREE.Mesh(new THREE.SphereGeometry(r,24,16),m); if(sx) s.scale.set(sx,sy||sx,sz||sx); return s; }
function tor(r,t,m,arc){ return new THREE.Mesh(new THREE.TorusGeometry(r,t,8,32,arc||Math.PI*2),m); }
function nofit(o){ o.userData.nofit=true; return o; }
const LM={}; function frameLines(p,w,h,d,col,op,x,y,z){ const k=(col||0x9fc0e6)+'|'+(op==null?.5:op), l=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w,h,d)),LM[k]||(LM[k]=new THREE.LineBasicMaterial({color:col||0x9fc0e6,transparent:true,opacity:op==null?.5:op}))); l.position.set(x||0,y||0,z||0); p.add(l); return l; }
function glow(p,col,size,x,y,z,op){
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:texs().soft,color:col,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,opacity:op==null?1:op,toneMapped:false}));
  s.scale.set(size,size,1); s.position.set(x||0,y||0,z||0); nofit(s); p.add(s); return s;
}
function led(p,x,y,z,r){
  r=r||.035; const m=new THREE.Mesh(new THREE.SphereGeometry(r,12,8),new THREE.MeshBasicMaterial({color:0x4a5668,toneMapped:false})); m.position.set(x,y,z); p.add(m);
  const g=glow(p,0x000000,r*10,x,y,z);
  return {set(c,on){ m.material.color.set(on?c:0x4a5668); g.material.color.set(on?c:0x000000); }};
}
function screen(p,w,h,px,x,y,z,ry){
  const c=document.createElement('canvas'); c.width=px; c.height=Math.round(px*h/w);
  const t=new THREE.CanvasTexture(c); t.encoding=THREE.sRGBEncoding;
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:t,toneMapped:false})); m.position.set(x,y,z); if(ry) m.rotation.y=ry; p.add(m);
  let key=null;
  return {mesh:m,draw(k,fn){ if(k===key) return; key=k; const g=c.getContext('2d'); fn(g,c.width,c.height); t.needsUpdate=true; }};
}
function lcd(g,w,h,lines,col){
  g.fillStyle='#04140b'; g.fillRect(0,0,w,h); g.fillStyle='rgba(120,255,160,.05)'; for(let y=0;y<h;y+=3) g.fillRect(0,y,w,1);
  const fs=Math.floor(h/(lines.length+.8)); g.font='700 '+fs+'px ui-monospace,Menlo,Consolas,monospace'; g.textBaseline='top';
  lines.forEach((l,i)=>{ g.fillStyle=(Array.isArray(l)?l[1]:null)||col||'#7CFF8E'; g.fillText(Array.isArray(l)?l[0]:l,fs*.4,fs*.4+i*fs); });
}
/* a polyline with rounded corners, as a curve */
function roundedPath(pts,rad){
  const P=pts.map(p=>p.isVector3?p.clone():new THREE.Vector3(p[0],p[1],p[2])), cp=new THREE.CurvePath();
  let cur=P[0].clone();
  for(let i=1;i<P.length;i++){
    const a=P[i-1], b=P[i];
    if(i<P.length-1){
      const c=P[i+1], d1=b.clone().sub(a), d2=c.clone().sub(b), l1=d1.length(), l2=d2.length();
      const r=Math.min(rad,l1*.48,l2*.48);
      const p1=b.clone().sub(d1.normalize().multiplyScalar(r)), p2=b.clone().add(d2.normalize().multiplyScalar(r));
      if(cur.distanceTo(p1)>1e-4) cp.add(new THREE.LineCurve3(cur.clone(),p1));
      if(r>1e-4) cp.add(new THREE.QuadraticBezierCurve3(p1,b.clone(),p2)); cur=p2;
    }else if(cur.distanceTo(b)>1e-4) cp.add(new THREE.LineCurve3(cur.clone(),b.clone()));
  }
  return cp;
}
/* an open outline swept between two z planes (fan scrolls, hoods) */
function ribbon(pts,z0,z1){
  const pos=[], idx=[];
  pts.forEach(p=>{ pos.push(p.x,p.y,z0,p.x,p.y,z1); });
  for(let i=0;i<pts.length-1;i++){ const a=i*2; idx.push(a,a+1,a+2,a+1,a+3,a+2); }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function orientX(o,dir){ o.quaternion.setFromUnitVectors(new THREE.Vector3(1,0,0),dir.clone().normalize()); return o; }

/* temperature to color: 40 deep blue, 70 near white, 110+ orange red */
function tcol(t,out){
  out=out||new THREE.Color();
  if(t==null||isNaN(t)) return out.set(0x9fb2c9);
  const st=[[38,0x1f6fe0],[50,0x3f9bff],[60,0x8cc8ff],[72,0xeef4fb],[86,0xffc27a],[110,0xff7a3d],[160,0xff3b1f]];
  if(t<=st[0][0]) return out.set(st[0][1]);
  for(let i=1;i<st.length;i++) if(t<=st[i][0]){ const k=(t-st[i-1][0])/(st[i][0]-st[i-1][0]); return out.set(st[i-1][1]).lerp(new THREE.Color(st[i][1]),k); }
  return out.set(st[st.length-1][1]);
}

/* ================= particles ================= */
/* Streaks that ride along paths: water in pipes, air through equipment.
   Each streak is a soft camera-facing ribbon pointed along its path, so
   flow reads as motion even when frozen. A path may carry marks (indices of
   its points) where the stream changes stage, e.g. crosses a coil. */
class Streams{
  constructor(parent,paths,n,o){
    o=o||{}; this.parent=parent; this.w=o.w||.06; this.len=o.len||.35; this.jit=o.jit||0;
    this.P=paths.map(src=>{
      let pts, marks=[];
      if(Array.isArray(src)&&src.length&&src[0].isVector3) pts=src;
      else{
        const raw=(src.p||src).map(q=>q.isVector3?q:new THREE.Vector3(q[0],q[1],q[2]));
        const L=[0]; for(let i=1;i<raw.length;i++) L.push(L[i-1]+raw[i].distanceTo(raw[i-1]));
        const T=L[L.length-1]||1; marks=(src.m||[]).map(i=>L[Math.min(i,L.length-1)]/T);
        const bend=src.bend!=null?src.bend:(o.bend!=null?o.bend:.3);
        pts=bend>0&&raw.length>2?roundedPath(raw,bend).getSpacedPoints(Math.max(16,Math.round(T*12))):raw;
      }
      const L=[0]; for(let i=1;i<pts.length;i++) L.push(L[i-1]+pts[i].distanceTo(pts[i-1]));
      return {pts,L,len:L[L.length-1]||1e-3,marks};
    });
    this.n=n;
    const mat=new THREE.MeshBasicMaterial({map:texs().streak,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false,opacity:o.op==null?1:o.op});
    this.mesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),mat,n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled=false; nofit(this.mesh); this.mesh.renderOrder=6; parent.add(this.mesh);
    this.q=[];
    for(let i=0;i<n;i++){ const j=new THREE.Vector3(Math.random()*2-1,Math.random()*2-1,Math.random()*2-1); if(j.lengthSq()>1) j.normalize(); j.multiplyScalar(this.jit*Math.sqrt(Math.random())); this.q.push({k:i%this.P.length,s:Math.random(),sp:.75+Math.random()*.5,j}); }
    this.pick=null; this.color=(k,st,s,c)=>c.set(0xffffff); this.speed=1; this.on=true; this.level=1; this.inited=false; this.hidden=false;
    this._m=new THREE.Matrix4(); this._p=new THREE.Vector3(); this._t=new THREE.Vector3(); this._u=new THREE.Vector3(); this._n=new THREE.Vector3();
    this._cam=new THREE.Vector3(); this._c=new THREE.Color(); this._x=new THREE.Vector3(); this._y=new THREE.Vector3();
  }
  step(dt,cam){
    if(!this.inited){ if(this.pick) this.q.forEach((q,i)=>q.k=this.pick(i)); this.inited=true; this.level=this.on?1:0; }
    this.level+=((this.on?1:0)-this.level)*(dt?Math.min(1,dt*2.2):1);
    const lv=this.level;
    if(lv<.004){ if(!this.hidden){ this.mesh.visible=false; this.hidden=true; } return; }
    if(this.hidden){ this.mesh.visible=true; this.hidden=false; }
    this.parent.updateMatrixWorld(); cam.getWorldPosition(this._cam); this.parent.worldToLocal(this._cam);
    const adv=dt*this.speed*Math.max(lv,.25);
    for(let i=0;i<this.n;i++){
      const q=this.q[i]; let P=this.P[q.k];
      q.s+=adv*q.sp/P.len;
      if(q.s>=1){ q.s-=Math.floor(q.s); if(this.pick){ q.k=this.pick(i); P=this.P[q.k]; } }
      const d=q.s*P.len, L=P.L; let lo=1, hi=L.length-1;
      while(lo<hi){ const mid=(lo+hi)>>1; if(L[mid]<d) lo=mid+1; else hi=mid; }
      const a=P.pts[lo-1], b=P.pts[lo], seg=(L[lo]-L[lo-1])||1e-6;
      this._t.subVectors(b,a).multiplyScalar(1/seg);
      this._p.copy(a).addScaledVector(this._t,d-L[lo-1]).add(q.j);
      this._n.subVectors(this._cam,this._p).normalize();
      this._u.crossVectors(this._n,this._t); if(this._u.lengthSq()<1e-8) this._u.set(0,1,0); this._u.normalize();
      this._n.crossVectors(this._t,this._u);
      this._x.copy(this._t).multiplyScalar(this.len); this._y.copy(this._u).multiplyScalar(this.w);
      this._m.makeBasis(this._x,this._y,this._n); this._p.addScaledVector(this._t,-this.len*.5); this._m.setPosition(this._p);
      this.mesh.setMatrixAt(i,this._m);
      let st=0; const mk=P.marks; for(let z=0;z<mk.length;z++) if(q.s>=mk[z]) st=z+1;
      const e=Math.min(1,q.s/.03,(1-q.s)/.03);
      this.mesh.setColorAt(i,this.color(q.k,st,q.s,this._c).multiplyScalar(lv*e));
    }
    this.mesh.instanceMatrix.needsUpdate=true; if(this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate=true;
  }
}
/* Soft billboards that are born, rise and fade: vapor, flue gas, flame
   tongues, bubbles, condensate drips. o.src(q) sets q.p and q.v at birth. */
class Puffs{
  constructor(parent,n,o){
    this.o=o; this.parent=parent; this.n=n; this.on=true;
    const mat=new THREE.MeshBasicMaterial({map:o.map||texs().puff,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});
    this.mesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),mat,n); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled=false; nofit(this.mesh); this.mesh.renderOrder=7; parent.add(this.mesh);
    this.q=[]; for(let i=0;i<n;i++){ const q={p:new THREE.Vector3(),v:new THREE.Vector3(),life:o.life*(.7+Math.random()*.6),r:Math.random(),age:0,dead:false}; o.src(q); q.age=Math.random()*q.life; this.q.push(q); }
    this._m=new THREE.Matrix4(); this._p=new THREE.Vector3(); this._s=new THREE.Vector3(); this._q=new THREE.Quaternion(); this._pq=new THREE.Quaternion(); this._c=new THREE.Color();
  }
  step(dt,cam){
    const o=this.o; cam.getWorldQuaternion(this._q); this.parent.getWorldQuaternion(this._pq); this._q.premultiply(this._pq.invert());
    let any=false;
    for(let i=0;i<this.n;i++){
      const q=this.q[i]; q.age+=dt;
      if(q.age>=q.life){ if(this.on){ o.src(q); q.age=q.dead?-Math.random()*q.life:0; q.dead=false; } else q.dead=true; }
      if(q.dead||q.age<0){ this._m.makeScale(0,0,0); this.mesh.setMatrixAt(i,this._m); continue; }
      any=true; const k=q.age/q.life;
      this._p.copy(q.p).addScaledVector(q.v,q.age); if(o.grav) this._p.y+=.5*o.grav*q.age*q.age;
      if(o.drift) this._p.x+=o.drift*q.age*q.age*.5;
      const sz=(o.s0+(o.s1-o.s0)*k)*(.8+.4*q.r); this._s.set(sz,sz,sz);
      this._m.compose(this._p,this._q,this._s); this.mesh.setMatrixAt(i,this._m);
      const a=(o.fade?o.fade(k):Math.sin(Math.PI*Math.min(1,k)))*(o.op==null?1:o.op);
      (o.color?o.color(k,this._c,q):this._c.set(o.col||0xffffff)).multiplyScalar(a);
      this.mesh.setColorAt(i,this._c);
    }
    this.mesh.visible=any;
    this.mesh.instanceMatrix.needsUpdate=true; if(this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate=true;
  }
}

/* ================= components ================= */
/* Each returns {g, set(pct), step(dt)}: set takes the BAS position, step eases
   the parts there, so a damper swings instead of jumping. */
function easer(init,apply,rate){
  let cur=init, tgt=init; apply(cur);
  return {set(p){ if(p!=null&&!isNaN(p)) tgt=clamp(+p,0,100); }, step(dt){ if(Math.abs(tgt-cur)<.05) return; cur=dt?cur+(tgt-cur)*Math.min(1,dt*(rate||2)):tgt; apply(cur); }, get pos(){ return cur; }};
}
/* opposed blade damper; air passes along local X, blades span local Z */
function damper(p,w,h,n,o){
  o=o||{}; const MT=mats(), g=grp(p), f=.045, t=.07;
  add(g,box(t,f,w+2*f,MT.galvDark),0,h/2+f/2,0); add(g,box(t,f,w+2*f,MT.galvDark),0,-h/2-f/2,0);
  add(g,box(t,h,f,MT.galvDark),0,0,w/2+f/2); add(g,box(t,h,f,MT.galvDark),0,0,-w/2-f/2);
  const bl=[], bh=h/n;
  for(let i=0;i<n;i++){ const pv=dyn(grp(g,0,-h/2+bh*(i+.5),0)); add(pv,box(.016,bh*.97,w*.985,o.mat||MT.blade)); add(pv,cyl(.01,.01,w+f*2.4,MT.steel,'z',6)); bl.push(pv); }
  const link=dyn(add(g,box(.016,h*.92,.016,MT.steel),-.04,0,w/2+f+.025));
  let ind=null, L=null;
  if(o.act!==false){
    const s=o.as||1, act=grp(g,0,-h*.22,w/2+f+.08*s); add(act,box(.15*s,.2*s,.09*s,MT.orange)); add(act,box(.155*s,.05*s,.095*s,MT.dark),0,.11*s,0);
    ind=dyn(add(act,box(.07*s,.01*s,.012*s,MT.white),0,-.02*s,.05*s)); L=led(act,.05*s,.06*s,.047*s,.011*s);
  }
  const e=easer(o.init==null?0:o.init,cur=>{ const a=clamp(cur/100,0,1)*Math.PI*.47; bl.forEach((b,i)=>b.rotation.z=(i%2?-a:a)); if(ind) ind.rotation.z=a; link.position.x=-.04-Math.sin(a)*.025; },o.rate||2);
  return {g,set:e.set,step:e.step,get pos(){ return e.pos; },led:L};
}
/* butterfly valve, pipe axis local X */
function bfly(p,r,o){
  o=o||{}; const MT=mats(), g=grp(p), body=o.body||MT.valve;
  add(g,cyl(r*1.2,r*1.2,r*.72,body,'x',20,true));
  for(let k=0;k<4;k++){ const a=k*Math.PI/2+Math.PI/4; add(g,box(r*.55,r*.26,r*.26,body),0,Math.cos(a)*r*1.32,Math.sin(a)*r*1.32); }
  const disc=dyn(grp(g)); add(disc,cyl(r*.96,r*.96,r*.08,MT.steel,'x',20));
  add(g,cyl(r*.13,r*.13,r*.8,MT.steel,'y',10),0,r*1.55,0);
  const top=grp(g,0,r*1.95,0); let ind;
  if(o.act==='elec'){ add(top,box(r*1.3,r*.9,r*1.0,MT.orange),0,r*.45,0); add(top,box(r*1.32,r*.18,r*1.02,MT.dark),0,r*.95,0); ind=dyn(add(top,box(r*.85,r*.06,r*.14,MT.yellow),0,r*1.08,0)); }
  else{ add(top,box(r*.75,r*.6,r*.75,body),0,r*.3,0); const hw=grp(top,0,r*.3,r*.55); add(hw,tor(r*.55,r*.06,MT.red));
    for(let k=0;k<3;k++){ const s=add(hw,box(r*1.1,r*.06,r*.06,MT.red)); s.rotation.z=k*Math.PI/3; } ind=dyn(add(top,box(r*.55,r*.05,r*.09,MT.yellow),0,r*.63,0)); }
  const e=easer(o.init==null?100:o.init,cur=>{ const a=cur/100*Math.PI/2; disc.rotation.y=a; ind.rotation.y=a; },o.rate||1.5);
  return {g,set:e.set,step:e.step};
}
/* globe control valve with an electric actuator, pipe axis local X */
function globe(p,r,o){
  o=o||{}; const MT=mats(), g=grp(p), body=o.body||MT.brass;
  add(g,sph(r*1.3,body,1.3,1,1)); add(g,cyl(r*1.02,r*1.02,r*3.6,body,'x',16));
  [-1,1].forEach(s=>add(g,cyl(r*1.4,r*1.4,r*.25,MT.steel,'x',16),s*r*1.8,0,0));
  add(g,cyl(r*.55,r*.7,r*.9,body,'y',14),0,r*1.25,0);
  [-1,1].forEach(s=>add(g,box(r*.18,r*1.5,r*.18,MT.steel),0,r*2.4,s*r*.45));
  const stem=dyn(grp(g,0,r*1.8,0)); add(stem,cyl(r*.08,r*.08,r*1.3,MT.steel,'y',8),0,r*.65,0); const plate=add(stem,box(r*.5,r*.08,r*.75,MT.yellow),0,r*.55,0);
  const act=grp(g,0,r*3.75,0); add(act,box(r*1.7,r*1.15,r*1.25,MT.orange)); add(act,box(r*1.72,r*.22,r*1.27,MT.dark),0,r*.62,0);
  add(act,box(r*.9,r*.06,r*.02,MT.white),0,-r*.1,r*.64);
  const pin=dyn(add(act,box(r*.1,r*.22,r*.03,MT.dark),0,-r*.1,r*.66));
  const L=led(act,r*.65,r*.35,r*.64,r*.09);
  const e=easer(o.init||0,cur=>{ const k=cur/100; stem.position.y=r*1.8+k*r*.55; pin.position.x=-r*.42+k*r*.84; plate.position.y=r*.55; },o.rate||1.6);
  return {g,set:e.set,step:e.step,led:L,get pos(){ return e.pos; }};
}
/* finned coil, air along X; o.hot for a hot water coil */
function coil(p,th,h,d,hot){
  const MT=mats(), g=grp(p), fm=MT.fin.clone();
  fm.color.set(hot?0xdcb6a6:0xb9ccdf); fm.emissive=new THREE.Color(hot?0xff5a28:0x2f8fff); fm.emissiveIntensity=0;
  add(g,box(th,h,d,fm));
  add(g,box(th*1.25,.035,d*1.03,MT.galvDark),0,h/2+.018,0); add(g,box(th*1.25,.035,d*1.03,MT.galvDark),0,-h/2-.018,0);
  [-1,1].forEach(s=>add(g,cyl(.032,.032,h*.96,MT.copper,'y',10),s*th*.28,0,d/2+.05));
  const nb=Math.max(4,Math.round(h/.14));
  for(let i=0;i<nb;i++){ const b=tor(th*.2,.011,MT.copper,Math.PI); b.rotation.y=Math.PI/2; b.rotation.x=Math.PI/2; add(g,b,0,-h/2+h*(i+.5)/nb,-d/2-.02); }
  return {g,mat:fm,set(k){ fm.emissiveIntensity=k; }};
}
/* forward curved blower, shaft along local Z, outlet up (+Y) */
function blower(p,R0,W,o){
  o=o||{}; const MT=mats(), g=grp(p), k=.55, N=44, pts=[];
  for(let i=0;i<=N;i++){ const th=i/N*Math.PI*2, r=R0*(1+k*th/(Math.PI*2)); pts.push(new THREE.Vector2(Math.cos(th)*r,Math.sin(th)*r)); }
  const ro=R0*(1+k), Ho=ro*1.08;
  const wrap=pts.concat([new THREE.Vector2(ro,Ho),new THREE.Vector2(R0*.98,Ho),new THREE.Vector2(R0*.98,.02)]);
  const wm=(o.mat||MT.paint).clone(); wm.side=THREE.DoubleSide;
  add(g,new THREE.Mesh(ribbon(wrap,-W/2,W/2),wm));
  const sh=new THREE.Shape(wrap); const hole=new THREE.Path(); hole.absarc(0,0,R0*.62,0,Math.PI*2,true); sh.holes.push(hole);
  const sg=new THREE.ShapeGeometry(sh,24);
  const back=add(g,new THREE.Mesh(sg,wm)); back.position.z=-W/2;
  const front=add(g,new THREE.Mesh(sg,MT.housingGlass)); front.position.z=W/2;
  [-1,1].forEach(s=>add(g,tor(R0*.64,.028,MT.galvDark),0,0,s*W/2));
  const wheel=dyn(grp(g)), nbl=o.blades||30, wr=R0*.86;
  [-1,1].forEach(s=>add(wheel,tor(wr,.018,MT.steel),0,0,s*W*.44));
  for(let i=0;i<nbl;i++){ const a=i/nbl*Math.PI*2, b=add(wheel,box(.012,R0*.2,W*.88,MT.blade),Math.cos(a)*wr*.9,Math.sin(a)*wr*.9,0); b.rotation.z=a+.5; }
  add(wheel,cyl(R0*.12,R0*.12,W*.92,MT.steel,'z',12));
  add(g,cyl(.022,.022,W+.5,MT.steel,'z',8));
  const pul=dyn(grp(g,0,0,W/2+.16)); add(pul,cyl(R0*.38,R0*.38,.05,MT.galvDark,'z',20)); add(pul,box(R0*.7,.03,.052,MT.steel));
  return {g,wheel,pul,Ho,ro};
}
function motor(p,len,r,o){
  o=o||{}; const MT=mats(), g=grp(p);
  add(g,cyl(r,r,len,MT.motor,'x',28));
  add(g,sph(r*.96,MT.motor,.35,1,1),-len/2,0,0);
  add(g,cyl(r*1.02,r*1.02,len*.22,MT.dark,'x',24),len/2+len*.08,0,0);
  add(g,cyl(r*.06,r*.06,len*.5,MT.steel,'x',8),-len/2-len*.2,0,0);
  add(g,box(len*.3,r*.5,r*.6,MT.motor),0,r*1.05,0);
  [-1,1].forEach(s=>add(g,box(len*.18,r*.6,r*1.6,MT.dark),s*len*.3,-r*.8,0));
  return g;
}
function belt(p,a,ra,b,rb,z){
  const MT=mats(), d=new THREE.Vector2(b.x-a.x,b.y-a.y), L=d.length(); d.normalize(); const n=new THREE.Vector2(-d.y,d.x);
  [[1,ra,rb],[-1,ra,rb]].forEach(([s])=>{ const x0=a.x+n.x*ra*s, y0=a.y+n.y*ra*s, x1=b.x+n.x*rb*s, y1=b.y+n.y*rb*s;
    const m=add(p,box(Math.hypot(x1-x0,y1-y0),.022,.03,MT.rubber),(x0+x1)/2,(y0+y1)/2,z); m.rotation.z=Math.atan2(y1-y0,x1-x0); });
}
/* axial propeller, axis Y */
function prop(p,r,n,m,pitch){
  const MT=mats(), g=dyn(grp(p));
  for(let i=0;i<n;i++){ const pv=grp(g); pv.rotation.y=i*Math.PI*2/n; const b=add(pv,box(r*.82,.018,r*.22,m||MT.blade),r*.52,0,0); b.rotation.x=pitch==null?.32:pitch; }
  add(g,cyl(r*.16,r*.16,r*.14,MT.steel,'y',16)); return g;
}
/* base mounted end suction pump: suction faces -X, discharge up. */
function pump(p,o){
  o=o||{}; const MT=mats(), g=grp(p), col=o.col||MT.paint;
  add(g,box(2.1,.14,.66,MT.dark),0,.07,0); add(g,box(2.3,.1,.86,MT.concrete),0,-.03,0);
  const cy=.62;
  add(g,cyl(.36,.36,.28,col,'x',28),-.58,cy,0); add(g,sph(.36,col,.5,1,1),-.72,cy,0);
  add(g,cyl(.14,.14,.26,col,'x',16),-.88,cy,0); add(g,cyl(.21,.21,.05,MT.steel,'x',16),-1.0,cy,0);
  add(g,cyl(.12,.12,.48,col,'y',16),-.58,cy+.42,.05); add(g,cyl(.19,.19,.05,MT.steel,'y',16),-.58,cy+.66,.05);
  add(g,cyl(.15,.15,.36,col,'x',16),-.25,cy,0); add(g,box(.3,cy-.15,.3,col),-.25,(cy+.15)/2,0);
  const spin=dyn(grp(g,.02,cy,0)); add(spin,cyl(.12,.12,.2,MT.steel,'x',16)); for(let k=0;k<4;k++){ const t=add(spin,box(.2,.05,.05,MT.dark)); t.position.set(0,Math.cos(k*Math.PI/2)*.12,Math.sin(k*Math.PI/2)*.12); }
  add(g,box(.38,.38,.4,new THREE.MeshStandardMaterial({color:0xf2a51e,metalness:.3,roughness:.5,transparent:true,opacity:.35,depthWrite:false})),.02,cy,0);
  add(g,motor(g,.95,.3),.68,cy,0);
  const gauge=grp(g,-.58,cy+.3,.2); add(gauge,cyl(.06,.06,.03,MT.white,'z',16));
  const L=led(g,.68,cy+.48,.2,.03);
  return {g,spin,led:L,suction:new THREE.Vector3(-1.02,cy,0),discharge:new THREE.Vector3(-.58,cy+.68,.05)};
}
/* Water in a pipe. The pipe is a colored core inside a clear shell, and a band
   of arrowheads slides along the core the way the water goes, at a speed set
   by the flow. It is one texture shift per pipe, so it stays smooth on a
   phone. Same controls as Streams: on, speed, color(). */
class PipeFlow{
  /* L: pipes; rev: true for a pipe drawn against its flow. color(i) gets the pipe's place in the list. */
  constructor(L,rev){ this.L=L; this.rev=rev||[]; this.on=true; this.speed=1; this.color=(k,st,s,c)=>c.set(0xffffff); this.level=null; this._c=new THREE.Color(); }
  step(dt){
    const t=this.on?1:0; this.level=this.level==null||!dt?t:this.level+(t-this.level)*Math.min(1,dt*2.4);
    this.L.forEach((p,i)=>{ const d=this.rev[i]?-1:1;
      p.map.offset.x=(p.map.offset.x-dt*this.speed*.55/p.per*Math.max(this.level,0))%1; p.map.repeat.x=Math.abs(p.map.repeat.x)*d;
      const c=this.color(i,0,.5,this._c); p.arrowM.color.copy(c).lerp(WHITE||(WHITE=new THREE.Color(0xffffff)),.28); p.arrowM.opacity=.92*this.level; p.arrow.visible=this.level>.01; });
  }
}
let WHITE=null;
function pipeRun(parent,pts,r,svc,o){
  o=o||{}; const MT=mats(), cur=roundedPath(pts,o.bend||Math.max(.18,r*2.6)), len=cur.getLength(), seg=Math.max(16,Math.round(len*9));
  const shellM=new THREE.MeshStandardMaterial({color:0xdce9fa,metalness:.1,roughness:.05,transparent:true,opacity:.17,depthWrite:false,envMapIntensity:1.5});
  const outer=add(parent,new THREE.Mesh(new THREE.TubeGeometry(cur,seg,r,14,false),shellM)); outer.renderOrder=3;
  const coreM=new THREE.MeshStandardMaterial({color:svc,metalness:.15,roughness:.35,emissive:svc,emissiveIntensity:.25});
  const core=nofit(add(parent,new THREE.Mesh(new THREE.TubeGeometry(cur,seg,r*.74,12,false),coreM)));
  const per=Math.max(.34,r*5), map=texs().flow.clone(); map.needsUpdate=true; map.wrapS=map.wrapT=THREE.RepeatWrapping; map.repeat.set(Math.max(1,Math.round(len/per)),1);
  const arrowM=new THREE.MeshBasicMaterial({color:0xffffff,map,transparent:true,depthWrite:false,toneMapped:false});
  const arrow=nofit(add(parent,new THREE.Mesh(new THREE.TubeGeometry(cur,seg,r*.78,12,false),arrowM))); arrow.renderOrder=2;
  if(!o.noFlange) [0,1].forEach(u=>{ const f=grp(parent); f.position.copy(cur.getPointAt(u)); orientX(f,cur.getTangentAt(u)); add(f,cyl(r*1.5,r*1.5,r*.3,MT.steel,'x',20)); for(let k=0;k<6;k++){ const a=k*Math.PI/3; add(f,cyl(r*.12,r*.12,r*.5,MT.dark,'x',6),0,Math.cos(a)*r*1.25,Math.sin(a)*r*1.25); } });
  // bands every so often, like the couplings on real pipe
  const nb=Math.floor(len/1.6); for(let i=1;i<=nb;i++){ const u=i/(nb+1), f=grp(parent); f.position.copy(cur.getPointAt(u)); orientX(f,cur.getTangentAt(u)); add(f,cyl(r*1.1,r*1.1,r*.34,MT.galvDark,'x',18,true)); }
  // hangers on long overhead runs
  if(o.hang){ for(let u=.12;u<.95;u+=Math.max(.08,2.2/len)){ const pt=cur.getPointAt(u), tn=cur.getTangentAt(u); if(Math.abs(tn.y)>.3) continue;
    const h=o.hang-pt.y; if(h<.2) continue; add(parent,cyl(.012,.012,h,MT.steel,'y',6),pt.x,pt.y+h/2,pt.z); const cl=add(parent,tor(r*1.12,.018,MT.steel)); cl.position.copy(pt); cl.lookAt(pt.clone().add(tn)); } }
  const line=cur.getSpacedPoints(seg), gray=new THREE.Color(0x55657b);
  return {cur,outer,core,arrow,arrowM,map,per:len/Math.abs(map.repeat.x),line,len,r,shellM,coreM,
    /* still water keeps a dull tint of its color; moving water is bright */
    set(col,on){ coreM.color.copy(col).multiplyScalar(.5); coreM.emissive.copy(col); coreM.emissiveIntensity=on?.3:0; if(!on) coreM.color.lerp(gray,.62); }};
}
function valveOn(parent,pipe,u,kind,o){ const g=grp(parent); g.position.copy(pipe.cur.getPointAt(u)); orientX(g,pipe.cur.getTangentAt(u)); if(o&&o.roll) g.rotateX(o.roll); return kind==='globe'?globe(g,pipe.r*.9,o):bfly(g,pipe.r,o); }

/* ---------- view plumbing ---------- */
function lights(scene,big){
  const hemi=new THREE.HemisphereLight(0xbcd4ff,0x0c1422,.55); scene.add(hemi);
  const key=new THREE.DirectionalLight(0xfff1e0,2.1); key.position.set(6,11,8); scene.add(key); scene.add(key.target);
  // the shadow is drawn once when the model is built or reframed, not every frame: a big saving on phones
  if(big){ key.castShadow=true; key.shadow.mapSize.set(2048,2048); key.shadow.bias=-.0005; key.shadow.normalBias=.03; key.shadow.radius=6; key.shadow.autoUpdate=false; key.shadow.needsUpdate=true; }
  const fill=new THREE.DirectionalLight(0x86aef0,.7); fill.position.set(-9,4,5); scene.add(fill);
  const rim=new THREE.DirectionalLight(0x9cc4ff,1.9); rim.position.set(-3,6,-10); scene.add(rim);
  return {hemi,key,fill,rim};
}
const TURN_ICO='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12c0-2.2 4-4 9-4s9 1.8 9 4-4 4-9 4"/><path d="M15 13l-3 3 3 3"/></svg>';
/* one shared canvas that only grows; each view uses the corner it needs */
let RW=0, RH=0, slow=1, slowN=0, fastN=0;
class View{
  constructor(host,o){
    this.host=host; this.key=o.key; this.big=!!o.big; this.fps=o.fps||(this.big?(HQ?60:48):24);
    this.scene=new THREE.Scene(); this.scene.environment=ENV; this.scene.background=texs().back;
    this.camera=new THREE.PerspectiveCamera(o.fov||30,1,.1,600);
    this.az=o.az==null?-.6:o.az; this.el=o.el==null?.42:o.el; this.margin=o.margin||1.03; this.lift=o.lift||0; this.zoom=1; this.stageOn=o.stage!==false;
    this.t=0; this.acc=0; this.labels=[]; this.pickables=[]; this.ticks=[]; this.flows=[]; this.puffs=[]; this.sz=''; this.visible=true;
    this.cv=document.createElement('canvas'); this.cv.className='h3c'; this.ctx=this.cv.getContext('2d',{alpha:false});
    this.name=o.name||''; this.update=()=>{}; this.state=o.state||(()=>({}));
    this.rig=lights(this.scene,this.big);
    this.root=grp(this.scene); this.root.userData.keep=true;
    this.cv.addEventListener('click',e=>this.pick(e));
    this.wireOrbit();
    this.mount(host);
  }
  mount(host){
    this.host=host; host.innerHTML=''; host.appendChild(this.cv); if(this.lead) host.appendChild(this.lead); this.labels.forEach(l=>{ host.appendChild(l.el); l.dirty=true; }); if(this.hint) host.appendChild(this.hint); if(this.ui) host.appendChild(this.ui); if(this.keyEl) host.appendChild(this.keyEl);
    this.az=this.az0; this.el=this.el0; this.zoom=this.zoomT=1; this.vaz=0; this.homing=false; this.drag=null; this.turned(); this.sz='';
    try{ (this.io=this.io||new IntersectionObserver(es=>es.forEach(e=>this.visible=e.isIntersecting))).disconnect(); this.io.observe(host); }catch(e){}
    host.parentElement&&host.parentElement.classList.add('h3on');
  }
  reset(){ this.root.clear(); this.labels.forEach(l=>{ l.el.remove(); l.ln&&l.ln.remove(); l.dt&&l.dt.remove(); }); this.labels=[]; this.pickables=[]; this.ticks=[]; this.flows=[]; this.puffs=[]; }
  /* A label is pinned to a point on the model. o.pr: higher is placed first and is the last to be dropped when room is short. */
  label(html,pos,cls,onClick,parent,pr){
    const el=document.createElement('div'); el.className='h3l '+(cls||''); el.innerHTML=html; this.host.appendChild(el);
    const a=new THREE.Object3D(); a.position.set(pos[0],pos[1],pos[2]); (parent||this.root).add(a);
    if(!this.lead){ this.lead=document.createElementNS('http://www.w3.org/2000/svg','svg'); this.lead.setAttribute('class','h3lead'); this.lead.setAttribute('aria-hidden','true'); this.host.insertBefore(this.lead,this.cv.nextSibling); }
    const ns=n=>{ const e=document.createElementNS('http://www.w3.org/2000/svg',n); this.lead.appendChild(e); return e; }, ln=ns('line'), dt=ns('circle'); dt.setAttribute('r','2.6');
    const l={el,a,html,cls:cls||'',ln,dt,pr:pr==null?(/sm/.test(cls||'')?1:2):pr,dirty:true,w:0,h:0,c:0}; if(onClick){ el.classList.add('pick'); el.addEventListener('click',ev=>{ ev.stopPropagation(); onClick(); }); }
    this.labels.push(l); return l;
  }
  setLabel(l,html,cls){ if(l.html!==html){ if(l.html.length!==html.length||l.html.replace(/[\d.]/g,'')!==html.replace(/[\d.]/g,'')) l.dirty=true; l.el.innerHTML=html; l.html=html; } if(cls!=null&&l.cls!==cls){ l.el.className='h3l '+cls+(l.el.classList.contains('pick')?' pick':''); l.cls=cls; l.dirty=true; } }
  stream(parent,paths,n,o){ const s=new Streams(parent,paths,n,o); this.flows.push(s); return s; }
  water(L,rev){ const s=new PipeFlow(L,rev); this.flows.push(s); return s; }
  puff(parent,n,o){ const s=new Puffs(parent,n,o); this.puffs.push(s); return s; }
  tick(c){ if(c&&c.step) this.ticks.push(c); return c; }
  tap(obj,fn){ obj.userData.pick=fn; this.pickables.push(obj); }
  finish(){
    const b=new THREE.Box3(), raw=[]; this.root.updateMatrixWorld(true);
    const walk=o=>{ if(o.userData.nofit) return; if(o.isMesh&&o.geometry&&!o.isInstancedMesh){ const g=o.geometry; if(!g.boundingBox) g.computeBoundingBox(); const bb=g.boundingBox;
        for(let i=0;i<8;i++){ const p=new THREE.Vector3(i&1?bb.max.x:bb.min.x,i&2?bb.max.y:bb.min.y,i&4?bb.max.z:bb.min.z).applyMatrix4(o.matrixWorld); raw.push(p); b.expandByPoint(p); } }
      o.children.forEach(walk); };
    walk(this.root); this.box=b; this.sz=''; this.dm=null;
    // keep only the outermost points: the fit runs on every frame while turning
    const keep=new Set(), d=new THREE.Vector3();
    for(let e=-3;e<=6;e++) for(let a=0;a<24;a++){ const el=e*.26, az=a*Math.PI/12; d.set(Math.cos(el)*Math.sin(az),Math.sin(el),Math.cos(el)*Math.cos(az)); let m=-1e9, k=-1; for(let i=0;i<raw.length;i++){ const q=raw[i].dot(d); if(q>m){ m=q; k=i; } } if(k>=0) keep.add(k); }
    this.pts=[...keep].map(i=>raw[i]);
    const big=this.big; if(this.stageOn) this.stage();
    this.root.traverse(o=>{ if(o.isMesh&&!o.isInstancedMesh){ const tr=o.material&&o.material.transparent; o.castShadow=big&&!tr&&!o.userData.nofit&&!o.material.isMeshBasicMaterial; o.receiveShadow=o.userData.shade?big:big&&!tr; } });
    bake(this.root);
  }
  /* the dark studio floor every model stands on */
  stage(){
    const b=this.box, c=b.getCenter(new THREE.Vector3()), sz=b.getSize(new THREE.Vector3()), r=Math.hypot(sz.x,sz.z)*.5*1.75, y=b.min.y-.012;
    const d=nofit(add(this.root,new THREE.Mesh(new THREE.CircleGeometry(r,64),new THREE.MeshBasicMaterial({map:texs().disc,transparent:true,depthWrite:false})),c.x,y-.01,c.z)); d.rotation.x=-Math.PI/2; d.renderOrder=-3;
    const so=nofit(add(this.root,new THREE.Mesh(new THREE.PlaneGeometry(sz.x*1.5+1,sz.z*1.7+1),new THREE.MeshBasicMaterial({map:texs().soft,color:0x000000,transparent:true,opacity:.6,depthWrite:false})),c.x,y,c.z)); so.rotation.x=-Math.PI/2; so.renderOrder=-2;
    if(this.big){ const m=new THREE.ShadowMaterial({opacity:.5}); m.depthWrite=false; const sh=nofit(add(this.root,new THREE.Mesh(new THREE.CircleGeometry(r,48),m),c.x,y+.004,c.z)); sh.rotation.x=-Math.PI/2; sh.userData.shade=true; sh.renderOrder=-1; }
  }
  /* How far back the camera has to sit, and where it has to look, for the
     whole model and every label to be inside the window from this angle. */
  need(az,el,w,h){
    const ce=Math.cos(el), dir=new THREE.Vector3(ce*Math.sin(az),Math.sin(el),ce*Math.cos(az)), right=new THREE.Vector3(Math.cos(az),0,-Math.sin(az)), up=dir.clone().cross(right);
    const tv=Math.tan(this.camera.fov*Math.PI/360), th=tv*w/h, c=this.box.getCenter(new THREE.Vector3()), d=new THREE.Vector3();
    let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; const P=this.pts; for(let i=0;i<P.length;i++){ d.subVectors(P[i],c); const x=d.dot(right), y=d.dot(up); if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; }
    const L=this.labels.filter(l=>!l.hide&&l.w), lp=L.map(l=>{ const p=new THREE.Vector3(); l.a.getWorldPosition(p); return p; });
    c.addScaledVector(right,(x0+x1)/2).addScaledVector(up,(y0+y1)/2+this.lift);
    let D=0; const px=this.big?10:5, kx=Math.max(.4,1-2*px/w), ky=Math.max(.4,1-2*px/h);
    for(let i=0;i<P.length;i++){ d.subVectors(P[i],c); const z=d.dot(dir); D=Math.max(D,z+Math.abs(d.dot(right))/(th*kx),z+Math.abs(d.dot(up))/(tv*ky)); }
    D*=this.margin;
    if(this.big) lp.forEach((p,i)=>{ d.subVectors(p,c); const z=d.dot(dir), y=d.dot(up), l=L[i]; D=Math.max(D,z+Math.abs(d.dot(right))/(th*Math.max(.35,1-Math.min(.6,(l.w*.9+8)/w))),y>0?z+y/(tv*Math.max(.4,1-2*(l.h+14)/h)):0); });
    return {c,D};
  }
  fit(w,h,snap){
    const b=this.box; if(!b||b.isEmpty()) return;
    if(!this.dm||this.dm.w!==w||this.dm.h!==h||Math.abs(this.dm.el-this.el)>.06){ let m=0; for(let i=0;i<12;i++) m=Math.max(m,this.need(i*Math.PI/6,this.el,w,h).D); this.dm={w,h,el:this.el,D:m}; }
    const n=this.need(this.az,this.el,w,h);
    // filling the window from every side would pump in and out on a long unit, so stay near the widest framing
    this.tc=n.c; this.tD=Math.max(n.D,this.dm.D*(this.breathe==null?.8:this.breathe)); if(snap!==false||!this.cc){ this.cc=n.c.clone(); this.cD=this.tD; }
    this.place(w,h);
    const k=this.rig.key, rad=b.getSize(new THREE.Vector3()).length()*.6;
    if(snap!==false){ k.target.position.copy(b.getCenter(new THREE.Vector3())); k.position.copy(k.target.position).add(new THREE.Vector3(.42,.8,.5).multiplyScalar(rad*2.2));
      if(k.castShadow){ const sc=k.shadow.camera; sc.left=-rad; sc.right=rad; sc.top=rad; sc.bottom=-rad; sc.near=.1; sc.far=rad*5; sc.updateProjectionMatrix(); k.shadow.needsUpdate=true; } }
  }
  place(w,h){
    const ce=Math.cos(this.el), dir=new THREE.Vector3(ce*Math.sin(this.az),Math.sin(this.el),ce*Math.cos(this.az)), D=this.cD/this.zoom, c=this.cc;
    this.camera.aspect=w/h; this.camera.position.copy(c).addScaledVector(dir,D); this.camera.near=Math.max(.05,D*.03); this.camera.far=D*6+this.cD; this.camera.lookAt(c); this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }
  /* Turning by hand. One finger or the mouse turns; on a phone a mostly up
     and down stroke is left to the page. Two fingers pinch to zoom and tilt. */
  wireOrbit(){
    const cv=this.cv; this.az0=this.az; this.el0=this.el; this.vaz=0; this.drag=null; this.moved=false; this.homing=false; this.zoom=this.zoomT=1; const F=new Map();
    if(this.big){
      cv.tabIndex=0; cv.setAttribute('role','img'); cv.setAttribute('aria-label',(this.name?this.name+', ':'')+'3D view. Arrow keys turn it, plus and minus zoom, 0 resets.');
      const h=this.hint=document.createElement('div'); h.className='h3o'; h.innerHTML=TURN_ICO+'<span>Drag to turn</span>';
      const ui=this.ui=document.createElement('div'); ui.className='h3ui';
      const bt=(t,l,fn,c)=>{ const b=document.createElement('button'); b.type='button'; b.textContent=t; b.setAttribute('aria-label',l); if(c) b.className=c; b.addEventListener('click',e=>{ e.stopPropagation(); fn(); }); ui.appendChild(b); return b; };
      this.rs=bt('Reset view','Reset view',()=>this.home()); this.rs.hidden=true; bt('\u2212','Zoom out',()=>this.zoomBy(1/1.3),'zz'); bt('+','Zoom in',()=>this.zoomBy(1.3),'zz');
      cv.addEventListener('keydown',e=>{ const k=e.key, s=.16; if(k==='ArrowLeft') this.az-=s; else if(k==='ArrowRight') this.az+=s; else if(k==='ArrowUp') this.el=clamp(this.el+s*.6,.04,1.45); else if(k==='ArrowDown') this.el=clamp(this.el-s*.6,.04,1.45); else if(k==='+'||k==='=') this.zoomBy(1.2); else if(k==='-') this.zoomBy(1/1.2); else if(k==='0'||k==='Escape'&&this.off()) this.home(); else return; e.preventDefault(); e.stopPropagation(); this.homing=this.homing&&k==='0'; this.turned(); });
      cv.addEventListener('wheel',e=>{ if(!e.ctrlKey) return; e.preventDefault(); this.zoomBy(Math.exp(-e.deltaY*.01)); },{passive:false});
    }
    cv.addEventListener('pointerdown',e=>{ if(e.button>0) return; F.set(e.pointerId,{x:e.clientX,y:e.clientY}); this.homing=false; this.vaz=0;
      if(F.size===2&&this.big){ const [a,b]=[...F.values()]; this.pinch={d:Math.hypot(a.x-b.x,a.y-b.y)||1,y:(a.y+b.y)/2,z:this.zoom,el:this.el}; this.drag=null; this.moved=true; return; }
      this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,t:performance.now(),touch:e.pointerType==='touch'}; this.moved=false; });
    cv.addEventListener('pointermove',e=>{
      if(F.has(e.pointerId)) F.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(this.pinch&&F.size===2){ const [a,b]=[...F.values()], p=this.pinch; this.zoom=this.zoomT=clamp(p.z*Math.hypot(a.x-b.x,a.y-b.y)/p.d,.8,4); this.el=clamp(p.el+((a.y+b.y)/2-p.y)/(this.host.clientHeight||300)*1.6,.04,1.45); this.turned(); e.preventDefault(); return; }
      const d=this.drag; if(!d||e.pointerId!==d.id) return;
      if(!this.moved){ const tx=e.clientX-d.sx, ty=e.clientY-d.sy; if(Math.hypot(tx,ty)<6) return;
        if(d.touch&&Math.abs(ty)>Math.abs(tx)){ this.drag=null; return; }
        this.moved=true; d.x=e.clientX; d.y=e.clientY; try{ cv.setPointerCapture(e.pointerId); }catch(er){} }
      const W=this.host.clientWidth||300, H=this.host.clientHeight||300, now=performance.now();
      const da=-(e.clientX-d.x)/W*Math.PI*1.25/Math.max(1,this.zoom*.7), sec=Math.max(.008,(now-d.t)/1000);
      this.az+=da; this.vaz=clamp(this.vaz*.4+(da/sec)*.6,-6,6); d.t=now;
      if(!d.touch) this.el=clamp(this.el+(e.clientY-d.y)/H*1.6,.04,1.45);
      d.x=e.clientX; d.y=e.clientY; this.turned(); e.preventDefault();
    });
    const end=e=>{ F.delete(e.pointerId); if(this.pinch&&F.size<2){ this.pinch=null; this.drag=null; return; } const d=this.drag; if(!d||e.pointerId!==d.id) return; if(performance.now()-d.t>90) this.vaz=0; this.drag=null; this.rest=this.t; };
    cv.addEventListener('pointerup',end); cv.addEventListener('pointercancel',end); cv.addEventListener('lostpointercapture',end);
    if(this.big) cv.addEventListener('dblclick',e=>{ e.preventDefault(); this.home(); });
  }
  zoomBy(k){ this.zoomT=clamp(this.zoomT*k,.8,4); if(Math.abs(this.zoomT-1)<.04) this.zoomT=1; this.homing=false; this.turned(); }
  off(){ return Math.abs(this.wrap(this.az0-this.az))>.02||Math.abs(this.el-this.el0)>.02||Math.abs(this.zoomT-1)>.02; }
  turned(){ if(!this.rs) return; const off=this.off(); if(this.rs.hidden===off) this.rs.hidden=!off; if(off&&this.hint) this.hint.classList.add('gone'); }
  wrap(a){ const T=Math.PI*2; return ((a+Math.PI)%T+T)%T-Math.PI; }
  home(){ this.az=this.az0-this.wrap(this.az0-this.az); this.vaz=0; this.homing=true; this.zoomT=1; }
  orbitStep(dt,w,h){
    if(this.drag||RM.matches) this.vaz=this.drag?this.vaz:0;
    else if(Math.abs(this.vaz)>.02){ this.az+=this.vaz*dt; this.vaz*=Math.pow(.02,dt); this.turned(); } else this.vaz=0;
    // a card swings back by itself a few seconds after you let go: it has no Reset button
    if(!this.big&&!this.drag&&!this.homing&&this.rest!=null&&this.t-this.rest>5&&this.off()) this.home();
    if(this.homing){ const k=Math.min(1,dt*6); this.az+=(this.az0-this.az)*k; this.el+=(this.el0-this.el)*k;
      if(RM.matches||(Math.abs(this.az0-this.az)<.002&&Math.abs(this.el0-this.el)<.002)){ this.az=this.az0; this.el=this.el0; this.homing=false; this.rest=null; } this.turned(); }
    let mv=false; if(Math.abs(this.zoomT-this.zoom)>.002){ this.zoom+=(this.zoomT-this.zoom)*(RM.matches?1:Math.min(1,dt*9)); mv=true; } else if(this.zoom!==this.zoomT){ this.zoom=this.zoomT; mv=true; } if(this.zoom!==this.fz){ this.fz=this.zoom; mv=true; }
    if(this.az!==this.fa||this.el!==this.fe){ this.fa=this.az; this.fe=this.el; this.fit(w,h,false); }
    if(this.cc&&this.tc){ const k=RM.matches?1:Math.min(1,dt*9);
      if(mv||this.cc.distanceToSquared(this.tc)>1e-8||Math.abs(this.cD-this.tD)>1e-4){ this.cc.lerp(this.tc,k); this.cD=Math.max(this.cD+(this.tD-this.cD)*k,this.tD*.985); this.place(w,h); } }
  }
  pick(e){
    if(this.moved){ this.moved=false; e.stopPropagation(); e.preventDefault(); return; } // a turn is not a tap, on the model or on the card under it
    if(!this.pickables.length) return;
    const r=this.cv.getBoundingClientRect(), m=new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-((e.clientY-r.top)/r.height)*2+1);
    const ray=new THREE.Raycaster(); ray.setFromCamera(m,this.camera);
    const hit=ray.intersectObjects(this.pickables,true).find(h=>!h.object.isInstancedMesh&&!h.object.isSprite); if(!hit) return;
    let o=hit.object; while(o&&!o.userData.pick) o=o.parent; if(o&&o.userData.pick) o.userData.pick();
  }
  /* Put every label next to its point without covering another label or
     leaving the window. Each keeps the side it had until that side is taken. */
  place2(w,h){
    const v=this._v||(this._v=new THREE.Vector3()), put=[], base=this.big?16:10; let any=false;
    this.labels.forEach(l=>{ if(l.dirty&&!l.hide){ l.w=l.el.offsetWidth; l.h=l.el.offsetHeight; l.dirty=!l.w; any=true; } });
    if(any&&!this.measured&&this.labels.every(l=>l.hide||l.w)){ this.measured=true; this.dm=null; this.fit(w,h,true); }
    const L=this.labels.map((l,i)=>{ l.a.getWorldPosition(v); v.project(this.camera); l.x=(v.x+1)/2*w; l.y=(1-v.y)/2*h; l.on=!l.hide&&v.z<1&&v.z>-1&&l.x>-20&&l.x<w+20&&l.y>-20&&l.y<h+20; l.i=i; return l; }).filter(l=>l.on).sort((a,b)=>b.pr-a.pr||a.i-b.i);
    const floorY=this.ui?h-50:h-4;
    L.forEach(l=>{
      const W=l.w||60, H=l.h||30, cand=[[0,-1,0],[.62,-1,0],[-.62,-1,0],[1,-.5,0],[-1,-.5,0],[0,-1,H+6],[.62,-1,H+6],[-.62,-1,H+6],[0,1,0],[.62,1,0],[-.62,1,0],[1,-1,H*1.4],[-1,-1,H*1.4],[0,-1,2*H+12],[1,1,H*.6],[-1,1,H*.6],[0,-1,3*H+18]];
      const box=k=>{ const c=cand[k], x=clamp(l.x+c[0]*(W/2+(Math.abs(c[0])===1?base:0))-W/2,4,Math.max(4,w-W-4)); let y=c[1]===-1?l.y-base-c[2]-H:c[1]===1?l.y+base+c[2]:l.y-H/2; y=clamp(y,4,Math.max(4,h-H-4)); if(x+W>w-(this.rs&&!this.rs.hidden?190:100)&&y+H>floorY) y=floorY-H; return [x,y]; };
      const free=k=>{ const [x,y]=box(k); return !put.some(p=>x<p[0]+p[2]+4&&x+W+4>p[0]&&y<p[1]+p[3]+4&&y+H+4>p[1])&&!(x<l.x+4&&x+W>l.x-4&&y<l.y+4&&y+H>l.y-4); };
      let k=-1; if(l.c&&free(l.c)&&!(l.hold=(l.hold||0)>40?0:(l.hold||0)+1)) l.c=free(0)?0:l.c; if(free(l.c)) k=l.c; else for(let i=0;i<cand.length;i++) if(free(i)){ k=i; break; }
      if(k<0){ l.on=false; return; } l.c=k; const [x,y]=box(k); put.push([x,y,W,H]); l.tx=x; l.ty=y;
    });
    this.labels.forEach(l=>{
      const on=l.on; l.el.style.opacity=on?'1':'0'; l.el.style.visibility=on?'visible':'hidden'; l.ln.style.opacity=l.dt.style.opacity=on?1:0; if(!on){ l.sx=null; return; }
      const k=l.sx==null||RM.matches||this.drag?(l.sx==null?1:.5):.22; if(l.sx==null){ l.sx=l.tx; l.sy=l.ty; } l.sx+=(l.tx-l.sx)*k; l.sy+=(l.ty-l.sy)*k;
      l.el.style.transform='translate('+l.sx.toFixed(1)+'px,'+l.sy.toFixed(1)+'px)';
      const ex=clamp(l.x,l.sx+6,l.sx+l.w-6), ey=clamp(l.y,l.sy,l.sy+l.h); l.ln.setAttribute('x1',l.x.toFixed(1)); l.ln.setAttribute('y1',l.y.toFixed(1)); l.ln.setAttribute('x2',ex.toFixed(1)); l.ln.setAttribute('y2',ey.toFixed(1)); l.dt.setAttribute('cx',l.x.toFixed(1)); l.dt.setAttribute('cy',l.y.toFixed(1)); });
  }
  frame(dt){
    const w=this.host.clientWidth, h=this.host.clientHeight; if(!w||!h) return;
    this.t+=dt;
    const sz=w+'x'+h; if(sz!==this.sz){ this.sz=sz; this.fit(w,h,true); this.fa=this.az; this.fe=this.el; this.fz=this.zoom; }
    this.orbitStep(dt,w,h);
    let S; try{ S=this.state(); }catch(e){ S=null; }
    /* Controller not answering: nothing here is known to be moving, so freeze
       every part, clear the air and water, gray it out and say so. */
    const dead=!!(S&&S.x&&S.x.offline), d=RM.matches||dead?0:dt; this.showDead(dead,S);
    if(S) try{ this.update(S,d,dead?0:this.t); }catch(e){ console.warn('3D update',e); }
    if(dead) this.flows.forEach(f=>f.on=false);
    this.ticks.forEach(c=>c.step(d));
    this.flows.forEach(f=>f.step(d,this.camera)); this.puffs.forEach(f=>{ f.step(d,this.camera); if(dead) f.mesh.visible=false; });
    const dpr=Math.min(window.devicePixelRatio||1,this.big?(HQ?2:2):1.5)*(this.big?slow:Math.max(.75,slow)), pw=Math.round(w*dpr), ph=Math.round(h*dpr);
    if(this.cv.width!==pw||this.cv.height!==ph){ this.cv.width=pw; this.cv.height=ph; }
    if(RW<pw||RH<ph){ RW=Math.max(RW,pw); RH=Math.max(RH,ph); R.setSize(RW,RH,false); }
    R.setViewport(0,0,pw,ph); R.setScissor(0,0,pw,ph); R.setScissorTest(true);
    R.shadowMap.enabled=this.big;
    R.render(this.scene,this.camera);
    this.ctx.drawImage(R.domElement,0,RH-ph,pw,ph,0,0,pw,ph);
    if(this.labels.length) this.place2(w,h);
  }
  showDead(dead,S){
    this.host.classList.toggle('h3dead',dead);
    if(!dead){ if(this.sign){ this.sign.remove(); this.sign=null; } return; }
    if(!this.sign){ this.sign=document.createElement('div'); this.sign.className='h3sign'; }
    if(this.sign.parentNode!==this.host) this.host.appendChild(this.sign);
    const o=S.e||S.a||{}, t=(window.LANG==='es'?'SIN SE\u00d1AL':'NO SIGNAL')+(o.ts&&typeof plTime==='function'?' \u00b7 '+plTime(o.ts):''); if(this.sign.textContent!==t) this.sign.textContent=t;
  }
  dispose(){ try{ this.io&&this.io.disconnect(); }catch(e){} this.scene.traverse(o=>{ if(o.geometry) o.geometry.dispose(); const m=o.material; if(m&&m.map&&m.map.source===texs().flow.source) m.map.dispose(); }); const sm=this.rig.key.shadow; if(sm&&sm.map) sm.map.dispose(); }
}
function loop(now){
  raf=requestAnimationFrame(loop);
  const gap=now-(last||now), dt=Math.min(.1,gap/1000); last=now;
  // a phone that can't keep up draws fewer pixels before it drops frames
  if(!document.hidden&&gap>0&&gap<400){ if(gap>38){ slowN++; fastN=0; } else if(gap<22){ fastN++; slowN=Math.max(0,slowN-.5); } if(slowN>30&&slow>.55){ slow-=.15; slowN=0; } else if(fastN>900&&slow<1){ slow=Math.min(1,slow+.15); fastN=0; } }
  // an open detail sheet covers the cards behind it, so they rest
  let open=false; views.forEach((v,k)=>{ if(/\.b$/.test(k)&&v.visible&&v.host.isConnected) open=true; });
  views.forEach((v,k)=>{
    if(!v.host.isConnected){ if(!v.gone) v.gone=now; else if(now-v.gone>20000){ v.dispose(); views.delete(k); } return; }
    v.gone=0; if(!v.visible||document.hidden||(open&&!v.big)) return;
    v.acc+=dt; const fps=RM.matches?2:v.drag||v.homing?60:v.fps; if(v.acc<1/fps-.002) return; const d=Math.min(.1,v.acc); v.acc=0; v.frame(d);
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
    return {a,x:a.v||{},zones,oa,on:typeof ahuOn==='function'?ahuOn(a.v||{}):false,called:typeof fanCalled==='function'?fanCalled(a.v||{}):false};
  },
  eq:id=>()=>{ const e=typeof eqVals==='function'?eqVals().find(x=>x.id===id):null; if(!e) return null; let oa=null; try{ oa=plView().oaDb; }catch(er){} return {e,x:e.v||{},oa,on:typeof eqFanOn==='function'?eqFanOn(e):false,air:typeof eqAir==='function'?eqAir(e):true,stale:typeof blrStale==='function'&&e.kind==='raypak'&&blrStale(e.ts)}; },
  blr:id=>()=>{ if(typeof blrVals!=='function') return null; const r=blrVals(id==='dhw'?'dhw':'blr.heat'); let oa=null; try{ oa=plView().oaDb; }catch(e){} return {x:r.v||{},oa,stale:!!r.stale}; }
};

/* ================= models ================= */

/* ---- floor plinth under equipment ---- */
function plinth(v,w,d,y){
  const MT=mats(), p=nofit(add(v.root,box(w*.86,.07,d*.86,MT.pad),0,(y||0)-.04,0)); return p;
}

/* ----- air handler ----- */
let BH=null,BC=null;
function bladeHot(){ return BH||(BH=new THREE.MeshStandardMaterial({color:0xf3a684,metalness:.65,roughness:.3,emissive:0xe2603a,emissiveIntensity:.22})); }
function bladeCold(){ return BC||(BC=new THREE.MeshStandardMaterial({color:0x95c9f5,metalness:.65,roughness:.3,emissive:0x3d8fd6,emissiveIntensity:.22})); }
function buildAhu(v,a,zones){
  const MT=mats(), mz=!!a.mz, N=mz?Math.max(zones.length,2):0, big=v.big;
  const H=1.8, D=mz?Math.max(1.9,N*.6):1.7, L=mz?5.8:5.2, y0=.16;
  const C={mz,zones:[],lab:{},L,H,D,spd:0};
  plinth(v,L+3.2,D+1.6);
  const root=grp(v.root,-L/2,0,0);
  // structure
  add(root,box(L+.1,y0,D+.1,MT.dark),L/2,y0/2,0);
  add(root,box(L,.03,D,MT.galvDark),L/2,y0+.015,0);
  add(root,box(L,H,.04,MT.galv),L/2,y0+H/2,-D/2);
  add(root,box(L,.04,D,MT.roofGlass),L/2,y0+H,0);
  add(root,box(L,H,.02,MT.casing),L/2,y0+H/2,D/2);
  const posts=mz?[0,1.3,1.65,3.1,4.2,L]:[0,1.3,1.65,2.6,L];
  posts.forEach(x=>{ [-1,1].forEach(s=>{ add(root,box(.06,H,.06,MT.galvDark),x,y0+H/2,s*D/2); }); add(root,box(.06,.06,D,MT.galvDark),x,y0+H,0); });
  [-1,1].forEach(s=>[y0,y0+H].forEach(y=>add(root,box(L,.05,.05,MT.galvDark),L/2,y,s*D/2)));
  // access door outlines and latches on the front
  for(let i=0;i<posts.length-1;i++){ const x0=posts[i]+.08, x1=posts[i+1]-.08; if(x1-x0<.3) continue;
    frameLines(root,x1-x0,H-.18,.001,0xcfe0f5,.35,(x0+x1)/2,y0+H/2,D/2+.012);
    [.35,.65].forEach(k=>add(root,box(.03,.09,.035,MT.dark),x1-.06,y0+H*k,D/2+.03)); }
  if(!mz) add(root,box(.04,H,D,MT.galv),L,y0+H/2,0);
  // outside air hood with weather louvers
  const hoodH=H*.6, hy=y0+.12+hoodH/2;
  const hood=grp(root,0,hy,0);
  const hs=new THREE.Shape(); hs.moveTo(0,-hoodH/2); hs.lineTo(-.5,-hoodH/2); hs.lineTo(-.5,hoodH/2-.12); hs.lineTo(0,hoodH/2+.06); hs.lineTo(0,-hoodH/2);
  [-1,1].forEach(s=>{ const m=add(hood,new THREE.Mesh(new THREE.ShapeGeometry(hs),MT.galv)); m.position.z=s*D*.47; });
  const hr=add(hood,box(.54,.03,D*.96,MT.galv),-.25,hoodH/2-.03,0); hr.rotation.z=-.36;
  for(let i=0;i<7;i++){ const sl=add(hood,box(.03,.15,D*.92,MT.galvDark),-.42,-hoodH/2+.1+i*(hoodH-.2)/6,0); sl.rotation.z=.75; }
  C.oad=v.tick(damper(root,D*.88,hoodH*.95,6,{act:true,as:1.2,rate:.9}));
  C.oad.g.position.set(.06,hy,0);
  // return air duct and damper in the roof
  const rax=.68, raw=.8, rah=.95;
  add(root,box(raw,rah,D*.72,MT.ductGlass),rax,y0+H+rah/2,0); frameLines(root,raw,rah,D*.72,0xa9c4e6,.5,rax,y0+H+rah/2,0);
  add(root,box(raw,.5,.9,MT.ductGlass),rax,y0+H+rah+.25,-D*.36-.2); frameLines(root,raw,.5,.9,0xa9c4e6,.5,rax,y0+H+rah+.25,-D*.36-.2);
  C.rad=v.tick(damper(root,D*.68,raw*.9,4,{as:1.1,init:100,rate:.9}));
  C.rad.g.rotation.z=Math.PI/2; C.rad.g.position.set(rax,y0+H+.08,0);
  // filter bank
  C.fmat=MT.pleat.clone();
  const fx=1.47; add(root,box(.14,H*.9,D*.9,C.fmat),fx,y0+H/2,0); frameLines(root,.16,H*.92,D*.92,0x8d99a8,.8,fx,y0+H/2,0);
  for(let i=1;i<3;i++) add(root,box(.16,.03,D*.9,MT.galvDark),fx,y0+H*i/3,0);
  // fan
  const fanX=mz?2.35:3.45, fanY=y0+(mz?H*.5:H*.42), R0=mz?.42:.36, W=D*.56;
  const bl=blower(root,R0,W,{mat:MT.paint}); bl.g.position.set(fanX,fanY,0); if(mz) bl.g.rotation.z=-Math.PI/2;
  C.wheel=bl.wheel; C.pul=bl.pul;
  const mx=mz?fanX-.05:fanX-.15, my=y0+.24, mzz=D/2-.28;
  const mot=motor(root,.5,.16); mot.position.set(mx,my,mzz); mot.rotation.y=Math.PI/2;
  C.mpul=dyn(grp(root,mx,my,mzz+.32)); add(C.mpul,cyl(.07,.07,.05,MT.galvDark,'z',16)); add(C.mpul,box(.12,.02,.052,MT.steel));
  belt(root,{x:mx,y:my},.07,{x:fanX,y:fanY},R0*.38,W/2+.16);
  C.mled=led(root,mx+.2,my+.18,mzz+.12,.025);
  // coils with piping and control valves out the front
  const coils=[], ch=mz?H*.42:H*.86;
  const mkCoil=(x,y,hot,lab)=>{ const c=coil(root,.24,ch,D*.9,hot); c.g.position.set(x,y,0);
    if(!hot){ const pan=add(root,box(.5,.05,D*.94,MT.steel),x,y-ch/2-.06,0); pan.userData.pan=1; }
    const z0=D/2+.05, zv=D/2+.42, ya=y+ch*.35, yb=y-ch*.35, svc=hot?0xe2603a:0x3d8fd6;
    const sup=pipeRun(root,[[x-.07,yb,z0],[x-.07,yb,zv],[x-.07,-.3+y0,zv]],.035,svc,{noFlange:true,bend:.08});
    const ret=pipeRun(root,[[x+.07,ya,z0],[x+.07,ya,zv+.22],[x+.07,-.3+y0,zv+.22]],.035,svc,{noFlange:true,bend:.08});
    const vg=grp(root,x+.07,ya,zv-.02); vg.rotation.y=Math.PI/2; const vv=v.tick(globe(vg,.05,{rate:1.1}));
    const fl=v.water([sup,ret],[1,0]);
    coils.push({c,vv,fl,sup,ret,hot}); return coils[coils.length-1]; };
  if(mz){
    const dx=3.1; add(root,box(L-dx,.05,D*.98,MT.galv),dx+(L-dx)/2,y0+H/2,0);
    C.hc=mkCoil(3.65,y0+H*.75,true); C.cc=mkCoil(3.65,y0+H*.25,false);
  }else{
    C.hc=mkCoil(1.95,y0+H/2,true); C.cc=mkCoil(2.3,y0+H/2,false);
  }
  // condensate drips off the cooling coil pan
  const cx=C.cc.c.g.position.x, cy=C.cc.c.g.position.y-ch/2;
  C.drip=v.puff(root,14,{life:.9,s0:.05,s1:.03,grav:-2.5,op:.9,map:texs().soft,col:0x9fd4ff,fade:k=>k<.1?k*10:1-k,src:q=>{ q.p.set(cx+(Math.random()-.5)*.18,cy,(Math.random()-.5)*D*.8); q.v.set(0,-.05,0); }});
  // labels
  const LB=(k,html,pos,cls)=>{ C.lab[k]=v.label(html,pos,cls,null,root); if(!big) C.lab[k].hide=true; };
  LB('oa','',[-.25,y0+H*.32,D/2],'sm'); LB('ra','',[rax,y0+H+rah+.55,0],'sm'); LB('mat','',[1.0,y0+H*.5,D/2],'sm');
  LB('fil','',[fx,y0+H+.12,D/2],'sm'); LB('fan','',[fanX,y0+H+.12,D/2],'sm');
  if(mz){ C.lab.fil.hide=C.lab.fan.hide=C.lab.mat.hide=true; }
  LB('cc','',[C.cc.c.g.position.x+.07,mz?y0+.1:y0+H*.3,D/2+.75],'sm cold'); if(C.hc) LB('hc','',[C.hc.c.g.position.x+.07,mz?y0+H+.3:y0+H+.2,D/2+.75],'sm hot');
  // air paths
  const zl=[-.3,-.1,.1,.3].map(z=>z*D), yIn=hy, mixX=1.0;
  if(!mz){
    const outX=fanX+R0*1.2, top=y0+H+.55, endX=L+1.4;
    add(root,box(.55,top-(y0+H)+.25,D*.5,MT.ductGlass),outX,(y0+H+top+.25)/2,0); frameLines(root,.55,top-(y0+H)+.25,D*.5,0xa9c4e6,.45,outX,(y0+H+top+.25)/2,0);
    add(root,box(endX-outX,.5,D*.5,MT.ductGlass),(outX+endX)/2+.14,top,0); frameLines(root,endX-outX,.5,D*.5,0xa9c4e6,.45,(outX+endX)/2+.14,top,0);
    LB('sa','',[endX-.3,top+.35,0],'sm cold');
    const P=[];
    zl.forEach(z=>{
      const tail=[[1.47,y0+H*.5,z],[2.1,y0+H*.5,z],[2.7,y0+H*.5,z*.9],[fanX-.25,fanY,Math.sign(z)*W*.62],[fanX,fanY,z*.25],[outX,fanY+R0*1.3,z*.3],[outX,top,z*.3],[outX+.4,top,z*.3],[endX,top,z*.3]];
      P.push({p:[[-1.2,yIn+z*.4,z],[-.4,yIn,z],[.12,yIn,z],[mixX,y0+H*.55,z*.8]].concat(tail),m:[3,6]});
      P.push({p:[[rax,y0+H+rah+.3,z*.6-.2],[rax,y0+H+.5,z*.6],[rax,y0+H-.1,z*.6],[mixX,y0+H*.55,z*.8]].concat(tail),m:[3,6]});
    });
    C.air=v.stream(root,P,big?220:110,{w:big?.07:.08,len:big?.42:.5,jit:.08});
  }else{
    const zw=D/N, P=[];
    for(let i=0;i<N;i++){
      const z=zones[i]||null, cz=-D/2+zw*(i+.5), g=grp(root,L+.04,0,cz);
      add(g,box(.06,H,zw*.97,MT.galvDark),0,y0+H/2,0);
      const hd=damper(g,zw*.86,H*.4,3,{mat:bladeHot(),act:big,as:.7,rate:2.5}); hd.g.position.set(.04,y0+H*.73,0);
      const cd=damper(g,zw*.86,H*.4,3,{mat:bladeCold(),act:false,rate:2.5,init:100}); cd.g.position.set(.04,y0+H*.27,0);
      // jackshaft actuator between the decks: crank arm swings with the damper, push rod to both sections
      const act=grp(g,.2,y0+H*.5,0); add(act,box(.14,.18,.1,MT.orange)); add(act,box(.145,.05,.105,MT.dark),0,.1,0);
      const crank=dyn(grp(act,0,0,.07)); add(crank,box(.012,.16,.014,MT.steel),0,.07,0); add(crank,cyl(.018,.018,.02,MT.steel,'z',10));
      const rod=dyn(add(g,box(.012,H*.46,.012,MT.steel),.2,y0+H*.5,.08));
      add(g,box(1.3,.44,zw*.66,MT.ductGlass),.75,y0+H*.5,0); frameLines(g,1.3,.44,zw*.66,0xa9c4e6,.5,.75,y0+H*.5,0);
      const pick=()=>{ const cur=C.zones[i]&&C.zones[i].z; if(v.onZone&&cur) v.onZone(cur); };
      g.userData.pick=pick; if(big) v.tap(g,pick);
      const lab=v.label('',[L+1.45,i%2?y0-.05:y0+H+.25,cz],'sm',big&&z?pick:null,root); if(!big) lab.hide=true;
      C.zones.push({z,g,hd,cd,cz,lab,cur:null,crank,rod});
      [0,1].forEach(dk=>[0,1].forEach(src=>{
        const y=dk?y0+H*.27:y0+H*.73;
        const head=src?[[rax,y0+H+rah+.3,cz*.4-.2],[rax,y0+H+.5,cz*.4],[rax,y0+H-.1,cz*.4],[mixX,y0+H*.5,cz*.5]]:[[-1.2,yIn,cz*.6],[-.4,yIn,cz*.6],[.12,yIn,cz*.6],[mixX,y0+H*.5,cz*.5]];
        P.push({p:head.concat([[1.47,y0+H*.5,cz*.5],[fanX-.6,y0+H*.5,Math.sign(cz||1)*W*.62],[fanX,fanY,cz*.3],[fanX+R0*1.5,fanY,cz*.4],[3.2,y,cz*.8],[3.65,y,cz],[L,y,cz],[L+.25,y0+H*.5,cz],[L+1.4,y0+H*.5,cz]]),m:[3,8,10]});
      }));
    }
    C.air=v.stream(root,P,big?Math.min(340,110+N*30):Math.min(170,60+N*14),{w:big?.065:.08,len:big?.4:.5,jit:.06});
    C.air.pick=()=>{ const zi=Math.floor(Math.random()*N), zz=C.zones[zi], hp=zz.cur==null?.5:clamp(zz.cur/100,0,1), dk=Math.random()<hp?0:1, oa=C.oaFrac==null?.3:C.oaFrac; return ((zi*2+dk)*2)+(Math.random()<oa?0:1); };
  }
  if(!mz) C.air.pick=()=>(Math.floor(Math.random()*4)*2)+(Math.random()<(C.oaFrac==null?.3:C.oaFrac)?0:1);
  return C;
}
function mountAhu(host,id,big){
  const get=S.ahu(id), s0=get(); if(!s0) return null;
  const mz=!!s0.a.mz;
  const v=new View(host,{key:'ahu.'+id+(big?'.b':''),big,state:get,az:mz?(big?.98:.7):-.62,el:mz?(big?.36:.42):.46,fov:big?32:28,margin:big?1.0:.98});
  if(mz) host.classList.add('mz');
  v.onZone=z=>{ if(typeof h3ZoneTap==='function') h3ZoneTap(z,id); };
  let C=buildAhu(v,s0.a,s0.zones), nz=s0.zones.length; v.finish();
  const tmp=new THREE.Color();
  v.update=(s,dt,t)=>{
    if(s.zones.length!==nz){ v.reset(); C=buildAhu(v,s.a,s.zones); nz=s.zones.length; v.finish(); }
    const x=s.x, on=s.on, run=s.called||!!x.offline, MV=x._moving||{}, mvTag=r=>MV[r]?' <i>moving</i>':'';
    C.spd+=((on?1:0)-C.spd)*(dt?Math.min(1,dt*.7):1);
    C.wheel.rotation.z+=dt*24*C.spd; C.pul.rotation.z+=dt*24*C.spd; C.mpul.rotation.z+=dt*40*C.spd;
    C.mled.set(0x4ee08f,on);
    const oa=num(x.oa_dmp), ra=num(x.ra_dmp)!=null?num(x.ra_dmp):(oa==null?(run?70:100):100-oa);
    C.oad.set(run?(oa==null?20:oa):0); C.rad.set(run?ra:100);
    C.oaFrac=on?clamp(C.oad.pos/100,0,1):0;
    if(C.oad.led) C.oad.led.set(0xffb347,run&&(oa||0)>2);
    const chw=num(x.chw_vlv), hw=num(x.hw_vlv);
    [[C.cc,chw],[C.hc,hw]].forEach(([c,p])=>{ if(!c) return; const k=p==null?0:clamp(p/100,0,1);
      c.vv.set(p==null?0:p); c.vv.led.set(c.hot?0xff8a3d:0x5fb4ff,k>.03);
      const kc=c.vv.pos/100; c.c.set(.08+kc*.9+(kc>.05?Math.sin(t*2.6)*.06:0));
      const kv=c.vv.pos/100; c.fl.on=kv>.02; c.fl.speed=.12+kv*3.2; const tc=c.hot?(x.hd!=null?x.hd+25:150):42, br=.3+.7*kv; c.fl.color=(kk,st,u,cc)=>tcol(kk?tc+(c.hot?-15:10):tc,cc).multiplyScalar(br);
      const sc=tcol(c.hot?150:42,tmp); c.sup.set(sc,k>.03); c.ret.set(sc,k>.03); });
    C.drip.on=on&&chw!=null&&chw>15;
    // filter loading darkens the media
    const dp=num(x.filter_dp); C.fmat.color.set(0xf4eedd).lerp(new THREE.Color(0x8a7250),dp==null?0:clamp((dp-.25)/.9,0,1));
    const fl=C.air; fl.on=C.spd>.06; fl.speed=2.6*C.spd+.2;
    const mat=num(x.mat), cd=num(x.cd), hd=num(x.hd), sp=num(x.space)!=null?num(x.space):(mat!=null?mat+2:72), oat=s.oa;
    if(C.mz){
      C.zones.forEach((zz,i)=>{
        if(s.zones[i]) zz.z=s.zones[i];
        const zv=zz.z?zz.z.v||{}:{}, dp2=num(zv.damper);
        zz.cur=zz.cur==null?(dp2==null?50:dp2):zz.cur+((dp2==null?50:dp2)-zz.cur)*(dt?Math.min(1,dt*1.1):1);
        zz.hd.set(zz.cur); zz.cd.set(100-zz.cur); zz.hd.step(dt); zz.cd.step(dt);
        if(zz.crank){ const a=(zz.cur/100-.5)*1.6; zz.crank.rotation.z=a; zz.rod.position.x=.2+Math.sin(a)*.07; }
        if(zz.z&&zv.offline) v.setLabel(zz.lab,esc3(zz.z.tag.replace(/^Z-/,''))+'<b>no signal</b>','sm bad');
        else if(zz.z){
          const sat=num(zv.sat)!=null?num(zv.sat):(cd!=null&&hd!=null?cd+(hd-cd)*zz.cur/100:null), spz=num(zv.space_sp), sp0=num(zv.space);
          const cls=sp0!=null&&spz!=null?(sp0-spz>2?'hot':spz-sp0>2?'cold':'ok'):'';
          v.setLabel(zz.lab,esc3(zz.z.tag.replace(/^Z-/,''))+'<b>'+(dp2==null?'--':Math.round(dp2)+'%')+(zv._moving&&zv._moving.damper?' <i>moving</i>':'')+'</b>'+(sp0!=null?f1(sp0)+'°':''),'sm '+cls);
        }else v.setLabel(zz.lab,'No zone data','sm');
      });
      fl.color=(k,st,u,c)=>{ const zi=k>>2, dk=(k>>1)&1, src=k&1, zz=C.zones[zi], zv=zz&&zz.z?zz.z.v||{}:{};
        if(st===0) return tcol(src?sp:oat,c); if(st===1) return tcol(mat,c); if(st===2) return tcol(dk?cd:hd,c);
        const mix=num(zv.sat)!=null?num(zv.sat):(cd!=null&&hd!=null?cd+(hd-cd)*((zz&&zz.cur)||50)/100:null); return tcol(mix,c); };
      const csp=num(x.cd_sp), hsp=num(x.hd_sp);
      v.setLabel(C.lab.cc,'Cold deck<b>'+(cd==null?'no point':f1(cd)+'°')+'</b>'+(csp!=null?'SP '+f1(csp)+'° · ':'')+'CHW '+f0(chw)+'%'+mvTag('chw_vlv'),'sm '+(cd==null?'bad':'cold'));
      v.setLabel(C.lab.hc,'Hot deck<b>'+(hd==null?'no point':f1(hd)+'°')+'</b>'+(hsp!=null?'SP '+f1(hsp)+'° · ':'')+'HW '+f0(hw)+'%'+mvTag('hw_vlv'),'sm '+(hd==null?'bad':'hot'));
    }else{
      fl.color=(k,st,u,c)=>st===0?tcol(k&1?sp:oat,c):st===1?tcol(mat,c):tcol(cd,c);
      v.setLabel(C.lab.sa,'Supply air<b>'+f1(cd)+'°</b>'+(x.cd_sp!=null?'SP '+f1(x.cd_sp)+'°':''),'sm cold');
      v.setLabel(C.lab.cc,'CHW valve<b>'+f0(chw)+'%'+mvTag('chw_vlv')+'</b>','sm cold');
      if(C.lab.hc){ C.lab.hc.hide=!v.big||hw==null; v.setLabel(C.lab.hc,'HW valve<b>'+f0(hw)+'%'+mvTag('hw_vlv')+'</b>','sm hot'); }
    }
    v.setLabel(C.lab.oa,'OA damper<b>'+f0(run?oa:0)+'%'+mvTag('oa_dmp')+'</b>'+(oat!=null?f0(oat)+'° outside':''),'sm');
    v.setLabel(C.lab.ra,'Return damper<b>'+f0(run?ra:100)+'%</b>'+f1(sp)+'° return','sm');
    v.setLabel(C.lab.mat,'Mixed air<b>'+f1(mat)+'°</b>','sm');
    v.setLabel(C.lab.fil,'Filter<b>'+(dp==null?'--':dp.toFixed(2)+'"')+'</b>','sm'+(dp!=null&&dp>.9?' bad':''));
    v.setLabel(C.lab.fan,'Supply fan<b>'+({proven:'PROVEN',failed:'NOT PROVEN',unproven:'NO PROOF',off:'OFF',none:'NO DATA',offline:'NO SIGNAL'}[fanState(x)])+'</b>','sm '+({proven:'ok',failed:'bad',unproven:'bad',offline:'bad'}[fanState(x)]||''));
  };
  return v;
}

/* ----- fan coil, exhaust fan, zone box, walk-in ----- */
function mountEq(host,id,big){
  const get=S.eq(id), s0=get(); if(!s0) return null;
  const k=s0.e.kind;
  const v=new View(host,{key:'eq.'+id+(big?'.b':''),big,state:get,az:k==='ef'?-.55:-.62,el:k==='ef'?.3:.4,fov:big?32:28,margin:big?1.0:.97});
  const B={fcu:buildFcu,ef:buildEf,zone:buildZone,raypak:buildRaypak,ref:buildWalkin}[k]||buildWalkin;
  v.update=B(v,s0,big)||(()=>{}); v.finish(); return v;
}
function buildFcu(v,s0,big){
  const MT=mats(), root=grp(v.root,-1.35,0,0), Lc=2.7, H=.62, D=1.2, y0=0;
  // ceiling slab it hangs from
  const sy=H+.6;
  [[.1,-1],[.1,1],[Lc-.1,-1],[Lc-.1,1]].forEach(([x,s])=>{ add(root,cyl(.012,.012,sy-H,MT.steel,'y',6),x,H+(sy-H)/2,s*(D/2-.05)); add(root,box(.12,.02,.12,MT.steel),x,sy,s*(D/2-.05)); });
  add(root,box(Lc,.03,D,MT.galv),Lc/2,y0,0); add(root,box(Lc,H,.03,MT.galv),Lc/2,H/2,-D/2);
  add(root,box(Lc,.02,D,MT.roofGlass),Lc/2,H,0); add(root,box(Lc,H,.02,MT.casing),Lc/2,H/2,D/2);
  frameLines(root,Lc,H,D,0xa9c4e6,.45,Lc/2,H/2,0);
  for(let i=0;i<7;i++){ const sl=add(root,box(.03,.08,D*.9,MT.galvDark),-.02,.08+i*.075,0); sl.rotation.z=.6; }
  const fm=MT.pleat.clone(); add(root,box(.08,H*.88,D*.88,fm),.16,H/2,0);
  const R0=.17, W=D*.55, bl=blower(root,R0,W,{mat:MT.paint,blades:22}); bl.g.position.set(.78,H*.45,0); bl.g.rotation.z=-Math.PI/2;
  const mt=motor(root,.32,.1); mt.position.set(.78,H*.45,D/2-.15); mt.rotation.y=Math.PI/2;
  const cc=coil(root,.16,H*.86,D*.9,false); cc.g.position.set(1.55,H/2,0);
  const hc=coil(root,.12,H*.86,D*.9,true); hc.g.position.set(1.85,H/2,0);
  add(root,box(.5,.04,D*.94,MT.steel),1.6,.04,0);
  add(root,box(.7,H*.7,D*.6,MT.ductGlass),Lc+.35,H/2,0); frameLines(root,.7,H*.7,D*.6,0xa9c4e6,.5,Lc+.35,H/2,0);
  const dif=add(root,box(.55,.05,.55,MT.white),Lc+.45,-.02,0); add(root,box(.55,.7,.5,MT.ductGlass),Lc+.45,.15,0);
  const valves=[[1.55,0x3d8fd6,0],[1.85,0xe2603a,1]].map(([x,svc,hot])=>{
    const z0=D/2+.04, zv=D/2+.36;
    const sup=pipeRun(root,[[x-.05,H*.2,z0],[x-.05,H*.2,zv],[x-.05,sy-.1,zv]],.028,svc,{noFlange:true,bend:.06});
    const ret=pipeRun(root,[[x+.05,H*.8,z0],[x+.05,H*.8,zv+.16],[x+.05,sy-.1,zv+.16]],.028,svc,{noFlange:true,bend:.06});
    const g=grp(root,x+.05,H*.8,zv-.02); g.rotation.y=Math.PI/2; const vv=v.tick(globe(g,.042));
    const fl=v.water([sup,ret],[1,0]); return {vv,sup,ret,fl,hot};
  });
  const P=[]; [-.3,-.1,.1,.3].forEach(z=>{ z*=D; P.push({p:[[-1.0,H*.45,z],[-.1,H*.45,z],[.16,H*.45,z],[.55,H*.45,Math.sign(z)*W*.6],[.78,H*.45,z*.2],[.78+R0*1.5,H*.45,z*.4],[1.55,H*.5,z],[1.85,H*.5,z],[Lc,H*.5,z*.6],[Lc+.45,H*.35,z*.3],[Lc+.45,-.2,z*.3],[Lc+.45+z*1.4,-.75,z*1.6]],m:[6]}); });
  const fl=v.stream(root,P,big?110:60,{w:.06,len:.32,jit:.05});
  const lab=v.label('',[Lc+.5,-.45,0],'sm',null,root), lr=v.label('',[-.5,H+.15,0],'sm',null,root), lv=v.label('',[1.7,H+.35,D/2+.4],'sm',null,root);
  if(!big){ lab.hide=lr.hide=lv.hide=true; }
  let spd=0; const tmp=new THREE.Color();
  return (s,dt,t)=>{ const x=s.x, on=s.on; spd+=((on?1:0)-spd)*(dt?Math.min(1,dt*.8):1); bl.wheel.rotation.z+=dt*26*spd;
    fl.on=spd>.06; fl.speed=1.6*spd+.2; fl.color=(kk,st,u,c)=>st===0?tcol(num(x.space),c):tcol(num(x.sat),c);
    const chw=num(x.chw_vlv), hw=num(x.hw_vlv);
    cc.set(.08+clamp((chw||0)/100,0,1)*.9); hc.set(.08+clamp((hw||0)/100,0,1)*.9); hc.g.visible=true;
    valves.forEach((q,i)=>{ const p=i?hw:chw, kk=p==null?0:clamp(p/100,0,1); q.vv.set(p||0); q.vv.led.set(i?0xff8a3d:0x5fb4ff,kk>.03); q.fl.on=kk>.03; q.fl.speed=.1+kk*2.8;
      const sc=tcol(i?(num(x.hwst)!=null?num(x.hwst):150):(num(x.chwst)!=null?num(x.chwst):42),tmp); q.sup.set(sc,kk>.03); q.ret.set(sc,kk>.03); q.fl.color=(a,b,c2,c)=>tcol(i?(a?135:150):(a?52:42),c); });
    v.setLabel(lab,'Supply<b>'+f1(num(x.sat))+'°</b>','sm '+(x.sat!=null&&x.space!=null&&x.sat<x.space?'cold':'hot'));
    const hs=num(x.htg_sp), cs=num(x.clg_sp), hwt=num(x.hwst), cwt=num(x.chwst);
    v.setLabel(lr,'Room<b>'+f1(num(x.space))+'°</b>'+(hs!=null&&cs!=null?'Heat '+f1(hs)+'° · Cool '+f1(cs)+'°':x.space_sp!=null?'SP '+f1(num(x.space_sp))+'°':''),'sm');
    v.setLabel(lv,'CHW '+f0(chw)+'%'+(cwt!=null?' '+f0(cwt)+'°':'')+' · HW '+f0(hw)+'%'+(hwt!=null?' '+f0(hwt)+'°':'')+'<b>'+({proven:'FAN PROVEN',failed:'FAN NOT PROVEN',unproven:'NO FAN PROOF',off:'FAN OFF',none:'NO FAN DATA',offline:'NO SIGNAL'}[fanState(x)])+'</b>','sm '+({proven:'ok',failed:'bad',unproven:'bad',offline:'bad'}[fanState(x)]||'')); };
}
function buildEf(v,s0,big){
  const MT=mats(), root=v.root;
  // roof section, cut so the layers show
  add(root,box(3.0,.08,2.4,MT.galvDark),0,-.36,0); add(root,box(3.0,.22,2.4,new THREE.MeshStandardMaterial({color:0xd9c36a,roughness:.95})),0,-.21,0);
  add(root,box(3.0,.06,2.4,MT.dark),0,-.07,0);
  // duct below and the room grille
  add(root,box(.7,1.2,.7,MT.ductGlass),0,-.98,0); frameLines(root,.7,1.2,.7,0xa9c4e6,.5,0,-.98,0);
  const gr=add(root,box(.9,.04,.9,MT.white),0,-1.6,0); for(let i=-3;i<=3;i++) add(root,box(.84,.045,.02,MT.galvDark),0,-1.6,i*.11);
  // curb, gravity backdraft damper
  [[0,.45],[0,-.45]].forEach(([x,z])=>add(root,box(1.0,.5,.06,MT.galv),x,.21,z)); [[.47,0],[-.47,0]].forEach(([x,z])=>add(root,box(.06,.5,.9,MT.galv),x,.21,z));
  add(root,box(1.1,.04,1.1,MT.galvDark),0,.48,0);
  const flaps=[-1,1].map(s=>{ const pv=dyn(grp(root,s*.42,.3,0)); add(pv,box(.4,.012,.8,MT.blade),-s*.2,0,0); return {pv,s}; });
  // wheel, motor, hood
  const wh=dyn(grp(root,0,.66,0));
  add(wh,cyl(.62,.62,.02,MT.steel,'y',32),0,-.06,0); add(wh,cyl(.28,.6,.14,MT.steel,'y',32,true),0,.04,0);
  for(let i=0;i<14;i++){ const pv=grp(wh); pv.rotation.y=i/14*Math.PI*2; const b=add(pv,box(.36,.13,.012,MT.blade),.42,.02,0); b.rotation.y=.5; }
  add(root,cyl(.05,.05,.5,MT.steel,'y',8),0,.95,0);
  const mt=motor(root,.42,.15); mt.position.set(0,1.18,0); mt.rotation.z=Math.PI/2;
  const hood=add(root,new THREE.Mesh(new THREE.SphereGeometry(.95,40,18,0,Math.PI*2,0,Math.PI/2),MT.hoodGlass),0,.78,0); hood.scale.y=.75;
  add(root,cyl(.95,.95,.28,MT.hoodGlass,'y',40,true),0,.64,0);
  add(root,tor(.95,.02,MT.galv),0,.5,0).rotation.x=Math.PI/2;
  const lab=v.label('',[0,1.7,0],'sm',null,root); if(!big) lab.hide=true;
  const P=[]; for(let i=0;i<10;i++){ const a=i/10*Math.PI*2, c=Math.cos(a), s=Math.sin(a);
    P.push([[c*.18,-1.9,s*.18],[c*.15,-1.0,s*.15],[c*.15,.4,s*.15],[c*.2,.66,s*.2],[c*.7,.7,s*.7],[c*1.05,.55,s*1.05],[c*1.5,.05,s*1.5]]); }
  const fl=v.stream(root,P,big?140:70,{w:.075,len:.36,jit:.08,bend:.18});
  let spd=0;
  return (s,dt)=>{ const x=s.x, on=s.on, fs=fanState(fanX(s.e)), alarm=fs==='failed'; spd+=((on?1:0)-spd)*(dt?Math.min(1,dt*.8):1);
    wh.rotation.y+=dt*20*spd; flaps.forEach(f=>{ const tg=on?f.s*1.25:0; f.pv.rotation.z+=(tg-f.pv.rotation.z)*(dt?Math.min(1,dt*2.5):1); });
    fl.on=spd>.06; fl.speed=1.8*spd+.2; const tt=num(x.temp); fl.color=(k,st,u,c)=>tt!=null?tcol(tt,c):c.set(0xd7e2ef);
    v.setLabel(lab,({proven:'PROVEN',failed:'NOT PROVEN',unproven:'NO PROOF',off:'OFF',none:'NO DATA',offline:'NO SIGNAL'}[fs])+(tt!=null?'<b>'+f1(tt)+'°</b>':''),'sm '+(alarm?'bad':on?'ok':'')); lab.hide=!v.big&&!alarm; };
}
function buildZone(v,s0,big){
  const MT=mats(), root=v.root;
  // hot duct (top) and cold duct (bottom) into the mixing box
  [[1.3,0xe2603a],[.5,0x3d8fd6]].forEach(([y,c])=>{ add(root,box(1.5,.38,.7,MT.ductGlass),-1.6,y,0); frameLines(root,1.5,.38,.7,c,.6,-1.6,y,0); });
  const hd=v.tick(damper(root,.62,.32,2,{mat:bladeHot(),as:.8})); hd.g.position.set(-.9,1.3,0);
  const cd=v.tick(damper(root,.62,.32,2,{mat:bladeCold(),as:.8,init:100})); cd.g.position.set(-.9,.5,0);
  add(root,box(1.4,1.3,.9,MT.ductGlass),0,.9,0); frameLines(root,1.4,1.3,.9,0xa9c4e6,.6,0,.9,0);
  add(root,box(.9,.38,.6,MT.ductGlass),1.1,.9,0); add(root,box(.38,.9,.38,MT.ductGlass),1.45,.4,0);
  // ceiling and diffuser
  add(root,box(4.6,.04,2.6,new THREE.MeshStandardMaterial({color:0xdfe3e8,roughness:.9,map:texs().ceil,transparent:true,opacity:.55,depthWrite:false})),.2,-.12,0);
  add(root,box(.6,.06,.6,MT.white),1.45,-.12,0); for(let i=0;i<3;i++) frameLines(root,.5-i*.14,.01,.5-i*.14,0x8d99a8,.9,1.45,-.16,0);
  const P=[]; [-.12,.12].forEach(z=>{ P.push({p:[[-2.4,1.3,z],[-.9,1.3,z],[-.3,1.0,z],[1.1,.9,z],[1.45,.7,z],[1.45,-.1,z],[1.45+z*6,-.7,z*4]],m:[2]}); P.push({p:[[-2.4,.5,z],[-.9,.5,z],[-.3,.8,z],[1.1,.9,z],[1.45,.7,z],[1.45,-.1,z],[1.45+z*6,-.7,z*4]],m:[2]}); });
  [[-1,.6],[1,.6],[0,1],[0,-1]].forEach(([a,b])=>{ P.push({p:[[-2.4,1.3,0],[-.9,1.3,0],[-.3,1.0,0],[1.1,.9,0],[1.45,.7,0],[1.45,-.1,0],[1.45+a*.9,-.25,b*.6],[1.45+a*1.6,-.9,b*1.1]],m:[2]}); P.push({p:[[-2.4,.5,0],[-.9,.5,0],[-.3,.8,0],[1.1,.9,0],[1.45,.7,0],[1.45,-.1,0],[1.45+a*.9,-.25,b*.6],[1.45+a*1.6,-.9,b*1.1]],m:[2]}); });
  const fl=v.stream(root,P,big?90:50,{w:.06,len:.3,jit:.06,bend:.15});
  let cur=50; fl.pick=()=>(Math.floor(Math.random()*(P.length/2))*2)+(Math.random()<cur/100?0:1);
  const lab=v.label('',[0,1.75,0],'sm',null,root), lr=v.label('',[2.2,-.6,0],'sm',null,root); if(!big){ lab.hide=lr.hide=true; }
  return (s,dt)=>{ const x=s.x, dp=num(x.damper)==null?50:clamp(num(x.damper),0,100); cur+=(dp-cur)*(dt?Math.min(1,dt*2.5):1);
    hd.set(cur); cd.set(100-cur); fl.on=s.air; fl.speed=1.3;
    fl.color=(k,st,u,c)=>st===0?c.set(k&1?0x5fb4ff:0xff8a5a):tcol(num(x.sat),c);
    v.setLabel(lab,'Hot deck damper<b>'+(x.damper==null?'--':Math.round(x.damper)+'%')+'</b>Cold deck '+(x.damper==null?'--':Math.round(100-x.damper)+'%'),'sm');
    v.setLabel(lr,'Room<b>'+f1(num(x.space))+'°</b>'+(x.space_sp!=null?'SP '+f1(num(x.space_sp))+'°':''),'sm'); };
}
function buildWalkin(v,s0,big){
  const MT=mats(), root=v.root, W=3.2, H=2.3, D=2.4, t=.12;
  plinth(v,W+1.4,D+1.2);
  const ins=new THREE.MeshStandardMaterial({color:0xf2d36b,roughness:.9});
  add(root,box(W,t,D,MT.white),0,t/2,0); add(root,box(W,t,D,MT.white),0,H-t/2,0);
  add(root,box(W,H,t,MT.white),0,H/2,-D/2+t/2); add(root,box(t,H,D,MT.white),-W/2+t/2,H/2,0); add(root,box(t,H,D,MT.white),W/2-t/2,H/2,0);
  // cut edges show the foam core
  [[-W/2+t/2,H/2,D/2,t,H,.01],[W/2-t/2,H/2,D/2,t,H,.01],[0,H-t/2,D/2,W,t,.01]].forEach(([x,y,z,a,b,c])=>add(root,box(a*.6,b*.98,c,ins),x,y,z+.005));
  add(root,box(W,H,.01,MT.casing),0,H/2,D/2);
  // shelving and product
  const r=rnd(4), cols=[0xd9534f,0xf0ad4e,0x5cb85c,0x5bc0de,0xe8e2d0,0x9b7bd4];
  [-1,1].forEach(s=>{ for(let lv=0;lv<4;lv++){ const y=.25+lv*.5; add(root,box(.5,.02,1.6,MT.steel),s*(W/2-.45),y,-.1);
    for(let i=0;i<4;i++) if(r()>.25){ const h=.12+r()*.22; add(root,box(.3,h,.3,new THREE.MeshStandardMaterial({color:cols[Math.floor(r()*cols.length)],roughness:.8})),s*(W/2-.45),y+h/2+.01,-.7+i*.4); } }
    [-.85,.65].forEach(z=>add(root,cyl(.015,.015,H-.3,MT.steel,'y',6),s*(W/2-.2),H/2,z)); });
  // evaporator hung at the back
  const ev=grp(root,0,H-.42,-D/2+.32); add(ev,box(1.4,.42,.5,MT.white)); const c=coil(ev,.06,.34,1.3,false); c.g.rotation.y=Math.PI/2; c.g.position.set(0,0,-.2);
  const fans=[-.35,.35].map(x=>{ const g=grp(ev,x,0,.26); add(g,tor(.15,.015,MT.dark)); const p=prop(g,.14,5,MT.galvDark,.4); p.rotation.x=Math.PI/2; return p; });
  // condensing unit on the roof and the line set
  const cu=grp(root,.4,H,-.2); add(cu,box(1.2,.55,.8,MT.galv),0,.3,0); add(cu,box(1.22,.45,.02,MT.fin),0,.3,.41);
  add(cu,sph(.18,MT.dark,1,1.4,1),-.3,.35,-.1); const cf=prop(cu,.3,4,MT.galvDark); cf.position.set(.25,.6,0); add(cu,tor(.32,.02,MT.dark),.25,.6,0).rotation.x=Math.PI/2;
  pipeRun(root,[[.0,H+.1,-.4],[.0,H-.1,-.4],[0,H-.3,-D/2+.55]],.025,0xd08a55,{noFlange:true,bend:.08});
  const scr=screen(root,.5,.24,256,W/2-.62,1.6,D/2+.02);
  const door=add(root,box(.95,1.85,.07,MT.white),W/2-.62,.95,D/2+.04); add(root,box(.05,.25,.06,MT.steel),W/2-1.0,1.0,D/2+.1);
  const P=[]; [-.5,-.15,.15,.5].forEach(x=>{ P.push([[x,H-.42,-D/2+.55],[x,H-.5,0],[x*1.2,H-.9,D/2-.4],[x*1.2,.4,D/2-.4],[x,.3,-.2],[x,.6,-D/2+.3],[x,H-.5,-D/2+.25]]); });
  const fl=v.stream(root,P,big?80:44,{w:.05,len:.3,jit:.12,bend:.4});
  const frost=v.puff(root,16,{life:2.4,s0:.18,s1:.32,op:.22,col:0xcfeaff,src:q=>{ q.p.set((Math.random()-.5)*1.2,H-.5,-D/2+.6); q.v.set((Math.random()-.5)*.1,-.12,.25); }});
  const lab=v.label('',[0,H+1.0,0],'sm',null,root);
  return (s,dt,tt)=>{ const x=s.x, hi=s.e.hi, tp=num(x.temp), warm=tp!=null&&hi!=null&&tp>hi;
    fans.forEach(f=>f.rotation.y+=dt*18); cf.rotation.y+=dt*14; c.set(.25+(warm?0:.3)+Math.sin(tt*2)*.05);
    fl.on=true; fl.speed=.9; fl.color=(k,st,u,cc)=>tcol(tp==null?36:tp-4+u*6,cc); frost.on=!warm;
    scr.draw(f1(tp)+'|'+warm,(g,w,h)=>{ g.fillStyle='#071226'; g.fillRect(0,0,w,h); g.font='800 '+Math.round(h*.62)+'px Figtree,system-ui'; g.textAlign='center'; g.textBaseline='middle'; g.fillStyle=warm?'#ff6b5a':'#7fd8ff'; g.fillText(f1(tp)+'°F',w/2,h/2+4); });
    v.setLabel(lab,'Box<b>'+f1(tp)+'°</b>'+(hi!=null?'limit '+hi+'°':''),'sm '+(warm?'bad':'cold')); lab.hide=!v.big&&!warm; };
}

/* ----- boilers (shared by the plant and the boiler rooms) ----- */
/* Commons Raypak (Mech 101): one boiler, its pump and the loop to the building */
function buildRaypak(v,s0,big){
  const MT=mats(), root=v.root;
  plinth(v,6.4,3.4);
  const B=boilerUnit(v,root,{x:-1.7,z:-.3,w:1.1,h:1.5,d:.95,flueH:1.0,label:true});
  const pp=pump(root,{col:MT.green}); pp.g.position.set(.6,0,.9); pp.g.rotation.y=Math.PI; pp.g.scale.setScalar(.55);
  const sup=pipeRun(root,[[-1.3,1.6,.05],[-1.3,2.2,.05],[2.9,2.2,.05]],.08,0xe2603a);
  const ret=pipeRun(root,[[2.9,.34,.9],[1.16,.34,.9]],.08,0x7fb2e6);
  const dis=pipeRun(root,[[.92,.72,.87],[.92,1.0,.87],[-.6,1.0,.87],[-.6,.55,.87],[-.6,.55,-.3],[-1.15,.55,-.3]],.08,0x7fb2e6,{noFlange:true});
  const st=p=>v.water([p]);
  const Fs=st(sup), Fr=st(ret), Fd=st(dis);
  const ls=v.label('',[2.3,2.6,.05],'sm hot',null,root), lr=v.label('',[2.3,.85,.9],'sm',null,root), lp=v.label('',[.9,1.45,.9],'sm',null,root);
  if(!big){ ls.hide=lr.hide=lp.hide=true; }
  const tmp=new THREE.Color();
  return (s,dt,t)=>{ const x=s.x, live=!s.stale, fire=num(x.fire), err=num(x.err), flow=num(x.flow), lock=err!=null&&err>=1&&!(fire>2);
    // old readings (BAS not reporting): last values shown, nothing moves
    const pon=live&&(num(x.pump)!=null?num(x.pump)>=1:flow!=null?flow>1:fire>2);
    B.set(live?fire:0,lock,lock?'ERR '+Math.round(err):live?'RAYPAK':'NOT LIVE',t);
    const hot=num(x.blr_hws)!=null?num(x.blr_hws):num(x.sys_supply), cold=num(x.blr_hwr)!=null?num(x.blr_hwr):num(x.bldg_return);
    const go=(p,f,tt)=>{ p.set(tcol(tt,tmp),pon); f.on=pon; f.speed=2; f.color=(a,b,u,c)=>tcol(tt,c); };
    go(sup,Fs,hot); go(ret,Fr,cold); go(dis,Fd,cold);
    pp.spin.rotation.x+=pon?dt*30:0; pp.led.set(0x4ee08f,pon);
    v.setLabel(ls,'To Commons<b>'+f1(num(x.sys_supply)!=null?num(x.sys_supply):hot)+'°</b>'+(x.sys_sp!=null?'target '+f0(num(x.sys_sp))+'°':''),'sm hot');
    v.setLabel(lr,'From Commons<b>'+f1(num(x.bldg_return)!=null?num(x.bldg_return):cold)+'°</b>','sm');
    v.setLabel(lp,'Boiler pump<b>'+(x.pump==null&&flow==null?'--':pon?'ON':'OFF')+'</b>'+(flow!=null?f1(flow)+' gpm':''),'sm '+(pon?'ok':'')); };
}
function boilerUnit(v,p,o){
  const MT=mats(), g=grp(p,o.x,0,o.z), w=o.w||1.2, h=o.h||1.75, d=o.d||1.0, cab=MT.boiler.clone();
  add(g,box(w+.1,.1,d+.1,MT.dark),0,.05,0);
  add(g,box(w,h,d,cab),0,.1+h/2,0); add(g,box(w+.02,.08,d+.02,MT.dark),0,.1+h,0);
  add(g,box(w*.86,h*.82,.02,MT.dark),0,.1+h*.5,d/2+.005);
  const scr=screen(g,w*.55,h*.16,256,0,.1+h*.82,d/2+.02);
  const vp=grp(g,0,.1+h*.45,d/2+.02); add(vp,tor(.2,.035,MT.steel)); add(vp,cyl(.2,.2,.01,new THREE.MeshStandardMaterial({color:0x1a0c05,metalness:.2,roughness:.1,transparent:true,opacity:.55}),'z',24));
  const fire=v.puff(vp,26,{life:.55,s0:.16,s1:.05,op:1,map:texs().soft,color:(k,c)=>c.setRGB(1,.55+.4*(1-k),.15*(1-k)),src:q=>{ q.p.set((Math.random()-.5)*.26,-.15,-.06); q.v.set((Math.random()-.5)*.05,.4+Math.random()*.3,0); }});
  const gl=glow(vp,0x000000,1.2,0,0,.05);
  const bm=grp(g,w/2+.14,.1+h*.3,0); add(bm,cyl(.16,.16,.22,MT.galvDark,'z',20)); const bmm=motor(bm,.26,.09); bmm.position.set(0,.2,0);
  const bwh=grp(bm,0,0,.12); for(let k=0;k<6;k++){ const b=add(bwh,box(.02,.12,.01,MT.steel)); b.rotation.z=k*Math.PI/3; b.position.set(Math.sin(k*Math.PI/3)*.05,Math.cos(k*Math.PI/3)*.05,0); }
  const fl=new THREE.PointLight(0xff7a2e,0,3.2,2); fl.position.set(0,.1+h*.45,d/2+.35); g.add(fl);
  // gas train: pipe, regulator and the main gas valve with its open/shut indicator
  const gt=grp(g,-w/2-.08,.1+h*.25,0); add(gt,cyl(.035,.035,.5,MT.yellow,'y',10),0,-.1,0); add(gt,box(.12,.1,.1,MT.dark),0,.12,0);
  const gv=add(gt,box(.04,.04,.06,MT.red),0,.2,0);
  const flueH=o.flueH||1.3; add(g,cyl(.13,.13,flueH,MT.steel,'y',20),-w*.25,.1+h+flueH/2,-d*.2); add(g,cyl(.16,.16,.08,MT.steel,'y',20),-w*.25,.1+h+flueH,-d*.2);
  const smoke=v.puff(g,18,{life:2.4,s0:.18,s1:.6,op:.28,col:0xc7d0db,src:q=>{ q.p.set(-w*.25+(Math.random()-.5)*.06,.1+h+flueH+.08,-d*.2); q.v.set(.05,.45,0); }});
  const L=led(g,w*.36,.1+h*.82,d/2+.02,.03);
  const lab=o.label?v.label('',[0,.1+h+flueH+.25,0],'sm',null,g):null;
  return {g,set(f,lock,name,t){ const on=f!=null&&f>2&&!lock;
    fire.on=on; smoke.on=on; bwh.rotation.z+=on?.6:0; fl.intensity=on?(.8+1.4*clamp(f/100,0,1))*(1+.12*Math.sin(t*13)):0; gv.material=on?MT.green:MT.red; gl.material.color.setRGB(on?1:0,on?.45:0,on?.12:0).multiplyScalar(on?.6+.4*clamp(f/100,0,1)+.12*Math.sin(t*11):0);
    L.set(lock?0xff5a47:on?0xffb347:0x4ee08f,true);
    cab.emissive.set(lock?0x5a0000:0x000000); cab.emissiveIntensity=lock?.4+.3*Math.sin(t*6):0;
    scr.draw(name+'|'+(lock?'L':on?Math.round(f):'I'),(gg,W,Hh)=>lcd(gg,W,Hh,[name+(lock?'  LOCKOUT':on?'  FIRING':'  STANDBY'),[lock?'CHECK BOILER':on?'RATE '+Math.round(f)+'%':'NO CALL',lock?'#ff6b5a':on?'#ffcf8a':'#7CFF8E']]));
    if(lab) v.setLabel(lab,name+'<b>'+(lock?'LOCKOUT':on?Math.round(f)+'%':'IDLE')+'</b>','sm '+(lock?'bad':on?'hot':'')); }};
}
function tankUnit(v,p,o){
  const MT=mats(), g=grp(p,o.x,0,o.z), r=o.r||.55, h=o.h||2.0;
  add(g,cyl(r,r,h,MT.tankGlass,'y',36,true),0,.25+h/2,0);
  [-1,1].forEach(s=>{ const d=add(g,new THREE.Mesh(new THREE.SphereGeometry(r,36,12,0,Math.PI*2,0,Math.PI/2),MT.tankGlass),0,.25+h/2+s*h/2,0); d.scale.y=.35*s; });
  [.2,.5,.8].forEach(k=>add(g,tor(r*1.01,.015,MT.steel),0,.25+h*k,0).rotation.x=Math.PI/2);
  [0,1,2].forEach(i=>{ const a=i/3*Math.PI*2; add(g,cyl(.04,.04,.3,MT.steel,'y',8),Math.cos(a)*r*.8,.12,Math.sin(a)*r*.8); });
  const c=document.createElement('canvas'); c.width=4; c.height=128; const tx=new THREE.CanvasTexture(c); tx.encoding=THREE.sRGBEncoding;
  const wm=new THREE.MeshBasicMaterial({map:tx,transparent:true,opacity:.7,toneMapped:false,depthWrite:false});
  add(g,cyl(r*.92,r*.92,h*1.02,wm,'y',32),0,.25+h/2,0);
  const bub=v.puff(g,20,{life:2.2,s0:.05,s1:.03,op:.8,map:texs().soft,col:0xffffff,src:q=>{ q.p.set((Math.random()-.5)*r*1.2,.3+Math.random()*.4,(Math.random()-.5)*r*1.2); q.v.set(0,.6+Math.random()*.3,0); }});
  let key='';
  return {g,top:.25+h+r*.35,set(top,bot,heating){ const k=f0(top)+'|'+f0(bot); bub.on=!!heating; if(k===key) return; key=k;
    const x=c.getContext('2d'), gr=x.createLinearGradient(0,0,0,128); gr.addColorStop(0,'#'+tcol(top).getHexString()); gr.addColorStop(.55,'#'+tcol(top!=null?top-6:null).getHexString()); gr.addColorStop(1,'#'+tcol(bot).getHexString());
    x.fillStyle=gr; x.fillRect(0,0,4,128); tx.needsUpdate=true; }};
}

/* ----- plant equipment, shared by the plant drawing and the plant map ----- */
function chillerUnit(v,sc,x,z){ const MT=mats();
  const CH=grp(sc,x,0,z);
  const shell=(z,r,col,emc)=>{ const m=new THREE.MeshStandardMaterial({color:col,metalness:.4,roughness:.35,transparent:true,opacity:.6,depthWrite:false,emissive:emc,emissiveIntensity:0,side:THREE.DoubleSide});
    add(CH,cyl(r,r,4.0,m,'x',40,true),0,.82,z);
    [-1,1].forEach(s=>{ const wb=add(CH,sph(r*1.02,MT.york,.32,1,1),s*2.12,.82,z); add(CH,cyl(r*1.12,r*1.12,.12,MT.yorkDark,'x',36),s*2.0,.82,z);
      for(let k=0;k<12;k++){ const a=k/12*Math.PI*2; add(CH,cyl(.025,.025,.16,MT.steel,'x',6),s*2.0,.82+Math.cos(a)*r*1.05,z+Math.sin(a)*r*1.05); } });
    const tb=new THREE.InstancedMesh(new THREE.CylinderGeometry(.018,.018,4.0,6).rotateZ(-Math.PI/2),MT.copper,40); let i=0;
    for(let a=0;a<5;a++) for(let b=0;b<8;b++){ const m4=new THREE.Matrix4().setPosition(0,.82-r*.55+a*r*.26,z-r*.62+b*r*.18); tb.setMatrixAt(i++,m4); } nofit(tb); CH.add(tb);
    return m; };
  const evapM=shell(.5,.6,0x3f7098,0x2f7fe0), condM=shell(-.75,.55,0x3a7e8a,0xff8a3d);
  [-1.5,1.5].forEach(x=>{ add(CH,box(.22,.3,2.4,MT.yorkDark),x,.15,-.12); });
  const comp=grp(CH,-.5,2.0,-.12); add(comp,tor(.36,.16,MT.york)).rotation.y=Math.PI/2; add(comp,cyl(.22,.3,.5,MT.york,'x',24),-.3,0,0);
  add(CH,cyl(.2,.2,.75,MT.york,'y',20),-.95,1.5,.3); add(CH,cyl(.16,.16,.6,MT.york,'y',20),-.2,1.55,-.55);
  const mot=add(CH,cyl(.4,.4,1.2,new THREE.MeshStandardMaterial({color:0x4a6f94,metalness:.5,roughness:.38,map:texs().rib,emissive:0x4ee08f,emissiveIntensity:0}),'x',32),.55,2.0,-.12);
  add(CH,box(.4,.3,.45,MT.yorkDark),.55,2.45,-.12); add(CH,box(.7,.35,.6,MT.dark),-.4,1.45,-.12);
  const pnl=grp(CH,-1.3,0,1.45); add(pnl,box(.7,1.25,.32,MT.white),0,1.05,0); add(pnl,box(.06,.45,.06,MT.steel),0,.22,0);
  const ov=screen(pnl,.5,.36,256,0,1.28,.165);
  const beacon=add(pnl,new THREE.Mesh(new THREE.CylinderGeometry(.06,.06,.12,16),new THREE.MeshBasicMaterial({color:0x6b1a14,toneMapped:false})),.25,1.75,0); const bglow=glow(pnl,0x000000,.9,.25,1.75,0);
  const st=grp(CH,1.3,0,1.35); add(st,box(.9,1.6,.5,MT.york),0,.8,0); for(let i=0;i<6;i++) add(st,box(.6,.03,.01,MT.yorkDark),0,.5+i*.12,.255);
  const chLed=led(st,.3,1.45,.26,.035);
  const hg=pipeRun(CH,[[-.5,2.2,-.12],[-.5,2.25,-.6],[-.5,1.42,-.75]],.07,0xff8a3d,{noFlange:true,bend:.12});
  const liq=pipeRun(CH,[[1.6,.5,-.75],[1.8,.4,-.2],[1.6,.5,.5]],.05,0xffc07a,{noFlange:true,bend:.12});
  const suc=pipeRun(CH,[[-1.2,1.35,.5],[-1.2,1.9,.3],[-.85,2.0,-.12]],.09,0x7fc4ff,{noFlange:true,bend:.14});
  const rf=[[hg,0xff8a3d],[liq,0xffc07a],[suc,0x7fc4ff]].map(([p,c])=>({p,c,f:v.water([p])}));
  const cpl=grp(CH,-.02,2.0,-.12); add(cpl,cyl(.16,.16,.14,MT.yorkDark,'x',20)); for(let k=0;k<4;k++){ const b=add(cpl,box(.15,.03,.03,MT.steel)); b.rotation.x=k*Math.PI/4; }
  const refr=(run,load,dt)=>{ const tc=new THREE.Color(); rf.forEach(r=>{ r.p.set(tc.set(r.c),run); r.f.on=run; r.f.speed=1.2+2.2*load; r.f.color=(a,b,u,c)=>c.set(r.c); }); cpl.rotation.x+=run?dt*40:0; };
  const bub=v.puff(CH,30,{life:1.3,s0:.06,s1:.12,op:.7,map:texs().soft,col:0xbfe4ff,src:q=>{ q.p.set((Math.random()-.5)*3.6,.45,.5+(Math.random()-.5)*.6); q.v.set(0,.55+Math.random()*.3,0); }});
  const drops=v.puff(CH,22,{life:1.1,s0:.05,s1:.04,op:.7,map:texs().soft,col:0xffc08a,grav:-1.2,src:q=>{ q.p.set((Math.random()-.5)*3.6,1.18,-.75+(Math.random()-.5)*.5); q.v.set(0,-.1,0); }});
  return {CH,evapM,condM,mot,bub,drops,chLed,beacon,bglow,ov,refr}; }
function towerUnit(v,sc,x,z){ const MT=mats();
  const TW=grp(sc,x,0,z), tw=3.2, th=3.0, td=3.6;
  add(TW,box(tw+.3,.55,td+.3,MT.galv),0,.28,0); const basin=add(TW,box(tw+.1,.04,td+.1,MT.water),0,.5,0);
  [-1,1].forEach(s=>add(TW,box(.05,th,td,MT.corr),s*tw/2,.55+th/2,0));
  [[-1,-1],[-1,1],[1,-1],[1,1]].forEach(([a,b])=>add(TW,box(.12,th+.1,.12,MT.galvDark),a*tw/2,.55+th/2,b*td/2));
  [-1,1].forEach(s=>{ add(TW,box(tw*.96,th*.8,.5,MT.fill),0,.55+th*.42,s*(td/2-.5));
    for(let i=0;i<14;i++){ const sl=add(TW,box(tw*.98,.04,.24,MT.galvDark),0,.7+i*(th*.82/14),s*(td/2-.1)); sl.rotation.x=s*.7; }
    add(TW,box(tw*.98,.26,.7,MT.galv),0,.55+th+.05,s*(td/2-.45)); add(TW,box(tw*.9,.02,.6,MT.water),0,.55+th+.17,s*(td/2-.45)); });
  add(TW,box(tw,.06,td*.45,MT.galvDark),0,.55+th+.15,0);
  const stack=add(TW,cyl(1.15,1.05,1.0,MT.galv,'y',40,true),0,.55+th+.65,0); stack.material=MT.galv.clone(); stack.material.side=THREE.DoubleSide;
  add(TW,tor(1.15,.04,MT.galvDark),0,.55+th+1.15,0).rotation.x=Math.PI/2;
  const twFan=prop(TW,1.02,7,MT.blade,.28); twFan.position.y=.55+th+.6;
  add(TW,box(.35,.3,.35,MT.dark),0,.55+th+.35,0); add(TW,cyl(.035,.035,1.1,MT.steel,'x',8),.7,.55+th+.35,0); const twm=motor(TW,.5,.18); twm.position.set(1.45,.55+th+.35,0);
  for(let i=0;i<8;i++){ const a=i/8*Math.PI*2; add(TW,cyl(.02,.02,.9,MT.yellow,'y',6),Math.cos(a)*1.55+0,.55+th+.6,Math.sin(a)*1.55); }
  add(TW,tor(1.55,.025,MT.yellow),0,.55+th+1.05,0).rotation.x=Math.PI/2;
  [-1,1].forEach(s=>add(TW,cyl(.025,.025,th+.6,MT.galvDark,'y',6),tw/2+.12,.55+th/2+.3,s*.22)); for(let i=0;i<12;i++) add(TW,cyl(.015,.015,.44,MT.galvDark,'z',6),tw/2+.12,.7+i*.28,0);
  const rain=[]; for(let i=0;i<24;i++){ const s=i%2?1:-1, x=(Math.random()-.5)*tw*.9, z=s*(td/2-.3-Math.random()*.35); rain.push([[x,.55+th+.1,z],[x,.6,z]]); }
  const rainF=v.stream(TW,rain,70,{w:.035,len:.45,jit:.04,bend:0});
  const air=[]; for(let i=0;i<10;i++){ const s=i%2?1:-1, x=(Math.random()-.5)*tw*.8, y=.9+Math.random()*(th*.7); air.push([[x,y,s*(td/2+1.2)],[x,y,s*(td/2-.2)],[x*.6,y+.2,s*.4],[x*.3,.55+th+.4,0],[x*.3,.55+th+1.4,0]]); }
  const airF=v.stream(TW,air,60,{w:.09,len:.5,jit:.15,bend:.5});
  const plume=v.puff(TW,46,{life:4.6,s0:.7,s1:2.6,op:.075,col:0xe8f0fa,drift:.18,src:q=>{ const a=Math.random()*Math.PI*2, rr=Math.random()*.8; q.p.set(Math.cos(a)*rr,.55+th+1.3,Math.sin(a)*rr); q.v.set((Math.random()-.5)*.15,.7+Math.random()*.3,(Math.random()-.5)*.15); }});
  return {TW,twFan,rainF,airF,plume,basin}; }
function walkinUnit(v,sc,x,z){ const MT=mats();
  const WK=grp(sc,x,0,z); add(WK,box(2.4,2.0,1.7,MT.white),0,1.0,0); add(WK,box(.8,1.6,.06,MT.galv),.5,.85,.88); frameLines(WK,2.4,2.0,1.7,0x8b98a8,.6,0,1.0,0);
  add(WK,box(1.0,.5,.7,MT.galv),-.4,2.25,0); const wkf=prop(WK,.24,4,MT.galvDark); wkf.position.set(-.4,2.52,0);
  const wscr=screen(WK,.5,.24,256,-.5,1.45,.86);
  return {WK,wkf,wscr}; }
/* walk-in freezer, cook line reach-in and bar cooler in a row (12/10).
   Readings come from plView().boxes (plant-boxes.js); tap one for its sheet. */
function coldBoxUnits(v,sc,x0,z){ const MT=mats();
  const glassM=()=>new THREE.MeshStandardMaterial({color:0xbfe6ff,metalness:.2,roughness:.08,transparent:true,opacity:.55,emissive:0x7fc4ff,emissiveIntensity:.35});
  add(sc,box(5.8,.1,2.0,MT.concrete),x0+2.1,-.03,z);
  // walk-in freezer
  const FZ=grp(sc,x0,0,z); add(FZ,box(1.6,1.7,1.3,MT.white),0,.85,0); add(FZ,box(.6,1.3,.05,MT.galv),.35,.75,.66); frameLines(FZ,1.6,1.7,1.3,0x9fc0e6,.7,0,.85,0);
  add(FZ,box(.7,.32,.5,MT.galv),-.35,1.86,0); const fzf=prop(FZ,.17,4,MT.galvDark); fzf.position.set(-.35,2.04,0);
  const fzs=screen(FZ,.46,.22,256,-.38,1.22,.66);
  // cook line reach-in
  const RI=grp(sc,x0+2.0,0,z); add(RI,box(.92,1.9,.74,MT.steel),0,.95,0); const rg=glassM();
  [-.215,.215].forEach(x=>{ add(RI,box(.4,1.45,.03,rg),x,.9,.38); [.45,.85,1.25].forEach((y,j)=>add(RI,box(.3,.12,.2,new THREE.MeshStandardMaterial({color:[0xe0663a,0x2f9a63,0xe9a23b][j],roughness:.6})),x,y+.08,.18)); });
  const ris=screen(RI,.42,.16,256,0,1.79,.375);
  // bar cooler with bottles on the counter
  const BC=grp(sc,x0+3.8,0,z); add(BC,box(1.5,.08,.72,MT.wood),0,.94,0); add(BC,box(1.42,.9,.64,MT.dark),0,.45,0); const bg=glassM();
  [-.46,0,.46].forEach(x=>add(BC,box(.4,.58,.03,bg),x,.38,.33));
  [[-.55,0x2f9a63],[-.4,0xa86b1a],[-.25,0x3d8fd6],[.35,0xc94a35],[.5,0x2f9a63]].forEach(([x,c])=>{ const m=new THREE.MeshStandardMaterial({color:c,metalness:.2,roughness:.15,transparent:true,opacity:.85});
    add(BC,cyl(.045,.045,.26,m,'y',10),x,1.11,-.1); add(BC,cyl(.016,.016,.12,m,'y',8),x,1.3,-.1); });
  const bcs=screen(BC,.42,.14,256,0,.8,.33);
  const G={frz:FZ,reach:RI,bar:BC}, S={frz:fzs,reach:ris,bar:bcs};
  Object.entries(G).forEach(([k,o])=>v.tap(o,()=>typeof plBoxSheet==='function'&&plBoxSheet(k)));
  const L={frz:v.label('',[x0,2.5,z],'sm'),reach:v.label('',[x0+2.0,2.3,z],'sm'),bar:v.label('',[x0+3.8,1.8,z],'sm')};
  const f1=n=>n==null||isNaN(n)?'--':(+n).toFixed(1);
  return {update(V,dt){
    fzf.rotation.y+=dt*12;
    (V&&V.boxes||[]).forEach(b=>{
      const col=b.state==='bad'?'#ff6b5a':b.state==='warn'?'#ffc53d':b.temp==null?'#7f97b5':'#7fd8ff', sc2=S[b.k];
      if(sc2) sc2.draw(f1(b.temp)+b.state,(g,w,h)=>{ g.fillStyle='#071226'; g.fillRect(0,0,w,h); g.font='800 '+Math.round(h*.6)+'px Figtree,system-ui'; g.textAlign='center'; g.textBaseline='middle'; g.fillStyle=col; g.fillText(f1(b.temp)+'°F',w/2,h/2+4); });
      if(L[b.k]){ v.setLabel(L[b.k],(b.short||b.name)+'<b>'+f1(b.temp)+'°</b>','sm '+(b.state==='bad'?'bad':'cold')); L[b.k].hide=b.temp==null; }
      const gm=b.k==='reach'?rg:b.k==='bar'?bg:null; if(gm){ gm.emissive.set(b.state==='bad'?0xff6b5a:0x7fc4ff); gm.emissiveIntensity=b.temp==null?.05:.35; }
    });
  }};
}
function phxUnit(v,sc,x,z){ const MT=mats();
  const PX=grp(sc,x,0,z);
  add(PX,box(.22,1.6,1.0,MT.york),-.75,.9,0); add(PX,box(.18,1.5,.95,MT.york),.55,.88,0); add(PX,box(.15,1.7,.15,MT.yorkDark),1.15,.85,0);
  add(PX,box(2.0,.12,.12,MT.steel),.2,1.72,0); add(PX,box(2.0,.1,.1,MT.steel),.2,.12,0);
  const plates=[]; for(let i=0;i<22;i++){ const m=new THREE.MeshStandardMaterial({color:i%2?0xc9d3de:0xa9b6c4,metalness:.8,roughness:.3,emissive:i%2?0x2f8c94:0x3d8fd6,emissiveIntensity:0}); plates.push(m); add(PX,box(.045,1.4,.9,m),-.58+i*.05,.88,0); }
  [[.75,.38],[.75,-.38],[.08,.38],[.08,-.38]].forEach(([y,z])=>add(PX,cyl(.025,.025,1.6,MT.steel,'x',8),-.1,.88+(y>.5?.72:-.72)*(y>.5?1:1)+(0),z));
  [[.4,.3],[1.4,.3],[.4,-.3],[1.4,-.3]].forEach(([y,z])=>{ add(PX,cyl(.09,.09,.3,MT.steel,'x',16),-.95,y,z); });
  return {PX,plates}; }
function clubhouseUnit(v,sc,x,z){ const MT=mats();
  const BL=grp(sc,x,0,z), bw=5.0, bh=2.8, bd=4.0;
  add(BL,box(bw,bh,bd,MT.stone),0,bh/2,0); add(BL,box(bw+.2,.18,bd+.2,MT.cream),0,bh+.05,0); add(BL,box(bw+.1,.25,bd+.1,MT.cream),0,.12,0);
  const rr=(bw/2+.35)/Math.SQRT1_2, roof=add(BL,new THREE.Mesh(new THREE.ConeGeometry(rr,1.4,4),MT.roof),0,bh+.85,0); roof.rotation.y=Math.PI/4; roof.scale.z=(bd/2+.35)/(bw/2+.35);
  [-1.3,1.4].forEach(x=>{ add(BL,box(.35,1.1,.35,MT.brick),x,bh+1.0,-.4); add(BL,box(.42,.08,.42,MT.concrete),x,bh+1.58,-.4); });
  const pz=bd/2+.75; add(BL,box(2.6,.14,1.5,MT.cream),0,.07,bd/2+.75);
  [-1.05,-.38,.38,1.05].forEach(x=>{ add(BL,cyl(.1,.12,bh-.45,MT.white,'y',16),x,(bh-.45)/2+.14,pz+.45); add(BL,box(.28,.08,.28,MT.white),x,bh-.27,pz+.45); });
  add(BL,box(2.7,.28,1.6,MT.white),0,bh-.1,bd/2+.75);
  const ped=new THREE.Shape(); ped.moveTo(-1.4,0); ped.lineTo(1.4,0); ped.lineTo(0,.7); ped.lineTo(-1.4,0);
  const pm=add(BL,new THREE.Mesh(new THREE.ExtrudeGeometry(ped,{depth:1.6,bevelEnabled:false}),MT.white),0,bh+.04,bd/2-.05);
  const winMat=new THREE.MeshBasicMaterial({color:0xffd58a,toneMapped:false,transparent:true,opacity:.35});
  const winGl=[];
  [[-2.0,-1.45,1.45,2.0],[-2.0,-1.45,1.45,2.0]].forEach((xs,row)=>xs.forEach(x=>{ const y=.85+row*1.1;
    add(BL,box(.5,.66,.04,MT.white),x,y,bd/2+.01); add(BL,box(.42,.58,.02,winMat),x,y,bd/2+.035); [-1,1].forEach(s=>add(BL,box(.14,.66,.03,MT.green),x+s*.33,y,bd/2+.02));
    if(row) winGl.push(glow(BL,0x000000,.9,x,y,bd/2+.1)); }));
  add(BL,box(.7,1.4,.05,MT.wood),0,.85,bd/2+.02); add(BL,box(.6,.24,.06,winMat),0,1.7,bd/2+.03);
  [-1,1].forEach(s=>{ for(let i=0;i<3;i++){ add(BL,box(.04,.55,.5,MT.white),s*(bw/2+.01),.85+(i%2)*1.1,-1.2+i*1.1); add(BL,box(.02,.48,.42,winMat),s*(bw/2+.03),.85+(i%2)*1.1,-1.2+i*1.1); } });
  return {BL,winMat,winGl}; }

/* ----- Commons Raypak on the plant scenes (12/14): its own loop in the Commons
   Mech 101, drawn beside the central plant so it can be found and tapped.
   Boiler (VERSA), Taco boiler pump, supply and return to a small Commons
   building. Reads blr.commons through blrVals(). */
function raypakPlantUnit(v,sc,x,z,go){ const MT=mats();
  const G=grp(sc,x,0,z);
  add(G,box(7.4,.1,2.6,MT.concrete),1.6,-.02,0);
  const B=boilerUnit(v,G,{x:-1.2,z:0,w:1.0,h:1.4,d:.9,flueH:1.0});
  const pp=pump(G,{col:MT.green}); pp.g.position.set(.7,0,.55); pp.g.scale.setScalar(.6);
  // Commons building
  const cb=grp(G,4.6,0,0); add(cb,box(2.0,1.6,1.8,MT.stone),0,.8,0); add(cb,box(2.15,.12,1.95,MT.cream),0,1.62,0);
  const rf=add(cb,new THREE.Mesh(new THREE.ConeGeometry(1.55,.8,4),MT.roof),0,2.08,0); rf.rotation.y=Math.PI/4; rf.scale.z=.92;
  const wm=new THREE.MeshBasicMaterial({color:0xffd58a,toneMapped:false,transparent:true,opacity:.3});
  [-.55,0,.55].forEach(xx=>{ add(cb,box(.34,.46,.03,MT.white),xx,.95,.91); add(cb,box(.28,.4,.02,wm),xx,.95,.925); });
  const sup=pipeRun(G,[[-1.2,1.52,-.2],[-1.2,1.9,-.2],[3.6,1.9,-.2],[3.6,1.2,-.2]],.07,0xe2603a);
  const ret=pipeRun(G,[[3.6,.5,.55],[1.32,.5,.55]],.07,0xc98a6a);
  const dis=pipeRun(G,[[.35,.92,.58],[.35,1.1,.58],[-.4,1.1,.58],[-.4,.45,.58],[-.4,.45,0],[-.7,.45,0]],.07,0xc98a6a,{noFlange:true});
  const st=p=>v.water([p]);
  const Fs=st(sup), Fr=st(ret), Fd=st(dis);
  const lab=v.label('',[-1.2,2.75,.4],'sm',go,G), lb=v.label('',[4.6,2.5,.4],'sm',go,G);
  [B.g,pp.g,cb].forEach(o=>v.tap(o,go));
  const tmp=new THREE.Color();
  return {G,update(dt,t){
    const r=typeof blrVals==='function'?blrVals('blr.commons'):null; if(!r||!r.found){ lab.hide=true; lb.hide=true; B.set(0,false,'RAYPAK',t); return; }
    lab.hide=false; lb.hide=false;
    const x=r.v||{}, live=!r.stale, fire=num(x.fire), err=num(x.err), flow=num(x.flow), lock=err!=null&&err>=1&&!(fire>2);
    const pon=live&&(num(x.pump)!=null?num(x.pump)>=1:flow!=null?flow>1:fire>2), wf=pon&&!(flow!=null&&flow<=.5);
    B.set(live?fire:0,lock,lock?'ERR '+Math.round(err):live?'RAYPAK':'NOT LIVE',t);
    const hot=num(x.blr_hws)!=null?num(x.blr_hws):num(x.sys_supply), cold=num(x.blr_hwr)!=null?num(x.blr_hwr):num(x.bldg_return);
    const sp=flow!=null&&flow>.5?clamp(flow/8,1,3.4):2;
    [[sup,Fs,num(x.sys_supply)!=null?num(x.sys_supply):hot],[ret,Fr,num(x.bldg_return)!=null?num(x.bldg_return):cold],[dis,Fd,cold]].forEach(([p,f,tt])=>{ p.set(tcol(tt,tmp),wf); f.on=wf; f.speed=sp; f.color=(a,b,u,c)=>tcol(tt,c); });
    pp.spin.rotation.x+=pon?dt*30:0; pp.led.set(pon&&!wf?0xff5a47:0x4ee08f,pon);
    const bt=num(x.bldg_supply)!=null?num(x.bldg_supply):num(x.sys_supply); wm.opacity=bt==null?.2:clamp((bt-70)/90,.15,.8);
    v.setLabel(lab,'Commons Raypak<b>'+(lock?'ERROR '+Math.round(err):!live?'NOT LIVE':fire>2?'FIRING '+Math.round(fire)+'%':'IDLE')+'</b>'+f1(num(x.sys_supply))+'°'+(x.sys_sp!=null?' / '+f0(num(x.sys_sp))+'°':'')+(flow!=null?' · '+f1(flow)+' gpm':''),'sm '+(lock?'bad':fire>2?'hot':''));
    v.setLabel(lb,'Commons<b>'+f1(num(x.bldg_supply)!=null?num(x.bldg_supply):num(x.sys_supply))+'° / '+f1(num(x.bldg_return))+'°</b>to / from','sm hot');
  }};
}

/* ----- central plant ----- */
function mountPlant(host){
  const v=new View(host,{key:'plant',big:true,state:S.plant,az:-.36,el:.6,fov:30,fps:HQ?60:40,margin:.98});
  const MT=mats(), sc=v.root;
  // grounds
  const gr=add(sc,new THREE.Mesh(new THREE.PlaneGeometry(36,20),MT.grass),1.5,-.06,0); gr.rotation.x=-Math.PI/2; gr.userData.nofit=true;
  add(sc,box(14.2,.12,7.8,MT.floor),1.4,-.06,-.4);
  add(sc,box(5.6,.2,4.8,MT.concrete),-9.6,-.02,-1.0);
  add(sc,box(14.2,1.5,.22,MT.block),1.4,.75,-4.3); add(sc,box(.22,1.5,7.8,MT.block),-5.7,.75,-.4); add(sc,box(.22,1.5,7.8,MT.block),8.5,.75,-.4);
  add(sc,box(14.4,.08,.3,MT.concrete),1.4,1.54,-4.3); add(sc,box(.3,.08,7.8,MT.concrete),-5.7,1.54,-.4); add(sc,box(.3,.08,7.8,MT.concrete),8.5,1.54,-.4);
  // ---- York YK chiller ----
  const {CH,evapM,condM,mot,bub,drops,chLed,beacon,bglow,ov,refr}=chillerUnit(v,sc,0,-1.2);
  // ---- cooling tower (crossflow) ----
  const {TW,twFan,rainF,airF,plume,basin}=towerUnit(v,sc,-9.6,-1.0);
  // ---- walk-in (outside, front left) ----
  const {WK,wkf,wscr}=walkinUnit(v,sc,-9.0,3.2);
  // ---- walk-in freezer, cook line reach-in, bar cooler (front row) ----
  const CB=coldBoxUnits(v,sc,-10.2,6.0);
  // ---- pumps ----
  const cwp=pump(sc,{col:new THREE.MeshStandardMaterial({color:0x2f8c94,metalness:.4,roughness:.4})}); cwp.g.position.set(-3.6,0,1.9);
  const chp=pump(sc,{col:new THREE.MeshStandardMaterial({color:0x2f6fb0,metalness:.4,roughness:.4})}); chp.g.position.set(3.8,0,2.3);
  const hwp=pump(sc,{col:new THREE.MeshStandardMaterial({color:0xc0552f,metalness:.4,roughness:.4})}); hwp.g.position.set(5.4,0,.7);
  // ---- PHX-1 ----
  const {PX,plates}=phxUnit(v,sc,-3.3,-3.4);
  // ---- boilers ----
  const B1=boilerUnit(v,sc,{x:5.2,z:-3.3,flueH:1.6}), B2=boilerUnit(v,sc,{x:6.8,z:-3.3,flueH:1.6});
  const xt=grp(sc,7.9,0,-1.3); add(xt,cyl(.28,.28,.9,new THREE.MeshStandardMaterial({color:0x2d6fb5,metalness:.4,roughness:.4}),'y',24),0,.6,0); [-1,1].forEach(s=>add(xt,sph(.28,MT.paint,1,.4,1),0,.6+s*.45,0));
  // ---- clubhouse ----
  const {BL,winMat,winGl}=clubhouseUnit(v,sc,13.2,0);
  const RPK=raypakPlantUnit(v,sc,-2.5,6.4,()=>typeof plMapTap==='function'?plMapTap('rpk'):null);
  // trees around the clubhouse
  [[10.0,3.6,1.0],[16.4,3.0,1.15],[16.6,-2.6,1.25],[10.2,-3.4,.9],[-12.6,3.6,1.0],[-13.0,-3.2,1.2]].forEach(([x,z,s])=>{ const t=grp(sc,x,0,z); add(t,cyl(.1*s,.14*s,1.0*s,MT.wood,'y',8),0,.5*s,0);
    [[0,1.25,1.0],[0,1.85,.78],[0,2.35,.5]].forEach(([a,b,c])=>add(t,new THREE.Mesh(new THREE.ConeGeometry(c*s,1.0*s,10),new THREE.MeshStandardMaterial({color:0x2f5a34,roughness:.9})),a,b*s,0)); });
  // ---- piping ----
  const svc={cw:0x2fb0a8,cwr:0xd08a55,chs:0x3d8fd6,chr:0x7fb2e6,hws:0xe2603a,hwr:0xc98a6a,px:0x7fd8a6};
  const P={
    cws:pipeRun(sc,[[-8.0,.35,-2.6],[-5.0,.35,-2.6],[-5.0,.35,1.9],[-4.62,.62,1.9]],.14,svc.cw),
    cws2:pipeRun(sc,[[-4.18,1.3,1.95],[-4.18,1.7,1.95],[-4.18,1.7,-.2],[-3.0,1.7,-.2],[-3.0,.62,-.2],[-3.0,.62,-1.95],[-2.25,.62,-1.95]],.14,svc.cw),
    cwr:pipeRun(sc,[[-2.25,1.02,-1.95],[-2.6,1.02,-1.95],[-2.6,2.7,-1.95],[-7.4,2.7,-1.95],[-7.4,2.7,-2.55],[-8.5,4.15,-2.55]],.14,svc.cwr,{hang:3.2}),
    chs:pipeRun(sc,[[2.25,.55,-.7],[2.7,.55,-.7],[2.7,.62,2.3],[3.18,.62,2.3]],.14,svc.chs),
    chs2:pipeRun(sc,[[3.22,1.3,2.35],[3.22,2.2,2.35],[8.5,2.2,2.35],[10.4,2.2,1.6],[10.7,2.2,1.6]],.14,svc.chs,{hang:3.0}),
    chr:pipeRun(sc,[[10.7,2.6,-1.6],[3.0,2.6,-1.6],[3.0,1.02,-1.6],[3.0,1.02,-.7],[2.25,1.02,-.7]],.14,svc.chr,{hang:3.2}),
    hws:pipeRun(sc,[[5.0,2.25,-3.5],[5.0,2.5,-3.5],[6.6,2.5,-3.5],[7.4,2.5,-3.5],[7.4,.62,-3.5],[7.4,.62,-.5],[4.1,.62,-.5],[4.1,.62,.7],[4.38,.62,.7]],.1,svc.hws),
    hws2:pipeRun(sc,[[4.82,1.3,.75],[4.82,1.85,.75],[10.7,1.85,.75]],.1,svc.hws),
    hwr:pipeRun(sc,[[10.7,1.2,-.9],[8.1,1.2,-.9],[8.1,.32,-.9],[8.1,.32,-2.55],[4.4,.32,-2.55]],.1,svc.hwr),
    px1:pipeRun(sc,[[-5.0,.35,-3.0],[-4.6,.35,-3.0],[-4.6,.4,-3.1],[-4.2,.4,-3.1]],.09,svc.px),
    px2:pipeRun(sc,[[-4.2,1.4,-3.7],[-2.0,1.4,-3.7],[-2.0,2.6,-3.7],[3.0,2.6,-3.7],[3.0,2.6,-1.7]],.09,svc.px,{hang:3.2}),
    wk:pipeRun(sc,[[-5.0,.35,1.2],[-7.4,.35,1.2],[-7.4,.35,3.2],[-7.8,.35,3.2]],.07,svc.cw)
  };
  [[6.6,2.5,-3.5]].forEach(([x])=>pipeRun(sc,[[x,2.25,-3.5],[x,2.5,-3.5]],.1,svc.hws));
  [5.2,6.8].forEach(x=>pipeRun(sc,[[x,.32,-2.55],[x,.32,-2.85]],.1,svc.hwr,{noFlange:true}));
  // valves: isolation butterflies with handwheels, motorized on PHX-1 and tower bypass
  const VV=v.tick.bind(v);
  const vS=[VV(valveOn(sc,P.cws,.85,'bfly')),VV(valveOn(sc,P.cws2,.12,'bfly')),VV(valveOn(sc,P.cwr,.12,'bfly')),VV(valveOn(sc,P.chs,.85,'bfly')),VV(valveOn(sc,P.chs2,.08,'bfly')),VV(valveOn(sc,P.chr,.92,'bfly')),VV(valveOn(sc,P.hws2,.12,'bfly')),VV(valveOn(sc,P.hwr,.5,'bfly'))];
  const vPx1=VV(valveOn(sc,P.px1,.45,'bfly',{act:'elec',init:0})), vPx2=VV(valveOn(sc,P.px2,.08,'bfly',{act:'elec',init:0}));
  const vWk=VV(valveOn(sc,P.wk,.5,'globe'));
  // flows
  const F={}; Object.entries(P).forEach(([k,p])=>{ F[k]=v.water([p]); });
  // labels
  const LB=(html,pos,cls)=>v.label(html,pos,cls);
  const L={ch:LB('',[0,3.0,-.6]),tw:LB('',[-9.6,5.0,-1.0]),cwp:LB('',[-3.6,1.7,1.9],'sm'),chp:LB('',[4.2,1.4,2.5],'sm'),hwp:LB('',[5.6,1.4,.9],'sm'),
    px:LB('',[-3.0,2.0,-3.4],'sm'),b1:LB('',[5.2,4.0,-3.3],'sm'),b2:LB('',[6.8,4.0,-3.3],'sm'),bl:LB('',[13.2,4.6,0]),walk:LB('',[-9.0,3.1,3.2],'sm'),
    oa:LB('',[-1.8,4.4,-4.3],'sm'),chs:LB('',[9.4,2.5,2.35],'sm cold'),cw:LB('',[-6.4,3.05,-1.95],'sm')};
  const tap=(obj,k)=>v.tap(obj,()=>typeof plxOpen==='function'?plxOpen(k):null);
  tap(CH,'chiller'); tap(TW,'tower'); tap(WK,'walk'); tap(PX,'phx'); tap(BL,'bld'); tap(B1.g,'boil'); tap(B2.g,'boil'); tap(cwp.g,'cwp'); tap(chp.g,'chp'); tap(hwp.g,'hwp');
  v.finish();
  const tmp=new THREE.Color(); let spCh=0, spTw=0;
  v.update=(V,dt,t)=>{
    const run=!!V.run, fault=!!V.fault, cw=!!V.cwp, chwOn=!!V.chwp, chw=chwOn&&(V.flow==null||V.flow>50), hz=V.hz||0, hwOn=V.hwp!=null?!!V.hwp:false, hwFlow=hwOn&&!(V.hwFlow!=null&&V.hwFlow<5);
    const fla=V.fla==null?(run?60:0):V.fla, k=clamp(fla/100,0,1);
    spCh+=((run&&!fault?1:0)-spCh)*(dt?Math.min(1,dt*.6):1);
    // chiller
    evapM.emissiveIntensity=run?.2+.5*k:0; condM.emissiveIntensity=run?.15+.4*k:0; mot.material.emissiveIntensity=spCh*(.18+Math.sin(t*5)*.05);
    bub.on=run&&!fault; drops.on=run&&!fault; refr(run&&!fault,k,dt);
    chLed.set(fault?0xff5a47:run?0x4ee08f:0x8592a3,true);
    beacon.material.color.set(fault&&Math.sin(t*8)>0?0xff3b2a:0x4a1410); bglow.material.color.set(fault&&Math.sin(t*8)>0?0xff3b2a:0x000000);
    ov.draw((fault?'F':run?'R':'S')+f1(V.lchw)+f0(fla),(g,w,h)=>lcd(g,w,h,[fault?['SAFETY SHUTDOWN','#ff8a7a']:run?'SYSTEM RUN':'SYSTEM STOP','LCHW  '+f1(V.lchw)+' F','CHWR  '+f1(V.chwr)+' F','MOTOR '+(run?Math.round(fla):0)+' %FLA']));
    v.setLabel(L.ch,'York YK chiller · '+(fault?'TRIPPED':run?'RUNNING':'OFF')+'<b>'+f1(V.lchw)+'° leaving</b>'+(run&&V.fla!=null?Math.round(V.fla)+'% FLA':''),fault?'bad':run?'ok':'');
    // tower
    spTw+=((hz>1?hz/60:0)-spTw)*(dt?Math.min(1,dt*.6):1);
    twFan.rotation.y+=dt*spTw*14; rainF.on=cw; rainF.speed=4; rainF.color=(a,b,u,c)=>tcol(V.lcwt!=null?V.lcwt-(V.lcwt-(V.ecwt||V.lcwt))*u:null,c).lerp(tmp.set(0xffffff),.25);
    airF.on=spTw>.05; airF.speed=1+3*spTw; airF.color=(a,b,u,c)=>tcol(V.oaDb,c).lerp(tmp.set(0xe8f0fa),u);
    plume.on=cw&&spTw>.05; basin.material.emissiveIntensity=.35+.15*Math.sin(t*1.6);
    v.setLabel(L.tw,'Cooling tower<b>'+f1(V.ecwt)+'° to chiller</b>'+(hz>1?Math.round(hz)+' Hz':'fan off')+(V.oaWb!=null?' · WB '+f0(V.oaWb)+'°':''),'cold');
    // pumps
    [[cwp,cw,L.cwp,'CW pump',0x4ee08f],[chp,chwOn,L.chp,'CHW pump',0x4ee08f],[hwp,hwOn,L.hwp,'HW pump',0x4ee08f]].forEach(([p,on,l,n,c])=>{ p.spin.rotation.x+=on?dt*30:0; p.led.set(c,on); v.setLabel(l,n+'<b>'+(on?'ON':'OFF')+'</b>','sm '+(on?'ok':'')); });
    // PHX-1
    plates.forEach((m,i)=>m.emissiveIntensity=V.phx?.25+.2*Math.sin(t*2+i*.4):0); vPx1.set(V.phx?100:0); vPx2.set(V.phx?100:0);
    v.setLabel(L.px,'PHX-1<b>'+(V.phx?'FREE COOLING':'OFF')+'</b>','sm '+(V.phx?'ok':''));
    // boilers
    B1.set(V.b1,PLMODE==='demo'?V.bLock:V.bLock1,'B-1',t); B2.set(V.b2,PLMODE==='demo'?V.bLock&&(V.b2||0)>0:V.bLock2,'B-2',t);
    const bl=(f,lk)=>lk?'LOCKOUT':f!=null&&f>2?Math.round(f)+'%':'IDLE';
    v.setLabel(L.b1,'B-1<b>'+bl(V.b1,PLMODE==='demo'?V.bLock:V.bLock1)+'</b>','sm '+((V.b1||0)>2?'hot':'')); v.setLabel(L.b2,'B-2<b>'+bl(V.b2,V.bLock2)+'</b>','sm '+((V.b2||0)>2?'hot':''));
    // loops
    const set=(key,on,tt,sp)=>{ const p=P[key], f=F[key]; p.set(tcol(tt,tmp),on); f.on=on; f.speed=sp; f.color=(a,b,u,c)=>tcol(tt,c); };
    set('cws',cw,V.ecwt,3); set('cws2',cw,V.ecwt,3); set('cwr',cw,V.lcwt,3); set('wk',cw,V.ecwt,1.4);
    const chSp=clamp((V.flow||400)/130,1.2,5); set('chs',chw,V.chws!=null?V.chws:V.lchw,chSp); set('chs2',chw,V.chws!=null?V.chws:V.lchw,chSp); set('chr',chw,V.chwr,chSp);
    set('hws',hwFlow,V.hws,2.4); set('hws2',hwFlow,V.hws,2.4); set('hwr',hwFlow,V.hwr,2.4);
    set('px1',!!V.phx,V.ecwt,1.8); set('px2',!!V.phx,V.phxOut,1.8);
    vS.forEach(x=>x.set(100)); vWk.set(cw?60:0); vWk.led.set(0x5fb4ff,cw);
    v.setLabel(L.chs,'Chilled water<b>'+f1(V.chws!=null?V.chws:V.lchw)+'° / '+f1(V.chwr)+'°</b>'+(V.flow!=null?Math.round(V.flow)+' gpm':'supply / return'),'sm cold');
    v.setLabel(L.cw,'Condenser water<b>'+f1(V.ecwt)+'° / '+f1(V.lcwt)+'°</b>in / out','sm');
    // walk-in
    wkf.rotation.y+=dt*(cw?14:0); const wt=V.walk;
    wscr.draw(f1(wt),(g,w,h)=>{ g.fillStyle='#071226'; g.fillRect(0,0,w,h); g.font='800 '+Math.round(h*.6)+'px Figtree,system-ui'; g.textAlign='center'; g.textBaseline='middle'; g.fillStyle=wt>41?'#ff6b5a':'#7fd8ff'; g.fillText(f1(wt)+'°F',w/2,h/2+4); });
    v.setLabel(L.walk,'Walk-in<b>'+f1(wt)+'°</b>','sm '+(wt>41?'bad':'cold')); L.walk.hide=wt==null;
    CB.update(V,dt);
    // clubhouse, time of day
    const h=V.hour==null?12:V.hour, night=h<6||h>=19.5?1:h<7.5?(7.5-h)/1.5:h>18?(h-18)/1.5:0;
    winMat.opacity=.3+.65*night; winMat.color.set(V.chws>50?0xffb070:0xffd58a); winGl.forEach(g=>g.material.color.setRGB(.5*night,.36*night,.15*night));
    v.rig.hemi.intensity=.5-.18*night; v.rig.key.intensity=1.55-.7*night;
    v.setLabel(L.bl,'Clubhouse<b>'+f1(V.chws!=null?V.chws:V.lchw)+'° CHW · '+f0(V.hws)+'° HW</b>'+(V.hwFlow!=null?'heating '+Math.round(V.hwFlow)+' gpm':''),'');
    v.setLabel(L.oa,'Outside<b>'+f0(V.oaDb)+'°</b>wet bulb '+f0(V.oaWb)+'°','sm');
    RPK.update(dt,t);
  };
  return v;
}


/* ----- plant map (12/5): the Plant > Overview centerpiece -----
   The same equipment models as the full drawing, laid out like a schematic so
   it reads at a glance: tower, CW pump, chiller, CHW pump and clubhouse in one
   line, PHX-1 behind the chiller, walk-in by the tower, and the heating line
   (boilers, HW pump) in front. Straight pipe runs with glowing water colored
   by its real temperature, moving at real flow. Wide screens see it from the
   front; tall phone screens turn it so the plant runs top to bottom. */
function mountPmap(host){
  const v=new View(host,{key:'pmap',big:true,state:S.plant,az:-.14,el:.8,fov:28,fps:HQ?60:40,margin:1.0});
  const MT=mats(), sc=v.root;
  const gr=add(sc,new THREE.Mesh(new THREE.PlaneGeometry(40,32),MT.grass),.5,-.07,3.5); gr.rotation.x=-Math.PI/2; nofit(gr);
  nofit(add(sc,box(16.0,.12,11.6,MT.floor),.3,-.06,1.4));
  add(sc,box(5.0,.2,5.0,MT.concrete),-11,-.02,-1.2);
  add(sc,box(16.0,1.1,.22,MT.block),.3,.55,-4.4); add(sc,box(16.2,.08,.3,MT.concrete),.3,1.14,-4.4);
  // equipment
  const {CH,evapM,condM,mot,bub,drops,chLed,beacon,bglow,ov,refr}=chillerUnit(v,sc,0,-1.2);
  const {TW,twFan,rainF,airF,plume,basin}=towerUnit(v,sc,-11,-1.2);
  const {WK,wkf,wscr}=walkinUnit(v,sc,-11,5.2);
  const {PX,plates}=phxUnit(v,sc,-4.9,-3.7);
  const {BL,winMat,winGl}=clubhouseUnit(v,sc,12.5,1.8);
  const pm=c=>new THREE.MeshStandardMaterial({color:c,metalness:.4,roughness:.4});
  const cwp=pump(sc,{col:pm(0x2f8c94)}); cwp.g.position.set(-4.6,0,1.6);
  const chp=pump(sc,{col:pm(0x2f6fb0)}); chp.g.position.set(5.0,0,1.6);
  const hwp=pump(sc,{col:pm(0xc0552f)}); hwp.g.position.set(2.6,0,5.0);
  const B1=boilerUnit(v,sc,{x:-2.2,z:5.8,flueH:1.3}), B2=boilerUnit(v,sc,{x:-.6,z:5.8,flueH:1.3});
  const RPK=raypakPlantUnit(v,sc,-4.4,9.2,()=>typeof plMapTap==='function'&&plMapTap('rpk'));
  [[9.0,-2.6,1.0],[16.4,-1.4,1.2],[16.0,5.4,1.1],[-14.2,2.4,1.1],[-14.0,-3.6,1.25],[8.4,7.4,.9]].forEach(([x,z,k])=>{ const t=nofit(grp(sc,x,0,z)); add(t,cyl(.1*k,.14*k,1.0*k,MT.wood,'y',8),0,.5*k,0);
    [[1.25,1.0],[1.85,.78],[2.35,.5]].forEach(([b,c])=>add(t,new THREE.Mesh(new THREE.ConeGeometry(c*k,1.0*k,10),new THREE.MeshStandardMaterial({color:0x2f5a34,roughness:.9})),0,b*k,0)); });
  // piping
  const svc={cw:0x2fb0a8,cwr:0xd08a55,chs:0x3d8fd6,chr:0x7fb2e6,hws:0xe2603a,hwr:0xc98a6a,px:0x7fd8a6};
  const P={
    cws:pipeRun(sc,[[-9.45,.35,-.2],[-7,.35,-.2],[-7,.35,1.6],[-5.62,.62,1.6]],.14,svc.cw),
    cws2:pipeRun(sc,[[-5.18,1.3,1.65],[-5.18,1.7,1.65],[-3.2,1.7,1.65],[-3.2,1.7,-1.95],[-3.2,.62,-1.95],[-2.25,.62,-1.95]],.14,svc.cw),
    cwr:pipeRun(sc,[[-2.25,1.02,-1.95],[-2.7,1.02,-1.95],[-2.7,2.8,-1.95],[-8.6,2.8,-1.95],[-8.6,2.8,-2.55],[-9.9,4.15,-2.55]],.14,svc.cwr,{hang:3.4}),
    wk:pipeRun(sc,[[-7,.35,1.6],[-7,.35,5.2],[-9.75,.35,5.2]],.07,svc.cw),
    px1:pipeRun(sc,[[-7,.35,-.2],[-7,.35,-3.4],[-5.85,.4,-3.4]],.09,svc.px),
    px2:pipeRun(sc,[[-3.75,1.4,-3.7],[-3.0,1.4,-3.7],[-3.0,3.0,-3.7],[3.3,3.0,-3.7],[3.3,3.0,.4],[3.3,2.75,.4]],.09,svc.px,{hang:3.4}),
    chs:pipeRun(sc,[[2.25,.55,-.7],[2.9,.55,-.7],[2.9,.62,1.6],[3.98,.62,1.6]],.14,svc.chs),
    chs2:pipeRun(sc,[[4.42,1.3,1.65],[4.42,2.2,1.65],[9.95,2.2,1.65]],.14,svc.chs,{hang:3.0}),
    chr:pipeRun(sc,[[9.95,2.6,.4],[3.3,2.6,.4],[3.3,1.02,.4],[3.3,1.02,-.7],[2.25,1.02,-.7]],.14,svc.chr,{hang:3.4}),
    hws:pipeRun(sc,[[-2.4,2.0,5.6],[-2.4,2.4,5.6],[.6,2.4,5.6],[.6,.62,5.6],[.6,.62,5.0],[1.58,.62,5.0]],.1,svc.hws),
    hws2:pipeRun(sc,[[2.02,1.3,5.05],[2.02,1.85,5.05],[8.6,1.85,5.05],[8.6,1.85,3.2],[9.95,1.85,3.2]],.1,svc.hws),
    hwr:pipeRun(sc,[[9.95,1.2,2.6],[8.2,1.2,2.6],[8.2,1.2,4.2],[4.2,1.2,4.2],[4.2,.32,4.2],[-2.2,.32,4.2]],.1,svc.hwr)
  };
  pipeRun(sc,[[-.8,2.0,5.6],[-.8,2.4,5.6]],.1,svc.hws);
  [-2.2,-.6].forEach(x=>pipeRun(sc,[[x,.32,4.2],[x,.32,5.3]],.1,svc.hwr,{noFlange:true}));
  const VV=v.tick.bind(v);
  const vS=[VV(valveOn(sc,P.cws,.85,'bfly')),VV(valveOn(sc,P.cwr,.1,'bfly')),VV(valveOn(sc,P.chs,.85,'bfly')),VV(valveOn(sc,P.chr,.93,'bfly')),VV(valveOn(sc,P.hws2,.1,'bfly')),VV(valveOn(sc,P.hwr,.55,'bfly'))];
  const vPx1=VV(valveOn(sc,P.px1,.5,'bfly',{act:'elec',init:0})), vPx2=VV(valveOn(sc,P.px2,.1,'bfly',{act:'elec',init:0}));
  const vWk=VV(valveOn(sc,P.wk,.6,'globe'));
  const F={}; Object.entries(P).forEach(([k,p])=>{ F[k]=v.water([p]); });
  // labels: one per piece of equipment, one per loop
  const go=k=>()=>typeof plMapTap==='function'&&plMapTap(k);
  const L={tw:v.label('',[-11,5.4,-1.2],'',go('tower')),cw:v.label('',[-6.1,2.3,1.65],'sm'),ch:v.label('',[.6,3.3,-1.6],'',go('chiller')),
    chw:v.label('',[7.0,2.55,1.65],'sm cold'),bl:v.label('',[12.5,4.7,1.8],'',go('bld')),walk:v.label('',[-11,2.6,5.2],'sm',go('walk')),
    px:v.label('',[-5.4,2.3,-3.9],'sm',go('phx')),blr:v.label('',[-1.4,4.0,5.8],'',go('boil')),hw:v.label('',[5.6,2.2,5.05],'sm hot')};
  [[CH,'chiller'],[TW,'tower'],[WK,'walk'],[PX,'phx'],[BL,'bld'],[B1.g,'boil'],[B2.g,'boil']].forEach(([o,k])=>v.tap(o,go(k)));
  v.finish();
  // tall screens: turn the plant so it runs top (tower) to bottom (clubhouse)
  const fit0=v.fit.bind(v);
  v.fit=(w,h)=>{ const port=h>w*1.05; if(port!==v.port){ v.port=port; sc.rotation.y=port?-Math.PI/2:0; v.el=port?1.02:.8; v.az=port?.1:-.14; v.margin=port?.96:1.0; v.finish(); v.sz=w+'x'+h; } fit0(w,h); };
  const tmp=new THREE.Color(); let spCh=0, spTw=0, almT=-9, alm={};
  v.update=(V,dt,t)=>{
    if(t-almT>.5){ almT=t; alm={}; try{ (typeof plAlarms==='function'?plAlarms():[]).forEach(a=>{ const e=typeof PL_EQ!=='undefined'?PL_EQ[a.rule]:''; if(e) alm[e]=alm[e]==='bad'||a.level==='critical'?'bad':'warn'; }); }catch(e){} }
    const flag=(k,c)=>alm[k]?'bad':c;
    const run=!!V.run, fault=!!V.fault, cw=!!V.cwp, chwOn=!!V.chwp, chw=chwOn&&(V.flow==null||V.flow>50), hz=V.hz||0, hwOn=V.hwp!=null?!!V.hwp:(V.hwFlow!=null&&V.hwFlow>5), hwFlow=hwOn&&!(V.hwFlow!=null&&V.hwFlow<5);
    const fla=V.fla==null?(run?60:0):V.fla, k=clamp(fla/100,0,1);
    spCh+=((run&&!fault?1:0)-spCh)*(dt?Math.min(1,dt*.6):1);
    evapM.emissiveIntensity=run?.2+.5*k:0; condM.emissiveIntensity=run?.15+.4*k:0; mot.material.emissiveIntensity=spCh*(.18+Math.sin(t*5)*.05);
    bub.on=run&&!fault; drops.on=run&&!fault; refr(run&&!fault,k,dt); chLed.set(fault?0xff5a47:run?0x4ee08f:0x8592a3,true);
    beacon.material.color.set(fault&&Math.sin(t*8)>0?0xff3b2a:0x4a1410); bglow.material.color.set(fault&&Math.sin(t*8)>0?0xff3b2a:0x000000);
    ov.draw((fault?'F':run?'R':'S')+f1(V.lchw)+f0(fla),(g,w,h)=>lcd(g,w,h,[fault?['SAFETY SHUTDOWN','#ff8a7a']:run?'SYSTEM RUN':'SYSTEM STOP','LCHW  '+f1(V.lchw)+' F','CHWR  '+f1(V.chwr)+' F','MOTOR '+(run?Math.round(fla):0)+' %FLA']));
    const sp=typeof PLMODE!=='undefined'&&PLMODE==='demo'&&typeof PLSIM!=='undefined'&&PLSIM?PLSIM.sp:null;
    v.setLabel(L.ch,'York YK chiller · '+(fault?'TRIPPED':run?'RUNNING':'OFF')+'<b>'+f1(V.lchw)+'° leaving</b>'+(fault?String(V.fault).slice(0,34):(run?Math.round(fla)+'% FLA':'')+(sp!=null?(run?' · ':'')+'set '+f1(sp)+'°':'')),flag('chiller',fault?'bad':run?'ok':''));
    spTw+=((hz>1?hz/60:0)-spTw)*(dt?Math.min(1,dt*.6):1);
    twFan.rotation.y+=dt*spTw*14; rainF.on=cw; rainF.speed=4; rainF.color=(a,b,u,c)=>tcol(V.lcwt!=null?V.lcwt-(V.lcwt-(V.ecwt||V.lcwt))*u:null,c).lerp(tmp.set(0xffffff),.25);
    airF.on=spTw>.05; airF.speed=1+3*spTw; airF.color=(a,b,u,c)=>tcol(V.oaDb,c).lerp(tmp.set(0xe8f0fa),u);
    plume.on=cw&&spTw>.05; basin.material.emissiveIntensity=.35+.15*Math.sin(t*1.6);
    v.setLabel(L.tw,'Cooling tower<b>'+(hz>1?Math.round(hz)+' Hz':'Fan off')+'</b>'+(V.oaWb!=null?'wet bulb '+f0(V.oaWb)+'°':''),flag('tower','cold'));
    [[cwp,cw],[chp,chwOn],[hwp,hwOn]].forEach(([p,on])=>{ p.spin.rotation.x+=on?dt*30:0; p.led.set(0x4ee08f,on); });
    plates.forEach((m,i)=>m.emissiveIntensity=V.phx?.25+.2*Math.sin(t*2+i*.4):0); vPx1.set(V.phx?100:0); vPx2.set(V.phx?100:0);
    v.setLabel(L.px,'PHX-1 free cooling<b>'+(V.phx?'ON':'OFF')+'</b>',flag('phx',V.phx?'ok':''));
    const lk1=typeof PLMODE!=='undefined'&&PLMODE==='demo'?V.bLock:V.bLock1, lk2=typeof PLMODE!=='undefined'&&PLMODE==='demo'?V.bLock&&(V.b2||0)>0:V.bLock2;
    B1.set(V.b1,lk1,'B-1',t); B2.set(V.b2,lk2,'B-2',t);
    const bl=(f,lk)=>lk?'LOCKOUT':f!=null&&f>2?Math.round(f)+'%':'idle';
    v.setLabel(L.blr,'Boilers<b>B-1 '+bl(V.b1,lk1)+' · B-2 '+bl(V.b2,lk2)+'</b>',flag('boil',lk1||lk2?'bad':(V.b1||0)>2||(V.b2||0)>2?'hot':''));
    const set=(key,on,tt,s)=>{ const p=P[key], f=F[key]; p.set(tcol(tt,tmp),on); f.on=on; f.speed=s; f.color=(a,b,u,c)=>tcol(tt,c); };
    set('cws',cw,V.ecwt,3); set('cws2',cw,V.ecwt,3); set('cwr',cw,V.lcwt,3); set('wk',cw,V.ecwt,1.4);
    const chSp=clamp((V.flow||400)/130,1.2,5), chs=V.chws!=null?V.chws:V.lchw; set('chs',chw,chs,chSp); set('chs2',chw,chs,chSp); set('chr',chw,V.chwr,chSp);
    set('hws',hwFlow,V.hws,2.4); set('hws2',hwFlow,V.hws,2.4); set('hwr',hwFlow,V.hwr,2.4);
    set('px1',!!V.phx,V.ecwt,1.8); set('px2',!!V.phx,V.phxOut,1.8);
    vS.forEach(x=>x.set(100)); vWk.set(cw?60:0); vWk.led.set(0x5fb4ff,cw);
    v.setLabel(L.cw,'Condenser water<b>'+f1(V.ecwt)+'° / '+f1(V.lcwt)+'°</b>'+(cw?'to chiller / to tower':'CW pump off'),'sm');
    v.setLabel(L.chw,'Chilled water<b>'+f1(chs)+'° / '+f1(V.chwr)+'°</b>'+(chwOn?(V.flow!=null?Math.round(V.flow)+' gpm':'supply / return'):'CHW pump off'),'sm cold');
    v.setLabel(L.hw,'Hot water<b>'+f0(V.hws)+'° / '+f0(V.hwr)+'°</b>'+(hwOn?(V.hwFlow!=null?Math.round(V.hwFlow)+' gpm':'supply / return'):'HW pump off'),'sm hot');
    wkf.rotation.y+=dt*(cw?14:0); const wt=V.walk;
    wscr.draw(f1(wt),(g,w,h)=>{ g.fillStyle='#071226'; g.fillRect(0,0,w,h); g.font='800 '+Math.round(h*.6)+'px Figtree,system-ui'; g.textAlign='center'; g.textBaseline='middle'; g.fillStyle=wt>41?'#ff6b5a':'#7fd8ff'; g.fillText(f1(wt)+'°F',w/2,h/2+4); });
    v.setLabel(L.walk,'Walk-in<b>'+f1(wt)+'°</b>',flag('walk',wt>41?'bad':'cold')); L.walk.hide=wt==null;
    const dT=V.chwr!=null&&chs!=null?V.chwr-chs:null, tons=dT!=null&&V.flow!=null&&chw?Math.max(0,Math.round(V.flow*dT/24)):null;
    const h=V.hour==null?12:V.hour, night=h<6||h>=19.5?1:h<7.5?(7.5-h)/1.5:h>18?(h-18)/1.5:0;
    winMat.opacity=.3+.65*night; winMat.color.set(chs>50?0xffb070:0xffd58a); winGl.forEach(g=>g.material.color.setRGB(.5*night,.36*night,.15*night));
    v.rig.hemi.intensity=.5-.18*night; v.rig.key.intensity=1.55-.7*night;
    v.setLabel(L.bl,'Clubhouse<b>'+(tons!=null?'≈ '+tons+' tons cooling':'No cooling load')+'</b>'+(dT!=null?'CHW delta T '+f1(dT)+'°':''),flag('bld',''));
    RPK.update(dt,t);
  };
  return v;
}

/* ----- boiler rooms ----- */
function mountBlr(host,id){
  const v=new View(host,{key:'blr.'+id,big:true,state:S.blr(id),az:-.5,el:.42,fov:30,fps:40,margin:1.0});
  const MT=mats(), sc=v.root, dhw=id==='dhw';
  add(sc,box(9.4,.12,5.4,MT.floor),.6,-.06,0); add(sc,box(9.4,1.6,.2,MT.block),.6,.8,-2.7); add(sc,box(.2,1.6,5.4,MT.block),-4.1,.8,0);
  const B1=boilerUnit(v,sc,{x:-2.6,z:-1.6,label:false}), B2=boilerUnit(v,sc,{x:-1.0,z:-1.6,label:false});
  const svcH=0xe2603a, svcR=dhw?0x5fa8e6:0xc98a6a;
  let T=null, P={}, F={}, pp;
  if(dhw){
    T=tankUnit(v,sc,{x:1.6,z:-.8,r:.7,h:2.1});
    pp=pump(sc,{col:MT.green}); pp.g.position.set(3.6,0,1.2); pp.g.scale.setScalar(.7);
    P.h1=pipeRun(sc,[[-2.6,1.95,-1.9],[-2.6,2.35,-1.9],[1.6,2.35,-1.9],[1.6,2.35,-.8],[1.6,2.75,-.8]],.08,svcH);
    P.h2=pipeRun(sc,[[-1.0,1.95,-1.9],[-1.0,2.35,-1.9]],.08,svcH);
    P.ret=pipeRun(sc,[[1.0,.45,-.8],[.2,.45,-.8],[.2,.35,-.8],[.2,.35,-1.0],[-2.6,.35,-1.0],[-2.6,.35,-1.6]],.08,0x7fb2e6);
    P.out=pipeRun(sc,[[1.6,2.95,-.8],[1.6,3.1,-.8],[5.3,3.1,-.8]],.08,svcH,{hang:3.6});
    P.rc=pipeRun(sc,[[5.3,.43,1.2],[3.55,.43,1.2]],.06,0xffa070);
    P.rc2=pipeRun(sc,[[3.2,.9,1.24],[3.2,1.3,1.24],[2.2,1.3,1.24],[2.2,1.3,-.2],[2.2,.8,-.4]],.06,0xffa070);
    P.cold=pipeRun(sc,[[-4.0,.6,1.6],[.9,.6,1.6],[.9,.6,-.4],[1.1,.6,-.6]],.07,0x3d8fd6);
  }else{
    pp=pump(sc,{col:new THREE.MeshStandardMaterial({color:0xc0552f,metalness:.4,roughness:.4})}); pp.g.position.set(2.0,0,1.0);
    const xt=grp(sc,3.6,0,-1.8); add(xt,cyl(.32,.32,1.0,new THREE.MeshStandardMaterial({color:0x2d6fb5,metalness:.4,roughness:.4}),'y',24),0,.65,0); [-1,1].forEach(s=>add(xt,sph(.32,MT.paint,1,.4,1),0,.65+s*.5,0));
    const as=grp(sc,.6,2.4,-1.9); add(as,cyl(.22,.22,.8,MT.steel,'y',20)); [-1,1].forEach(s=>add(as,sph(.22,MT.steel,1,.5,1),0,s*.4,0)); add(as,cyl(.04,.04,.2,MT.brass,'y',8),0,.55,0);
    P.h1=pipeRun(sc,[[-2.6,1.95,-1.9],[-2.6,2.4,-1.9],[1.2,2.4,-1.9],[1.2,.62,-1.9],[1.2,.62,1.0],[.98,.62,1.0]],.1,svcH);
    P.h2=pipeRun(sc,[[-1.0,1.95,-1.9],[-1.0,2.4,-1.9]],.1,svcH);
    P.out=pipeRun(sc,[[1.42,1.3,1.05],[1.42,2.0,1.05],[5.3,2.0,1.05]],.1,svcH);
    P.ret=pipeRun(sc,[[5.3,.35,-.6],[-2.6,.35,-.6],[-2.6,.35,-1.1]],.1,svcR);
    pipeRun(sc,[[-1.0,.35,-.6],[-1.0,.35,-1.1]],.1,svcR,{noFlange:true});
    pipeRun(sc,[[3.6,.3,-1.4],[3.6,.3,-.6]],.04,svcR,{noFlange:true});
  }
  Object.entries(P).forEach(([k,p])=>{ F[k]=v.water([p]); });
  const vv=[]; Object.values(P).forEach(p=>{ if(p.len>2.5) vv.push(v.tick(valveOn(sc,p,.2,'bfly'))); });
  const lab={b1:v.label('',[-2.6,3.7,-1.6],'sm'),b2:v.label('',[-1.0,3.7,-1.6],'sm'),out:v.label('',[4.2,dhw?3.5:2.45,dhw?-.8:1.05],'sm hot'),ret:v.label('',[4.2,.85,dhw?1.2:-.6],'sm'),pump:v.label('',[dhw?3.6:2.0,dhw?1.3:1.75,dhw?1.2:1.0],'sm')};
  if(dhw) lab.tank=v.label('',[1.6,3.4,-.8]);
  v.finish();
  const tmp=new THREE.Color();
  v.update=(s,dt,t)=>{
    // old readings (BAS not reporting): show the last values, but nothing moves
    const x=s.x, live=!s.stale, fr=n=>{ const f=num(x['b'+n+'_fire']), st=num(x['b'+n+'_status']); return f!=null?f:(st>=1?60:0); }, lk=n=>num(x['b'+n+'_alarm'])>=1;
    const f1v=fr(1), f2v=fr(2), lead=num(x.lead);
    B1.set(live?f1v:0,lk(1),dhw?'BLR 1':'B-1',t); B2.set(live?f2v:0,lk(2),dhw?'BLR 2':'B-2',t);
    const b=(n,f)=>'<b>'+(live?'':'LAST: ')+(lk(n)?'ALARM':f>2?'FIRING '+Math.round(f)+'%':'IDLE')+'</b>';
    v.setLabel(lab.b1,(dhw?'Boiler 1':'B-1')+(lead===1?' · lead':'')+b(1,f1v),'sm '+(lk(1)?'bad':f1v>2?'hot':''));
    v.setLabel(lab.b2,(dhw?'Boiler 2':'B-2')+(lead===2?' · lead':'')+b(2,f2v),'sm '+(lk(2)?'bad':f2v>2?'hot':''));
    const any=live&&(f1v>2||f2v>2);
    vv.forEach(q=>q.set(100));
    if(dhw){
      const tk=num(x.tank), rc=live&&num(x.recirc)>=1;
      T.set(tk,tk!=null?tk-22:null,any);
      const go=(k,on,tt,sp)=>{ P[k].set(tcol(tt,tmp),on); F[k].on=on; F[k].speed=sp; F[k].color=(a,b2,u,c)=>tcol(tt,c); };
      go('h1',any,tk!=null?tk+20:150,2); go('h2',live&&f2v>2,tk!=null?tk+20:150,2); go('ret',any,tk!=null?tk-15:110,1.6);
      go('out',live,tk,1.4); go('rc',rc,tk!=null?tk-8:115,1.4); go('rc2',rc,tk!=null?tk-8:115,1.4); go('cold',live,58,1.0);
      pp.spin.rotation.x+=rc?dt*30:0; pp.led.set(0x4ee08f,rc);
      v.setLabel(lab.tank,'Storage tank<b>'+(tk==null?'--':Math.round(tk)+'°')+'</b>'+(x.tank_sp!=null?'setpoint '+Math.round(x.tank_sp)+'°':''),tk!=null&&tk<110?'bad':'hot');
      v.setLabel(lab.out,'To kitchens and lockers<b>'+f0(tk)+'°</b>','sm hot'); v.setLabel(lab.ret,'Recirc return','sm');
      v.setLabel(lab.pump,'Recirc pump<b>'+(x.recirc==null?'--':rc?'ON':'OFF')+'</b>','sm '+(rc?'ok':''));
    }else{
      const hws=num(x.hws), hwr=num(x.hwr), on=live&&(num(x.hw_pump)>=1||(x.hw_pump==null&&any));
      const go=(k,f,tt)=>{ P[k].set(tcol(tt,tmp),f); F[k].on=f; F[k].speed=2.2; F[k].color=(a,b2,u,c)=>tcol(tt,c); };
      go('h1',on&&(f1v>2||f2v>2),hws); go('h2',on&&f2v>2,hws); go('out',on,hws); go('ret',on,hwr);
      pp.spin.rotation.x+=on?dt*30:0; pp.led.set(0x4ee08f,on);
      v.setLabel(lab.out,'Supply to building<b>'+f1(hws)+'°</b>'+(x.hws_sp!=null?'setpoint '+f0(x.hws_sp)+'°':''),'sm hot');
      v.setLabel(lab.ret,'Return<b>'+f1(hwr)+'°</b>','sm');
      v.setLabel(lab.pump,'HW pump<b>'+(x.hw_pump==null?'--':on?'ON':'OFF')+'</b>','sm '+(on?'ok':''));
    }
  };
  return v;
}

/* ---------- mounting ---------- */
function keyOf(el){ const kind=el.dataset.h3, id=el.dataset.id, big=el.dataset.big==='1'; return kind==='plant'?'plant':kind==='pmap'?'pmap':kind==='blr'?'blr.'+id:kind==='ahu'?'ahu.'+id+(big?'.b':''):'eq.'+id+(big?'.b':''); }
function mountOne(el){
  if(el.dataset.h3done) return; el.dataset.h3done='1';
  const kind=el.dataset.h3;
  if(kind==='pmap'?false:kind==='plant'?!plant3d:!mode3d) return;
  load().then(()=>{
    if(!el.isConnected) return;
    const id=el.dataset.id, big=el.dataset.big==='1', key=keyOf(el);
    let v=views.get(key);
    if(v&&!v.host.isConnected){ v.mount(el); }
    else{ if(v){ v.dispose(); views.delete(key); }
      try{ v=kind==='plant'?mountPlant(el):kind==='pmap'?mountPmap(el):kind==='blr'?mountBlr(el,id):kind==='ahu'?mountAhu(el,id,big):mountEq(el,id,big); }catch(e){ console.warn('3D build',e); v=null; } }
    if(!v) return; views.set(key,v);
    if(!raf){ last=0; raf=requestAnimationFrame(loop); }
  }).catch(()=>{ const f=el.closest('.pl3on'); if(f){ f.classList.remove('pl3on'); } });
}
function scan(root){ (root||document).querySelectorAll('[data-h3]:not([data-h3done])').forEach(mountOne); }
new MutationObserver(ms=>{ for(const m of ms) for(const n of m.addedNodes) if(n.nodeType===1){ if(n.matches&&n.matches('[data-h3]')) mountOne(n); else if(n.querySelector&&n.querySelector('[data-h3]')) scan(n); } })
  .observe(document.documentElement,{childList:true,subtree:true});
if(document.readyState!=='loading') scan(); else document.addEventListener('DOMContentLoaded',()=>scan());

function drop(test){ views.forEach((v,k)=>{ if(test(k)){ v.host.parentElement&&v.host.parentElement.classList.remove('h3on'); v.dispose(); views.delete(k); } }); }
window.H3={
  views,
  on:()=>mode3d&&!failed&&webglOk(),
  plantOn:()=>plant3d&&!failed&&webglOk(),
  webgl:()=>webglOk()&&!failed,
  set(on){ mode3d=!!on; try{ localStorage.setItem('ciq_3d_eq',on?'1':'0'); }catch(e){}
    if(!on){ drop(k=>k!=='plant'&&k!=='pmap'); document.querySelectorAll('[data-h3done]:not([data-h3="plant"]):not([data-h3="pmap"])').forEach(e=>{ delete e.dataset.h3done; e.innerHTML=''; }); }
    else scan(); },
  setPlant(on){ plant3d=!!on; try{ localStorage.setItem('ciq_3d_plant',on?'1':'0'); }catch(e){} if(!on) drop(k=>k==='plant');
    if(typeof drawPlant==='function'&&typeof PL!=='undefined'&&PL){ if(typeof plBuilt!=='undefined') plBuilt=''; drawPlant(); } },
  toggleHtml(){ if(!webglOk()) return ''; const p=plant3d&&!failed; return '<span class="h3tog" role="group" aria-label="Drawing style"><button class="'+(p?'sel':'')+'" onclick="H3.setPlant(1)">3D</button><button class="'+(p?'':'sel')+'" onclick="H3.setPlant(0)">Schematic</button></span>'; },
  holder(kind,id,big){ return '<div data-h3="'+kind+'"'+(id!=null?' data-id="'+esc3(id)+'"':'')+(big?' data-big="1"':'')+'></div>'; }
};
/* Plant > Overview opens on the 3D plant until someone picks the flat one. */
try{ if(!localStorage.getItem('plOv2')&&typeof PLOV!=='undefined'&&H3.plantOn()) PLOV='draw'; }catch(e){}
})();
