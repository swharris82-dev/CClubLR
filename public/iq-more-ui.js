/* Clubhouse IQ: data feeds and gaps on the Plant screen, ranked-fault checks,
   refrigerant leak log, voice notes into work orders, and energy per building.
   Loaded after club-extras-ui.js. */
(function(){
const e2=s=>esc(s==null?'':String(s));
const canEditX=()=>ME&&!['staff','viewer'].includes(ME.role);
const ago=t=>{ if(!t) return 'never'; const m=Math.round((Date.now()-Date.parse(t))/60000); return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' hr ago':Math.round(m/1440)+' days ago'; };
const when=t=>{try{return new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});}catch(e){return ''}};

/* ================= Plant: what to check for the new alarms ================= */
if(typeof PL_CHECKS==='object'){
  const pc=['On the HVAC PC (A8), open Task Scheduler and find the task named in the alarm.','If it shows Ready or Stopped instead of Running, right-click it and choose Run.','If it stopped on its own after about 3 days, run gateway\\fix_task_limits.bat as administrator once.','Check the PC is on, awake and online (sleep and Windows updates stop the tasks too).'];
  PL_CHECKS['wd.gateway']=pc; PL_CHECKS['wd.scanner']=pc; PL_CHECKS['wd.control']=pc.concat(['Setpoint and damper changes from the app wait until this task runs again.']);
  PL_CHECKS['frz.hw']=['Start the hot water pump from the BAS or at its starter.','Check the pump shaft is turning, not just the motor.','Leave it running until the freeze is over.'];
  PL_CHECKS['frz.boil']=['Enable at least one boiler and watch it light.','Check the boiler display for a lockout before night.','Confirm hot water supply climbs toward setpoint.'];
  PL_CHECKS['frz.oa']=['Start the hot water pump now.','Walk the air handlers with outside air dampers open and check the freeze stats have not tripped.','Close outside air dampers on units that are off.'];
  PL_CHECKS['frz.cw']=['Check the tower basin heater is on and its thermostat is set.','If the tower is not needed, drain the basin and exposed condenser piping.','Or run the condenser water pump to keep water moving.'];
  ['lchwt','chws','chwr','ecwt','oa_db','walkin_temp','hws','hwr'].forEach(k=>PL_CHECKS['wd.stuck.'+k]=['Compare with a hand thermometer or the pipe thermometer at the sensor.','In the BAS, see whether the point is overridden (a number in the override box). Release it.','Check the sensor wiring at the controller.']);
}
if(typeof AHU_CHECKS==='object') Object.assign(AHU_CHECKS,{
  g36matlo:['Mixed air reads colder than both outside and return air, which cannot happen. Check the mixed air sensor first.','A sensor near the outside air damper reads too low; an averaging sensor across the duct fixes it.','Compare return and outside air sensors with a hand thermometer.'],
  g36mathi:['Mixed air reads warmer than both outside and return air. Check the mixed air sensor and its location.','A sensor too close to a preheat or the fan picks up heat.'],
  g36chwleak:['Air leaves the cooling coil colder than it entered with the chilled water valve shut. The valve is passing.','Feel the coil supply and return pipes. Cold return with the valve at 0% confirms it.','Stroke the valve and check the actuator reaches fully closed. Plan a valve or seat replacement.'],
  g36hwleak:['Air leaves the coil warmer than it entered with the hot water valve shut. The valve is passing, and the chilled water valve fights it.','Feel the hot water return pipe. Warm with the valve at 0% confirms it.','Stroke the valve and actuator; plan a valve replacement.'],
  g36econhot:['The outside air damper is well above minimum while it is hotter outside than inside.','Check the damper actuator and linkage, and whether the BAS output is overridden.','Hot, humid outside air here costs chilled water all afternoon.'],
  g36noecon:['It is cool enough outside to cool with outside air, but the unit is using chilled water with the damper near minimum.','Check the economizer is enabled in the BAS and its lockout setpoint.','Check the damper actuator moves when commanded. If this unit has a fixed outside air damper, add it to AHU_NO_ECON on the server.']
});

/* ================= Plant: weather advice and degree days ================= */
function plAdvice(after){
  const P=(typeof PL!=='undefined'&&PL)||{}; const A=P.advice||[];
  let p=$('plAdvice');
  if(!A.length){ if(p) p.remove(); return; }
  if(!p){ p=document.createElement('div'); p.className='panel'; p.id='plAdvice'; after.insertAdjacentElement('afterend',p); }
  p.innerHTML='<div class="eyebrow">Weather and the plant</div>'+A.map(a=>'<div class="note '+(a.kind==='freeze'?'n-warr':'n-hist')+'" style="margin-top:8px"><b>'+e2(a.title)+'</b>'+e2(a.detail)+'</div>').join('');
}
let DD=null, DD_AT=0;
function ddLoad(){ if(DD_AT&&Date.now()-DD_AT<30*60e3) return; DD_AT=Date.now(); api('/degree-days?days=400').then(d=>{DD=d}).catch(()=>{}); }
function ddHtml(){
  ddLoad(); if(!DD||!DD.days.length) return '';
  const last=DD.days[DD.days.length-1], m=last.day.slice(0,7), ly=(+m.slice(0,4)-1)+m.slice(4);
  const sum=(arr,k)=>Math.round(arr.reduce((t,r)=>t+r[k],0));
  const mtd=DD.days.filter(r=>r.day.slice(0,7)===m), lyd=DD.days.filter(r=>r.day.slice(0,7)===ly&&r.day.slice(8)<=last.day.slice(8));
  const heat=sum(mtd,'hdd')>=sum(mtd,'cdd');
  const k=heat?'hdd':'cdd', nm=heat?'heating':'cooling';
  return '<div class="eyebrow" style="margin-top:14px">Degree days, base '+DD.base+'°F</div>'+
    '<div class="mid" style="font-size:14px">'+e2(fmtDay(last.day))+': '+last.hdd+' heating, '+last.cdd+' cooling (high '+Math.round(last.hi)+'°, low '+Math.round(last.lo)+'°)</div>'+
    '<div class="mid" style="font-size:14px">This month so far: '+sum(mtd,k)+' '+nm+' degree days'+(lyd.length>=mtd.length-2&&lyd.length?', '+sum(lyd,k)+' by this date last year':'')+'.</div>'+
    '<div class="dim" style="font-size:12px">From '+e2(DD.source_note)+'.</div>';
}
const fmtDay=d=>{try{return new Date(d+'T12:00:00').toLocaleDateString([], {weekday:'short',month:'short',day:'numeric'})}catch(e){return d}};

