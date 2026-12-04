/* Clubhouse IQ plant and air handler effects.
   A canvas layer over each drawing runs a small particle engine:
   - water moves through every pipe as glowing particles, colored by its real
     temperature and moving at a speed set by the real flow
   - air moves through the air handlers and changes color as it crosses a coil
   - vapor rises off the tower, flue gas off the boilers
   - running equipment gets a soft light: chiller, boilers, coils, the PHX
   Plus a Heat flow view (where the heat goes, in tons), a camera that moves in
   on the equipment you tap, and a light tilt with the mouse on a computer.
   Falls back to the old dashed lines when the device asks for reduced motion. */
(function(){
if(typeof drawPlant!=='function')return;
const RM=matchMedia('(prefers-reduced-motion: reduce)');
const FINE=matchMedia('(hover:hover) and (pointer:fine)');
const DPR=()=>Math.min(window.devicePixelRatio||1,2);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const ease=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;

/* ---------- styles ---------- */
const css=document.createElement('style');
css.textContent=
'.fxc{position:absolute;pointer-events:none;z-index:1}'+
'.fx-on .pl-flow.on{opacity:.55}.fx-on .ah-flow.on{opacity:.45}'+
'.fx-on .pl-steam,.fx-on .pl-smoke{visibility:hidden}'+
'.plfig.fx-on{transform-style:preserve-3d;transition:transform .5s cubic-bezier(.2,.8,.2,1),box-shadow .5s}'+
'.plfig .fxlight{position:absolute;inset:0;pointer-events:none;z-index:2;opacity:0;transition:opacity .4s;mix-blend-mode:screen;'+
  'background:radial-gradient(520px circle at var(--lx,50%) var(--ly,30%),rgba(160,200,255,.13),transparent 60%)}'+
'.plfig.fx-tilt .fxlight{opacity:1}'+
'.plfig svg{transition:filter .7s ease}'+
'.plfig.fx-heat svg{filter:saturate(.55) brightness(.82)}'+
'.fxlbl{position:absolute;z-index:3;pointer-events:none;transform:translate(-50%,-50%);text-align:center;opacity:0;transition:opacity .6s,transform .6s;'+
  'background:rgba(8,18,36,.72);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid rgba(255,190,120,.35);border-radius:14px;padding:7px 12px;color:#fff;white-space:nowrap;box-shadow:0 8px 24px rgba(0,0,0,.35)}'+
'.fxlbl b{display:block;font-size:18px;line-height:1.1;color:#ffd08a}.fxlbl span{font-size:11.5px;color:#c9d6e8;font-weight:600}'+
'.fxlbl.cool{border-color:rgba(127,196,255,.4)}.fxlbl.cool b{color:#9fd3ff}'+
'.plfig.fx-heat .fxlbl.show{opacity:1}'+
'.fxbtn.on{background:linear-gradient(135deg,#ff9a3d,#e2603a)!important;color:#fff!important;border-color:transparent!important}'+
'.fxnote{position:absolute;left:12px;bottom:10px;z-index:3;font-size:12px;font-weight:600;color:#ffd08a;opacity:0;transition:opacity .6s;pointer-events:none;'+
  'background:rgba(8,18,36,.6);padding:4px 10px;border-radius:99px}.plfig.fx-heat .fxnote{opacity:1}'+
'.ahdet,.ahc{position:relative}';
document.head.appendChild(css);

/* ---------- sprites: soft glowing dots, cached by color ---------- */
const SPR=new Map();
function sprite(rgb,soft){
  const k=rgb+(soft?'s':'');let c=SPR.get(k);if(c)return c;
  c=document.createElement('canvas');c.width=c.height=32;const g=c.getContext('2d'),gr=g.createRadialGradient(16,16,0,16,16,16);
  if(soft){gr.addColorStop(0,'rgba('+rgb+',.55)');gr.addColorStop(1,'rgba('+rgb+',0)');}
  else{gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.18,'rgba('+rgb+',1)');gr.addColorStop(.45,'rgba('+rgb+',.35)');gr.addColorStop(1,'rgba('+rgb+',0)');}
  g.fillStyle=gr;g.fillRect(0,0,32,32);if(SPR.size>400)SPR.clear();SPR.set(k,c);return c;
}
function toRgb(c){
  if(!c)return '200,220,255';
  let m=String(c).match(/rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/);if(m)return q(m[1])+','+q(m[2])+','+q(m[3]);
  m=String(c).match(/^#([0-9a-f]{6})$/i);if(m){const n=parseInt(m[1],16);return q(n>>16)+','+q(n>>8&255)+','+q(n&255)}
  return '200,220,255';
}
function q(v){return Math.round(+v/8)*8}
function mix(a,b,t){const A=a.split(',').map(Number),B=b.split(',').map(Number);return A.map((x,i)=>q(x+(B[i]-x)*t)).join(',')}

/* ---------- the engine ---------- */
const ENG=new Set();let raf=0,last=0;
function Engine(svg,host){
  this.svg=svg;this.host=host;this.streams=new Map();this.vapors=new Map();this.glows=new Map();this.visible=true;
  const c=this.cv=document.createElement('canvas');c.className='fxc';host.appendChild(c);this.ctx=c.getContext('2d');
  if('IntersectionObserver' in window){this.io=new IntersectionObserver(e=>{this.visible=e[0].isIntersecting});this.io.observe(svg);}
  host.classList.add('fx-on');ENG.add(this);loop();
}
Engine.prototype.stream=function(id,o){
  let s=this.streams.get(id);
  if(!s){
    let p=o.el;
    if(!p){p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',o.d);p.setAttribute('fill','none');p.setAttribute('stroke','none');this.svg.appendChild(p);}
    const len=p.getTotalLength(),pts=[];for(let d=0;d<=len;d+=3){const a=p.getPointAtLength(d);pts.push(a.x,a.y)}
    s={len,pts,parts:[],on:false,speed:80,rate:6,color:'200,220,255',spread:0,size:5,kind:'water',alpha:1,colorAt:null};
    this.streams.set(id,s);
  }
  Object.assign(s,o);return s;
};
Engine.prototype.vapor=function(id,o){let v=this.vapors.get(id);if(!v){v={parts:[],on:false,rate:8,x:0,y:0,w:10,rgb:'235,242,250',rise:40,drift:8,size:10,life:3};this.vapors.set(id,v)}Object.assign(v,o);return v;};
Engine.prototype.glow=function(id,o){let g=this.glows.get(id);if(!g){g={x:0,y:0,r:60,rgb:'127,196,255',a:0,cur:0,pulse:0};this.glows.set(id,g)}Object.assign(g,o);return g;};
Engine.prototype.dispose=function(){ENG.delete(this);if(this.io)this.io.disconnect();this.cv.remove();this.host.classList.remove('fx-on')};
Engine.prototype.place=function(){
  const s=this.svg,c=this.cv,{l,t,w,h}=box(s,this.host),dpr=DPR();
  if(c._w!==w||c._h!==h||c._d!==dpr){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);c.style.width=w+'px';c.style.height=h+'px';c._w=w;c._h=h;c._d=dpr}
  if(c._l!==l||c._t!==t){c.style.left=l+'px';c.style.top=t+'px';c._l=l;c._t=t}
  return w>0&&h>0;
};
/* where the svg sits inside its host, in the host's own (untransformed) pixels */
function box(svg,host){
  const r=svg.getBoundingClientRect(),H=host.getBoundingClientRect(),k=host.offsetWidth?H.width/host.offsetWidth:1||1;
  return {l:Math.round((r.left-H.left)/k+host.scrollLeft-host.clientLeft),t:Math.round((r.top-H.top)/k+host.scrollTop-host.clientTop),w:Math.round(r.width/k),h:Math.round(r.height/k)};
}
function ptAt(s,d){const i=clamp(Math.floor(d/3),0,s.pts.length/2-1)*2;return [s.pts[i],s.pts[i+1],s.pts[Math.min(i+2,s.pts.length-2)]-s.pts[i],s.pts[Math.min(i+3,s.pts.length-1)]-s.pts[i+1]]}
Engine.prototype.frame=function(dt,now){
  if(!this.svg.isConnected){this.dispose();return}
  if(!this.visible||!this.place())return;
  const ctx=this.ctx,c=this.cv,vb=this.svg.viewBox.baseVal,dpr=c._d,sx=c._w/vb.width,sy=c._h/vb.height;
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,c.width,c.height);
  ctx.setTransform(dpr*sx,0,0,dpr*sy,-vb.x*sx*dpr,-vb.y*sy*dpr);
  ctx.globalCompositeOperation='lighter';
  // glows ease toward their target
  this.glows.forEach(g=>{g.cur+=(g.a-g.cur)*Math.min(1,dt*2.5);const a=g.cur*(g.pulse?(.75+.25*Math.sin(now/1000*g.pulse*6.283)):1);if(a<.01)return;
    ctx.globalAlpha=a;ctx.drawImage(sprite(g.rgb,1),g.x-g.r,g.y-g.r,g.r*2,g.r*2)});
  // streams
  this.streams.forEach(s=>{
    const want=s.on?Math.max(1,Math.round(s.len/100*s.rate)):0;
    while(s.parts.length<want)s.parts.push({d:Math.random()*s.len,o:(Math.random()*2-1)*s.spread,v:.8+Math.random()*.4,z:.6+Math.random()*.6});
    if(s.parts.length>want){if(!s.on)s.parts.length=Math.max(0,s.parts.length-Math.ceil(dt*60));else s.parts.length=want}
    s.parts.forEach(p=>{
      p.d+=s.speed*p.v*dt;if(p.d>s.len){p.d-=s.len;p.o=(Math.random()*2-1)*s.spread}
      const [x,y,dx,dy]=ptAt(s,p.d),n=Math.hypot(dx,dy)||1,nx=-dy/n,ny=dx/n,X=x+nx*p.o,Y=y+ny*p.o;
      const rgb=s.colorAt?s.colorAt(X,Y):s.color,fade=Math.min(1,p.d/18,(s.len-p.d)/18);
      if(s.kind==='air'){
        ctx.globalAlpha=.5*fade*s.alpha*p.z;ctx.strokeStyle='rgb('+rgb+')';ctx.lineWidth=s.size*.32*p.z;ctx.lineCap='round';
        const L=s.size*1.9*(.6+s.speed/180);ctx.beginPath();ctx.moveTo(X-dx/n*L,Y-dy/n*L);ctx.lineTo(X,Y);ctx.stroke();
      }else{
        const r=s.size*p.z;ctx.globalAlpha=fade*s.alpha;ctx.drawImage(sprite(rgb),X-r,Y-r,r*2,r*2);
        // short comet tail
        ctx.globalAlpha=fade*s.alpha*.35;const t=ptAt(s,Math.max(0,p.d-r*1.6));ctx.drawImage(sprite(rgb),t[0]+nx*p.o-r*.7,t[1]+ny*p.o-r*.7,r*1.4,r*1.4);
      }
    });
  });
  // vapor and smoke
  ctx.globalCompositeOperation='source-over';
  this.vapors.forEach(v=>{
    if(v.on){v.acc=(v.acc||0)+v.rate*dt;while(v.acc>=1){v.acc--;v.parts.push({x:v.x+(Math.random()-.5)*v.w,y:v.y,t:0,s:.6+Math.random()*.7,dx:(Math.random()-.3)*v.drift})}}
    v.parts=v.parts.filter(p=>(p.t+=dt)<v.life);
    v.parts.forEach(p=>{const k=p.t/v.life,r=v.size*p.s*(.5+k*1.6);
      ctx.globalAlpha=Math.sin(Math.PI*k)*.55*(v.alpha==null?1:v.alpha);ctx.drawImage(sprite(v.rgb,1),p.x+p.dx*p.t-r,p.y-v.rise*p.t-r,r*2,r*2)});
  });
  ctx.globalAlpha=1;
};
function loop(){if(raf)return;last=performance.now();raf=requestAnimationFrame(tick)}
function tick(now){
  const dt=Math.min(.05,(now-last)/1000);last=now;
  if(!document.hidden)ENG.forEach(e=>{try{e.frame(dt,now)}catch(err){console.warn('fx',err);e.dispose()}});
  raf=ENG.size?requestAnimationFrame(tick):0;
}
window.FXEngine=Engine;

/* ================= central plant ================= */
const PIPES={chw:['plChs','plChs2','plChr'],cw:['plCws','plCws2','plCwr','plWalkP'],phx:['plPxc','plPxh'],hw:['plHws','plHws2','plHwr','plHwx']};
const SUPPLY={plChs:1,plChs2:1,plCws:1,plCws2:1,plHws:1,plHws2:1,plPxh:1,plWalkP:1};
let PE=null,HEAT=false;try{localStorage.removeItem('ciq_heat')}catch(e){}

function plantFx(){
  const fig=$('plFig'),svg=fig&&fig.querySelector('svg');
  if(PE&&PE.svg!==svg){PE.dispose();PE=null}
  if(fig&&fig.classList.contains('pl3on')){if(PE){PE.dispose();PE=null}return}
  if(!svg||RM.matches)return;
  if(!PE){
    PE=new Engine(svg,fig);
    Object.values(PIPES).flat().forEach(id=>{const el=$(id);if(el)PE.stream(id,{el,size:9,rate:10})});
    PE.vapor('tower',{x:160,y:46,w:100,rise:46,drift:14,size:20,life:3.2,rgb:'232,240,250'});
    PE.vapor('b1',{x:696,y:612,w:8,rise:30,drift:10,size:8,life:2.6,rgb:'150,160,175'});
    PE.vapor('b2',{x:816,y:612,w:8,rise:30,drift:10,size:8,life:2.6,rgb:'150,160,175'});
    PE.vapor('ch1',{x:1047,y:30,w:6,rise:22,drift:12,size:7,life:2.6,rgb:'170,178,190'});
    PE.vapor('ch2',{x:1117,y:36,w:6,rise:22,drift:12,size:7,life:2.6,rgb:'170,178,190'});
    PE.glow('chiller',{x:612,y:380,r:230});PE.glow('tower',{x:160,y:240,r:120,rgb:'79,143,200'});
    PE.glow('b1',{x:682,y:700,r:110,rgb:'255,138,61'});PE.glow('b2',{x:802,y:700,r:110,rgb:'255,138,61'});
    PE.glow('phx',{x:570,y:552,r:90,rgb:'127,216,166'});PE.glow('walk',{x:131,y:552,r:110,rgb:'191,230,255'});
    PE.glow('bld',{x:1065,y:170,r:150,rgb:'255,231,166'});PE.glow('motor',{x:668,y:248,r:70,rgb:'78,224,143'});
    if(!fig.querySelector('.fxlight'))fig.insertAdjacentHTML('beforeend','<div class="fxlight"></div>');
    labels(fig);tilt(fig);
  }
  fig.classList.toggle('fx-heat',HEAT);
  heatBtn();
  plantUpdate();
}
function heatBtn(){
  const bar=document.querySelector('#plantBody .plbar');if(!bar||$('fxHeatB')||PLVIEW!=='plant')return;
  bar.insertAdjacentHTML('beforeend','<button class="btn-2 fxbtn'+(HEAT?' on':'')+'" id="fxHeatB" onclick="fxHeat()" title="Show where the heat goes, in tons">Heat flow</button>');
}
window.fxHeat=function(){HEAT=!HEAT;
  const f=$('plFig');if(f)f.classList.toggle('fx-heat',HEAT);const b=$('fxHeatB');if(b)b.classList.toggle('on',HEAT);plantUpdate();};

const LBL=[['load',1065,262,'Pulled from the building',1],['rej',160,300,'Sent out the tower'],['comp',668,196,'Compressor work'],['hw',1060,612,'Boilers to the building'],['free',570,640,'Free cooling',1]];
function labels(fig){
  if(fig.querySelector('.fxlbl'))return;
  fig.insertAdjacentHTML('beforeend',LBL.map(([k,,,t,cool])=>'<div class="fxlbl'+(cool?' cool':'')+'" id="fxL-'+k+'"><b>--</b><span>'+t+'</span></div>').join('')+
    '<div class="fxnote">Heat flow · estimates from flow and temperatures</div>');
}
function placeLabels(){
  const fig=$('plFig'),svg=fig&&fig.querySelector('svg');if(!svg)return;
  const vb=svg.viewBox.baseVal,b=box(svg,fig),sx=b.w/vb.width,sy=b.h/vb.height;
  LBL.forEach(([k,x,y])=>{const e=$('fxL-'+k);if(e){e.style.left=(b.l+(x-vb.x)*sx)+'px';e.style.top=(b.t+(y-vb.y)*sy)+'px'}});
}
const TT=w=>typeof window.T==='function'?window.T(w):w,ABT=()=>TT('about')+' ',TONS=()=>' '+TT('tons');
function setLbl(k,show,val){const e=$('fxL-'+k);if(!e)return;e.classList.toggle('show',!!show);if(show)e.querySelector('b').textContent=val;}

function plantUpdate(){
  if(!PE||!$('plFig'))return;
  let V;try{V=plView()}catch(e){return}
  const on=id=>{const f=$(id+'F');return !!(f&&f.classList.contains('on'))};
  const col=id=>toRgb(($(id)||{}).getAttribute?$(id).getAttribute('stroke'):'');
  const chwSp=clamp((V.flow||300)/3.2,45,200),hwSp=clamp((V.hwFlow||80)/1.4,45,170);
  const tons=V.flow!=null&&V.chwr!=null&&V.chws!=null?Math.max(0,V.flow*(V.chwr-V.chws)/24):null;
  const mbh=V.hwFlow!=null&&V.hws!=null&&V.hwr!=null?Math.max(0,V.hwFlow*(V.hws-V.hwr)*.5):null;
  const rej=tons==null?null:V.run?tons*1.2:tons;
  const k=(x,ref)=>x==null?1:clamp(x/ref,.25,2.6);
  Object.entries(PIPES).forEach(([loop,ids])=>ids.forEach(id=>{
    const s=PE.streams.get(id);if(!s)return;
    let rgb=mix(col(id),'255,255,255',.35),rate=10,speed=loop==='chw'?chwSp:loop==='hw'?hwSp:110,alpha=1,size=9;
    if(HEAT){
      // heat rides the warm side of each loop
      const carries=loop==='chw'?!SUPPLY[id]:loop==='hw'?!!SUPPLY[id]:loop==='cw'?id==='plCwr':id==='plPxc';
      if(carries){rgb='255,'+(loop==='hw'?120:160)+',60';rate=9*k(loop==='hw'?mbh:loop==='chw'?tons:rej,loop==='hw'?800:180);size=8.5}
      else{alpha=.28;rate=3;size=5}
    }
    PE.stream(id,{on:on(id),color:rgb,speed,rate,alpha,size});
  }));
  const hz=V.hz||0,cw=!!V.cwp;
  const steam=parseFloat(($('plSteam')||{style:{}}).style.opacity)||0;
  PE.vapor('tower',{on:cw&&hz>1&&steam>0,rate:6+steam*16+(HEAT?8:0),rgb:HEAT?'255,190,130':'232,240,250',rise:36+hz*.5,alpha:.7+steam*.3});
  const fire=f=>f!=null&&f>2;
  PE.vapor('b1',{on:fire(V.b1),rate:2+(V.b1||0)/14});PE.vapor('b2',{on:fire(V.b2),rate:2+(V.b2||0)/14});
  const any=fire(V.b1)||fire(V.b2);PE.vapor('ch1',{on:any,rate:2.5});PE.vapor('ch2',{on:any,rate:2.5});
  PE.glow('chiller',V.fault?{rgb:'255,90,71',a:.55,pulse:1.2}:{rgb:'95,200,220',a:V.run?.32+.3*clamp((V.fla||0)/100,0,1):0,pulse:0});
  PE.glow('motor',{a:V.run&&!V.fault?.35:0,pulse:.5});
  PE.glow('tower',{a:cw?.35:0});
  PE.glow('b1',{a:fire(V.b1)?.25+.45*clamp(V.b1/100,0,1):0,pulse:.7});PE.glow('b2',{a:fire(V.b2)?.25+.45*clamp(V.b2/100,0,1):0,pulse:.8});
  PE.glow('phx',{a:V.phx?.4:0,pulse:.4});PE.glow('walk',{a:V.walk!=null&&V.walk<40?.25:0});
  const h=V.hour==null?12:V.hour;PE.glow('bld',{a:h<7||h>18.5?.28:0});
  // heat labels
  setLbl('load',HEAT&&tons!=null,ABT()+Math.round(tons)+TONS());
  setLbl('rej',HEAT&&rej!=null&&cw,ABT()+Math.round(rej)+TONS());
  setLbl('comp',HEAT&&V.run,(V.fla==null?'--':Math.round(V.fla))+'% FLA');
  setLbl('hw',HEAT&&mbh!=null&&mbh>0,ABT()+(mbh>=1000?(mbh/1000).toFixed(1)+' MMBH':Math.round(mbh)+' MBH'));
  setLbl('free',HEAT&&V.phx,TT('PHX-1 on'));
  placeLabels();
}

/* ---------- camera: move in on what you tap ---------- */
const VB0=[0,0,1200,772];let cam=null,camAnim=0,zoomed=false;
function camTo(b,ms){
  const svg=document.querySelector('#plFig svg');if(!svg)return;
  const vb=svg.viewBox.baseVal,from=[vb.x,vb.y,vb.width,vb.height],t0=performance.now();ms=RM.matches?0:ms;
  cancelAnimationFrame(camAnim);
  const step=now=>{const k=ms?ease(clamp((now-t0)/ms,0,1)):1,v=from.map((a,i)=>a+(b[i]-a)*k);
    svg.setAttribute('viewBox',v.map(x=>x.toFixed(1)).join(' '));placeLabels();if(PE)PE.frame(0,now);if(k<1)camAnim=requestAnimationFrame(step)};
  camAnim=requestAnimationFrame(step);
}
function boxFor(k){
  const c=typeof PLX!=='undefined'&&PLX[k];if(!c||!c.box)return null;
  let [x,y,w,h]=c.box;const cx=x+w/2,cy=y+h/2,A=1200/772;
  w=Math.max(w*1.9,h*1.9*A,380);h=w/A;
  x=clamp(cx-w/2,0,1200-w);y=clamp(cy-h/2,0,772-h);return [x,y,w,h];
}
if(typeof plxOpen==='function'){
  const _open=plxOpen;
  plxOpen=function(k){
    const c=PLX[k],b=boxFor(k),wall=!!$('plWall');
    if(!c||c.open||!b||!$('plFig')||wall)return _open.apply(this,arguments);
    zoomed=true;camTo(b,650);
    const args=arguments;setTimeout(()=>_open.apply(this,args),RM.matches?0:380);
  };
}
const _close=closeSheet;
closeSheet=function(){const r=_close.apply(this,arguments);if(zoomed&&!$('sheetBg')){zoomed=false;camTo(VB0,700)}return r};

/* ---------- light tilt with the mouse ---------- */
function tilt(fig){
  if(fig._tilt||!FINE.matches||RM.matches)return;fig._tilt=1;
  fig.parentElement.style.perspective='1600px';
  fig.addEventListener('pointermove',e=>{if($('plWall')||fig.classList.contains('pl3on'))return;const r=fig.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    fig.classList.add('fx-tilt');fig.style.setProperty('--lx',(x*100)+'%');fig.style.setProperty('--ly',(y*100)+'%');
    fig.style.transform='rotateX('+((.5-y)*3.2).toFixed(2)+'deg) rotateY('+((x-.5)*4.4).toFixed(2)+'deg)';
    fig.style.boxShadow=((.5-x)*28).toFixed(0)+'px '+(18+(.5-y)*-16).toFixed(0)+'px 50px rgba(5,15,35,.35)';});
  fig.addEventListener('pointerleave',()=>{fig.classList.remove('fx-tilt');fig.style.transform='';fig.style.boxShadow=''});
}

/* hook the plant screen */
const _draw=drawPlant;
drawPlant=function(){_draw.apply(this,arguments);zoomed=false;try{if(PLVIEW==='plant')plantFx();else if(PE){PE.dispose();PE=null}}catch(e){console.warn('fx',e)}};
const _ref=plRefresh;
plRefresh=function(){_ref.apply(this,arguments);try{if(PE&&PLVIEW==='plant')plantUpdate();ahuCardsFx()}catch(e){console.warn('fx',e)}};
addEventListener('resize',()=>{if(PE)placeLabels()});

/* ================= air handlers ================= */
function airStreams(E,a,big){
  const mz=a.mz;
  if(big){
    E.stream('oa',{d:'M6 130 H104',kind:'air',spread:46,rate:16,size:6});
    E.stream('ra',{d:'M196 40 H84 Q72 40 72 60 V104 H104',kind:'air',spread:6,rate:12,size:6});
    if(mz){
      E.stream('mix',{d:'M120 130 H210',kind:'air',spread:40,rate:22,size:6});
      E.stream('cd',{d:'M244 140 L300 162 L352 185 H628',kind:'air',spread:17,rate:24,size:6});
      E.stream('hd',{d:'M244 120 L300 98 L352 75 H628',kind:'air',spread:17,rate:24,size:6});
    }else{
      E.stream('mix',{d:'M120 130 H628',kind:'air',spread:42,rate:26,size:6.5});
    }
    E.glow('cc',{x:mz?381:342,y:mz?185:130,r:mz?70:85,rgb:'61,143,214'});
    if(mz)E.glow('hc',{x:381,y:75,r:70,rgb:'226,96,58'});
    E.glow('fan',{x:222,y:130,r:70,rgb:'141,184,224'});
  }else{
    if(mz){
      E.stream('cd',{d:'M96 46 L140 63 H250',kind:'air',spread:8,rate:16,size:3.6});
      E.stream('hd',{d:'M96 40 L140 23 H250',kind:'air',spread:8,rate:16,size:3.6});
      E.glow('cc',{x:162,y:63,r:26,rgb:'61,143,214'});E.glow('hc',{x:162,y:23,r:26,rgb:'226,96,58'});
    }else{
      E.stream('mix',{d:'M34 43 H250',kind:'air',spread:12,rate:16,size:3.6});
      E.glow('cc',{x:133,y:43,r:30,rgb:'61,143,214'});
    }
  }
}
function airUpdate(E,a,big){
  const x=a.v,on=ahuOn(x);let V={};try{V=plView()}catch(e){}
  const tc=t=>toRgb(plTc(t==null?65:t));
  const mat=tc(x.mat),cd=tc(x.cd),hd=x.hd==null?'226,96,58':toRgb(plTc(Math.min(95,x.hd-20))),oa=tc(V.oaDb),ra=tc(x.space);
  const coilX=big?(a.mz?370:330):(a.mz?156:126),hcX=big?370:156;
  const sp=big?120:70;
  const across=(from,to,cx)=>(X)=>X<cx-6?from:X>cx+14?to:mix(from,to,(X-cx+6)/20);
  const oaF=x.oa_dmp==null?.25:x.oa_dmp/100;
  if(big){
    E.stream('oa',{on:on&&oaF>.03,color:oa,rate:4+16*oaF,speed:sp*.6});
    E.stream('ra',{on:on&&oaF<.97,color:ra,rate:4+10*(1-oaF),speed:sp*.6});
  }
  if(a.mz){
    E.stream('cd',{on,colorAt:across(mat,cd,coilX),speed:sp});E.stream('hd',{on,colorAt:across(mat,hd,hcX),speed:sp});
    if(big)E.stream('mix',{on,color:mat,speed:sp*.8});
  }else E.stream('mix',{on,colorAt:across(mat,cd,coilX),speed:sp});
  E.glow('cc',{a:on&&x.chw_vlv?.12+.4*x.chw_vlv/100:0});
  if(a.mz)E.glow('hc',{a:on&&x.hw_vlv?.12+.4*x.hw_vlv/100:0});
  if(big)E.glow('fan',{a:on?.22:0,pulse:.6});
}
let AE=null;
if(typeof ahuOpen==='function'){
  const _o=ahuOpen;
  ahuOpen=function(dev){
    _o.apply(this,arguments);
    if(AE){AE.dispose();AE=null}
    const host=document.querySelector('.ahdet'),svg=host&&host.querySelector('svg'),a=ahuVals().find(x=>x.dev===dev);
    if(!svg||!a||RM.matches)return;
    AE=new Engine(svg,host);AE.dev=dev;airStreams(AE,a,true);airUpdate(AE,a,true);
  };
}
if(typeof ahuDetRefresh==='function'){
  const _d=ahuDetRefresh;
  ahuDetRefresh=function(){_d.apply(this,arguments);if(AE&&AE.svg.isConnected){const a=ahuVals().find(x=>x.dev===AE.dev);if(a)airUpdate(AE,a,true)}};
}
const CE=new Map();
function ahuCardsFx(){
  if(RM.matches||PLVIEW!=='ahus'||typeof ahuVals!=='function')return;
  ahuVals().forEach(a=>{
    const card=$('ac-'+a.dev),svg=card&&card.querySelector('svg');if(!svg)return;
    let E=CE.get(a.dev);if(E&&E.svg!==svg){E.dispose();E=null}
    if(!E){E=new Engine(svg,card);airStreams(E,a,false);CE.set(a.dev,E)}
    airUpdate(E,a,false);
  });
}
if(typeof ahuRefresh==='function'){const _r=ahuRefresh;ahuRefresh=function(){_r.apply(this,arguments);ahuCardsFx()};}

/* turn everything off if the device switches to reduced motion */
RM.addEventListener&&RM.addEventListener('change',()=>{if(RM.matches){[...ENG].forEach(e=>e.dispose());PE=AE=null;CE.clear()}else if(TAB==='plant'){plBuilt='';drawPlant()}});
})();
