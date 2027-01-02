/* Plant alarm details. Tapping an alarm in the Plant screen's alarm history
   (or "Details and diagnose" on an active alarm card) opens a sheet with:
   what it was and how long it lasted, the readings when it started and when
   it cleared (or now), low and high during it, how often it happened in the
   last 90 days, what to check, and these actions:
     Diagnose          runs the written diagnosis with the alarm and its
                       readings as context (server: alarmdetail.js); the result
                       is saved on the alarm and shows next time
     Create work order with the alarm, readings and the diagnosis in it, linked
                       to the equipment record when one matches, and the
                       diagnosis parts list tied to it
     Acknowledge, Open work order, Show trend, Open equipment, Copy summary
   Demo alarms open too, with what the browser knows (nothing is saved).
   Loaded after plant-ui.js and the diagnosis add-ons. */
(function alStyle(){
  const s=document.createElement('style');
  s.textContent=
  '.alhd{display:flex;gap:6px;flex-wrap:wrap;margin:-2px 0 12px}.alhd .tag{font-size:12px}'+
  '.alt-act{background:#FBEBE9;color:var(--rose);font-weight:800}.alt-clr{background:#E4F3EC;color:var(--mint);font-weight:800}.alt-warn{background:#FBF1DC;color:#8A5A00;font-weight:800}'+
  '.alfacts{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin-bottom:12px}'+
  '.alfacts div{background:var(--deep);border:1px solid var(--edge);border-radius:var(--r-s);padding:8px 10px}.alfacts .k{font-size:11.5px;color:var(--dim);font-weight:700;text-transform:uppercase;letter-spacing:.04em}.alfacts .v{font-weight:700;font-size:14.5px;margin-top:2px}'+
  '.alrd{width:100%;border-collapse:collapse;font-size:13.5px}.alrd th{font-size:11.5px;color:var(--dim);text-align:left;font-weight:700;padding:4px}.alrd td{padding:6px 4px;border-top:1px solid var(--edge)}.alrd td.n{text-align:right;white-space:nowrap}'+
  '.alrep div{padding:7px 0;border-top:1px solid var(--edge);font-size:13.5px;cursor:pointer}.alrep div:first-child{border-top:0}'+
  '.alacts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.alacts button{min-height:42px}'+
  '.alsec{margin-top:16px}.alsec>.eyebrow{margin-bottom:6px}'+
  '#alDxOut .panel{box-shadow:none;border:1px solid var(--edge);margin:10px 0 0}';
  document.head.appendChild(s);
})();

let AL=null; // the alarm the sheet shows: {demo, alarm, readings, repeats, workorder, unit, diagnosis}
const alWr=()=>!(ME&&(ME.role==='viewer'||ME.role==='staff'));
function alWhen(ts){if(!ts)return'';try{return new Date(ts).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}catch(e){return ts}}
function alDur(min){if(min==null||isNaN(min))return'';min=Math.max(0,Math.round(min));if(min<60)return min+' min';const h=Math.floor(min/60),m=min%60;if(h<48)return h+' hr'+(m?' '+m+' min':'');return Math.round(h/24)+' days'}
function alV(v,u,l){if(v==null||v==='')return'<span class="dim">no data</span>';if(!u&&(v===0||v===1)&&/pump|status|command|running|occupied|\bon\b|fan|alarm|err/i.test(l||''))return v?'On':'Off';if(typeof v==='number'){const r=Math.abs(v)>=100?Math.round(v):Math.round(v*10)/10;return esc(String(r))+(u?' '+esc(u):'')}return esc(String(v))}
function alChecks(a){
  const f=a.fault?PL_FAULTS.find(x=>x[0]===a.fault):null;
  return {f,checks:PL_CHECKS[a.rule]||(typeof plAhuChecks==='function'&&plAhuChecks(a.rule))||(typeof plEqChecks==='function'&&plEqChecks(a.rule))||(f?f[3]:[])||[]};
}