/* ================= Plant: data feeds and gaps ================= */
function feedsHtml(){
  const P=(typeof PL!=='undefined'&&PL)||{}; const F=P.feeds||[], G=P.gaps||[];
  if(!F.length&&!G.length) return '';
  let h='<div class="eyebrow">Data from the HVAC PC</div>';
  h+=F.map(f=>{ const m=f.last_at?(Date.now()-Date.parse(f.last_at))/60000:null; const bad=m==null?false:m>15;
    return '<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--edge);font-size:14px"><span>'+e2(f.label)+'</span><span style="color:'+(bad?'var(--rose)':'var(--mid)')+'">'+(f.last_at?'last sent '+ago(f.last_at):'not set up')+'</span></div>'; }).join('');
  if(G.length){
    h+='<details style="margin-top:8px"><summary class="dim" style="cursor:pointer;font-size:13px">'+G.length+' gap'+(G.length===1?'':'s')+' in the data</summary>'+
      G.map(g=>'<div class="mid" style="font-size:13px;padding:5px 0;border-bottom:1px solid var(--edge)">'+e2(g.label||g.source)+': '+e2(when(g.started_at))+(g.ended_at?' to '+e2(when(g.ended_at))+' ('+(g.minutes>=120?Math.round(g.minutes/60)+' hr':g.minutes+' min')+')':', still missing')+'</div>').join('')+'</details>';
  }
  return h;
}
window.plAlarmCards=(orig=>function(A){
  orig.apply(this,arguments);
  if(typeof PLMODE!=='undefined'&&PLMODE==='demo') return;
  const alm=$('plAlm'); if(!alm) return;
  const panel=alm.closest('.panel'); if(!panel) return;
  plAdvice(panel);
  let p=$('plFeeds'); const h=feedsHtml()+ddHtml();
  if(!h){ if(p) p.remove(); return; }
  if(!p){ p=document.createElement('div'); p.className='panel'; p.id='plFeeds'; panel.insertAdjacentElement('afterend',p); }
  const keep=p.querySelector('details')&&p.querySelector('details').open;
  p.innerHTML=h; if(keep&&p.querySelector('details')) p.querySelector('details').open=true;
})(window.plAlarmCards);
(function(){const s=document.createElement('style');s.textContent='.plscore{display:inline-block;min-width:28px;text-align:center;font-weight:700;font-size:11.5px;border-radius:6px;padding:1px 5px;background:var(--deep);border:1px solid var(--edge);color:var(--text)}';document.head.appendChild(s)})();

