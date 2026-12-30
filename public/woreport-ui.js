/* Work order report for administration (12/22).
   "Generate report" on every work order opens the report options: report
   type (work done, status update, outside contractor request, parts or
   equipment request), a summary and request (typed or drafted by AI), the
   trend logs to include (picked for the equipment, more can be added), what
   else to include, and the signature block. Generate shows the report with
   Print or save PDF, Download, Send to Bruce, and Send to Wes and Katie.
   Server side: woreport.js. */
let WOR=null;          // setup for the open work order
let WOR_R=null;        // the generated report {id, html, title}
let WOR_SIG=null;      // signature pad state
const WOR_PRESETS=[['wo','Work order period'],['24','Last 24 hours'],['72','Last 3 days'],['168','Last 7 days'],['336','Last 14 days']];

function worBtn(){
  return '<button class="btn-2 full" style="margin-top:7px" onclick="worOpen()">Generate report</button>';
}
function worBg(){
  let bg=$('worBg');
  if(!bg){ bg=document.createElement('div'); bg.id='worBg'; bg.className='sheet-bg'; bg.style.zIndex='95';
    bg.onclick=e=>{ if(e.target===bg) worClose(); }; document.body.appendChild(bg); }
  return bg;
}
function worClose(){ const b=$('worBg'); if(b) b.remove(); WOR_R=null; }
async function worOpen(){
  if(typeof WO==='undefined'||!WO) return;
  const bg=worBg();
  bg.innerHTML='<div class="sheet"><div class="sheet-bd"><div class="panel"><span class="spin"></span><span class="dim">Gathering the work order, equipment and trend data</span></div></div></div>';
  try{
    WOR=await api('/workorders/'+WO.id+'/report/setup');
    WOR.wo=WO.id;
    const L=WOR.last||{};
    WOR.f={ type:L.type||WOR.type, preset:'wo', window:WOR.window, summary:L.summary||'', ask:L.ask||'',
      vendor:Object.assign({name:WOR.vendor.name,contact:WOR.vendor.contact,scope:'',why:'',when:'',quote:''},L.vendor||{}),
      items:(L.items&&L.items.length?L.items:WOR.items).map(x=>Object.assign({},x)), why:L.why||'',
      keys:new Set(WOR.points.filter(p=>p.pick).map(p=>p.key)),
      include_points:L.include_points!==false, include_photos:L.include_photos!==false, include_history:L.include_history!==false, manual:new Set() };
    // Points picked automatically are picked fresh each time; ones added by hand carry over.
    WOR.f.manual=new Set((L.manual_keys||[]).filter(k=>WOR.points.some(p=>p.key===k)));
    if(L.keys&&L.keys.length) WOR.f.keys=new Set(L.keys.filter(k=>WOR.points.some(p=>p.key===k)).concat([...WOR.f.manual]));
    worDraw();
  }catch(e){ bg.innerHTML='<div class="sheet"><div class="sheet-bd"><div class="panel"><div class="note n-safe"><b>Could not start the report</b>'+esc(e.message)+'</div><button class="btn-2 full" style="margin-top:10px" onclick="worClose()">Close</button></div></div></div>'; }
}
function worType(){ return WOR.types.find(t=>t.id===WOR.f.type)||WOR.types[0]; }
function worDraw(){
  const f=WOR.f, T=worType(), bg=worBg();
  let h='<div class="sheet"><div class="sheet-hd"><div class="no">Work order #'+WOR.wo+'</div><div class="tt">Report for administration</div><button class="x" onclick="worClose()">✕</button></div><div class="sheet-bd">';
  // type
  h+='<div class="panel"><div class="eyebrow">What kind of report</div>'+WOR.types.map(t=>'<label class="ck-row"><input type="radio" name="worT" value="'+t.id+'"'+(t.id===f.type?' checked':'')+' onchange="worSave();WOR.f.type=this.value;worDraw()"><span>'+esc(t.label)+'</span></label>').join('')+'</div>';
  // summary
  h+='<div class="panel"><div class="eyebrow" style="display:flex;justify-content:space-between;align-items:center;gap:8px">Summary'+
     (WOR.ai_ready?'<button class="btn-2" style="padding:6px 10px;font-size:13px" id="worAiB" onclick="worDraft()">Write it with AI</button>':'')+'</div>'+
     '<textarea id="worSum" rows="5" placeholder="What the problem was, what the trends show, what was done, where it stands">'+esc(f.summary)+'</textarea>'+
     (WOR.ai_ready?'<div class="dim" style="margin-top:6px">AI reads the work order, notes, equipment history and the trends you pick below. Check it before you send.</div>':'<div class="dim" style="margin-top:6px">AI writing is off on the server. Type the summary here.</div>')+
     '<div id="worAiMsg" class="dim"></div>';
  if(f.type==='vendor'){
    h+='<div class="row"><div><label class="fl">Recommended contractor</label><input id="worVn" value="'+esc(f.vendor.name)+'"></div><div><label class="fl">Contact</label><input id="worVc" value="'+esc(f.vendor.contact)+'" placeholder="Name, phone"></div></div>'+
       '<div class="row"><div><label class="fl">Quote, if you have one</label><input id="worVq" type="number" value="'+esc(f.vendor.quote||'')+'" placeholder="$"></div><div><label class="fl">Timing</label><input id="worVw" value="'+esc(f.vendor.when)+'" placeholder="Before the Jan 9 event"></div></div>'+
       '<label class="fl">Scope of work for the contractor</label><textarea id="worVs" rows="3">'+esc(f.vendor.scope)+'</textarea>'+
       '<label class="fl">Why this needs outside help</label><textarea id="worVy" rows="2">'+esc(f.vendor.why)+'</textarea>';
  }
  if(f.type==='parts'){
    h+='<label class="fl">Parts and equipment</label><div id="worItems">'+f.items.map((x,i)=>worItemRow(x,i)).join('')+'</div>'+
       '<button class="btn-2" style="margin-top:6px" onclick="worSave();WOR.f.items.push({item:\'\',qty:1,cost:\'\',source:\'\'});worDraw()">Add an item</button>'+
       '<label class="fl">Why it is needed</label><textarea id="worWhy" rows="2">'+esc(f.why)+'</textarea>';
  }
  h+='<label class="fl">'+esc(T.ask)+'</label><textarea id="worAsk" rows="3" placeholder="'+(f.type==='work'?'Any follow-up, monitoring or replacement planning worth raising':'What you need from administration')+'">'+esc(f.ask)+'</textarea></div>';
  // trends
  h+='<div class="panel"><div class="eyebrow">Trend logs</div>'+
     '<div class="row"><div><label class="fl" style="margin-top:0">Period</label><select id="worPer" onchange="worPeriod(this.value)">'+WOR_PRESETS.map(p=>'<option value="'+p[0]+'"'+(p[0]===f.preset?' selected':'')+'>'+p[1]+'</option>').join('')+'</select></div></div>'+
     '<div class="dim" style="margin:6px 0 8px">'+esc(worWhen(f.window.start))+' to '+esc(worWhen(f.window.end))+'. Picked for '+(WOR.groups.length?esc(WOR.groups.map(g=>g.tag).join(', ')):'nothing yet: add an equipment tag to the work order, or add points below')+'.</div>';
  const groups={};
  WOR.points.forEach(p=>{ (groups[p.group]=groups[p.group]||[]).push(p); });
  for(const [g,pts] of Object.entries(groups)){
    h+='<div style="font-weight:700;font-size:13px;margin:10px 0 2px">'+esc(g)+'</div>';
    h+=pts.map(p=>{ const nd=p.n===0; return '<label class="ck-row"'+(nd?' style="opacity:.55"':'')+'><input type="checkbox" data-k="'+esc(p.key)+'"'+(f.keys.has(p.key)?' checked':'')+' onchange="worKey(this)"><span>'+esc(p.label)+
      (p.n>0&&p.min!=null?' <span class="dim">'+(p.min===p.max?esc(p.min):esc(p.min)+' to '+esc(p.max))+(p.units?' '+esc(p.units):'')+'</span>':nd?' <span class="dim">no readings in this period</span>':'')+'</span></label>'; }).join('');
  }
  h+='<label class="fl">Add another point</label><input id="worQ" placeholder="Search: hot water valve, AHU-5 mixed air, Raypak" oninput="worSearch(this.value)"><div id="worQr"></div></div>';
  // include
  h+='<div class="panel"><div class="eyebrow">Also include</div>'+
     '<label class="ck-row"><input type="checkbox" id="worIp"'+(f.include_points?' checked':'')+'><span>Every BAS point on the equipment\'s controllers, with current values</span></label>'+
     (WOR.has_unit?'<label class="ck-row"><input type="checkbox" id="worIh"'+(f.include_history?' checked':'')+'><span>Recent service history on the equipment</span></label>':'')+
     (WOR.photos?'<label class="ck-row"><input type="checkbox" id="worIph"'+(f.include_photos?' checked':'')+'><span>Photos ('+WOR.photos+')</span></label>':'')+
     '<div class="dim" style="margin-top:6px">The work order details, notes, parts, equipment record, live readings and alarms are always in it.</div></div>';
  // signature
  const S=WOR.signature;
  h+='<div class="panel"><div class="eyebrow">Your signature</div>'+
     '<div class="row"><div><label class="fl" style="margin-top:0">Name</label><input id="worSn" value="'+esc(S.name)+'"></div><div><label class="fl" style="margin-top:0">Title</label><input id="worSt" value="'+esc(S.title)+'"></div></div>'+
     '<div class="row"><div><label class="fl">Phone</label><input id="worSp" value="'+esc(S.phone)+'"></div><div><label class="fl">Email</label><input id="worSe" value="'+esc(S.email)+'"></div></div>'+
     '<div id="worSigBox" style="margin-top:10px">'+(S.has_image&&!WOR_SIG?'<div class="dim">Your drawn signature is saved and goes at the bottom. <a href="#" style="color:var(--ice)" onclick="event.preventDefault();worSigPad()">Draw it again</a></div>':'')+'</div>'+
     '<div class="dim" style="margin-top:6px">Kept for your next report.</div></div>';
  // previous
  if(WOR.reports&&WOR.reports.length) h+='<div class="panel"><div class="eyebrow">Reports already made</div>'+WOR.reports.map(r=>'<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--edge)"><div style="font-size:13px"><b>#'+r.id+'</b> '+esc((WOR.types.find(t=>t.id===r.type)||{}).title||r.type)+'<div class="dim">'+esc(worWhen(r.created_at))+' · '+esc(r.created_by||'')+(r.sent_at?' · sent to '+esc(r.sent_to):'')+'</div></div><button class="btn-2" style="flex:0 0 auto;padding:6px 10px" onclick="worShow('+r.id+')">Open</button></div>').join('')+'</div>';
  h+='<button class="btn full" id="worGo" style="margin:4px 0 6px" onclick="worGenerate()">Generate report</button><div id="worMsg" class="dim" style="margin-bottom:24px"></div>';
  h+='</div></div>';
  bg.innerHTML=h;
  if(!S.has_image||WOR_SIG) worSigPad(true);
}
function worItemRow(x,i){
  return '<div class="row" style="margin-top:6px;align-items:center" data-i="'+i+'"><input class="wiI" style="flex:3" value="'+esc(x.item)+'" placeholder="Item, size, model">'+
    '<input class="wiQ" style="flex:0 0 58px" type="number" min="1" value="'+esc(x.qty||1)+'" aria-label="Quantity">'+
    '<input class="wiC" style="flex:0 0 84px" type="number" value="'+esc(x.cost==null?'':x.cost)+'" placeholder="$ each">'+
    '<input class="wiS" style="flex:1.4" value="'+esc(x.source||'')+'" placeholder="Supplier">'+
    '<button class="btn-2" style="flex:0 0 auto;padding:6px 9px" aria-label="Remove" onclick="worSave();WOR.f.items.splice('+i+',1);worDraw()">✕</button></div>';
}
function worWhen(t){ if(!t) return ''; const d=new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(t)?t:String(t).replace(' ','T')+'Z'); return isNaN(d)?t:d.toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}); }
function worVal(id){ const e=$(id); return e?e.value:''; }
function worSave(){
  if(!WOR||!$('worSum')) return;
  const f=WOR.f;
  f.summary=worVal('worSum'); f.ask=worVal('worAsk');
  if($('worVn')) f.vendor={name:worVal('worVn'),contact:worVal('worVc'),quote:worVal('worVq'),when:worVal('worVw'),scope:worVal('worVs'),why:worVal('worVy')};
  if($('worItems')){ f.items=[...document.querySelectorAll('#worItems [data-i]')].map(r=>({item:r.querySelector('.wiI').value,qty:r.querySelector('.wiQ').value,cost:r.querySelector('.wiC').value,source:r.querySelector('.wiS').value})); f.why=worVal('worWhy'); }
  if($('worIp')) f.include_points=$('worIp').checked;
  if($('worIh')) f.include_history=$('worIh').checked;
  if($('worIph')) f.include_photos=$('worIph').checked;
  const S=WOR.signature; S.name=worVal('worSn'); S.title=worVal('worSt'); S.phone=worVal('worSp'); S.email=worVal('worSe');
}
function worKey(el){ const k=el.dataset.k; if(el.checked) WOR.f.keys.add(k); else WOR.f.keys.delete(k); }
function worPeriod(v){
  worSave(); WOR.f.preset=v;
  if(v==='wo') WOR.f.window=WOR.window;
  else { const end=new Date(); WOR.f.window={start:new Date(end-(+v)*3600e3).toISOString(),end:end.toISOString()}; }
  worDraw();
}
let WOR_QT=null;
function worSearch(q){
  clearTimeout(WOR_QT);
  WOR_QT=setTimeout(async()=>{
    const box=$('worQr'); if(!box) return;
    if(q.trim().length<2){ box.innerHTML=''; return; }
    try{ const d=await api('/wo-report/points?q='+encodeURIComponent(q.trim()));
      box.innerHTML=d.points.length?d.points.map(p=>'<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:5px 0;border-bottom:1px solid var(--edge);font-size:13px"><span><b>'+esc(p.tag)+'</b> '+esc(p.label)+(p.units?' <span class="dim">'+esc(p.units)+'</span>':'')+'</span>'+
        '<button class="btn-2" style="flex:0 0 auto;padding:5px 9px" onclick=\'worAdd('+JSON.stringify(p).replace(/'/g,'&#39;')+')\'>Add</button></div>').join(''):'<div class="dim">No matching points</div>';
    }catch(e){ box.innerHTML='<div class="dim">'+esc(e.message)+'</div>'; }
  },250);
}
function worAdd(p){
  worSave();
  if(!WOR.points.some(x=>x.key===p.key)) WOR.points.push({key:p.key,label:p.label,units:p.units,tag:p.tag,group:'Added by hand',n:null});
  WOR.f.keys.add(p.key); WOR.f.manual.add(p.key); worDraw();
}
async function worDraft(){
  worSave();
  const b=$('worAiB'), m=$('worAiMsg'); if(b){ b.disabled=true; b.textContent='Writing…'; }
  try{
    const d=await api('/workorders/'+WOR.wo+'/report/draft',{method:'POST',body:worBody()});
    const f=WOR.f;
    if(d.summary) f.summary=d.summary;
    if(d.ask) f.ask=d.ask;
    if(f.type==='vendor'){ if(d.scope&&!f.vendor.scope) f.vendor.scope=d.scope; if(d.why&&!f.vendor.why) f.vendor.why=d.why; }
    if(f.type==='parts'&&d.why&&!f.why) f.why=d.why;
    worDraw();
  }catch(e){ if(b){ b.disabled=false; b.textContent='Write it with AI'; } if(m) m.innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'; }
}
function worBody(){
  const f=WOR.f;
  return { type:f.type, window:f.window, keys:[...f.keys], manual_keys:[...f.manual].filter(k=>f.keys.has(k)), summary:f.summary, ask:f.ask, vendor:f.vendor, items:f.items, why:f.why,
    include_points:f.include_points, include_photos:f.include_photos, include_history:f.include_history };
}
/* signature pad */
function worSigPad(keep){
  const box=$('worSigBox'); if(!box) return;
  box.innerHTML='<div class="sigwrap"><canvas id="worSigC" width="600" height="180"></canvas><span class="rm" onclick="worSigClear()">clear</span><div class="sigln">Sign here</div></div>';
  const c=$('worSigC'), x=c.getContext('2d');
  const prev=keep&&WOR_SIG&&WOR_SIG.drawn?WOR_SIG.c:null;
  WOR_SIG={c,x,drawn:false};
  if(prev){ x.drawImage(prev,0,0); WOR_SIG.drawn=true; }
  x.lineWidth=3; x.lineCap='round'; x.lineJoin='round'; x.strokeStyle='#1A2436';
  let down=false;
  const pt=e=>{ const r=c.getBoundingClientRect(); return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]; };
  c.addEventListener('pointerdown',e=>{ down=true; c.setPointerCapture(e.pointerId); const [a,b]=pt(e); x.beginPath(); x.moveTo(a,b); e.preventDefault(); });
  c.addEventListener('pointermove',e=>{ if(!down) return; const [a,b]=pt(e); x.lineTo(a,b); x.stroke(); WOR_SIG.drawn=true; });
  c.addEventListener('pointerup',()=>down=false); c.addEventListener('pointercancel',()=>down=false);
}
function worSigClear(){ if(WOR_SIG){ WOR_SIG.x.clearRect(0,0,WOR_SIG.c.width,WOR_SIG.c.height); WOR_SIG.drawn=false; } }
// Crop the drawing to its ink so it sits right on the report.
function worSigPng(){
  const c=WOR_SIG.c, x=WOR_SIG.x, d=x.getImageData(0,0,c.width,c.height).data;
  let x0=c.width,y0=c.height,x1=0,y1=0;
  for(let y=0;y<c.height;y++) for(let i=0;i<c.width;i++){ if(d[(y*c.width+i)*4+3]>10){ if(i<x0)x0=i; if(i>x1)x1=i; if(y<y0)y0=y; if(y>y1)y1=y; } }
  if(x1<=x0||y1<=y0) return null;
  const p=8, o=document.createElement('canvas'); o.width=x1-x0+p*2; o.height=y1-y0+p*2;
  o.getContext('2d').drawImage(c,x0-p,y0-p,o.width,o.height,0,0,o.width,o.height);
  return o.toDataURL('image/png').split(',').pop();
}
async function worGenerate(){
  worSave();
  const go=$('worGo'), m=$('worMsg');
  if(!WOR.f.summary.trim()&&!confirm('The summary is empty. Make the report anyway?')) return;
  go.disabled=true; go.textContent='Making the report…';
  try{
    const S=WOR.signature, sb={name:S.name,title:S.title,phone:S.phone,email:S.email};
    if(WOR_SIG&&WOR_SIG.drawn){ const png=worSigPng(); if(png) sb.image=png; }
    const saved=await api('/me/report-signature',{method:'PUT',body:sb});
    WOR.signature=Object.assign(WOR.signature,{has_image:saved.has_image}); if(sb.image) WOR_SIG=null;
    WOR_R=await api('/workorders/'+WOR.wo+'/report',{method:'POST',body:worBody()});
    worView();
    if(typeof openWo==='function'&&typeof WO!=='undefined'&&WO&&WO.id===WOR.wo) api('/workorders/'+WO.id).then(d=>{ WO=d.workorder; }).catch(()=>{});
  }catch(e){ go.disabled=false; go.textContent='Generate report'; if(m) m.innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'; }
}
async function worShow(rid){
  worSave();
  try{ WOR_R=await api('/wo-reports/'+rid); worView(); }catch(e){ alert(e.message); }
}
function worView(){
  const bg=worBg(), to=WOR.recipients;
  let h='<div class="sheet" style="max-width:900px"><div class="sheet-hd"><div class="no">Report #'+WOR_R.id+' · work order #'+WOR.wo+'</div><div class="tt">'+esc(WOR_R.title)+'</div><button class="x" onclick="worClose()">✕</button></div><div class="sheet-bd">';
  h+='<div class="panel"><div class="acts" style="flex-wrap:wrap">'+
     '<button class="btn" onclick="worSend(\'bruce\')">Send to Bruce</button>'+
     '<button class="btn" onclick="worSend(\'admin\')">Send to Wes and Katie</button></div>'+
     '<div class="dim" style="margin-top:6px">Bruce: '+esc(to.bruce)+'<br>Wes and Katie: '+esc(to.admin)+(WOR.can_edit_recipients?' · <a href="#" style="color:var(--ice)" onclick="event.preventDefault();worRecips()">Change</a>':'')+'</div>'+
     (WOR.email_ready?'<div class="dim" style="margin-top:4px">'+(WOR.email_via==='outlook'?'Sends from '+esc(WOR.email_from)+'. A copy goes to its Sent Items.':'You get a copy, and replies come to you.')+'</div>':'<div class="note n-warr" style="margin-top:8px;font-size:13px"><b>Email is not set up on the server yet</b>Until it is, use Download or Print, then attach the file to an email.</div>')+
     '<div class="acts" style="margin-top:9px;flex-wrap:wrap">'+(WOR.email_ready?'<button class="btn-2" onclick="worSend(\'me\')">Send a test to me</button>':'')+'<button class="btn-2" onclick="worPrint()">Print or save PDF</button><button class="btn-2" onclick="worDownload()">Download</button><button class="btn-2" onclick="worBack()">Change the report</button></div>'+
     '<div id="worSendMsg" style="margin-top:8px;font-size:14px"></div></div>';
  h+='<iframe id="worFrame" title="Report" style="width:100%;height:72vh;border:1px solid var(--edge);border-radius:8px;background:#fff"></iframe>';
  h+='</div></div>';
  bg.innerHTML=h;
  $('worFrame').srcdoc=WOR_R.html;
  worPdfPrep();
}
function worBack(){ worDraw(); }
/* Print and Download (12/30). The Android and iPhone apps show a window the
   page opens as a full-screen report with their own "Print or save PDF"
   button, which is the way to a real PDF there; window.print() and file links
   do nothing inside the apps. Phones with a share sheet share the report file
   itself. Desktop browsers print the frame and download the file. */
const worInApp=()=>!!(window.CIQAndroid||(window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.ciq));
const worIsPhone=()=>/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const worIsIOS=()=>/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
function worFileName(){ return 'WO-'+WOR.wo+'-report-'+WOR_R.id+'.html'; }
function worFileMsg(h){ const m=$('worSendMsg'); if(m) m.innerHTML=h; }
function worOpenWindow(autoPrint){
  let w=null;
  try{ w=window.open('','_blank'); }catch(e){ w=null; }
  if(!w) return false;
  try{ w.document.open(); w.document.write(WOR_R.html); w.document.close(); }catch(e){ return false; }
  if(autoPrint) setTimeout(()=>{ try{ w.focus(); w.print(); }catch(e){} },600);
  return true;
}
const WOR_PDF_HOW=worIsIOS()?'tap Print or save PDF, then the share button, then Save to Files or Mail':'tap Print or save PDF, then pick Save as PDF as the printer';
/* Real PDF (12/30). The server makes a PDF of the report behind a link that
   works for 15 minutes for this one report. A plain link opens where pop-ups
   and page-made files don't: an iPhone Home Screen icon, Safari, the iPhone
   app's report window, Chrome's PDF viewer. The Android app's window can't
   show a PDF, so it keeps the full-screen report route below. */
let WOR_PDF=null;   // {rid,url,exp,name,file}
let WOR_PDF_WAIT=false;
function worPdfPrep(){
  if(window.CIQAndroid||!WOR_R) return;
  const rid=WOR_R.id; WOR_PDF_WAIT=true;
  clearTimeout(worPdfPrep.t);
  api('/wo-reports/'+rid+'/pdf-link',{method:'POST',body:{}}).then(d=>{
    WOR_PDF_WAIT=false;
    if(!WOR_R||WOR_R.id!==rid) return;
    WOR_PDF={rid,url:d.url,exp:d.expires,name:d.name,file:null};
    // A fresh link before this one runs out, while the report is open.
    worPdfPrep.t=setTimeout(()=>{ if(WOR_R&&WOR_R.id===rid&&$('worFrame')) worPdfPrep(); },Math.max(60000,d.expires-Date.now()-120000));
    // Phone browsers share the file itself, so have it ready before the tap.
    if(worIsPhone()&&!worInApp()) fetch(d.url).then(r=>r.ok&&/pdf/.test(r.headers.get('content-type')||'')?r.blob():null)
      .then(b=>{ if(b&&WOR_PDF&&WOR_PDF.rid===rid) WOR_PDF.file=new File([b],d.name,{type:'application/pdf'}); }).catch(()=>{});
  }).catch(()=>{ WOR_PDF_WAIT=false; WOR_PDF=null; });
}
const worPdfReady=()=>!window.CIQAndroid&&!!(WOR_PDF&&WOR_R&&WOR_PDF.rid===WOR_R.id&&Date.now()<WOR_PDF.exp-30000);
function worOpenLink(url){ const a=document.createElement('a'); a.href=url; a.target='_blank'; a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove(); }
function worPdfOpen(){
  worOpenLink(WOR_PDF.url);
  worFileMsg('<span class="dim">'+(worInApp()?'The PDF opened full screen. Tap Print or save PDF at the top to print it, or to save it or email it from the share button.':
    worIsIOS()?'The PDF opened. Tap the share button there to print it, save it to Files or attach it to an email.':
    worIsPhone()?'The PDF opened in a new tab. Use the menu there to print or download it.':'The PDF opened in a new tab. Print or save it from there.')+'</span>');
}
function worPdfBusy(){
  if(!WOR_PDF_WAIT||window.CIQAndroid) return false;
  worFileMsg('<span class="dim">The PDF is still being made. Tap again in a few seconds.</span>');
  return true;
}
function worPrint(){
  if(worPdfReady()&&(worInApp()||worIsPhone())){ worPdfOpen(); return; }
  if((worInApp()||worIsPhone())&&worPdfBusy()) return;
  if(worInApp()){
    if(worOpenWindow(false)) worFileMsg('<span class="dim">The report opened full screen. To print or keep a PDF, '+WOR_PDF_HOW+'.</span>');
    else worFileMsg('<span style="color:var(--rose)">The report could not open full screen. Close the app, open it again, and try once more.</span>');
    return;
  }
  if(worIsPhone()){
    if(worOpenWindow(true)) worFileMsg('<span class="dim">The report opened in a new tab with the print screen. '+(worIsIOS()?'To keep a PDF, tap the share button there, then Save to Files or Mail.':'To keep a PDF, pick Save as PDF as the printer.')+'</span>');
    else worFileMsg('<span style="color:var(--rose)">Your browser blocked the new tab. Allow pop-ups for this site, then try again.</span>');
    return;
  }
  try{ const f=$('worFrame'); f.contentWindow.focus(); f.contentWindow.print(); }
  catch(e){ if(!worOpenWindow(true)) worFileMsg('<span style="color:var(--rose)">Your browser blocked the print window. Allow pop-ups for this site, then try again.</span>'); }
}
function worDownload(){
  if(worPdfReady()){
    if(worInApp()){ worPdfOpen(); return; }
    if(worIsPhone()){
      const f=WOR_PDF.file; let ok=false;
      try{ ok=!!(f&&navigator.canShare&&navigator.share&&navigator.canShare({files:[f]})); }catch(e){ ok=false; }
      if(ok){
        navigator.share({files:[f],title:WOR_R.title}).then(()=>worFileMsg('<span style="color:var(--mint);font-weight:700">Shared '+esc(f.name)+'.</span>'))
          .catch(e=>{ if(e&&e.name==='AbortError') return; worPdfOpen(); });
        return;
      }
      worPdfOpen(); return;
    }
    const a=document.createElement('a'); a.href=WOR_PDF.url; a.download=WOR_PDF.name; document.body.appendChild(a); a.click(); a.remove();
    worFileMsg('<span class="dim">Downloading '+esc(WOR_PDF.name)+'.</span>');
    return;
  }
  if(worPdfBusy()) return;
  const name=worFileName();
  let file=null;
  try{ file=new File([WOR_R.html],name,{type:'text/html'}); }catch(e){ file=null; }
  // Phone browsers with a share sheet: share the file itself. In the apps the PDF route below is better.
  if(file&&!worInApp()&&worIsPhone()&&navigator.canShare&&navigator.share){
    let ok=false; try{ ok=navigator.canShare({files:[file]}); }catch(e){ ok=false; }
    if(ok){
      navigator.share({files:[file],title:WOR_R.title}).then(()=>worFileMsg('<span style="color:var(--mint);font-weight:700">Shared '+esc(name)+'.</span>'))
        .catch(e=>{ if(e&&e.name==='AbortError') return; worDownloadFallback(name); });
      return;
    }
  }
  worDownloadFallback(name);
}
function worDownloadFallback(name){
  if(worInApp()){
    // No file saving inside the apps: open the report where the app's own button makes a PDF.
    if(worOpenWindow(false)) worFileMsg('<span class="dim">The app can\'t save the file directly. The report opened full screen instead: '+WOR_PDF_HOW+', and you can attach that PDF to an email.</span>');
    else worFileMsg('<span style="color:var(--rose)">The app can\'t save the file directly, and the report could not open full screen. Open Clubhouse IQ in your phone\'s browser to download it.</span>');
    return;
  }
  try{
    const url=URL.createObjectURL(new Blob([WOR_R.html],{type:'text/html'}));
    const a=document.createElement('a'); a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    worFileMsg('<span class="dim">Downloading '+esc(name)+'. It opens in any browser, where you can print it or save it as a PDF.</span>');
  }catch(e){ worFileMsg('<span style="color:var(--rose)">The download did not start: '+esc(e.message)+'. Try Print or save PDF instead.</span>'); }
}
async function worRecips(){
  const b=prompt('Send to Bruce goes to:',WOR.recipients.bruce); if(b===null) return;
  const a=prompt('Send to Wes and Katie goes to:',WOR.recipients.admin); if(a===null) return;
  try{ WOR.recipients=await api('/wo-report/recipients',{method:'PUT',body:{bruce:b,admin:a}}); worView(); }catch(e){ alert(e.message); }
}
// Email apps don't show SVG, so the charts go as pictures made here.
async function worChartPngs(){
  const f=$('worFrame'); if(!f||!f.contentDocument) return [];
  const svgs=[...f.contentDocument.querySelectorAll('svg.ch')], out=[];
  for(const s of svgs){
    const i=+s.getAttribute('data-i');
    try{
      const xml=new XMLSerializer().serializeToString(s);
      const img=new Image(); const url=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}));
      await new Promise((ok,no)=>{ img.onload=ok; img.onerror=no; img.src=url; });
      const c=document.createElement('canvas'); c.width=1360; c.height=340;
      const x=c.getContext('2d'); x.fillStyle='#fff'; x.fillRect(0,0,c.width,c.height); x.drawImage(img,0,0,c.width,c.height);
      URL.revokeObjectURL(url);
      out[i]=c.toDataURL('image/png').split(',').pop();
    }catch(e){ /* that chart goes without a picture */ }
  }
  for(let i=0;i<out.length;i++) if(out[i]===undefined) out[i]=null;
  return out;
}
async function worSend(which){
  const m=$('worSendMsg'), test=which==='me', to=test?'you':WOR.recipients[which], name=test?'you':which==='bruce'?'Bruce':'Wes and Katie';
  if(!WOR.email_ready){
    m.innerHTML='<span style="color:var(--rose)">Email is not set up on the server yet.</span> Download the report or save it as a PDF, then <a style="color:var(--ice)" href="mailto:'+esc(to.replace(/[^,]*<([^>]+)>/g,'$1').replace(/\s+/g,''))+'?subject='+encodeURIComponent(WOR_R.title)+'&body='+encodeURIComponent((WOR.f.summary||'')+'\n\nThe full report is attached.')+'">open an email to '+esc(name)+'</a> and attach it.';
    return;
  }
  if(!test&&!confirm('Send report #'+WOR_R.id+' to '+to+'?')) return;
  m.innerHTML='<span class="spin"></span> Sending to '+esc(name)+'…';
  try{
    const charts=await worChartPngs();
    const d=await api('/wo-reports/'+WOR_R.id+'/send',{method:'POST',body:{to:which,charts}});
    m.innerHTML='<span style="color:var(--mint);font-weight:700">'+(d.test?'Test sent to '+esc(d.sent_to)+'. Only you got it.':'Sent to '+esc(d.sent_to)+'.')+'</span>'+(d.cc?' <span class="dim">Copy to '+esc(d.cc)+'.</span>':'')+(d.left_out&&d.left_out.length?' <span class="dim">Too big for one message, so these were left out: '+esc(d.left_out.join(', '))+'.</span>':'');
  }catch(e){ m.innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'; }
}