/* Open from the history list ("log-<n>" for a demo entry) or an alarm card. */
async function alOpen(key){
  key=String(key);
  if(key.startsWith('log-')||key.startsWith('d-')){
    let a=null;
    if(key.startsWith('log-')){const l=PLDEMO_LOG.find(x=>'log-'+x.k===key);a=l&&l.a}
    else a=PLDEMO_ALM[key.slice(2)]||null;
    if(!a){toast('That simulated alarm is gone. The demo only keeps the last hour.');return}
    const live=PLDEMO_ALM[a.rule];
    const cur=Object.assign({},a,{acked:PLDEMO_ACK.has('d-'+a.rule),cleared:live&&live.id===a.id&&!a.cleared?null:(a.cleared||'earlier')});
    const reps=PLDEMO_LOG.filter(l=>l.a&&l.a.rule===a.rule&&/^Alarm:/.test(l.m)).length;
    AL={demo:true,alarm:cur,readings:[],repeats:{count:Math.max(0,reps-1),list:[]},workorder:null,unit:null,diagnosis:AL&&AL.demo&&AL.alarm.rule===a.rule?AL.diagnosis:null};
    alDraw();return;
  }
  sheet('Loading alarm','Plant alarm','<div style="padding:20px 0"><span class="spin"></span></div>');
  try{AL=Object.assign({demo:false},await api('/plant/alarms/'+encodeURIComponent(key)));alDraw()}
  catch(e){sheet('Alarm','Plant alarm','<div class="note n-safe"><b>Could not open the alarm</b><span data-noi18n>'+esc(e.message)+'</span></div>')}
}

