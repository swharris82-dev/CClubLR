/* Plant > Heating boilers and Plant > Domestic hot water.
   Live values come from the BAS scanner through three pieces of equipment in
   bas.js: blr.heat (heating plant B-1/B-2 on the VLX 120), dhw (domestic
   hot water Boilers 1 and 2 and the tank) and blr.commons (Commons Raypak,
   201110/202001). Points are matched by name; "Fix BAS points" opens the
   equipment sheet where a manager picks the right point for each role.
   Demo mode runs a small simulation of its own.
   12/11: trend charts for every boiler (history the app recorded, plus the
   controllers' own trend logs once the scanner's "trends" mode sends them),
   the Commons Raypak drawn on the heating screen, and drawings that stop
   moving and say so when the BAS readings are old. */
let BLRSIM=null;
(function(){
  const s=document.createElement('style');
  s.textContent=
  '.blrfig{background:linear-gradient(180deg,#0f2240,#16305a);border-radius:var(--r);box-shadow:var(--shadow);margin-bottom:12px;overflow:hidden}.blrfig svg{display:block;width:100%;height:auto}'+
  '.blrcards{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;margin-bottom:12px}'+
  '.blrc{background:var(--panel);border:1px solid var(--edge);border-radius:var(--r);padding:12px 14px;box-shadow:var(--shadow);border-left:5px solid #5d6b7d}'+
  '.blrc.run{border-left-color:#e2603a}.blrc.idle{border-left-color:#7f97b5}.blrc.bad{border-left-color:var(--rose);background:#FDF3F2}'+
  '.blrc h4{margin:0 0 2px;font-size:16px}.blrc .st{font-weight:800;font-size:13px;letter-spacing:.3px}.blrc.run .st{color:#c4501f}.blrc.bad .st{color:var(--rose)}.blrc.idle .st{color:var(--dim)}'+
  '.blrc .rows{margin-top:8px;font-size:13.5px}.blrc .rows div{display:flex;justify-content:space-between;padding:3px 0;border-top:1px dashed var(--edge)}.blrc .rows div:first-child{border-top:0}.blrc .rows b{font-variant-numeric:tabular-nums}'+
  '.blrmiss{font-size:12.5px;color:var(--dim);margin-top:6px}'+
  'g.blrstale{opacity:.55}.blrstale svg{filter:grayscale(.7);opacity:.6}.blrstale *{animation-play-state:paused!important}'+
  '.blrold{background:#FFF6E5;border:1px solid #F0D29A;color:#7a5410;border-radius:10px;padding:8px 12px;font-size:13px;margin-bottom:10px}'+
  '.blrch{margin-top:12px}.blrch h4{margin:0 0 2px;font-size:14.5px}.blrch .plchart{height:190px}.blrsrc{font-size:12px;color:var(--dim);margin-top:2px}'+
  '.blr-steam{animation:blrsteam 2.6s ease-out infinite;opacity:0}@keyframes blrsteam{0%{opacity:0;transform:translateY(0)}20%{opacity:.55}100%{opacity:0;transform:translateY(-34px)}}'+
  '.blr-spin{transform-box:fill-box;transform-origin:50% 50%;animation:blrspin 1s linear infinite}.blr-spin.stop{animation:none}@keyframes blrspin{to{transform:rotate(360deg)}}'+
  '.blr-flow{stroke-dasharray:10 12;animation:blrflow 1.1s linear infinite}.blr-flow.stop{animation:none;opacity:.25}@keyframes blrflow{to{stroke-dashoffset:-22}}'+
  '@media (prefers-reduced-motion:reduce){.blr-steam,.blr-spin,.blr-flow,.pl-flame{animation:none!important}}';
  document.head.appendChild(s);
})();

