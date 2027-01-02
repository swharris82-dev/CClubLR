/* Plant summary view (12/4). The default Plant > Overview.
   Built on high-performance HMI practice (ISA-101, Hollifield):
   - problems first, one line each, tap for the checks
   - gray by default; color only on values outside their normal range
   - every reading shows actual, setpoint, a normal-range bar and a 4-hour trace
   - the plant map (plant-map.js) sits on top as the centerpiece (12/5)
   - the full 2D / 3D drawing is one tap away under "Full drawing"
   Reads the same view model as the drawing (plView / plAlarms), so it works
   in demo and live. */
let PLOV=(()=>{try{return localStorage.getItem('plOv2')||'sum'}catch(e){return'sum'}})();
let PLS_HIST={t:0,series:{},busy:false};

(function(){const s=document.createElement('style');s.textContent=
'details.note.pldemo{display:block}.pldemo>summary{display:block;list-style:none;font-size:13.5px}.pldemo>summary::-webkit-details-marker{display:none}.pldemo .plbar select{flex:1;min-width:150px}'+
'.plsw{display:inline-flex;border:1.5px solid var(--edge);border-radius:10px;overflow:hidden;flex:none}'+
'.plsw button{border:0;background:var(--panel);min-height:40px;padding:0 14px;font-weight:700;font-size:13.5px;color:var(--mid);cursor:pointer;border-left:1px solid var(--edge)}'+
'.plsw button:first-child{border-left:0}.plsw button.on{background:var(--ice);color:#fff}'+
'.pshd{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}'+
'.pshd .big{font-size:18px;font-weight:800;color:var(--text)}.pshd .sub{font-size:12.5px;color:var(--dim);margin-top:2px}'+
'.psbadge{font-size:13px;font-weight:800;padding:6px 12px;border-radius:99px;background:#E4F3EC;color:var(--mint);white-space:nowrap}'+
'.psbadge.warn{background:#FBF1DC;color:#8A5A00}.psbadge.bad{background:#FBEBE9;color:var(--rose)}'+
/* compact alarm rows (also used under the drawing) */
'details.plalm{padding:0;border-left-width:5px}details.plalm>summary{list-style:none;cursor:pointer;display:flex;align-items:flex-start;gap:9px;padding:10px 12px}'+
'details.plalm>summary::-webkit-details-marker{display:none}'+
'details.plalm>summary .ti{flex:1;min-width:0}details.plalm>summary b{display:block;font-size:14.5px;line-height:1.3}'+
'details.plalm>summary .m{margin:2px 0 0}details.plalm>summary .chev{flex:none;color:var(--dim);font-size:13px;transition:transform .2s;margin-top:2px}'+
'details.plalm[open]>summary .chev{transform:rotate(90deg)}details.plalm .bd{padding:0 12px 12px 12px}'+
'.plalm .sev{flex:none;width:10px;height:10px;border-radius:50%;margin-top:5px;background:#D99A06}.plalm:not(.pl-warn) .sev{background:var(--rose)}'+
'.psmore{width:100%;margin-top:4px}'+
/* loop rows */
'.psloop .eyebrow{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}'+
'.pschips{display:flex;gap:6px;flex-wrap:wrap}.pschip{font-size:12px;font-weight:700;padding:3px 9px;border-radius:99px;background:var(--deep);border:1px solid var(--edge);color:var(--mid);white-space:nowrap}'+
'.pschip.run{color:var(--text)}.pschip.run::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--mint);margin-right:5px;vertical-align:1px}'+
'.pschip.warn{background:#FBF1DC;border-color:#E8C77A;color:#8A5A00}.pschip.bad{background:#FBEBE9;border-color:#E9A79F;color:var(--rose)}'+
'.pshead,.psrow{display:grid;grid-template-columns:minmax(0,1.5fr) 74px 66px minmax(70px,1.3fr) 96px;align-items:center;gap:10px}'+
'.pshead{font-size:11px;color:var(--dim);font-weight:700;padding:2px 0 4px}.pshead span:nth-child(2),.pshead span:nth-child(3){text-align:right}'+
'.psrow{padding:8px 0;border-top:1px solid var(--edge);cursor:pointer}.psrow:hover .pl{color:var(--text)}'+
'.psrow .pl{font-size:14px;color:var(--mid);font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
'.psrow .pv{font-size:19px;font-weight:800;color:var(--text);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.psrow .pv small{font-size:12px;font-weight:600;color:var(--dim);margin-left:2px}'+
'.psrow .ps{font-size:12.5px;color:var(--dim);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}'+
'.psrow.warn .pv{color:#A66A00}.psrow.bad .pv{color:var(--rose)}'+
'.psbar{position:relative;height:8px;border-radius:4px;background:var(--deep);border:1px solid var(--edge)}'+
'.psbar .band{position:absolute;top:-1px;bottom:-1px;background:#C9D3DF;border-radius:4px}'+
'.psbar .sp{position:absolute;top:-4px;width:2px;height:14px;background:var(--mid);opacity:.6}'+
'.psbar .mk{position:absolute;top:-5px;width:4px;height:16px;margin-left:-2px;border-radius:2px;background:var(--text);transition:left .6s}'+
'.psrow.warn .mk{background:#D99A06}.psrow.bad .mk{background:var(--rose)}'+
'.psrow svg{display:block;width:96px;height:24px}'+
'.psnote{font-size:12px;color:var(--dim);margin-top:6px}'+
'@media(max-width:560px){.pshead{display:none}.psrow{grid-template-columns:minmax(0,1fr) auto auto;grid-template-areas:"l v s" "b b k";row-gap:6px}'+
'.psrow .pl{grid-area:l}.psrow .pv{grid-area:v}.psrow .ps{grid-area:s;min-width:52px}.psrow .psbar{grid-area:b}.psrow svg{grid-area:k;width:84px}}'+
'@media(prefers-reduced-motion:reduce){.psbar .mk{transition:none}}';
document.head.appendChild(s)})();

