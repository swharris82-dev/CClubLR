/* Life safety program screens: overview, devices, contractor inspections,
   and the report builder. Server side lives in lifesafety.js. */
let LS=null, LSVIEW='overview', LSKIND='', LSQ='', LSCHK=null;
try { QUEUEABLE.push(/^\/ls\/devices\/\d+\/check$/, /^\/ls\/items\/\d+\/done$/); } catch (e) {}

(function lsStyle(){
  const s=document.createElement('style');
  s.textContent='#lsBody{columns:auto}'+
    '.ls-hero{display:grid;gap:18px;border-radius:20px;color:var(--night-text);padding:22px 20px;margin-bottom:14px;background:radial-gradient(130% 160% at 100% 0%,#28558E 0%,#183762 45%,#0E1F3D 100%);box-shadow:var(--e2)}'+
    '.ls-top{display:flex;align-items:center;gap:18px}.ls-top .gauge{flex:none;margin:-4px 0 -6px -4px}'+
    '.ls-top h2{font-family:var(--serif);font-size:25px;line-height:1.14;letter-spacing:-.4px;margin:0 0 7px;text-wrap:balance}.ls-top p{margin:0;font-size:15px;line-height:1.42;color:#D5E0EF}'+
    '.ls-mt{display:grid;gap:14px}.ls-mt div>span:first-child{display:flex;justify-content:space-between;gap:10px;font-size:14px;color:var(--night-mid);margin-bottom:7px}.ls-mt b{color:#fff;font-size:15px}.ls-hero .mtr{background:rgba(255,255,255,.14)}.ls-hero .mtr i.ok{background:var(--night-ok)}.ls-hero .mtr i.soon{background:var(--night-soon)}.ls-hero .mtr i.late{background:var(--night-late)}'+
    '.ls-go{display:grid;grid-template-columns:1fr 1fr;gap:9px}.ls-go button{min-height:48px;padding:0 12px}.ls-go .btn-hero{grid-column:1/-1}.ls-go .ic{margin-right:8px}'+
    '.ls-ct{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:14px}'+
    '.ls-ct button{display:flex;flex-direction:column;align-items:flex-start;text-align:left;background:#fff;border:1px solid rgba(16,34,63,.07);border-radius:var(--r);box-shadow:var(--e1);padding:13px 12px 14px;color:var(--text);transition:box-shadow var(--med)}.ls-ct button:hover{box-shadow:var(--e2)}'+
    '.ls-ct .ic{width:24px;height:24px;color:var(--ok)}.ls-ct b{font-size:34px;line-height:1;letter-spacing:-1px;margin:11px 0 6px}.ls-ct span{font-size:14px;font-weight:600;line-height:1.25}.ls-ct small{font-size:13px;font-weight:500;color:var(--dim);margin-top:3px;line-height:1.3}'+
    '.ls-ct .bad{background:#FFF1EF;border-color:#EFBFB9}.ls-ct .bad b,.ls-ct .bad .ic{color:var(--late)}.ls-ct .bad span{color:#7E1B15}.ls-ct .bad small{color:#8D4A45}'+
    '.ls-hd{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:4px}.ls-hd .n{font-size:14px;color:var(--dim);white-space:nowrap}'+
    '.ls-row{display:flex;gap:13px;align-items:flex-start;width:100%;text-align:left;background:none;border-radius:0;color:var(--text);font-weight:500;padding:14px 0;border-top:1px solid #E6EAF0;cursor:pointer}.ls-hd+.ls-row,.ls-b+.ls-row,.ls-row:first-child{border-top:0}.ls-row:active{transform:none}'+
    '.ls-row:hover .ls-t{color:#2460A8}.ls-x{flex:1;min-width:0}.ls-h{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.ls-t{font-size:15.5px;font-weight:700;line-height:1.3;padding-top:1px;overflow-wrap:anywhere}'+
    '.ls-l{font-size:14px;line-height:1.4;color:var(--mid);margin-top:3px}.ls-d{font-size:13px;line-height:1.4;color:var(--dim);margin-top:2px}.ls-l.bad,.ls-d.bad,.ls-bad{color:var(--late);font-weight:600}'+
    '.ls-b{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:700;color:var(--ice);margin:16px 0 0;padding-bottom:8px;border-bottom:1px solid var(--edge)}.ls-b .ic{color:var(--ice-dim)}.ls-b span{margin-left:auto;font-weight:600;font-size:14px;color:var(--dim)}.ls-hd+.ls-b{margin-top:10px}'+
    '.ls-clear{display:flex;align-items:center;gap:12px;background:var(--ok-bg);color:var(--ok);border-radius:12px;padding:13px 15px;font-weight:600;margin-top:10px}.ls-clear .ic{width:24px;height:24px}'+
    '.ls-wk{display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:3px;margin:12px 0 2px}.ls-wk i{height:30px;border-radius:6px;background:var(--deep);display:flex;align-items:center;justify-content:center;font-style:normal;font-size:13px;font-weight:700;color:#fff}.ls-wk i.a{background:var(--c1)}.ls-wk i.s{background:var(--soon-line);color:#2B1700}.ls-wk i.l{background:var(--late-line)}'+
    '.ls-wm{display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:3px;font-size:12.5px;color:var(--dim);margin-bottom:6px;min-height:18px}.ls-wm span{white-space:nowrap}'+
    '.ls-lf{flex:none;width:48px;text-align:center;border-radius:11px;overflow:hidden;background:var(--deep);border:1px solid var(--edge)}.ls-lf small{display:block;font-size:13px;font-weight:700;line-height:18px;background:var(--ice);color:#fff}.ls-lf b{display:block;font-size:19px;line-height:28px}.ls-lf.soon small{background:#A35A00}.ls-lf.late small{background:var(--late)}'+
    '.ls-k{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:10px}.ls-k button{display:block;text-align:left;background:var(--deep);border:1px solid transparent;border-radius:14px;padding:13px;color:var(--text);transition:background var(--fast),border-color var(--fast)}.ls-k button:hover{background:#fff;border-color:var(--edge-lit)}'+
    '.ls-k .r{display:flex;align-items:center;gap:11px}.ls-k .ic-t{background:#fff;color:var(--ice);box-shadow:var(--e1)}.ls-k .r b{font-size:27px;line-height:1;letter-spacing:-.6px}.ls-k .nm{font-size:14px;font-weight:600;line-height:1.28;margin:10px 0 9px;min-height:2.56em}.ls-k .s{font-size:13px;font-weight:500;color:var(--dim);margin-top:8px;line-height:1.35}'+
    '.ls-find{position:relative}.ls-find .ic{position:absolute;left:14px;top:50%;margin-top:-10px;width:20px;height:20px;color:var(--dim)}.ls-find input{padding-left:43px;min-height:48px}'+
    '.ls-ty{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;margin:12px -18px 0;padding:2px 18px 4px}.ls-ty::-webkit-scrollbar{display:none}.ls-ty button{flex:0 0 96px;display:flex;flex-direction:column;align-items:center;gap:5px;padding:11px 6px 10px;border-radius:13px;background:var(--deep);border:1px solid transparent;color:var(--mid);font-size:13px;line-height:1.2;text-align:center}.ls-ty .ic{width:25px;height:25px;color:var(--ice)}.ls-ty b{font-size:14px;color:var(--text)}.ls-ty .on{background:var(--ice);color:#DCE6F4}.ls-ty .on .ic{color:var(--brass-lit)}.ls-ty .on b{color:#fff}'+
    '.ls-st{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.ls-st .chip{min-height:40px;display:inline-flex;align-items:center}'+
    '.ls-iv{margin-top:11px}.ls-iv .e{display:flex;justify-content:space-between;gap:12px;font-size:13px;color:var(--dim);margin-top:6px}.ls-iv .e .ls-bad{font-weight:700}'+
    '.ls-it{display:grid;gap:12px}.ls-it .panel{margin:0;cursor:pointer;transition:box-shadow var(--med)}.ls-it .panel:hover{box-shadow:var(--e2)}.ls-it .ls-row{padding:0;border:0}.ls-it .btn-2{padding:10px 16px;font-size:14px}.ls-it .f{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:12px;font-size:13.5px;color:var(--dim)}'+
    '.ls-rp{display:grid;gap:9px;margin-top:10px}.ls-rp button{display:flex;gap:13px;align-items:center;text-align:left;background:var(--deep);border:1px solid transparent;border-radius:14px;padding:13px;color:var(--text)}.ls-rp button:hover{background:#fff;border-color:var(--edge-lit)}.ls-rp b{display:block;font-size:15.5px}.ls-rp small{display:block;font-size:13.5px;font-weight:500;line-height:1.4;color:var(--mid);margin-top:2px}.ls-rp .ic-t{background:#fff;box-shadow:var(--e1)}.ls-rp>button>.ic{margin-left:auto;color:var(--dim)}'+
    '.lsopt{display:flex;flex-wrap:wrap;gap:8px}.lsopt label{display:flex;gap:8px;align-items:center;min-height:42px;border:1px solid #CFD7E2;border-radius:11px;padding:6px 13px;font-size:14px;cursor:pointer}.lsopt label:has(:checked){background:var(--navy-tint);border-color:#9DB6D8;color:var(--ice);font-weight:600}.lsopt input{width:18px;height:18px;margin:0}'+
    '.ls-sec{border-top:1px solid var(--edge);margin-top:20px;padding-top:4px}'+
    '.lsck{border-top:1px solid #E6EAF0;padding:16px 0}.lsck:first-child{border-top:0;padding-top:2px}.lsck:last-child{padding-bottom:2px}.lsck .lb{font-size:15.5px;font-weight:600;line-height:1.35;margin-bottom:10px}.lsck .lb span{font-weight:500}'+
    '.lsck .seg{gap:9px}.lsck .seg div{display:flex;align-items:center;justify-content:center;gap:8px;min-height:50px;padding:0 8px;font-size:15.5px;font-weight:700;background:#fff;border:1px solid #C3CCD8;color:var(--mid)}.lsck .seg .ic{width:20px;height:20px}.lsck .seg div.y{background:var(--ok);border-color:var(--ok);color:#fff}.lsck .seg div.n{background:var(--late);border-color:var(--late);color:#fff}'+
    '.lsck input{font-size:20px;font-weight:700}.ls-ban{display:flex;gap:14px;align-items:center}.ls-ban .ic-t{width:54px;height:54px;border-radius:15px}.ls-ban .ic-t .ic{width:29px;height:29px}.ls-ban b{display:block;font-size:17px;line-height:1.3}.ls-ban span.w{color:var(--mid);font-size:14.5px}.ls-ban .st{margin-top:8px}'+
    '.ls-sp{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:9px;margin-top:16px}.ls-sp div{background:var(--deep);border-radius:11px;padding:11px 13px;font-weight:600;font-size:15px;line-height:1.35;overflow-wrap:anywhere}.ls-sp small{display:block;font-size:13px;font-weight:500;color:var(--dim);margin-bottom:2px}'+
    '.ls-hist{margin-top:6px}.ls-hist>div{display:flex;gap:12px;padding:12px 0;border-top:1px solid #E6EAF0}.ls-hist>div:first-child{border-top:0}.ls-hist>div>.ic{width:22px;height:22px;margin-top:1px;color:var(--ok)}.ls-hist .f>.ic{color:var(--late)}.ls-hist .ls-h{font-size:15px;font-weight:600}.ls-hist .ls-h>span:last-child{font-size:14px;font-weight:500;color:var(--dim);white-space:nowrap}'+
    '@media(max-width:430px){.ls-top{gap:14px}.ls-top .gauge{width:118px;height:110px}.ls-top h2{font-size:22px}.ls-ct small{display:none}}'+
    '@media(min-width:760px){.ls-hero{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:20px 44px;padding:26px 30px;align-items:center}.ls-top h2{font-size:31px}.ls-top p{font-size:16px}.ls-top{gap:26px}.ls-go{grid-column:1/-1;grid-template-columns:repeat(3,auto);justify-content:start}.ls-go .btn-hero{grid-column:auto}.ls-go button{padding:0 20px}.ls-ct{gap:14px}.ls-ct button{flex-direction:row;flex-wrap:wrap;align-items:center;padding:18px 20px;gap:2px 14px}.ls-ct .ic{width:30px;height:30px}.ls-ct b{font-size:40px;margin:0}.ls-ct .w{flex:1 1 120px}.ls-ct .w span{font-size:15px;display:block}.ls-ct small{display:block}.ls-it{grid-template-columns:1fr 1fr;gap:14px}.ls-wide{max-width:560px}.ls-rp{grid-template-columns:1fr 1fr}}'+
    '@media(min-width:1100px){.ls-2{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:14px;align-items:start}.ls-k .nm{min-height:0}}';
  document.head.appendChild(s);
})();

