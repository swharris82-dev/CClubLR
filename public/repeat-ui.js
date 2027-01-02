/* Repeat work orders: find the ones that are the same job, see what a merge
   will do, merge, undo. Server side lives in worepeat.js.
   The list works without AI. "Ask AI to look" adds what the AI sees and says so
   plainly when it can't answer. Nothing merges until somebody presses Merge. */
let RP=null, RPV={}, RPBAR={at:0,n:0};
(function(){
  const s=document.createElement('style');
  s.textContent='.rp-bar{display:flex;gap:10px;align-items:center;justify-content:space-between;margin:0 0 12px;padding:10px 14px;border:1px solid var(--edge);border-radius:14px;background:var(--panel)}.rp-bar span{font-size:14px}.rp-bar .btn-2{flex:0 0 auto;width:auto}'+
    '.rp-g .h{display:flex;gap:8px;align-items:flex-start;justify-content:space-between}.rp-g .h b{font-size:15.5px;line-height:1.35}.rp-g .why{font-size:13.5px;color:var(--dim);margin:3px 0 8px}'+
    '.rp-i{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-top:1px solid var(--edge)}.rp-i input{margin-top:3px;flex:0 0 auto;width:20px;height:20px}.rp-i .g{flex:1;min-width:0;font-size:14px}.rp-i .g small{display:block;color:var(--dim);font-size:12.5px;margin-top:2px}.rp-i .k{flex:0 0 auto;font-size:12.5px;font-weight:700;padding:5px 10px;width:auto;min-height:0}'+
    '.rp-pv{background:var(--raised);border-radius:12px;padding:12px 14px;margin-top:10px;font-size:14px}.rp-pv ul{margin:6px 0;padding-left:18px}.rp-pv li{margin:3px 0}.rp-t{padding:9px 0;border-top:1px solid var(--edge);font-size:14px}.rp-t a{color:var(--ice);font-weight:600;cursor:pointer}';
  document.head.appendChild(s);
  drawWoFilters=(orig=>function(){ const r=orig.apply(this,arguments); try{ rpBar(); }catch(e){} return r; })(drawWoFilters);
})();
const rpPl=(n,w)=>n+' '+w+(n===1?'':'s');

/* The line above the work order list. */
async function rpBar(){
  let b=$('rpBar');
  const show=canWork()&&WOFILTER==='open'&&!WOUNIT;
  if(!show){ if(b) b.remove(); return; }
  if(!b){ b=document.createElement('div'); b.id='rpBar'; $('woFilters').insertAdjacentElement('afterend',b); }
  const draw=()=>{ b.className='rp-bar'; b.innerHTML='<span>'+(RPBAR.n?'<b>'+RPBAR.n+'</b> look like repeats of another one':'Same job written up twice?')+'</span><button class="btn-2" onclick="rpOpen()">'+(RPBAR.n?'Review and merge':'Find repeats')+'</button>'; };
  draw();
  if(Date.now()-RPBAR.at<120000) return;
  RPBAR.at=Date.now();
  try{ const d=await api('/wo-repeats'); RPBAR.n=d.groups.reduce((n,g)=>n+g.items.length-1,0); if($('rpBar')) draw(); }catch(e){}
}