/* ================= Refrigerant leak log (equipment record + dashboard) ================= */
const REF_EV={add:'Refrigerant added',recover:'Refrigerant recovered',inspect:'Leak inspection',repair:'Leak repair',initial_test:'Initial verification test',followup_test:'Follow-up verification test',plan:'Retrofit or retirement plan',retire:'Retired or replaced',note:'Note'};
const REF_KIND={comfort:'Comfort cooling',commercial:'Commercial refrigeration',ipr:'Industrial process refrigeration'};
let REF_UNIT=null;
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const fmtD=d=>{try{return new Date(d+'T12:00:00').toLocaleDateString([], {month:'short',day:'numeric',year:'numeric'})}catch(e){return d}};
function refStatusLine(a){
  const s=a.status||{};
  if(!s.covered) return '<div class="dim" style="font-size:13px">'+e2(s.why||'Not covered by EPA leak repair rules.')+'</div>';
  let h='<div class="dim" style="font-size:13px">'+e2(s.rule)+'. Repair is needed above '+s.trigger+'% a year ('+e2(s.kind_label.toLowerCase())+').</div>';
  if(s.open){ const late=s.open.days_left<0;
    h+='<div class="note '+(late?'n-safe':'n-warr')+'" style="margin-top:8px"><b>Leak rate '+s.open.rate+'% on '+e2(fmtD(s.open.on_date))+'</b>'+
      'Repair it and pass a follow-up verification test by '+e2(fmtD(s.open.due))+(late?' (that date has passed)':' ('+s.open.days_left+' days left)')+
      '. Still to log: '+[s.open.repaired?'':'repair',s.open.initialOk?'':'initial test',s.open.followOk?'':'follow-up test'].filter(Boolean).join(', ')+'. A retrofit or retirement plan also closes it.</div>'; }
  else if(s.last_add) h+='<div class="mid" style="font-size:13px;margin-top:4px">Last add '+e2(fmtD(s.last_add.on_date))+': '+s.last_add.lbs+' lb, '+(s.last_add.rate==null?'?':s.last_add.rate+'%')+' a year.</div>';
  (s.chronic||[]).forEach(c=>h+='<div class="note n-safe" style="margin-top:8px"><b>Chronic leaker in '+c.year+'</b>'+c.lbs+' lb added that year, more than 125% of the full charge. A report to EPA is due by '+e2(fmtD(c.report_due))+'. Check the rule for what it needs.</div>');
  return h;
}
function refEventRow(e){
  return '<div style="padding:7px 0;border-bottom:1px solid var(--edge);font-size:13.5px"><div style="display:flex;justify-content:space-between;gap:8px"><span><b>'+e2(e.kind_label||REF_EV[e.kind]||e.kind)+'</b>'+(e.lbs!=null?' · '+e.lbs+' lb':'')+(e.leak_rate!=null?' · '+e.leak_rate+'% a year':'')+(e.result?' · '+e2(e.result):'')+'</span><span class="dim">'+e2(fmtD(e.on_date))+'</span></div>'+
    '<div class="dim" style="font-size:12px">'+[e.tech,e.cert?'cert '+e.cert:'',e.wo_id?'work order #'+e.wo_id:''].filter(Boolean).map(e2).join(' · ')+(e.notes?'<br>'+e2(e.notes):'')+
    (ME&&['admin','manager'].includes(ME.role)?' <a href="#" onclick="refDelEv('+e.id+');return false">Remove</a>':'')+'</div></div>';
}
function refApplianceHtml(a){
  const w=canEditX(), id=a.id;
  let h='<div style="border:1px solid var(--edge);border-radius:12px;padding:10px 12px;margin-top:10px">'+
    '<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b>'+e2(a.name)+'</b><span class="dim" style="font-size:13px">'+e2(a.refrigerant||'?')+' · '+(a.charge_lb==null?'charge ?':a.charge_lb+' lb')+(a.retired_at?' · retired':'')+'</span></div>'+refStatusLine(a);
  if(w&&!a.retired_at) h+='<details style="margin-top:8px"><summary style="cursor:pointer;font-weight:600">Log an entry</summary><div style="display:grid;gap:8px;margin-top:8px">'+
    '<select id="refK'+id+'" onchange="refKind('+id+')">'+Object.entries(REF_EV).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select>'+
    '<div style="display:flex;gap:8px"><input id="refD'+id+'" type="date" value="'+today()+'" max="'+today()+'" style="flex:1"><input id="refL'+id+'" type="number" step="0.1" min="0" placeholder="Pounds" style="flex:1"></div>'+
    '<select id="refR'+id+'" class="hide"><option value="">Result</option><option>Pass</option><option>Fail</option></select>'+
    '<div style="display:flex;gap:8px"><input id="refT'+id+'" placeholder="Tech" value="'+e2(ME&&ME.name||'')+'" style="flex:1"><input id="refC'+id+'" placeholder="608 cert #" style="flex:1"><input id="refW'+id+'" type="number" placeholder="WO #" style="width:90px"></div>'+
    '<input id="refN'+id+'" placeholder="Notes: where the leak was, what was done">'+
    '<button class="btn" onclick="refSaveEv('+id+')">Save entry</button></div></details>';
  const ev=a.events||[];
  if(ev.length) h+='<details style="margin-top:6px"><summary class="dim" style="cursor:pointer;font-size:13px">History, last 3 years ('+ev.length+')</summary>'+ev.map(refEventRow).join('')+'</details>';
  h+='<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn-2" onclick="refPrint('+id+')">Print record</button>'+(w?'<button class="btn-2" onclick="refEdit('+id+')">Edit</button>':'')+'</div></div>';
  return h;
}
function refFormHtml(a,suggest){
  a=a||{}; const k=a.id||'new';
  return '<div style="display:grid;gap:8px;margin-top:10px" id="refF'+k+'">'+
    '<input id="refFn'+k+'" placeholder="Name, e.g. Walk-in cooler or Chiller circuit 1" value="'+e2(a.name||'')+'">'+
    '<div style="display:flex;gap:8px"><input id="refFg'+k+'" placeholder="Refrigerant, e.g. R-410A" value="'+e2(a.refrigerant||suggest||'')+'" style="flex:1"><input id="refFc'+k+'" type="number" step="0.1" min="0" placeholder="Full charge, lb" value="'+(a.charge_lb==null?'':a.charge_lb)+'" style="flex:1"></div>'+
    '<select id="refFk'+k+'">'+Object.entries(REF_KIND).map(([v,l])=>'<option value="'+v+'"'+(a.kind===v?' selected':'')+'>'+l+'</option>').join('')+'</select>'+
    '<div class="dim" style="font-size:12px">Comfort cooling is air conditioning. Commercial refrigeration is the walk-in, reach-ins and ice machines. Take the full charge from the nameplate.</div>'+
    '<button class="btn" onclick="refSaveAp(\''+k+'\')">Save</button></div>';
}
async function refLoad(){
  const p=$('refPanel'); if(!p||!UNIT) return;
  try{ const d=await api('/unit/'+encodeURIComponent(UNIT.apt)+'/refrigerant'); if(!UNIT||$('refPanel')!==p) return; REF_UNIT=d; p.innerHTML=refUnitHtml(d); }
  catch(e){ p.innerHTML='<div class="eyebrow">Refrigerant log</div><div class="dim">'+e2(e.message)+'</div>'; }
}
function refUnitHtml(d){
  let h='<div class="eyebrow">Refrigerant log</div>';
  if(!d.appliances.length) h+='<div class="dim" style="font-size:14px">Nothing logged yet. Add the refrigerant and full charge to track leak rates and EPA repair dates.</div>';
  h+=d.appliances.map(refApplianceHtml).join('');
  if(canEditX()) h+='<details style="margin-top:10px"'+(d.appliances.length?'':' open')+'><summary style="cursor:pointer;font-weight:600">Add a refrigerant circuit</summary>'+refFormHtml({name:UNIT.apt},d.suggest)+'</details>';
  return h;
}
window.refKind=id=>{ const k=$('refK'+id).value; $('refR'+id).classList.toggle('hide',!/test|inspect/.test(k)); };
window.refSaveEv=async function(id){
  const b={kind:$('refK'+id).value,on_date:$('refD'+id).value,lbs:$('refL'+id).value,result:$('refR'+id).value,tech:$('refT'+id).value,cert:$('refC'+id).value,wo_id:$('refW'+id).value,notes:$('refN'+id).value};
  try{ const a=await api('/refrigerant/'+id+'/events',{method:'POST',body:b});
    const s=a.status||{}; toast(s.open&&s.open.add_id&&b.kind==='add'?'Saved. Leak rate '+s.open.rate+'%, repair due by '+fmtD(s.open.due):'Saved');
    refLoad(); refDash(true); }catch(e){ toast(e.message); }
};
window.refSaveAp=async function(k){
  const b={name:$('refFn'+k).value,refrigerant:$('refFg'+k).value,charge_lb:$('refFc'+k).value,kind:$('refFk'+k).value};
  try{ if(k==='new'){ b.apt=UNIT&&UNIT.apt; await api('/refrigerant',{method:'POST',body:b}); } else await api('/refrigerant/'+k,{method:'PUT',body:b});
    toast('Saved'); refLoad(); refDash(true); }catch(e){ toast(e.message); }
};
window.refEdit=function(id){
  const a=(REF_UNIT&&REF_UNIT.appliances||[]).find(x=>x.id===id)||(REF_ALL||[]).find(x=>x.id===id); if(!a) return;
  const box=document.createElement('div'); box.innerHTML=refFormHtml(a);
  const btn=event&&event.target; if(btn&&btn.parentNode) btn.parentNode.insertAdjacentElement('afterend',box);
};
window.refDelEv=async function(id){
  if(!confirm('Remove this log entry? EPA expects these records kept for 3 years.')) return;
  try{ await api('/refrigerant/events/'+id,{method:'DELETE'}); refLoad(); refDash(true); }catch(e){ toast(e.message); }
};
window.refPrint=async function(id){
  try{
    const a=await api('/refrigerant/'+id), s=a.status||{};
    const w=window.open('','_blank'); if(!w) return toast('Allow pop-ups to print the record');
    const row=e=>'<tr><td>'+e2(e.on_date)+'</td><td>'+e2(e.kind_label)+'</td><td>'+(e.lbs==null?'':e.lbs)+'</td><td>'+(e.leak_rate==null?'':e.leak_rate+'%')+'</td><td>'+e2(e.result||'')+'</td><td>'+e2(e.tech||'')+(e.cert?' ('+e2(e.cert)+')':'')+'</td><td>'+(e.wo_id||'')+'</td><td>'+e2(e.notes||'')+'</td></tr>';
    w.document.write('<!doctype html><title>Refrigerant record</title><style>body{font-family:Arial,sans-serif;font-size:12px;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}h1{font-size:18px}</style>'+
      '<h1>Refrigerant service record: '+e2(a.name)+'</h1><p>'+e2(a.apt||'')+' · '+e2(a.refrigerant||'')+' · full charge '+(a.charge_lb==null?'?':a.charge_lb+' lb')+' · '+e2(s.kind_label||'')+'<br>'+e2(s.covered?s.rule+'. Trigger rate '+s.trigger+'%.':s.why)+'</p>'+
      '<table><tr><th>Date</th><th>What was done</th><th>Lb</th><th>Leak rate</th><th>Result</th><th>Tech</th><th>WO</th><th>Notes</th></tr>'+(a.events||[]).map(row).join('')+'</table>'+
      '<p>Printed '+e2(new Date().toLocaleString())+' from Clubhouse IQ. Covers the last 3 years.</p>');
    w.document.close(); w.focus(); w.print();
  }catch(e){ toast(e.message); }
};
window.drawRecord=(orig=>function(){
  orig.apply(this,arguments);
  const rb=$('recordBody'); if(!UNIT||!rb||$('refPanel')) return;
  const p=document.createElement('div'); p.className='panel'; p.id='refPanel';
  p.innerHTML='<div class="eyebrow">Refrigerant log</div><span class="spin"></span>';
  const m=$('mfPanel')||$('manPanel'); if(m&&m.parentNode===rb) m.insertAdjacentElement('afterend',p); else rb.appendChild(p);
  refLoad();
})(window.drawRecord);
let REF_ALL=null, REF_AT=0;
async function refDash(force){
  const body=$('dashBody'); if(!body||!ME||['staff'].includes(ME.role)) return;
  if(force||!REF_ALL||Date.now()-REF_AT>5*60e3){ try{ REF_ALL=(await api('/refrigerant')).appliances; REF_AT=Date.now(); }catch(e){ return; } }
  let p=$('dashRef'); const live=REF_ALL.filter(a=>!a.retired_at);
  if(!live.length){ if(p) p.remove(); return; }
  if(!p){ p=document.createElement('div'); p.className='panel'; p.id='dashRef'; const wx=$('dashWx'); if(wx) wx.insertAdjacentElement('afterend',p); else body.appendChild(p); }
  const need=live.filter(a=>['open','late','chronic'].includes(a.status.level));
  p.innerHTML='<div class="eyebrow">Refrigerant leak log</div>'+(need.length?need.map(a=>'<div style="padding:7px 0;border-bottom:1px solid var(--edge)"><a href="#" onclick="refOpen(\''+e2(a.apt)+'\');return false"><b>'+e2(a.name)+'</b></a>'+refStatusLine(a)+'</div>').join(''):
    '<div class="dim" style="font-size:14px">'+live.length+' circuit'+(live.length===1?'':'s')+' logged. No leak repairs due.</div>');
}
window.drawDash=(orig=>function(){ orig.apply(this,arguments); refDash(false); })(window.drawDash);
window.refOpen=apt=>{ if(!apt||!$('aptIn')) return; $('aptIn').value=apt; showTab('record'); if(typeof openUnit==='function') openUnit(); window.scrollTo(0,0); };