const LS_STATE={ok:'Current',soon:'Due soon',late:'Overdue',never:'Never checked',failed:'Out of service'};
const LS_RANK={failed:0,never:1,late:2,soon:3,ok:4};
const lsTag=s=>LK.status(s,LS_STATE[s]);
const lsOver=n=>n+' day'+(n===1?'':'s')+' overdue';

async function loadLs(){
  const b=$('lsBody');
  if(!LS) b.innerHTML='<div class="panel"><span class="spin"></span><span class="dim">Loading life safety</span></div>';
  try{ LS=await api('/ls'); drawLs(); }
  catch(e){ b.innerHTML='<div class="panel"><div class="note n-safe"><b>Failed</b>'+esc(e.message)+'</div></div>'; }
}
function drawLs(){
  const nav=[['overview','Overview'],['devices','Devices'],['inspections','Inspections'],['reports','Reports']];
  let h='<div class="subnav ls-wide" id="lsNav">'+nav.map(([k,l])=>'<div class="'+(LSVIEW===k?'on':'')+'" onclick="LSVIEW=\''+k+'\';drawLs();window.scrollTo(0,0)">'+l+'</div>').join('')+'</div>';
  if(LSVIEW==='devices') h+=lsDevicesHtml();
  else if(LSVIEW==='inspections') h+=lsItemsHtml();
  else if(LSVIEW==='reports') h+=lsReportHtml();
  else h+=lsOverviewHtml();
  $('lsBody').innerHTML=h;
  if(LSVIEW==='reports') lsPreset(true);
}

