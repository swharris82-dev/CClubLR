/* Plant > Commons Raypak (12/14).
   The Commons Building Raypak (VERSA IC, BAS devices 202001 and 201110) as
   its own machine on the Plant screen:
   - a detailed animated cutaway: burner flames sized by the firing rate, the
     finned-tube heat exchanger colored by water temperature, combustion
     blower, flue gas, gas valve, the Taco boiler pump with its coupler,
     flow sensor, the primary/secondary common pipe, system pumps and the
     Commons building, with water moving at a speed set by the real flow
   - every point on both controllers listed live, each one tap away from
     its trend
   - a trend chart for every chosen point, with range, yesterday overlay,
     low / avg / high and a tap readout
   Live roles come from bas.js equipment blr.commons; every other point is
   recorded as rpk.<dev>.<obj> (bas.js) and served by /api/plant/raypak. */
let RPK={pts:[],map:{},devs:[],t:0,busy:false,q:'',cyc:null};
let RPKSEL=(()=>{try{const s=JSON.parse(localStorage.getItem('ciq_rpk_sel')||'null');return Array.isArray(s)?s:null}catch(e){return null}})();
const RPK_DEF=['sys_supply','sys_sp','blr_hws','blr_hwr','flow','fire','err','pump','bldg_supply','bldg_return','cycles'];
const RPK_COL=['#e2603a','#3d8fd6','#a3372a','#e9a23b','#2fa37a','#8a63d2','#d2452b','#5b6b7d','#c0399b','#1f8fa3'];
let RPKCH_T=0;

(function(){const s=document.createElement('style');s.textContent=
  '.rpkfig{position:relative;border-radius:var(--r);overflow:hidden;background:radial-gradient(120% 90% at 30% 20%,#1b3560 0%,#0f2240 55%,#0a1830 100%);box-shadow:var(--shadow);margin-bottom:12px}'+
  '.rpkfig svg{display:block;width:100%;height:auto}@media(max-width:640px){.rpkfig{overflow-x:auto}.rpkfig svg{width:860px}}'+
  '.rpk-flow{fill:none;stroke:#fff;stroke-width:3;stroke-linecap:round;stroke-dasharray:2 16;opacity:0;animation:rpkflow 1.2s linear infinite}.rpk-flow.on{opacity:.85}'+
  '@keyframes rpkflow{to{stroke-dashoffset:-18}}'+
  '.rpk-spin{transform-box:fill-box;transform-origin:50% 50%;animation:rpkspin .6s linear infinite}.rpk-spin.stop{animation:none}@keyframes rpkspin{to{transform:rotate(360deg)}}'+
  '.rpk-fl{transform-box:fill-box;transform-origin:50% 100%;animation:rpkfl .35s ease-in-out infinite alternate}@keyframes rpkfl{from{transform:scaleY(.82) scaleX(1.05)}to{transform:scaleY(1.08) scaleX(.94)}}'+
  '.rpk-puff{opacity:0;animation:rpkpuff 2.4s ease-out infinite}@keyframes rpkpuff{0%{opacity:0;transform:translate(0,0) scale(.6)}20%{opacity:.5}100%{opacity:0;transform:translate(8px,-34px) scale(1.7)}}'+
  '.rpk-blink{animation:rpkblink 1s steps(2) infinite}@keyframes rpkblink{50%{opacity:.25}}'+
  '.rpk-glow{transition:opacity .8s}.rpkfig.stale *{animation-play-state:paused!important}.rpkfig.stale svg{filter:grayscale(.6)}'+
  '.rpk-b rect{fill:#0b1a31;fill-opacity:.88;stroke:#fff;stroke-opacity:.16}.rpk-b .l{font-size:10.5px;fill:#a9b8cc;font-weight:600}.rpk-b .v{font-size:15px;fill:#fff;font-weight:800;font-variant-numeric:tabular-nums}'+
  '.rpk-b.bad rect{stroke:#ff5a47;stroke-opacity:.95}.rpk-b.warn rect{stroke:#f0b43c;stroke-opacity:.95}.rpk-b{cursor:pointer}'+
  '.rpk-lbl{font-size:11px;fill:#cfd9e6;font-weight:700;letter-spacing:.04em}'+
  '.rpkpts{width:100%;border-collapse:collapse;font-size:13.5px}.rpkpts td,.rpkpts th{padding:7px 4px;border-top:1px solid var(--edge);text-align:left;vertical-align:middle}'+
  '.rpkpts th{font-size:12px;color:var(--dim);font-weight:700;background:var(--deep);position:sticky;top:0}.rpkpts td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;font-weight:700}'+
  '.rpkpts tr.dv td{background:var(--deep);font-weight:800;font-size:12.5px;color:var(--mid)}.rpkpts .o{font-size:11.5px;color:var(--dim)}'+
  '.rpkpts tr.pt{cursor:pointer}.rpkpts tr.pt:hover td{background:var(--deep)}.rpkst{border:1.5px solid var(--edge);background:var(--panel);border-radius:8px;min-height:32px;min-width:42px;font-weight:800;color:var(--dim);cursor:pointer}'+
  '.rpkst.on{background:var(--ice);border-color:var(--ice);color:#fff}.rpkrole{font-size:10.5px;font-weight:800;background:#E4F3EC;color:var(--mint);padding:1px 6px;border-radius:20px;margin-left:5px;white-space:nowrap}'+
  '.rpkch{margin-top:14px;border-top:1px solid var(--edge);padding-top:10px}.rpkch:first-child{border-top:0;margin-top:4px}.rpkch h4{margin:0;font-size:14.5px;display:flex;justify-content:space-between;gap:8px;align-items:center}'+
  '.rpkch .plchart{height:170px}.rpkch .x{border:0;background:none;color:var(--dim);font-size:20px;cursor:pointer;min-width:36px;min-height:32px}'+
  '.rpktip{position:absolute;top:2px;left:40px;font-size:12px;background:var(--panel);border:1px solid var(--edge);border-radius:6px;padding:2px 8px;pointer-events:none;display:none;font-variant-numeric:tabular-nums;white-space:nowrap}'+
  '.rpkscroll{max-height:520px;overflow:auto;border:1px solid var(--edge);border-radius:var(--r-s)}'+
  '@media (prefers-reduced-motion:reduce){.rpk-flow,.rpk-spin,.rpk-fl,.rpk-puff,.rpk-blink{animation:none!important}.rpk-flow.on{opacity:.6}}';
  document.head.appendChild(s)})();