/* ================= Manual PDFs on the equipment record ================= */
async function mfLoad(){
  const p=$('mfPanel'); if(!p||!UNIT) return;
  try{ const d=await api('/unit/'+encodeURIComponent(UNIT.apt)+'/manual-files'); if($('mfPanel')!==p) return; p.innerHTML=mfHtml(d); }
  catch(e){ p.innerHTML='<div class="eyebrow">Manual PDFs</div><div class="dim">'+e2(e.message)+'</div>'; }
}
function mfHtml(d){
  let h='<div class="eyebrow">Manual PDFs</div><div class="dim" style="font-size:13px">Diagnosis reads these and points to the page it used'+(d.model&&d.model.model?'. Shared with every '+e2([d.model.manufacturer,d.model.model].filter(Boolean).join(' ')):'')+'.</div>';
  h+=(d.files||[]).map(f=>'<div style="display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid var(--edge)"><a href="'+e2(f.url)+'" target="_blank" rel="noopener">'+e2(f.title)+'</a><span class="dim" style="font-size:12px">'+Math.max(1,Math.round(f.bytes/1048576))+' MB'+(f.shared?' · same model':'')+
    (canEditX()&&!f.shared?' · <a href="#" onclick="mfDel('+f.id+');return false">Remove</a>':'')+'</span></div>'+mfExHtml(f)).join('');
  if(canEditX()) h+='<div style="display:grid;gap:8px;margin-top:10px"><input id="mfT" placeholder="Title, e.g. Installation and service manual"><input id="mfF" type="file" accept="application/pdf"><button class="btn-2" onclick="mfUp(this)">Upload PDF</button><div class="dim" style="font-size:12px">Up to '+(d.max_mb||30)+' MB.</div></div>';
  return h;
}
function mfExHtml(f){
  const x=f.extract, pg=r=>r.page?' <a href="'+e2(r.url)+'" target="_blank" rel="noopener" class="dim">p. '+r.page+'</a>':'';
  let h='';
  if(!x){ return canEditX()?'<div style="padding:4px 0 8px"><button class="btn-2" id="mfX'+f.id+'" onclick="mfExtract('+f.id+')">Pull fault codes, service intervals and parts</button></div>':''; }
  const n=x.fault_codes.length+x.intervals.length+x.parts.length;
  h+='<details style="padding:4px 0 8px"><summary class="dim" style="cursor:pointer;font-size:13px">From this manual: '+x.fault_codes.length+' fault codes, '+x.intervals.length+' service intervals, '+x.parts.length+' parts</summary>';
  if(x.fault_codes.length) h+='<div class="eyebrow" style="margin-top:8px">Fault codes</div>'+x.fault_codes.map(r=>'<div style="font-size:13px;padding:3px 0"><b>'+e2(r.code)+'</b> '+e2(r.meaning)+(r.action?'<div class="dim" style="font-size:12px">'+e2(r.action)+'</div>':'')+pg(r)+'</div>').join('');
  if(x.intervals.length) h+='<div class="eyebrow" style="margin-top:8px">Service intervals</div>'+x.intervals.map((r,i)=>'<div style="font-size:13px;padding:3px 0">'+e2(r.task)+' <span class="dim">· '+e2(r.every||'')+'</span>'+pg(r)+
    (canEditX()&&r.every_days?' <button class="btn-2" style="padding:2px 8px;font-size:12px" onclick="mfPm('+f.id+','+i+')">Add as PM</button>':'')+'</div>').join('');
  if(x.parts.length) h+='<div class="eyebrow" style="margin-top:8px">Parts</div>'+x.parts.map(r=>'<div style="font-size:13px;padding:3px 0">'+e2(r.part)+' <b>'+e2(r.part_no)+'</b>'+pg(r)+' <a href="https://www.grainger.com/search?searchQuery='+encodeURIComponent(r.part_no)+'" target="_blank" rel="noopener" class="dim">Grainger</a></div>').join('');
  if(!n) h+='<div class="dim" style="font-size:13px">Nothing found. The PDF may be scanned images.</div>';
  if(canEditX()) h+='<div style="margin-top:6px"><button class="btn-2" id="mfX'+f.id+'" onclick="mfExtract('+f.id+')">Read it again</button></div>';
  return h+'</details>';
}
let MF_LAST=null;
window.mfExtract=async function(id){
  const b=$('mfX'+id); if(b){ b.disabled=true; b.innerHTML='<span class="spin"></span> Reading the manual (can take a minute)…'; }
  try{ await api('/manual-files/'+id+'/extract',{method:'POST'}); toast('Pulled what the manual lists'); mfLoad(); }
  catch(e){ toast(e.message); if(b){ b.disabled=false; b.textContent='Try again'; } }
};
window.mfPm=async function(id,i){
  try{
    const d=await api('/unit/'+encodeURIComponent(UNIT.apt)+'/manual-files'); const f=(d.files||[]).find(x=>x.id===id); const r=f&&f.extract&&f.extract.intervals[i]; if(!r) return;
    if(!confirm('Add a PM on '+UNIT.apt+': "'+r.task+'" every '+r.every_days+' days?')) return;
    await api('/pm',{method:'POST',body:{apt:UNIT.apt,title:r.task,freq_days:r.every_days,checklist:'From '+f.title+(r.page?', page '+r.page:'')+': '+r.task+' ('+(r.every||'')+')'}});
    toast('PM added');
  }catch(e){ toast(e.message); }
};
window.mfUp=async function(btn){
  const f=$('mfF').files[0]; if(!f) return toast('Pick a PDF first');
  if(f.type&&f.type!=='application/pdf') return toast('That file is not a PDF');
  btn.disabled=true; btn.textContent='Uploading…';
  try{
    const r=await fetch('/api/unit/'+encodeURIComponent(UNIT.apt)+'/manual-files?title='+encodeURIComponent($('mfT').value.trim()||f.name.replace(/\.pdf$/i,'')),{method:'POST',headers:Object.assign({'Content-Type':'application/pdf'},TOKEN?{Authorization:'Bearer '+TOKEN}:{}),body:f});
    const j=await r.json().catch(()=>({})); if(!r.ok) throw new Error(j.error||(r.status===413?'That PDF is too big':'Upload failed'));
    toast('Manual saved'); mfLoad();
  }catch(e){ toast(e.message); btn.disabled=false; btn.textContent='Upload PDF'; }
};
window.mfDel=async function(id){ if(!confirm('Remove this manual PDF?')) return; try{ await api('/manual-files/'+id,{method:'DELETE'}); mfLoad(); }catch(e){ toast(e.message); } };
window.drawRecord=(orig=>function(){
  orig.apply(this,arguments);
  const rb=$('recordBody'); if(!UNIT||!rb||$('mfPanel')) return;
  const p=document.createElement('div'); p.className='panel'; p.id='mfPanel';
  p.innerHTML='<div class="eyebrow">Manual PDFs</div><span class="spin"></span>';
  const m=$('manPanel'); if(m&&m.parentNode===rb) m.insertAdjacentElement('afterend',p); else rb.appendChild(p);
  mfLoad();
})(window.drawRecord);