/* ---------------- overview ---------------- */
function lsSay(s,late,gone){
  const a=[];
  if(gone) a.push(gone+(gone===1?' part has expired':' parts have expired'));
  if(s.failed) a.push(s.failed+(s.failed===1?' device is out of service':' devices are out of service'));
  if(late) a.push(late+(late===1?' inspection is past due':' inspections are past due'));
  if(s.due_now) a.push(s.due_now+(s.due_now===1?' check is due':' checks are due'));
  if(!a.length) return '<span>Every device and inspection is current.</span>';
  const w=x=>'<span>'+x+'</span>';
  return a.length>1?a.slice(0,-1).map(w).join(', ')+' <span>and</span> '+w(a[a.length-1])+'.':w(a[0])+'.';
}
function lsOverviewHtml(){
  const s=LS, wr=canWork();
  const lateItems=s.items.filter(i=>i.state==='late'||i.state==='never').sort((a,b)=>LS_RANK[a.state]-LS_RANK[b.state]||(a.days||0)-(b.days||0));
  const gone=s.expiring.filter(e=>e.days<0).sort((a,b)=>a.days-b.days);
  const mt=(l,p)=>'<div><span><span>'+l+'</span><b>'+p+'%</b></span>'+LK.meter(p)+'</div>';
  let h='<section class="ls-hero"><div class="ls-top">'+LK.gauge(s.score,{size:146})+'<div><h2>Fire marshal readiness</h2><p>'+lsSay(s,lateItems.length,gone.length)+'</p></div></div>'+
    '<div class="ls-mt">'+mt('Device checks current',s.device_pct)+mt('Contractor inspections current',s.item_pct)+'</div>'+
    '<div class="ls-go">'+(wr?'<button class="btn-hero" onclick="scanTag()">'+LK.icon('scan')+'Scan a tag</button>':'')+
    '<button class="btn-ghost" onclick="lsQuick(\'binder\')">'+LK.icon('binder')+'Print binder</button>'+(wr?'<button class="btn-ghost" onclick="lsPrintTags()">'+LK.icon('qr')+'Print QR tags</button>':'')+'</div></section>';
  const ct=(n,l,sub,ic,js)=>'<button class="'+(n?'bad':'')+'" onclick="'+js+'">'+LK.icon(n?ic:'check')+'<b>'+n+'</b><div class="w"><span>'+l+'</span><small>'+sub+'</small></div></button>';
  h+='<div class="ls-ct">'+ct(s.failed,'Out of service','failed a check','stop',"LSVIEW='devices';LSKIND='';LSQ='failed';drawLs();window.scrollTo(0,0)")+
    ct(s.due_now,'Checks due now',s.devices.length+' devices','alert',"LSVIEW='devices';LSKIND='';LSQ='due';drawLs();window.scrollTo(0,0)")+
    ct(lateItems.length,'Inspections past due',s.items.length+' tracked','calendar',"LSVIEW='inspections';drawLs();window.scrollTo(0,0)")+'</div>';
  // Out of service devices and late contractor inspections, worst first
  const bad=s.devices.filter(d=>d.failed), nAct=bad.length+lateItems.length+gone.length;
  let L='<div class="panel"><div class="ls-hd"><div class="eyebrow">Needs action now</div>'+(nAct?'<span class="n">'+nAct+'</span>':'')+'</div>'+
    bad.map(lsRow).join('')+gone.map(lsGoneRow).join('')+lateItems.map(lsItemRow).join('')+
    (nAct?'':'<div class="ls-clear">'+LK.icon('check')+'<span>Nothing is out of service or past due.</span></div>')+'</div>';
  // The walk: every check that is due, by building
  const due=s.devices.filter(d=>d.due_now&&!d.failed), byB={}; due.forEach(d=>{ (byB[d.building||'No building']=byB[d.building||'No building']||[]).push(d); });
  L+='<div class="panel"><div class="ls-hd"><div class="eyebrow">Walk: due now</div>'+(due.length?'<span class="n">'+due.length+'</span>':'')+'</div>'+
    (due.length?Object.keys(byB).sort().map(b=>lsBld(b,byB[b].length)+byB[b].map(lsRow).join('')).join(''):
      '<div class="ls-clear">'+LK.icon('check')+'<span>Every device check is current.</span></div>')+'</div>';
  let R=lsAheadHtml()+'<div class="panel"><div class="eyebrow">By type</div><div class="ls-k">'+s.by_kind.map(k=>{
    const m={ok:0,soon:0,late:0}; s.devices.forEach(d=>{ if(d.kind===k.kind) m[d.state==='ok'||d.state==='soon'?d.state:'late']++; });
    return '<button onclick="LSVIEW=\'devices\';LSKIND=\''+k.kind+'\';LSQ=\'\';drawLs();window.scrollTo(0,0)"><div class="r">'+LK.tile(LK.has(k.kind)?k.kind:'shield')+'<b>'+k.count+'</b></div><div class="nm">'+esc(k.label)+'</div>'+LK.mix(m)+'<div class="s">'+
      (k.failed?'<span class="ls-bad">'+k.failed+' out of service</span>'+(k.due?' · ':''):'')+(k.due?k.due+' due':k.failed?'':k.count?'all current':'none added')+'</div></button>'; }).join('')+'</div>'+
    (wr?'<button class="btn-2 full" style="margin-top:12px" onclick="lsDeviceForm()">'+LK.icon('plus')+'Add devices</button>':'')+'</div>';
  return h+'<div class="ls-2"><div>'+L+'</div><div>'+R+'</div></div>';
}
/* Parts that expire and contractor inspections, over the next 13 weeks. */
function lsAheadHtml(){
  const s=LS, day=86400000, t0=new Date(s.today+'T12:00:00Z'), W=Array.from({length:13},()=>[]);
  const ev=s.expiring.filter(e=>e.days>=0).map(e=>({x:1,days:e.days,date:e.date,t:e.label,l:'<span class="mono">'+esc(e.tag)+'</span> · '+esc(e.kind_label),js:'lsDevice('+e.device_id+')'}))
    .concat(s.items.filter(i=>i.days!=null&&i.days>=0&&i.days<91).map(i=>({days:i.days,date:i.next_due,t:i.title,l:'Contractor inspection'+(i.vendor_name?' · '+esc(i.vendor_name):''),js:'lsItemSheet('+i.id+')'})))
    .filter(e=>e.days<91).sort((a,b)=>a.days-b.days);
  const tone=e=>e.days<=14&&e.x?'late':e.days<=45?'soon':'';
  ev.forEach(e=>W[Math.max(0,Math.min(12,Math.floor(e.days/7)))].push(e));
  let last=''; const mon=W.map((w,i)=>{ const d=new Date(+t0+i*7*day), m=MON[d.getUTCMonth()]; const o=m!==last?m:''; last=m; return '<span>'+(i===0||o?m:'')+'</span>'; }).join('');
  return '<div class="panel"><div class="ls-hd"><div class="eyebrow">Next 90 days</div><span class="n">'+ev.length+'</span></div>'+
    (ev.length?'<div class="ls-wk" aria-hidden="true">'+W.map(w=>{ const k=w.length?(w.some(e=>tone(e)==='late')?'late':tone(w[0])):''; return '<i class="'+(w.length?(k==='late'?'l':k==='soon'?'s':'a'):'')+'">'+(w.length||'')+'</i>'; }).join('')+'</div><div class="ls-wm" aria-hidden="true">'+mon+'</div>'+
      ev.map(e=>{ const p=String(e.date).split('-'); return '<button class="ls-row" onclick="'+e.js+'"><span class="ls-lf '+tone(e)+'"><small>'+MON[+p[1]-1]+'</small><b>'+(+p[2])+'</b></span><div class="ls-x"><div class="ls-t">'+esc(e.t)+'</div><div class="ls-l">'+e.l+'</div><div class="ls-d">'+(e.days===0?'Today':'in '+e.days+' day'+(e.days===1?'':'s'))+'</div></div></button>'; }).join(''):
      '<div class="ls-clear">'+LK.icon('check')+'<span>Nothing expires or comes due in the next 90 days.</span></div>')+'</div>';
}
const lsBld=(b,n)=>'<div class="ls-b">'+LK.icon('building')+esc(b)+'<span>'+n+'</span></div>';
function lsRow(d){
  const f=d.failed&&d.checks.find(c=>c.last_result==='fail'), nx=d.checks.filter(c=>c.state!=='ok'&&c.state!=='soon'), up=d.checks.filter(c=>c.next_due).sort((a,b)=>a.days-b.days)[0];
  const line=f?'<div class="ls-d bad">Failed: '+esc(f.label)+', '+esc(fmtDate(f.last_on))+(f.wo_id?' · WO #'+f.wo_id:'')+'</div>':
    nx.length?nx.map(c=>'<div class="ls-d bad">'+esc(c.label)+', '+(c.last_on?lsOver(-c.days):'never done')+'</div>').join(''):
    up?'<div class="ls-d">'+esc(up.label)+', due '+esc(fmtDate(up.next_due))+'</div>':'';
  return '<button class="ls-row" onclick="lsDevice('+d.id+')">'+LK.tile(LK.has(d.kind)?d.kind:'shield',d.state==='ok'?'':d.state)+'<div class="ls-x"><div class="ls-h"><span class="ls-t mono">'+esc(d.tag)+'</span>'+lsTag(d.state)+'</div>'+
    '<div class="ls-l">'+esc([d.kind_label,d.location||d.building].filter(Boolean).join(' · '))+'</div>'+line+'</div></button>';
}
/* A part or certificate past its date. */
function lsGoneRow(e){
  const d=LS.devices.find(x=>x.id===e.device_id)||{};
  return '<button class="ls-row" onclick="lsDevice('+e.device_id+')">'+LK.tile(LK.has(d.kind)?d.kind:'shield','late')+'<div class="ls-x"><div class="ls-h"><span class="ls-t mono">'+esc(e.tag)+'</span>'+LK.status('late','Expired')+'</div>'+
    '<div class="ls-l">'+esc([e.kind_label,d.location||d.building].filter(Boolean).join(' · '))+'</div><div class="ls-d bad">'+esc(e.label)+' '+esc(fmtDate(e.date))+', '+(-e.days)+' days ago</div></div></button>';
}
function lsItemRow(i){
  return '<button class="ls-row" onclick="lsItemSheet('+i.id+')">'+LK.tile(LK.has(i.ls_kind)?i.ls_kind:'certificate',i.state==='ok'?'':i.state)+'<div class="ls-x"><div class="ls-h"><span class="ls-t">'+esc(i.title)+'</span>'+LK.status(i.state,i.state==='never'?'No record':LS_STATE[i.state])+'</div>'+
    '<div class="ls-l">Contractor inspection'+(i.vendor_name?' · '+esc(i.vendor_name):'')+'</div><div class="ls-d'+(i.days==null||i.days<0?' bad':'')+'">'+(i.days==null?'No record yet':i.days<0?lsOver(-i.days)+', was due '+esc(fmtDate(i.next_due)):'due '+esc(fmtDate(i.next_due)))+'</div></div></button>';
}