/* ---------- values ---------- */
const rpkN=v=>v==null||v===''||isNaN(+v)?null:+v;
const rpkF=(v,d)=>v==null?'--':(+v).toFixed(d==null?1:d);
function rpkFind(re,not){const p=RPK.pts.find(p=>re.test(p.name||'')&&!(not&&not.test(p.name||'')));return p?rpkN(p.value):null}
// VERSA counters are signed 16-bit and read negative past 32,767.
function rpkFix(p,v){if(v!=null&&v<0&&/cycle/i.test(p&&p.name||''))return v+65536;return v}
function rpkVals(){
  const B=typeof blrVals==='function'?blrVals('blr.commons'):{v:{},found:false},c=B.v||{},o={};
  for(const k of Object.keys(c))o[k]=rpkN(c[k]);
  if(PLMODE==='demo'){const d=rpkDemo();Object.assign(o,d.x);return {v:o,ts:'demo',stale:false,found:true}}
  o.oat=rpkFind(/outdoor|outside/i,/set|\bsp\b|limit|shut/i);
  o.hwp2=rpkFind(/hwp[\s-]*2/i,/runtime|hours|alarm|fail/i);
  o.hwp3=rpkFind(/hwp[\s-]*3/i,/runtime|hours|alarm|fail/i);
  o.dp=rpkFind(/diff(erential)?\s*press|\bdp\b/i,/set|\bsp\b/i);
  o.hilim=rpkFind(/high limit/i);o.oper=rpkFind(/operator/i);o.ign=rpkFind(/ignition/i);
  const cy=RPK.pts.find(p=>/cycle/i.test(p.name||'')&&!/history/i.test(p.name||''));if(cy)o.cycles=rpkFix(cy,rpkN(cy.value));
  return {v:o,ts:B.ts,stale:!!B.stale,found:!!B.found};
}
/* Demo: a Raypak that short cycles the way the real one did on 12/14. */
function rpkDemo(t){
  t=t==null?(typeof PLSIM!=='undefined'&&PLSIM?PLSIM.t:Date.now()/60000):t;
  const ph=(t%13)/13,fire=ph<.42?Math.min(100,30+ph*400):0,oat=48+6*Math.sin((t%1440)/1440*Math.PI*2-1.8);
  const out=126+(fire?ph*80:-(ph-.42)*30),inl=out-(fire?24:6),sup=out-6;
  const x={sys_supply:sup,sys_sp:128,bldg_supply:sup-1,bldg_return:sup-9,blr_hws:out,blr_hwr:inl,flow:fire?18:17.5,pump:1,fire,err:0,
    oat,hwp2:93,hwp3:0,dp:20.5,hilim:200,oper:180,ign:fire?3:1,cycles:38512+Math.floor(t/13)%65536};
  return {x,pts:[
    [202001,'AV 1','Tank Setpoint',150,'°F'],[202001,'AV 2','System Supply Setpoint',120,'°F'],[202001,'AV 3','System Supply Temp',x.sys_supply,'°F'],
    [202001,'AV 4','Outdoor Temp',x.oat,'°F'],[202001,'AV 5','Target Temp',x.sys_sp,'°F'],[202001,'AV 6','Target Rate',fire,'%'],
    [202001,'BV 1','System Pump 1',1,''],[202001,'AV 7','System Pump Runtime',17403+t/60,'hrs'],[202001,'AV 8','Lead Blr Flow Sensor',x.flow,'gpm'],
    [202001,'AV 9','Lead Blr Outlet',x.blr_hws,'°F'],[202001,'AV 10','Lead Blr Inlet',x.blr_hwr,'°F'],[202001,'AV 11','Lead Blr Vent',fire?x.blr_hws+18:x.blr_hws,'°F'],
    [202001,'AV 12','Lead Blr High Limit',200,'°F'],[202001,'AV 13','Lead Blr Operator',180,'°F'],[202001,'AV 14','Lead Blr Mod Rate',fire,'%'],
    [202001,'AV 15','Lead Blr Mix Rate',0,'%'],[202001,'AV 16','Lead Blr Ignition Status',x.ign,''],[202001,'AV 17','Lead Blr Runtime',4290+t/60,'hrs'],
    [202001,'AV 18','Lead Blr Cycles',x.cycles>32767?x.cycles-65536:x.cycles,''],[202001,'BV 2','Lead Blr Pump',1,''],[202001,'AV 19','Lead Blr Pump Runtime',18037+t/60,'hrs'],
    [202001,'AV 20','Lead Blr Error Code',0,''],[202001,'AV 21','Lead Blr Error History 1',59,''],[202001,'AV 22','Lead Blr Error History 2',59,''],[202001,'AV 23','Lead Blr Error History 3',59,''],
    [201110,'AV 1','Boiler Alarm',0,''],[201110,'BO 1','Boiler Circ Pump',1,''],[201110,'AI 1','Boiler Flow',x.flow,'gpm'],[201110,'AI 2','Boiler HWS',x.blr_hws-1,'°F'],
    [201110,'AI 3','Boiler HWR',x.blr_hwr+1,'°F'],[201110,'BO 2','HWP-2 Enable',1,''],[201110,'AO 1','HWP-2 Speed',93,'%'],[201110,'BO 3','HWP-3 Enable',0,''],
    [201110,'AO 2','HWP-3 Speed',0,'%'],[201110,'AI 4','To Building',x.bldg_supply,'°F'],[201110,'AI 5','From Building',x.bldg_return,'°F'],[201110,'AI 6','Differential Pressure',20.5,'psid']
  ].map(([dev,obj,name,value,units])=>({dev,obj,name,value,units,ts:'demo',key:'rpk.'+dev+'.'+obj.replace(' ','_')}))};
}
async function rpkLoad(force){
  if(PLMODE==='demo'){const d=rpkDemo();RPK.pts=d.pts;RPK.map={sys_supply:{dev:202001,obj:'AV 3'},sys_sp:{dev:202001,obj:'AV 5'},blr_hws:{dev:202001,obj:'AV 9'},blr_hwr:{dev:202001,obj:'AV 10'},flow:{dev:202001,obj:'AV 8'},pump:{dev:202001,obj:'BV 2'},fire:{dev:202001,obj:'AV 14'},err:{dev:202001,obj:'AV 20'},cycles:{dev:202001,obj:'AV 18'},bldg_supply:{dev:201110,obj:'AI 4'},bldg_return:{dev:201110,obj:'AI 5'}};RPK.t=Date.now();return}
  if(RPK.busy||(!force&&Date.now()-RPK.t<60000))return;
  RPK.busy=true;
  try{const r=await api('/plant/raypak');RPK.pts=r.points||[];RPK.map=r.map||{};RPK.devs=r.devices||[];RPK.t=Date.now()}catch(e){}
  RPK.busy=false;
  // burner starts in the last hour, from the VERSA cycle counter
  try{const r=await api('/plant/trend?hours=2&keys=blr.commons.cycles'),s=(r.series||{})['blr.commons.cycles']||[],h=s.filter(p=>p[0]>=Date.now()-3600e3);
    if(h.length>=2&&h[h.length-1][0]-h[0][0]>=40*60000){let d=h[h.length-1][1]-h[0][1];if(d<0)d+=65536;RPK.cyc=d<1000?Math.round(d*3600e3/(h[h.length-1][0]-h[0][0])):null}else RPK.cyc=null}catch(e){}
}
const RPK_ROLE_NAME=()=>Object.fromEntries((typeof ROLES_RPK!=='undefined'?ROLES_RPK:[['sys_supply','System supply'],['sys_sp','Supply target'],['bldg_supply','To building'],['bldg_return','From building'],['blr_hws','Boiler outlet'],['blr_hwr','Boiler inlet'],['flow','Boiler flow'],['pump','Boiler pump'],['fire','Firing rate'],['err','Error code'],['cycles','Cycle count']]).map(([k,n])=>[k,n]));
const RPK_ROLE_U={sys_supply:'°F',sys_sp:'°F',bldg_supply:'°F',bldg_return:'°F',blr_hws:'°F',blr_hwr:'°F',flow:'gpm',fire:'%'};
function rpkRoleOf(p){for(const [r,m] of Object.entries(RPK.map||{}))if(m&&+m.dev===+p.dev&&m.obj===p.obj)return r;return null}
/* A chosen series: {k: server key, n: name, u: units}. Mapped points trend
   under their role key, which has the longer history. */