async function rpOpen(){
  sheet('Repeat work orders','Work orders','<div class="panel"><span class="spin"></span><span class="dim">Looking through the open work orders</span></div>');
  try{ RP=await api('/wo-repeats'); RPV={}; rpDraw(); }catch(e){ sheet('Repeat work orders','Work orders','<div class="note n-safe"><b>Failed</b>'+esc(e.message)+'</div>'); }
}
const rpKind=g=>g.found_by==='ai'?['AI suggestion','']:g.sure?['Same problem','s-done']:['Close match','s-on_hold'];
function rpState(i){ const g=RP.groups[i]; return RPV[i]||(RPV[i]={keep:g.keep,on:new Set(g.items.map(x=>x.id)),all:false,pv:null}); }
function rpDraw(){
  const d=RP; let h='<div class="panel"><p style="margin:0 0 10px;font-size:14.5px">'+(d.groups.length?'These open work orders look like the same job. Check a group, then merge it. Notes, photos, parts and history all move to the one you keep, and you can undo it.':'No repeats found in '+rpPl(d.open,'open work order')+'.')+'</p>'+
    '<button class="btn'+(d.ai_ok?'-2':'')+' full" id="rpAi" onclick="rpAi()">'+(d.ai_ok?'Ask AI again':'Ask AI to look')+'</button>';
  if(d.ai_ok) h+='<div class="dim" style="margin-top:8px;font-size:13.5px">The AI read '+rpPl(d.read,'line')+'. Its groups are suggestions, so check them.'+(d.left_out?' '+d.left_out+' did not fit and were not read.':'')+'</div>';
  if(d.ai_ok===false) h+='<div class="note n-warr" style="margin:10px 0 0"><b>The AI could not answer</b>'+esc(d.ai_error||'')+' The groups below come from the app\'s own matching, and they still work.</div>';
  h+='</div>';
  d.groups.forEach((g,i)=>{ h+='<div class="panel rp-g" id="rpG'+i+'">'+rpGroup(i)+'</div>'; });
  if(d.trips&&d.trips.length) h+='<div class="panel"><div class="eyebrow">Worth doing on one trip</div><div class="dim" style="font-size:13.5px;margin-bottom:6px">Different jobs close together. These don\'t merge.</div>'+d.trips.map(t=>'<div class="rp-t"><b>'+esc(t.name)+'</b>'+(t.why?' <span class="dim">· '+esc(t.why)+'</span>':'')+t.items.map(w=>'<div><a onclick="openWo('+w.id+')">#'+w.id+'</a> '+esc(w.title)+'</div>').join('')+'</div>').join('')+'</div>';
  if(d.recent&&d.recent.length) h+='<div class="panel"><div class="eyebrow">Recent merges</div>'+d.recent.map(m=>'<div class="rp-i"><div class="g"><b>'+rpPl(m.ids.length,'work order')+' into <a style="color:var(--ice);cursor:pointer" onclick="openWo('+m.keep_id+')">#'+m.keep_id+'</a></b> '+esc(m.title||'')+'<small>'+esc(fmtWhen(m.at))+(m.by?' by '+esc(m.by):'')+(m.undone_at?' · undone'+(m.undone_by?' by '+esc(m.undone_by):''):'')+'</small></div>'+(m.undone_at?'':'<button class="btn-2 k" onclick="rpUndo('+m.id+',this)">Undo</button>')+'</div>').join('')+'</div>';
  sheet('Repeat work orders','Work orders',h);
}
function rpGroup(i){
  const g=RP.groups[i],s=rpState(i),k=rpKind(g),n=[...s.on].filter(x=>x!==s.keep).length,show=s.all?g.items:g.items.slice(0,6);
  return '<div class="h"><b>'+esc(g.title)+'</b><span class="tag '+k[1]+'" style="text-transform:none">'+k[0]+'</span></div>'+
    '<div class="why">'+rpPl(g.items.length,'work order')+' · '+esc(g.why)+(g.ai_passed?' · the AI did not pick this one':'')+'</div>'+
    show.map(w=>'<div class="rp-i"><input type="checkbox" aria-label="Include #'+w.id+'" '+(s.on.has(w.id)?'checked':'')+(w.id===s.keep?' disabled':'')+' onchange="rpTick('+i+','+w.id+',this.checked)"><div class="g"><a style="color:var(--ice);font-weight:700;cursor:pointer" onclick="openWo('+w.id+')">#'+w.id+'</a> '+esc(w.title)+
      '<small>'+[[w.apt,w.building,w.location].filter(Boolean).map(esc).join(' · '),esc(fmtWhen(w.created_at)),w.by?esc(w.by):'',w.notes?rpPl(w.notes,'note'):'',w.photos?rpPl(w.photos,'photo'):'',w.assigned_to?'assigned to '+esc(w.assigned_to):'',w.status==='in_progress'?'in progress':'',w.merged?w.merged+' merged in already':''].filter(Boolean).join(' · ')+'</small></div>'+
      (w.id===s.keep?'<span class="tag s-open">Keep</span>':'<button class="btn-2 k" onclick="rpKeep('+i+','+w.id+')">Keep this</button>')+'</div>').join('')+
    (g.items.length>6?'<button class="btn-2 full" style="margin-top:6px" onclick="rpAll('+i+')">'+(s.all?'Show fewer':'Show all '+g.items.length)+'</button>':'')+
    (s.pv?rpPreview(i):'<div class="acts" style="margin-top:12px"><button class="btn" '+(n?'':'disabled')+' onclick="rpLook('+i+',this)">See what will merge</button><button class="btn-2" onclick="rpDiff('+i+')">Not the same</button></div>');
}
function rpPreview(i){
  const s=RPV[i],p=s.pv,m=p.moves,n=p.others.length;
  const mv=[m.notes&&rpPl(m.notes,'note'),m.photos&&rpPl(m.photos,'photo'),m.alarms&&rpPl(m.alarms,'linked alarm'),m.parts&&rpPl(m.parts,'part entry').replace('entrys','entries'),m.invoices&&rpPl(m.invoices,'invoice'),m.reports&&rpPl(m.reports,'report')].filter(Boolean);
  return '<div class="rp-pv"><b>#'+p.keep.id+' stays open. '+(n===1?'#'+p.others[0].id+' closes':'The other '+n+' close')+' as merged.</b><ul>'+
    '<li>'+(mv.length?'Moving over: '+mv.join(', ')+'.':'No notes or photos to move.')+' Each one keeps its own description and history, and you can open it from #'+p.keep.id+'.</li>'+
    p.changes.map(c=>'<li>'+esc(c.label)+' changes '+(c.from?'from '+esc(c.from)+' ':'')+'to '+esc(c.to)+'.</li>').join('')+
    (p.different_text?'<li>'+rpPl(p.different_text,'of them').replace('of thems','of them')+' '+(p.different_text===1?'has':'have')+' different details written in. Read them first if you are not sure.</li>':'')+
    (p.different_places?'<li><b style="color:var(--rose);display:inline">Not all in the same place.</b> Check that it is one job.</li>':'')+
    (p.requesters.length?'<li>'+esc(p.requesters.join(', '))+' will see the status of #'+p.keep.id+' on their request.</li>':'')+'</ul>'+
    '<div class="acts"><button class="btn" onclick="rpMerge('+i+',this)">Merge '+(n+1)+' into #'+p.keep.id+'</button><button class="btn-2" onclick="RPV['+i+'].pv=null;rpRe('+i+')">Back</button></div></div>';
}
function rpRe(i){ const e=$('rpG'+i); if(e) e.innerHTML=rpGroup(i); }
function rpTick(i,id,on){ const s=rpState(i); on?s.on.add(id):s.on.delete(id); s.pv=null; rpRe(i); }
function rpKeep(i,id){ const s=rpState(i); s.keep=id; s.on.add(id); s.pv=null; rpRe(i); }
function rpAll(i){ const s=rpState(i); s.all=!s.all; rpRe(i); }
async function rpLook(i,b){
  const s=rpState(i); b.disabled=true;
  try{ s.pv=await api('/wo-repeats/preview',{method:'POST',body:{keep:s.keep,ids:[...s.on].filter(x=>x!==s.keep)}}); rpRe(i); }catch(e){ toast(e.message); b.disabled=false; }
}
async function rpMerge(i,b){
  const s=rpState(i),g=RP.groups[i]; b.disabled=true;
  try{
    const r=await api('/wo-repeats/merge',{method:'POST',body:{keep:s.keep,ids:[...s.on].filter(x=>x!==s.keep),found_by:g.found_by}});
    toast(rpPl(r.merged,'work order')+' merged into #'+r.keep_id); await rpAgain(i);
  }catch(e){ toast(e.message); b.disabled=false; }
}
/* After a merge or "Not the same": drop that group and keep the rest as they are, AI suggestions too. */
async function rpAgain(i){
  const keep=RP.groups.filter((g,n)=>n!==i); RPV={};
  try{ const d=await api('/wo-repeats'); RP=Object.assign({},RP,{open:d.open,groups:keep,recent:d.recent}); }catch(e){ RP.groups=keep; }
  RPBAR.at=0; rpDraw(); afterWoChange(); refreshAlerts();
}
async function rpDiff(i){
  try{ await api('/wo-repeats/different',{method:'POST',body:{ids:RP.groups[i].items.map(x=>x.id)}}); toast('Kept apart. They won\'t be suggested again.'); await rpAgain(i); }catch(e){ toast(e.message); }
}
async function rpUndo(id,b){
  if(b) b.disabled=true;
  try{ const r=await api('/wo-repeats/merges/'+id+'/undo',{method:'POST',body:{}}); toast('Undone. '+rpPl(r.back,'work order')+' open again'); RPBAR.at=0; afterWoChange(); refreshAlerts();
    if(WO&&$('rpMerged')) openWo(r.keep_id); else rpOpen(); }catch(e){ toast(e.message); if(b) b.disabled=false; }
}
async function rpAi(){
  const b=$('rpAi'); if(b){ b.disabled=true; b.innerHTML='<span class="spin"></span>Reading the list'; }
  try{ RP=await api('/wo-repeats/ai',{method:'POST',body:{}}); RPV={}; if($('rpAi')) rpDraw(); }
  catch(e){ toast(e.message); if($('rpAi')){ $('rpAi').disabled=false; $('rpAi').textContent='Ask AI to look'; } }
}

