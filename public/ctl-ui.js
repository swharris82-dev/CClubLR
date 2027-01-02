/* Plant > Controls: change BAS setpoints and override pumps, fans and valves.
   Live: requests go to the server, the HVAC PC writes them (gateway/ciq_bas_control.py).
   Demo: changes go straight into the plant simulation so you can see the effect. */
let CTL=null, CTL_T=null, CTL_DEMO_LOG=[], CTL_DEMO_ID=1, CTL_AHU=null, CTL_RETURN=null;
function ctlFind(k){return CTL?(CTL.controls||[]).concat(CTL.ahus||[],CTL.dampers||[]).find(x=>x.key===k):null}
let CTL_DEMO_DMP={};
(function(){
  const s=document.createElement('style');
  s.textContent=
  '.ctlhd{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}'+
  '.ctlsw{display:inline-flex;align-items:center;gap:8px;font-weight:800;font-size:14px;padding:6px 12px;border-radius:99px}'+
  '.ctlsw.on{background:#E4F3EC;color:var(--mint)}.ctlsw.off{background:var(--raised);color:var(--mid)}.ctlsw i{width:9px;height:9px;border-radius:50%;background:currentColor}'+
  '.ctlsw.on i{animation:plblink 1.6s ease-in-out infinite}'+
  '.ctlpc{font-size:13px;color:var(--dim)}.ctlpc b{color:var(--text)}'+
  '.ctlg{margin-bottom:12px}.ctlg>.eyebrow{margin:4px 2px 8px}'+
  '.ctlrow{background:var(--panel);border:1px solid var(--edge);border-radius:var(--r);padding:12px 14px;margin-bottom:8px;box-shadow:var(--shadow);display:grid;grid-template-columns:1fr auto;gap:6px 14px;align-items:center;animation:ahin .35s both}'+
  '.ctlrow.dis{opacity:.62}.ctlrow .nm{font-weight:700;font-size:15px}.ctlrow .hp{font-size:12.5px;color:var(--dim);margin-top:2px;max-width:520px}'+
  '.ctlrow .cur{text-align:right}.ctlrow .cur b{font-size:24px;font-weight:800;font-variant-numeric:tabular-nums;display:block;line-height:1.1}.ctlrow .cur span{font-size:11.5px;color:var(--dim)}'+
  '.ctlrow .ed{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px}'+
  '.ctlstep{display:inline-flex;align-items:stretch;border:1.5px solid var(--edge-lit);border-radius:12px;overflow:hidden;background:var(--deep)}'+
  '.ctlstep button{border:0;background:transparent;font-size:22px;font-weight:700;width:44px;min-height:44px;color:var(--ice);cursor:pointer}.ctlstep button:active{background:var(--raised)}'+
  '.ctlstep input{width:86px;border:0;border-left:1px solid var(--edge);border-right:1px solid var(--edge);text-align:center;font-size:18px;font-weight:800;background:var(--panel);margin:0;min-height:44px;border-radius:0}'+
  '.ctlseg{display:inline-flex;border:1.5px solid var(--edge-lit);border-radius:12px;overflow:hidden}'+
  '.ctlseg button{border:0;background:var(--panel);min-height:44px;padding:0 16px;font-weight:800;font-size:14px;color:var(--mid);cursor:pointer;border-right:1px solid var(--edge)}.ctlseg button:last-child{border-right:0}'+
  '.ctlseg button.sel{background:var(--ice);color:#fff}.ctlseg button.sel.on{background:var(--mint)}.ctlseg button.sel.off{background:#5d6b7d}'+
  '.ctlst{grid-column:1/-1;font-size:12.5px;display:flex;align-items:center;gap:7px;flex-wrap:wrap}.ctlst .chip{font-weight:800;font-size:11px;padding:2px 9px;border-radius:99px}'+
  '.ctlst .pending{background:#FBF1DC;color:#8A5A00}.ctlst .done{background:#E4F3EC;color:var(--mint)}.ctlst .failed,.ctlst .expired{background:#FBEBE9;color:var(--rose)}.ctlst .cancelled{background:var(--raised);color:var(--mid)}'+
  '.ctlst .held{background:#E7EEF8;color:var(--ice)}'+
  '.ctlst .spin{width:12px;height:12px;border-width:2px}'+
  '.ctllog div{padding:8px 0;border-top:1px solid var(--edge);font-size:13.5px}.ctllog div:first-child{border-top:0}.ctllog .w{color:var(--dim);font-size:12px}'+
  '.ctlchips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.ctlchips span{font-size:12.5px;padding:5px 10px;border-radius:99px;background:var(--raised);cursor:pointer}'+
  '.ctlbig{font-size:30px;font-weight:800;text-align:center;margin:8px 0 2px}.ctlbig small{font-size:15px;color:var(--dim);font-weight:600}'+
  '@media(max-width:560px){.ctlrow{grid-template-columns:1fr}.ctlrow .cur{text-align:left}}';
  document.head.appendChild(s);
})();

