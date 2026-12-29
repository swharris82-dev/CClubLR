/* Assets: one list of everything the club keeps track of, joined to the
   equipment records. Find it, see where it is and what is open on it, move it,
   mark it seen on a walk, print a label, and load an UpKeep export.
   Server side lives in assets.js. Loaded before nav2.js so the screen shows up
   in the menu, the search and on Today. */
let AS=null, ASF={q:'',b:'',k:'',v:'all',n:60}, ASO=null, ASL=null;
window.NW_ASSET=null;

(function asSetup(){
  const s=document.createElement('style');
  s.textContent='.as-find{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}.as-find input{grid-column:1/-1}.as-find>*{margin:0;min-width:0}'+
    '@media(min-width:760px){.as-find{grid-template-columns:2fr 1fr 1fr}.as-find input{grid-column:auto}}'+
    '.as-row .t,.as-row .m{white-space:normal}.as-row .r{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.as-row .r:empty{display:none}'+
    '.as-warn{color:#8A5A00!important;background:#FBF1DC!important}.as-bad{color:var(--rose)!important;background:#FBEBE9!important}'+
    '.as-cand{display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--edge)}.as-cand .g{flex:1;min-width:0}.as-cand .btn-2{flex:0 0 auto}'+
    '.as-num{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:15px}.as-num b{text-align:right;font-variant-numeric:tabular-nums}'+
    '.as-det summary{cursor:pointer;font-weight:600;padding:8px 0}.as-det li{margin:4px 0;font-size:14px}.as-det ul{margin:0 0 8px;padding-left:18px}'+
    '.as-hit{display:block;width:100%;text-align:left;background:none;border-top:1px solid var(--edge);border-radius:0;padding:9px 2px;font-weight:500;color:var(--text)}.as-hit small{display:block;color:var(--dim)}';
  document.head.appendChild(s);
  ALLTABS.push('assets'); TITLES.assets='Assets';
  ['admin','manager','tech','viewer'].forEach(r=>{ if(ROLE_TABS[r]&&!ROLE_TABS[r].includes('assets')) ROLE_TABS[r].push('assets'); });
  const pane=document.createElement('div'); pane.id='tab-assets'; pane.className='hide'; pane.innerHTML='<div id="asBody"></div>';
  $('tab-work').parentNode.insertBefore(pane,$('tab-work'));
  showTab=(orig=>function(name){ orig.apply(this,arguments); if(TAB==='assets') loadAssets(); })(showTab);
  // Labels printed from here carry AST-<number>.
  scanOpen=(orig=>function(tag){ const m=/^AST-(\d+)$/i.exec(String(tag||'').trim()); return m?openAsset(+m[1]):orig.apply(this,arguments); })(scanOpen);
  newWoForm=(orig=>function(){ window.NW_ASSET=null; return orig.apply(this,arguments); })(newWoForm);
  drawWoSheet=(orig=>function(){ const r=orig.apply(this,arguments); try{ asWoPanel(); }catch(e){} return r; })(drawWoSheet);
})();

const asTag=(t,c)=>'<span class="tag '+(c||'')+'" style="text-transform:none">'+t+'</span>';
const asWhere=a=>[a.place,a.building].filter(Boolean).join(' · ');
const AS_ST={in_service:'In service',needs_repair:'Needs repair',out_of_service:'Out of service',storage:'In storage',retired:'Retired'};

async function loadAssets(){
  const b=$('asBody');
  if(!AS) b.innerHTML='<div class="panel"><span class="spin"></span><span class="dim">Loading assets</span></div>';
  try{ AS=await api('/assets'); drawAssets(); }
  catch(e){ b.innerHTML='<div class="panel"><div class="note n-safe"><b>Failed</b>'+esc(e.message)+'</div></div>'; }
}
const AS_VIEWS={all:['All',a=>a.status!=='retired'],check:['To check',a=>(a.check||a.flags)&&a.status!=='retired'],open:['Open work',a=>a.open>0],down:['Repair or out',a=>['needs_repair','out_of_service'].includes(a.status)],
  unseen:['Not seen yet',a=>!a.unit_only&&!a.seen_at&&a.line==='item'&&a.status!=='retired'],equip:['Equipment',a=>!!a.apt],project:['Project lines',a=>a.line==='project'&&a.status!=='retired'],away:['Storage and retired',a=>['storage','retired'].includes(a.status)]};