/* ================= Diagnosis: manual pages it used ================= */
if(typeof drawTriage==='function') drawTriage=(orig=>function(t){
  orig.apply(this,arguments);
  const out=$('triageOut'); const R=(t&&t.manual_refs)||[]; if(!out||!R.length) return;
  const n=document.createElement('div'); n.className='note n-code';
  n.innerHTML='<b>From the manual</b>'+R.map(r=>'<div style="margin-top:4px"><a href="'+e2(r.url)+'" target="_blank" rel="noopener">'+e2(r.manual)+', page '+r.page+'</a>'+(r.says?': '+e2(r.says):'')+'</div>').join('');
  const first=out.querySelector('.panel .firstmove'); if(first) first.insertAdjacentElement('afterend',n); else out.prepend(n);
})(drawTriage);

/* ================= Parts tab: the running list ================= */
const PST={'':'To check',needed:'Needed',ordered:'Ordered',received:'Received',skip:'Not needed'};
async function openPartsLoad(){
  const p=$('dxOpen'); if(!p) return;
  try{
    const d=await api('/dx-parts/open');
    let h='<div class="eyebrow">Parts to get · '+d.parts.length+'</div>';
    if(!d.parts.length) h+='<div class="dim">Nothing waiting. Parts from diagnoses show here until they are received or marked not needed.</div>';
    const w=canEditX();
    h+=d.parts.slice(0,60).map(x=>{ const k=x.list_id+'_'+x.index;
      return '<div style="padding:8px 0;border-bottom:1px solid var(--edge)"><div style="display:flex;justify-content:space-between;gap:8px"><b>'+e2(x.part)+(x.qty>1?' ×'+x.qty:'')+'</b><span class="dim" style="font-size:12px">'+e2(x.apt||'')+'</span></div>'+
        (x.spec?'<div class="dim" style="font-size:12px">'+e2(x.spec)+'</div>':'')+
        (w?'<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><select onchange="ptSet('+x.list_id+','+x.index+',{status:this.value})">'+Object.entries(PST).map(([v,l])=>'<option value="'+v+'"'+((x.status||'')===v?' selected':'')+'>'+l+'</option>').join('')+'</select>'+
          '<input type="number" placeholder="WO #" value="'+(x.wo_id||'')+'" style="width:84px" onchange="ptSet('+x.list_id+','+x.index+',{wo_id:this.value})">'+
          '<input placeholder="Account" value="'+e2(x.account||d.account||'')+'" style="width:110px" onchange="ptSet('+x.list_id+','+x.index+',{account:this.value})">'+
          '<input placeholder="Ordered from / PO" value="'+e2(x.vendor||'')+'" style="flex:1;min-width:120px" onchange="ptSet('+x.list_id+','+x.index+',{vendor:this.value})">'+
          '<input placeholder="Grainger item #" value="'+e2(x.grainger_item||'')+'" style="width:120px" onchange="ptSet('+x.list_id+','+x.index+',{grainger_item:this.value})">'+
          '<input placeholder="Mfr part #" value="'+e2(x.mfr_part||'')+'" style="width:130px" onchange="ptSet('+x.list_id+','+x.index+',{mfr_part:this.value})">'+
          (x.grainger?'<a class="btn-2" href="'+e2(x.grainger)+'" target="_blank" rel="noopener">Grainger</a>':'')+'</div>'+
          (x.mfr_part&&x.mfr_part_source?'<div class="dim" style="font-size:11px;margin-top:2px">Part # from '+e2(x.mfr_part_source)+'</div>':'')
         :'<div class="dim" style="font-size:12px">'+e2(PST[x.status||''])+(x.wo_id?' · WO #'+x.wo_id:'')+'</div>')+'</div>'; }).join('');
    p.innerHTML=h;
  }catch(e){ p.innerHTML='<div class="eyebrow">Parts to get</div><div class="dim">'+e2(e.message)+'</div>'; }
}
window.ptSet=async function(id,i,b){
  try{ const r=await api('/dx-parts/'+id+'/parts/'+i,{method:'PUT',body:b});
    if(r.sheet&&r.sheet.error) toast('Saved here, but the sheet did not update: '+r.sheet.error); else toast(r.sheet&&!r.sheet.skipped?'Saved and updated the sheet':'Saved');
    if(b.status==='received'||b.status==='skip') openPartsLoad();
  }catch(e){ toast(e.message); }
};
window.drawParts=(orig=>function(){
  orig.apply(this,arguments);
  if(!ME||ME.role==='staff') return;
  const b=$('partsBody'); if(!b||$('dxOpen')) return;
  const p=document.createElement('div'); p.className='panel'; p.id='dxOpen'; p.style.marginTop='12px';
  p.innerHTML='<div class="eyebrow">Parts to get</div><span class="spin"></span>';
  const l=$('dxLists'); if(l) l.insertAdjacentElement('beforebegin',p); else b.appendChild(p);
  openPartsLoad();
})(window.drawParts);

/* ================= Voice notes into work orders ================= */
let VREC=null, VCHUNKS=[], VTIMER=null, VSTART=0;
const VMAX=120;
function voiceBar(){
  const box=$('woNew'); if(!box||$('nwVoice')) return;
  const d=document.createElement('div'); d.id='nwVoice'; d.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 10px';
  const can=!!(navigator.mediaDevices&&window.MediaRecorder);
  d.innerHTML=(can?'<button class="btn" id="nwMic" onclick="voiceToggle()">Speak it</button>':'')+
    '<button class="btn-2" onclick="voiceType()">Type a quick note</button><span class="dim" id="nwVMsg" style="font-size:13px">'+(can?'Say the equipment, where, what is wrong and how urgent. I fill in the form.':'Type the note and I fill in the form.')+'</span>';
  const eb=box.querySelector('.eyebrow'); if(eb) eb.insertAdjacentElement('afterend',d); else box.prepend(d);
}
window.newWoForm=(orig=>function(){ const r=orig.apply(this,arguments); try{ voiceBar(); }catch(e){} return r; })(window.newWoForm);
window.staffRequestForm=(orig=>function(){ const r=orig.apply(this,arguments); try{ voiceBar(); }catch(e){} return r; })(window.staffRequestForm);
window.voiceToggle=async function(){
  const b=$('nwMic'), m=$('nwVMsg');
  if(VREC&&VREC.state==='recording'){ VREC.stop(); return; }
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    const type=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg'].find(t=>MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(t))||'';
    VREC=new MediaRecorder(stream,type?{mimeType:type,audioBitsPerSecond:32000}:{}); VCHUNKS=[];
    VREC.ondataavailable=e=>{ if(e.data&&e.data.size) VCHUNKS.push(e.data); };
    VREC.onstop=async()=>{
      clearInterval(VTIMER); stream.getTracks().forEach(t=>t.stop());
      b.textContent='Speak it'; b.disabled=true; m.innerHTML='<span class="spin"></span> Listening to the note…';
      const blob=new Blob(VCHUNKS,{type:VREC.mimeType||'audio/webm'});
      try{ const data=await new Promise((ok,no)=>{ const r=new FileReader(); r.onload=()=>ok(String(r.result).split(',').pop()); r.onerror=no; r.readAsDataURL(blob); });
        await voiceSend({audio:data,mime:blob.type}); }
      catch(e){ m.innerHTML='<span style="color:var(--rose)">'+e2(e.message)+'</span>'; }
      b.disabled=false;
    };
    VREC.start(1000); VSTART=Date.now(); b.textContent='Stop';
    VTIMER=setInterval(()=>{ const s=Math.round((Date.now()-VSTART)/1000); m.textContent='Recording '+s+'s. Tap Stop when done.'; if(s>=VMAX) VREC.stop(); },500);
  }catch(e){ m.innerHTML='<span style="color:var(--rose)">'+e2(e.name==='NotAllowedError'?'The microphone is blocked for this site. Allow it in the browser settings, or type the note.':e.message)+'</span>'; }
};
window.voiceType=function(){
  const m=$('nwVMsg'); if($('nwVText')) return $('nwVText').focus();
  m.insertAdjacentHTML('afterend','<div style="width:100%;display:flex;gap:8px"><input id="nwVText" placeholder="AHU-3 Grill Room blowing warm, today" style="flex:1"><button class="btn-2" onclick="voiceSend({text:$(\'nwVText\').value})">Fill in</button></div>');
  $('nwVText').focus();
};
async function voiceSend(body){
  const m=$('nwVMsg');
  if(body.text!=null&&!String(body.text).trim()) return;
  if(m) m.innerHTML='<span class="spin"></span> Filling in the form…';
  let d; try{ d=(await api('/wo-voice',{method:'POST',body})).draft; }catch(e){ if(m) m.innerHTML='<span style="color:var(--rose)">'+e2(e.message)+'</span>'; return; }
  const set=(id,v)=>{ const el=$(id); if(el&&v!=null&&v!=='') el.value=v; };
  set('nwT',d.title); set('nwB',d.building); set('nwA',d.apt); set('nwL',d.location); set('nwD',d.description);
  if($('nwP')&&d.priority) $('nwP').value=d.priority;
  if($('nwC')&&d.category) $('nwC').value=d.category;
  if(m) m.innerHTML='Filled in from your note'+(d.transcript?': <i>'+e2(d.transcript.slice(0,200))+'</i>':'')+'. Check it, then tap '+(isStaff()?'Send to maintenance':'Create')+'.';
}