function alDraw(){
  const d=AL,a=d.alarm,wr=alWr();
  const active=d.demo?!a.cleared:!a.cleared_at;
  const start=d.demo?a.started:a.started_at, end=d.demo?a.cleared:a.cleared_at;
  const dur=d.demo?null:((end?Date.parse(end):Date.now())-Date.parse(start))/60000;
  const {f,checks}=alChecks(a);
  const crit=a.level==='critical';
  let h='<div class="alhd">'+
    '<span class="tag '+(active?'alt-act':'alt-clr')+'">'+(active?'Active':'Cleared')+'</span>'+
    '<span class="tag '+(crit?'alt-act':'alt-warn')+'">'+(crit?'Critical':'Warning')+'</span>'+
    (a.score!=null&&active?'<span class="tag" title="Comfort '+a.comfort+', energy '+a.energy+', equipment risk '+a.risk+' (0 to 10)">Rank '+(+a.score).toFixed(1)+'</span>':'')+
    ((a.acked_by||a.acked)?'<span class="tag">Acknowledged'+(a.acked_by?' by '+esc(a.acked_by):'')+'</span>':'')+
    (a.wo_id||d.workorder?'<span class="tag">Work order #'+(d.workorder?d.workorder.id:a.wo_id)+(d.workorder?' · '+esc(String(d.workorder.status||'').replace('_',' ')):'')+'</span>':'')+
    (d.demo?'<span class="tag alt-warn">Simulated</span>':'')+'</div>';
  h+='<div class="alfacts">'+
    '<div><div class="k">Equipment</div><div class="v">'+esc(a.equipment||'Plant')+'</div></div>'+
    '<div><div class="k">Started</div><div class="v">'+esc(d.demo?start:alWhen(start))+'</div></div>'+
    '<div><div class="k">'+(active?'Still active':'Cleared')+'</div><div class="v">'+(active?(dur!=null?esc(alDur(dur)):'now'):esc(d.demo?end:alWhen(end)))+'</div></div>'+
    (!d.demo&&!active?'<div><div class="k">Lasted</div><div class="v">'+esc(alDur(dur))+'</div></div>':'')+
    '<div><div class="k">Last 90 days</div><div class="v">'+(d.repeats.count?'Happened '+d.repeats.count+' other time'+(d.repeats.count>1?'s':''):'First time')+'</div></div></div>';
  h+='<p style="font-size:14.5px;margin:0 0 8px">'+esc(a.detail||'')+'</p>';
  if(f)h+='<div class="note n-code"><b>'+esc(f[0])+'</b>'+esc(f[2])+'</div>';
  if(d.repeats.count>=2)h+='<div class="note n-hist"><b>Repeat</b>This alarm keeps coming back. Look for the cause before resetting it again.</div>';

  // actions
  const acts=[];
  if(wr)acts.push('<button class="btn" id="alDxBtn" onclick="alDiagnose()">'+(d.diagnosis?'Diagnose again':'Diagnose')+'</button>');
  const wid=d.workorder?d.workorder.id:a.wo_id, wcl=d.workorder&&['done','cancelled'].includes(d.workorder.status);
  if(wid)acts.push('<button class="btn-2" onclick="closeSheet();openWo('+wid+')">Open work order #'+wid+(wcl?' (closed)':'')+'</button>');
  if(wr&&(!wid||(wcl&&active)))acts.push('<button class="btn'+(d.diagnosis?'':'-2')+'" id="alWoBtn" onclick="alWo()">Create work order</button>');
  if(wr&&active&&!(a.acked_by||a.acked))acts.push('<button class="btn-2" onclick="alAck()">Acknowledge</button>');
  if(window.snAlarmBtn&&!d.demo&&active)acts.push(snAlarmBtn(a));
  const tr=alTrendFor(a);if(tr)acts.push('<button class="btn-2" onclick="alGoTrend()">Show trend</button>');
  if(d.unit||alAhuDev(a))acts.push('<button class="btn-2" onclick="alGoEquip()">Open '+esc(d.unit?d.unit.apt:'air handler')+'</button>');
  acts.push('<button class="btn-2" onclick="alCopy()">Copy summary</button>');
  h+='<div class="alacts">'+acts.join('')+'</div>';
  if(wr)h+='<label class="fl" style="margin-top:0">What you saw at the equipment (optional, helps the diagnosis)</label><textarea id="alNote" style="min-height:60px" placeholder="Like: pump running but no flow on the gauge, boiler showing error 59"></textarea>';

  // diagnosis
  h+='<div class="alsec" id="alDxSec">'+(d.diagnosis?'<div class="eyebrow">Diagnosis'+(d.dx_at?' · '+esc(alWhen(d.dx_at))+(d.dx_by?' by '+esc(d.dx_by):''):'')+'</div>':'')+'<div id="alDxOut"></div></div>';

  // readings
  if(d.readings&&d.readings.length){
    h+='<div class="alsec"><div class="eyebrow">Readings</div><table class="alrd"><tr><th>Point</th><th style="text-align:right">At start</th><th style="text-align:right">'+(active?'Now':'At clear')+'</th><th style="text-align:right">Low to high</th></tr>'+
      d.readings.map(r=>'<tr><td>'+esc(r.label)+'</td><td class="n">'+alV(r.start,r.units,r.label)+'</td><td class="n">'+alV(r.end,r.units,r.label)+'</td><td class="n">'+(r.lo!=null?(r.lo===r.hi?alV(r.lo,r.units,r.label):alV(r.lo,'',r.units?'':r.label)+' to '+alV(r.hi,r.units,r.label)):'<span class="dim">no data</span>')+'</td></tr>').join('')+'</table></div>';
  }else if(!d.demo)h+='<div class="alsec"><div class="eyebrow">Readings</div><div class="dim" style="font-size:13.5px">No BAS readings were stored for this alarm\'s window.</div></div>';

  if(checks.length)h+='<div class="alsec"><div class="eyebrow">What to check</div><ul style="font-size:14px;padding-left:20px;margin:0">'+checks.map(c=>'<li>'+esc(c)+'</li>').join('')+'</ul></div>';

  if(d.repeats.list&&d.repeats.list.length)h+='<div class="alsec"><div class="eyebrow">Earlier times</div><div class="alrep">'+
    d.repeats.list.map(r=>'<div onclick="alOpen('+r.id+')"><b>'+esc(alWhen(r.started_at))+'</b> '+(r.cleared_at?'<span class="dim">· lasted '+esc(alDur((Date.parse(r.cleared_at)-Date.parse(r.started_at))/60000))+'</span>':'<span style="color:var(--rose);font-weight:700">· active</span>')+(r.wo_id?' <span class="dim">· WO #'+r.wo_id+'</span>':'')+'</div>').join('')+'</div></div>';

  sheet(a.title,'Plant alarm · '+(a.equipment||''),h);
  if(d.diagnosis)alShowDx(d.diagnosis);
}

/* Draw a diagnosis inside the sheet with the same drawTriage the Diagnose
   screen uses (and its add-ons: parts list, manual pages). drawTriage writes
   to #triageOut, so the sheet's box borrows that id for the call. */