function asMatch(a){
  if(ASF.b&&(a.building||'No building')!==ASF.b) return false;
  if(ASF.k&&a.kind!==ASF.k) return false;
  if(!ASF.q) return true;
  const t=[a.name,a.make,a.model,a.serial,a.note,a.place,a.building,a.apt,a.holder,a.id?'ast-'+a.id:''].join(' ').toLowerCase();
  return ASF.q.toLowerCase().split(/\s+/).filter(Boolean).every(w=>t.includes(w));
}
function drawAssets(){
  const L=AS.assets, blds=[...new Set(L.map(a=>a.building||'No building'))].sort(), kinds=AS.kinds.filter(k=>L.some(a=>a.kind===k));
  const mine=L.filter(a=>a.status!=='retired'), chk=L.filter(AS_VIEWS.check[1]).length, open=L.filter(a=>a.open).length;
  $('asBody').innerHTML='<div class="kpis">'+kpi(mine.length,'Assets',mine.filter(a=>a.apt).length+' tied to equipment','',"asView('all')")+
      kpi(open,'With open work','',open?'':'good',"asView('open')")+
      kpi(chk,'To check',chk?'Matches and missing details':'',chk?'warn':'good',"asView('check')")+
      kpi(mine.filter(a=>a.seen_at).length,'Seen on a walk',L.filter(AS_VIEWS.unseen[1]).length+' not yet','',"asView('unseen')")+'</div>'+
    '<div class="panel"><div class="as-find"><input id="asQ" type="search" placeholder="Name, make, model, serial, room or tag" value="'+esc(ASF.q)+'">'+
      '<select id="asB" aria-label="Building"><option value="">All buildings</option>'+blds.map(x=>'<option'+(x===ASF.b?' selected':'')+'>'+esc(x)+'</option>').join('')+'</select>'+
      '<select id="asK" aria-label="Type"><option value="">All types</option>'+kinds.map(x=>'<option'+(x===ASF.k?' selected':'')+'>'+esc(x)+'</option>').join('')+'</select></div>'+
      '<div class="acts">'+(canWork()?'<button class="btn" onclick="asForm()">Add asset</button><button class="btn-2" onclick="asLabels()">Print labels</button>':'')+
      '<button class="btn-2" onclick="asCsv(this)">Download list</button>'+(isMgr()?'<button class="btn-2" onclick="asLoadSheet()">Load UpKeep list</button>':'')+'</div></div>'+
    '<div class="filters" id="asV"></div><div id="asList"></div>';
  $('asQ').oninput=e=>{ ASF.q=e.target.value; ASF.n=60; asDraw(); };
  $('asB').onchange=e=>{ ASF.b=e.target.value; ASF.n=60; asDraw(); };
  $('asK').onchange=e=>{ ASF.k=e.target.value; ASF.n=60; asDraw(); };
  asDraw();
}
function asView(v){ ASF.v=v; ASF.n=60; asDraw(); const e=$('asV'); if(e) e.scrollIntoView({behavior:'smooth',block:'nearest'}); }
const asShown=()=>AS.assets.filter(asMatch).filter(AS_VIEWS[ASF.v][1]);
function asDraw(){
  const base=AS.assets.filter(asMatch), L=base.filter(AS_VIEWS[ASF.v][1]);
  $('asV').innerHTML=Object.keys(AS_VIEWS).map(k=>{ const n=base.filter(AS_VIEWS[k][1]).length; return n||k==='all'||k===ASF.v?'<div class="'+(ASF.v===k?'on':'')+'" onclick="asView(\''+k+'\')">'+AS_VIEWS[k][0]+'<b>'+n+'</b></div>':''; }).join('');
  if(!L.length){ $('asList').innerHTML='<div class="empty"><div class="big">Nothing here</div>'+(AS.assets.length?'Try a different word or filter.':'Add an asset, or load an UpKeep list.')+'</div>'; return; }
  $('asList').innerHTML=L.slice(0,ASF.n).map(a=>'<div class="prow as-row" onclick="'+(a.id?'openAsset('+a.id+')':'asUnit(\''+esc(a.apt).replace(/&#39;|'/g,"\\'")+'\')')+'"><div style="flex:1;min-width:0"><div class="t" data-noi18n>'+esc(a.name)+'</div>'+
      '<div class="m">'+esc([a.unit_only?a.note:'',asWhere(a)].filter(Boolean).join(' · ')||'No location')+'</div><div class="r">'+
      (a.apt&&!a.unit_only?asTag(esc(a.apt),'eq'):'')+(a.open?asTag(a.open+' open'):'')+(a.status&&a.status!=='in_service'?asTag(AS_ST[a.status],a.status==='storage'||a.status==='retired'?'':'as-bad'):'')+
      (a.holder?asTag('With '+esc(a.holder)):'')+(a.check?asTag('Check match','as-warn'):'')+(a.flags?asTag('Check details','as-warn'):'')+(a.line==='project'?asTag('Project line'):'')+'</div></div></div>').join('')+
    (L.length>ASF.n?'<button class="btn-2 full" style="margin-top:8px" onclick="ASF.n+=120;asDraw()">Show more ('+(L.length-ASF.n)+')</button>':'');
}
async function asUnit(tag){ if(!canWork()) return toast(tag+' is an equipment record'); openRecord(tag); }

/* ---------------- one asset ---------------- */
async function openAsset(id){
  try{ ASO=(await api('/assets/'+id)).asset; asSheet(); }catch(e){ alert(e.message); }
}
function asDone(r,msg){ ASO=r.asset; asSheet(); if(msg) toast(msg); if(AS&&TAB==='assets') api('/assets').then(d=>{ AS=d; if($('asList')) asDraw(); }).catch(()=>{}); }
const asPost=(p,body,msg)=>api('/assets/'+ASO.id+p,{method:'POST',body:body||{}}).then(r=>asDone(r,msg)).catch(e=>alert(e.message));
const asPut=(body,msg)=>api('/assets/'+ASO.id,{method:'PUT',body}).then(r=>asDone(r,msg));
function asSheet(){
  const a=ASO, w=canWork(), kv=(k,v)=>v?'<div class="k">'+k+'</div><div data-noi18n>'+esc(v)+'</div>':'';
  let h='';
  if(a.match_state==='check') h+='<div class="panel"><div class="eyebrow">Is this one of these?</div><div class="dim" style="font-size:13.5px;margin-bottom:6px">The list and the equipment records look alike, but not enough to be sure. Pick the one it is, and its history and PM stay in one place.</div>'+
    a.matches.map(m=>'<div class="as-cand"><div class="g"><b data-noi18n>'+esc(m.apt)+'</b><div class="dim" style="font-size:13px">'+esc([m.type,m.building,m.serves?'serves '+m.serves:'',m.why].filter(Boolean).join(' · '))+'</div></div>'+(w?'<button class="btn-2" data-apt="'+esc(m.apt)+'" onclick="asLink(this.dataset.apt)">This one</button>':'')+'</div>').join('')+
    (a.matches_more?'<div class="dim" style="font-size:13px;padding:8px 0">'+a.matches_more+' more look alike. Type the tag under Details if it is one of those.</div>':'')+
    (w?'<button class="btn-2 full" style="margin-top:8px" onclick="asLink(\'\')">None of these</button>':'')+'</div>';
  if(a.flags.length) h+='<div class="note n-warr" style="margin:0 0 12px"><b>Check this</b>'+esc(a.flags.join('. '))+'.</div>';
  if(w) h+='<div class="panel"><div class="acts"><button class="btn" onclick="asNewWo()">New work order</button><button class="btn-2" onclick="asPost(\'/seen\',{},\'Marked seen\')">Seen here today</button></div>'+
    '<div class="acts" style="margin-top:7px"><button class="btn-2" onclick="asMove()">Move or hand out</button><button class="btn-2" onclick="asForm(1)">Edit</button>'+(a.unit?'<button class="btn-2" onclick="asUnit(ASO.unit.apt)">Open '+esc(a.unit.apt)+'</button>':'')+'</div></div>';
  h+='<div class="panel"><div class="eyebrow">Details</div><div class="kv">'+kv('Where',asWhere(a)||'No location')+kv('With',a.holder)+
    kv('Make',a.make)+kv('Model',a.model)+kv('Serial',a.serial)+kv('Description',a.description)+
    kv('Condition',a.condition?['','Failing','Poor','Fair','Good','Excellent'][a.condition]:'')+kv('Bought',a.purchase_date?a.purchase_date+(a.purchase_price!=null?' for '+money(a.purchase_price):''):a.purchase_price!=null?money(a.purchase_price):'')+
    kv('Warranty ends',a.warranty_until)+kv('To replace',a.replace_cost!=null?money(a.replace_cost):'')+kv('Last seen',a.seen_at?fmtWhen(a.seen_at)+' by '+a.seen_by:'')+
    kv('UpKeep ID',a.upkeep_id)+kv('UpKeep name',a.uk_name)+kv('Label',"AST-"+a.id)+'</div>'+
    (a.uk_extra?'<div class="dim" style="margin-top:8px;white-space:pre-wrap" data-noi18n>'+esc(a.uk_extra)+'</div>':'')+
    (a.notes?'<div style="margin-top:10px;white-space:pre-wrap" data-noi18n>'+esc(a.notes)+'</div>':'')+
    (w?'<div class="row"><div><label class="fl">Status</label><select onchange="asPut({status:this.value},\'Saved\').catch(e=>alert(e.message))">'+Object.keys(AS_ST).map(k=>'<option value="'+k+'"'+(k===a.status?' selected':'')+'>'+AS_ST[k]+'</option>').join('')+'</select></div>'+
      '<div><label class="fl">Equipment tag</label><input list="tagList" id="asApt" value="'+esc(a.unit?a.unit.apt:'')+'" placeholder="None" style="font-family:var(--mono);text-transform:uppercase" onchange="asLink(this.value.trim())"></div></div>'+tagList():
      '<div class="kv" style="margin-top:7px"><div class="k">Status</div><div>'+AS_ST[a.status]+'</div></div>')+'</div>';
  if(a.unit) h+='<div class="panel"><div class="eyebrow">Equipment record <span data-noi18n>'+esc(a.unit.apt)+'</span></div><div class="mid" style="font-size:14px">'+esc([a.unit.system_type,a.unit.jobs+' in service history'+(a.unit.last_job?', last '+fmtDate(a.unit.last_job):''),a.unit.next_pm?'next PM '+a.unit.next_pm.title+' '+fmtDate(a.unit.next_pm.next_due):'no PM set'].filter(Boolean).join(' · '))+'</div>'+
    (a.match_why?'<div class="dim" style="font-size:13px;margin-top:4px">Matched on load: '+esc(a.match_why)+'.</div>':'')+
    (a.unit.others.length?'<div class="dim" style="font-size:13px;margin-top:4px">Also part of it: '+a.unit.others.map(o=>'<a href="#" onclick="openAsset('+o.id+');return false" data-noi18n>'+esc(o.name)+'</a>').join(', ')+'</div>':'')+'</div>';
  if(a.workorders.length) h+='<div class="panel"><div class="eyebrow">Work orders</div>'+a.workorders.map(o=>'<div class="att" onclick="openWo('+o.id+')"><div style="flex:1;min-width:0"><div class="t">'+esc(o.title)+'</div><div class="m">#'+o.id+(o.upkeep_no?' · UpKeep #'+esc(o.upkeep_no):'')+' · '+esc(o.completed_at?'closed '+fmtDate(o.completed_at):'opened '+fmtDate(o.created_at))+'</div></div>'+stTag(o.status)+'</div>').join('')+'</div>';
  h+='<div class="panel"><div class="eyebrow">Activity</div><div class="tl">'+(a.log.map(n=>'<div class="it '+esc(n.kind)+'"><div>'+esc(n.body)+'</div><div class="w">'+esc(n.by||'')+' · '+esc(fmtWhen(n.at))+'</div></div>').join('')||'<div class="dim">Nothing yet.</div>')+'</div>'+
    (w?'<div class="row" style="margin-top:8px"><input id="asNote" placeholder="Add a note"><button class="btn" style="flex:0 0 auto" onclick="const v=val(\'asNote\');if(v)asPost(\'/note\',{body:v})">Add</button></div>':'')+'</div>';
  if(w) h+='<button class="btn-2 full" onclick="asLabels([ASO])">Print its label</button>';
  sheet(a.name,a.kind+(a.line==='project'?' · project line':''),h);
}
function asLink(apt){ return asPost('/link',{apt},apt?'Tied to '+apt.toUpperCase():'Kept separate'); }
function asNewWo(){
  const a=ASO; closeSheet(); newWoForm(a.unit?a.unit.apt:''); window.NW_ASSET=a.id;
  if(!$('nwB')) return;
  $('nwB').value=a.building||$('nwB').value; $('nwL').value=a.place||'';
  $('nwL').insertAdjacentHTML('afterend','<div class="dim" style="margin-top:6px;font-size:13px">For asset <b data-noi18n>'+esc(a.name)+'</b></div>');
}
function asMove(){
  const a=ASO, places=AS?[...new Set(AS.assets.filter(x=>!x.unit_only).map(x=>x.place).filter(Boolean))].sort():[];
  sheet('Move or hand out',a.name,'<div class="panel">'+F('Room or area',inp('amP',a.place,'Main kitchen','text',' list="asPl"'))+'<datalist id="asPl">'+places.map(p=>'<option value="'+esc(p)+'">').join('')+'</datalist>'+
    F('Building',inp('amB',a.building,'Clubhouse','text',' list="woBldgList"'))+bldgList()+F('With (person or department, blank when it is back)',inp('amH',a.holder,'Banquets'))+
    '<button class="btn full" style="margin-top:12px" onclick="asPut({place:val(\'amP\'),building:val(\'amB\'),holder:val(\'amH\')},\'Saved\').catch(e=>showErr(\'amMsg\',e))">Save</button>'+errBox('amMsg')+'<button class="btn-2 full" style="margin-top:8px" onclick="asSheet()">Back</button></div>');
}
function asForm(edit){
  const a=edit?ASO:{building:'',place:'',kind:'',line:'item'}, kinds=AS?AS.kinds:['Other'];
  sheet(edit?'Edit asset':'Add asset',edit?a.name:'','<div class="panel">'+F('Name',inp('afN',a.name,'Refrigerator, Avantco reach-in','text',' maxlength="160"'))+
    row2(F('Type',sel('afK',(edit?[]:[['','Work it out from the name']]).concat(edit&&!kinds.includes(a.kind)?[a.kind]:[]).concat(kinds),a.kind)),F('Entry',sel('afL',[['item','Item'],['project','Project line']],a.line)))+
    row2(F('Building',inp('afB',a.building,'Clubhouse','text',' list="woBldgList"')),F('Room or area',inp('afP',a.place,'Main kitchen')))+bldgList()+
    row2(F('Make',inp('afM',a.make)),F('Model',inp('afMo',a.model)))+row2(F('Serial',inp('afS',a.serial)),F('Condition',sel('afC',[['','Not rated'],[5,'5 · Excellent'],[4,'4 · Good'],[3,'3 · Fair'],[2,'2 · Poor'],[1,'1 · Failing']],a.condition)))+
    row2(F('Bought',inp('afD',a.purchase_date,'','date')),F('Price paid',inp('afC1',a.purchase_price,'$','number')))+row2(F('Warranty ends',inp('afW',a.warranty_until,'','date')),F('Cost to replace',inp('afR',a.replace_cost,'$','number')))+
    F('Description',inp('afDe',a.description))+F('Notes','<textarea id="afNo">'+esc(a.notes||'')+'</textarea>')+
    '<button class="btn full" style="margin-top:12px" onclick="asSave('+(edit?1:0)+')">Save</button>'+errBox('afMsg')+(edit?'<button class="btn-2 full" style="margin-top:8px" onclick="asSheet()">Back</button>':'')+'</div>');
}
async function asSave(edit){
  const b={name:val('afN'),line:val('afL'),building:val('afB'),place:val('afP'),make:val('afM'),model:val('afMo'),serial:val('afS'),condition:val('afC'),purchase_date:val('afD'),purchase_price:val('afC1'),warranty_until:val('afW'),replace_cost:val('afR'),description:val('afDe'),notes:val('afNo')};
  if(val('afK')) b.kind=val('afK');
  try{ if(edit) await asPut(b,'Saved'); else{ asDone(await api('/assets',{method:'POST',body:b}),'Added'); } }catch(e){ showErr('afMsg',e); }
}

/* ---------------- on a work order ---------------- */
function asWoPanel(){
  const w=WO, bd=document.querySelector('#sheetBg .sheet-bd'); if(!w||!bd||isStaff()) return;
  const open=!['done','cancelled'].includes(w.status), edit=open&&canWork();
  if(!w.asset_id&&!edit&&!w.upkeep_no) return;
  const d=document.createElement('div'); d.className='panel'; d.id='asWo';
  d.innerHTML='<div class="eyebrow">Asset</div>'+(w.asset_id?'<div class="att" onclick="openAsset('+w.asset_id+')"><div style="flex:1;min-width:0"><div class="t" data-noi18n>'+esc(w.asset_name||'')+'</div><div class="m">'+esc(w.asset_place||'')+'</div></div><span class="tag">Open</span></div>':'')+
    (edit?'<input id="asWoQ" type="search" style="margin-top:8px" placeholder="'+(w.asset_id?'Change it: type a name or room':'Link one: type a name or room')+'"><div id="asWoR"></div>'+(w.asset_id?'<button class="btn-2" style="margin-top:8px" onclick="woSet({asset_id:0})">Unlink</button>':''):'')+
    (w.upkeep_no?'<div class="dim" style="font-size:13px;margin-top:8px">UpKeep work order #'+esc(w.upkeep_no)+(w.requested_by&&w.source!=='request'?' · requested by '+esc(w.requested_by):'')+'</div>':'');
  const at=$('woPhotos'); if(at) bd.insertBefore(d,at); else bd.appendChild(d);
  const q=$('asWoQ'); if(!q) return;
  q.oninput=async()=>{
    if(!AS) try{ AS=await api('/assets'); }catch(e){ return; }
    const words=q.value.toLowerCase().split(/\s+/).filter(Boolean); if(!$('asWoR')) return;
    $('asWoR').innerHTML=!words.length?'':(AS.assets.filter(a=>a.id&&a.status!=='retired'&&words.every(x=>(a.name+' '+a.place+' '+a.building+' '+a.model+' '+a.serial).toLowerCase().includes(x))).slice(0,8)
      .map(a=>'<button class="as-hit" onclick="woSet({asset_id:'+a.id+'})"><span data-noi18n>'+esc(a.name)+'</span><small>'+esc(asWhere(a)||'No location')+' · AST-'+a.id+'</small></button>').join('')||'<div class="dim" style="padding:8px 0">Nothing matches.</div>');
  };
}

/* ---------------- labels and download ---------------- */
function asLabels(list){
  const L=(list||asShown().filter(a=>a.id)).slice(0,300); if(!L.length) return toast('Nothing to print');
  if(!list&&L.length>60&&!confirm('Print '+L.length+' labels? Pick a building or type first to print fewer.')) return;
  const o=location.origin, w=window.open('','_blank');
  const html='<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Asset labels</title><style>body{margin:0;font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1A2436}.g{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;padding:14px;max-width:820px;margin:0 auto}'+
    '.c{display:flex;gap:8px;border:1.5px solid #1F3A63;border-radius:6px;padding:7px;break-inside:avoid}.c img{width:72px;height:72px;flex:0 0 72px}.n{font-size:11.500px;font-weight:700;line-height:1.25}.p{font-size:10px;color:#4A5466;margin-top:2px}.i{font-family:Menlo,Consolas,monospace;font-size:12px;font-weight:700;color:#1F3A63;margin-top:3px}'+
    '.bar{position:sticky;top:0;background:#1F3A63;padding:10px;text-align:center}.bar button{background:#D8BE7C;border:0;color:#1F3A63;font-weight:bold;padding:9px 18px;border-radius:3px;font-size:14px}@media(max-width:560px){.g{grid-template-columns:1fr}}@media print{.bar{display:none}}</style></head><body><div class="bar"><button onclick="window.print()">Print or save PDF</button></div><div class="g">'+
    L.map(a=>'<div class="c"><img src="'+o+'/api/public/tag-qr.svg?t=AST-'+a.id+'" alt=""><div><div class="n">'+esc(a.name)+'</div><div class="p">'+esc(asWhere(a))+'</div><div class="i">AST-'+a.id+'</div></div></div>').join('')+'</div></body></html>';
  if(w){ w.document.open(); w.document.write(html); w.document.close(); }
  else sheet('Asset labels','','<iframe style="width:100%;height:75vh;border:1px solid var(--edge);background:#fff" srcdoc="'+esc(html).replace(/"/g,'&quot;')+'"></iframe>');
}
async function asCsv(b){
  b.disabled=true;
  try{ const r=await fetch('/api/assets/export.csv',{headers:TOKEN?{Authorization:'Bearer '+TOKEN}:{}}); if(!r.ok) throw new Error('The download did not work');
    const a=document.createElement('a'); a.href=URL.createObjectURL(await r.blob()); a.download='club-assets-'+today()+'.csv'; document.body.appendChild(a); a.click(); a.remove(); }
  catch(e){ alert(e.message); } b.disabled=false;
}

/* ---------------- loading an UpKeep export ---------------- */
async function asLoadSheet(){
  ASL=null;
  sheet('Load UpKeep list','Assets','<div class="panel"><div class="mid" style="font-size:14.5px;margin-bottom:10px">Pick the asset file, the work order file, or both together. You see what will happen before anything is saved.</div>'+
    '<input type="file" id="asFile" multiple accept=".csv,text/csv,text/comma-separated-values,application/vnd.ms-excel" onchange="asRead(this)">'+errBox('asMsg')+'</div><div id="asPrev"></div><div id="asHist"></div>');
  try{ const d=await api('/assets/imports'); if($('asHist')&&d.imports.length){ const first=d.imports.find(i=>!i.undone_at);
    $('asHist').innerHTML='<div class="panel"><div class="eyebrow">Earlier loads</div>'+d.imports.map(i=>'<div class="as-cand"><div class="g"><b>'+esc(fmtWhen(i.at))+'</b><div class="dim" style="font-size:13px">'+esc([i.by,i.counts.assets?i.counts.assets.add+' assets added':'',i.counts.wos?i.counts.wos.add+' work orders added':'',i.undone_at?'undone '+fmtWhen(i.undone_at):''].filter(Boolean).join(' · '))+'</div></div>'+
      (first&&first.id===i.id?'<button class="btn-2" onclick="asUndo('+i.id+')">Undo</button>':'')+'</div>').join('')+'</div>'; } }catch(e){}
}
async function asRead(el){
  const fs=[...el.files]; if(!fs.length) return;
  $('asMsg').innerHTML='<span class="spin"></span>Reading'; $('asPrev').innerHTML='';
  try{ ASL={files:await Promise.all(fs.map(async f=>({name:f.name,text:await f.text()})))}; await asPreview(); $('asMsg').textContent=''; }
  catch(e){ showErr('asMsg',e); }
}
async function asPreview(){ ASL.s=await api('/assets/import/preview',{method:'POST',body:{files:ASL.files}}); if($('asPrev')) $('asPrev').innerHTML=asSum(ASL.s,0); }
function asSum(s,done){
  const row=(n,l)=>n?'<b>'+n+'</b><span>'+l+'</span>':'', det=(t,L,f)=>L.length?'<details class="as-det"><summary>'+t+' ('+L.length+')</summary><ul data-noi18n>'+L.map(x=>'<li>'+f(x)+'</li>').join('')+'</ul></details>':'';
  const A=s.assets, W=s.wos, at=x=>esc(x.name)+(x.place?' <span class="dim">'+esc(x.place)+'</span>':'');
  let h='';
  if(A) h+='<div class="panel"><div class="eyebrow">'+A.total+' assets in the file</div><div class="as-num">'+row(A.add,done?'added':'to add')+row(A.attach,'already here, matched')+row(A.update,done?'updated':'to update')+row(A.same,'no change')+row(A.skipped.length,'skipped')+'</div>'+
    '<div style="margin-top:8px">'+det('Tied to equipment you already have',A.linked,x=>at(x)+' is <b>'+esc(x.apt)+'</b> ('+esc(x.why)+')')+
    det('Might be equipment you already have. Yours to settle',A.check,x=>at(x)+' may be '+esc(x.units.join(', '))+(x.more?' or '+x.more+' more':''))+
    det('Worth a look',A.flags,x=>at(x)+': '+esc(x.flags.join('. ')))+det('Skipped',A.skipped,x=>'Line '+x.line+', '+esc(x.name)+': '+esc(x.why))+
    det('Edited here, so your version stays',A.kept,x=>esc(x.name)+': '+esc(x.fields.join(', ')))+det('Here from an earlier list, not in this file',A.gone,x=>esc(x.name))+'</div></div>';
  if(W) h+='<div class="panel"><div class="eyebrow">'+W.total+' work orders in the file</div><div class="as-num">'+row(W.add,done?'added':'to add')+row(W.attach,'already here, matched')+row(W.update,done?'updated':'to update')+row(W.same,'no change')+row(W.skipped.length,'skipped')+'</div>'+
    '<div style="margin-top:8px">'+det('Already in the app',W.attached,x=>'#'+esc(x.no)+' '+esc(x.title)+' is #'+x.id)+det('Might already be in the app. Added and marked',W.check,x=>'#'+esc(x.no)+' '+esc(x.title)+': '+esc(x.near.map(n=>'#'+n.id+' '+n.title).concat(x.why?[x.why]:[]).join('; ')))+
    det('Location worked out from the wording',W.placed,x=>'#'+esc(x.no)+' '+esc(x.title)+': '+esc(x.note))+det('No building',W.no_place,x=>'#'+esc(x.no)+' '+esc(x.title))+det('Skipped',W.skipped,x=>'Line '+x.line+', '+esc(x.name)+': '+esc(x.why))+
    det('Edited here, so your version stays',W.kept,x=>'#'+x.id+': '+esc(x.fields.join(', ')))+det('Open here, not in this file. They may be finished in UpKeep',W.gone,x=>'#'+x.id+' '+esc(x.name))+'</div></div>';
  if(!done) h+='<div class="panel"><div class="dim" style="font-size:13.5px;margin-bottom:10px">A backup is made first. You can undo this load from this screen.</div><button class="btn full" id="asGo" onclick="asApply()">Load '+[A?A.add+A.update+A.attach+' assets':'',W?W.add+W.update+W.attach+' work orders':''].filter(Boolean).join(' and ')+'</button>'+errBox('asGoMsg')+'</div>';
  return h;
}
async function asApply(){
  const b=$('asGo'); b.disabled=true; $('asGoMsg').innerHTML='<span class="spin"></span>Backing up, then loading. This can take a minute.';
  try{ const r=await api('/assets/import',{method:'POST',body:{files:ASL.files,sig:ASL.s.sig}});
    AS=null; if(TAB==='assets') loadAssets(); refreshAlerts();
    sheet('Loaded','UpKeep list','<div class="note" style="margin-bottom:12px"><b>Done</b>Backup kept as '+esc(r.backup||'none in demo')+'.</div>'+asSum(r.summary,1)+'<div class="acts"><button class="btn" onclick="closeSheet();goScreen(\'assets\')">See the assets</button><button class="btn-2" onclick="asUndo('+r.id+')">Undo this load</button></div>');
  }catch(e){ if(/Something changed/.test(e.message)) try{ await asPreview(); }catch(x){} if($('asGoMsg')) showErr('asGoMsg',e); if($('asGo')) $('asGo').disabled=false; }
}
async function asUndo(id){
  if(!confirm('Undo this load? What it added is taken out again. Anything somebody has worked on since is kept.')) return;
  try{ const r=await api('/assets/imports/'+id+'/undo',{method:'POST',body:{}}); AS=null; if(TAB==='assets') loadAssets(); asLoadSheet();
    toast('Undone. Kept '+(r.assets_kept+r.wos_kept)+' changed since.'); }catch(e){ alert(e.message); }
}
