/* Plant > Air side > Floor plans: zone temperatures level by level, the way
   Alerton floor graphics work, and zone setpoint changes from the phone.
   - Each building has levels. A level can carry a picture (floor plan, or a
     photo of the Compass graphic) or run as a plain grid.
   - Each fan coil, VAV zone and air handler is a pin: space temp in the
     bubble, colored against its setpoint. Tap a pin to change the setpoint.
   - Managers tap Arrange to add levels, upload pictures and drag pins.
   Setpoint writes go through the same remote control path as Plant >
   Controls (server queues, HVAC PC writes and reads back). Demo mode changes
   the simulation only. Server side: zones.js and controls.js. */
let FP=null, FPLV=null, FPEDIT=false, FPZ=null, FPT=null, FPDEMO_SP={}, FPIMG={}, FPMODE='plan';
(function(){
  const s=document.createElement('style');
  s.textContent=
  '.fpbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}.fpbar select{width:auto;min-height:40px;margin:0}'+
  '.fplv{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}.fplv div{padding:8px 14px;border-radius:99px;background:var(--panel);border:1.5px solid var(--edge);font-weight:700;font-size:14px;cursor:pointer}'+
  '.fplv div.on{background:var(--ice);border-color:var(--ice);color:#fff}'+
  '.fpstage{position:relative;border-radius:var(--r);overflow:hidden;background:#0f2240;box-shadow:var(--shadow);margin-bottom:12px;touch-action:pan-y;user-select:none;-webkit-user-select:none}'+
  '.fpstage img{display:block;width:100%;height:auto;pointer-events:none;opacity:.92}'+
  '.fpstage.grid{aspect-ratio:16/10;background:#0f2240 linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px) 0 0/40px 40px,linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px) 0 0/40px 40px}'+
  '.fpstage.edit{outline:3px dashed #e0a83b;outline-offset:-3px}.fpstage.edit .fppin{cursor:grab}'+
  '.fppin{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;cursor:pointer;z-index:2;animation:ahin .4s both}'+
  '.fppin .b{min-width:58px;padding:5px 9px 4px;border-radius:12px;text-align:center;color:#fff;font-weight:800;font-size:17px;line-height:1.05;box-shadow:0 4px 14px rgba(0,0,0,.35);border:2px solid rgba(255,255,255,.75);font-variant-numeric:tabular-nums}'+
  '.fppin .b small{display:block;font-size:10.5px;font-weight:700;opacity:.9}'+
  '.fppin .n{margin-top:3px;font-size:11px;font-weight:800;color:#fff;background:rgba(8,18,36,.78);padding:1px 7px;border-radius:99px;white-space:nowrap;max-width:140px;overflow:hidden;text-overflow:ellipsis}'+
  '.fppin.ok .b{background:#1F7A56}.fppin.cool .b{background:#2b6cb0}.fppin.cold .b{background:#1e4f9a}.fppin.warm .b{background:#c97a12}.fppin.hot .b{background:#B8322A}.fppin.nd .b{background:#5d6b7d}'+
  '.fppin.pend .b{animation:plblink 1.2s ease-in-out infinite}.fppin.drag{z-index:5;opacity:.85}'+
  '.fppin .x{position:absolute;top:-9px;right:-9px;width:22px;height:22px;border-radius:50%;background:#B8322A;color:#fff;font-size:13px;font-weight:800;display:none;align-items:center;justify-content:center;border:2px solid #fff}'+
  '.fpstage.edit .fppin .x{display:flex}'+
  '.fpleg{display:flex;flex-wrap:wrap;gap:10px;font-size:12.5px;color:var(--dim);margin:-4px 0 12px}.fpleg i{display:inline-block;width:12px;height:12px;border-radius:4px;margin-right:5px;vertical-align:-1px}'+
  '.fptray{display:flex;flex-wrap:wrap;gap:6px}.fptray span{font-size:13px;font-weight:700;padding:6px 11px;border-radius:99px;background:var(--raised);cursor:pointer;border:1.5px dashed var(--edge-lit)}'+
  '.fplist .r{display:grid;grid-template-columns:1fr auto auto;gap:10px;align-items:center;padding:10px 4px;border-top:1px solid var(--edge);cursor:pointer}.fplist .r:first-child{border-top:0}'+
  '.fplist .r .t{font-weight:700}.fplist .r .s{font-size:12.5px;color:var(--dim)}.fplist .r b{font-size:20px;font-variant-numeric:tabular-nums}'+
  '.fpdot{display:inline-block;width:12px;height:12px;border-radius:50%}'+
  '.fpbig{display:flex;justify-content:space-around;text-align:center;margin:4px 0 12px}.fpbig b{display:block;font-size:34px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums}.fpbig span{font-size:12.5px;color:var(--dim)}';
  document.head.appendChild(s);
})();

