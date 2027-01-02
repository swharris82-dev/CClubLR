/* Clubhouse IQ: the Diagnose screen (1/2/2027).
   Live video is in live-ui.js. This file is the written diagnosis, which used
   to be one question and one answer. Now it is worked like a real call:
     1. Say what it is doing: symptom, words, fault code, readings, photos.
        The unit's own record and its live BAS readings go along by themselves.
     2. Get ranked causes and the one check to do next.
     3. Mark each check. This is it, not this, or can't tell. What is left is
        ranked again with what was found.
     4. Once a cause is confirmed: the repair, and how to prove it is fixed.
     5. Save it. History gets what was confirmed, not the AI's first guess.
   Each unit keeps its own diagnosis on this phone for three days, so leaving
   the screen or losing signal loses nothing (photos are not kept).
   drawTriage(t) is also used by the plant alarm sheet (alarm-ui.js), which
   shows the same answer without the steps. */
(function(){
const I=n=>LK.icon(n), T=s=>(window.LANG!=='en'&&typeof window.T==='function')?window.T(s):s;
const ICON={
  cam:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3.500L9 5.500h6L16.500 8H20a1 1 0 0 1 1 1v9.500a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.300" r="3.600"/></svg>',
  live:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.500" y="6" width="13" height="12" rx="3"/><path d="M15.500 10.500 21.500 7v10l-6-3.500"/></svg>',
  mic:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/></svg>'
};
/* Symptoms and readings that fit the kind of equipment. */
const SYM={
  air:['Too warm','Too cold','Fan not running','Low airflow','Freeze stat trip','Leaking water','Noisy or vibrating','Odor or smoke','Ice on coil'],
  plant:['Not making temperature','Tripped or locked out','Won\'t start','Short cycling','No flow','Low pressure','Leaking water','Noisy or vibrating','Odor or smoke'],
  hp:['No cooling','No heat','Tripped or locked out','Short cycling','High head pressure','Ice on coil','Leaking water','Noisy or vibrating'],
  cold:['Box too warm','Ice on coil','Runs all the time','Won\'t start','Short cycling','Leaking water','Noisy or vibrating'],
  water:['No hot water','Not hot enough','No flow','Tripped or locked out','Low pressure','Leaking water','Noisy or vibrating'],
  other:['No heat','No cooling','Won\'t start','Tripped or locked out','Short cycling','Leaking water','Noisy or vibrating','Odor or smoke']
};
const READ={
  air:[['Supply air','°F'],['Return air','°F'],['Mixed air','°F'],['Filter pressure drop','in. wc'],['Motor amps','A']],
  plant:[['Supply water','°F'],['Return water','°F'],['Suction pressure','psi'],['Discharge pressure','psi'],['Motor amps','A']],
  hp:[['Supply air','°F'],['Return air','°F'],['Suction pressure','psi'],['Head pressure','psi'],['Compressor amps','A']],
  cold:[['Box temperature','°F'],['Suction pressure','psi'],['Head pressure','psi'],['Superheat','°F'],['Compressor amps','A']],
  water:[['Supply water','°F'],['Return water','°F'],['Gas pressure','in. wc'],['System pressure','psi']],
  other:[['Temperature','°F'],['Pressure','psi'],['Volts','V'],['Amps','A']]
};
const catOf=u=>u&&typeof eqKind==='function'?eqKind(u.system_type,u.apt)[1]:'other';

/* ---------- what is being worked on, one per unit ---------- */
let S=null, CTX={}, BUSY='', TICK=null, PICK=false;
const blank=apt=>({apt:apt||'',report:'',code:'',rd:{},photos:[],t:null,causes:[],cur:'',changed:'',conf:'',fix:null,done:{},work:null,saved:false,at:Date.now()});
const KEY=()=>'ciq_dx_'+(typeof ME!=='undefined'&&ME?ME.id:0);
function all(){ try{ const o=JSON.parse(localStorage.getItem(KEY())||'{}'); Object.keys(o).forEach(k=>{ if(Date.now()-o[k].at>3*864e5) delete o[k]; }); return o; }catch(e){ return {}; } }
function keep(){
  if(!S) return; S.at=Date.now();
  const o=all(); if(S.report||S.t||S.code) o[S.apt]=Object.assign({},S,{photos:[],had:S.photos.length||S.had||0}); else delete o[S.apt];
  const k=Object.keys(o).sort((a,b)=>o[b].at-o[a].at); k.slice(8).forEach(x=>delete o[x]);
  try{ localStorage.setItem(KEY(),JSON.stringify(o)); }catch(e){}
}
function load(apt){ const o=all()[apt||'']; return o?Object.assign(blank(apt),o,{photos:[]}):blank(apt); }
const here=()=>UNIT?UNIT.apt:'';
const open=()=>S.causes.filter(c=>c.r!=='no');
const pct=c=>parseInt(String(c.odds).replace(/\D/g,''),10)||0;
const same=(a,b)=>String(a).trim().toLowerCase()===String(b).trim().toLowerCase();

/* The check to do next: the strongest lead, with a quick check moved ahead of a long one. */
const EASE={quick:1,medium:.8,long:.6};
function nextCheck(){
  const L=S.causes.filter(c=>!c.r); if(!L.length) return null;
  return L.find(c=>same(c.cause,S.cur))||L.slice().sort((a,b)=>pct(b)*(EASE[b.effort]||.8)-pct(a)*(EASE[a.effort]||.8))[0];
}
/* Straight away, without the AI: take the ruled out cause off and share its odds among the rest. */
function rebalance(){
  const L=open(), sum=L.reduce((n,c)=>n+pct(c),0), all=S.causes.reduce((n,c)=>n+pct(c),0);
  if(sum>0) L.forEach(c=>{ c.odds=Math.max(1,Math.min(95,Math.round(pct(c)*Math.min(100,all)/sum)))+'%'; });
  S.causes.filter(c=>c.r==='no').forEach(c=>{ c.was=c.was||c.odds; c.odds='0%'; });
  order();
}
const order=()=>S.causes.sort((a,b)=>(a.r==='no')-(b.r==='no')||pct(b)-pct(a));
window.DXT={nextCheck:()=>nextCheck(),rebalance:()=>rebalance(),get S(){return S},set S(v){S=v}};   // for the tests

/* ---------- pieces ---------- */
const PRI={emergency:['failed','Emergency'],'same-day':['late','Same day'],normal:['soon','Normal priority'],low:['none','Low priority']};
const pri=t=>{ const p=PRI[String(t.priority||'normal').toLowerCase()]||PRI.normal; return LK.status(p[0],p[1]); };
const list=v=>(Array.isArray(v)?v:v?[v]:[]).filter(x=>x&&!/^(omit|none|n\/a)$/i.test(x));
const text=v=>v&&!/^(omit|none|n\/a)$/i.test(String(v).trim())?String(v):'';
const row=(ic,tone,b,t)=>'<div class="dx-note '+tone+'">'+I(ic)+'<div><b>'+b+'</b><span data-noi18n>'+esc(t)+'</span></div></div>';
function headHtml(t){
  const top=(t.causes||[])[0];
  let h='<div class="dx-hd"><div>'+pri(t)+(text(t.priority_reason)?'<span class="dim" data-noi18n>'+esc(t.priority_reason)+'</span>':'')+'</div>'+
    (top?'<h2><small>Most likely</small><span data-noi18n>'+esc(top.cause)+'</span></h2>':'')+'</div>';
  list(t.safety).forEach(s=>h+=row('alert','late','Safety',s));
  if(text(t.first_move)) h+='<div class="dx-first">'+I('right')+'<div><b>Do this first</b><span data-noi18n>'+esc(t.first_move)+'</span></div></div>';
  if(text(t.systemic_flag)) h+=row('building','info','Bigger than this unit',t.systemic_flag);
  if(text(t.code_meaning)) h+=row('tag','info','What the code means',t.code_meaning);
  if(text(t.photo_notes)) h+=row('search','info','Seen in your photos',t.photo_notes);
  return h;
}
function moreHtml(t){
  const P=t.parts||[], H=list(t.history_flags).concat(text(t.warranty_note)?[t.warranty_note]:[]), M=t.manual_refs||[];
  const fold=(ic,tt,n,b,op)=>'<details class="dx-fold"'+(op?' open':'')+'><summary>'+I(ic)+'<b>'+tt+'</b>'+(n?'<span>'+n+'</span>':'')+'</summary><div>'+b+'</div></details>';
  let h='';
  if(H.length) h+=fold('history','History and warranty',H.length,H.map(x=>'<p data-noi18n>'+esc(x)+'</p>').join(''),1);
  if(P.length&&window.dxPartsTable) h+=fold('box','Parts to bring',P.length,'<div class="dim">Match the spec to the nameplate before buying. Grainger links open a search. Nothing is ordered.</div>'+dxPartsTable(P)+
    '<div class="acts"><button class="btn-2" onclick="copyDxParts()">Copy for Google Sheets</button>'+(t.parts_list_id?'<button class="btn-2" onclick="dlDxParts('+t.parts_list_id+')">Download CSV</button><span class="dxSheet"></span>':'')+'</div>');
  if(M.length||text(t.manual_tip)) h+=fold('file','From the manual',M.length||'',(text(t.manual_tip)?'<p data-noi18n>'+esc(t.manual_tip)+'</p>':'')+M.map(r=>'<p><a href="'+esc(r.url)+'" target="_blank" rel="noopener" data-noi18n>'+esc(r.manual)+', page '+esc(r.page)+'</a>'+(r.says?'<br><span data-noi18n>'+esc(r.says)+'</span>':'')+'</p>').join(''));
  if(text(t.tenant_reply)) h+=fold('people','Message for the department','','<p data-noi18n>'+esc(t.tenant_reply)+'</p><button class="btn-2" onclick="copyTenant()">Copy message</button>');
  return h?'<div class="panel dx-more">'+h+'</div>':'';
}
function sheetBtn(root,t){
  const b=root.querySelector('.dxSheet'); if(!b||!t.parts_list_id||!window.dxSheetStatus||typeof canEditX!=='function'||!canEditX()) return;
  dxSheetStatus().then(s=>{ if(s.sheet) b.innerHTML='<button class="btn-2" onclick="sheetDxParts('+t.parts_list_id+',this)">Send to Google Sheet</button>'; }).catch(()=>{});
}
const how=c=>(c.check?'<div class="k">How to check</div><p data-noi18n>'+esc(c.check)+'</p>':'')+
  (c.expect||c.bad?'<div class="dx-two">'+(c.expect?'<div class="g"><b>'+I('check')+'Healthy</b><span data-noi18n>'+esc(c.expect)+'</span></div>':'')+(c.bad?'<div class="b"><b>'+I('alert')+'If this is it</b><span data-noi18n>'+esc(c.bad)+'</span></div>':'')+'</div>':'')+
  (c.tool?'<div class="dx-tool">'+I('wrench')+'<span data-noi18n>'+esc(c.tool)+'</span></div>':'');

/* The answer with no steps: the plant alarm sheet. */
window.drawTriage=function(t){
  const o=$('triageOut'); if(!o||!t) return;
  o.innerHTML='<div class="dx-ro"><div class="panel">'+headHtml(t)+'<h3>Likely causes</h3>'+(t.causes||[]).map((c,i)=>
    '<div class="dx-ca"><div class="top"><i>'+(i+1)+'</i><b data-noi18n>'+esc(c.cause)+'</b><em data-noi18n>'+esc(c.odds)+'</em></div>'+LK.meter(pct(c),'navy')+(c.why?'<p class="why" data-noi18n>'+esc(c.why)+'</p>':'')+how(c)+'</div>').join('')+'</div>'+moreHtml(t)+'</div>';
  sheetBtn(o,t);
};
window.copyTenant=function(){ const m=(LAST&&LAST.tenant_reply)||''; navigator.clipboard.writeText(m).then(()=>toast('Copied'),()=>prompt('Copy:',m)); };

/* ---------- the screen ---------- */
function ctxHtml(){
  if(!UNIT){
    const r=(typeof eqRecent==='function'?eqRecent():[]).slice(0,6);
    return '<div class="panel dx-ctx none">'+LK.tile('search')+'<div class="tx"><b>Which equipment?</b><span>Pick it and the diagnosis brings in its record, past jobs and live readings. You can also go without.</span>'+
      (r.length?'<div class="dx-rec">'+r.map(a=>'<button class="chip" data-noi18n data-open="'+esc(a)+'">'+esc(a)+'</button>').join('')+'</div>':'')+'</div><button class="btn-2" data-act="pick">Find it</button></div>';
  }
  const c=CTX[UNIT.apt]||{}, R=c.readings||[], A=c.alarms||[], J=(UNIT.jobs||[])[0];
  const v=r=>r.bad?'<em class="late">Sensor fault</em>':'<em data-noi18n>'+esc(r.value)+(r.units?'<small>'+esc(r.units)+'</small>':'')+'</em>';
  const first=R.filter(r=>!r.old).concat(R.filter(r=>r.old));
  return '<div class="panel dx-ctx"><div class="dx-un"><span class="ic-t">'+(typeof eqSvgI==='function'?eqSvgI(eqKind(UNIT.system_type,UNIT.apt)[0]).replace('<svg ','<svg class="ic" '):I('fan'))+'</span><div class="tx"><b data-noi18n>'+esc(UNIT.apt)+'</b><span data-noi18n>'+esc([UNIT.system_type,UNIT.building].filter(Boolean).join(' · '))+'</span></div><button class="btn-2" data-act="pick">Change</button></div>'+
    A.map(a=>'<div class="dx-al">'+LK.status('late','Alarm now')+'<span data-noi18n>'+esc(a.title)+'</span></div>').join('')+
    (R.length?'<div class="dx-rd">'+first.slice(0,S&&S.allR?99:6).map(r=>'<div class="'+(r.old?'old':'')+'"><span>'+esc(r.label)+'</span>'+v(r)+'</div>').join('')+'</div><div class="dx-rdf"><span>'+(first[0].old?'Last read '+first[0].age+' min ago':'Live from the BAS')+'</span>'+(R.length>6?'<button class="td-lnk" data-act="allr">'+(S&&S.allR?'Show fewer':'Show all '+R.length)+'</button>':'')+'</div>':'')+
    (J?'<div class="dx-last">'+I('history')+'<span><b>Last job</b> <span data-noi18n>'+esc(fmtDate(J.job_date))+'. '+esc([J.reported,J.diagnosis].filter(Boolean).join('. ').slice(0,140))+'</span></span></div>':'')+'</div>';
}
function liveHtml(){
  const res=!!S.t;
  return '<div class="live-card dx-live'+(AI_CFG.live?'':' off')+(res?' sm':'')+'" id="liveCard"><div class="live-copy"><div class="t">'+(res?'Stuck? Show it on video':'Show it on live video')+'</div>'+
    (res?'<div class="s">'+(AI_CFG.live?'The assistant on the call already knows what you checked here.':'Live video is not set up yet. It needs a Google Gemini key on the server.')+'</div>':'<div class="s" id="liveSub"></div>')+'</div>'+
    (res?'':'<svg class="dx-pic" viewBox="0 0 220 120" aria-hidden="true"><rect x="38" y="20" width="144" height="80" rx="6" class="pl"/><path class="ln" d="M52 40h60M52 54h98M52 68h80M52 82h46"/><path class="rd" d="M52 54h98"/><path class="fr" d="M18 26V10h18M202 26V10h-18M18 94v16h18M202 94v16h-18"/></svg>')+
    '<button class="btn-live" id="goLive" data-act="live">'+ICON.live+(AI_CFG.live?'Start live video':'Live video not set up')+'</button>'+
    (res?'':'<div class="fine">Talk while you point the phone. Press Close-up to read a plate or a fault code.</div>')+'</div>';
}
function askHtml(){
  const cat=catOf(UNIT), p=UNIT?profileFor(UNIT.system_type)||{}:{}, m=UNIT&&(p.manufacturers||[]).find(x=>x.name===UNIT.manufacturer), need=p.requiresErrorCode;
  const has=t=>S.report.toLowerCase().includes(T(t).toLowerCase());
  const nR=((CTX[here()]||{}).readings||[]).length, nJ=UNIT?(UNIT.jobs||[]).length:0;
  return '<div class="panel dx-ask"><h3>What is it doing?</h3><div class="dx-sym" id="dxChips">'+SYM[cat].map(t=>'<button type="button" class="chip'+(has(t)?' on':'')+'" data-sym="'+esc(t)+'" aria-pressed="'+has(t)+'">'+t+'</button>').join('')+'</div>'+
    '<div class="dx-ta"><textarea id="reportIn" placeholder="What you see, hear or were told. Like: Garden Room warm since noon, freeze stat trips again after a reset" data-noi18n-value></textarea><button type="button" class="dx-mic" id="dxMic" aria-label="Dictate">'+ICON.mic+'</button></div>'+
    '<div id="codeWrap"><label class="fl" for="codeIn">Fault or lockout code'+(need?'':' <span class="dim">if it shows one</span>')+'</label><input type="text" id="codeIn" class="tag-in" autocomplete="off" placeholder="E4, flame failure, HP lockout" value="'+esc(S.code)+'">'+
      (need?'<div class="dx-need">'+I('info')+'<span>'+esc(m&&m.codes?m.codes:'This equipment reports its own faults. Without the code the ranking is a guess.')+'</span></div>':'')+'</div>'+
    '<div class="dx-ph"><div class="fl">Photos <span class="dim">a plate, the display, or what looks wrong. Up to 3.</span></div><div class="dx-phs" id="dxPh">'+phHtml()+'</div></div>'+
    '<details class="dx-rdg"'+(Object.keys(S.rd).length?' open':'')+'><summary>'+I('thermometer')+'<b>Readings you took</b><span>'+(Object.keys(S.rd).length||'Optional')+'</span></summary><div class="g">'+READ[cat].map(([k,u])=>'<label><span>'+k+'</span><span class="u"><input inputmode="decimal" data-rd="'+esc(k)+'" data-u="'+esc(u)+'" value="'+esc(S.rd[k]?S.rd[k].v:'')+'"><i data-noi18n>'+esc(u)+'</i></span></label>').join('')+'</div></details>'+
    '<div id="dxErr"></div><button class="btn full" id="goTriage" data-act="run">Find the cause</button>'+(S.t?'<button class="btn-2 full" style="margin-top:8px" data-act="back">Back to the answer</button>':'')+
    '<div class="dim dx-uses">'+(UNIT?'Also uses this unit\'s record'+(nJ?', '+nJ+' past job'+(nJ>1?'s':''):'')+(nR?', '+nR+' BAS readings':'')+' and the plant status.':'No equipment picked, so this goes only on what you enter.')+'</div></div>';
}
const phHtml=()=>S.photos.map((p,i)=>'<div class="p"><img alt="Photo '+(i+1)+'" src="data:image/jpeg;base64,'+p+'"><button type="button" data-delph="'+i+'" aria-label="Remove photo">×</button></div>').join('')+
  (S.photos.length<3?'<label class="add">'+ICON.cam+'<span>Add a photo</span><input type="file" id="dxFile" accept="image/*" multiple></label>':'');
function busyHtml(){
  const c=CTX[here()]||{}, L=[];
  if(UNIT) L.push('Equipment record'+((UNIT.jobs||[]).length?' and '+Math.min(12,UNIT.jobs.length)+' past job'+(UNIT.jobs.length>1?'s':''):''));
  if((c.readings||[]).length) L.push(c.readings.length+' readings from the BAS');
  if(Object.keys(S.rd).length) L.push('Your readings');
  if(S.photos.length) L.push(S.photos.length+' photo'+(S.photos.length>1?'s':''));
  L.push('What you described'+(S.code?' and the fault code':''));
  return '<div class="panel dx-busy" role="status"><div class="h"><span class="spin"></span><b>Working out the cause</b><span id="dxSec" data-noi18n>0 s</span></div><div class="k">Sent with your question</div>'+L.map(x=>'<div class="s">'+I('check')+'<span>'+x+'</span></div>').join('')+'<div class="dim" id="dxSlow"></div></div>';
}
const sumHtml=()=>'<div class="dx-rep"><div><b>Reported</b> <span data-noi18n>'+esc(S.report)+(S.code?' · '+esc(S.code):'')+'</span></div><button class="td-lnk" data-act="edit">Change</button><button class="td-lnk" data-act="new">Start over</button></div>';
function causeRow(c,i){
  const st=c.r==='no'?LK.status('none','Ruled out'):c.r==='yes'?LK.status('ok','Confirmed'):c.r==='unsure'?LK.status('soon','Not sure'):'';
  return '<details class="dx-ca'+(c.r==='no'?' no':'')+'"><summary><div class="top"><i>'+(i+1)+'</i><b data-noi18n>'+esc(c.cause)+'</b>'+st+(c.r==='no'||c.r==='yes'?'':'<em data-noi18n>'+esc(c.odds)+'</em>')+'</div>'+(c.r==='no'?'':LK.meter(c.r==='yes'?100:pct(c),'navy'))+'</summary><div class="in">'+
    (c.why?'<p class="why" data-noi18n>'+esc(c.why)+'</p>':'')+(c.found?'<div class="k">You found</div><p data-noi18n>'+esc(c.found)+'</p>':'')+how(c)+
    (S.conf?'':'<div class="acts">'+(c.r?'<button class="btn-2" data-undo="'+esc(c.cause)+'">Check it again</button>':'<button class="btn-2" data-cur="'+esc(c.cause)+'">Check this one now</button>')+'</div>')+'</div></details>';
}
function checkHtml(c){
  const n=S.causes.filter(x=>x.r).length+1;
  return '<div class="panel dx-chk" id="dxChk"><div class="hd"><span class="n" data-noi18n>'+n+'</span><div><div class="k">Check next</div><h3 data-noi18n>'+esc(c.cause)+'</h3></div><em data-noi18n>'+esc(c.odds)+'</em></div>'+
    (c.why?'<p class="why" data-noi18n>'+esc(c.why)+'</p>':'')+how(c)+
    '<label class="fl" for="dxFound">What did you find?</label><div class="dx-ta"><textarea id="dxFound" rows="2" placeholder="Reading, what you saw, or leave it blank"></textarea></div>'+
    '<div class="dx-ans"><button class="btn" data-ans="yes">'+I('check')+'This is it</button><button class="btn-2" data-ans="no">'+I('stop')+'Not this</button><button class="btn-2" data-ans="unsure">Can\'t tell</button></div></div>';
}
function noneHtml(){
  const left=S.causes.some(c=>c.r==='unsure');
  return '<div class="panel dx-chk"><h3>'+(left?'Nothing is confirmed yet':'Every cause on the list is ruled out')+'</h3><p>'+(left?'Go back to one you were not sure about, or add what you found and look again.':'That is useful. Look again with everything you found, or show it on live video.')+'</p><button class="btn full" data-act="again">Look again with what I found</button></div>';
}
function fixHtml(){
  const c=S.causes.find(x=>same(x.cause,S.conf))||{cause:S.conf}, f=S.fix;
  let h='<div class="panel dx-fix"><div class="hd">'+LK.status('ok','Confirmed')+'<h3 data-noi18n>'+esc(c.cause)+'</h3></div>';
  if(BUSY==='fix') h+='<div class="dx-wait"><span class="spin"></span>Getting the repair steps</div>';
  else if(S.fixErr) h+='<div class="note n-warn"><b>The repair steps did not load</b><span data-noi18n>'+esc(S.fixErr)+'</span></div><button class="btn-2" data-act="fix">Try again</button>';
  else if(f){
    list(f.safety).forEach(s=>h+=row('alert','late','Safety',s));
    h+='<ol class="dx-st">'+f.steps.map((s,i)=>'<li class="'+(S.done[i]?'on':'')+'"><label><input type="checkbox" data-step="'+i+'"'+(S.done[i]?' checked':'')+'><span data-noi18n>'+esc(s)+'</span></label></li>').join('')+'</ol>';
    if(f.verify) h+=row('check','ok','Proof it is fixed',f.verify);
    if(f.watch) h+=row('calendar','info','Look again later',f.watch);
    if(f.call_out) h+=row('phone','soon','Stop and call someone if',f.call_out);
  }
  return h+'<button class="td-lnk" data-act="unconf">That was not it after all</button></div>';
}
const workText=()=>S.causes.filter(c=>c.r).map(c=>'Checked '+c.cause.replace(/^[A-Z][a-z]/,m=>m.toLowerCase())+': '+(c.found||(c.r==='yes'?'confirmed':c.r==='no'?'ruled out':'not conclusive'))+(c.found&&c.r==='no'?' (ruled out)':'')+'.').concat(S.fix?S.fix.steps.filter((s,i)=>S.done[i]):[]).join('\n').replace(/\.\./g,'.');
function saveHtml(){
  const t=S.t;
  return '<div class="panel dx-save"><h3>Close it out</h3>'+(S.saved?'<div class="dx-sv">'+LK.status('ok','Saved')+'<span>It is in the history of <b data-noi18n>'+esc(S.apt)+'</b>.</span></div><div class="acts"><button class="btn-2" data-act="new">Start a new one</button></div>'
    :'<div class="dx-cl"><span>Cause for the record</span><b data-noi18n>'+esc(diagText())+'</b></div><label class="fl" for="lgWork">What you found and did</label><textarea id="lgWork" rows="4" placeholder="Filled in from your checks. Add to it.">'+esc(S.work!=null?S.work:workText())+'</textarea>'+
    '<div class="row"><div><label class="fl" for="lgHrs">Hours</label><input type="number" step=".25" inputmode="decimal" id="lgHrs" placeholder="0"></div><div><label class="fl" for="lgCost">Vendor cost avoided</label><input type="number" inputmode="decimal" id="lgCost" placeholder="0"></div></div>'+
    '<label class="fl" for="lgBasis">Basis for that figure</label><input type="text" id="lgBasis" placeholder="Contractor quote, typical call-out rate">'+
    '<div class="dx-ans">'+(S.apt?'<button class="btn" data-act="save">Save to history</button>':'')+'<button class="btn-2" data-act="wo">Make a work order</button></div>'+(S.apt?'':'<div class="dim">No equipment was picked, so there is no history to save to.</div>')+'<div id="lgMsg" class="dim"></div>')+'</div>';
}
function diagText(){ if(S.conf) return S.conf+' (confirmed)'; const c=open()[0]; return c?'Not confirmed. Most likely: '+c.cause:'Not found yet. Causes checked were ruled out.'; }

function resHtml(){
  const n=nextCheck();
  return '<div class="panel dx-res">'+sumHtml()+headHtml(Object.assign({},S.t,{causes:S.conf?[{cause:S.conf}]:open().length?open():S.t.causes}))+'</div>'+
    (S.conf?fixHtml():n?checkHtml(n):noneHtml())+
    '<div class="panel dx-list"><h3>'+(S.conf?'What was considered':'All causes')+'</h3>'+(BUSY==='next'?'<div class="dx-wait"><span class="spin"></span>Ranking again with what you found</div>':S.changed?'<div class="dx-chg">'+I('trend')+'<span data-noi18n>'+esc(S.changed)+'</span></div>':'')+
      (S.nextErr?'<div class="note n-warn"><b>Ranked from your answers only</b><span data-noi18n>'+esc(S.nextErr)+'</span> <button class="td-lnk" data-act="next">Try again</button></div>':'')+S.causes.map(causeRow).join('')+'</div>'+
    saveHtml();
}

function draw(where){
  const tab=$('tab-diagnose'); if(!tab) return;
  if(!S) S=load(here());
  const res=!!S.t&&!S.edit;
  tab.innerHTML='<div class="dxw'+(res?' res':'')+'"><div class="dx-main">'+ctxHtml()+(BUSY==='run'?busyHtml():res?resHtml():askHtml())+'</div><aside class="dx-side">'+liveHtml()+(res?moreHtml(fullT()):'')+'</aside></div>';
  const r=$('reportIn'); if(r){ r.value=S.report; mic(); }
  if(res){ LAST=fullT(); sheetBtn(tab,LAST); }
  syncLook();
  if(where){ const e=$(where)||tab.querySelector(where); if(e) e.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'}); }
}
/* The answer with the repair's parts added to the first list. */
function fullT(){ const t=Object.assign({},S.t), f=S.fix; if(f&&f.parts&&f.parts.length){ const k=p=>String(p.part).toLowerCase(), have=new Set(f.parts.map(k)); t.parts=f.parts.concat((S.t.parts||[]).filter(p=>!have.has(k(p)))); } return t; }
function syncLook(){
  const on=TAB==='diagnose', lp=$('lookupPanel'), pl=$('plate');
  if(on){ if(lp) lp.classList.toggle('hide',!PICK); if(pl) pl.classList.add('hide'); $('liveSub')&&($('liveSub').textContent=!AI_CFG.live?'Live video is not set up yet. It needs a Google Gemini key on the server.':UNIT?'It already knows '+UNIT.apt+' and its history.':'It sees what you see and walks you to the cause.'); }
}
const $q=(e,a)=>e.target.closest('['+a+']');

/* ---------- actions ---------- */
function busy(k){ BUSY=k; clearInterval(TICK); if(k!=='run') return; const t0=Date.now();
  TICK=setInterval(()=>{ const e=$('dxSec'), s=Math.round((Date.now()-t0)/1000); if(!e) return; e.textContent=s+' s'; if(s===20&&$('dxSlow')) $('dxSlow').textContent='Still working. A long record or a manual can take up to a minute.'; },1000); }
const rdOut=()=>Object.keys(S.rd).map(k=>({k,v:S.rd[k].v+' '+S.rd[k].u}));
const post=(p,b)=>api(p,{method:'POST',body:b});
async function run(){
  const s=S; if(BUSY) return;
  if(!s.report.trim()){ err('Pick a symptom or describe the problem first.'); $('reportIn').focus(); return; }
  if(!navigator.onLine){ err('No signal. What you entered is kept on this phone. Press Find the cause when you are back online.'); return; }
  busy('run'); draw('.dx-busy');
  try{
    const extra=s.causes.filter(c=>c.r).map(c=>c.cause+': '+(c.r==='no'?'ruled out':c.r==='yes'?'looked likely':'not conclusive')+(c.found?' ('+c.found+')':'')).join('; ');
    const d=await post('/triage',{apt:s.apt||null,report:s.report+(extra?'\nAlready checked on this call: '+extra:''),error_code:s.code,readings:rdOut(),photos:s.photos});
    Object.assign(s,{t:d.triage,causes:(d.triage.causes||[]).map(c=>Object.assign({},c)),cur:'',changed:'',nextErr:'',conf:'',fix:null,fixErr:'',done:{},work:null,saved:false,edit:false});
    busy(''); if(s===S){ order(); keep(); draw('.dx-res'); } else store(s);
  }catch(e){ busy(''); if(s===S){ draw(); err(e.message,1); } }
}
/* A diagnosis that finished after the tech moved to another unit still lands on its own unit. */
function store(s){ const k=S; S=s; order(); keep(); S=k; toast('Diagnosis ready for '+(s.apt||'the last problem')); }
function err(m,ai){ const e=$('dxErr'); if(!e) return; e.innerHTML='<div class="note n-safe"><b>'+(ai?'Diagnosis did not run':'One thing first')+'</b><span data-noi18n>'+esc(T(m))+'</span>'+(ai?'<div class="dim">Nothing you entered was lost.</div>':'')+'</div>'+(ai&&typeof isMgr==='function'&&isMgr()?'<button class="btn-2 full" style="margin-bottom:10px" onclick="aiCheck()">Check AI connection</button>':''); e.scrollIntoView({block:'nearest'}); }
const payload=s=>({apt:s.apt||null,report:s.report,error_code:s.code,readings:rdOut(),photos:s.photos,causes:s.causes.map(c=>({cause:c.cause,odds:c.was||c.odds,check:c.check,result:c.r||'open',found:c.found||''}))});
let SEQ=0;
async function rerank(){
  const s=S, my=++SEQ; s.nextErr=''; if(!navigator.onLine){ s.nextErr='No signal.'; draw(); return; }
  busy('next'); draw();
  try{
    const d=await post('/triage/next',payload(s)); if(my!==SEQ) return;
    const done=s.causes.filter(c=>c.r), fresh=(d.causes||[]).filter(c=>!done.some(x=>same(x.cause,c.cause)));
    done.forEach(x=>{ const n=(d.causes||[]).find(c=>same(c.cause,x.cause)); if(n&&x.r==='unsure') x.odds=n.odds; });
    if(fresh.length||d.changed) s.causes=fresh.map(c=>Object.assign({},c)).concat(done);
    s.changed=d.changed||''; if(!s.causes.some(c=>same(c.cause,s.cur)&&!c.r)) s.cur='';
    const sf=list(d.safety).filter(x=>!list(s.t.safety).some(y=>same(x,y))); if(sf.length) s.t.safety=list(s.t.safety).concat(sf);
    if(text(d.systemic_flag)) s.t.systemic_flag=d.systemic_flag;
  }catch(e){ if(my!==SEQ) return; s.nextErr=e.message; }
  busy(''); if(s===S){ const f=$('dxFound'), v=f?f.value:''; order(); keep(); draw(); if(v&&$('dxFound')) $('dxFound').value=v; }
}
async function getFix(){
  const s=S; s.fixErr=''; busy('fix'); draw('.dx-fix');
  try{ s.fix=(await post('/triage/next',Object.assign(payload(s),{confirmed:s.conf}))).fix; s.done={}; }
  catch(e){ s.fixErr=navigator.onLine?e.message:'No signal. Try again when you are back online.'; }
  busy(''); if(s===S){ keep(); draw(); }
}
function answer(r){
  const c=nextCheck(); if(!c) return;
  c.r=r; c.found=($('dxFound')&&$('dxFound').value.trim())||''; S.cur=''; S.work=null; S.saved=false;
  if(r==='yes'){ SEQ++; S.conf=c.cause; S.changed=''; S.nextErr=''; order(); keep(); getFix(); return; }
  if(r==='no') rebalance(); keep();
  if(S.causes.some(x=>!x.r)||c.found) rerank().then(()=>{}); else draw();
  const e=$('dxChk')||document.querySelector('.dx-chk'); if(e) e.scrollIntoView({behavior:'smooth',block:'start'});
}
function undo(name){ const c=S.causes.find(x=>same(x.cause,name)); if(!c) return; if(c.was){ c.odds=c.was; delete c.was; } delete c.r; delete c.found; if(same(S.conf,name)){ S.conf=''; S.fix=null; S.fixErr=''; } S.cur=c.cause; S.work=null; order(); keep(); draw('#dxChk'); }
async function addPhotos(files){
  for(const f of [...files].slice(0,3-S.photos.length)){ try{ S.photos.push(await shrinkImage(f,1600,.82)); }catch(e){ toast(e.message); } }
  if($('dxPh')) $('dxPh').innerHTML=phHtml();
}
async function save(){
  const b=document.querySelector('[data-act="save"]'); if(b) b.disabled=true;
  try{
    const d=await api('/unit/'+encodeURIComponent(S.apt)+'/job',{method:'POST',body:{job_date:today(),reported:S.report,priority:S.t.priority||'normal',diagnosis:diagText(),
      work_performed:$('lgWork').value.trim(),error_code:S.code,parts_used:'',vendor_cost_avoided:$('lgCost').value||0,hours:$('lgHrs').value||0,cost_basis:$('lgBasis').value.trim(),
      triage_json:Object.assign({},S.t,{causes:S.causes,confirmed:S.conf||undefined,readings_taken:rdOut()})}});
    S.saved=true; S.work=$('lgWork').value; keep();
    if(UNIT&&UNIT.apt===S.apt){ UNIT=d.unit; drawHistory(); drawPlate(); loadBrief(); }
    draw('.dx-save');
  }catch(e){ if(b) b.disabled=false; $('lgMsg').innerHTML='<span style="color:var(--late)">'+esc(e.message)+'</span>'; }
}
function toWo(){
  const s=S, work=$('lgWork')?$('lgWork').value.trim():'', P=(LAST&&LAST.parts||[]).filter(p=>p.certainty==='likely').slice(0,6);
  newWoForm(s.apt||'');
  const set=(id,v)=>{ const e=$(id); if(e&&v) e.value=v; };
  set('nwT',((s.apt?s.apt+': ':'')+(s.conf||s.report)).split('\n')[0].slice(0,150));
  set('nwD',['Reported: '+s.report,s.code?'Code: '+s.code:'','Cause: '+(s.conf?s.conf+' (confirmed)':diagText()),work,P.length?'Parts: '+P.map(p=>p.part+(p.spec?' ('+p.spec+')':'')).join('; '):''].filter(Boolean).join('\n'));
  if(s.t&&s.t.priority==='emergency') set('nwP','emergency');
}
/* What the live call is told if it starts from here. */
window.dxLiveNote=function(){
  if(!S||!S.report) return '';
  const L=[S.report]; if(S.code) L.push('Fault code: '+S.code); rdOut().forEach(r=>L.push(r.k+': '+r.v));
  S.causes.forEach(c=>L.push((c.r==='no'?'Ruled out: ':c.r==='yes'?'Confirmed: ':c.r==='unsure'?'Checked, not sure: ':'Still possible ('+c.odds+'): ')+c.cause+(c.found?'. Found: '+c.found:'')));
  return L.join('\n').slice(0,1700);
};
window.dxNew=function(report){ S=blank(here()); S.report=report||''; keep(); draw(); };

/* Dictation, where the phone has it. */
function mic(){
  const b=$('dxMic'), SR=window.SpeechRecognition||window.webkitSpeechRecognition; if(!b) return; if(!SR){ b.style.display='none'; return; }
  let rec=null; b.onclick=()=>{
    if(rec){ rec.stop(); return; }
    rec=new SR(); rec.lang=({es:'es-US',vi:'vi-VN',zh:'zh-CN',ko:'ko-KR',pt:'pt-BR',fr:'fr-FR',ht:'ht-HT',tl:'fil-PH'})[window.LANG]||'en-US'; rec.interimResults=false; rec.continuous=true;
    rec.onresult=e=>{ for(let i=e.resultIndex;i<e.results.length;i++) if(e.results[i].isFinal){ S.report=(S.report.trim()?S.report.trim()+' ':'')+e.results[i][0].transcript.trim(); const r=$('reportIn'); if(r) r.value=S.report; keep(); } };
    rec.onend=rec.onerror=()=>{ rec=null; b.classList.remove('on'); }; b.classList.add('on'); try{ rec.start(); }catch(e){ rec=null; b.classList.remove('on'); }
  };
}
function symptom(b){
  const t=T(b.dataset.sym), on=b.classList.toggle('on'); b.setAttribute('aria-pressed',on); const v=S.report.trim();
  S.report=on?(v?v.replace(/[.\s]*$/,'')+'. '+t:t):v.split(/\.\s+|\.$/).filter(x=>x&&!same(x,t)).join('. ');
  $('reportIn').value=S.report; keep();
}

/* ---------- wiring ---------- */
const tab=$('tab-diagnose');
tab.addEventListener('click',e=>{
  let b;
  if((b=$q(e,'data-sym'))) return symptom(b);
  if((b=$q(e,'data-open'))){ $('aptIn').value=b.dataset.open; openUnit(); return; }
  if((b=$q(e,'data-delph'))){ S.photos.splice(+b.dataset.delph,1); $('dxPh').innerHTML=phHtml(); return; }
  if((b=$q(e,'data-ans'))) return answer(b.dataset.ans);
  if((b=$q(e,'data-cur'))){ S.cur=b.dataset.cur; keep(); draw('#dxChk'); return; }
  if((b=$q(e,'data-undo'))) return undo(b.dataset.undo);
  if(!(b=$q(e,'data-act'))) return;
  const a=b.dataset.act;
  if(a==='run') run(); else if(a==='live') startLive(); else if(a==='next') rerank(); else if(a==='fix') getFix(); else if(a==='save') save(); else if(a==='wo') toWo();
  else if(a==='allr'){ S.allR=!S.allR; draw(); }
  else if(a==='pick'){ PICK=!PICK; syncLook(); if(PICK){ $('dir').open=true; $('lookupPanel').scrollIntoView({block:'center'}); $('aptIn').focus(); } }
  else if(a==='back'){ S.edit=false; draw(); }
  else if(a==='edit'){ S.edit=true; draw('.dx-ask'); }
  else if(a==='again'){ S.edit=false; run(); }
  else if(a==='new') dxNew('');
  else if(a==='unconf') undo(S.conf);
});
tab.addEventListener('input',e=>{
  const t=e.target; if(t.id==='reportIn') S.report=t.value; else if(t.id==='codeIn') S.code=t.value.trim(); else if(t.id==='lgWork') S.work=t.value;
  else if(t.dataset.rd){ if(t.value.trim()) S.rd[t.dataset.rd]={v:t.value.trim(),u:t.dataset.u}; else delete S.rd[t.dataset.rd]; } else return;
  keep();
});
tab.addEventListener('change',e=>{
  if(e.target.id==='dxFile') addPhotos(e.target.files);
  if(e.target.dataset.step!=null){ S.done[e.target.dataset.step]=e.target.checked; e.target.closest('li').classList.toggle('on',e.target.checked); if(S.work==null&&$('lgWork')) $('lgWork').value=workText(); keep(); }
});

/* Called whenever a unit is opened or its record changes. */
window.drawDiagnose=function(){
  if(!S||S.apt!==here()){ if(S) keep(); S=load(here()); PICK=false; }
  if(TAB==='diagnose'||!tab.firstChild) draw();
  context();
};
async function context(){
  const a=here(); if(!a||TAB!=='diagnose') return;
  if(CTX[a]&&Date.now()-CTX[a].t<60000) return;
  try{ CTX[a]=Object.assign(await api('/triage/context/'+encodeURIComponent(a)),{t:Date.now()}); }catch(e){ return; }
  if(here()===a&&TAB==='diagnose'){ const c=tab.querySelector('.dx-ctx'); if(c) c.outerHTML=ctxHtml(); const u=tab.querySelector('.dx-uses'); if(u){ const d=document.createElement('div'); d.innerHTML=askHtml(); u.replaceWith(d.querySelector('.dx-uses')); } }
}
showTab=(orig=>function(name){
  orig.apply(this,arguments);
  document.body.classList.toggle('on-dx',name==='diagnose');
  if(name==='diagnose'){ PICK=false; drawDiagnose(); }
})(showTab);
syncNav=(orig=>function(){ orig.apply(this,arguments); syncLook(); })(syncNav);
})();
