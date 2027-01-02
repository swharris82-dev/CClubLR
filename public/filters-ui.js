/* Filters screen: every unit that takes a filter, what size, when it is due,
   and one big button to log a change. Server side lives in filters.js.
   Loaded before nav2.js so the screen shows up in the menu and on Today. */
let FLT=null, FLTVIEW='due';
try { QUEUEABLE.push(/^\/filters\/\d+\/done$/); } catch (e) {}

(function fltSetup(){
  const s=document.createElement('style');
  s.textContent='.flt{display:flex;gap:12px;align-items:center;padding:12px 0;border-top:1px solid var(--edge)}.flt:first-child{border-top:0}'+
    '.flt .main{flex:1;min-width:0;cursor:pointer}.flt .tg{font-weight:700;font-size:16px}.flt .sv{font-size:13px;color:var(--dim);margin-left:4px}'+
    '.flt .sz{font-size:17px;font-weight:700;margin:3px 0 2px;letter-spacing:.2px}.flt .sz.unk{color:var(--sulfur);font-size:14px}'+
    '.flt .m{font-size:12.5px;color:var(--dim)}.flt .go{flex:0 0 auto;min-width:92px;padding:13px 10px;font-size:15px;font-weight:700;border-radius:12px;border:0;background:var(--mint);color:#fff}'+
    '.fst{font-size:11px;font-weight:700;padding:3px 8px;border-radius:20px;white-space:nowrap;margin-left:6px;vertical-align:2px}'+
    '.fst.ok{background:#E4F3EC;color:var(--mint)}.fst.soon{background:#FBF1DC;color:#A36A00}.fst.late,.fst.never{background:#FBEBE9;color:var(--rose)}'+
    '.fltk{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.fltk>div{border:1.5px solid var(--edge);border-radius:12px;padding:10px;text-align:center;cursor:pointer}'+
    '.fltk b{font-size:26px;display:block}.fltk span{font-size:12px;color:var(--dim)}.fltk .on{border-color:var(--ice)}'+
    '.fltneed{display:flex;flex-wrap:wrap;gap:6px}.fltneed span{background:var(--raised);border-radius:8px;padding:6px 10px;font-weight:700;font-size:14px}'+
    '.fltrow{display:flex;gap:8px;align-items:center;margin-bottom:8px}.fltrow input{margin:0}.fltrow .q{width:70px;flex:0 0 70px}';
  document.head.appendChild(s);
  // the screen
  ALLTABS.push('filters');
  TITLES.filters='Filters';
  ['admin','manager','tech','viewer'].forEach(r=>{ if(ROLE_TABS[r]&&!ROLE_TABS[r].includes('filters')) ROLE_TABS[r].push('filters'); });
  const pane=document.createElement('div'); pane.id='tab-filters'; pane.className='hide'; pane.innerHTML='<div id="fltBody"></div>';
  $('tab-work').parentNode.insertBefore(pane,$('tab-work'));
  showTab=(orig=>function(name){ orig.apply(this,arguments); if(TAB==='filters') loadFilters(); })(showTab);
})();

const FLT_STATE={ok:'OK',soon:'Due soon',late:'Overdue'};
const fltSize=u=>u.wash?'Wash screens':(u.filters.length?u.filters.map(f=>f.qty+' × '+f.size).join(' + '):'Size not known');

async function loadFilters(){
  const b=$('fltBody');
  if(!FLT) b.innerHTML='<div class="panel"><span class="spin"></span><span class="dim">Loading filters</span></div>';
  try{ FLT=await api('/filters'); drawFilters(); }
  catch(e){ b.innerHTML='<div class="panel"><div class="note n-safe"><b>Failed</b>'+esc(e.message)+'</div></div>'; }
}