/* ---------- data ---------- */
const fpCanEdit=()=>!!(FP&&FP.can_edit)||(PLMODE==='demo'&&ME&&['admin','manager'].includes(ME.role));
function fpZones(){
  // every pinnable thing: fan coils and zones (setpoint control), AHUs (read only)
  const out=[];
  (typeof eqVals==='function'?eqVals():[]).filter(e=>e.kind==='fcu'||e.kind==='zone').forEach(e=>{
    const v=Object.assign({},e.v||{});
    if(PLMODE==='demo'&&FPDEMO_SP[e.id]!=null){v.space_sp=FPDEMO_SP[e.id];}
    out.push({eid:e.id,tag:e.tag,name:e.name,building:e.building||'Other',space:v.space,sp:v.space_sp,occ:v.occ,ts:e.ts,ctl:true});
  });
  (typeof ahuVals==='function'?ahuVals():[]).forEach(a=>{
    const v=a.v||{};out.push({eid:'ahu.'+a.dev,tag:a.tag,name:a.name,building:a.building||'Clubhouse',space:v.space,sp:null,occ:v.occ,ts:a.ts,ctl:false});
  });
  return out;
}
function fpCtl(eid){return FPZ&&FPZ.zones?FPZ.zones.find(z=>z.zone===eid):null}
function fpBad(t){return t==null||t<10||t>120}
function fpCls(z){
  if(fpBad(z.space))return 'nd';
  if(z.sp==null)return 'ok';
  const d=z.space-z.sp;
  return d>3?'hot':d>1.5?'warm':d<-3?'cold':d<-1.5?'cool':'ok';
}
function fpPend(eid){const c=fpCtl(eid);return !!(c&&c.last&&(c.last.status==='pending'||c.last.status==='sent'))}
const fpT=t=>fpBad(t)?(t==null?'--':'SENSOR'):(Math.round(t*10)/10).toFixed(1)+'°';

async function fpLoad(){
  try{FP=await api('/zones/plan')}catch(e){FP={levels:[],pins:[],can_edit:false,error:e.message}}
  await fpLoadCtl();
  if(!FP.levels.find(l=>l.id===FPLV))FPLV=FP.levels.length?FP.levels[0].id:null;
  FPMODE=FP.levels.length?FPMODE:'list';
  fpDraw();fpTimer();
}
async function fpLoadCtl(){try{FPZ=await api('/plant/controls')}catch(e){FPZ=FPZ||{zones:[]}}}
function fpTimer(){
  clearTimeout(FPT);
  if(TAB!=='plant'||PLVIEW!=='floors')return;
  const busy=PLMODE!=='demo'&&FPZ&&(FPZ.zones||[]).some(z=>z.last&&(z.last.status==='pending'||z.last.status==='sent'));
  FPT=setTimeout(async()=>{if(TAB!=='plant'||PLVIEW!=='floors')return;await fpLoadCtl();fpRefresh();fpTimer()},busy?3000:30000);
}