function rpkSeriesFor(p){const r=rpkRoleOf(p);return {k:r?'blr.commons.'+r:p.key,n:(p.name||p.obj)+(r?'':''),u:p.units||RPK_ROLE_U[r]||''}}
function rpkSel(){
  if(RPKSEL)return RPKSEL;
  const nm=RPK_ROLE_NAME();return RPK_DEF.map(r=>({k:'blr.commons.'+r,n:nm[r]||r,u:RPK_ROLE_U[r]||''}));
}
function rpkSaveSel(s){RPKSEL=s;try{localStorage.setItem('ciq_rpk_sel',JSON.stringify(s))}catch(e){}}
function rpkToggle(k,n,u){const s=rpkSel().slice(),i=s.findIndex(x=>x.k===k);if(i>=0)s.splice(i,1);else s.unshift({k,n,u});rpkSaveSel(s);rpkPtsDraw();rpkCharts(true);
  if(i<0){const el=$('rpkCharts');if(el)el.scrollIntoView({behavior:'smooth',block:'start'})}}
function rpkTrendRole(r){const nm=RPK_ROLE_NAME();const k='blr.commons.'+r;if(!rpkSel().some(x=>x.k===k))rpkToggle(k,nm[r]||r,RPK_ROLE_U[r]||'');else{const el=$('rpkCh-'+k.replace(/\W/g,'_'));if(el)el.scrollIntoView({behavior:'smooth',block:'center'})}}

/* ---------- drawing ---------- */
function rpkBadge(id,x,y,w,label,role){
  return '<g class="rpk-b" id="'+id+'" transform="translate('+x+','+y+')"'+(role?' onclick="rpkTrendRole(\''+role+'\')" role="button" tabindex="0" aria-label="'+esc(label)+' trend"':'')+'><rect width="'+w+'" height="38" rx="8"/><text class="l" x="9" y="14">'+esc(label)+'</text><text class="v" x="9" y="31">--</text></g>';
}
function rpkPipe(id,d,w){return '<path id="'+id+'" d="'+d+'" fill="none" stroke="#4a5668" stroke-width="'+(w||12)+'" stroke-linecap="round" stroke-linejoin="round"/>'+
  '<path d="'+d+'" fill="none" stroke="#000" stroke-opacity=".18" stroke-width="'+((w||12)-7)+'" stroke-linecap="round" stroke-linejoin="round" transform="translate(0,2)"/>'+
  '<path id="'+id+'F" class="rpk-flow" d="'+d+'"/>'}