function drawFilters(){
  const d=FLT, c=d.counts, due=c.late+c.never+c.soon;
  const tile=(k,n,l,s,bad)=>kpi(n,l,s,(bad?'bad ':'')+(FLTVIEW===k?'sel':''),"FLTVIEW='"+k+"';drawFilters()");
  let h='<div class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">'+tile('due',c.late+c.soon,'Due in 2 weeks',c.late?c.late+' overdue':'',c.late)+tile('ok',c.ok,'Current','')+tile('all',d.units.length,'All units','')+'</div>';
  if(d.need.length||c.unsized) h+='<div class="panel">'+(d.need.length?'<div class="eyebrow">Filters to have on hand</div><div class="dim" style="font-size:13.5px;margin:-4px 0 12px">For changes due in the next 30 days</div><div class="fltneed">'+
    d.need.map(n=>'<span data-noi18n><b>'+n.qty+'</b>'+esc(n.size)+'</span>').join('')+'</div>':'')+
    (c.unsized?'<div class="dim" style="font-size:13.5px;margin-top:12px">'+c.unsized+' unit'+(c.unsized===1?'':'s')+' still need the size checked. Tap a unit to fill it in.</div>':'')+'</div>';

  let L=d.units;
  if(FLTVIEW==='due') L=L.filter(u=>u.state==='late'||u.state==='soon');
  if(FLTVIEW==='ok') L=L.filter(u=>u.state==='ok');
  const byB={}; L.forEach(u=>{ (byB[u.building||'No building']=byB[u.building||'No building']||[]).push(u); });
  const blds=Object.keys(byB).sort();
  if(!L.length) h+='<div class="panel"><div class="dim">'+(FLTVIEW==='all'?'No units with a filter PM yet.':'Nothing due. Every filter is current.')+'</div></div>';
  blds.forEach(bn=>{ h+='<div class="panel"><div class="eyebrow">'+esc(bn)+' <span class="dim">('+byB[bn].length+')</span></div>'+byB[bn].map(fltRow).join('')+'</div>'; });
  $('fltBody').innerHTML=h;
}

function fltRow(u){
  const od=u.days<0;
  const when=od?(-u.days)+' day'+(u.days===-1?'':'s')+' overdue':u.days===0?'Due today':'Due '+fmtDate(u.next_due);
  return '<div class="flt">'+LK.tile('fan',u.state==='ok'?'ok':od?'late':u.state==='soon'?'soon':'late')+'<div class="main" onclick="fltEdit('+u.unit_id+')">'+
    '<div><span class="tg" data-noi18n>'+esc(u.tag)+'</span>'+(u.serves?' <span class="sv">'+esc(u.serves)+'</span>':'')+'</div>'+
    '<div class="sz'+(u.filters.length||u.wash?'':' unk')+'"'+(u.filters.length?' data-noi18n':'')+'>'+esc(fltSize(u))+(u.filters.length&&!u.confirmed&&!u.wash?' <span class="dim" style="font-size:13px;font-weight:600">verify</span>':'')+'</div>'+
    '<div class="m"><span class="'+(od?'bad':'')+'">'+esc(when)+'</span> · <span>'+(u.last_done?'last '+esc(fmtDate(u.last_done)):'never logged')+'</span></div>'+(u.location?'<div class="m" data-noi18n>'+esc(u.location)+'</div>':'')+'</div>'+
    (canWork()?'<button class="go" onclick="fltDone('+u.unit_id+')">'+LK.icon('okmark')+'<span>'+(u.wash?'Washed':'Changed')+'</span></button>':'')+'</div>';
}

function fltDone(id){
  const u=FLT.units.find(x=>x.unit_id===id); if(!u) return;
  const ahu=/air handling/i.test(u.type);
  sheet((u.wash?'Washed filters':'Filters changed')+' today', u.tag,
    '<div style="font-size:17px;font-weight:700;margin-bottom:4px" data-noi18n>'+esc(fltSize(u))+'</div>'+
    (u.filters.length||u.wash?'':'<div class="dim" style="font-size:13px">No size on file. Tap the unit afterward to add it.</div>')+
    (ahu?'<label style="display:flex;gap:10px;align-items:center;margin-top:14px;font-size:15px"><input type="checkbox" id="fltCtr" style="width:22px;height:22px;margin:0"> Reset the BAS filter runtime counter</label>':'')+
    F('Note (optional)',inp('fltNote','','Dirty, wrong size in rack, coil needs cleaning...'))+
    '<div class="acts" style="margin-top:16px"><button class="btn btn-good" style="flex:1;padding:15px;font-size:16px" onclick="fltSave('+id+',this)">Log it</button></div>'+errBox('fltErr'));
}
async function fltSave(id,btn){
  btn.disabled=true;
  try{ FLT=await api('/filters/'+id+'/done',{method:'POST',body:{note:val('fltNote'),counter_reset:!!($('fltCtr')&&$('fltCtr').checked)}});
    closeSheet(); drawFilters(); toast('Logged. Next due moved out.'); }
  catch(e){ btn.disabled=false; showErr('fltErr',e); if(/saved on this phone/i.test(e.message)){ closeSheet(); toast('Saved offline'); } }
}