/* ---------------- devices ---------------- */
function lsPick(){
  const q=LSQ==='due'||LSQ==='failed'?'':LSQ.toLowerCase();
  return LS.devices.filter(d=>(!LSKIND||d.kind===LSKIND)&&(LSQ!=='due'||d.due_now||d.failed)&&(LSQ!=='failed'||d.failed)&&(!q||(d.tag+' '+d.building+' '+d.location+' '+d.kind_label).toLowerCase().includes(q)));
}
function lsDevicesHtml(){
  const s=LS, in_=s.devices.filter(d=>!LSKIND||d.kind===LSKIND), nd=in_.filter(d=>d.due_now||d.failed).length, nf=in_.filter(d=>d.failed).length, q=LSQ==='due'||LSQ==='failed'?'':LSQ;
  const ty=(k,l,n,ic)=>'<button class="'+(LSKIND===k?'on':'')+'" onclick="LSKIND=\''+k+'\';drawLs()">'+LK.icon(ic)+'<b>'+n+'</b><span>'+esc(l)+'</span></button>';
  const st=(k,l,n)=>'<span class="chip'+((k?LSQ===k:LSQ!=='due'&&LSQ!=='failed')?' on':'')+'" onclick="LSQ=\''+k+'\';drawLs()">'+l+' <b>'+n+'</b></span>';
  return '<div class="panel"><div class="row"><div class="ls-find">'+LK.icon('search')+'<input id="lsSearch" placeholder="Search tag, building, location" value="'+esc(q)+'" oninput="LSQ=this.value;lsRedrawList()"></div>'+
    (canWork()?'<button class="btn" style="flex:0 0 auto" onclick="lsDeviceForm()">'+LK.icon('plus')+'Add</button>':'')+'</div>'+
    '<div class="ls-ty">'+ty('','All types',s.devices.length,'shield')+s.by_kind.filter(k=>k.count).map(k=>ty(k.kind,LS.kinds[k.kind]?LS.kinds[k.kind].label:k.label,k.count,LK.has(k.kind)?k.kind:'shield')).join('')+'</div>'+
    '<div class="ls-st" id="lsSt">'+st('','All',in_.length)+st('due','Needs attention',nd)+st('failed','Out of service',nf)+'</div></div>'+
    '<div class="panel" id="lsList">'+lsListHtml(lsPick())+'</div>';
}
function lsListHtml(list){
  if(!LS.devices.length) return '<div class="empty"><div class="big">No devices here yet</div>Add extinguishers, exit signs, AEDs, fire doors, risers, the panel, the generator, and elevators. Use “How many” to add a whole floor at once.</div>';
  if(!list.length) return LSQ==='due'||LSQ==='failed'?'<div class="ls-clear" style="margin:0">'+LK.icon('check')+'<span>'+(LSQ==='due'?'Every check here is current.':'Nothing here is out of service.')+'</span></div>':'<div class="empty">Nothing matches. Try a tag, a building or a room.</div>';
  const B={}; list.forEach(d=>{ (B[d.building||'No building']=B[d.building||'No building']||[]).push(d); });
  return Object.keys(B).sort().map((b,i)=>lsBld(b,B[b].length).replace('class="ls-b"','class="ls-b"'+(i?'':' style="margin-top:0"'))+B[b].sort((a,c)=>LS_RANK[a.state]-LS_RANK[c.state]||(a.tag<c.tag?-1:1)).map(lsRow).join('')).join('');
}
function lsRedrawList(){
  $('lsList').innerHTML=lsListHtml(lsPick());
  document.querySelectorAll('#lsSt .chip').forEach((c,i)=>c.classList.toggle('on',i===0));
}