/* ---------- view ---------- */
function fpViewHtml(){setTimeout(fpLoad,0);return '<div id="fpBody"><div class="panel"><span class="spin"></span> <span class="dim">Loading floor plans</span></div></div>'}
function fpDraw(){
  const b=$('fpBody');if(!b)return;
  const lv=FP.levels, cur=lv.find(l=>l.id===FPLV), ed=fpCanEdit();
  const blds=[...new Set(lv.map(l=>l.building))];
  let h='<div class="fpbar">'+
    '<div class="ctlseg"><button class="'+(FPMODE==='plan'?'sel':'')+'" onclick="FPMODE=\'plan\';fpDraw()">Floor plan</button><button class="'+(FPMODE==='list'?'sel':'')+'" onclick="FPMODE=\'list\';FPEDIT=false;fpDraw()">List</button></div>'+
    (ed&&FPMODE==='plan'?'<button class="btn-2'+(FPEDIT?' on':'')+'" onclick="FPEDIT=!FPEDIT;fpDraw()">'+(FPEDIT?'Done arranging':'Arrange')+'</button>':'')+
    fpRemoteNote()+'</div>';
  if(FPMODE==='list'){b.innerHTML=h+fpListHtml();return}
  if(!lv.length){
    b.innerHTML=h+'<div class="panel"><div class="eyebrow">No floor plans yet</div><p style="margin:4px 0 10px">Make a level for each floor, then drop the zones where they sit. You can add a picture of the floor plan or of the Compass floor graphic, or leave it as a plain grid.</p>'+
      (ed?'<div class="acts" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" onclick="fpAutoLevels()">Start one level per building</button><button class="btn-2" onclick="fpLevelSheet()">Add a level</button></div>':'<div class="dim">Ask a manager to set up the floor plans. Meanwhile, use List.</div>')+'</div>';
    return;
  }
  if(blds.length>1)h+='<div class="fpbar"><select aria-label="Building" onchange="const l=FP.levels.find(x=>x.building===this.value);FPLV=l&&l.id;fpDraw()">'+blds.map(x=>'<option'+(cur&&cur.building===x?' selected':'')+'>'+esc(x)+'</option>').join('')+'</select></div>';
  h+='<div class="fplv">'+lv.filter(l=>!cur||l.building===cur.building).map(l=>'<div class="'+(l.id===FPLV?'on':'')+'" onclick="FPLV='+l.id+';fpDraw()">'+esc(l.name)+'</div>').join('')+
    (ed&&FPEDIT?'<div onclick="fpLevelSheet()">+ Level</div>':'')+'</div>';
  h+='<div class="fpstage'+(cur&&cur.has_image?'':' grid')+(FPEDIT?' edit':'')+'" id="fpStage">'+(cur&&cur.has_image?'<img id="fpImg" alt="">':'')+'<div id="fpPins"></div></div>';
  h+='<div class="fpleg"><span><i style="background:#1e4f9a"></i>3°+ under</span><span><i style="background:#2b6cb0"></i>Under</span><span><i style="background:#1F7A56"></i>At setpoint</span><span><i style="background:#c97a12"></i>Over</span><span><i style="background:#B8322A"></i>3°+ over</span><span><i style="background:#5d6b7d"></i>No reading</span></div>';
  if(FPEDIT&&cur){
    const placed=new Set(FP.pins.map(p=>p.eid)),left=fpZones().filter(z=>!placed.has(z.eid));
    h+='<div class="panel"><div class="eyebrow">Not on a plan yet · tap to drop on '+esc(cur.name)+'</div><div class="fptray">'+
      (left.length?left.map(z=>'<span onclick="fpDrop(\''+z.eid+'\')">'+esc(z.tag)+' · '+esc(z.name)+'</span>').join(''):'<span class="dim" style="border:0;background:none;cursor:default">Every zone is placed.</span>')+'</div>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn-2" onclick="fpLevelSheet('+cur.id+')">Edit this level</button><button class="btn-2" onclick="fpLevelSheet()">Add a level</button></div>'+
      '<div class="dim" style="font-size:12.5px;margin-top:8px">Drag a pin to move it. The red x takes it off the plan.</div></div>';
  }
  b.innerHTML=h;
  if(cur&&cur.has_image)fpImg(cur);
  fpPins();
}
function fpRemoteNote(){
  if(PLMODE==='demo')return '<span class="dim" style="font-size:12.5px">Demo: setpoint changes move the simulation only.</span>';
  if(!FPZ||!FPZ.gateway)return '';
  if(!FPZ.enabled)return '<span class="ctlsw off"><i></i>Remote control off</span>';
  return '<span class="ctlsw '+(FPZ.gateway.online?'on':'off')+'"><i></i>'+(FPZ.gateway.online?'HVAC PC online':'HVAC PC not polling')+'</span>';
}
async function fpImg(l){
  const el=$('fpImg');if(!el)return;
  const k=l.id+'@'+l.updated_at;
  if(!FPIMG[k]){
    try{const r=await fetch('/api/zones/levels/'+l.id+'/image?v='+encodeURIComponent(l.updated_at||''),{headers:TOKEN?{Authorization:'Bearer '+TOKEN}:{}});if(!r.ok)throw 0;FPIMG[k]=URL.createObjectURL(await r.blob())}catch(e){return}
  }
  const e2=$('fpImg');if(e2)e2.src=FPIMG[k];
}
function fpPins(){
  const box=$('fpPins');if(!box)return;
  const Z=Object.fromEntries(fpZones().map(z=>[z.eid,z]));
  box.innerHTML=FP.pins.filter(p=>p.level_id===FPLV&&Z[p.eid]).map(p=>{
    const z=Z[p.eid];
    return '<div class="fppin '+fpCls(z)+(fpPend(z.eid)?' pend':'')+'" id="fpp-'+fpId(z.eid)+'" data-eid="'+z.eid+'" style="left:'+(p.x*100).toFixed(2)+'%;top:'+(p.y*100).toFixed(2)+'%">'+
      '<div class="b">'+fpT(z.space)+'<small>'+(z.sp!=null?'SP '+(+z.sp).toFixed(1)+'°':z.ctl?'SP --':'AHU')+'</small></div><div class="n">'+esc(p.label||z.tag)+'</div><span class="x" title="Take off the plan">✕</span></div>';
  }).join('');
  box.querySelectorAll('.fppin').forEach(fpWire);
}
const fpId=e=>e.replace(/[^\w]/g,'_');
function fpRefresh(){
  if(PLVIEW!=='floors'||!FP)return;
  if(FPMODE==='list'){const l=$('fpList');if(l)l.outerHTML=fpListHtml();return}
  const Z=Object.fromEntries(fpZones().map(z=>[z.eid,z]));
  document.querySelectorAll('#fpPins .fppin').forEach(el=>{
    const z=Z[el.dataset.eid];if(!z||el.classList.contains('drag'))return;
    el.className='fppin '+fpCls(z)+(fpPend(z.eid)?' pend':'');
    el.querySelector('.b').innerHTML=fpT(z.space)+'<small>'+(z.sp!=null?'SP '+(+z.sp).toFixed(1)+'°':z.ctl?'SP --':'AHU')+'</small>';
  });
  const s=$('fpSheetVals');if(s)fpSheetVals(s.dataset.eid);
}
function fpListHtml(){
  const zs=fpZones(),blds=[...new Set(zs.map(z=>z.building))];
  return '<div id="fpList">'+blds.map(b=>'<div class="panel"><div class="eyebrow">'+esc(b)+'</div><div class="fplist">'+zs.filter(z=>z.building===b).map(z=>{
    const c=fpCls(z),col={ok:'#1F7A56',cool:'#2b6cb0',cold:'#1e4f9a',warm:'#c97a12',hot:'#B8322A',nd:'#5d6b7d'}[c];
    return '<div class="r" onclick="fpOpen(\''+z.eid+'\')"><div><div class="t">'+esc(z.tag)+' · '+esc(z.name)+'</div><div class="s">'+(z.ctl?(z.sp!=null?'Setpoint '+(+z.sp).toFixed(1)+'°F':'No setpoint reading'):'Air handler, read only')+(fpPend(z.eid)?' · change pending':'')+'</div></div>'+
      '<span class="fpdot" style="background:'+col+'"></span><b>'+fpT(z.space)+'</b></div>';
  }).join('')+'</div></div>').join('')+'</div>';
}