function rpkSvg(){
  let fl='';for(let i=0;i<11;i++){const x=246+i*17;fl+='<g class="rpk-fl" style="animation-delay:-'+(i*.13).toFixed(2)+'s"><path d="M'+x+' 412 C'+(x-6)+' 398 '+(x-3)+' 384 '+(x+3)+' 368 C'+(x+9)+' 384 '+(x+12)+' 398 '+(x+6)+' 412 Z" fill="url(#rpkFlame)"/><path d="M'+(x+1)+' 412 C'+(x-1)+' 404 '+(x+1)+' 398 '+(x+3)+' 392 C'+(x+6)+' 398 '+(x+7)+' 404 '+(x+5)+' 412 Z" fill="#7fc4ff" opacity=".9"/></g>'}
  let hx='';for(let i=0;i<6;i++){const y=188+i*24;hx+='<rect id="rpkTube'+i+'" x="232" y="'+y+'" width="196" height="12" rx="6" fill="#b87333"/>';
    for(let f=0;f<24;f++)hx+='<line x1="'+(238+f*8)+'" x2="'+(238+f*8)+'" y1="'+(y-5)+'" y2="'+(y+17)+'" stroke="#d99a62" stroke-opacity=".55" stroke-width="1.4"/>'}
  let pf='';for(let i=0;i<4;i++)pf+='<circle class="rpk-puff" cx="'+(316+(i%2)*6)+'" cy="40" r="6" fill="#dfe7f0" style="animation-delay:'+(i*.6)+'s"/>';
  let win='';for(let r=0;r<3;r++)for(let c=0;c<3;c++)win+='<rect class="rpkwin" x="'+(838+c*28)+'" y="'+(196+r*52)+'" width="18" height="26" rx="2" fill="#f6c86b" opacity=".2"/>';
  return '<svg viewBox="0 0 960 520" role="img" aria-label="Commons Raypak boiler drawing">'+
  '<defs><linearGradient id="rpkCab" x1="0" x2="1"><stop offset="0" stop-color="#9aa6b5"/><stop offset=".5" stop-color="#d6dde6"/><stop offset="1" stop-color="#8c98a8"/></linearGradient>'+
  '<linearGradient id="rpkFlame" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#3f8cff"/><stop offset=".35" stop-color="#ffb02e"/><stop offset="1" stop-color="#ff5a1f" stop-opacity=".1"/></linearGradient>'+
  '<radialGradient id="rpkHeat" cx=".5" cy="1" r=".9"><stop offset="0" stop-color="#ff7a2e" stop-opacity=".85"/><stop offset="1" stop-color="#ff7a2e" stop-opacity="0"/></radialGradient>'+
  '<linearGradient id="rpkMotor" x1="0" x2="1"><stop offset="0" stop-color="#2f7d4f"/><stop offset=".5" stop-color="#4fb37a"/><stop offset="1" stop-color="#276843"/></linearGradient>'+
  '<filter id="rpkBlur"><feGaussianBlur stdDeviation="6"/></filter></defs>'+
  // floor
  '<rect x="0" y="470" width="960" height="50" fill="#0a1628"/><line x1="0" y1="470" x2="960" y2="470" stroke="#fff" stroke-opacity=".08"/>'+
  // gas train
  '<path d="M20 446 H200" stroke="#c9a227" stroke-width="10" fill="none" stroke-linecap="round"/>'+
  '<g id="rpkGas" transform="translate(120,446)"><path d="M-14 -11 L0 0 L-14 11 Z M14 -11 L0 0 L14 11 Z" fill="#c9a227" stroke="#fff" stroke-opacity=".3"/><rect x="-6" y="-26" width="12" height="14" rx="2" fill="#6b7a8c"/><circle id="rpkGasLed" cx="0" cy="-19" r="3.5" fill="#4a5668"/></g>'+
  '<text class="rpk-lbl" x="24" y="432">GAS</text><text class="rpk-lbl" id="rpkGasT" x="100" y="482">VALVE CLOSED</text>'+
  // flue
  '<rect x="300" y="36" width="34" height="56" fill="#8592a3"/><rect x="296" y="30" width="42" height="10" rx="3" fill="#a8b4c3"/><g id="rpkPuffs" opacity="0">'+pf+'</g>'+
  '<text class="rpk-lbl" x="346" y="52">FLUE</text>'+
  // cabinet
  '<rect x="200" y="90" width="260" height="380" rx="10" fill="url(#rpkCab)" stroke="#fff" stroke-opacity=".25"/>'+
  '<rect x="214" y="150" width="232" height="306" rx="6" fill="#141b26" stroke="#000" stroke-opacity=".5"/>'+
  // combustion chamber glow
  '<rect id="rpkGlow" class="rpk-glow" x="214" y="300" width="232" height="156" fill="url(#rpkHeat)" opacity="0"/>'+
  '<rect id="rpkGlow2" class="rpk-glow" x="226" y="176" width="208" height="150" fill="#ff7a2e" filter="url(#rpkBlur)" opacity="0"/>'+
  // heat exchanger headers and tubes
  '<rect x="422" y="176" width="20" height="150" rx="5" fill="#9c5c26"/><rect x="218" y="176" width="20" height="150" rx="5" fill="#9c5c26"/>'+hx+
  '<text class="rpk-lbl" x="232" y="344">HEAT EXCHANGER</text>'+
  // burner
  '<g id="rpkFlames" style="transform-box:fill-box;transform-origin:50% 100%">'+fl+'</g>'+
  '<rect x="236" y="412" width="190" height="14" rx="4" fill="#5f6b7b"/><rect x="236" y="426" width="190" height="20" rx="3" fill="#3b4552"/>'+
  '<text class="rpk-lbl" x="242" y="440" fill="#cfd9e6">BURNER</text>'+
  // control panel
  '<rect x="214" y="98" width="232" height="46" rx="5" fill="#2a3442"/><rect x="222" y="104" width="128" height="34" rx="3" fill="#0d2a1a" stroke="#3ccf7a" stroke-opacity=".4"/>'+
  '<text id="rpkLcd1" x="228" y="118" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#6fff9f">SUP --- TGT ---</text>'+
  '<text id="rpkLcd2" x="228" y="132" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#6fff9f">STANDBY</text>'+
  '<text x="358" y="116" font-size="12" font-weight="900" fill="#e8eef5" letter-spacing=".06em">RAYPAK</text><text x="358" y="131" font-size="9" font-weight="700" fill="#9fb0c4">VERSA IC</text>'+
  // blower
  '<g transform="translate(428,121)"><circle r="16" fill="#3b4552" stroke="#fff" stroke-opacity=".2"/><g id="rpkFan" class="rpk-spin stop"><path d="M0 -12 L3 0 L0 12 L-3 0Z M-12 0 L0 -3 L12 0 L0 3Z" fill="#aab6c4"/></g><circle r="3" fill="#dfe7f0"/></g>'+
  // error banner
  '<g id="rpkErr" opacity="0"><rect x="222" y="232" width="216" height="52" rx="8" fill="#b3261e" stroke="#fff" stroke-opacity=".6" class="rpk-blink"/><text id="rpkErrT" x="330" y="255" text-anchor="middle" font-size="16" font-weight="900" fill="#fff">ERROR</text><text id="rpkErrD" x="330" y="273" text-anchor="middle" font-size="11" fill="#fff">holding off</text></g>'+
  // outlet pipe -> flow sensor -> common top
  rpkPipe('rpkPOut','M446 184 H700 V150')+
  '<g transform="translate(540,184)"><rect x="-14" y="-16" width="28" height="32" rx="4" fill="#5b6b7d" stroke="#fff" stroke-opacity=".3"/><circle id="rpkFsLed" cx="0" cy="-6" r="4" fill="#4a5668"/><text x="0" y="10" text-anchor="middle" font-size="8" font-weight="800" fill="#fff">FS</text></g>'+
  // inlet pipe: common bottom -> pump -> boiler
  rpkPipe('rpkPIn','M700 410 V430 H446')+
  // boiler pump (Taco 1611), vertical: motor, coupler, volute
  '<g transform="translate(600,430)">'+
    '<circle r="24" fill="#6d7f93" stroke="#fff" stroke-opacity=".3"/><g id="rpkImp" class="rpk-spin stop"><path d="M0 -17 Q6 -6 0 0 Q-6 -6 0 -17Z M17 0 Q6 6 0 0 Q6 -6 17 0Z M0 17 Q-6 6 0 0 Q6 6 0 17Z M-17 0 Q-6 -6 0 0 Q-6 6 -17 0Z" fill="#c7d2de"/></g><circle r="4" fill="#2a3442"/>'+
    '<rect x="-9" y="-58" width="18" height="34" fill="#7d8a99"/>'+
    '<rect x="-14" y="-62" width="28" height="22" rx="3" fill="#e0b43a" fill-opacity=".35" stroke="#e0b43a" stroke-opacity=".7"/>'+
    '<g transform="translate(0,-51)"><g id="rpkCpl" class="rpk-spin stop"><rect x="-9" y="-6" width="18" height="12" rx="2" fill="#1d1d1d"/><rect x="-2" y="-6" width="4" height="12" fill="#e0b43a"/></g></g>'+
    '<rect x="-22" y="-128" width="44" height="66" rx="8" fill="url(#rpkMotor)" stroke="#fff" stroke-opacity=".25"/>'+
    '<line x1="-22" y1="-112" x2="22" y2="-112" stroke="#000" stroke-opacity=".25"/><line x1="-22" y1="-96" x2="22" y2="-96" stroke="#000" stroke-opacity=".25"/><line x1="-22" y1="-80" x2="22" y2="-80" stroke="#000" stroke-opacity=".25"/>'+
    '<circle id="rpkPumpLed" cx="0" cy="-136" r="4" fill="#4a5668"/>'+
  '</g><text class="rpk-lbl" x="466" y="300">BOILER PUMP</text><text class="rpk-lbl" x="466" y="314" fill="#9fb0c4" font-weight="600">Taco 1611 · 1/4 HP</text>'+
  // common (primary/secondary) pipe
  rpkPipe('rpkPCom','M700 150 V410',14)+'<text class="rpk-lbl" x="676" y="140" text-anchor="end">COMMON</text>'+
  // system supply: common top -> HWP-2 -> building
  rpkPipe('rpkPSup','M700 150 H836')+
  rpkPipe('rpkPSb','M740 150 V104 H800 V150',9)+
  '<g transform="translate(770,150)"><circle r="17" fill="#6d7f93" stroke="#fff" stroke-opacity=".3"/><g id="rpkH2" class="rpk-spin stop"><path d="M0 -12 L3 0 L0 12 L-3 0Z M-12 0 L0 -3 L12 0 L0 3Z" fill="#c7d2de"/></g></g><text class="rpk-lbl" x="770" y="186" text-anchor="middle">HWP-2</text>'+
  '<g transform="translate(770,104)"><circle r="13" fill="#6d7f93" stroke="#fff" stroke-opacity=".3"/><g id="rpkH3" class="rpk-spin stop"><path d="M0 -9 L2 0 L0 9 L-2 0Z M-9 0 L0 -2 L9 0 L0 2Z" fill="#c7d2de"/></g></g><text class="rpk-lbl" x="770" y="84" text-anchor="middle">HWP-3</text>'+
  // return: building -> common bottom
  rpkPipe('rpkPRet','M836 410 H700')+
  // building
  '<path d="M826 470 V170 L890 128 L954 170 V470 Z" fill="#223a5e" stroke="#fff" stroke-opacity=".2"/>'+win+
  '<text class="rpk-lbl" x="890" y="360" text-anchor="middle">COMMONS</text><text class="rpk-lbl" x="890" y="374" text-anchor="middle">BUILDING</text><text class="rpk-lbl" x="890" y="388" text-anchor="middle" fill="#9fb0c4" font-weight="600">FCUs</text>'+
  // badges
  rpkBadge('rpkBOut',466,120,108,'Boiler outlet','blr_hws')+rpkBadge('rpkBFlow',500,214,92,'Boiler flow','flow')+
  rpkBadge('rpkBIn',466,446,96,'Boiler inlet','blr_hwr')+rpkBadge('rpkBDt',356,474,96,'Boiler ΔT','')+
  rpkBadge('rpkBFire',24,300,118,'Firing rate','fire')+rpkBadge('rpkBStarts',24,344,118,'Starts last hour','cycles')+rpkBadge('rpkBErr',24,388,118,'Error code','err')+
  rpkBadge('rpkBSup',712,196,108,'System supply','sys_supply')+rpkBadge('rpkBTgt',712,240,108,'Target','sys_sp')+
  rpkBadge('rpkBBs',712,284,108,'To building','bldg_supply')+rpkBadge('rpkBBr',712,350,108,'From building','bldg_return')+
  rpkBadge('rpkBPump',620,330,72,'Pump','pump')+rpkBadge('rpkBOat',830,20,112,'Outdoor','')+rpkBadge('rpkBDp',24,120,118,'Loop diff press','')+
  rpkBadge('rpkBLim',24,164,118,'High limit / oper','')+rpkBadge('rpkBH2',24,208,118,'HWP-2 / HWP-3','')+
  '</svg>';
}
function rpkHc(t){return typeof plHc==='function'?plHc(t):'#d2452b'}
function rpkSetB(id,txt,cls){const g=$(id);if(!g)return;const v=g.querySelector('.v');if(v&&v.textContent!==txt)v.textContent=txt;g.classList.toggle('bad',cls==='bad');g.classList.toggle('warn',cls==='warn')}
function rpkSetPipe(id,t,on,secs){const p=$(id),f=$(id+'F');if(p)p.setAttribute('stroke',t==null?'#4a5668':rpkHc(t));if(f){f.classList.toggle('on',!!on);if(secs)f.style.animationDuration=secs+'s'}}
function rpkSpin(id,on,secs){const g=$(id);if(!g)return;g.classList.toggle('stop',!on);if(on&&secs)g.style.animationDuration=secs+'s'}
function rpkUpdate(){
  const fig=$('rpkFig');if(!fig)return;
  const R=rpkVals(),x=R.v,deg=v=>v==null?'--':rpkF(v)+'°F',onv=v=>v==null?null:v>=1;
  fig.classList.toggle('stale',!!R.stale);
  const fire=x.fire!=null?Math.max(0,Math.min(100,x.fire)):null,firing=fire!=null&&fire>2,err=x.err!=null&&x.err>=1&&!firing;
  const pumpOn=onv(x.pump),flow=x.flow,flowOk=flow==null?pumpOn:flow>0.5;
  const secs=flow!=null&&flow>0.5?Math.max(.35,Math.min(3,18/flow)):1.2;
  // burner
  const fg=$('rpkFlames');if(fg){fg.style.opacity=firing?1:0;fg.style.transform='scaleY('+(firing?(.35+.65*fire/100).toFixed(2):.1)+')'}
  $('rpkGlow').setAttribute('opacity',firing?(.25+.6*fire/100).toFixed(2):0);$('rpkGlow2').setAttribute('opacity',firing?(.08+.3*fire/100).toFixed(2):0);
  $('rpkPuffs').setAttribute('opacity',firing?1:0);rpkSpin('rpkFan',firing,Math.max(.12,.5-fire/300));
  $('rpkGasLed').setAttribute('fill',firing?'#3ccf7a':'#4a5668');$('rpkGasT').textContent=firing?'VALVE OPEN':'VALVE CLOSED';
  // heat exchanger: inlet color at the bottom tube, outlet at the top
  for(let i=0;i<6;i++){const tb=$('rpkTube'+i);if(!tb)continue;const a=x.blr_hwr,b=x.blr_hws,t=a!=null&&b!=null?b-(b-a)*i/5:(b!=null?b:a);tb.setAttribute('fill',t==null?'#b87333':rpkHc(t))}
  // pump and coupler: motor on but no flow is the 11/14 broken coupler
  rpkSpin('rpkImp',pumpOn&&flowOk,secs*.4);rpkSpin('rpkCpl',pumpOn,.18);
  $('rpkPumpLed').setAttribute('fill',pumpOn?(flowOk?'#3ccf7a':'#ff5a47'):'#4a5668');$('rpkFsLed').setAttribute('fill',flow==null?'#4a5668':flow>0.5?'#3ccf7a':'#ff5a47');
  // water
  const sysOn=onv(x.hwp2)!==false||onv(x.hwp3);
  rpkSetPipe('rpkPOut',x.blr_hws,pumpOn&&flowOk,secs);rpkSetPipe('rpkPIn',x.blr_hwr,pumpOn&&flowOk,secs);
  rpkSetPipe('rpkPCom',x.sys_supply,pumpOn&&flowOk,2);rpkSetPipe('rpkPSup',x.bldg_supply!=null?x.bldg_supply:x.sys_supply,sysOn,.9);
  rpkSetPipe('rpkPSb',x.sys_supply,onv(x.hwp3),.9);rpkSetPipe('rpkPRet',x.bldg_return,sysOn,.9);
  rpkSpin('rpkH2',x.hwp2==null?sysOn:x.hwp2>=1,.5);rpkSpin('rpkH3',x.hwp3!=null&&x.hwp3>=1,.5);
  const bt=x.bldg_supply!=null?x.bldg_supply:x.sys_supply;document.querySelectorAll('#rpkFig .rpkwin').forEach(w=>w.setAttribute('opacity',bt==null?.15:Math.max(.12,Math.min(.85,(bt-70)/80)).toFixed(2)));
  // panel
  $('rpkLcd1').textContent='SUP '+(x.sys_supply==null?'---':Math.round(x.sys_supply))+' TGT '+(x.sys_sp==null?'---':Math.round(x.sys_sp));
  $('rpkLcd2').textContent=err?'ERR '+Math.round(x.err)+' HOLD':firing?'FIRING '+Math.round(fire)+'%':'STANDBY';
  $('rpkErr').setAttribute('opacity',err?1:0);
  if(err){$('rpkErrT').textContent='ERROR '+Math.round(x.err);$('rpkErrD').textContent=Math.round(x.err)===59?'No flow proven, holding off':'Holding off, check the VERSA'}
  // badges
  const dt=x.blr_hws!=null&&x.blr_hwr!=null?x.blr_hws-x.blr_hwr:null;
  rpkSetB('rpkBOut',deg(x.blr_hws),x.blr_hws!=null&&x.oper!=null&&x.blr_hws>=x.oper-5?'warn':'');
  rpkSetB('rpkBIn',deg(x.blr_hwr));rpkSetB('rpkBDt',dt==null?'--':rpkF(dt)+'°F',dt!=null&&firing&&dt>30?'warn':'');
  rpkSetB('rpkBFlow',flow==null?'--':rpkF(flow)+' gpm',pumpOn&&flow!=null&&flow<=0.5?'bad':'');
  rpkSetB('rpkBFire',fire==null?'--':Math.round(fire)+'%');
  const st=PLMODE==='demo'?Math.round(60/13):RPK.cyc;rpkSetB('rpkBStarts',st==null?'--':String(st),st!=null&&st>6?'warn':'');
  rpkSetB('rpkBErr',x.err==null?'--':x.err>=1?String(Math.round(x.err)):'None',err?'bad':'');
  rpkSetB('rpkBSup',deg(x.sys_supply),x.sys_supply!=null&&x.sys_sp!=null&&x.sys_supply<x.sys_sp-20?'warn':'');rpkSetB('rpkBTgt',deg(x.sys_sp));
  rpkSetB('rpkBBs',deg(x.bldg_supply));rpkSetB('rpkBBr',deg(x.bldg_return));
  rpkSetB('rpkBPump',x.pump==null?'--':pumpOn?'On':'Off',pumpOn&&flow!=null&&flow<=0.5?'bad':'');
  rpkSetB('rpkBOat',deg(x.oat));rpkSetB('rpkBDp',x.dp==null?'--':rpkF(x.dp)+' psid');
  rpkSetB('rpkBLim',x.hilim==null&&x.oper==null?'--':rpkF(x.hilim,0)+' / '+rpkF(x.oper,0)+'°F');
  rpkSetB('rpkBH2',(x.hwp2==null?'--':Math.round(x.hwp2)+'%')+' / '+(x.hwp3==null?'--':Math.round(x.hwp3)+'%'));
  const note=$('rpkOld');if(note)note.innerHTML=R.stale&&typeof blrOldNote==='function'?blrOldNote(R):(!R.found&&PLMODE==='live'?'<div class="blrold">The Commons Raypak is not on the BAS scan yet. Check that the BAS scanner reads devices 202001 and 201110.</div>':'');
}