/* How far through its interval something is: full means due. */
function lsInterval(last,next,every,days,right,bad){
  const p=next==null||days==null?0:Math.max(3,Math.min(100,100-days/Math.max(1,every)*100));
  return '<div class="ls-iv">'+LK.meter(p,bad||days==null||days<0?'late':days<=Math.max(3,every*.08)?'soon':'navy')+'<div class="e"><span>'+(last?'Last '+esc(fmtDate(last)):'No record')+'</span><span'+(days==null||days<0?' class="ls-bad"':'')+'>'+right+'</span></div></div>';
}
async function lsDevice(id){
  try{
    const r=await api('/ls/devices/'+id), d=r.device, K=LS?LS.kinds[d.kind]:null;
    let h='<div class="panel"><div class="ls-ban">'+LK.tile(LK.has(d.kind)?d.kind:'shield',d.state)+'<div><b>'+esc(d.location||d.building||'No location')+'</b>'+(d.location&&d.building?'<span class="w">'+esc(d.building)+'</span><br>':'')+lsTag(d.state)+'</div></div>';
    const det=(K?K.details:[]).filter(([k])=>d.details[k]);
    if(det.length) h+='<div class="ls-sp">'+det.map(([k,l,t])=>'<div><small>'+esc(l)+'</small>'+esc(t==='date'?fmtDate(d.details[k])+', '+String(d.details[k]).slice(0,4):d.details[k])+'</div>').join('')+'</div>';
    if(d.expiring.length) h+='<div class="note n-warn" style="margin:14px 0 0">'+LK.icon('clock')+' '+d.expiring.map(e=>esc(e.label)+' '+esc(fmtDate(e.date))).join('<br>')+'</div>';
    if(d.notes) h+='<div class="mid" style="margin-top:12px">'+esc(d.notes)+'</div>';
    h+='</div><div class="panel"><div class="eyebrow">Checks</div>'+d.checks.map(c=>{
      const bad=c.last_result==='fail', st=bad?'failed':c.state;
      return '<div class="ls-row" style="cursor:default"><div class="ls-x"><div class="ls-h"><span class="ls-t">'+esc(c.label)+'</span>'+(bad?LK.status('failed','Failed'):lsTag(st))+'</div>'+
        '<div class="ls-l">Every '+esc(freqLabel(c.every))+(c.last_on?' · last by '+esc(c.last_by):'')+(c.wo_id&&bad?' · <a style="color:var(--info);font-weight:600" onclick="closeSheet();openWo('+c.wo_id+')">WO #'+c.wo_id+'</a>':'')+'</div>'+
        lsInterval(c.last_on,c.next_due,c.every,c.days,c.next_due?(c.days<0?lsOver(-c.days):'Due '+esc(fmtDate(c.next_due))):'Never done',bad)+
        (canWork()?'<button class="'+(c.state==='ok'&&!bad?'btn-2':'btn')+' full" style="margin-top:13px" onclick="lsCheckForm('+d.id+',\''+c.key+'\')">'+LK.icon('clipboard')+'Check</button>':'')+'</div></div>'; }).join('')+'</div>';
    h+='<div class="panel"><div class="eyebrow">History</div>'+(r.log.length?'<div class="ls-hist">'+r.log.map(l=>{
      const C=K?K.checks.find(x=>x.key===l.check_key):null, bad=l.items.filter(x=>!x.ok), rd=l.items.filter(x=>x.value!=null), ok=l.result==='pass';
      return '<div class="'+(ok?'':'f')+'">'+LK.icon(ok?'check':'stop')+'<div class="ls-x"><div class="ls-h"><span>'+esc(C?C.label:l.check_key)+' · '+(ok?'Pass':'<span class="ls-bad">Fail</span>')+'</span><span>'+esc(fmtDate(l.done_on))+'</span></div>'+
        (bad.length?'<div class="ls-d bad">'+bad.map(x=>esc(x.label)).join('; ')+'</div>':'')+
        (rd.length?'<div class="ls-d">'+rd.map(x=>esc(x.label)+' '+x.value+(x.unit?' '+esc(x.unit):'')).join(' · ')+'</div>':'')+
        (l.note?'<div class="ls-l">'+esc(l.note)+'</div>':'')+'<div class="ls-d">'+esc(l.by)+(l.wo_id?' · WO #'+l.wo_id:'')+'</div></div></div>';
    }).join('')+'</div>':'<div class="dim" style="margin-top:6px">No checks logged yet.</div>')+'</div>';
    if(canWork()) h+='<div class="acts"><button class="btn-2" onclick="lsDeviceForm('+d.id+')">'+LK.icon('edit')+'Edit</button><button class="btn-2" onclick="lsPrintTags(\''+esc(d.tag)+'\')">'+LK.icon('qr')+'Print its QR tag</button></div>';
    sheet(d.tag,d.kind_label,h);
  }catch(e){ alert(e.message); }
}

/* ---------------- the check ---------------- */
async function lsCheckForm(id,key){
  try{
    if(!LS) LS=await api('/ls');
    const r=await api('/ls/devices/'+id), d=r.device, K=LS.kinds[d.kind], C=K.checks.find(c=>c.key===key);
    LSCHK={id,key,items:C.items.map(()=>({ok:true}))};
    const dateFields=(K.details||[]).filter(x=>x[2]==='date');
    let h='<div class="panel"><div class="ls-ban">'+LK.tile(LK.has(d.kind)?d.kind:'shield')+'<div><b>'+esc([d.building,d.location].filter(Boolean).join(' · '))+'</b><span class="w">'+esc(K.label)+' · '+esc(K.code)+'</span></div></div></div><div class="panel">'+
      C.items.map((it,i)=>'<div class="lsck"><div class="lb">'+esc(it.label)+(it.reading&&(it.lo!=null||it.hi!=null)?' <span class="dim">('+(it.lo!=null&&it.hi!=null?it.lo+' to '+it.hi:it.lo!=null?'min '+it.lo:'max '+it.hi)+(it.unit?' '+esc(it.unit):'')+')</span>':'')+'</div>'+
        (it.reading?'<div class="row"><input type="number" inputmode="decimal" step="any" id="lsv'+i+'" placeholder="'+esc(it.unit||'value')+'" oninput="lsReadCheck('+i+')"><div id="lsr'+i+'" style="flex:0 0 auto;align-self:center;font-weight:700"></div></div>':
          '<div class="seg" id="lss'+i+'"><div class="y" onclick="lsSet('+i+',true)">'+LK.icon('check')+'<span>Pass</span></div><div onclick="lsSet('+i+',false)">'+LK.icon('stop')+'<span>Fail</span></div></div>')+'</div>').join('')+'</div>';
    h+='<div class="panel">'+F('Date',inp('lsD',today(),'','date'))+
      (dateFields.length?'<div class="ls-sec"><div class="mid" style="margin-top:12px">Update if you replaced something</div></div>'+dateFields.map(([k,l])=>F(l,inp('lsdf_'+k,d.details[k]||'','','date'))).join(''):'')+
      F('Note',inp('lsN','','Anything found or fixed on the spot'))+
      '<button class="btn btn-good full" style="margin-top:12px" onclick="lsSaveCheck()">Save check</button>'+errBox('lsMsg')+
      '<div class="dim" style="font-size:13px;margin-top:8px">A fail opens a work order and marks the device out of service until it passes a check.</div></div>';
    sheet(d.tag,C.label,h);
    LSCHK.dates=dateFields.map(x=>x[0]); LSCHK.def=C.items;
  }catch(e){ alert(e.message); }
}
function lsSet(i,ok){
  LSCHK.items[i].ok=ok;
  const el=$('lss'+i); if(!el) return;
  el.children[0].className=ok?'y':''; el.children[1].className=ok?'':'n';
}
function lsReadCheck(i){
  const it=LSCHK.def[i], v=parseFloat($('lsv'+i).value), out=$('lsr'+i);
  if(!isFinite(v)){ out.textContent=''; return; }
  const bad=(it.lo!=null&&v<it.lo)||(it.hi!=null&&v>it.hi);
  out.textContent=bad?'Out of range':'OK'; out.style.color=bad?'var(--rose)':'var(--mint)';
}
async function lsSaveCheck(){
  const c=LSCHK; if(!c) return;
  const items=c.def.map((it,i)=>it.reading?{value:$('lsv'+i).value===''?null:parseFloat($('lsv'+i).value)}:{ok:c.items[i].ok});
  const missing=c.def.filter((it,i)=>it.reading&&items[i].value==null&&(it.lo!=null||it.hi!=null));
  if(missing.length&&!confirm('No reading for: '+missing.map(x=>x.label).join(', ')+'. Save anyway?')) return;
  const details={}; (c.dates||[]).forEach(k=>{ details[k]=val('lsdf_'+k); });
  try{
    const r=await api('/ls/devices/'+c.id+'/check',{method:'POST',body:{check:c.key,done_on:val('lsD'),items,note:val('lsN'),details}});
    LS=r.state; closeSheet(); if($('lsBody')&&TAB==='lifesafety') drawLs();
    toast(r.result==='pass'?'Passed and logged':'Failed. Work order #'+r.wo_id+' opened'); refreshAlerts();
  }catch(e){ if(/offline|signal/i.test(e.message||'')){ closeSheet(); toast('Saved on the phone. It uploads when you have signal.'); } else showErr('lsMsg',e); }
}