/* ---------- setpoint sheet ---------- */
function fpOpen(eid){
  const z=fpZones().find(x=>x.eid===eid);if(!z)return;
  const c=fpCtl(eid), demo=PLMODE==='demo', lim=(FPZ&&FPZ.zone_limits)||[62,80];
  const canW=ME&&['admin','manager','tech'].includes(ME.role);
  let why='';
  if(!z.ctl)why='Air handlers are read only here. Change their setpoints on Plant > Controls or in Compass.';
  else if(!canW)why='Your role can see zone temperatures but not change them.';
  else if(!demo&&!(FPZ&&FPZ.enabled))why='Remote control is off. An admin or manager can turn it on at the top of Plant > Controls.';
  else if(!demo&&c&&!c.mapped)why=c.help&&/can't be written/.test(c.help)?c.help:'No writable space setpoint is mapped for '+z.tag+' yet. Open it on Air side > '+(z.eid.startsWith('fcu')?'Fan coils':'Zones')+' and set the Space setpoint point.';
  const start=z.sp!=null?Math.round(z.sp*2)/2:72;
  sheet(z.tag+' · '+z.name,z.building,
    '<div id="fpSheetVals" data-eid="'+eid+'"></div>'+
    (why?'<div class="note" style="margin-top:6px">'+esc(why)+'</div>':
    '<label class="fl">New setpoint (°F)</label><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><div class="ctlstep"><button onclick="fpNudge(-1)" aria-label="Down half a degree">−</button><input id="fpSp" type="number" step="0.5" min="'+lim[0]+'" max="'+lim[1]+'" value="'+start.toFixed(1)+'" inputmode="decimal"><button onclick="fpNudge(1)" aria-label="Up half a degree">+</button></div>'+
    '<div class="ctlchips" style="margin:0">'+[68,70,72,74].map(v=>'<span onclick="$(\'fpSp\').value=\''+v.toFixed(1)+'\'">'+v+'°</span>').join('')+'</div></div>'+
    '<div class="dim" style="font-size:12.5px;margin-top:4px">Allowed '+lim[0]+' to '+lim[1]+'°F'+(c&&c.point?' · writes '+esc(c.point)+' ('+esc(c.object)+')':'')+'</div>'+
    '<label class="fl">Why</label><input id="fpWhy" value="Comfort: '+esc(z.name)+'" maxlength="300">'+
    '<button class="btn" style="width:100%;margin-top:12px" onclick="fpSend(\''+eid+'\')">Change setpoint</button>')
  );
  fpSheetVals(eid);
}
function fpSheetVals(eid){
  const el=$('fpSheetVals');if(!el)return;
  const z=fpZones().find(x=>x.eid===eid);if(!z)return;
  const c=fpCtl(eid),L=c&&c.last;
  el.innerHTML='<div class="fpbig"><div><b style="color:'+({ok:'var(--mint)',hot:'var(--rose)',warm:'#c97a12',cool:'#2b6cb0',cold:'#1e4f9a',nd:'var(--dim)'}[fpCls(z)])+'">'+fpT(z.space)+'</b><span>Space now</span></div><div><b>'+(z.sp==null?'--':(+z.sp).toFixed(1)+'°')+'</b><span>Setpoint</span></div>'+(z.occ!=null?'<div><b style="font-size:20px;line-height:2">'+(z.occ?'Occupied':'Unocc.')+'</b><span>Schedule</span></div>':'')+'</div>'+
    (L?'<div class="ctlst" style="margin-bottom:8px"><span class="chip '+L.status+'">'+esc(L.status.toUpperCase())+'</span>'+(L.status==='pending'||L.status==='sent'?'<span class="spin"></span>':'')+
      '<span>'+esc((L.value!=null?(+L.value).toFixed(1)+'°F':'')+' by '+(L.requested_by||'')+(L.result?' · '+L.result:''))+'</span></div>':'');
}
function fpNudge(d){const e=$('fpSp'),lim=(FPZ&&FPZ.zone_limits)||[62,80];let v=(+e.value||72)+d*.5;v=Math.max(lim[0],Math.min(lim[1],v));e.value=v.toFixed(1)}
async function fpSend(eid){
  const v=+$('fpSp').value,why=($('fpWhy').value||'').trim(),lim=(FPZ&&FPZ.zone_limits)||[62,80];
  if(!isFinite(v)||v<lim[0]||v>lim[1]){toast('Setpoint must be '+lim[0]+' to '+lim[1]+'°F');return}
  if(why.length<3){toast('Say why, so the log makes sense later');return}
  if(PLMODE==='demo'){FPDEMO_SP[eid]=Math.round(v*2)/2;fpDemoPush(eid);closeSheet();toast('Demo setpoint changed');fpRefresh();return}
  try{FPZ=await api('/plant/controls/zsp.'+eid,{method:'POST',body:{value:v,reason:why}});closeSheet();toast('Sent. Waiting for the HVAC PC.');fpRefresh();fpTimer()}
  catch(e){toast(e.message)}
}
/* demo: let the space drift toward the new setpoint */
function fpDemoPush(eid){
  if(typeof EQSIM==='undefined'||!EQSIM||!EQSIM[eid])return;
  const u=EQSIM[eid];if(u.sp!=null)u.sp=FPDEMO_SP[eid];
}
if(typeof eqVals==='function'){
  const _ev=eqVals;
  eqVals=function(){const L=_ev.apply(this,arguments);if(PLMODE!=='demo')return L;
    return L.map(e=>{const sp=FPDEMO_SP[e.id];if(sp==null||!e.v||e.v.space==null||fpBad(e.v.space))return e;
      const u=EQSIM&&EQSIM[e.id];if(u){u._fp=(u._fp==null?e.v.space:u._fp);u._fp+=(sp-u._fp)*.02}
      return Object.assign({},e,{v:Object.assign({},e.v,{space_sp:sp,space:u&&u._fp!=null?u._fp:e.v.space})})});};
}