/* ---------- points table ---------- */
function rpkPtsDraw(){
  const box=$('rpkPts');if(!box)return;
  const q=RPK.q.trim().toLowerCase(),sel=new Set(rpkSel().map(s=>s.k)),nm=RPK_ROLE_NAME();
  const devName=d=>{const r=(RPK.devs||[]).find(x=>+x.dev===+d);return d===202001?'Raypak VERSA IC (202001)':d===201110?'Commons HWS controller (201110)':(r&&r.name)||('Device '+d)};
  let h='<table class="rpkpts"><thead><tr><th>Point</th><th style="text-align:right">Value</th><th style="width:52px">Trend</th></tr></thead><tbody>';
  let lastDev=null,n=0;
  for(const p of RPK.pts){
    const role=rpkRoleOf(p);if(q&&!((p.name||'')+' '+p.obj+' '+(role?nm[role]:'')).toLowerCase().includes(q))continue;
    if(p.dev!==lastDev){lastDev=p.dev;h+='<tr class="dv"><td colspan="3">'+esc(devName(p.dev))+'</td></tr>'}
    const S=rpkSeriesFor(p),on=sel.has(S.k),v=rpkFix(p,rpkN(p.value));
    const val=p.text&&isNaN(+p.text)?esc(p.text):v==null?'--':esc((Math.abs(v)>=1000?Math.round(v).toLocaleString():(Math.round(v*10)/10).toString())+(p.units?' '+p.units:''));
    const age=p.ts&&p.ts!=='demo'&&typeof plAgo==='function'?plAgo(p.ts):'';
    h+='<tr class="pt" onclick="rpkToggle(\''+S.k+'\','+esc(JSON.stringify(p.name||p.obj)).replace(/"/g,'&quot;')+',\''+esc(S.u)+'\')"><td>'+esc(p.name||p.obj)+(role?'<span class="rpkrole">'+esc(nm[role]||role)+'</span>':'')+
      '<div class="o">'+esc(p.obj)+(age?' · '+esc(age):'')+'</div></td><td class="n">'+val+'</td><td><button class="rpkst'+(on?' on':'')+'" aria-pressed="'+on+'" aria-label="Trend '+esc(p.name||p.obj)+'" onclick="event.stopPropagation();this.closest(\'tr\').click()">'+(on?'★':'☆')+'</button></td></tr>';n++;
  }
  h+='</tbody></table>';
  if(!RPK.pts.length)h='<div class="dim" style="padding:10px">'+(RPK.busy?'Loading points…':'No points from devices 202001 or 201110 yet.')+'</div>';
  else if(!n)h='<div class="dim" style="padding:10px">No point matches “'+esc(RPK.q)+'”.</div>';
  box.innerHTML=h;
  const c=$('rpkPtN');if(c)c.textContent=RPK.pts.length?'('+RPK.pts.length+')':'';
}

/* ---------- trends ---------- */
function rpkDemoRows(k){
  const src=typeof PLHIST!=='undefined'?PLHIST:[];
  const role=k.startsWith('blr.commons.')?k.slice(12):null;
  return src.map(r=>{const d=rpkDemo(r.t),o={t:r.t};
    if(role)o.v=role==='cycles'?d.x.cycles:d.x[role];else{const p=d.pts.find(p=>p.key===k);o.v=p?rpkFix(p,p.value):null}
    return o});
}
async function rpkCharts(force){
  const box=$('rpkCharts');if(!box)return;
  if(!force&&Date.now()-RPKCH_T<(PLMODE==='demo'?15000:120000))return;
  RPKCH_T=Date.now();
  const S=rpkSel();
  // keep the chart boxes, rebuild only when the selection changes
  const sig=S.map(s=>s.k).join('|');
  if(box.dataset.sig!==sig){box.dataset.sig=sig;
    box.innerHTML=S.length?S.map((s,i)=>{const id=s.k.replace(/\W/g,'_');return '<div class="rpkch" id="rpkCh-'+id+'"><h4><span><i style="display:inline-block;width:12px;height:4px;border-radius:2px;margin-right:6px;vertical-align:middle;background:'+RPK_COL[i%RPK_COL.length]+'"></i>'+esc(s.n)+(s.u?' <span class="dim" style="font-weight:600">('+esc(s.u)+')</span>':'')+'</span>'+
      '<button class="x" aria-label="Remove '+esc(s.n)+' from trends" onclick="rpkToggle(\''+s.k+'\')">×</button></h4><div class="plstats" id="rpkSt-'+id+'"></div><div class="plchart" style="position:relative"><svg id="rpkSv-'+id+'"></svg><div class="rpktip" id="rpkTip-'+id+'"></div></div></div>'}).join(''):
      '<div class="dim">No points chosen. Tap ☆ on any point below to trend it.</div>'}
  for(let i=0;i<S.length;i++)await rpkChart(S[i],RPK_COL[i%RPK_COL.length]);
}
async function rpkChart(s,col){
  const id=s.k.replace(/\W/g,'_'),svg=$('rpkSv-'+id);if(!svg)return;
  const isCyc=/cycle/i.test(s.n)||/\.cycles$/.test(s.k);
  const TD=await plTrendData([['v',s.k]],PLMODE==='demo'?rpkDemoRows(s.k):null,null);
  if(!$('rpkSv-'+id))return;
  let ser=(TD.series.v||[]).map(p=>[p[0],isCyc&&p[1]<0?p[1]+65536:p[1]]),pv=TD.prev.map(p=>[p[0],isCyc&&p[1]<0?p[1]+65536:p[1]]);
  $('rpkSt-'+id).innerHTML=plStatsHtml([['v','']],{v:ser}).replace('<span> ','<span>')+(TD.prev.length>1?' <span class="dim">Dashed: '+esc(TD.prevName.toLowerCase())+'</span>':'');
  const W=svg.clientWidth||600,H=svg.clientHeight||170;
  if(ser.length<2){svg.innerHTML='<text x="16" y="36" fill="var(--dim)" font-size="13">'+(s.k.startsWith('rpk.')&&PLMODE!=='demo'?'Recording started with the 12/14 update; history builds from here.':'No readings in this window yet.')+'</text>';return}
  const x0=Math.min(...ser.map(p=>p[0])),x1=Math.max(...ser.map(p=>p[0])),pin=pv.filter(p=>p[0]>=x0&&p[0]<=x1);
  let lo=Math.min(...ser.map(p=>p[1]),...pin.map(p=>p[1])),hi=Math.max(...ser.map(p=>p[1]),...pin.map(p=>p[1]));const pad=(hi-lo)*.1||1;lo-=pad;hi+=pad;
  const fmt=v=>Math.abs(hi-lo)>50||Math.abs(hi)>=1000?v.toFixed(0):v.toFixed(1);
  const L=Math.max(34,10+6.6*Math.max(fmt(lo).length,fmt(hi).length)),R=8,T=8,B=22,X=v=>L+(W-L-R)*(v-x0)/((x1-x0)||1),Y=v=>T+(H-T-B)*(1-(v-lo)/(hi-lo));
  let o='';for(let i=0;i<=3;i++){const v=lo+(hi-lo)*i/3;o+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v)+'" y2="'+Y(v)+'" stroke="var(--edge)"/><text x="'+(L-5)+'" y="'+(Y(v)+4)+'" text-anchor="end" font-size="10.5" fill="var(--dim)">'+fmt(v)+'</text>'}
  for(let i=0;i<=3;i++){const v=x0+(x1-x0)*i/3;o+='<text x="'+X(v)+'" y="'+(H-5)+'" text-anchor="'+(i===0?'start':i===3?'end':'middle')+'" font-size="10.5" fill="var(--dim)">'+esc(plTLab(PLMODE==='demo'?Math.round(v):v))+'</text>'}
  o+=plPrevLine(pv,X,Y,x0,x1);
  const gap=PLMODE==='demo'?90:3600e3;let seg=[],segs=[];ser.forEach((p,i)=>{if(i&&p[0]-ser[i-1][0]>gap){segs.push(seg);seg=[]}seg.push(p)});segs.push(seg);
  segs.forEach(g=>{if(g.length>1)o+='<polyline fill="none" stroke="'+col+'" stroke-width="2.2" points="'+g.map(p=>X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join(' ')+'"/>';else o+='<circle r="2" fill="'+col+'" cx="'+X(g[0][0]).toFixed(1)+'" cy="'+Y(g[0][1]).toFixed(1)+'"/>'});
  o+='<line id="rpkCur-'+id+'" y1="'+T+'" y2="'+(H-B)+'" stroke="var(--mid)" stroke-dasharray="3 3" opacity="0"/><circle id="rpkDot-'+id+'" r="4" fill="'+col+'" stroke="#fff" stroke-width="1.5" opacity="0"/>';
  svg.innerHTML=o;
  // tap or hover readout
  const tip=$('rpkTip-'+id),cur=$('rpkCur-'+id),dot=$('rpkDot-'+id);
  const show=ev=>{const r=svg.getBoundingClientRect(),px=(ev.touches?ev.touches[0].clientX:ev.clientX)-r.left,xv=x0+(x1-x0)*(px-L)/((W-L-R)||1);
    let b=ser[0];for(const p of ser)if(Math.abs(p[0]-xv)<Math.abs(b[0]-xv))b=p;
    cur.setAttribute('x1',X(b[0]));cur.setAttribute('x2',X(b[0]));cur.setAttribute('opacity',1);dot.setAttribute('cx',X(b[0]));dot.setAttribute('cy',Y(b[1]));dot.setAttribute('opacity',1);
    tip.style.display='block';tip.innerHTML=esc(plTLab(PLMODE==='demo'?Math.round(b[0]):b[0],true))+' · <b>'+esc((Math.round(b[1]*10)/10)+(s.u?' '+s.u:''))+'</b>'};
  const hide=()=>{tip.style.display='none';cur.setAttribute('opacity',0);dot.setAttribute('opacity',0)};
  svg.onmousemove=show;svg.ontouchstart=show;svg.ontouchmove=show;svg.onmouseleave=hide;svg.ontouchend=()=>setTimeout(hide,1800);
}

/* ---------- view ---------- */
function rpkViewHtml(){
  return '<div id="rpkOld"></div>'+
    '<div class="rpkfig" id="rpkFig">'+rpkSvg()+'</div><div class="plhint">Swipe the drawing sideways to see the whole loop. Tap any reading for its trend.</div>'+
    '<div class="panel"><div class="plbar" style="justify-content:space-between;display:flex;align-items:center;gap:8px;flex-wrap:wrap"><div class="eyebrow" style="margin:0">Trends</div>'+plRangeHtml('rpkChartsAll')+'</div>'+
      '<div class="dim" style="font-size:12.5px;margin:2px 0 6px">Tap ☆ on any point below to add or remove it. Tap a chart for the reading at that time.</div><div id="rpkCharts"></div>'+
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn-2" onclick="rpkSaveSel(null);try{localStorage.removeItem(\'ciq_rpk_sel\')}catch(e){};rpkPtsDraw();rpkCharts(true)">Reset to main points</button></div></div>'+
    '<div class="panel"><div class="eyebrow">Every point <span id="rpkPtN"></span></div>'+
      '<input type="search" placeholder="Search points, like flow or error" value="'+esc(RPK.q)+'" oninput="RPK.q=this.value;rpkPtsDraw()" aria-label="Search Raypak points" style="margin-bottom:8px">'+
      '<div class="rpkscroll" id="rpkPts"></div>'+
      '<div class="dim" style="font-size:12px;margin-top:6px">Live from the Raypak VERSA IC (202001) and the Commons HWS controller (201110), every point on both. Green tags mark the points the app uses for this boiler; a manager can change them with Fix BAS points on Plant › Heating boilers.</div></div>';
}
function rpkChartsAll(){rpkCharts(true)}
async function rpkAfter(){rpkUpdate();await rpkLoad(true);if(PLVIEW!=='raypak')return;rpkUpdate();rpkPtsDraw();rpkCharts(true)}
async function rpkRefresh(){
  if(PLVIEW!=='raypak')return;
  rpkUpdate();
  const was=RPK.t;await rpkLoad(false);if(PLVIEW!=='raypak')return;
  if(PLMODE==='demo'||RPK.t!==was){rpkUpdate();if(!document.activeElement||document.activeElement.type!=='search')rpkPtsDraw()}
  rpkCharts(false);
}