function alShowDx(t){
  const host=$('alDxOut');if(!host)return;
  const real=document.getElementById('triageOut');if(real&&real!==host)real.id='triageOut-hold';
  host.id='triageOut';const u=UNIT;UNIT=null;LAST=t;
  try{drawTriage(t)}catch(e){console.warn('alarm dx draw',e)}
  finally{UNIT=u;host.id='alDxOut';if(real&&real!==host)real.id='triageOut'}
  host.querySelectorAll('.dx-esc').forEach(n=>n.remove());
}

async function alDiagnose(){
  const d=AL,a=d.alarm,b=$('alDxBtn'),out=$('alDxOut');if(!b||!out)return;
  const note=$('alNote')?$('alNote').value.trim():'';
  b.disabled=true;b.innerHTML='<span class="spin"></span>Diagnosing';
  out.innerHTML='<div class="dim" style="font-size:13.5px;padding:8px 0">Reading the alarm, its readings, the equipment history and the rest of the plant…</div>';
  try{
    let r;
    if(d.demo){
      r=await api('/triage',{method:'POST',body:{report:'Simulated BAS alarm (demo data, not a real event): '+a.title+'. '+(a.detail||'')+(a.equipment?' Equipment: '+a.equipment+'.':'')+(note?' Tech note: '+note:''),error_code:a.fault||''}});
      d.diagnosis=r.triage;d.dx_at=new Date().toISOString();d.dx_by=ME&&ME.name||'';
    }else{
      r=await api('/plant/alarms/'+a.id+'/diagnose',{method:'POST',body:{note}});
      d.diagnosis=r.triage;d.dx_at=r.dx_at;d.dx_by=r.dx_by;
      if(PL&&PL.history){const h=PL.history.find(x=>x.id===a.id);if(h)h.has_dx=true}
    }
    alDraw();
    const s=$('alDxSec');if(s)s.scrollIntoView({behavior:'smooth',block:'start'});
  }catch(e){
    out.innerHTML='<div class="note n-safe"><b>Diagnosis did not run</b><span data-noi18n>'+esc(e.message)+'</span></div>'+
      (typeof isMgr==='function'&&isMgr()&&typeof aiCheck==='function'?'<button class="btn-2 full" onclick="aiCheck()">Check AI connection</button>':'');
    b.disabled=false;b.textContent=d.diagnosis?'Diagnose again':'Diagnose';
  }
}

function alSummary(withDx){
  const d=AL,a=d.alarm,lines=[];
  lines.push((d.demo?'Simulated plant alarm':'Plant alarm')+': '+a.title);
  lines.push((a.equipment||'')+' · '+(a.level==='critical'?'critical':'warning')+' · started '+(d.demo?a.started:alWhen(a.started_at))+
    ((d.demo?a.cleared:a.cleared_at)?' · cleared '+(d.demo?a.cleared:alWhen(a.cleared_at)):' · still active'));
  if(a.detail)lines.push(a.detail);
  if(a.fault)lines.push('Chiller panel: '+a.fault);
  if(d.repeats.count)lines.push('Same alarm '+d.repeats.count+' other time'+(d.repeats.count>1?'s':'')+' in the last 90 days.');
  if(d.readings&&d.readings.length){
    lines.push('','Readings (start / '+((d.demo?a.cleared:a.cleared_at)?'clear':'now')+'):');
    d.readings.forEach(r=>{const f=v=>v==null||v===''?'?':(typeof v==='number'?(Math.round(v*10)/10)+(r.units?' '+r.units:''):String(v));lines.push('- '+r.label+': '+f(r.start)+' / '+f(r.end))});
  }
  const t=withDx&&d.diagnosis;
  if(t){
    lines.push('','Diagnosis'+(d.dx_at?' ('+alWhen(d.dx_at)+')':'')+':');
    if(t.first_move)lines.push('Do first: '+t.first_move);
    (t.causes||[]).slice(0,3).forEach((c,i)=>lines.push((i+1)+'. '+c.cause+(c.odds?' ('+c.odds+')':'')+(c.check?'. Confirm: '+c.check:'')));
    if(t.systemic_flag)lines.push('System level: '+t.systemic_flag);
    (t.safety||[]).forEach(s=>lines.push('Safety: '+s));
    if((t.parts||[]).length)lines.push('Parts: '+t.parts.map(p=>p.part+(p.spec?' ('+p.spec+')':'')+(p.qty>1?' x'+p.qty:'')).join('; '));
  }
  return lines.join('\n');
}
function alCopy(){copyOut(alSummary(true),'Alarm summary copied')}