/* ================= Reports: energy by building ================= */
let EN=null;
function enNum(v,d){ return v==null?'':Number(v).toLocaleString('en-US',{maximumFractionDigits:d==null?0:d}); }
function enMeterHtml(m){
  let h='<div style="margin-top:12px;border-top:1px solid var(--edge);padding-top:10px"><b>'+e2(m.name)+'</b> <span class="dim">'+e2(m.building||'')+' · '+e2(m.utility)+(m.account?' · acct '+e2(m.account):'')+(m.meter_no?' · meter '+e2(m.meter_no):'')+'</span>';
  if(m.model) h+='<div class="dim" style="font-size:12px">Weather model from '+m.model.bills+' bills: about '+enNum(m.model.base_per_day)+' '+e2(m.units)+' a day base, plus '+m.model.per_hdd+' per heating degree day and '+m.model.per_cdd+' per cooling degree day.</div>';
  else if(m.bills.length) h+='<div class="dim" style="font-size:12px">'+(m.bills.length<9?'With 9 or more bills, each bill is compared with what the weather explains. Until then it is compared with the same month last year.':'Degree days are missing for some bills, so these compare with last year.')+'</div>';
  const fl=m.bills.filter(b=>b.flag);
  fl.forEach(b=>h+='<div class="note n-hist" style="margin-top:6px"><b>'+e2(b.period_end)+'</b> '+e2(b.flag)+'</div>');
  if(m.bills.length){
    h+='<table style="margin-top:6px"><tr><th>Bill ending</th><th style="text-align:right">'+e2(m.units)+'</th><th style="text-align:right">Per day</th><th style="text-align:right">Cost</th><th style="text-align:right">HDD / CDD</th><th style="text-align:right">vs expected</th><th style="text-align:right">vs last year</th></tr>';
    m.bills.slice(0,13).forEach(b=>h+='<tr><td>'+e2(b.period_end)+'</td><td style="text-align:right">'+enNum(b.usage)+'</td><td style="text-align:right">'+enNum(b.per_day,1)+'</td><td style="text-align:right">'+(b.cost!=null?'$'+enNum(b.cost):'')+'</td><td style="text-align:right">'+(b.dd_days?b.hdd+' / '+b.cdd:'')+'</td><td style="text-align:right'+(b.flag&&b.vs_expected!=null?';color:var(--sulfur)':'')+'">'+(b.vs_expected!=null?(b.vs_expected>0?'+':'')+b.vs_expected+'%':'')+'</td><td style="text-align:right">'+(b.vs_last_year!=null?(b.vs_last_year>0?'+':'')+b.vs_last_year+'%':'')+'</td></tr>');
    h+='</table>';
  }
  const df=m.days.filter(d=>d.flag).slice(0,5);
  if(m.days.length) h+='<div class="dim" style="font-size:12px;margin-top:6px">Daily data: '+m.days.length+' recent days'+(m.days[0].peak_kw?', latest peak '+enNum(m.days[0].peak_kw,1)+' kW':'')+'.</div>';
  df.forEach(d=>h+='<div class="note n-hist" style="margin-top:6px"><b>'+e2(d.day)+'</b> '+enNum(d.usage)+' '+e2(m.units)+', '+e2(d.flag)+'</div>');
  if(!m.bills.length&&!m.days.length) h+='<div class="dim">No bills yet.</div>';
  if(isMgr()) h+='<div class="acts" style="margin-top:6px"><button class="btn-2" onclick="enEdit('+m.id+')">Edit meter</button></div>';
  return h+'</div>';
}
function enPanelHtml(){
  const ms=(EN&&EN.meters)||[];
  let h='<div class="eyebrow">Energy by building</div><div class="mid" style="margin-bottom:8px">Electric and gas use per building from the bills, with the weather taken out, so a building using more than the weather explains stands out.</div>';
  const flagged=ms.filter(m=>m.bills.some(b=>b.flag)||m.days.some(d=>d.flag));
  if(ms.length) h+='<div class="'+(flagged.length?'note n-hist':'dim')+'">'+(flagged.length?flagged.length+' meter'+(flagged.length===1?'':'s')+' using more than expected: '+flagged.map(m=>e2(m.name)).join(', '):'Nothing is using more than expected.')+'</div>';
  ms.forEach(m=>h+=enMeterHtml(m));
  if(isMgr()){
    h+='<details style="margin-top:12px"'+(ms.length?'':' open')+'><summary class="dim" style="cursor:pointer">Import bills or Entergy usage</summary><div class="mid" style="font-size:13px;margin:8px 0;line-height:1.6">'+
      'Bills: a CSV with one row per bill, with columns for the meter or building, the billing start and end dates, usage, and cost (demand kW optional). A sheet kept by accounting works if it has a header row.<br>'+
      'Entergy usage: in your Entergy account, download the usage data (15-minute or hourly) as CSV, then pick the meter it belongs to below.</div>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input type="file" id="enFile" accept=".csv,text/csv">'+
      '<select id="enMeter"><option value="">Meters from the file</option>'+ms.map(m=>'<option value="'+m.id+'">'+e2(m.name)+'</option>').join('')+'</select>'+
      '<select id="enUtil"><option value="electric">Electric</option><option value="gas">Gas</option><option value="water">Water</option></select>'+
      '<button class="btn-2" onclick="enImport()">Import</button></div><div class="dim" id="enMsg" style="margin-top:6px"></div></details>'+
      '<div class="acts" style="margin-top:8px"><button class="btn-2" onclick="enEdit(0)">Add a meter</button></div><div id="enForm"></div>';
  }
  return h;
}
async function enLoad(){
  const p=$('enPanel'); if(!p) return;
  try{ EN=await api('/energy'); p.innerHTML=enPanelHtml(); }catch(e){ p.innerHTML='<div class="eyebrow">Energy by building</div><div class="dim">'+e2(e.message)+'</div>'; }
}
window.enImport=async function(){
  const f=$('enFile')&&$('enFile').files[0], m=$('enMsg');
  if(!f) return m.textContent='Pick a CSV file first.';
  m.innerHTML='<span class="spin"></span> Importing…';
  try{
    const csv=await f.text();
    const r=await api('/energy/import',{method:'POST',body:{csv,meter_id:$('enMeter').value||null,utility:$('enUtil').value}});
    toast(r.kind==='intervals'?'Imported '+r.days+' days of usage':'Imported '+r.bills+' bills'+(r.skipped?' ('+r.skipped+' rows skipped)':''));
    enLoad();
  }catch(e){ m.innerHTML='<span style="color:var(--rose)">'+e2(e.message)+'</span>'; }
};
window.enEdit=function(id){
  const m=((EN&&EN.meters)||[]).find(x=>x.id===id)||{utility:'electric'};
  $('enForm').innerHTML='<div class="panel" style="margin-top:8px"><div class="eyebrow">'+(id?'Edit meter':'Add a meter')+'</div>'+
    '<input id="enN" placeholder="Name, like Clubhouse electric" value="'+e2(m.name||'')+'">'+
    '<input id="enB" placeholder="Building" value="'+e2(m.building||'')+'" style="margin-top:6px">'+
    '<select id="enU" style="margin-top:6px">'+['electric','gas','water'].map(u=>'<option'+(m.utility===u?' selected':'')+'>'+u+'</option>').join('')+'</select>'+
    '<input id="enAc" placeholder="Account number" value="'+e2(m.account||'')+'" style="margin-top:6px">'+
    '<input id="enMn" placeholder="Meter number" value="'+e2(m.meter_no||'')+'" style="margin-top:6px">'+
    '<div class="acts" style="margin-top:8px"><button class="btn" onclick="enSave('+(id||0)+')">Save</button>'+(id?'<button class="btn-2" onclick="enDel('+id+')">Remove meter and its bills</button>':'')+'</div></div>';
};
window.enSave=async function(id){
  try{ await api('/energy/meters',{method:'POST',body:{id:id||null,name:$('enN').value,building:$('enB').value,utility:$('enU').value,account:$('enAc').value,meter_no:$('enMn').value}}); enLoad(); }catch(e){ toast(e.message); }
};
window.enDel=async function(id){ if(!confirm('Remove this meter and all its bills?')) return; try{ await api('/energy/meters/'+id,{method:'DELETE'}); enLoad(); }catch(e){ toast(e.message); } };
window.reportsExtras=(orig=>async function(){
  const r=await orig.apply(this,arguments);
  try{
    const body=$('reportsBody');
    if(body&&ME&&ME.role!=='staff'&&!$('enPanel')){ const p=document.createElement('div'); p.className='panel'; p.id='enPanel'; p.innerHTML='<div class="eyebrow">Energy by building</div><div class="dim"><span class="spin"></span></div>'; const rp=$('rptPanel'); rp&&rp.nextSibling?body.insertBefore(p,rp.nextSibling):body.appendChild(p); enLoad(); }
  }catch(e){}
  return r;
})(window.reportsExtras);


