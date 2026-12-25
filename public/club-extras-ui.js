/* Clubhouse IQ: weather on the dashboard, manuals on equipment, and parts
   lists from diagnoses (copy, CSV, Google Sheets). Loaded after nav2.js. */
(function(){
const e2=s=>esc(s==null?'':String(s));
const canEditX=()=>ME&&!['staff','viewer'].includes(ME.role);
const tm=t=>{try{return new Date(t).toLocaleString([], {weekday:'short',hour:'numeric'});}catch(e){return ''}};

/* ================= Weather panel on the dashboard ================= */
let WX=null, WX_AT=0;
async function wxLoad(force){
  if(!force&&WX&&Date.now()-WX_AT<10*60e3) return WX;
  WX=await api('/weather'+(force?'?refresh=1':'')); WX_AT=Date.now(); return WX;
}
function wxHtml(w){
  if(w.off) return '';
  let h='<div class="eyebrow">Weather at the club'+(w.place?' · '+e2(w.place):'')+'</div>';
  if(!w.ok) return h+'<div class="dim">Forecast not loaded yet'+(w.error?': '+e2(w.error):'')+'. <a href="#" onclick="wxRefresh();return false">Try again</a></div>';
  const n=w.now;
  if(n) h+='<div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap"><div style="font-size:30px;font-weight:600">'+e2(n.temp)+'°F</div>'+
    '<div class="mid">'+e2(n.short)+(n.rh!=null?' · '+Math.round(n.rh)+'% humidity':'')+(n.wind?' · wind '+e2(n.wind):'')+'</div></div>';
  (w.warnings||[]).forEach(x=>{
    const cls=x.level==='critical'?'n-safe':x.level==='warn'?'n-warr':'n-hist';
    h+='<div class="note '+cls+'" style="margin-top:10px"><b>'+e2(x.title)+'</b>'+e2(x.detail||'')+
      ((x.steps||[]).length?'<ul style="margin:6px 0 0 18px;padding:0">'+x.steps.map(s=>'<li>'+e2(s)+'</li>').join('')+'</ul>':'')+'</div>';
  });
  (w.nws||[]).forEach(a=>{
    if(!a.instruction&&!a.description) return;
    h+='<details style="margin-top:6px"><summary class="dim" style="cursor:pointer">National Weather Service: '+e2(a.event)+'</summary><div class="mid" style="font-size:13px;margin-top:6px;white-space:pre-wrap">'+e2(a.description)+(a.instruction?'\n\n'+e2(a.instruction):'')+'</div></details>';
  });
  (w.tips||[]).forEach(t=>h+='<div class="mid" style="margin-top:8px;font-size:14px">'+e2(t)+'</div>');
  const ps=(w.periods||[]).slice(0,8);
  if(ps.length) h+='<div style="display:flex;gap:8px;overflow-x:auto;margin-top:12px;padding-bottom:4px">'+ps.map(p=>
    '<div style="flex:0 0 auto;min-width:86px;background:var(--deep);border:1px solid var(--edge);border-radius:11px;padding:8px 9px">'+
    '<div class="dim" style="font-size:12px">'+e2(p.name)+'</div><div style="font-size:18px;font-weight:600;color:'+(p.temp<=32?'var(--sky,#7cc4ff)':p.temp>=95?'var(--rose)':'inherit')+'">'+e2(p.temp)+'°</div>'+
    '<div class="dim" style="font-size:11px;line-height:1.3">'+e2(p.short)+(p.pop?' · '+p.pop+'%':'')+'</div></div>').join('')+'</div>';
  h+='<div class="dim" style="font-size:12px;margin-top:8px">National Weather Service forecast'+(w.updated?', updated '+e2(tm(w.updated)):'')+(w.stale?'. This may be out of date.':'')+' <a href="#" onclick="wxRefresh();return false">Refresh</a></div>';
  return h;
}
window.wxHtml=wxHtml;
window.wxRefresh=async function(){ const p=$('dashWx'); if(p) p.innerHTML='<div class="eyebrow">Weather at the club</div><span class="spin"></span>'; try{ const w=await wxLoad(true); if(p) p.innerHTML=wxHtml(w); }catch(e){ if(p) p.innerHTML='<div class="dim">'+e2(e.message)+'</div>'; } };
window.drawDash=(orig=>function(d){
  orig.apply(this,arguments);
  if(!ME||ME.role==='staff') return;
  wxLoad().then(w=>{
    const body=$('dashBody'); if(!body||w.off) return;
    let p=$('dashWx'); if(!p){ p=document.createElement('div'); p.className='panel'; p.id='dashWx';
      const first=body.querySelector('.panel'); if(first) first.insertAdjacentElement('afterend',p); else body.appendChild(p); }
    p.innerHTML=wxHtml(w);
  }).catch(()=>{});
})(window.drawDash);

/* ================= Manuals on the equipment record ================= */
async function loadManuals(apt){
  const p=$('manPanel'); if(!p) return;
  try{ const d=await api('/unit/'+encodeURIComponent(apt)+'/manuals'); if(!UNIT||UNIT.apt!==apt) return; p.innerHTML=manHtml(d); }
  catch(e){ p.innerHTML='<div class="eyebrow">Manuals</div><div class="dim">'+e2(e.message)+'</div>'; }
}
function manHtml(d){
  let h='<div class="eyebrow">Manuals</div>';
  const link=(t,u,sub)=>'<a href="'+e2(u)+'" target="_blank" rel="noopener noreferrer" style="display:block;padding:9px 0;border-bottom:1px solid var(--edge);text-decoration:none"><div style="color:var(--text,inherit)">'+e2(t)+'</div>'+(sub?'<div class="dim" style="font-size:12px">'+e2(sub)+'</div>':'')+'</a>';
  if(d.saved.length){
    d.saved.forEach(m=>{ h+='<div style="display:flex;gap:8px;align-items:center"><div style="flex:1;min-width:0">'+link(m.title,m.url,[m.note,m.added_by?'added by '+m.added_by:''].filter(Boolean).join(' · '))+'</div>'+
      (canEditX()?'<button class="btn-2" style="padding:4px 9px;font-size:12px" onclick="delManual('+m.id+')">Remove</button>':'')+'</div>'; });
  }
  const spec=d.library.filter(x=>x.specific), gen=d.library.filter(x=>!x.specific);
  if(spec.length){ h+='<div class="dim" style="margin-top:10px;font-size:12px">From the manufacturer for this model</div>'; spec.forEach(x=>h+=link(x.title,x.url,x.note||x.brand)); }
  if(gen.length){ h+='<div class="dim" style="margin-top:10px;font-size:12px">Manufacturer literature pages (look up by model and serial)</div>'; gen.forEach(x=>h+=link(x.title,x.url,x.brand)); }
  if(!d.saved.length&&!d.library.length) h+='<div class="dim">No manual on file. Set the manufacturer under details, or paste a link to the manual below.</div>';
  if(canEditX()) h+='<details style="margin-top:10px"><summary class="dim" style="cursor:pointer">Add a manual link</summary>'+
    '<label class="fl">Title</label><input type="text" id="manT" placeholder="York YK chiller O&M, style G">'+
    '<label class="fl">Link (https://)</label><input type="url" id="manU" placeholder="https://...">'+
    '<label class="fl">Note</label><input type="text" id="manN" placeholder="Fault codes on page 74">'+
    '<button class="btn full" style="margin-top:10px" onclick="addManual()">Save to this equipment</button><div class="dim" id="manMsg" style="margin-top:6px"></div></details>';
  return h;
}
window.addManual=async function(){
  if(!UNIT) return;
  try{ await api('/unit/'+encodeURIComponent(UNIT.apt)+'/manuals',{method:'POST',body:{title:$('manT').value.trim(),url:$('manU').value.trim(),note:$('manN').value.trim()}}); toast('Manual saved'); loadManuals(UNIT.apt); }
  catch(e){ $('manMsg').innerHTML='<span style="color:var(--rose)">'+e2(e.message)+'</span>'; }
};
window.delManual=async function(id){
  if(!confirm('Remove this manual link from the equipment?')) return;
  try{ await api('/manuals/'+id,{method:'DELETE'}); if(UNIT) loadManuals(UNIT.apt); }catch(e){ toast(e.message); }
};
window.drawRecord=(orig=>function(){
  orig.apply(this,arguments);
  const rb=$('recordBody'); if(!UNIT||!rb||$('manPanel')) return;
  const p=document.createElement('div'); p.className='panel'; p.id='manPanel';
  p.innerHTML='<div class="eyebrow">Manuals</div><span class="spin"></span>';
  const rd=$('rdPanel'); if(rd&&rd.parentNode===rb) rd.insertAdjacentElement('afterend',p); else rb.appendChild(p);
  loadManuals(UNIT.apt);
})(window.drawRecord);

/* ================= Parts list on the diagnosis ================= */
let SHEET=null;
async function sheetStatus(){ if(SHEET) return SHEET; try{ SHEET=await api('/dx-parts/status'); }catch(e){ SHEET={sheet:false}; } return SHEET; }
const CERT={likely:'Likely',maybe:'Maybe',tool:'Tool',stock:'Shop stock'};
function partsTsv(list){
  const rows=[['Part','Spec / size to match','Qty','For','How sure','Grainger search']].concat(list.map(p=>[p.part,p.spec,p.qty,p.for,CERT[p.certainty]||'',p.grainger]));
  return rows.map(r=>r.map(c=>String(c==null?'':c).replace(/[\t\n]/g,' ')).join('\t')).join('\n');
}
window.copyDxParts=function(){
  const t=partsTsv((LAST&&LAST.parts)||[]);
  navigator.clipboard.writeText(t).then(()=>toast('Copied. Paste into Google Sheets.'),()=>prompt('Copy:',t));
};
window.dlDxParts=async function(id,days){
  try{
    const r=await fetch('/api/dx-parts.csv?'+(id?'id='+id:'days='+(days||30)),{headers:TOKEN?{Authorization:'Bearer '+TOKEN}:{}});
    if(!r.ok){ const j=await r.json().catch(()=>({})); throw new Error(j.error||'Download failed'); }
    const b=await r.blob(), a=document.createElement('a');
    a.href=URL.createObjectURL(b); a.download=id?'parts-list-'+id+'.csv':'diagnosis-parts.csv'; document.body.appendChild(a); a.click();
    setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1500);
  }catch(e){ toast(e.message); }
};
window.sheetDxParts=async function(id,btn){
  if(btn){ btn.disabled=true; btn.textContent='Sending…'; }
  try{ const d=await api('/dx-parts/'+id+'/sheet',{method:'POST'}); toast('Added '+d.rows+' rows to the parts sheet'); if(btn) btn.textContent='Sent to sheet'; }
  catch(e){ toast(e.message); if(btn){ btn.disabled=false; btn.textContent='Send to Google Sheet'; } }
};
function partsTable(list){
  return '<table style="margin-top:6px"><tr><th>Part</th><th>Qty</th><th></th></tr>'+list.map(p=>
    '<tr><td><b>'+e2(p.part)+'</b>'+(p.spec?'<div class="dim" style="font-size:12px">'+e2(p.spec)+'</div>':'')+(p.for?'<div class="dim" style="font-size:12px">For: '+e2(p.for)+'</div>':'')+
    (p.certainty?'<span class="tag" style="margin-top:3px;display:inline-block">'+e2(CERT[p.certainty]||p.certainty)+'</span>':'')+'</td>'+
    '<td>'+e2(p.qty)+'</td><td><a href="'+e2(p.grainger)+'" target="_blank" rel="noopener noreferrer">Grainger</a></td></tr>').join('')+'</table>';
}
drawTriage=(orig=>function(t){
  orig.apply(this,arguments);
  const out=$('triageOut'); if(!out) return;
  const list=t.parts||[];
  if(t.manual_tip){ const n=document.createElement('div'); n.className='note n-code'; n.innerHTML='<b>Manual</b>'+e2(t.manual_tip);
    const first=out.querySelector('.panel .firstmove'); if(first) first.insertAdjacentElement('afterend',n); }
  if(!list.length) return;
  // Replace the plain truck pills with the full parts list.
  out.querySelectorAll('.eyebrow').forEach(eb=>{ if(/Bring on the truck/.test(eb.textContent)){ const pills=eb.nextElementSibling; if(pills) pills.remove(); eb.remove(); } });
  const p=document.createElement('div'); p.className='panel'; p.id='dxParts';
  p.innerHTML='<div class="eyebrow">Parts list</div><div class="dim" style="font-size:13px">Match the spec to the nameplate before buying. Grainger links open a search; nothing is ordered.</div>'+partsTable(list)+
    '<div class="acts" style="margin-top:10px"><button class="btn-2" onclick="copyDxParts()">Copy for Google Sheets</button>'+
    (t.parts_list_id?'<button class="btn-2" onclick="dlDxParts('+t.parts_list_id+')">Download CSV</button><span id="dxSheetBtn"></span>':'')+'</div>';
  const main=out.querySelector('.panel'); if(main) main.insertAdjacentElement('afterend',p); else out.appendChild(p);
  if(t.parts_list_id&&canEditX()) sheetStatus().then(s=>{ const b=$('dxSheetBtn'); if(b&&s.sheet) b.innerHTML='<button class="btn-2" onclick="sheetDxParts('+t.parts_list_id+',this)">Send to Google Sheet</button>'; });
})(drawTriage);

/* ================= Parts tab: lists from recent diagnoses ================= */
async function loadDxLists(){
  const p=$('dxLists'); if(!p) return;
  try{
    const [d,s]=await Promise.all([api('/dx-parts?days=30'),sheetStatus()]);
    let h='<div class="eyebrow">Parts from diagnoses · 30 days</div>';
    if(!d.lists.length) h+='<div class="dim">No diagnosis has named parts yet. Run a diagnosis and its parts list shows here.</div>';
    d.lists.slice(0,15).forEach(l=>{
      h+='<details style="border-bottom:1px solid var(--edge);padding:8px 0"><summary style="cursor:pointer"><b>'+e2(l.apt||'No equipment')+'</b> <span class="dim">'+e2(fmtDate(l.created_at.slice(0,10)))+' · '+l.parts.length+' part'+(l.parts.length===1?'':'s')+(l.sheet_sent_at?' · in sheet':'')+'</span>'+
        '<div class="dim" style="font-size:12px">'+e2(l.top_cause||l.report)+'</div></summary>'+partsTable(l.parts)+
        '<div class="acts" style="margin-top:8px"><button class="btn-2" onclick="dlDxParts('+l.id+')">Download CSV</button>'+
        (s.sheet&&canEditX()?'<button class="btn-2" onclick="sheetDxParts('+l.id+',this)">Send to Google Sheet</button>':'')+'</div></details>';
    });
    if(d.lists.length) h+='<div class="acts" style="margin-top:10px"><button class="btn-2" onclick="dlDxParts(0,30)">Download all as CSV</button>'+(s.sheet_url?'<a class="btn-2" href="'+e2(s.sheet_url)+'" target="_blank" rel="noopener noreferrer" style="text-decoration:none">Open parts sheet</a>':'')+'</div>';
    if(!s.sheet&&isMgr()) h+='<details style="margin-top:10px"><summary class="dim" style="cursor:pointer">Send these to a Google Sheet automatically</summary><div class="mid" style="font-size:13px;margin-top:8px;line-height:1.6">'+
      'Until this is set up, use Copy for Google Sheets on a diagnosis or Download CSV and open it in Sheets.<br>'+
      'To have a button that adds rows to one shared sheet: in Google Cloud, make a service account, turn on the Google Sheets API, and download its JSON key. Share the parts sheet with the service account email as an Editor. Then in Render add GOOGLE_SA_JSON (the whole key file), PARTS_SHEET_ID (the long id in the sheet link) and, if the tab is not named Parts, PARTS_SHEET_TAB.'+
      (s.half_set?'<br><b>One of these is set but not all, or the key file did not read.</b>':'')+'</div></details>';
    p.innerHTML=h;
  }catch(e){ p.innerHTML='<div class="eyebrow">Parts from diagnoses</div><div class="dim">'+e2(e.message)+'</div>'; }
}
window.drawParts=(orig=>function(){
  orig.apply(this,arguments);
  if(!ME||ME.role==='staff') return;
  const b=$('partsBody'); if(!b) return;
  const p=document.createElement('div'); p.className='panel'; p.id='dxLists'; p.style.marginTop='12px';
  p.innerHTML='<div class="eyebrow">Parts from diagnoses</div><span class="spin"></span>'; b.appendChild(p); loadDxLists();
})(window.drawParts);
})();