/* ---------- live overlay: the drawings follow a change as soon as it's made ----------
   The BAS scan comes around every few minutes. Until it does, a change sent from
   here shows in the animations: a pending write moves the part toward its new
   position, and a finished one holds at the value the HVAC PC read back. A
   failed or cancelled write drops out, so the part goes back to the BAS reading. */
function ctlLiveCmds(){
  const by={},take=c=>{ if(!c||!c.key)return; const o=by[c.key];
    if(!o||(c.id||0)>(o.id||0)||((c.id||0)===(o.id||0)&&(o.status==='pending'||o.status==='sent')&&c.status!=='pending'&&c.status!=='sent'))by[c.key]=c; };
  ((typeof PL!=='undefined'&&PL&&PL.cmds)||[]).forEach(take);
  if(CTL&&!CTL.demo)(CTL.ahus||[]).concat(CTL.dampers||[]).forEach(c=>take(c.last));
  return by;
}
function ctlLiveMerge(vals,ts,keyFor,roles){
  const x=Object.assign({},vals||{}); if(typeof PLMODE!=='undefined'&&PLMODE==='demo')return x;
  const by=ctlLiveCmds(),T=ts?Date.parse(ts):0,now=Date.now(),mv={}; Object.defineProperty(x,'_moving',{value:mv,enumerable:false});
  roles.forEach(r=>{ const c=by[keyFor(r)]; if(!c)return; const at=Date.parse(c.created_at)||0;
    if(now-at>30*60000)return;
    if((c.status==='pending'||c.status==='sent')&&c.action!=='release'&&c.value!=null){ x[r]=+c.value; mv[r]=true; }
    else if(c.status==='done'&&c.readback!=null&&(!T||T<(Date.parse(c.done_at)||at))) x[r]=+c.readback; });
  return x;
}
const CTL_AHU_ROLES=['oa_dmp','oa_min','chw_vlv','hw_vlv','fan_cmd','cd_sp','hd_sp'];
function ctlLiveAhu(a){ return ctlLiveMerge(a.values,a.ts,r=>'ahu.'+a.dev+'.'+r,CTL_AHU_ROLES); }
function ctlLiveEq(e){ return e.kind==='zone'?ctlLiveMerge(e.values,e.ts,()=>'zdmp.'+e.id,['damper']):(e.values||{}); }
/* After a send, keep checking until the HVAC PC has written it, wherever the
   change was made from (Controls, an air handler sheet, the Rooms screen). */
let CTL_WATCH=null;
function ctlWatch(n){
  clearTimeout(CTL_WATCH); n=n==null?60:n; if(n<=0)return;
  CTL_WATCH=setTimeout(async()=>{
    try{ CTL=await api('/plant/controls'); }catch(e){ return ctlWatch(n-1); }
    const busy=(CTL.controls||[]).concat(CTL.ahus||[],CTL.dampers||[]).some(c=>c.last&&(c.last.status==='pending'||c.last.status==='sent'));
    if(typeof plRefresh==='function'&&TAB==='plant')try{plRefresh()}catch(e){}
    if(busy)ctlWatch(n-1); else if(typeof plPollOnce==='function'&&TAB==='plant')plPollOnce();
  },3000);
}