/* ---------------- add / edit devices ---------------- */
function lsDeviceForm(id){
  const d=id?LS.devices.find(x=>x.id===id):{kind:LSKIND||'extinguisher',details:{}};
  const kinds=Object.values(LS.kinds).map(k=>[k.key,k.label]);
  let h='<div class="panel">'+F('Type',sel('lsK',kinds,d.kind).replace('<select','<select onchange="lsKindFields()"'+(id?' disabled':'')))+
    row2(F('Tag',inp('lsT',d.tag||'',(LS.kinds[d.kind]||{}).prefix+'-CH-01','text',' style="font-family:var(--mono);text-transform:uppercase"')),
      id?'':F('How many',inp('lsCnt','1','1','number',' min="1" max="60"')))+
    F('Building',inp('lsB',d.building||'','Clubhouse','text',' list="lsBl"'))+'<datalist id="lsBl">'+LS.buildings.map(b=>'<option value="'+esc(b)+'">').join('')+'</datalist>'+
    F('Location',inp('lsL',d.location||'','Ballroom east exit'))+'<div id="lsKF"></div>'+F('Notes',inp('lsNo',d.notes||'',''))+
    (!id?'<div class="dim" style="font-size:13px;margin-top:6px">With more than one, tags number themselves from the tag you type (FE-CH becomes FE-CH-01, FE-CH-02…) and the location gets a number.</div>':'')+
    '<button class="btn full" style="margin-top:12px" onclick="lsSaveDevice('+(id||0)+')">Save</button>'+
    (id&&ME.role!=='tech'?'<button class="btn-2 full" style="margin-top:8px;color:var(--rose)" onclick="lsDelDevice('+id+')">Remove device</button>':'')+errBox('lsdMsg')+'</div>';
  sheet(id?'Edit '+d.tag:'Add devices','Life safety',h);
  window._lsDet=d.details||{}; lsKindFields();
}
function lsKindFields(){
  const K=LS.kinds[val('lsK')]; if(!K) return;
  if(!val('lsT')||/^[A-Z]+-CH-01$/.test($('lsT').placeholder)) $('lsT').placeholder=K.prefix+'-CH-01';
  $('lsKF').innerHTML=K.details.map(([k,l,t,ph])=>F(l,inp('lsx_'+k,window._lsDet[k]||'',ph||'',t==='date'?'date':'text'))).join('');
}
async function lsSaveDevice(id){
  const K=LS.kinds[val('lsK')], details={};
  K.details.forEach(([k])=>{ details[k]=val('lsx_'+k); });
  const body={kind:val('lsK'),tag:val('lsT'),building:val('lsB'),location:val('lsL'),notes:val('lsNo'),details,count:id?1:val('lsCnt')};
  try{
    const r=await api('/ls/devices'+(id?'/'+id:''),{method:id?'PUT':'POST',body});
    LS=r; closeSheet(); drawLs(); toast(r.added?('Added '+(r.added.length>3?r.added.length+' devices':r.added.join(', '))):'Saved');
  }catch(e){ showErr('lsdMsg',e); }
}
async function lsDelDevice(id){ if(!confirm('Remove this device? Its history stays in the reports.')) return; try{ LS=await api('/ls/devices/'+id,{method:'DELETE'}); closeSheet(); drawLs(); }catch(e){ alert(e.message); } }

/* ---------------- contractor inspections ---------------- */
function lsItemsHtml(){
  const wr=canWork(), L=LS.items.slice().sort((a,b)=>LS_RANK[a.state]-LS_RANK[b.state]||(a.days==null?-1e9:a.days)-(b.days==null?-1e9:b.days));
  const n={ok:0,soon:0,late:0}; L.forEach(i=>n[i.state==='never'?'late':i.state]++);
  return '<div class="panel"><div class="ls-hd"><div class="eyebrow">Contractor inspections and certificates</div>'+(wr?'<button class="td-lnk" onclick="lsItemForm()">+ Add</button>':'')+'</div>'+
    '<div class="mid" style="margin:2px 0 12px">'+(n.ok+n.soon)+' of '+L.length+' current'+(n.late?' · <span class="ls-bad">'+n.late+' past due</span>':'')+'</div>'+LK.mix(n)+
    '<div class="dim" style="margin-top:12px">Record the date the contractor finished and the report or certificate number. The next due date sets itself.</div></div>'+
    '<div class="ls-it">'+L.map(i=>'<div class="panel" onclick="lsItemSheet('+i.id+')"><div class="ls-row">'+LK.tile(LK.has(i.ls_kind)?i.ls_kind:'certificate',i.state==='ok'?'':i.state)+'<div class="ls-x"><div class="ls-h"><span class="ls-t">'+esc(i.title)+'</span>'+LK.status(i.state,i.state==='never'?'No record':LS_STATE[i.state])+'</div>'+
      lsInterval(i.last_done,i.next_due,i.freq_days,i.days,i.days==null?'Never done':i.days<0?lsOver(-i.days):'Due '+esc(fmtDate(i.next_due))+(i.days>180?', '+String(i.next_due).slice(0,4):''))+
      '<div class="f"><span>Every '+esc(freqLabel(i.freq_days))+(i.vendor_name?' · '+esc(i.vendor_name):'')+'</span>'+(wr?'<button class="'+(i.state==='late'||i.state==='never'?'btn':'btn-2')+'" style="padding:10px 16px;font-size:14px" onclick="event.stopPropagation();lsDoneForm('+i.id+')">Mark done</button>':'')+'</div></div></div></div>').join('')+'</div>'+
    (wr?'<button class="btn-2 full" style="margin-top:14px" onclick="lsItemForm()">'+LK.icon('plus')+'Add an inspection</button>':'');
}
async function lsItemSheet(id){
  const i=LS.items.find(x=>x.id===id); if(!i) return;
  let log=[]; try{ log=(await api('/ls/items/'+id+'/log')).log; }catch(e){}
  let h='<div class="panel"><div class="ls-ban">'+LK.tile(LK.has(i.ls_kind)?i.ls_kind:'certificate',i.state)+'<div>'+LK.status(i.state,i.state==='never'?'No record':LS_STATE[i.state]).replace('class="st','style="margin:0" class="st')+(i.why?'<div class="mid" style="margin-top:8px;font-size:14.5px">'+esc(i.why)+'</div>':'')+'</div></div>'+
    '<div class="ls-sp"><div><small>Last done</small>'+esc(i.last_done?fmtDate(i.last_done)+', '+i.last_done.slice(0,4):'No record')+'</div><div'+(i.days!=null&&i.days<0?' class="ls-bad"':'')+'><small>Next due</small>'+esc(i.next_due?fmtDate(i.next_due)+', '+i.next_due.slice(0,4):'Not set')+'</div><div><small>Every</small>'+esc(freqLabel(i.freq_days))+'</div>'+
    (i.vendor_name?'<div><small>Vendor</small>'+esc(i.vendor_name)+(i.vendor_phone?'<br><a href="tel:'+esc(i.vendor_phone.replace(/[^0-9+]/g,''))+'" style="color:var(--info)">'+esc(i.vendor_phone)+'</a>':'')+'</div>':'')+'</div>'+
    lsInterval(i.last_done,i.next_due,i.freq_days,i.days,i.days==null?'Never done':i.days<0?lsOver(-i.days):'due in '+i.days+' days')+
    (canWork()?'<div class="acts" style="margin-top:16px"><button class="btn btn-good" onclick="lsDoneForm('+id+')">'+LK.icon('check')+'Mark done</button><button class="btn-2" onclick="lsItemForm('+id+')">'+LK.icon('edit')+'Edit</button></div>':'')+'</div>';
  h+='<div class="panel"><div class="eyebrow">History</div>'+(log.length?'<div class="ls-hist">'+log.map(l=>'<div>'+LK.icon('check')+'<div class="ls-x"><div class="ls-h"><span>'+esc([l.vendor,l.note].filter(Boolean).join(' · ')||'Done')+'</span><span>'+esc(fmtDate(l.done_on))+', '+esc(String(l.done_on).slice(0,4))+'</span></div><div class="ls-d">'+esc(l.by)+'</div></div></div>').join('')+'</div>':'<div class="dim" style="margin-top:6px">No record yet.</div>')+'</div>';
  sheet(i.title,'Life safety inspection',h);
}
function lsDoneForm(id){
  const i=LS.items.find(x=>x.id===id);
  sheet(i.title,'Mark done','<div class="panel">'+row2(F('Date done',inp('lfD',today(),'','date')),F('Done by',inp('lfV',i.vendor_name||'','Contractor name')))+
    F('Report or certificate',inp('lfN','','Report #, deficiencies found, tag color'))+'<button class="btn btn-good full" style="margin-top:12px" onclick="lsSaveDone('+id+')">Save</button>'+errBox('lfMsg')+'</div>');
}
async function lsSaveDone(id){ try{ LS=await api('/ls/items/'+id+'/done',{method:'POST',body:{done_on:val('lfD'),vendor:val('lfV'),note:val('lfN')}}); toast('Recorded'); closeSheet(); drawLs(); refreshAlerts(); }catch(e){ showErr('lfMsg',e); } }
function lsItemForm(id){
  const i=id?LS.items.find(x=>x.id===id):{freq_days:365,ls_kind:''};
  sheet(id?'Edit inspection':'New inspection','Life safety','<div class="panel">'+F('Inspection',inp('liT',i.title,'Kitchen hood suppression semiannual'))+
    row2(F('Every (days)',inp('liF',i.freq_days,'365','number')),F('Vendor',sel('liV',[['','None set']].concat((META.vendors||[]).map(v=>[v.id,v.name])),i.vendor_id||'')))+
    F('Covers',sel('liK',[['','General']].concat(Object.values(LS.kinds).map(k=>[k.key,k.plural])),i.ls_kind||''))+
    F('Why it matters',inp('liW',i.why,'What the fire marshal asks for'))+
    '<button class="btn full" style="margin-top:12px" onclick="lsSaveItem('+(id||0)+')">Save</button>'+(id?'<button class="btn-2 full" style="margin-top:8px;color:var(--rose)" onclick="lsDelItem('+id+')">Remove</button>':'')+errBox('liMsg')+'</div>');
}
async function lsSaveItem(id){ try{ LS=await api('/ls/items',{method:'POST',body:{id:id||undefined,title:val('liT'),freq_days:val('liF'),vendor_id:val('liV'),ls_kind:val('liK'),why:val('liW')}}); closeSheet(); drawLs(); }catch(e){ showErr('liMsg',e); } }
async function lsDelItem(id){ if(!confirm('Remove this inspection?')) return; LS=await api('/ls/items/'+id,{method:'DELETE'}); closeSheet(); drawLs(); }