/* ---------- data ---------- */
function blrSim(){
  const t=(typeof PLSIM!=='undefined'&&PLSIM?PLSIM.t:Date.now()/60000);
  if(!BLRSIM)BLRSIM={tank:128,fire1:0,fire2:0,last:t};
  const S=BLRSIM,dt=Math.max(0,Math.min(30,t-S.last));S.last=t;
  const lead=Math.floor(t/240)%2?2:1, sp=125, draw=.35+.3*Math.max(0,Math.sin((t%1440)/1440*Math.PI*2-1.2));
  for(let i=0;i<dt;i++){
    const call1=S.tank<sp+3, call2=S.tank<sp-8;
    const l=lead===1?'fire1':'fire2',g=lead===1?'fire2':'fire1';
    S[l]=call1?Math.min(100,S[l]+20):Math.max(0,S[l]-35);S[g]=call2?Math.min(100,S[g]+20):Math.max(0,S[g]-35);
    S.tank+=(S.fire1+S.fire2)/100*.9-draw*.8;S.tank=Math.max(95,Math.min(145,S.tank));
  }
  const hh=(t%1440)/60, hws=160-Math.max(0,Math.min(25,(55-40)*1.2));
  return {
    dhw:{tank:S.tank,tank_sp:sp,lead,recirc:1,b1_cmd:S.fire1>0?1:0,b1_status:S.fire1>5?1:0,b1_fire:S.fire1,b1_alarm:0,b2_cmd:S.fire2>0?1:0,b2_status:S.fire2>5?1:0,b2_fire:S.fire2,b2_alarm:0},
    heat:(()=>{const V=plView();return {hws:V.hws,hwr:V.hwr,hws_sp:hws,hw_pump:V.hwp?1:0,oat:V.oaDb,b1_status:(V.b1||0)>2?1:0,b1_fire:V.b1,b1_alarm:V.bLock?1:0,b2_status:(V.b2||0)>2?1:0,b2_fire:V.b2,b2_alarm:0}})(),
    commons:{sys_supply:126+Math.sin(hh)*2,sys_sp:127,bldg_supply:124,bldg_return:112,blr_hws:138,blr_hwr:118,flow:21,pump:1,fire:42,err:0}
  };
}
/* Readings older than this are shown but not animated: a drawing that keeps
   moving on old values looks like a boiler running now. */