/* ---------- data ---------- */
const CTL_DEMO_DEF=[['chw_sp','sp'],['chiller_en','bin'],['chw_pump','bin'],['cw_pump','bin'],['tower_approach','sp'],['tower_min','sp'],['tower_fan_en','bin'],['tower_fan_sig','ao'],['tower_bypass','ao'],['phx_wb','sp'],['phx_cond_vlv','bin'],['phx_chw_vlv','bin'],['hw_sp','sp'],['hw_pump','bin'],['boiler_en','bin'],['mech_ef','bin']];
function ctlDemoCur(key){
  if(String(key).startsWith('zdmp.')){const id=key.slice(5);if(CTL_DEMO_DMP[id]!=null)return CTL_DEMO_DMP[id];
    const e=typeof eqVals==='function'?eqVals().find(x=>x.id===id):null;return e&&e.v&&e.v.damper!=null?e.v.damper:null}
  if(String(key).startsWith('ahu.')){
    const [,dev,role]=key.split('.'),u=typeof AHSIM!=='undefined'&&AHSIM&&AHSIM[+dev];if(!u)return null;
    const m={oa_dmp:u.oa,oa_min:u.ov&&u.ov.oa_min!=null?u.ov.oa_min:(+dev===101105||+dev===101102?0:20),cd_sp:u.cdsp,hd_sp:u.hdsp,chw_vlv:u.chw,hw_vlv:u.hw,fan_cmd:u.cmd};
    return m[role];
  }
  const s=PLSIM,O=s.ov||{},V=plView();
  const m={chw_sp:s.sp,tower_approach:s.appr==null?5:s.appr,tower_min:s.twMin==null?70:s.twMin,phx_wb:s.phxWb==null?52:s.phxWb,hw_sp:s.hwMax==null?160:s.hwMax,
    chiller_en:O.chiller_en===0?0:1,chw_pump:V.chwp?1:0,cw_pump:V.cwp?1:0,tower_fan_en:O.tower_fan_en===0?0:1,tower_fan_sig:V.sig,tower_bypass:O.tower_bypass==null?0:O.tower_bypass,
    phx_cond_vlv:O.phx_cond_vlv==null?(V.phx?1:0):O.phx_cond_vlv,phx_chw_vlv:O.phx_chw_vlv==null?(V.phx?1:0):O.phx_chw_vlv,hw_pump:V.hwp?1:0,boiler_en:O.boiler_en===0?0:1,mech_ef:O.mech_ef==null?1:O.mech_ef};
  return m[key];
}
async function ctlLoad(){
  try{CTL=await api('/plant/controls')}catch(e){CTL={error:e.message,controls:[],log:[]}}
  if(PLMODE==='demo'&&CTL.controls){ // demo: everything mapped, values from the simulation
    CTL.demo=true;CTL.enabled=true;CTL.gateway={online:true,writes_allowed:true};
    CTL.controls.forEach(c=>{c.mapped=true;c.object=c.object||'(demo)'});
    (CTL.ahus||[]).concat(CTL.dampers||[]).forEach(c=>{c.mapped=true;c.object=c.object||'(demo)'});
    CTL.log=CTL_DEMO_LOG;
  }
  ctlDraw();ctlTimer();
}
function ctlTimer(){
  clearTimeout(CTL_T);
  if(TAB!=='plant'||PLVIEW!=='controls')return;
  const busy=CTL&&!CTL.demo&&CTL.controls&&CTL.controls.concat(CTL.ahus||[],CTL.dampers||[]).some(c=>c.last&&(c.last.status==='pending'||c.last.status==='sent'));
  CTL_T=setTimeout(async()=>{if(TAB!=='plant'||PLVIEW!=='controls')return;if(CTL&&CTL.demo){ctlRefreshVals();ctlTimer();return}await ctlLoad()},CTL&&CTL.demo?2000:busy?3000:20000);
}