/* ---------------- report builder ---------------- */
const LS_PRESETS={
  binder:['Fire Marshal Binder','Everything the fire marshal asks for, ready for a 3-ring binder: crest cover page with contents, contractor reports, every device, deficiencies and fixes, expiring items, history, and a sign-off page. Each section starts a new page.',365,['cover','summary','contractor','inventory','deficiencies','expiring','history','signature'],[]],
  summary:['Program Summary','One page for Bruce or the GM: readiness, contractor status, open problems, and what is coming due.',30,['summary','contractor','deficiencies','expiring','upcoming'],[]],
  deficiencies:['Deficiencies and Corrective Actions','Every failed check in the period, the work order it opened, and whether it has passed since.',90,['deficiencies','signature'],[]],
  due:['Inspections Due (work list)','A printable walk list of every check and contractor inspection coming due, with a box to tick.',0,['upcoming'],[]],
  inventory:['Device Inventory','Every device with its tag, location, details, last check, and status.',0,['inventory'],[]],
  logsheet:['Paper Log Sheets','Printable monthly sign-off sheets for the clipboard or binder: one page per building and device type, a box for each month. Checks already logged in the app print in the boxes.',0,['logsheet'],[]],
  history:['Inspection History','Every check logged in the period with readings and who did it.',90,['history','signature'],[]],
  aed:['AED Readiness','AEDs only: pads and battery dates, monthly checks, and any failures.',90,['summary','inventory','expiring','history','deficiencies'],['aed']],
  elevator:['Elevator Compliance','Elevators only: state certificate, contractor visits, monthly owner checks.',365,['summary','contractor','inventory','history','deficiencies'],['elevator']]
};
const LS_SECTIONS=[['cover','Cover page with crest and contents'],['logsheet','Paper log sheets (month boxes)'],['summary','Summary and scorecard'],['contractor','Contractor inspections'],['inventory','Device inventory'],['deficiencies','Deficiencies and fixes'],
  ['expiring','Expiring parts and certificates'],['history','Inspection history'],['upcoming','Coming due (work list)'],['signature','Sign-off lines']];