const BLR_STALE_MIN=20;
function blrStale(ts){return !!ts&&ts!=='demo'&&Date.now()-Date.parse(ts)>BLR_STALE_MIN*60000}
function blrVals(id){
  if(PLMODE==='demo'){const d=blrSim();return {v:id==='dhw'?d.dhw:id==='blr.heat'?d.heat:d.commons,ts:'demo',found:true,stale:false}}
  const e=(typeof eqList==='function'?eqList():[]).find(x=>x.id===id);
  if(!e)return {v:{},ts:null,found:false,stale:false};
  return {v:e.values||{},ts:e.ts,found:true,stale:blrStale(e.ts)};
}
function blrOldNote(r){
  if(!r.stale)return '';
  const ms=Date.now()-Date.parse(r.ts),when=ms>864e5?'on '+new Date(r.ts).toLocaleString([],{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):(typeof plAgo==='function'?plAgo(r.ts):r.ts);
  return '<div class="blrold"><b>Not live.</b> The last BAS reading came in '+esc(when)+', so the drawing is stopped and shows those last values. New readings arrive when the BAS scanner on the HVAC PC is running.</div>';
}
const blrN=v=>v==null||isNaN(+v)?null:+v;
const blrT=v=>v==null?'--':(Math.round(v*10)/10).toFixed(1)+'°F';
const blrOn=v=>v==null?'--':(+v>=1?'ON':'OFF');
function blrState(x,n){
  const a=blrN(x['b'+n+'_alarm']),st=blrN(x['b'+n+'_status']),f=blrN(x['b'+n+'_fire']),c=blrN(x['b'+n+'_cmd']);
  if(a!=null&&a>=1)return ['bad','ALARM'];
  if((f!=null&&f>2)||st>=1)return ['run','FIRING'+(f!=null&&f>2?' '+Math.round(f)+'%':'')];
  if(st==null&&f==null&&c==null)return ['','NO DATA'];
  return ['idle',c>=1?'CALLED, NOT FIRING':'IDLE'];
}

/* ---------- drawing ---------- */
function blrBoilerSvg(x,y,label,state,fire){
  const on=state==='run',bad=state==='bad',k=Math.max(.35,Math.min(1,(fire||60)/100));
  return '<g transform="translate('+x+','+y+')">'+
    '<rect x="26" y="-30" width="16" height="32" fill="#7d8b9c"/>'+(on?[0,1,2].map(i=>'<circle class="blr-steam" style="animation-delay:'+(i*.8)+'s" cx="34" cy="-34" r="7" fill="#c7d3e0"/>').join(''):'')+
    '<rect x="0" y="0" width="68" height="96" rx="8" fill="#2a3e5c" stroke="'+(bad?'#ff5a47':'#0b1a33')+'" stroke-width="'+(bad?3:2)+'"/>'+
    '<rect x="5" y="5" width="58" height="18" rx="4" fill="#0b1a33"/><text x="34" y="18" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">'+label+'</text>'+
    '<rect x="12" y="32" width="44" height="40" rx="6" fill="#120a05" stroke="#55657a" stroke-width="2"/>'+
    (on?'<g transform="translate(34,70) scale('+k+')">'+
      '<path class="pl-flame" d="M-14 0 C-16 -14 -6 -18 -8 -30 C0 -22 6 -18 4 -8 C8 -12 10 -16 12 -22 C16 -12 16 -4 14 0Z" fill="#ff8a2a"/>'+
      '<path class="pl-flame pl-flame2" d="M-8 0 C-9 -9 -2 -12 -3 -20 C3 -14 6 -10 5 -4 C7 -6 8 -9 9 -12 C11 -6 10 -2 8 0Z" fill="#ffd25e"/></g>':'')+
    '<circle cx="56" cy="86" r="5" fill="'+(bad?'#ff5a47':on?'#ffb347':'#5d6b7d')+'"/>'+
  '</g>';
}
function blrDhwSvg(x){
  const tank=blrN(x.tank),sp=blrN(x.tank_sp),s1=blrState(x,1),s2=blrState(x,2),rc=blrN(x.recirc)>=1,lead=blrN(x.lead);
  const lvl=tank==null?0:Math.max(.08,Math.min(1,(tank-80)/(150-80)));
  const col=tank==null?'#5d6b7d':tank<110?'#3d8fd6':tank<120?'#e0a83b':'#e2603a';
  const flowOn=s1[0]==='run'||s2[0]==='run';
  return '<svg viewBox="0 0 640 300" role="img" aria-label="Domestic hot water drawing">'+
    '<defs><linearGradient id="blrTank" x1="0" x2="1"><stop offset="0" stop-color="#8fa2b8"/><stop offset=".5" stop-color="#d7e0ea"/><stop offset="1" stop-color="#8fa2b8"/></linearGradient></defs>'+
    '<text x="20" y="28" font-size="13" font-weight="800" fill="#b8c7da" letter-spacing=".5">DOMESTIC HOT WATER</text>'+
    // pipes boilers -> tank
    '<path d="M74 266 V280 H270 V200 H300" fill="none" stroke="#44536a" stroke-width="8"/><path class="blr-flow'+(s1[0]==='run'?'':' stop')+'" d="M74 266 V280 H270 V200 H300" fill="none" stroke="#ffb07a" stroke-width="4"/>'+
    '<path d="M184 266 V272 H262 V170 H300" fill="none" stroke="#44536a" stroke-width="8"/><path class="blr-flow'+(s2[0]==='run'?'':' stop')+'" d="M184 266 V272 H262 V170 H300" fill="none" stroke="#ffb07a" stroke-width="4"/>'+
    blrBoilerSvg(40,170,'BLR 1'+(lead===1?' ★':''),s1[0],blrN(x.b1_fire))+blrBoilerSvg(150,170,'BLR 2'+(lead===2?' ★':''),s2[0],blrN(x.b2_fire))+
    // tank
    '<rect x="300" y="60" width="120" height="210" rx="40" fill="url(#blrTank)" stroke="#0b1a33" stroke-width="2"/>'+
    '<clipPath id="blrTankClip"><rect x="306" y="66" width="108" height="198" rx="36"/></clipPath>'+
    '<g clip-path="url(#blrTankClip)"><rect x="300" y="'+(264-198*lvl).toFixed(0)+'" width="120" height="'+(198*lvl+10).toFixed(0)+'" fill="'+col+'" opacity=".78"/></g>'+
    '<text x="360" y="155" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" stroke="#0b1a33" stroke-width="3" paint-order="stroke">'+(tank==null?'--':Math.round(tank)+'°')+'</text>'+
    '<text x="360" y="178" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" stroke="#0b1a33" stroke-width="3" paint-order="stroke">'+(sp==null?'TANK':'SP '+Math.round(sp)+'°')+'</text>'+
    // out to building + recirc
    '<path d="M420 100 H600" fill="none" stroke="#44536a" stroke-width="8"/><path class="blr-flow'+(rc||flowOn?'':' stop')+'" d="M420 100 H600" fill="none" stroke="'+col+'" stroke-width="4"/>'+
    '<text x="600" y="88" text-anchor="end" font-size="12" font-weight="700" fill="#b8c7da">TO KITCHENS AND LOCKERS</text>'+
    '<path d="M600 230 H420" fill="none" stroke="#44536a" stroke-width="8"/><path class="blr-flow'+(rc?'':' stop')+'" d="M600 230 H420" fill="none" stroke="#7fb0de" stroke-width="4"/>'+
    '<g transform="translate(510,230)"><circle r="17" fill="#2a3e5c" stroke="#0b1a33" stroke-width="2"/><g class="blr-spin'+(rc?'':' stop')+'"><path d="M0 -11 L4 0 L0 11 L-4 0Z M-11 0 L0 4 L11 0 L0 -4Z" fill="'+(rc?'#4ee08f':'#7f97b5')+'"/></g></g>'+
    '<text x="510" y="268" text-anchor="middle" font-size="11.5" font-weight="700" fill="#b8c7da">RECIRC '+(x.recirc==null?'--':rc?'ON':'OFF')+'</text>'+
  '</svg>';
}
function blrHeatSvg(x){
  const s1=blrState(x,1),s2=blrState(x,2),hws=blrN(x.hws),hwr=blrN(x.hwr),r1=s1[0]==='run',r2=s2[0]==='run';
  // water moves when the pump says so; with no pump point, when a boiler fires
  const pump=x.hw_pump!=null?blrN(x.hw_pump)>=1:(r1||r2);
  const tc=t=>t==null?'#5d6b7d':t>150?'#e2603a':t>130?'#e0a83b':'#3d8fd6';
  return '<svg viewBox="0 0 640 260" role="img" aria-label="Heating boiler drawing">'+
    '<text x="20" y="28" font-size="13" font-weight="800" fill="#b8c7da" letter-spacing=".5">HEATING HOT WATER · CENTRAL PLANT</text>'+
    blrBoilerSvg(70,120,'B-1',s1[0],blrN(x.b1_fire))+blrBoilerSvg(190,120,'B-2',s2[0],blrN(x.b2_fire))+
    '<path d="M104 120 V90 H224 V120 M164 90 V70 H600" fill="none" stroke="#44536a" stroke-width="8"/>'+
    '<path class="blr-flow'+(pump&&r1?'':' stop')+'" d="M104 120 V90 H164" fill="none" stroke="'+tc(hws)+'" stroke-width="4"/>'+
    '<path class="blr-flow'+(pump&&r2?'':' stop')+'" d="M224 120 V90 H164" fill="none" stroke="'+tc(hws)+'" stroke-width="4"/>'+
    '<path class="blr-flow'+(pump?'':' stop')+'" d="M164 90 V70 H600" fill="none" stroke="'+tc(hws)+'" stroke-width="4"/>'+
    '<path d="M600 236 H104 V216 M224 236 V216" fill="none" stroke="#44536a" stroke-width="8"/>'+
    '<path class="blr-flow'+(pump?'':' stop')+'" d="M600 236 H104 V216" fill="none" stroke="'+tc(hwr)+'" stroke-width="4"/>'+
    '<path class="blr-flow'+(pump?'':' stop')+'" d="M224 236 V216" fill="none" stroke="'+tc(hwr)+'" stroke-width="4"/>'+
    '<g transform="translate(420,236)"><circle r="17" fill="#2a3e5c" stroke="#0b1a33" stroke-width="2"/><g class="blr-spin'+(pump?'':' stop')+'"><path d="M0 -11 L4 0 L0 11 L-4 0Z M-11 0 L0 4 L11 0 L0 -4Z" fill="'+(pump?'#4ee08f':'#7f97b5')+'"/></g></g>'+
    '<text x="600" y="58" text-anchor="end" font-size="13" font-weight="800" fill="#fff">SUPPLY '+blrT(hws)+'</text>'+
    '<text x="600" y="224" text-anchor="end" font-size="13" font-weight="800" fill="#fff">RETURN '+blrT(hwr)+'</text>'+
    '<text x="420" y="214" text-anchor="middle" font-size="11.5" font-weight="700" fill="#b8c7da">HW PUMP '+(x.hw_pump==null?'--':pump?'ON':'OFF')+'</text>'+
    (x.hws_sp!=null?'<text x="600" y="100" text-anchor="end" font-size="12" font-weight="700" fill="#b8c7da">SETPOINT '+blrT(blrN(x.hws_sp))+'</text>':'')+
  '</svg>';
}

/* ---------- cards ---------- */
function blrCard(title,x,n,extra){
  const [cls,txt]=blrState(x,n);
  const rows=[['Request',x['b'+n+'_cmd']==null?'--':blrOn(x['b'+n+'_cmd'])],['Status',x['b'+n+'_status']==null?'--':blrOn(x['b'+n+'_status'])],
    ['Firing rate',x['b'+n+'_fire']==null?'--':Math.round(x['b'+n+'_fire'])+'%'],['Alarm',x['b'+n+'_alarm']==null?'--':(+x['b'+n+'_alarm']>=1?'ACTIVE':'none')]].concat(extra||[]);
  return '<div class="blrc '+cls+'"><h4>'+esc(title)+'</h4><div class="st">'+txt+'</div><div class="rows">'+rows.map(([l,v])=>'<div><span>'+l+'</span><b>'+v+'</b></div>').join('')+'</div></div>';
}
function blrMissing(id,x,roles){
  // firing rate, lead, setpoints and outside air are often not on the BAS; don't nag about them
  const miss=roles.filter(r=>x[r[0]]==null&&!/_fire$|^(lead|hws_sp|tank_sp|sys_sp|oat|fire)$/.test(r[0])).map(r=>r[1]);
  if(PLMODE==='demo'||!miss.length)return '';
  const mgr=typeof isMgr==='function'&&isMgr();
  return '<div class="blrmiss">No reading yet for: '+esc(miss.join(', '))+'. '+(mgr?'Tap <b>Fix BAS points</b> and pick the right point for each one.':'A manager can match these to BAS points.')+'</div>';
}
function blrFixBtn(id){return PLMODE==='demo'?'':'<button class="btn-2" onclick="blrFix(\''+id+'\')">'+(typeof isMgr==='function'&&isMgr()?'Fix BAS points':'BAS points')+'</button>'}
function blrFix(id){if(typeof eqOpen!=='function')return;if(!eqVals().some(e=>e.id===id)){toast('The server has not listed this equipment yet. Refresh in a minute.');return}eqOpen(id)}
function blrAgo(ts){return ts&&ts!=='demo'&&typeof plAgo==='function'?'Updated '+plAgo(ts):''}

/* ---------- views ---------- */
function blrFig(svg,r){return '<div class="blrfig'+(r.stale?' blrstale':'')+'">'+svg+'</div>'}
function blrHasRpk(){return eqList().some(e=>e.id==='blr.commons')}
function blrViewHtml(view){
  const b3=window.H3&&H3.on();
  let h=(b3?'<div class="blr3">'+H3.holder('blr',view==='dhw'?'dhw':'heat',true)+'</div>':'')+'<div id="blrBody">'+blrInner(view)+'</div>';
  if(view!=='dhw') h+='<div class="eyebrow" style="margin:14px 2px 8px">Commons building</div>'+
    (b3&&blrHasRpk()?'<div class="blr3">'+H3.holder('eq','blr.commons',true)+'</div>':'')+'<div id="blrRpkBody">'+blrRpkInner()+'</div>';
  h+=blrTrendsHtml(view);
  BLRCH_T=Date.now();setTimeout(blrCharts,0);
  return h;
}
function blrInner(view){
  const roles=id=>(PL&&PL.equip_roles&&PL.equip_roles[id])||[];
  const d3=window.H3&&H3.on();
  if(view==='dhw'){
    const R=blrVals('dhw'),{v:x,ts,found}=R;
    const tank=blrN(x.tank),low=tank!=null&&tank>20&&tank<110&&!R.stale;
    return blrOldNote(R)+(d3?'':blrFig(blrDhwSvg(x),R))+
      (low?'<div class="plalm"><h4>DHW tank at '+blrT(tank)+'</h4><p>Below 110°F. Check that a boiler is firing and the lead boiler is not locked out.</p></div>':'')+
      '<div class="blrcards">'+blrCard('Boiler 1'+(blrN(x.lead)===1?' (lead)':''),x,1)+blrCard('Boiler 2'+(blrN(x.lead)===2?' (lead)':''),x,2)+
      '<div class="blrc '+(low?'bad':tank==null?'':'idle')+'"><h4>Tank</h4><div class="st">'+(tank==null?'NO DATA':low?'LOW':'OK')+'</div><div class="rows">'+
        [['Tank temp',blrT(tank)],['Setpoint',blrT(blrN(x.tank_sp))],['Lead boiler',x.lead==null?'--':'Boiler '+Math.round(x.lead)],['Recirc pump',blrOn(x.recirc)]].map(([l,v])=>'<div><span>'+l+'</span><b>'+v+'</b></div>').join('')+'</div></div></div>'+
      '<div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div class="eyebrow" style="margin:0">Domestic hot water · '+(found?esc(blrAgo(ts))||'from the BAS':'waiting for the BAS scan')+'</div>'+blrFixBtn('dhw')+'</div>'+
      blrMissing('dhw',x,roles('dhw'))+
      '<div class="dim" style="font-size:12.5px;margin-top:6px">Separate from heating hot water. On 11/14 the Compass alarm light followed whichever boiler was idle, so a red alarm here can be the mis-mapped point and not a real fault. Check the boiler display before resetting.</div></div>';
  }
  const H=blrVals('blr.heat'),x=H.v;
  return blrOldNote(H)+(d3?'':blrFig(blrHeatSvg(x),H))+
    '<div class="blrcards">'+blrCard('Boiler B-1',x,1)+blrCard('Boiler B-2',x,2)+
    '<div class="blrc '+(x.hws==null?'':'idle')+'"><h4>Heating loop</h4><div class="st">'+(x.hws==null?'NO DATA':blrT(blrN(x.hws))+' SUPPLY')+'</div><div class="rows">'+
      [['Supply',blrT(blrN(x.hws))],['Return',blrT(blrN(x.hwr))],['Setpoint',blrT(blrN(x.hws_sp))],['HW pump',blrOn(x.hw_pump)],['Outside air',blrT(blrN(x.oat))]].map(([l,v])=>'<div><span>'+l+'</span><b>'+v+'</b></div>').join('')+'</div></div></div>'+
    '<div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div class="eyebrow" style="margin:0">Central plant heating · '+(H.found?esc(blrAgo(H.ts))||'from the BAS':'waiting for the BAS scan')+'</div>'+blrFixBtn('blr.heat')+'</div>'+blrMissing('blr.heat',x,roles('hwplant'))+'</div>';
}
/* Commons Raypak: drawing (2D, or the 3D unit above it) and its card. */
function blrRpkInner(){
  const roles=id=>(PL&&PL.equip_roles&&PL.equip_roles[id])||[];
  const C=blrVals('blr.commons'),c=C.v,cerr=blrN(c.err),cbad=cerr!=null&&cerr>=1&&!(blrN(c.fire)>2);
  const d3=window.H3&&H3.on()&&blrHasRpk();
  const svg=typeof eqRaypakSvg==='function'?'<svg viewBox="0 0 260 110" role="img" aria-label="Commons Raypak drawing" style="max-height:300px">'+(typeof EQG!=='undefined'?EQG:'')+eqRaypakSvg(c)+'</svg>':'';
  // one 'not live' note is enough when the heating plant above went quiet too
  return (C.stale&&!blrVals('blr.heat').stale?blrOldNote(C):'')+(d3||!svg?'':blrFig(svg,C))+
    '<div class="blrcards"><div class="blrc '+(cbad?'bad':blrN(c.fire)>2?'run':c.sys_supply==null?'':'idle')+'"><h4>Commons Raypak (Mech 101)</h4><div class="st">'+(cbad?'ERROR '+Math.round(cerr):blrN(c.fire)>2?'FIRING '+Math.round(c.fire)+'%':c.sys_supply==null?'NO DATA':'IDLE')+'</div><div class="rows">'+
      [['System supply',blrT(blrN(c.sys_supply))],['Target',blrT(blrN(c.sys_sp))],['To building',blrT(blrN(c.bldg_supply))],['From building',blrT(blrN(c.bldg_return))],['Boiler outlet / inlet',blrT(blrN(c.blr_hws))+' / '+blrT(blrN(c.blr_hwr))],
       ['Boiler flow',c.flow==null?'--':(Math.round(c.flow*10)/10)+' gpm'],['Boiler pump',blrOn(c.pump)],['Error code',c.err==null?'--':Math.round(c.err)||'none']].map(([l,v])=>'<div><span>'+l+'</span><b>'+v+'</b></div>').join('')+'</div>'+
      (cbad?'<div class="blrmiss" style="color:var(--rose)">Holding off. Error 59 on this boiler was the broken pump coupler (Nov 14): confirm the pump is moving water.</div>':'')+
      '<div class="blrmiss">'+(C.found?esc(blrAgo(C.ts))||'From the BAS':'Waiting for the BAS scan')+'</div>'+
      '<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn" onclick="rtOpen()">Trend log</button>'+blrFixBtn('blr.commons')+'</div>'+blrMissing('blr.commons',c,roles('raypak'))+'</div></div>';
}

/* ---------- trends (12/11) ----------
   p: server key prefix. alt: a second key to use when the first has no
   readings (status on/off as 0 or 100 when there is no firing-rate point). */
const BLR_CH={
  heat:{n:'Heating loop, central plant',p:'blr.heat.',S:[['hws','Supply','#d2452b'],['hwr','Return','#e9a23b'],['hws_sp','Setpoint','#9aa3ad']],alt:[['hws','hws'],['hwr','hwr']]},
  heatfire:{n:'Boilers B-1 and B-2 firing (%)',p:'blr.heat.',S:[['b1_fire','B-1','#e2603a'],['b2_fire','B-2','#3d8fd6']],alt:[['b1_fire','blr.heat.b1_status',100],['b2_fire','blr.heat.b2_status',100]]},
  rpk:{n:'Commons Raypak',p:'blr.commons.',S:[['sys_supply','System supply','#e2603a'],['bldg_return','From building','#3d8fd6'],['sys_sp','Target','#9aa3ad'],['blr_hws','Boiler outlet','#a3372a']]},
  rpkfire:{n:'Commons Raypak firing (%)',p:'blr.commons.',S:[['fire','Firing rate','#e2603a']]},
  dhw:{n:'Domestic hot water tank',p:'dhw.',S:[['tank','Tank','#e2603a'],['tank_sp','Setpoint','#9aa3ad']]},
  dhwfire:{n:'Boilers 1 and 2 firing (%)',p:'dhw.',S:[['b1_fire','Boiler 1','#e2603a'],['b2_fire','Boiler 2','#3d8fd6']],alt:[['b1_fire','dhw.b1_status',100],['b2_fire','dhw.b2_status',100]]}
};
let BLRCH_T=0, BLRTL=null;
function blrTrendsHtml(view){
  const ids=view==='dhw'?['dhw','dhwfire']:['heat','heatfire','rpk','rpkfire'];
  return '<div class="panel" style="margin-top:12px"><div class="plbar" style="justify-content:space-between;display:flex;align-items:center;gap:8px;flex-wrap:wrap"><div class="eyebrow" style="margin:0">Trends</div>'+plRangeHtml('blrCharts')+'</div>'+
    ids.map(id=>'<div class="blrch"><h4 style="display:flex;justify-content:space-between;align-items:center;gap:8px">'+esc(BLR_CH[id].n)+(/^rpk/.test(id)&&typeof rtOpen==='function'?'<button class="btn-2" style="min-height:30px;padding:0 10px;font-size:12.5px" onclick="rtOpen()">Trend log ›</button>':'')+'</h4><div class="pllegend" id="blrLeg-'+id+'"></div><div class="plstats" id="blrSt-'+id+'"></div><div class="plchart"><svg id="blrCh-'+id+'"></svg></div><div class="blrsrc" id="blrSrc-'+id+'"></div></div>').join('')+'</div>';
}
/* Demo history: built from the plant simulation's minutes so the ranges work. */
function blrDemoRows(id){
  const src=typeof PLHIST!=='undefined'?PLHIST:[];
  return src.map(r=>{const t=r.t,hh=(t%1440)/60,o={t};
    if(id==='heat'){o.hws=r.hws;o.hwr=r.hwr;o.hws_sp=160-Math.max(0,Math.min(25,15*1.2))}
    else if(id==='heatfire'){const f=Math.max(0,Math.min(100,(160-r.hws)*9+35));o.b1_fire=f>5?f:0;o.b2_fire=f>70?f-30:0}
    else if(id==='rpk'){o.sys_supply=126+Math.sin(hh)*2;o.bldg_return=112+Math.sin(hh*.7+1)*3;o.sys_sp=127;o.blr_hws=138+Math.sin(hh*1.3)*4}
    else if(id==='rpkfire'){o.fire=Math.max(0,42+Math.sin(hh*1.3)*30)}
    else{const tank=125+5*Math.sin(t/53)+2*Math.sin(t/11);
      if(id==='dhw'){o.tank=tank;o.tank_sp=125}else{o.b1_fire=tank<128?Math.min(100,(128-tank)*15):0;o.b2_fire=tank<121?Math.min(100,(121-tank)*20):0}}
    return o});
}
async function blrTrendLogs(){
  if(PLMODE==='demo')return [];
  if(BLRTL&&Date.now()-BLRTL.t<300000)return BLRTL.logs;
  try{const r=await api('/plant/bas/trendlogs');BLRTL={t:Date.now(),logs:r.logs||[]}}catch(e){BLRTL={t:Date.now(),logs:[]}}
  return BLRTL.logs;
}
function blrSrcText(c,logs){
  if(PLMODE==='demo')return 'Simulated history.';
  const keys=new Set(c.S.map(([k])=>c.p+k).concat((c.alt||[]).map(a=>a[1])));
  const mine=logs.filter(l=>String(l.keys||'').split(',').some(k=>keys.has(k))&&l.first_ts);
  if(!mine.length)return 'History is what Clubhouse IQ recorded from the BAS. No controller trend logs have been loaded for these points yet.';
  const d=s=>new Date(s).toLocaleDateString([],{month:'short',day:'numeric'});
  const a=mine.reduce((m,l)=>l.first_ts<m?l.first_ts:m,mine[0].first_ts),b=mine.reduce((m,l)=>l.last_ts>m?l.last_ts:m,mine[0].last_ts);
  return 'Includes the controllers\' own trend logs from '+d(a)+' to '+d(b)+'.';
}
async function blrCharts(){
  BLRCH_T=Date.now();
  const logs=await blrTrendLogs();
  for(const id of Object.keys(BLR_CH)) if($('blrCh-'+id)) await blrDrawChart(id,logs);
}
async function blrDrawChart(id,logs){
  const c=BLR_CH[id],svg=$('blrCh-'+id);if(!svg)return;
  const keys=c.S.map(([k])=>[k,c.p+k]).concat((c.alt||[]).map(([k,sk,sc])=>[k+'~',sk,sc]));
  const TD=await plTrendData(keys,PLMODE==='demo'?blrDemoRows(id):null,v=>v>-100);
  if(!$('blrCh-'+id))return;
  const series=TD.series;
  c.S.forEach(([k])=>{if(!(series[k]||[]).length&&(series[k+'~']||[]).length)series[k]=series[k+'~']});
  $('blrLeg-'+id).innerHTML=c.S.map(([,n,col])=>'<span><i style="background:'+col+'"></i>'+esc(n)+'</span>').join('')+(TD.prev.length>1?'<span class="prev"><i></i>'+esc(c.S[0][1])+', '+esc(TD.prevName.toLowerCase())+'</span>':'');
  $('blrSt-'+id).innerHTML=plStatsHtml(c.S,series);
  $('blrSrc-'+id).textContent=blrSrcText(c,logs||[]);
  const W=svg.clientWidth||600,H=svg.clientHeight||190,all=c.S.flatMap(([k])=>series[k]||[]);
  if(all.length<2){svg.innerHTML='<text x="20" y="40" fill="var(--dim)" font-size="14">No readings in this window yet.</text>';return}
  // the axis spans the whole chosen range (not just the readings), so 7 and 30 days look different even when history is short
  const xs=all.map(p=>p[0]),dEnd=Math.max(...xs),x1=PLMODE==='demo'?dEnd:Math.max(dEnd,Date.now()),x0=PLMODE==='demo'?Math.min(...xs):x1-PLRANGE*3600e3,pv=TD.prev.filter(p=>p[0]>=x0&&p[0]<=x1);
  let lo=Math.min(...all.map(p=>p[1]),...pv.map(p=>p[1])),hi=Math.max(...all.map(p=>p[1]),...pv.map(p=>p[1]));const pad=(hi-lo)*.1||2;lo-=pad;hi+=pad;
  const L=34,R=8,T=8,B=24,X=v=>L+(W-L-R)*(v-x0)/((x1-x0)||1),Y=v=>T+(H-T-B)*(1-(v-lo)/(hi-lo));
  let o='';for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4;o+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v)+'" y2="'+Y(v)+'" stroke="var(--edge)"/><text x="'+(L-5)+'" y="'+(Y(v)+4)+'" text-anchor="end" font-size="11" fill="var(--dim)">'+v.toFixed(0)+'</text>'}
  for(let i=0;i<=3;i++){const v=x0+(x1-x0)*i/3;o+='<text x="'+X(v)+'" y="'+(H-6)+'" text-anchor="'+(i===0?'start':i===3?'end':'middle')+'" font-size="11" fill="var(--dim)">'+esc(plTLab(PLMODE==='demo'?Math.round(v):v))+'</text>'}
  o+=plPrevLine(TD.prev,X,Y,x0,x1);
  // a gap longer than an hour (BAS not reporting) breaks the line instead of joining across it
  const gap=PLMODE==='demo'?90:3600e3;
  c.S.forEach(([k,,col])=>{const s=series[k]||[];if(s.length<2)return;let seg=[],segs=[];
    s.forEach((p,i)=>{if(i&&p[0]-s[i-1][0]>gap){segs.push(seg);seg=[]}seg.push(p)});segs.push(seg);
    segs.forEach(g=>{if(g.length>1)o+='<polyline fill="none" stroke="'+col+'" stroke-width="2.2" points="'+g.map(p=>X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join(' ')+'"/>';else o+='<circle r="2" fill="'+col+'" cx="'+X(g[0][0]).toFixed(1)+'" cy="'+Y(g[0][1]).toFixed(1)+'"/>'})});
  svg.innerHTML=o;
}
let BLRKEY='';
function blrRefresh(){
  if(!(PLVIEW==='boilers'||PLVIEW==='dhw'))return;
  const b=$('blrBody');if(!b)return;
  // rebuild only when a shown value changes, so flames and flow don't restart every tick
  const r=o=>JSON.stringify(o,(k,v)=>typeof v==='number'?Math.round(v*2)/2:v);
  const st=id=>blrVals(id).stale?'s':'';
  const key=PLVIEW+r(blrVals('dhw').v)+r(blrVals('blr.heat').v)+r(blrVals('blr.commons').v)+st('dhw')+st('blr.heat')+st('blr.commons')+(typeof isMgr==='function'&&isMgr());
  if(key!==BLRKEY){BLRKEY=key;b.innerHTML=blrInner(PLVIEW);const rb=$('blrRpkBody');if(rb)rb.innerHTML=blrRpkInner()}
  if(Date.now()-BLRCH_T>(PLMODE==='demo'?15000:120000))blrCharts();
}