/* ================= Work > Events: week view of planned work ================= */
let WK_START=null, WK=null;
const WK_LABEL={pm:'PM',wo:'Work order',vendor:'Vendor',kitchen:'Kitchen',lifesafety:'Life safety'};
function wkDay(d){ try{ return new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}); }catch(e){ return d; } }
function wkShift(n){ const base=WK_START||(WK&&WK.start); if(!base) return; WK_START=new Date(Date.parse(base+'T12:00:00Z')+n*86400000).toISOString().slice(0,10); wkLoad(); }
window.wkShift=wkShift;
window.wkToday=function(){ WK_START=null; wkLoad(); };
window.wkGo=function(t,id){
  if(t==='wo') return openWo(id);
  if(t==='pm'){ WORKVIEW='pm'; return showTab('work'); }
  if(t==='kitchen') return showTab('kitchen');
  if(t==='lifesafety') return showTab('lifesafety');
  showTab('vendors');
};
function wkHtml(){
  if(!WK) return '<div class="eyebrow">Week of planned work</div><div class="dim"><span class="spin"></span></div>';
  const day=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  let h='<div class="wkh"><div><div class="eyebrow" style="margin:0">Week of planned work</div><div class="dim" data-noi18n>'+e2(day(WK.start))+' to '+e2(day(WK.end))+'</div></div>'+
    '<div class="wkn"><button class="btn-2" aria-label="Last week" title="Last week" onclick="wkShift(-7)">'+LK.icon('left')+'</button><button class="btn-2" onclick="wkToday()">This week</button><button class="btn-2" aria-label="Next week" title="Next week" onclick="wkShift(7)">'+LK.icon('right')+'</button></div></div>';
  const max=Math.max(1,...WK.days.map(d=>d.items.length));
  h+='<div class="wks">'+WK.days.map((d,i)=>{ const bad=d.items.some(x=>x.late||x.clash);
    return '<button class="'+(d.today?'on':'')+(d.date<WK.today?' gone':'')+'" onclick="const x=$(\'wkd'+i+'\');x&&x.scrollIntoView({behavior:\'smooth\',block:\'center\'})"><small>'+new Date(d.date+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'})+'</small><b data-noi18n>'+(+d.date.slice(8))+'</b><i class="'+(bad?'bad':'')+'" style="height:'+(d.items.length?Math.max(5,Math.round(d.items.length/max*34)):2)+'px"></i><span data-noi18n>'+(d.items.length||'')+'</span>'+(d.events.length?'<em title="Event"></em>':'')+'</button>'; }).join('')+'</div>';
  WK.days.forEach((d,i)=>{
    const late=d.items.filter(x=>x.late).length, clash=d.items.filter(x=>x.clash).length;
    if(!d.items.length&&!d.events.length){ h+='<div class="wkd none" id="wkd'+i+'"><b>'+e2(wkDay(d.date))+(d.today?' · today':'')+'</b><span>nothing planned</span></div>'; return; }
    h+='<div class="wkd'+(d.today?' on':'')+'" id="wkd'+i+'"><div class="wkt"><b>'+e2(wkDay(d.date))+(d.today?' · today':'')+'</b><span>'+d.items.length+' planned</span>'+(late?LK.status('late',late+' late'):'')+(clash?LK.status('late',clash+' during an event'):'')+'</div>';
    d.events.forEach(ev=>h+='<div class="wke">'+LK.icon('people')+'<div><b data-noi18n>'+e2(ev.title)+'</b><span>'+e2([ev.kind||'Event',ev.start_time,ev.buildings].filter(Boolean).join(' · '))+(ev.no_work?' · <strong>no work</strong>':'')+'</span></div></div>');
    d.items.forEach(x=>h+='<button class="wki'+(x.late||x.clash?' bad':'')+'" onclick="wkGo(\''+x.type+'\','+x.id+')">'+LK.icon({pm:'calendar',wo:'wrench',vendor:'truck',kitchen:'kitchen',lifesafety:'shield'}[x.type]||'calendar')+'<div><b>'+e2(x.title)+'</b><span>'+e2([WK_LABEL[x.type]||x.type,x.apt,x.building,x.assigned_to].filter(Boolean).join(' · '))+'</span>'+
      (x.late?'<strong>late, was due '+e2(day(x.date))+'</strong>':'')+(x.clash?'<strong>during an event</strong>':'')+'</div></button>');
    if(d.items.length&&d.windows.length) h+='<details class="wkw"><summary>Hours to work around</summary><div>'+d.windows.map(w=>'<span>'+e2(w.text)+'</span>').join('<br>')+'</div></details>';
    h+='</div>';
  });
  if(isMgr()) h+='<button class="btn-2 full" style="margin-top:14px" onclick="wkFeed()">Add to my calendar</button>';
  return h+'<div id="wkFeedBox" style="margin-top:12px"></div>';
}
(function(){ const s=document.createElement('style'); s.textContent=
  '.wkh{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px 12px}.wkh .eyebrow{white-space:nowrap}.wkn{display:flex;gap:6px}.wkn button{min-height:42px;padding:0 13px;font-size:14px;white-space:nowrap}.wkn .ic{width:18px;height:18px}'+
  '.wks{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px;margin:16px 0 8px}.wks button{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:9px 2px 8px;min-height:118px;border-radius:12px;background:var(--deep);color:var(--text);border:1px solid transparent}.wks small{font-size:12.5px;font-weight:600;color:var(--dim)}.wks b{font-size:19px;line-height:1.25}.wks i{width:16px;margin-top:auto;border-radius:4px 4px 2px 2px;background:var(--ice-dim)}.wks i.bad{background:var(--late-line)}.wks span{font-size:13px;font-weight:600;min-height:18px;margin-top:3px;color:var(--mid)}.wks em{position:absolute;top:7px;right:7px;width:7px;height:7px;border-radius:50%;background:var(--brass)}'+
  '.wks .on{background:var(--ice);color:#fff}.wks .on small,.wks .on span{color:#D5E0EF}.wks .on i:not(.bad){background:#8FB4E6}.wks .gone:not(.on){opacity:.62}'+
  '.wkd{border-top:1px solid #E6EAF0;padding:15px 0 13px}.wkd.none{display:flex;justify-content:space-between;gap:10px;font-size:14px;color:var(--dim);padding:13px 0}.wkd.none b{font-weight:600}.wkt{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-bottom:5px}.wkt>b{font-size:15.5px}.wkt>span:not(.st){font-size:13.5px;color:var(--dim);margin-right:auto}.wkd.on .wkt>b{color:#2460A8}'+
  '.wki,.wke{display:flex;gap:12px;align-items:flex-start;width:100%;padding:9px 0;text-align:left;background:none;border-radius:0;color:var(--text);font-weight:500}.wki .ic,.wke .ic{flex:none;width:20px;height:20px;margin-top:1px;color:var(--ice-dim)}.wki b,.wke b{display:block;font-size:15px;font-weight:600;line-height:1.35}.wki span,.wke span{display:block;font-size:13.5px;line-height:1.4;color:var(--dim)}.wki strong{display:block;font-size:13.5px;color:var(--late)}.wki.bad .ic{color:var(--late)}.wki:hover b{color:#2460A8}'+
  '.wke{background:var(--brass-bg);border-radius:11px;padding:10px 12px;margin:6px 0}.wke .ic{color:var(--brass-ink)}.wke span{color:#67500F}.wke strong{color:var(--late)}'+
  '.wkw{margin-top:5px;font-size:13.5px;color:var(--dim);line-height:1.5}.wkw summary{cursor:pointer}'; document.head.appendChild(s); })();
async function wkLoad(){
  const p=$('wkPanel'); if(!p) return;
  try{ WK=await api('/plan-week'+(WK_START?'?start='+WK_START:'')); WK_START=WK.start; }catch(e){ p.innerHTML='<div class="eyebrow">Week of planned work</div><div class="dim">'+e2(e.message)+'</div>'; return; }
  p.innerHTML=wkHtml();
}
window.wkFeed=async function(reset){
  const b=$('wkFeedBox'); if(!b) return;
  try{
    const r=await api('/plan-week/feed',reset?{method:'POST'}:undefined);
    b.innerHTML='<div class="mid" style="font-size:13px;margin-bottom:8px;line-height:1.6">Copy this link into Google Calendar (Other calendars, From URL), Outlook (Add calendar, Subscribe from web) or your phone\'s calendar. PM, work orders with a due date, vendor visits and kitchen and life safety checks show up and refresh on their own. Anyone with the link can see the list, so share it only with staff.</div>'+
      '<input readonly value="'+e2(r.url)+'" onclick="this.select()" style="width:100%">'+
      '<div class="acts" style="margin-top:6px"><button class="btn-2" onclick="navigator.clipboard&&navigator.clipboard.writeText(\''+e2(r.url).replace(/'/g,"\\'")+'\').then(()=>toast(\'Link copied\'))">Copy link</button><button class="btn-2" onclick="if(confirm(\'Make a new link? The old one stops working for everyone using it.\')) wkFeed(true)">Make a new link</button></div>';
  }catch(e){ b.innerHTML='<div class="dim">'+e2(e.message)+'</div>'; }
};
if(typeof window.drawEvents==='function') window.drawEvents=(orig=>function(){
  const r=orig.apply(this,arguments);
  try{
    const pane=$('evPane');
    if(pane&&ME&&ME.role!=='staff'){ const p=document.createElement('div'); p.className='panel'; p.id='wkPanel'; p.innerHTML=wkHtml(); pane.insertBefore(p,pane.firstChild); wkLoad(); }
  }catch(e){}
  return r;
})(window.drawEvents);


/* ================= Plant equipment: suggest points for blank readings ================= */
if(typeof window.eqPts==='function') window.eqPts=(orig=>async function(id){
  const r=await orig.apply(this,arguments);
  try{
    const el=$('eqDetPts');
    if(el&&typeof isMgr==='function'&&isMgr()&&el.querySelector('table')&&!$('sgBox')) el.insertAdjacentHTML('beforeend','<div id="sgBox" style="margin-top:8px"><button class="btn-2" onclick="sgRun(\''+e2(id)+'\')">Suggest points for blank readings</button></div>');
  }catch(e){}
  return r;
})(window.eqPts);
window.sgRun=async function(id){
  const b=$('sgBox'); if(!b) return;
  b.innerHTML='<span class="spin"></span> Looking at this controller\'s points…';
  let d; try{ d=await api('/plant/bas/suggest',{method:'POST',body:{eid:id}}); }
  catch(e){ b.innerHTML='<div class="dim">'+e2(e.message)+'</div>'; return; }
  if(!d.suggestions.length){ b.innerHTML='<div class="dim">'+e2(d.note||'No good matches for the blank readings. They may not exist on this controller.')+'</div>'; return; }
  b.innerHTML='<div class="eyebrow" style="margin-top:6px">Suggested points</div><div class="dim" style="font-size:12px;margin-bottom:6px">Check each against the live value before you use it. Nothing is saved until you tap Use.</div>'+
    d.suggestions.map((s,i)=>'<div id="sg'+i+'" style="padding:6px 0;border-bottom:1px solid var(--edge);font-size:13px"><b>'+e2(s.label)+'</b> → '+e2(s.obj)+' '+e2(s.name)+
      ' <span class="dim">('+(s.value!=null?e2(s.value)+(s.units&&s.units!=='°F'&&s.units!=='%'?'':' '+e2(s.units||'')):e2(s.text||'no value'))+')</span>'+
      '<span class="tag" style="margin-left:6px">'+e2(s.confidence)+'</span><div class="dim" style="font-size:12px">'+e2(s.why)+'</div>'+
      '<button class="btn-2" style="margin-top:4px" onclick="sgUse(\''+e2(id)+'\',\''+e2(s.role)+'\','+s.dev+',\''+e2(s.obj)+'\','+i+')">Use</button></div>').join('');
};
window.sgUse=async function(id,role,dev,obj,i){
  try{ await api('/plant/bas/map',{method:'POST',body:{eid:id,role,dev,obj}}); toast('Mapping saved'); const r=$('sg'+i); if(r) r.style.opacity='.5';
    if(typeof plRefreshData==='function') await plRefreshData(); window.eqPts(id); }
  catch(e){ toast(e.message); }
};

})();