function lsReportHtml(){
  const kinds=Object.values(LS.kinds), q=(k,ic,l,d)=>'<button onclick="lsQuick(\''+k+'\')">'+LK.tile(ic)+'<span><b>'+l+'</b><small>'+d+'</small></span>'+LK.icon('print')+'</button>';
  return '<div class="panel"><div class="eyebrow">Ready to print</div><div class="ls-rp">'+
    q('binder','binder','Fire marshal binder','Cover, contents, every device, fixes and a sign-off page')+q('due','walk','This month\'s walk list','Every check coming due, with a box to tick')+
    q('deficiencies','alert','Open deficiencies','Failed checks, their work orders, and what passed since')+q('logsheet','clipboard','Paper log sheets','One page per building, a box for each month')+
    q('summary','chart','Summary for Bruce','One page: readiness, problems, what is coming due')+'</div></div>'+
    '<div class="panel"><div class="eyebrow">Report builder</div><div class="mid" style="margin-top:3px">Pick exactly what goes in.</div>'+
    F('Report',sel('lrType',Object.keys(LS_PRESETS).map(k=>[k,LS_PRESETS[k][0]]),'binder').replace('<select','<select onchange="lsPreset()"'))+
    '<div class="dim" id="lrWhy" style="margin-top:7px"></div>'+
    F('Title on the report',inp('lrTitle','',''))+
    row2(F('From',inp('lrFrom','','','date')),F('To',inp('lrTo',today(),'','date')))+
    '<div class="acts" style="margin-top:10px">'+[[30,'30 days'],[90,'90 days'],[365,'12 months'],['ytd','This year']].map(([d,l])=>'<button class="btn-2" style="padding:10px 12px;font-size:14px" onclick="lsRange(\''+d+'\')">'+l+'</button>').join('')+'</div>'+
    '<div class="ls-sec"><label class="fl">Device types <span class="dim">(none checked = all)</span></label><div class="lsopt" id="lrKinds">'+kinds.map(k=>'<label><input type="checkbox" value="'+k.key+'">'+esc(k.plural)+'</label>').join('')+'</div>'+
    '<label class="fl" style="margin-top:18px">Buildings <span class="dim">(none checked = all)</span></label><div class="lsopt" id="lrBld">'+LS.buildings.map(b=>'<label><input type="checkbox" value="'+esc(b)+'">'+esc(b)+'</label>').join('')+'</div>'+
    '<label class="fl" style="margin-top:18px">Sections</label><div class="lsopt" id="lrSec">'+LS_SECTIONS.map(([k,l])=>'<label><input type="checkbox" value="'+k+'">'+esc(l)+'</label>').join('')+'</div></div>'+
    '<div class="ls-sec">'+row2(F('Group devices by',sel('lrGroup',[['building','Building'],['kind','Device type']],'building')),F('Coming due window (days)',inp('lrAhead','60','60','number')))+
    row2(F('Log sheet year',inp('lrYear',today().slice(0,4),'','number')),F('Log sheet boxes',sel('lrPre',[['1','Fill in checks already logged'],['0','Leave blank for paper']],'1')))+
    '<div class="lsopt" style="margin-top:14px"><label><input type="checkbox" id="lrBrk"> Start each section on a new page (for binders)</label></div>'+
    F('Prepared by',inp('lrBy',ME?ME.name:'',''))+
    F('Notes printed on the report',inp('lrNotes','','Anything the reader should know'))+'</div>'+
    '<button class="btn full" style="margin-top:18px;min-height:50px" onclick="lsRunReport()">'+LK.icon('print')+'Build report</button>'+
    '<div class="dim" style="margin-top:10px">The report opens in a new page. Print it or save it as a PDF from there.</div></div>';
}
function lsPreset(first){
  const k=val('lrType')||'binder', P=LS_PRESETS[k];
  $('lrWhy').textContent=P[1];
  $('lrTitle').value=P[0]==='Program Summary'?'Life Safety Program Summary':P[0];
  const to=val('lrTo')||today();
  $('lrFrom').value=P[2]?addDaysC(to,-P[2]):addDaysC(to,-30);
  document.querySelectorAll('#lrSec input').forEach(x=>{ x.checked=P[3].includes(x.value); });
  document.querySelectorAll('#lrKinds input').forEach(x=>{ x.checked=P[4].includes(x.value); });
  $('lrBrk').checked=k==='binder'||k==='logsheet';
}
function addDaysC(d,n){ const x=new Date(d+'T12:00:00Z'); x.setUTCDate(x.getUTCDate()+n); return x.toISOString().slice(0,10); }
function lsRange(d){ const to=today(); $('lrTo').value=to; $('lrFrom').value=d==='ytd'?to.slice(0,4)+'-01-01':addDaysC(to,-parseInt(d,10)); }
function lsChecked(id){ return [...document.querySelectorAll('#'+id+' input:checked')].map(x=>x.value); }
function lsRunReport(){
  const q=new URLSearchParams({type:val('lrType'),title:val('lrTitle'),from:val('lrFrom'),to:val('lrTo'),kinds:lsChecked('lrKinds').join(','),
    buildings:lsChecked('lrBld').join(','),sections:lsChecked('lrSec').join(','),group:val('lrGroup'),ahead:val('lrAhead'),breaks:$('lrBrk').checked?'1':'0',year:val('lrYear'),prefill:val('lrPre'),prepared_by:val('lrBy'),notes:val('lrNotes')});
  if(!lsChecked('lrSec').length) return toast('Pick at least one section');
  openHtml('/ls/report?'+q.toString());
}
function lsQuick(k){ openHtml('/ls/report?type='+k+(k==='due'?'&ahead=31':'')); }

/* ---------------- QR tags ---------------- */
async function lsPrintTags(tag){
  const w=window.open('','_blank');
  if(w) w.document.write('<p style="font-family:sans-serif;padding:20px">Building tags…</p>');
  try{
    let tags=(await api('/ls/tags'+(LSKIND&&!tag?'?kinds='+LSKIND:''))).tags;
    if(tag) tags=tags.filter(t=>t.apt===tag);
    const o=location.origin;
    const card=t=>'<div class="c"><img src="'+o+'/api/public/tag-qr.svg?t='+encodeURIComponent(t.apt)+'" alt=""><div class="b"><div class="tg">'+esc(t.apt)+'</div><div class="ty">'+esc(t.type)+'</div>'+
      '<div class="lo">'+esc([t.building,t.location].filter(Boolean).join(' · '))+'</div><div class="hint">Scan in Clubhouse IQ to log the monthly check</div></div></div>';
    const html='<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Life safety QR tags</title><style>'+
      'body{margin:0;font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1A2436;background:#F3EFE5}.pg{max-width:820px;margin:0 auto;background:#fff;padding:18px}'+
      'h1{font-family:Georgia,serif;color:#1F3A63;font-size:20px;margin:0 0 4px}.sub{color:#7C8494;font-size:13px;margin-bottom:14px}'+
      '.g{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}.c{display:flex;gap:8px;border:2px solid #B3362D;border-radius:6px;padding:8px;break-inside:avoid}'+
      '.c img{width:72px;height:72px;flex:0 0 72px}.b{min-width:0}.tg{font-family:Menlo,Consolas,monospace;font-size:16px;font-weight:bold;color:#1F3A63}'+
      '.ty{font-size:10px;color:#B3362D;text-transform:uppercase;letter-spacing:1px}.lo{font-size:10px;color:#4A5466;margin-top:2px}.hint{font-size:8px;color:#7C8494;margin-top:4px}'+
      '.bar{position:sticky;top:0;background:#1F3A63;padding:10px;text-align:center}.bar button{background:#D8BE7C;border:0;color:#1F3A63;font-weight:bold;padding:9px 18px;border-radius:3px;font-size:14px;margin:0 4px}'+
      '@media(max-width:560px){.g{grid-template-columns:1fr}}@media print{.bar{display:none}body{background:#fff}.pg{padding:0}}</style></head><body>'+
      '<div class="bar"><button onclick="window.print()">Print or save PDF</button><button onclick="window.close()">Close</button></div>'+
      '<div class="pg"><h1>Life safety QR tags</h1><div class="sub">'+tags.length+' tags. Stick one beside each extinguisher cabinet, exit sign, AED, door, riser, panel, generator, and elevator machine room.</div>'+
      '<div class="g">'+tags.map(card).join('')+'</div></div></body></html>';
    if(w){ w.document.open(); w.document.write(html); w.document.close(); }
    else sheet('QR tags','Life safety','<iframe style="width:100%;height:75vh;border:1px solid var(--edge);background:#fff" srcdoc="'+esc(html)+'"></iframe>');
  }catch(e){ if(w) w.close(); alert(e.message); }
}

/* A scanned tag that belongs to a life safety device opens its check. */
(function hookScan(){
  const orig=window.scanOpen;
  if(typeof orig!=='function') return;
  window.scanOpen=async function(tag){
    const t=String(tag||'').trim().toUpperCase(); if(!t) return;
    try{
      const r=await api('/ls/tag/'+encodeURIComponent(t));
      if(!LS) LS=await api('/ls');
      const d=LS.devices.find(x=>x.id===r.id);
      const due=d&&d.checks.find(c=>c.state!=='ok'&&c.state!=='soon');
      if(due) return lsCheckForm(r.id,due.key);
      return lsDevice(r.id);
    }catch(e){ return orig(tag); }
  };
})();