function plOvSwitchHtml(){
  return '<span class="plsw" role="group" aria-label="Plant view"><button class="'+(PLOV==='sum'?'on':'')+'" onclick="plSetOv(\'sum\')">Plant</button><button class="'+(PLOV==='draw'?'on':'')+'" onclick="plSetOv(\'draw\',1)">'+(window.H3&&H3.webgl&&H3.webgl()?'3D plant':'Full drawing')+'</button></span>';
}
function plSetOv(v,threeD){PLOV=v;try{localStorage.setItem('plOv2',v)}catch(e){}if(threeD&&window.H3&&H3.setPlant&&!H3.plantOn()){H3.setPlant(1);return}plBuilt='';drawPlant()}

/* ---------- row definitions ----------
   Each row: label, value, unit, setpoint (or null), normal band [lo,hi],
   bar scale [min,max], severity, history key, decimals, tap target. */
function plSumRows(V){
  const run=!!V.run, dt=V.chwr!=null&&V.lchw!=null?V.chwr-V.lchw:null;
  const sp=PLMODE==='demo'?(PLSIM?PLSIM.sp:44):(()=>{const p=(PL.points||[]).find(x=>x.key==='chw_sp');return p&&p.value!=null&&+p.value>30?+p.value:null})();
  const sev=(v,lo,hi,bad)=>v==null?'':bad&&bad(v)?'bad':(v<lo||v>hi)?'warn':'';
  const chw=[
    {l:'Leaving chiller',v:V.lchw,u:'°F',sp,band:sp!=null?[sp-2,sp+3]:[40,48],sc:[34,60],k:'lchwt',s:run?sev(V.lchw,sp!=null?sp-2:40,sp!=null?sp+3:48,v=>v<40):''},
    {l:'Supply to building',v:V.chws,u:'°F',band:[40,50],sc:[34,62],k:'chws',s:sev(V.chws,38,50,v=>V.phx&&v>50)},
    {l:'Return from building',v:V.chwr,u:'°F',band:[50,58],sc:[36,66],k:'chwr',s:''},
    {l:'Delta T',v:dt,u:'°F',sp:10,band:[5,14],sc:[0,18],k:null,s:run&&V.fla>45&&V.flow>300&&dt!=null&&dt<5?'warn':''},
    {l:'Building flow',v:V.flow,u:'gpm',band:[250,650],sc:[0,900],k:'chw_gpm',d:0,s:V.chwp&&V.flow!=null&&V.flow<150?'bad':''},
    {l:'Chiller motor',v:V.fla==null?null:run?V.fla:0,u:'% FLA',band:[30,90],sc:[0,105],k:'fla_pct',d:0,s:V.fla>95?'warn':''}
  ];
  const tsp=V.oaWb!=null?Math.max(70,V.oaWb+5):null;
  const cw=[
    {l:'Condenser to chiller',v:V.ecwt,u:'°F',sp:run?tsp:null,band:[60,85],sc:[45,100],k:'ecwt',s:run&&V.ecwt!=null&&V.ecwt<55?'warn':''},
    {l:'Condenser from chiller',v:V.lcwt,u:'°F',band:[65,95],sc:[45,105],k:'lcwt',s:''},
    {l:'Tower fan drive',v:V.hz,u:'Hz',sp:V.sig!=null?V.sig*.6:null,band:[0,60],sc:[0,60],k:'tower_hz',d:0,s:V.sig!=null&&V.hz!=null&&Math.abs(V.sig*.6-V.hz)>10?'warn':''},
    {l:'Outside wet bulb',v:V.oaWb,u:'°F',band:null,sc:[20,85],k:'oa_wb',d:0,s:''}
  ];
  const hwOn=V.hwp!==false&&V.hwp!=null;
  const hw=[
    {l:'Hot water supply',v:V.hws,u:'°F',band:[120,180],sc:[60,190],k:'hws',d:0,s:V.hws!=null&&V.hws<120&&hwOn?'bad':''},
    {l:'Hot water return',v:V.hwr,u:'°F',band:[100,170],sc:[60,190],k:'hwr',d:0,s:''},
    {l:'Hot water flow',v:V.hwFlow,u:'gpm',band:[20,120],sc:[0,140],k:'hw_gpm',d:0,s:hwOn&&V.hwFlow!=null&&V.hwFlow<5?'bad':''}
  ];
  const oth=[
    {l:'Walk-in cooler',v:V.walk,u:'°F',sp:36,band:[33,41],sc:[25,55],k:'walkin_temp',s:V.walk>41?'bad':''}
  ].concat(typeof plBoxSumRows==='function'?plBoxSumRows(V):[]);
  /* Commons Raypak (Mech 101), its own heating loop */
  const C=typeof blrVals==='function'?blrVals('blr.commons').v||{}:{}, n=v=>v==null||v===''||isNaN(+v)?null:+v;
  const rk='blr.commons.', rFlow=n(C.flow), rPump=n(C.pump)!=null?n(C.pump)>=1:null, rsp=n(C.sys_sp);
  const com=[
    {l:'Commons system supply',v:n(C.sys_supply),u:'°F',sp:rsp,band:rsp!=null?[rsp-8,rsp+8]:[110,180],sc:[60,190],k:rk+'sys_supply',d:0,s:''},
    {l:'To Commons building',v:n(C.bldg_supply),u:'°F',band:[100,180],sc:[60,190],k:rk+'bldg_supply',d:0,s:''},
    {l:'From Commons building',v:n(C.bldg_return),u:'°F',band:[80,170],sc:[60,190],k:rk+'bldg_return',d:0,s:''},
    {l:'Raypak outlet',v:n(C.blr_hws),u:'°F',band:[110,190],sc:[60,200],k:rk+'blr_hws',d:0,s:''},
    {l:'Raypak inlet',v:n(C.blr_hwr),u:'°F',band:[100,180],sc:[60,200],k:rk+'blr_hwr',d:0,s:''},
    {l:'Raypak flow',v:rFlow,u:'gpm',band:[10,60],sc:[0,80],k:rk+'flow',d:1,s:rPump&&rFlow!=null&&rFlow<5?'bad':''},
    {l:'Raypak firing rate',v:n(C.fire),u:'%',band:[0,100],sc:[0,100],k:rk+'fire',d:0,s:''}
  ];
  if(V.phx)oth.push({l:'PHX-1 CHW in',v:V.phxIn,u:'°F',band:[40,60],sc:[34,70],k:null,s:''},{l:'PHX-1 CHW out',v:V.phxOut,u:'°F',band:[40,52],sc:[34,70],k:null,s:V.chws>50?'bad':''});
  return {chw,cw,hw,com,oth};
}
function plSumChips(V){
  const c=(t,cls)=>({t,cls});
  const ch=V.fault?c('Chiller tripped','bad'):V.run?c('Chiller run'+(V.fla!=null?' · '+Math.round(V.fla)+'%':''),'run'):c('Chiller off','');
  const st=V.starts1h!=null&&V.starts1h>=3?c(V.starts1h+' starts last hr','warn'):null;
  const hz=V.hz||0;
  const lk1=PLMODE==='demo'?V.bLock:V.bLock1, lk2=PLMODE==='demo'?V.bLock:V.bLock2;
  const b=(n,f,lk)=>lk?c('B-'+n+' lockout','bad'):f!=null&&f>2?c('B-'+n+' firing '+Math.round(f)+'%','run'):c('B-'+n+(f==null?' --':' idle'),'');
  return {
    chw:[ch,c('CHW pump'+(V.chwp?'':' off'),V.chwp?'run':''),st].filter(Boolean),
    cw:[c('CW pump'+(V.cwp?'':' off'),V.cwp?'run':''),c('Tower fan '+Math.round(hz)+' Hz',hz>1?'run':''),c(V.phx?'Free cooling on':'Free cooling off',V.phx?'run':'')],
    hw:[c('HW pump'+(V.hwp?'':V.hwp==null?' --':' off'),V.hwp?'run':''),b(1,V.b1,lk1),b(2,V.b2,lk2)],
    com:(()=>{const C=typeof blrVals==='function'?blrVals('blr.commons').v||{}:{}, n=v=>v==null||v===''||isNaN(+v)?null:+v;
      const f=n(C.fire),er=n(C.err),fl=n(C.flow),bad=er!=null&&er>=1&&!(f>2),pu=n(C.pump)!=null?n(C.pump)>=1:fl!=null?fl>1:null;
      return [bad?c('Raypak error '+Math.round(er),'bad'):f!=null&&f>2?c('Raypak firing '+Math.round(f)+'%','run'):c('Raypak'+(f==null?' --':' idle'),''),
        c('Boiler pump'+(pu==null?' --':pu?'':' off'),pu?'run':'')]})(),
    oth:[]
  };
}