/* On the work order itself. */
function rpSeen(w){
  const s=w.seen; if(!s) return '';
  const day=t=>fmtWhen(t);
  return '<div class="note n-hist" style="margin:0 0 12px"><b>'+(s.times===1?'Seen once':'Seen '+s.times+' times')+(s.active?' · active now':' · cleared')+'</b>'+(s.times===1?esc(day(s.first)):'First '+esc(day(s.first))+', last '+esc(day(s.last)))+'. '+(s.active?'The alarm is still on.':'If it comes back while this is open, it is counted here.')+'</div>';
}
function rpMergedBlock(w){
  if(!(w.merged||[]).length) return '';
  return '<div class="panel" id="rpMerged"><div class="eyebrow">Merged into this one ('+w.merged.length+')</div><details><summary style="cursor:pointer;font-weight:600;font-size:14px">Show them</summary>'+
    w.merged.map(m=>'<div class="rp-i"><div class="g"><a style="color:var(--ice);font-weight:700;cursor:pointer" onclick="openWo('+m.id+')">#'+m.id+'</a> '+esc(m.title)+'<small>'+esc(fmtWhen(m.created_at))+' · '+esc(m.source==='request'?m.requested_by:m.created_by)+(m.has_photo?' · photo':'')+'</small>'+(m.description?'<small style="white-space:pre-wrap">'+esc(m.description.slice(0,300))+'</small>':'')+'</div></div>').join('')+'</details>'+
    (w.last_merge&&canWork()?'<button class="btn-2 full" style="margin-top:10px" onclick="rpUndo('+w.last_merge.id+',this)">Undo the last merge ('+w.last_merge.n+')</button>':'')+'</div>';
}