function fltEdit(id){
  const u=FLT.units.find(x=>x.unit_id===id); if(!u) return;
  const rows=(u.filters.length?u.filters:[{size:'',qty:''}]).concat([{size:'',qty:''}]);
  const wr=canWork();
  sheet(u.tag, (u.serves||u.building||''),
    (u.model?'<div class="dim" style="font-size:13px;margin-bottom:6px">'+esc(u.model)+'</div>':'')+
    (u.location?'<div class="dim" style="font-size:13px;margin-bottom:6px">Where: '+esc(u.location)+'</div>':'')+
    '<label class="fl">Filter size and count</label><div id="fltRows">'+rows.map((r,i)=>'<div class="fltrow">'+
      '<input class="fsz" value="'+esc(r.size)+'" placeholder="16x24x2" inputmode="decimal"'+(wr?'':' disabled')+'>'+
      '<input class="q fq" type="number" min="1" value="'+esc(r.qty)+'" placeholder="Qty"'+(wr?'':' disabled')+'></div>').join('')+'</div>'+
    (wr?'<div class="dim" style="font-size:13px">Leave a row blank to drop it.</div>':'')+
    '<label style="display:flex;gap:10px;align-items:center;margin-top:14px;font-size:15px"><input type="checkbox" id="fltOk" style="width:22px;height:22px;margin:0"'+(u.confirmed?' checked':'')+(wr?'':' disabled')+'> Size checked at the unit</label>'+
    '<label style="display:flex;gap:10px;align-items:center;margin-top:10px;font-size:15px"><input type="checkbox" id="fltWash" style="width:22px;height:22px;margin:0"'+(u.wash?' checked':'')+(wr?'':' disabled')+'> Washable (no filters to buy)</label>'+
    F('Change every (days)',inp('fltEvery',u.every,'90','number',wr?'':' disabled'))+
    F('Notes',inp('fltNote2',u.note,'',null,wr?'':' disabled'))+
    '<div class="dim" style="font-size:13px;margin-top:10px">'+(u.last_done?'Last changed '+esc(fmtDate(u.last_done))+'. ':'No change logged yet. ')+'Next due '+esc(fmtDate(u.next_due))+'.</div>'+
    (wr?'<div class="acts" style="margin-top:16px"><button class="btn" style="flex:1" onclick="fltPut('+id+',this)">Save</button>'+
      '<button class="btn-2" onclick="fltRecord('+id+')">Equipment record</button></div>':'')+errBox('fltErr2'));
}
function fltRecord(id){ const u=FLT.units.find(x=>x.unit_id===id); if(!u) return; closeSheet(); $('aptIn').value=u.tag; showTab('record'); openUnit(); }
async function fltPut(id,btn){
  const filters=[...document.querySelectorAll('#fltRows .fltrow')].map(r=>({size:r.querySelector('.fsz').value.trim(),qty:r.querySelector('.fq').value.trim()})).filter(x=>x.size);
  const bad=filters.find(x=>!/^\s*\d+(\.\d+)?\s*[x×]\s*\d+(\.\d+)?\s*[x×]\s*\d+(\.\d+)?\s*$/i.test(x.size));
  if(bad) return showErr('fltErr2','Write sizes like 16x24x2 ('+bad.size+')');
  btn.disabled=true;
  try{ FLT=await api('/filters/'+id,{method:'PUT',body:{filters,confirmed:val('fltOk'),wash:val('fltWash'),every:val('fltEvery'),note:val('fltNote2')}});
    closeSheet(); drawFilters(); toast('Saved'); }
  catch(e){ btn.disabled=false; showErr('fltErr2',e); }
}