/* ---------- view ---------- */
function ctlViewHtml(){setTimeout(ctlLoad,0);return '<div id="ctlBody"><div class="panel"><span class="spin"></span> <span class="dim">Loading controls</span></div></div>'}
function ctlFmt(c,v){if(v==null||isNaN(v))return'--';if(c.kind==='bin')return +v>=.5?'ON':'OFF';return(+v).toFixed(c.step<1?1:0)+(c.units?(c.units==='%'?'%':c.units):'')}
function ctlAgo(ts){return typeof plAgo==='function'?plAgo(ts):ts}
function ctlCur(c){
  if(CTL.demo)return ctlDemoCur(c.key);
  return c.current?c.current.value:null;
}
function ctlHeld(c){
  if(c.kind==='sp')return false;
  if(CTL.demo){if(c.zdmp)return CTL_DEMO_DMP[c.zdmp]!=null;if(c.ahu){const u=AHSIM&&AHSIM[c.ahu];return !!(u&&u.ov&&u.ov[c.role]!=null)}const O=(PLSIM.ov||{});return O[c.key]!=null}
  const l=c.last;return !!(l&&l.status==='done'&&l.action==='write');
}
function ctlDraw(){
  const b=$('ctlBody');if(!b||!CTL)return;
  if(CTL.error){b.innerHTML='<div class="panel">'+esc(CTL.error)+'</div>';return}
  const g=CTL.gateway||{};
  let h='<div class="panel"><div class="ctlhd"><div><span class="ctlsw '+(CTL.enabled?'on':'off')+'"><i></i>Remote control '+(CTL.enabled?'ON':'OFF')+'</span></div>';
  if(!CTL.demo&&CTL.can_map)h+='<button class="'+(CTL.enabled?'btn-2':'btn')+'" onclick="ctlEnable('+(CTL.enabled?0:1)+')">'+(CTL.enabled?'Turn off':'Turn on')+'</button>';
  h+='</div>';
  if(CTL.demo)h+='<div class="note" style="background:#FBF1DC;color:#6B4A00;margin-top:10px"><b>Demo</b> Changes here go into the plant simulation only. Watch the drawing and the alarms react. Nothing is sent to the BAS.</div>';
  else h+='<div class="ctlpc" style="margin-top:8px">HVAC PC: <b>'+(g.online?'online':'offline')+'</b>'+(g.last_poll?' · last check '+esc(ctlAgo(g.last_poll)):' · never connected')+
    (g.last_poll?' · writes '+(g.writes_allowed?'<b>allowed</b>':'<b style="color:var(--rose)">blocked on the PC</b>'):'')+
    (CTL.enabled&&CTL.enabled_by?'<br>Turned on by '+esc(CTL.enabled_by)+' '+esc(ctlAgo(CTL.enabled_at)):'')+
    (!g.last_poll?'<br>Install the control program on the HVAC PC (gateway folder: install_bas_control.bat). Until then, requests expire after 10 minutes without being written.':'')+'</div>';
  if(!CTL.can_write&&!CTL.demo)h+='<div class="dim" style="font-size:13px;margin-top:6px">Your role can view these but not change them.</div>';
  h+='</div>';
  const groups=[...new Set(CTL.controls.map(c=>c.group))];
  groups.forEach(gn=>{
    h+='<div class="ctlg"><div class="eyebrow">'+esc(gn)+'</div>'+CTL.controls.filter(c=>c.group===gn).map(ctlRowHtml).join('')+'</div>';
  });
  if(CTL.ahus&&CTL.ahus.length)h+=ctlAhuSection();
  if((CTL.holds||[]).length&&!CTL.demo)h+='<div class="panel"><div class="eyebrow">Timed changes</div><div class="ctllog">'+CTL.holds.map(x=>'<div><b>'+esc(x.label)+'</b><div class="w">'+(Date.parse(x.until)<Date.now()?'<b style="color:var(--rose)">Overdue.</b> Goes back as soon as remote control and the HVAC PC are on':(x.action==='release'?'Back to Auto ':'Back to '+(Math.round(x.value*10)/10)+' ')+esc(new Date(x.until).toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'})))+' · '+esc(x.by||'')+'</div></div>').join('')+'</div></div>';
  h+='<div class="panel"><div class="eyebrow">Change log</div><div class="ctllog" id="ctlLog">'+ctlLogHtml()+'</div></div>';
  b.innerHTML=h;
}
function ctlRowHtml(c,i){
  const ok=CTL.demo||(CTL.enabled&&CTL.can_write&&c.mapped);
  const cur=ctlCur(c),k=c.key;
  let ed='';
  if(!c.mapped&&!CTL.demo){
    ed='<span class="dim" style="font-size:13px">Not tied to a BAS point yet.</span>'+(CTL.can_map?' <button class="btn-2" onclick="ctlMap(\''+k+'\')">Set BAS point</button>':'');
  }else if(c.kind==='bin'){
    const held=ctlHeld(c),hv=CTL.demo?(c.zdmp?CTL_DEMO_DMP[c.zdmp]:c.ahu?((AHSIM[c.ahu]||{}).ov||{})[c.role]:(PLSIM.ov||{})[k]):(c.last&&c.last.value);
    const sel=v=>v==='auto'?!held:held&&+hv===v;
    ed='<div class="ctlseg" role="group" aria-label="'+esc(c.label)+'">'+
      '<button class="off'+(sel(0)?' sel':'')+'" '+(ok?'':'disabled')+' onclick="ctlAsk(\''+k+'\',0)">Off</button>'+
      '<button class="'+(sel('auto')?' sel':'')+'" '+(ok?'':'disabled')+' onclick="ctlAsk(\''+k+'\',\'auto\')">Auto</button>'+
      '<button class="on'+(sel(1)?' sel':'')+'" '+(ok?'':'disabled')+' onclick="ctlAsk(\''+k+'\',1)">On</button></div>';
  }else{
    const start=cur==null?(c.min+c.max)/2:cur;
    ed='<div class="ctlstep"><button '+(ok?'':'disabled')+' aria-label="Lower" onclick="ctlNudge(\''+k+'\',-1)">−</button>'+
      '<input id="ctlIn-'+k+'" type="number" inputmode="decimal" step="'+c.step+'" min="'+c.min+'" max="'+c.max+'" value="'+(+start).toFixed(c.step<1?1:0)+'" '+(ok?'':'disabled')+' aria-label="'+esc(c.label)+'">'+
      '<button '+(ok?'':'disabled')+' aria-label="Raise" onclick="ctlNudge(\''+k+'\',1)">+</button></div>'+
      '<button class="btn" '+(ok?'':'disabled')+' onclick="ctlAsk(\''+k+'\',+$(\'ctlIn-'+k+'\').value)">Set</button>'+
      (c.kind==='ao'?'<button class="btn-2" '+(ok?'':'disabled')+' onclick="ctlAsk(\''+k+'\',\'auto\')">Auto</button>':'')+
      '<span class="dim" style="font-size:12px">'+c.min+' to '+c.max+' '+esc(c.units||'')+'</span>';
    if(!CTL.demo&&CTL.can_map&&(c.kind==='sp'||c.ahu||c.zdmp))ed+=' <button class="btn-2" style="padding:6px 10px;min-height:34px;font-size:12px" onclick="ctlMap(\''+k+'\')">'+esc(c.device+' '+c.object)+'</button>';
  }
  return '<div class="ctlrow'+(ok||(!c.mapped&&!CTL.demo)?'':' dis')+'" id="ctlR-'+k+'" style="animation-delay:'+((i||0)*30)+'ms"><div><div class="nm">'+esc(c.label)+'</div><div class="hp">'+esc(c.help)+'</div></div>'+
    '<div class="cur"><b id="ctlCur-'+k+'">'+ctlFmt(c,cur)+'</b><span id="ctlSrc-'+k+'">'+ctlSrc(c)+'</span></div>'+
    '<div class="ed">'+ed+'</div><div class="ctlst" id="ctlSt-'+k+'">'+ctlStatus(c)+'</div></div>';
}
function ctlSrc(c){
  if(CTL.demo)return ctlHeld(c)?'held by you (demo)':c.kind==='sp'?'setpoint':'BAS in control';
  if(!c.current)return c.mapped?'waiting for a reading':'';
  return (c.current.src==='bas'?'read from BAS ':'plant reading ')+ctlAgo(c.current.ts);
}
function ctlStatus(c){
  const l=CTL.demo?CTL_DEMO_LOG.find(x=>x.key===c.key):c.last;if(!l)return ctlHeld(c)?'<span class="chip held">HELD BY APP</span>':'';
  const what=l.action==='release'?'Auto':ctlFmt(c,l.value);
  const lab={pending:'WAITING FOR HVAC PC',sent:'WRITING',done:'DONE',failed:'FAILED',expired:'EXPIRED',cancelled:'CANCELLED'}[l.status]||l.status;
  let h='<span class="chip '+l.status+'">'+((l.status==='pending'||l.status==='sent')?'<span class="spin"></span> ':'')+lab+'</span>'+
    '<span>'+esc(what)+' by '+esc(l.requested_by||'')+' '+esc(ctlAgo(l.created_at))+'</span>';
  if(l.result&&(l.status==='failed'||l.status==='expired'||l.status==='done'))h+='<span class="dim">· '+esc(l.result)+'</span>';
  if(l.status==='pending'&&!CTL.demo)h+='<button class="btn-2" style="padding:4px 10px;min-height:30px;font-size:12px" onclick="ctlCancel('+l.id+')">Cancel</button>';
  if(l.status==='done'&&l.prev!=null&&c.kind!=='bin'&&Math.abs(l.prev-(l.value==null?l.prev:l.value))>1e-6)h+='<button class="btn-2" style="padding:4px 10px;min-height:30px;font-size:12px" onclick="ctlAsk(\''+c.key+'\','+l.prev+',\'Put back to the earlier value\')">Put back to '+esc(ctlFmt(c,l.prev))+'</button>';
  if(ctlHeld(c)&&l.status!=='pending')h+='<span class="chip held">HELD BY APP</span>';
  return h;
}
function ctlLogHtml(){
  const L=CTL.log||[];if(!L.length)return '<div class="dim">No changes yet.</div>';
  return L.slice(0,25).map(l=>{const c0=ctlFind(l.key)||{label:l.label||l.key,kind:l.kind||'sp',units:l.units,step:l.step},occ=l.role==='cmd'||l.role==='force',c=Object.assign({},c0,{label:c0.ahu?c0.tag+' '+c0.label:c0.label});
    return '<div><b>'+esc(c.label)+'</b>: '+(l.action==='release'?(occ?'back to the schedule':'set to Auto'):(l.prev!=null&&c.kind!=='bin'?esc(ctlFmt(c,l.prev))+' → ':'')+esc(occ?(+l.value>=1?'Occupied':'Unoccupied'):ctlFmt(c,l.value)))+
      ' <span class="chip" style="font-size:11px;font-weight:800">'+esc(l.status)+'</span><div class="w">'+esc(l.requested_by||'')+' · '+esc(new Date(l.created_at).toLocaleString())+' · '+esc(l.reason||'')+(l.result?' · '+esc(l.result):'')+(l.object?' · '+esc(l.device+' '+l.object):'')+'</div></div>'}).join('');
}
function ctlRefreshVals(){
  if(!CTL||!$('ctlBody'))return;
  CTL.controls.forEach(c=>{const e=$('ctlCur-'+c.key);if(e)plTween(e,ctlFmt(c,ctlCur(c)));const s=$('ctlSrc-'+c.key);if(s)s.textContent=ctlSrc(c)});
}

/* ---------- air handlers ---------- */
function ctlAhuList(){const seen=new Map();(CTL.ahus||[]).forEach(c=>{if(!seen.has(c.ahu))seen.set(c.ahu,{dev:c.ahu,tag:c.tag,group:c.group})});return [...seen.values()]}
function ctlAhuSection(){
  const L=ctlAhuList();if(!L.length)return '';
  if(!L.some(a=>a.dev===CTL_AHU))CTL_AHU=L[0].dev;
  return '<div class="ctlg" id="ctlAhuG"><div class="eyebrow">Air handlers</div>'+
    '<div class="filters" style="margin-bottom:8px">'+L.map(a=>'<div class="'+(a.dev===CTL_AHU?'on':'')+'" onclick="CTL_AHU='+a.dev+';ctlAhuRedraw()">'+esc(a.tag)+'</div>').join('')+'</div>'+
    '<div id="ctlAhuRows">'+ctlAhuRows(CTL_AHU)+'</div></div>';
}
function ctlAhuRows(dev){
  const R=(CTL.ahus||[]).filter(c=>c.ahu===dev);if(!R.length)return '';
  const n=R.filter(c=>c.mapped).length;
  return (CTL.demo||n===R.length?'':'<div class="dim" style="font-size:12.5px;margin:0 2px 8px">'+n+' of '+R.length+' controls found on this controller'+(n<R.length&&CTL.can_map?'. Tap the object button to set the rest from Compass.':'. A manager can set the rest from Compass.')+'</div>')+
    R.map(ctlRowHtml).join('')+ctlDmpRows(dev);
}
function ctlDmpRows(dev){
  const D=(CTL.dampers||[]).filter(c=>c.ahu_dev===dev);if(!D.length)return '';
  const n=D.filter(c=>c.mapped).length;
  return '<div class="eyebrow" style="margin:14px 2px 6px">Zone dampers · '+D.length+' zones</div>'+
    '<div class="dim" style="font-size:12.5px;margin:0 2px 8px">0% is all cold deck air, 100% all hot deck. Holding a damper overrides the zone; Auto hands it back.'+
    (CTL.demo||n===D.length?'':' '+n+' of '+D.length+' damper outputs found'+(CTL.can_map?'; tap the object button to set the rest from Compass.':'.'))+'</div>'+
    D.map((c,i)=>{const z=typeof eqVals==='function'?eqVals().find(x=>x.id===c.zdmp):null,sp=z&&z.v?z.v.space:c.space;
      return ctlRowHtml(Object.assign({},c,{help:(sp!=null?'Space '+(+sp).toFixed(1)+'°F'+(z&&z.v&&z.v.space_sp!=null?' · setpoint '+(+z.v.space_sp).toFixed(1)+'°F':'')+'. ':'')+c.help}),i)}).join('');
}
function ctlAhuRedraw(){const g=$('ctlAhuG');if(g)g.outerHTML=ctlAhuSection();}
/* Used by the AHU detail sheet: the same rows, for one unit. */
async function ctlAhuPanel(dev,elId){
  const el=$(elId);if(!el)return;
  await ctlLoadQuiet();
  const box=$(elId);if(!box)return;
  if(!CTL||CTL.error){box.innerHTML='<div class="dim" style="font-size:13px">'+esc((CTL&&CTL.error)||'Controls not available')+'</div>';return}
  const g=CTL.gateway||{};
  box.innerHTML='<div class="ctlpc" style="margin-bottom:8px"><span class="ctlsw '+(CTL.enabled?'on':'off')+'"><i></i>Remote control '+(CTL.enabled?'ON':'OFF')+'</span> '+
    (CTL.demo?'<span class="dim">Demo: moves the simulation only.</span>':'HVAC PC <b>'+(g.online?'online':'offline')+'</b>')+'</div>'+
    (!CTL.enabled&&!CTL.demo?'<div class="dim" style="font-size:12.5px;margin-bottom:8px">An admin or manager turns remote control on at the top of Plant > Controls.</div>':'')+
    (ctlAhuRows(dev)||'<div class="dim">No controls for this unit yet. The BAS scanner has not sent its points.</div>');
  clearTimeout(ctlAhuPanel.t);
  if(!CTL.demo&&(CTL.ahus||[]).concat(CTL.dampers||[]).some(c=>(c.ahu===dev||c.ahu_dev===dev)&&c.last&&(c.last.status==='pending'||c.last.status==='sent')))
    ctlAhuPanel.t=setTimeout(async()=>{if(!$(elId))return;await ctlLoadQuiet();ctlAhuPanel(dev,elId)},3500);
}
async function ctlLoadQuiet(){
  try{CTL=await api('/plant/controls')}catch(e){CTL={error:e.message,controls:[],ahus:[],log:[]};return}
  if(PLMODE==='demo'){CTL.demo=true;CTL.enabled=true;CTL.gateway={online:true,writes_allowed:true};CTL.controls.forEach(c=>{c.mapped=true;c.object=c.object||'(demo)'});(CTL.ahus||[]).concat(CTL.dampers||[]).forEach(c=>{c.mapped=true;c.object=c.object||'(demo)'});CTL.log=CTL_DEMO_LOG}
}
function ctlAfter(){
  if(CTL_RETURN){const f=CTL_RETURN;CTL_RETURN=null;f();return}
  ctlDraw();
}

/* ---------- actions ---------- */
function ctlNudge(k,d){const c=ctlFind(k),e=$('ctlIn-'+k);let v=(+e.value||0)+d*c.step;v=plClamp(Math.round(v/c.step)*c.step,c.min,c.max);e.value=v.toFixed(c.step<1?1:0)}
function ctlAhuWarn(c,v,rel){
  if(rel)return '';
  const V=typeof plView==='function'?plView():{},oa=V.oaDb;
  if(c.zdmp)return 'The zone stays at this mix until you set it back to Auto.';
  if(c.role==='oa_dmp'&&v>=50&&oa!=null&&oa<40)return 'It is '+Math.round(oa)+'°F outside. A wide open damper can trip the freezestat and freeze the coils.';
  if(c.role==='oa_dmp'&&v>=60&&oa!=null&&oa>85)return 'Hot outside air at this position adds a lot of cooling load.';
  if(c.role==='oa_dmp'&&v===0)return 'No fresh air while it is held closed. Set it back to Auto when done.';
  if(c.role==='oa_min'&&v===0)return 'A 0% minimum means no ventilation air while occupied.';
  if(c.role==='fan_cmd'&&v===0)return 'The spaces this unit serves lose air until it goes back to Auto.';
  if(c.role==='chw_vlv'||c.role==='hw_vlv')return 'The valve stays here until you set it back to Auto.';
  return '';
}
function ctlWarn(c,k,v,rel){
  return {chw_pump:v===0?'The chiller trips on its flow switch if this pump stops while it runs.':'',cw_pump:v===0?'The water-cooled walk-in loses condenser water and trips on head pressure.':'',
    chiller_en:v===0?'The chiller stops and the building loses chilled water.':'',hw_pump:v===0?'The boilers lock out on no flow.':'',boiler_en:v===0?'No heat to the hot decks and fan coils.':'',
    tower_fan_sig:!rel?'The fan stays at this speed until you set it back to Auto.':'',tower_min:!rel&&v<60?'Under about 55°F to the chiller, the York trips on low evaporator pressure.':'',
    chw_sp:!rel&&v<42?'Low setpoints at light load drive low-temperature short cycling.':''}[k]||(c.ahu||c.zdmp?ctlAhuWarn(c,v,rel):'');
}
function ctlAsk(k,v,why){
  const c=ctlFind(k);if(!c)return;
  if((c.ahu||c.ahu_dev)&&$('ahCtl'))CTL_RETURN=()=>ahuOpen(c.ahu||c.ahu_dev);
  const rel=v==='auto';
  if(!rel&&c.kind!=='bin'&&(isNaN(v)||v<c.min||v>c.max)){toast('Allowed range is '+c.min+' to '+c.max+' '+(c.units||''));return}
  const cur=ctlCur(c);
  const big=rel?'Auto <small>(BAS program in control)</small>':(c.kind!=='bin'&&cur!=null?'<small>'+esc(ctlFmt(c,cur))+' →</small> ':'')+esc(ctlFmt(c,v));
  const warn=ctlWarn(c,k,v,rel);
  sheet('Change '+(c.ahu?c.tag+' ':'')+c.label,CTL.demo?'Demo · simulation only':'Writes to BAS '+c.device+' '+c.object+(c.priority?' at priority '+c.priority:''),
    '<div class="ctlbig">'+big+'</div>'+(warn?'<div class="note" style="background:#FBEBE9;color:var(--rose);margin:10px 0"><b>Heads up</b> '+esc(warn)+'</div>':'')+
    '<label class="fl">Why</label><textarea id="ctlWhy" rows="2" placeholder="Mild weather, troubleshooting, comfort call...">'+esc(why||'')+'</textarea>'+
    '<div class="ctlchips">'+['Mild weather','Energy savings','Troubleshooting','Comfort complaint','Testing','Back to normal'].map(t=>'<span onclick="$(\'ctlWhy\').value=\''+t+'\'">'+t+'</span>').join('')+'</div>'+
    (!CTL.demo&&!rel&&window.smHoldOpts?'<label class="fl" for="ctlHrs">Then</label><select id="ctlHrs">'+smHoldOpts(c.kind!=='sp')+'</select>':'')+
    '<button class="btn full" style="margin-top:12px" id="ctlGo" onclick="ctlSend(\''+k+'\','+(rel?'\'auto\'':v)+')">'+(CTL.demo?'Apply to demo':'Send to the BAS')+'</button>'+
    '<div class="dim" id="ctlErr" style="margin-top:8px;font-size:13px">'+(CTL.demo?'':'The HVAC PC picks this up within about 10 seconds, writes it, and reads it back.')+'</div>');
}
async function ctlSend(k,v){
  const why=($('ctlWhy').value||'').trim();
  if(why.length<3){$('ctlErr').innerHTML='<span style="color:var(--rose)">Say why, so the log makes sense later.</span>';return}
  const c=ctlFind(k),rel=v==='auto';
  if(CTL.demo){ctlDemoApply(c,v,why);closeSheet();ctlAfter();return}
  $('ctlGo').disabled=true;
  try{CTL=await api('/plant/controls/'+k,{method:'POST',body:rel?{action:'release',reason:why}:{value:v,reason:why,hours:$('ctlHrs')?$('ctlHrs').value:''}});closeSheet();toast('Sent. Waiting for the HVAC PC.');ctlAfter();ctlTimer();ctlWatch();if(typeof plRefresh==='function'&&TAB==='plant')try{plRefresh()}catch(e){}}
  catch(e){$('ctlGo').disabled=false;$('ctlErr').innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'}
}
function ctlDemoApply(c,v,why){
  const s=PLSIM;s.ov=s.ov||{};const rel=v==='auto',prev=ctlDemoCur(c.key);
  const entry={id:CTL_DEMO_ID++,key:c.key,action:rel?'release':'write',value:rel?null:v,prev,status:'pending',requested_by:(ME&&ME.name)||'You',reason:why,created_at:new Date().toISOString()};
  CTL_DEMO_LOG.unshift(entry);CTL.log=CTL_DEMO_LOG;ctlDraw();
  setTimeout(()=>{
    if(c.zdmp){if(rel)delete CTL_DEMO_DMP[c.zdmp];else CTL_DEMO_DMP[c.zdmp]=v}
    else if(c.ahu){const u=AHSIM&&AHSIM[c.ahu];if(u){u.ov=u.ov||{};if(rel)delete u.ov[c.role];else u.ov[c.role]=v}}
    else if(c.kind==='sp'){({chw_sp:()=>s.sp=v,tower_approach:()=>s.appr=v,tower_min:()=>s.twMin=v,phx_wb:()=>s.phxWb=v,hw_sp:()=>s.hwMax=v})[c.key]()}
    else if(rel)delete s.ov[c.key];else s.ov[c.key]=v;
    entry.status='done';entry.result=rel?'Released. The simulated BAS is back in control.':'Applied to the simulation.';
    plDemoLog('Controls: '+c.label+' '+(rel?'set to Auto':'set to '+ctlFmt(c,v))+' ('+why+')');
    ctlDraw();if((c.ahu||c.ahu_dev)&&$('ahCtl'))ctlAhuPanel(c.ahu||c.ahu_dev,'ahCtl');
  },1200);
}
async function ctlEnable(on){
  if(!confirm(on?'Turn on remote control? Admins, managers and techs will be able to change BAS setpoints and overrides from the app.':'Turn off remote control? Anything waiting to be sent is cancelled.'))return;
  try{CTL=await api('/plant/controls/enable',{method:'POST',body:{enabled:!!on}});ctlDraw()}catch(e){toast(e.message)}
}
async function ctlCancel(id){try{CTL=await api('/plant/commands/'+id+'/cancel',{method:'POST'});ctlDraw()}catch(e){toast(e.message)}}
function ctlMap(k){
  const c=ctlFind(k);
  if(c&&(c.ahu||c.ahu_dev)&&$('ahCtl'))CTL_RETURN=()=>ahuOpen(c.ahu||c.ahu_dev);
  sheet('BAS point for '+c.label,'Find it in Compass: open the point and note its object type and number',
    '<label class="fl">Device</label><input id="ctlDev" type="number" value="'+esc(c.device||120)+'"'+(c.ahu||c.zdmp?' disabled':'')+'>'+(c.point?'<div class="dim" style="font-size:12.5px;margin-top:4px">Now: '+esc(c.object+' · '+c.point)+(c.manual?' (set by hand)':' (found by name)')+'</div>':'')+
    '<label class="fl">Object</label><input id="ctlObj" placeholder="'+(c.kind==='bin'?'BO 3':'AV 23')+'" value="'+esc(c.object||'')+'">'+
    '<div class="dim" style="font-size:13px;margin-top:6px">'+(c.kind==='bin'?'On/off controls use a BO or BV.':'Setpoints are usually an AV. Overrides use an AO.')+' Leave it blank to unlink.</div>'+
    '<button class="btn full" style="margin-top:12px" onclick="ctlMapSave(\''+k+'\')">Save</button><div class="dim" id="ctlErr" style="margin-top:8px"></div>');
}
async function ctlMapSave(k){
  try{CTL=await api('/plant/controls/'+k+'/map',{method:'POST',body:{device:$('ctlDev').value,object:$('ctlObj').value}});closeSheet();ctlAfter();toast('Saved')}
  catch(e){$('ctlErr').innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'}
}