function alWo(){ return woOnce('al.'+(AL&&AL.alarm&&AL.alarm.id),null,alWoGo); }
async function alWoGo(){
  const d=AL,a=d.alarm,b=$('alWoBtn');if(b){b.disabled=true;b.innerHTML='<span class="spin"></span>Creating'}
  const {checks}=alChecks(a);
  const dev=alAhuDev(a),ahu=dev&&typeof ahuMeta==='function'?ahuMeta().find(x=>String(x.dev)===String(dev)):null;
  const t=d.diagnosis;
  let desc=alSummary(true);
  if(!t&&checks.length)desc+='\n\nChecks:\n'+checks.map(c=>'- '+c).join('\n');
  if(d.demo)desc+='\n\n(Raised from simulated plant data. The plant gateway was not reporting when this was made.)';
  const pr=t&&t.priority==='emergency'?'high':a.level==='critical'?'high':'normal';
  try{
    const r=await api('/workorders',{method:'POST',body:{title:a.title.slice(0,160),apt:d.unit?d.unit.apt:'',building:d.unit&&d.unit.building?d.unit.building:ahu?ahu.building:'Central plant',
      location:ahu?ahu.tag+' · '+ahu.name:(a.equipment||''),category:a.rule==='tower'||a.rule==='coldcw'||a.rule==='frz.cw'?'Cooling tower':'HVAC',alarm_id:d.demo?undefined:a.id,problem:d.demo?'equip:demo '+a.rule:undefined,priority:'auto',priority_hint:pr,description:desc.slice(0,4000)}});
    if(d.demo)PLDEMO_ACK.add('d-'+a.rule);
    closeSheet();woMadeFromAlert(r.workorder,r);
    try{PL=await api('/plant')}catch(e){}if(typeof plRefresh==='function')plRefresh();
  }catch(e){toast(e.message);if(b){b.disabled=false;b.textContent='Create work order'}}
}

async function alAck(){
  const a=AL.alarm;
  if(AL.demo){PLDEMO_ACK.add('d-'+a.rule);a.acked=true;alDraw();plRefresh();return}
  try{PL=await api('/plant/alarms/'+a.id+'/ack',{method:'POST'});a.acked_by=ME&&ME.name||'you';a.acked_at=new Date().toISOString();alDraw();plRefresh()}catch(e){toast(e.message)}
}

function alAhuDev(a){const m=/^ahu\.(\d+)\./.exec(String(a.rule||''));return m?m[1]:null}
function alTrendFor(a){
  const r=String(a.rule||'');
  if(alAhuDev(a))return 'ahu';
  if(/^(blr|raypak|dhw)\.|b\dalarm$|\.err$/.test(r))return 'boilers';
  return {trip:'chw',short:'motor',lowdt:'chw',phx:'chw',walkin:'walkin',tower:'tower',coldcw:'cw',boiler:'hw','frz.hw':'hw','frz.boil':'hw','frz.oa':'hw','frz.cw':'cw'}[r]||null;
}
function alGoTrend(){
  const a=AL.alarm,t=alTrendFor(a);closeSheet();
  if(t==='ahu'){alGoEquip();return}
  if(t==='boilers'){PLVIEW='boilers';plBuilt='';drawPlant();return}
  // a cleared alarm from days back: widen the chart so it is in range
  const start=AL.demo?null:Date.parse(a.started_at);
  if(start){const hrs=(Date.now()-start)/3600e3;PLRANGE=hrs>168?720:hrs>24?168:hrs>4?24:4}
  PLTREND=t;PLVIEW='trends';plBuilt='';drawPlant();
}
async function alGoEquip(){
  const a=AL.alarm,dev=alAhuDev(a);closeSheet();
  if(dev&&typeof ahuOpen==='function'){PLVIEW='ahus';plBuilt='';drawPlant();setTimeout(()=>{try{ahuOpen(+dev)}catch(e){}},60);return}
  if(AL.unit){$('aptIn').value=AL.unit.apt;showTab('record');await openUnit()}
}