/* ---------- html ---------- */
function plSumHtml(){
  const sec=(id,t,tap)=>'<div class="panel psloop" id="psL-'+id+'"><div class="eyebrow"><span'+(tap?' style="cursor:pointer" onclick="'+tap+'"':'')+'>'+t+(tap?' <span style="color:var(--ice)">›</span>':'')+'</span><span class="pschips" id="psC-'+id+'"></span></div>'+
    '<div class="pshead"><span></span><span>Now</span><span>Setpoint</span><span>Normal range</span><span>Last 4 hrs</span></div><div id="psR-'+id+'"></div></div>';
  return '<div class="panel pmap"><div class="pshd"><div><div class="big" id="psTitle">Central plant</div><div class="sub" id="psSub"></div></div><span class="psbadge" id="psBadge">--</span></div>'+(typeof plMapHtml==='function'?plMapHtml():'')+'</div>'+
    '<div class="panel" id="psAlmP"><div class="eyebrow">Needs attention <span id="plAlmN"></span></div><div id="plAlm"></div></div>'+
    sec('chw','Chilled water',"plSumTap('lchwt')")+sec('cw','Condenser water and tower',"plSumTap('ecwt')")+
    sec('hw','Heating hot water',"PLVIEW='boilers';plBuilt='';drawPlant()")+sec('com','Commons Raypak',"PLVIEW='boilers';plBuilt='';drawPlant()")+sec('oth','Walk-ins, coolers and free cooling',null)+
    (typeof ahuStripHtml==='function'?ahuStripHtml():'')+
    '<div class="panel"><details><summary class="eyebrow" style="cursor:pointer;margin:0">'+(PLMODE==='demo'?'Demo event log':'Alarm history')+'</summary><div class="pllog" id="plLog" style="margin-top:8px"></div></details></div>';
}