/* ---------- arranging (managers) ---------- */
function fpWire(el){
  el.querySelector('.x').onclick=ev=>{ev.stopPropagation();fpSavePins([{eid:el.dataset.eid,level_id:null}])};
  let sx=0,sy=0,moved=false,down=false;
  el.addEventListener('pointerdown',ev=>{if(!FPEDIT)return;down=true;moved=false;sx=ev.clientX;sy=ev.clientY;el.setPointerCapture(ev.pointerId);ev.preventDefault()});
  el.addEventListener('pointermove',ev=>{
    if(!FPEDIT||!down)return;
    if(!moved&&Math.hypot(ev.clientX-sx,ev.clientY-sy)<4)return;
    moved=true;el.classList.add('drag');
    const r=$('fpStage').getBoundingClientRect();
    el.style.left=(Math.max(0,Math.min(1,(ev.clientX-r.left)/r.width))*100)+'%';el.style.top=(Math.max(0,Math.min(1,(ev.clientY-r.top)/r.height))*100)+'%';
  });
  el.addEventListener('pointerup',ev=>{
    if(FPEDIT&&down&&moved){el.classList.remove('drag');fpSavePins([{eid:el.dataset.eid,level_id:FPLV,x:parseFloat(el.style.left)/100,y:parseFloat(el.style.top)/100}])}
    down=false;
  });
  el.addEventListener('click',()=>{if(!FPEDIT)fpOpen(el.dataset.eid)});
}
function fpDrop(eid){
  const n=FP.pins.filter(p=>p.level_id===FPLV).length;
  fpSavePins([{eid,level_id:FPLV,x:.12+(n%6)*.15,y:.15+Math.floor(n/6)%5*.18}]);
}
async function fpSavePins(pins){
  if(PLMODE==='demo'&&!(FP&&FP.can_edit)){toast('Only an admin or manager can arrange the plans');return}
  try{const r=await api('/zones/pins',{method:'POST',body:{pins}});FP.pins=r.pins;fpDraw()}catch(e){toast(e.message)}
}
async function fpAutoLevels(){
  const zs=fpZones(),blds=[...new Set(zs.map(z=>z.building))];
  try{
    for(const b of blds)await api('/zones/levels',{method:'POST',body:{building:b,name:'Main level'}});
    FP=await api('/zones/plan');
    const pins=[];
    blds.forEach(b=>{const l=FP.levels.find(x=>x.building===b);zs.filter(z=>z.building===b).forEach((z,i)=>pins.push({eid:z.eid,level_id:l.id,x:.09+(i%7)*.137,y:.14+Math.floor(i/7)*.2}))});
    const r=await api('/zones/pins',{method:'POST',body:{pins}});FP.pins=r.pins;FPLV=FP.levels[0].id;FPMODE='plan';FPEDIT=true;fpDraw();
    toast('Levels made. Drag the zones where they sit, or add a floor plan picture.');
  }catch(e){toast(e.message)}
}
function fpLevelSheet(id){
  const l=id?FP.levels.find(x=>x.id===id):null,cur=FP.levels.find(x=>x.id===FPLV);
  const blds=[...new Set(fpZones().map(z=>z.building).concat(FP.levels.map(x=>x.building)))];
  sheet(l?'Edit level':'Add a level','Floor plans',
    '<label class="fl">Building</label><input id="fpB" list="fpBl" value="'+esc(l?l.building:(cur?cur.building:blds[0]||''))+'"><datalist id="fpBl">'+blds.map(b=>'<option value="'+esc(b)+'">').join('')+'</datalist>'+
    '<label class="fl">Level name</label><input id="fpN" value="'+esc(l?l.name:'')+'" placeholder="Lower level, Main floor, Second floor">'+
    '<label class="fl">Order (lower numbers first)</label><input id="fpS" type="number" value="'+(l?l.sort||0:FP.levels.length)+'">'+
    '<label class="fl">Floor plan picture (optional)</label><input id="fpF" type="file" accept="image/*">'+
    '<div class="dim" style="font-size:12.5px;margin-top:4px">A floor plan drawing, a photo of the posted plan, or a screenshot of the Compass floor graphic. It is shrunk on the phone before it uploads.</div>'+
    (l&&l.has_image?'<label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:14px"><input type="checkbox" id="fpClr" style="width:auto;min-height:0"> Remove the picture (plain grid)</label>':'')+
    '<div id="fpMsg" class="dim" style="margin-top:8px"></div>'+
    '<button class="btn" style="width:100%;margin-top:12px" onclick="fpLevelSave('+(l?l.id:'')+')">Save level</button>'+
    (l?'<button class="btn-2" style="width:100%;margin-top:8px;color:var(--rose)" onclick="fpLevelDel('+l.id+')">Delete level</button>':''));
}
function fpShrink(file){
  return new Promise((ok,bad)=>{const im=new Image();im.onload=()=>{const k=Math.min(1,1800/Math.max(im.width,im.height)),c=document.createElement('canvas');
    c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);
    ok({data:c.toDataURL('image/jpeg',.82),w:c.width,h:c.height})};im.onerror=()=>bad(new Error('Could not read that picture'));im.src=URL.createObjectURL(file)});
}
async function fpLevelSave(id){
  const body={id:id||undefined,building:$('fpB').value.trim(),name:$('fpN').value.trim(),sort:+$('fpS').value||0,clear_image:!!($('fpClr')&&$('fpClr').checked)};
  if(!body.building||!body.name){$('fpMsg').textContent='Give the building and the level name.';return}
  const f=$('fpF').files[0];
  try{
    if(f){$('fpMsg').textContent='Preparing the picture…';const s=await fpShrink(f);body.image=s.data;body.img_w=s.w;body.img_h=s.h}
    $('fpMsg').textContent='Saving…';
    const r=await api('/zones/levels',{method:'POST',body});FP.levels=r.levels;
    if(!id){const n=r.levels.filter(x=>x.building===body.building&&x.name===body.name).pop();if(n)FPLV=n.id}
    closeSheet();FPMODE='plan';fpDraw();
  }catch(e){$('fpMsg').innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'}
}
async function fpLevelDel(id){
  if(!confirm('Delete this level? Its zones go back to the not-placed list.'))return;
  try{const r=await api('/zones/levels/'+id,{method:'DELETE'});FP.levels=r.levels;FP.pins=FP.pins.filter(p=>p.level_id!==id);FPLV=FP.levels.length?FP.levels[0].id:null;closeSheet();fpDraw()}catch(e){toast(e.message)}
}