/* ---------- 4-hour traces ---------- */
const PLS_KEYS=['lchwt','chws','chwr','chw_gpm','fla_pct','ecwt','lcwt','tower_hz','oa_wb','hws','hwr','hw_gpm','walkin_temp','ref.101105-8.temp','blr.commons.sys_supply','blr.commons.bldg_supply','blr.commons.bldg_return','blr.commons.blr_hws','blr.commons.blr_hwr','blr.commons.flow','blr.commons.fire'];
function plSumHist(k){
  if(!k)return null;
  if(PLMODE==='demo'){const h=PLHIST.slice(-240);return h.map(r=>r[k]).filter(v=>v!=null&&!isNaN(v))}
  const s=PLS_HIST.series[k];return s?s.map(p=>p[1]):null;
}
async function plSumFetch(){
  if(PLMODE!=='live'||PLS_HIST.busy||Date.now()-PLS_HIST.t<5*60e3)return;
  PLS_HIST.busy=true;
  try{
    const out={};
    for(let i=0;i<PLS_KEYS.length;i+=6){const r=await api('/plant/trend?hours=4&keys='+PLS_KEYS.slice(i,i+6).join(','));Object.assign(out,r.series||{})}
    PLS_HIST={t:Date.now(),series:out,busy:false};if(PLVIEW==='plant'&&PLOV==='sum')plSumRefresh();
  }catch(e){PLS_HIST.busy=false;PLS_HIST.t=Date.now()}
}
function plSpark(ys,cls){
  if(!ys||ys.length<2)return '<svg viewBox="0 0 96 24" aria-hidden="true"></svg>';
  let lo=Math.min(...ys),hi=Math.max(...ys);const mr=Math.max(.6,Math.abs((lo+hi)/2)*.04);if(hi-lo<mr){const m=(hi+lo)/2;lo=m-mr/2;hi=m+mr/2}
  const n=ys.length,pts=ys.map((y,i)=>(i*94/(n-1)+1).toFixed(1)+','+(21-18*(y-lo)/(hi-lo)).toFixed(1)).join(' ');
  const col=cls==='bad'?'var(--rose)':cls==='warn'?'var(--soon)':'var(--c1)';
  const last=pts.split(' ').pop().split(',');
  return '<svg viewBox="0 0 96 24" aria-hidden="true"><polyline points="'+pts+'" fill="none" stroke="'+col+'" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><circle cx="'+last[0]+'" cy="'+last[1]+'" r="2.2" fill="'+col+'"/></svg>';
}
function plSumRowHtml(r){
  const d=r.d==null?1:r.d, has=r.v!=null&&!isNaN(r.v), [a,b]=r.sc, pos=v=>(Math.max(0,Math.min(1,(v-a)/(b-a)))*100).toFixed(1)+'%';
  const band=r.band?'<span class="band" style="left:'+pos(r.band[0])+';width:calc('+pos(r.band[1])+' - '+pos(r.band[0])+')"></span>':'';
  const spm=r.sp!=null?'<span class="sp" style="left:'+pos(r.sp)+'"></span>':'';
  const mk=has?'<span class="mk" style="left:'+pos(r.v)+'"></span>':'';
  const title=r.band?'Normal '+r.band[0]+' to '+r.band[1]+' '+r.u:'';
  return '<div class="psrow'+(r.s?' '+r.s:'')+'" onclick="plSumTap(\''+(r.k||'')+'\')" title="'+esc(title)+'">'+
    '<span class="pl">'+esc(r.l)+(r.sub?' <small style="font-weight:600;color:var(--dim)">'+esc(r.sub)+'</small>':'')+'</span><span class="pv">'+(has?(+r.v).toFixed(d):'--')+'<small>'+esc(r.u)+'</small></span>'+
    '<span class="ps">'+(r.sp!=null?(+r.sp).toFixed(r.d==null?1:r.d)+(r.u.startsWith('°')?'°':''):'--')+'</span>'+
    '<span class="psbar" aria-hidden="true">'+band+spm+mk+'</span>'+plSpark(r.hist||plSumHist(r.k),r.s)+'</div>';
}
/* tap a row: open its trend */
const PLS_TREND={lchwt:'chw',chws:'chw',chwr:'chw',chw_gpm:'chw',fla_pct:'motor',ecwt:'cw',lcwt:'cw',oa_wb:'cw',tower_hz:'tower',hws:'hw',hwr:'hw',hw_gpm:'hw',walkin_temp:'walkin'};
function plSumTap(k){if(k&&k.startsWith('box:')&&typeof plBoxSheet==='function'){plBoxSheet(k.slice(4));return}if(k&&k.startsWith('blr.commons.')){PLVIEW='boilers';plBuilt='';drawPlant();return}if(!k||!PLS_TREND[k])return;PLTREND=PLS_TREND[k];PLVIEW='trends';plBuilt='';drawPlant()}

/* ---------- refresh ---------- */
function plSumRefresh(){
  if(!$('psR-chw'))return;
  const V=plView(),A=plAlarms(),R=plSumRows(V),C=plSumChips(V);
  if(typeof plMapRefresh==='function')plMapRefresh(V,A);
  ['chw','cw','hw','com','oth'].forEach(id=>{
    if(!$('psR-'+id))return;
    $('psR-'+id).innerHTML=R[id].map(plSumRowHtml).join('');
    $('psC-'+id).innerHTML=C[id].map(c=>'<span class="pschip'+(c.cls?' '+c.cls:'')+'">'+esc(c.t)+'</span>').join('');
  });
  const crit=A.filter(a=>a.level==='critical').length,w=A.length-crit,bd=$('psBadge');
  bd.className='psbadge'+(crit?' bad':w?' warn':'');
  bd.textContent=crit?crit+' critical'+(w?' · '+w+' warn':''):w?w+' need a look':'All normal';
  $('psSub').textContent=(PLMODE==='demo'?'Demo · plant time '+V.clock:V.clock)+(V.oaDb!=null?' · outside '+plF(V.oaDb,0)+'°F, wet bulb '+plF(V.oaWb,0)+'°F':'');
  plSumFetch();
}
