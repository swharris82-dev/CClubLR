/* Heating and cooling setpoints, occupied and unoccupied, and schedules.
   One block used on every fan coil, zone, air handler and room sheet, and the
   Plant > Air side > Schedules screen.
   Live: the server works out the writes (setpoints.js) and the HVAC PC makes
   them, one at a time. Demo: changes go into the simulation only.
   Alerton's own controllers run the schedules. This screen shows them. */
let SUU={},SUT=null,SUB=null,SUE=null,SUD={},SUS=null,SUF='ahu',SUDS=null;
(function(){
  const s=document.createElement('style');
  s.textContent=
  '.suhd{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.suhd .eyebrow{margin:0}'+
  '#suBox{scroll-margin-top:128px}.suwhy{font-size:14px;color:var(--dim);margin:6px 0 0}'+
  '.suband{position:relative;height:58px;margin:16px 0 4px}.suband i{position:absolute;top:24px;height:10px;border-radius:5px}.suband .u{background:var(--raised)}.suband .o{background:var(--ok-line);opacity:.6}'+
  '.suband u{position:absolute;top:29px;width:17px;height:17px;margin:-8.5px 0 0 -8.5px;border-radius:50%;background:var(--ice);border:3px solid var(--panel);box-shadow:var(--e1)}.suband b{position:absolute;top:0;transform:translateX(-50%);font-size:13.5px;font-weight:700;white-space:nowrap}'+
  '.suband span{position:absolute;top:40px;font-size:13px;color:var(--dim);transform:translateX(-50%);font-variant-numeric:tabular-nums}'+
  '.surow{display:grid;grid-template-columns:1fr auto;gap:4px 12px;align-items:center;padding:13px 0;border-top:1px solid var(--edge)}.surow.one{grid-template-columns:1fr}.surow h4{margin:0;font-size:16px;font-weight:700}.surow h4 small{font-size:13px;font-weight:600;color:var(--ok);margin-left:8px}'+
  '.surow .v{display:flex;gap:26px;font-size:14px;color:var(--mid)}.surow .v span{white-space:nowrap}.surow .v b{display:block;font-size:27px;line-height:1.2;letter-spacing:-.5px;color:var(--text);font-variant-numeric:tabular-nums}.surow .btn-2{grid-row:1/3;grid-column:2;min-height:46px}'+
  '.surow .v .ic{width:17px;height:17px;margin-right:3px}.suh{color:var(--hws)}.suc{color:var(--chws)}'+
  '.suset{display:grid;grid-template-columns:1fr 54px 92px 54px;gap:8px;align-items:center;background:var(--deep);border-radius:14px;padding:11px 12px;margin-bottom:9px}.suset label{font-size:15.5px;font-weight:600}.suset label small{display:block;font-size:13px;font-weight:500;color:var(--dim)}'+
  '.suset button{width:54px;height:54px;border:0;border-radius:13px;background:var(--navy-tint);color:var(--ice);font-size:27px;font-weight:600;line-height:1;cursor:pointer}.suset button:active{background:var(--navy-tint-2)}.suset output{text-align:center;font-size:29px;font-weight:700;letter-spacing:-.7px;font-variant-numeric:tabular-nums}'+
  '.sulist{margin:6px 0 12px;border:1px solid var(--edge);border-radius:12px;padding:2px 14px}.sulist div{padding:10px 0;border-top:1px solid var(--edge);font-size:15px}.sulist div:first-child{border-top:0}.sulist small{display:block;font-size:13px;color:var(--dim)}'+
  '.suopt{display:flex;gap:12px;align-items:flex-start;width:100%;text-align:left;background:var(--panel);border:1.5px solid var(--edge-lit);border-radius:13px;padding:13px 14px;margin-bottom:8px;font:inherit;color:var(--text);cursor:pointer;min-height:56px}.suopt[aria-pressed=true]{border-color:var(--ice);background:var(--navy-tint)}'+
  '.suopt b{display:block;font-size:16px}.suopt small{display:block;font-size:14px;color:var(--mid);line-height:1.4}.suopt i{flex:none;width:20px;height:20px;border-radius:50%;border:2px solid var(--edge-lit);margin-top:1px}.suopt[aria-pressed=true] i{border:6px solid var(--ice)}'+
  '.suact{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}.panel>.suact .btn-2{flex:1 1 40%!important}.suact .btn{flex:1;min-height:50px}.suact .btn-2{min-height:50px}'+
  '.surm{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:10px 0;border:0;border-top:1px solid var(--edge);border-radius:0;background:none;text-align:left;font:inherit;color:var(--text);cursor:pointer}.surm>span:first-child{flex:1;min-width:0}.surm b{display:block;font-size:16px;font-weight:600}.surm small{display:block;font-size:14px;color:var(--dim);line-height:1.4}'+
  '.suoc{display:inline-flex;align-items:center;gap:4px;font-size:13px;font-weight:600;color:var(--ice)}.suoc.un{color:var(--dim)}.suoc .ic{width:15px;height:15px}.eqc .suoc,.ahc .suoc{color:var(--night-text);margin-top:3px}.eqc .suoc.un,.ahc .suoc.un{color:var(--night-mid)}'+
  '.suwk{display:block;width:100%;height:22px;margin-top:7px}.suwk rect{fill:var(--c1)}.suwk .t{fill:var(--raised)}.suwk .n{fill:var(--none-bg)}'+
  '.sudays{display:grid;grid-template-columns:repeat(7,1fr);font-size:13px;color:var(--dim);margin:2px 0 -4px;text-align:center}.sudays b{color:var(--text)}'+
  '.sugrid{display:grid;grid-template-columns:38px 1fr;gap:5px 9px;align-items:center;font-size:13.5px;color:var(--mid);margin:12px 0 4px}.sugrid svg{width:100%;height:15px;display:block}.sugrid .ax{display:flex;justify-content:space-between;font-size:12px;color:var(--dim)}.sugrid rect{fill:var(--c1)}.sugrid .t{fill:var(--raised)}.sugrid .n{fill:var(--none-bg)}'+
  '.suun{font-size:14.5px;line-height:1.5;margin:6px 0 0;color:var(--mid)}.suun b{color:var(--text)}'+
  '.sued{display:grid;grid-template-columns:44px 1fr;gap:8px;align-items:start;padding:10px 0;border-top:1px solid var(--edge);font-size:15px}.sued>b{padding-top:12px}.sut{display:grid;grid-template-columns:1fr 1fr 44px;gap:8px;align-items:center;margin-bottom:8px}.sut input{margin:0;min-height:46px;padding:0 8px;min-width:0}.sued button{min-height:44px;border:0;border-radius:11px;background:var(--raised);color:var(--mid);cursor:pointer;font:inherit;font-size:14px;font-weight:600;padding:0 13px}.sut button{padding:0}.sued .off{padding:11px 0 9px;color:var(--dim)}.sued .ac{display:flex;gap:8px;flex-wrap:wrap}'+
  '.such{border-top:1px solid var(--edge);padding:10px 0;font-size:15px}.such:first-child{border-top:0}.such b{display:block}.such s{color:var(--dim)}.sustep{display:flex;gap:10px;align-items:flex-start;padding:11px 0;border-top:1px solid var(--edge);font-size:15.5px;line-height:1.45}.sustep:first-of-type{border-top:0}.sustep .ic{flex:none;margin-top:2px}.sustep.ok{color:var(--ok)}'+
  '.supt{display:grid;grid-template-columns:1fr;gap:4px;padding:10px 0;border-top:1px solid var(--edge)}.supt b{font-size:15px}.supt small{font-size:13px;color:var(--dim)}.supt select{width:100%;min-height:46px}';
  document.head.appendChild(s);
})();
const SUMOON='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.6A8.2 8.2 0 1 1 9.4 4a6.6 6.6 0 0 0 10.6 10.6z"/></svg>';
const suT=v=>v==null?'--':(Math.round(v*2)/2).toFixed(1).replace(/\.0$/,'')+'°';
const suWord=on=>on==null?'':on?'Occupied':'Unoccupied';
/* Small tag for cards and lists; the chip is the same thing with a fill. */
function suTag(on){return on==null?'':'<span class="suoc'+(on?'':' un')+'">'+(on?LK.icon('people'):SUMOON)+suWord(on)+'</span>'}
function suChip(on){return on==null?'<span class="st none">'+LK.icon('none')+'Not reported</span>':'<span class="st '+(on?'info':'none')+'">'+(on?LK.icon('people'):SUMOON)+suWord(on)+'</span>'}
const suOcc=v=>v===1?true:v===0?false:null; // a reading; mode numbers above 1 mean different things on different controllers
const suAgo=ts=>typeof plAgo==='function'?plAgo(ts):'';

/* ---------- demo ---------- */
function suDemoState(eid,base){
  const d=SUD[eid]=SUD[eid]||{sp:base.sp,ho:1,co:1,uh:64,uc:80,cmd:null,timer:0};
  return d;
}
function suDemoUnit(eid,lite){
  const ahu=eid.startsWith('ahu.'),e=ahu?ahuVals().find(a=>'ahu.'+a.dev===eid):eqVals().find(x=>x.id===eid);if(!e)return null;
  const v=e.v||{},noroom=ahu&&/DOAS/.test(e.tag),mz=ahu&&e.mz,slave=/slave/i.test(e.name||'');
  const d=suDemoState(eid,{sp:v.space_sp!=null?Math.round(v.space_sp*2)/2:72}),none=noroom||mz;
  const occupied=none?{sp:null,heat:null,cool:null}:{sp:d.sp,ho:d.ho,co:d.co,heat:d.sp-d.ho,cool:d.sp+d.co},un=none?{heat:null,cool:null,can:false}:{heat:d.uh,cool:d.uc,can:true};
  const on=suOcc(v.occ),u={eid,kind:ahu?'ahu':e.kind,tag:e.tag,name:e.name,building:e.building,dev:e.dev,ahu:e.ahu||null,slave,mode:none?'none':'offset',noroom,occupied,unoccupied:un,
    space:v.space!=null&&v.space>20&&v.space<120?v.space:null,command:{can:noroom?'':'both',timer:!ahu,timer_max:9.5},notes:SETPLAN.notes(occupied,un),pending:0,last:d.last||null,
    occ:{on,why:d.timer>0?'After-hours timer, '+d.timer+(d.timer===1?' hour':' hours')+' left':d.cmd!=null?'Set from this app by you':'',held:d.cmd!=null}};
  if(!lite){u.gate={enabled:true,online:true,capable:true,can_write:true,can_map:false,why:''};u.rooms=mz?eqVals().filter(z=>z.kind==='zone'&&z.ahu===e.dev).map(z=>suDemoUnit(z.id,true)):[]}
  return u;
}
/* The demo's own readings follow what was set here. */
(function(){
  const fix=(eid,v,isA)=>{const d=SUD[eid];if(!d||!v)return v;const o=Object.assign({},v);
    if(d.cmd!=null)o.occ=d.cmd;if(d.timer>0)o.occ=1;
    if(!isA){const on=o.occ!==0;o.space_sp=d.sp;o.htg_sp=on?d.sp-d.ho:d.uh;o.clg_sp=on?d.sp+d.co:d.uc;o.unocc_htg_sp=d.uh;o.unocc_clg_sp=d.uc}
    return o};
  if(typeof eqVals==='function'){const f=eqVals;eqVals=function(){const L=f.apply(this,arguments);return PLMODE!=='demo'?L:L.map(e=>SUD[e.id]&&SUD[e.id].touched?Object.assign({},e,{v:fix(e.id,e.v)}):e)}}
  if(typeof ahuVals==='function'){const f=ahuVals;ahuVals=function(){const L=f.apply(this,arguments);return PLMODE!=='demo'?L:L.map(a=>SUD['ahu.'+a.dev]&&SUD['ahu.'+a.dev].touched?Object.assign({},a,{v:fix('ahu.'+a.dev,a.v,true)}):a)}}
})();

/* ---------- the block on a unit's sheet ---------- */
function suPanel(eid){return '<div class="panel" id="suBox" data-eid="'+esc(eid)+'"><div class="eyebrow">Temperature settings</div><div class="dim" style="font-size:14px"><span class="spin"></span> Loading</div></div>'}
/* Alarms come first on a sheet and can run long, so the settings get a way down. */
const suJump=()=>'<button class="btn-2" style="width:100%;min-height:48px;margin-bottom:14px" onclick="$(\'suBox\').scrollIntoView({behavior:\'smooth\',block:\'start\'})">'+LK.icon('thermometer')+'Temperature settings'+LK.icon('down')+'</button>';
async function suLoad(eid,back){
  if(back)SUB=back;
  if(PLMODE==='demo')SUU[eid]=suDemoUnit(eid);
  else try{SUU[eid]=await api('/plant/setpoints/'+encodeURIComponent(eid))}catch(e){SUU[eid]={error:e.message}}
  suDraw(eid);
  clearTimeout(SUT);const u=SUU[eid];
  if(u&&$('suBox')&&(u.pending||(u.rooms||[]).some(r=>r.pending)))SUT=setTimeout(()=>{if($('suBox')&&$('suBox').dataset.eid===eid)suLoad(eid)},3500);
}
function suDraw(eid){const b=$('suBox');if(b&&b.dataset.eid===eid)b.innerHTML=suHtml(SUU[eid])}
function suBand(u){
  const o=u.occupied,n=u.unoccupied,t=u.space,has=o.heat!=null&&o.cool!=null;if(!has)return '';
  const L=[o.heat,o.cool,n.heat,n.cool,t].filter(x=>x!=null),a=Math.min(...L)-3,z=Math.max(...L)+3,x=v=>((v-a)/(z-a)*100).toFixed(1),seg=(c,p,q)=>'<i class="'+c+'" style="left:'+x(p)+'%;width:'+(x(q)-x(p)).toFixed(1)+'%"></i>';
  const on=u.occ.on!==false,p=on?[o.heat,o.cool]:n.can?[n.heat,n.cool]:[],close=p.length&&(p[1]-p[0])/(z-a)<.13;
  return '<div class="suband" role="img" aria-label="'+(t!=null?'Room '+suT(t)+'. ':'')+'Occupied '+suT(o.heat)+' to '+suT(o.cool)+(n.can?', unoccupied '+suT(n.heat)+' to '+suT(n.cool):'')+'">'+(n.can?seg('u',n.heat,n.cool):'')+seg('o',o.heat,o.cool)+
    (close?'<span style="left:'+x((p[0]+p[1])/2)+'%">'+suT(p[0]).slice(0,-1)+' to '+suT(p[1])+'</span>':p.map(v=>'<span style="left:'+x(v)+'%">'+suT(v)+'</span>').join(''))+
    (t!=null?'<u style="left:'+x(t)+'%"></u><b style="left:'+Math.max(12,Math.min(88,x(t)))+'%">Room '+(Math.round(t*10)/10).toFixed(1)+'°</b>':'')+'</div>';
}
const suHC=(h,c)=>'<div class="v"><span>'+LK.icon('flame').replace('class="ic','class="suh ic')+'Heat to<b>'+suT(h)+'</b></span><span>'+LK.icon('snow').replace('class="ic','class="suc ic')+'Cool to<b>'+suT(c)+'</b></span></div>';
function suLastHtml(u){
  const l=u.last;if(!l||PLMODE==='demo')return '';
  const age=Date.now()-Date.parse(l.created_at);
  if(u.pending)return '<div class="note n-sys" style="margin-top:12px"><span class="spin"></span> Change on its way to the unit'+(u.gate&&!u.gate.online?'. The HVAC PC is not answering right now.':'')+'</div>';
  if(age>24*3600e3)return '';
  const f=u.failed||(['failed','expired'].includes(l.status)?l:null);
  return f?'<div class="note n-warn" style="margin-top:12px"><b>The last change did not all go through.</b> <span data-noi18n>'+esc(f.result||'')+'</span></div>':l.status==='done'?'<p class="suwhy">Last changed '+esc(suAgo(l.done_at))+' by <span data-noi18n>'+esc(l.requested_by||'')+'</span></p>':'';
}
function suHtml(u){
  if(!u)return '<div class="eyebrow">Temperature settings</div><div class="dim">No reading from this unit yet.</div>';
  if(u.error)return '<div class="eyebrow">Temperature settings</div><div class="dim">'+esc(u.error)+'</div>';
  const g=u.gate||{},can=!g.why&&g.can_write,o=u.occupied,n=u.unoccupied,id="'"+esc(u.eid)+"'",on=u.occ.on,
    btn=(set,l)=>can?'<button class="btn-2" onclick="suEdit('+id+',\''+set+'\')" aria-label="'+l+'">Change</button>':'',tag=x=>on===x?'<small>In use now</small>':'';
  let h='<div class="suhd"><div class="eyebrow">Temperature settings</div>'+suChip(on)+'</div>'+(u.occ.why?'<p class="suwhy" data-noi18n>'+esc(u.occ.why)+'</p>':'')+(u.occ.until?'<p class="suwhy">Goes back '+esc(new Date(u.occ.until).toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'}))+'</p>':'');
  if(g.why)h+='<div class="note n-sys" style="margin-top:12px">'+esc(g.why)+'</div>';
  if(u.slave)return h+'<p class="suwhy">This zone follows its master zone, so its own setpoints do nothing. Change the master.</p>';
  if(u.noroom)h+='<p class="suwhy">'+esc(u.tag)+' makes outside air for other units, so it has no room setpoint. Its supply air setpoint is under Remote control.</p>';
  else if((u.rooms||[]).length){
    const R=u.rooms,ok=R.filter(r=>!r.slave&&r.unoccupied.can),miss=R.filter(r=>!r.slave&&!r.unoccupied.can);
    h+='<p class="suwhy">Each room on this air handler keeps its own setpoints. Tap one to change it.</p><div style="margin-top:8px">'+R.filter(r=>!r.slave).map(r=>'<button class="surm" onclick="eqOpen(\''+esc(r.eid)+'\')"><span><b data-noi18n>'+esc(suName(r))+'</b><small>'+(r.occupied.heat!=null?'<span>Occupied '+suT(r.occupied.heat)+' to '+suT(r.occupied.cool)+'</span>':r.occupied.sp!=null?'<span>Setpoint '+suT(r.occupied.sp)+'</span>':'<span>No setpoint matched yet</span>')+
      (r.unoccupied.can?' · <span>Unoccupied '+suT(r.unoccupied.heat)+' to '+suT(r.unoccupied.cool)+'</span>':'')+(r.pending?' · <span>Change on its way</span>':'')+'</small></span>'+suTag(r.occ.on)+LK.icon('right')+'</button>').join('')+'</div>'+
      (can&&ok.length>1?'<button class="btn-2" style="width:100%;min-height:48px;margin-top:10px" onclick="suBulk('+id+')">Set unoccupied temperatures for all '+ok.length+' rooms</button>':'')+
      (miss.length?'<p class="suwhy">'+miss.length+(miss.length===1?' room has':' rooms have')+' no unoccupied setpoints matched yet. Open the room to choose its points.</p>':'')+(R.some(r=>r.slave)?'<p class="suwhy">Zones that follow another zone are left out: <span data-noi18n>'+esc(R.filter(r=>r.slave).map(r=>r.tag).join(', '))+'</span>.</p>':'');
  }else{
    h+=suBand(u)+
      (u.mode==='none'?'<div class="surow one"><h4>Occupied</h4><div class="suwhy" style="margin:0">No setpoint the app can change is matched for '+esc(u.tag)+' yet.</div></div>'
      :'<div class="surow"><h4>Occupied'+tag(true)+'</h4>'+(o.heat!=null?suHC(o.heat,o.cool):'<div class="v"><span>Setpoint<b>'+suT(o.sp)+'</b></span></div>')+btn('occupied','Change occupied temperatures')+'</div>')+
      '<div class="surow'+(n.can?'':' one')+'"><h4>Unoccupied'+tag(false)+'</h4>'+(n.can||n.heat!=null||n.cool!=null?suHC(n.heat,n.cool):'<div class="suwhy" style="margin:0">No unoccupied setpoints the app can change are matched for '+esc(u.tag)+' yet.</div>')+(n.can?btn('unoccupied','Change unoccupied temperatures'):'')+'</div>'+
      (u.notes||[]).map(x=>'<div class="note n-warn" style="margin-top:4px">'+esc(x)+'</div>').join('');
  }
  if(!u.noroom&&(u.command.can||u.command.timer))h+='<div class="surow"><h4>Occupied or unoccupied</h4><div class="suwhy" style="margin:0">'+(u.occ.held?'Set from this app':'Runs on its own schedule or its controller setting')+'</div>'+btn('occupancy','Change occupied or unoccupied')+'</div>';
  else if(!u.noroom&&on!=null)h+='<div class="surow one"><h4>Occupied or unoccupied</h4><div class="suwhy" style="margin:0">The app can show this but has no point to change it on this unit.</div></div>';
  h+=suLastHtml(u);
  if(g.can_map&&!(u.rooms||[]).length&&!u.noroom&&PLMODE!=='demo')h+='<button class="btn-2" style="margin-top:12px;min-height:44px" onclick="suPoints('+id+')">Choose the BAS points</button>';
  return h;
}
const suTitle=u=>u.tag+' · '+(typeof rmClean==='function'&&!/^Zone /.test(rmClean(u.tag,u.name))?rmClean(u.tag,u.name):u.name);
const suName=u=>typeof rmClean==='function'?(()=>{const n=rmClean(u.tag,u.name);return n===u.tag||/^Zone /.test(n)?n:n+' · '+u.tag})():u.tag+' '+u.name;
function suBack(eid){const f=SUB;if(f)f();else if(eid.startsWith('ahu.'))ahuOpen(+eid.slice(4));else eqOpen(eid)}

/* ---------- change sheets ---------- */
function suEdit(eid,set){
  const u=SUU[eid];if(!u)return;
  SUE={eids:[eid],eid,set,u,mode:'',note:'',hrs:''};
  if(set==='occupancy')return suOccSheet();
  if(set==='occupied'&&u.mode==='single')SUE.sp=u.occupied.sp;else Object.assign(SUE,{heat:set==='occupied'?u.occupied.heat:u.unoccupied.heat,cool:set==='occupied'?u.occupied.cool:u.unoccupied.cool});
  suTempSheet();
}
function suBulk(eid){
  const u=SUU[eid],R=u.rooms.filter(r=>!r.slave&&r.unoccupied.can),mid=k=>{const a=R.map(r=>r.unoccupied[k]).sort((x,y)=>x-y);return a[Math.floor(a.length/2)]};
  SUE={eids:R.map(r=>r.eid),eid,set:'unoccupied',u,heat:mid('heat'),cool:mid('cool'),note:'',hrs:'',bulk:R};suTempSheet();
}
function suTempSheet(){
  const E=SUE,L=SETPLAN.LIM,occ=E.set==='occupied',hl=occ?L.heat:L.uheat,cl=occ?L.cool:L.ucool;
  const row=(k,l,lim,ic)=>'<div class="suset"><label>'+l+'<small>'+lim[0]+' to '+lim[1]+'°</small></label><button onclick="suStep(\''+k+'\',-.5)" aria-label="'+l+', down half a degree">−</button><output id="su-'+k+'">'+suT(E[k])+'</output><button onclick="suStep(\''+k+'\',.5)" aria-label="'+l+', up half a degree">+</button></div>';
  sheet(E.bulk?'All rooms on '+E.u.tag:suTitle(E.u),occ?'Occupied temperatures':'Unoccupied temperatures',
    '<div id="suF">'+(E.bulk?'<p class="dim" style="margin:0 0 12px;font-size:15px">'+E.bulk.length+' rooms get the same unoccupied temperatures: <span data-noi18n>'+esc(E.bulk.map(suName).join(', '))+'</span>.</p>':'')+
    (E.sp!=null?row('sp','Setpoint',L.sp):row('heat','Heat to',hl)+row('cool','Cool to',cl))+
    '<div id="suNote"></div>'+
    (occ&&PLMODE!=='demo'&&E.u.mode!=='direct'?'<label class="fl" for="suH">Then</label><select id="suH" onchange="SUE.hrs=this.value">'+smHoldOpts(false)+'</select>':'')+
    '<label class="fl" for="suW">Note (optional)</label><input id="suW" maxlength="200" placeholder="Members said it was warm at lunch" oninput="SUE.note=this.value">'+
    '<div id="suErr" role="alert" style="color:var(--late);font-size:14.5px;margin-top:8px"></div><div class="suact"><button class="btn-2" onclick="suBack(SUE.eid)">Back</button><button class="btn" id="suGo" onclick="suReview()">Review change</button></div></div>');
  suWarn();
}
/* Moving one temperature into the other pushes it along, so they never cross. */
function suStep(k,d){
  const E=SUE,L=SETPLAN.LIM,occ=E.set==='occupied',lim={heat:occ?L.heat:L.uheat,cool:occ?L.cool:L.ucool,sp:L.sp},c=(x,l)=>Math.max(l[0],Math.min(l[1],x));
  const v=c(SETPLAN.half(E[k]+d),lim[k]);if(v===E[k]){toast('This one goes from '+lim[k][0]+' to '+lim[k][1]+'°');return}
  E[k]=v;
  if(k==='heat'&&E.cool-v<L.gap)E.cool=c(v+L.gap,lim.cool);if(k==='cool'&&v-E.heat<L.gap)E.heat=c(v-L.gap,lim.heat);
  ['heat','cool','sp'].forEach(x=>{const o=$('su-'+x);if(o)o.textContent=suT(E[x])});$('suErr').textContent='';suWarn();
}
function suWarn(){
  const E=SUE,b=$('suNote');if(!b||E.sp!=null||E.bulk)return;
  const o=E.set==='occupied'?E:E.u.occupied,n=E.set==='unoccupied'?E:E.u.unoccupied;
  b.innerHTML=SETPLAN.notes(o,n,E.set==='unoccupied'?'unocc':'').map(x=>'<div class="note n-warn" style="margin:2px 0 8px">'+esc(x)+'</div>').join('');
}
function suOccSheet(){
  const E=SUE,u=E.u,c=u.command,opt=(k,t,s)=>'<button class="suopt" aria-pressed="'+(E.mode===k)+'" onclick="suPick(\''+k+'\')"><i></i><span><b>'+t+'</b><small>'+s+'</small></span></button>';
  E.mode=E.mode||'';
  const hold='<label class="fl" for="suH">Then</label><select id="suH" onchange="SUE.hrs=this.value">'+smHoldOpts(true).replace(/Back to Auto after/g,'Back to the schedule after')+'</select><p class="dim" style="font-size:13.5px;margin:6px 0 0">The app puts it back. If the HVAC PC or the internet is down at that time, it stays as is until they are back.</p>';
  sheet(suTitle(u),'Occupied or unoccupied',
    '<div id="suF">'+(c.timer?opt('timer','Occupied for a while','Starts the unit\'s own after-hours timer. It counts down in the controller, so it ends on time even if the internet is out.'):'')+
    (E.mode==='timer'?'<select id="suHr" aria-label="How long" style="margin:0 0 10px" onchange="SUE.hours=+this.value">'+[1,2,3,4,6,8].filter(h=>h<=c.timer_max).map(h=>'<option value="'+h+'"'+(E.hours===h?' selected':'')+'>'+h+(h===1?' hour':' hours')+'</option>').join('')+'</select>':'')+
    (c.can?opt('occupied','Occupied','Holds the occupied temperatures.'):'')+(c.can==='both'?opt('unoccupied','Unoccupied','Holds the unoccupied temperatures.'):'')+
    (c.can?opt('schedule','Follow the schedule','Takes this app\'s setting off and lets the building controls decide.'):'')+
    (E.mode==='occupied'||E.mode==='unoccupied'?(PLMODE!=='demo'?hold:'')+'<div class="note n-sys" style="margin-top:10px">If a schedule also runs this unit, its next start or stop time can change this back.</div>':'')+
    (E.mode==='schedule'?'<div class="note n-warn">If no schedule runs this unit, it goes to whatever its controller is set to without one. Check it after a minute.</div>':'')+
    '<div id="suErr" role="alert" style="color:var(--late);font-size:14.5px;margin-top:8px"></div><div class="suact"><button class="btn-2" onclick="suBack(SUE.eid)">Back</button><button class="btn" id="suGo" '+(E.mode?'':'disabled')+' onclick="suReview()">Review change</button></div></div>');
}
function suPick(k){SUE.mode=k;SUE.hrs='';SUE.hours=k==='timer'?2:undefined;suOccSheet()}
const suBody=(E,preview)=>({eids:E.eids,set:E.set,heat:E.heat,cool:E.cool,sp:E.sp,mode:E.mode,hours:E.hours,for_hours:E.hrs,note:E.note,preview});
/* Same plan the server makes, for the demo. */
function suDemoPlan(E){
  const lines=[],lab={sp:'Occupied setpoint',ho:'Heating offset',co:'Cooling offset',uh:'Unoccupied heating setpoint',uc:'Unoccupied cooling setpoint'};
  E.eids.forEach(id=>{const u=suDemoUnit(id,true),d=SUD[id];
    if(E.set==='occupancy'){lines.push({unit:u.tag,eid:id,label:E.mode==='timer'?'After-hours timer':'Occupied or unoccupied',role:E.mode==='timer'?'timer':'cmd',to:E.mode==='timer'?E.hours:E.mode==='occupied'?1:E.mode==='unoccupied'?0:null,release:E.mode==='schedule'});return}
    const r=E.set==='occupied'?SETPLAN.occupied(d,E.heat,E.cool):SETPLAN.unoccupied({heat:d.uh,cool:d.uc},E.heat,E.cool);if(r.error)throw new Error(r.error);
    r.writes.forEach(w=>lines.push({unit:u.tag,eid:id,label:lab[w.role],role:w.role,from:d[w.role],to:w.value}))});
  return {lines,notes:[]};
}
function suLineTxt(l){
  if(l.release)return 'back to the schedule';if(l.role==='cmd'||l.role==='force')return l.to>=1?'Occupied':'Unoccupied';
  if(l.role==='timer')return l.to+(l.to===1?' hour':' hours');
  const f=v=>l.role==='ho'||l.role==='co'?(Math.round(v*10)/10)+'°':suT(v);return (l.from!=null?f(l.from)+' to ':'')+f(l.to);
}
async function suReview(){
  const E=SUE,g=$('suGo');g.disabled=true;$('suErr').textContent='';let r;
  try{r=PLMODE==='demo'?suDemoPlan(E):await api('/plant/setpoints',{method:'POST',body:suBody(E,true)})}catch(e){g.disabled=false;$('suErr').textContent=e.message;return}
  if(!r.lines.length){g.disabled=false;$('suErr').textContent='That is what it is set to now.';return}
  const many=E.eids.length>1,head=E.set==='occupancy'?{timer:'Occupied for '+E.hours+(E.hours===1?' hour':' hours'),occupied:'Occupied',unoccupied:'Unoccupied',schedule:'Follow the schedule'}[E.mode]:E.sp!=null?'Setpoint '+suT(E.sp):'Heat to '+suT(E.heat)+', cool to '+suT(E.cool);
  $('suF').innerHTML='<div class="ctlbig" style="margin:4px 0 2px;font-size:26px">'+head+'</div><p class="dim" style="text-align:center;margin:0 0 12px;font-size:15px">'+(E.set==='occupancy'?'':E.set==='occupied'?'When occupied':'When unoccupied')+(E.hrs?(E.set==='occupancy'?'':', ')+'for '+(+E.hrs)+(+E.hrs===1?' hour':' hours'):'')+'</p>'+
    (r.notes||[]).map(x=>'<div class="note n-warn" style="margin-bottom:8px">'+esc(x)+'</div>').join('')+
    '<div class="fl">'+(PLMODE==='demo'?'What changes in the unit':'What gets written to the building controls')+'</div><div class="sulist">'+r.lines.map(l=>'<div>'+(many?'<span data-noi18n>'+esc(l.unit)+'</span> ':'')+'<span>'+esc(l.label)+'</span>: <b>'+suLineTxt(l)+'</b>'+(l.object?'<small data-noi18n>BAS '+esc(l.device+' '+l.object+(l.point?' · '+l.point:''))+'</small>':'')+'</div>').join('')+'</div>'+
    '<div id="suErr" role="alert" style="color:var(--late);font-size:14.5px"></div><div class="suact"><button class="btn-2" onclick="'+(E.set==='occupancy'?'suOccSheet()':'suTempSheet()')+'">Back</button><button class="btn" id="suGo" onclick="suSend()">'+(PLMODE==='demo'?'Apply to demo':'Send to the BAS')+'</button></div>'+
    '<p class="dim" style="font-size:13.5px;margin:10px 0 0">'+(PLMODE==='demo'?'Demo: nothing is sent to the building controls.':'The HVAC PC writes these one at a time and reads each one back.')+'</p>';
}
async function suSend(){
  const E=SUE,b=$('suGo');b.disabled=true;
  if(PLMODE==='demo'){
    suDemoPlan(E).lines.forEach(l=>{const d=SUD[l.eid];d.touched=true;if(l.role==='timer')d.timer=l.to;else if(l.role==='cmd'){d.cmd=l.to;if(l.to!==1)d.timer=0}else{d[l.role]=l.to;if(l.role==='sp'&&typeof RMSP!=='undefined')RMSP[l.eid]=l.to}});
    toast('Demo changed');suBack(E.eid);if(typeof plRefresh==='function')try{plRefresh()}catch(e){}return;
  }
  try{await api('/plant/setpoints',{method:'POST',body:suBody(E,false)});toast('Sent. Waiting for the HVAC PC.');suBack(E.eid)}
  catch(e){b.disabled=false;$('suErr').textContent=e.message}
}
/* A manager can pick any point by hand when the names don't say it. */
async function suPoints(eid){
  const u=SUU[eid];sheet(suTitle(u),'BAS points for these settings','<div id="suPts"><span class="spin"></span></div>');
  let P;try{P=(await api('/plant/setpoints/'+encodeURIComponent(eid)+'/points')).points}catch(e){$('suPts').textContent=e.message;return}
  if(!$('suPts'))return;
  $('suPts').innerHTML='<p class="dim" style="margin:0 0 6px;font-size:15px">Found by name. If one is wrong or empty, pick the right point here. Compare the value with Compass first.</p>'+u.points.map(p=>{
    const L=P.filter(q=>p.types.includes(q.obj.split(' ')[0]));
    return '<label class="supt"><b>'+esc(p.label)+'</b><select onchange="suMap(\''+esc(eid)+'\',\''+p.role+'\',this.value)"><option value="">'+(p.obj?'None':'Not found, choose one')+'</option>'+(p.manual?'<option value="auto">Find it by name again</option>':'')+L.map(q=>'<option data-noi18n value="'+esc(q.obj)+'"'+(q.obj===p.obj?' selected':'')+'>'+esc(q.obj+' · '+(q.name||'no name')+(q.value!=null?' · '+Math.round(q.value*10)/10:''))+'</option>').join('')+'</select><small>'+(p.manual?'Chosen by hand':p.obj?'Found by name':'')+'</small></label>'}).join('')+
    '<div class="suact"><button class="btn" onclick="suBack(\''+esc(eid)+'\')">Done</button></div>';
}
async function suMap(eid,role,v){try{SUU[eid]=await api('/plant/setpoints/'+encodeURIComponent(eid)+'/map',{method:'POST',body:v==='auto'?{role,auto:1}:{role,obj:v||null}});toast('Saved')}catch(e){toast(e.message)}suPoints(eid)}

/* ---------- Plant > Air side > Schedules ---------- */
const SUDAY=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const suMin=t=>+t.slice(0,2)*60+ +t.slice(3);
const suClock=m=>{if(m>=1440||m===0)return 'midnight';if(m===720)return 'noon';const h=Math.floor(m/60),n=m%60;return (h%12||12)+(n?':'+String(n).padStart(2,'0'):'')+(h<12?' AM':' PM')};
function suSpans(ev){const L=(ev||[]).slice().sort((a,b)=>a[0]<b[0]?-1:1),out=[];let s=null;for(const [t,v] of L){if(v>=1){if(s==null)s=suMin(t)}else if(s!=null){out.push([s,suMin(t)]);s=null}}if(s!=null)out.push([s,1440]);return out.filter(x=>x[1]>x[0])}
function suWeekText(w){ // days with the same hours are said once
  const T=SUDAY.map((d,i)=>{const s=suSpans(w[i]);return s.length?s.map(x=>x[0]===0&&x[1]===1440?'all day':suClock(x[0])+' to '+suClock(x[1])).join(', '):'unoccupied all day'}),out=[];
  T.forEach((t,i)=>{const l=out[out.length-1];if(l&&l.t===t&&l.b===i-1)l.b=i;else out.push({a:i,b:i,t})});
  return out.map(g=>(g.a===0&&g.b===6?'Every day':g.a===g.b?SUDAY[g.a]:SUDAY[g.a]+(g.b===g.a+1?' and ':' to ')+SUDAY[g.b])+': '+g.t);
}
const suBars=(w)=>'<div class="sugrid">'+SUDAY.map((d,i)=>'<span>'+d+'</span><svg viewBox="0 0 1440 10" preserveAspectRatio="none" aria-hidden="true"><rect class="t" width="1440" height="10"/>'+suSpans(w[i]).map(s=>'<rect x="'+s[0]+'" width="'+(s[1]-s[0])+'" height="10"/>').join('')+'</svg>').join('')+'<span></span><div class="ax"><span>12 AM</span><span>6</span><span>12 PM</span><span>6</span><span>12 AM</span></div></div>';
function suSchedView(){setTimeout(suSchedLoad,0);return '<div id="suS"><div class="panel"><span class="spin"></span> <span class="dim">Loading schedules</span></div></div>'}
function suDemoSched(){
  const day=(a,b)=>[[a,1],[b,0]],wk=(d,e)=>[d,d,d,d,d,e,e],all=eqVals().filter(e=>e.kind==='fcu'||e.kind==='zone').map(e=>e.id).concat(ahuVals().map(a=>'ahu.'+a.dev)).map(id=>suDemoUnit(id,true)).filter(u=>u&&!u.slave);
  if(!SUDS){
    const by=f=>all.filter(f).map(u=>u.eid),kit=u=>/kitchen|pastry|cafe/i.test(u.name),din=u=>!kit(u)&&(u.kind==='ahu'||u.kind==='zone'),gym=u=>!kit(u)&&u.kind==='fcu';
    SUDS=[{id:'s1',name:'Kitchens',week:wk(day('05:00','22:30'),day('05:00','23:30')),eids:by(kit),how:'points'},{id:'s2',name:'Dining and lounges',week:wk(day('06:00','23:00'),day('06:00','24:00')),eids:by(din),how:'points'},{id:'s3',name:'Fitness Center',week:wk(day('04:30','21:30'),day('06:00','19:00')),eids:by(gym),how:'points'}];
  }
  const start=Math.floor(Date.now()/3600e3)-167,H={};
  SUDS.forEach((s,k)=>s.eids.forEach((id,j)=>{H[id]=Array.from({length:168},(_,i)=>{const t=new Date((start+i)*3600e3),m=t.getHours()*60+30,w=s.week[(t.getDay()+6)%7];if(id==='fcu.201086')return 0;if(j===2&&k===1)return 1;return suSpans(w).some(x=>m>=x[0]&&m<x[1])?1:0})}));
  SUDS.forEach(s=>{s.can_edit=true;s.blocked='';s.others=[];s.back=s.last&&!s.last.undo&&s.last.status==='done'?1:null});
  return {units:all,hours:{start:start*3600e3,units:H},schedules:SUDS,gate:{can_map:true,why:''},editing:{mode:'on',can:true,why:'',demo:true}};
}
let SUPOLL=0;
async function suSchedLoad(){
  if(PLMODE==='demo')SUS=suDemoSched();else try{SUS=await api('/plant/schedules')}catch(e){SUS={error:e.message}}
  suSchedDraw();
}
/* While a change is on its way, look again every few seconds. */
function suSchedPoll(){clearTimeout(SUPOLL);if(PLMODE!=='demo'&&SUS&&(SUS.schedules||[]).some(s=>s.busy))SUPOLL=setTimeout(()=>{if($('suS'))suSchedLoad()},5000)}
const suUnitsOf=s=>{const U=Object.fromEntries(SUS.units.map(u=>[u.eid,u]));return s.eids.map(e=>U[e]?suName(U[e]):e).concat(s.others||[])};
/* The last change to one schedule, and what came of it. */
function suEditLine(s){
  const e=s.last;if(!e)return '';const A=(SUS.editing||{}).can,what=e.undo?'Old hours put back':'Hours changed';
  const st={pending:['none','Waiting for the HVAC PC'],sent:['info','Being written now'],done:['ok',what],failed:['late','Change did not go through'],unsure:['late','No answer yet'],expired:['soon','Not sent'],cancelled:['none','Cancelled']}[e.status]||['none',e.status];
  return '<div class="suwhy" style="margin-top:10px"><span class="st '+st[0]+'">'+LK.icon(st[0]==='ok'?'check':st[0]==='late'||st[0]==='soon'?'alert':'clock')+st[1]+'</span> <span data-noi18n>'+esc(e.by||'')+'</span>'+(e.at?', '+suAgo(e.at):'')+(e.reason&&!e.undo?'<br><span data-noi18n>'+esc(e.reason)+'</span>':'')+(e.result&&e.status!=='done'?'<br>'+esc(e.result):'')+'</div>'+
    (e.status==='pending'&&A?'<div class="suact"><button class="btn-2" style="flex:1" onclick="suEditCancel('+e.id+')">Cancel this change</button></div>':'');
}
/* Whether hours can be changed from here, and how to get there. */
function suEditCard(){
  const E=SUS.editing||{},t=SUS.schedules.find(s=>s.id===E.test);if(E.demo||!SUS.schedules.length)return '';
  const w=E.mode==='on'?'<p class="suwhy">On. Changes are written into the building controls, which keep running the schedules on their own.</p>':E.mode==='test'?'<p class="suwhy">Being tested on <b data-noi18n>'+esc(t?t.name:'')+'</b>. The others can only be changed in Compass until the test passes.</p>':'<p class="suwhy">Off. Change the hours in Compass for now.</p>';
  return '<div class="panel"><div class="suhd"><div class="eyebrow">Changing hours from here</div><span class="st '+(E.mode==='on'?'ok':E.mode==='test'?'info':'none')+'">'+LK.icon(E.mode==='on'?'check':E.mode==='test'?'clock':'none')+(E.mode==='on'?'On':E.mode==='test'?'Testing':'Off')+'</span></div>'+w+(E.can&&E.why&&E.mode!=='off'?'<p class="suwhy">'+esc(E.why)+'</p>':'')+
    (E.can?'<div class="suact"><button class="btn-2" style="flex:1" onclick="suSetup()">'+(E.mode==='off'?'Set up':E.mode==='test'?'Open the test':'Settings')+'</button><button class="btn-2" style="flex:1" onclick="suReread()">Read from controls</button></div>':'')+'</div>';
}
function suWeekStrip(a,start){
  if(!a)return '<p class="suwhy">No history yet</p>';
  let h='';for(let i=0;i<a.length;){let j=i+1;const v=a[i]==null?'n':a[i]>=.5?'o':'t';while(j<a.length&&(a[j]==null?'n':a[j]>=.5?'o':'t')===v)j++;if(v!=='t')h+='<rect class="'+(v==='n'?'n':'')+'" x="'+i+'" width="'+(j-i)+'" height="10"/>';i=j}
  return '<svg class="suwk" viewBox="0 0 '+a.length+' 10" preserveAspectRatio="none" role="img" aria-label="Occupied '+Math.round(a.filter(x=>x>=.5).length/a.filter(x=>x!=null).length*100||0)+'% of the last 7 days"><rect class="t" width="'+a.length+'" height="10"/>'+h+'</svg>';
}
function suSchedDraw(){
  const b=$('suS');if(!b||!SUS)return;if(SUS.error){b.innerHTML='<div class="panel">'+esc(SUS.error)+'</div>';return}
  const U=SUS.units,on=U.filter(u=>u.occ.on===true).length,off=U.filter(u=>u.occ.on===false).length,na=U.length-on-off,held=U.filter(u=>u.occ.held).length,S=SUS.schedules,name=Object.fromEntries(U.map(u=>[u.eid,u])),g=SUS.gate||{},demo=PLMODE==='demo';
  const left=S.length?U.filter(u=>!S.some(s=>s.eids.includes(u.eid))):[];
  let h='<div class="rmsum"><h2>'+(on+off?on+' of '+(on+off)+' units are occupied now':'No unit has reported occupied or unoccupied yet')+'</h2><p>'+[off?'<span>'+off+' unoccupied</span>':'',held?'<span>'+held+' set from this app</span>':'',na?'<span>'+na+' not reported</span>':''].filter(Boolean).join(' · ')+'</p></div>';
  h+='<div class="sec-h">Schedules'+(S.length?' <b>'+S.length+'</b>':'')+'</div>';
  h+=suEditCard()+(S.length?S.map(s=>'<div class="panel"><div class="suhd"><div class="eyebrow" data-noi18n>'+esc(s.name)+'</div>'+(s.value!=null?suChip(s.value>=1):'')+'</div>'+suBars(s.week)+suWeekText(s.week).map(t=>'<p class="suwhy" style="margin-top:3px">'+t+'</p>').join('')+(s.exceptions?'<p class="suwhy">'+s.exceptions+(s.exceptions===1?' holiday or special day':' holidays or special days')+' set in Compass</p>':'')+
      '<p class="suun">'+(s.eids.length?'Runs <b>'+s.eids.length+(s.eids.length===1?' unit':' units')+'</b>: <span data-noi18n>'+esc(s.eids.map(e=>name[e]?name[e].tag:e).join(', '))+'</span>'+(s.how==='name'?'. Matched by name, so check it.':''):'The app does not know which units this runs yet.')+(s.others&&s.others.length?' It also writes to: <span data-noi18n>'+esc(s.others.join(', '))+'</span>.':'')+'</p>'+suEditLine(s)+((SUS.editing||{}).mode!=='off'&&(SUS.editing||{}).can&&s.blocked?'<p class="suwhy">'+esc(s.blocked)+'</p>':'')+
      '<div class="suact">'+(s.can_edit?'<button class="btn-2" style="flex:1" onclick="suHours(\''+esc(s.id)+'\')">Change hours</button>':'')+(s.can_edit&&s.back?'<button class="btn-2" style="flex:1" onclick="suPutBack(\''+esc(s.id)+'\')">Put back old hours</button>':'')+(g.can_map?'<button class="btn-2" style="flex:1" onclick="suShare(\''+esc(s.id)+'\')">Units on it</button>':'')+'</div></div>').join('')+
      (left.length?'<p class="suwhy" style="margin:0 2px 14px">'+left.length+(left.length===1?' unit is':' units are')+' not on a schedule the app knows: <span data-noi18n>'+esc(left.map(u=>u.tag).join(', '))+'</span></p>':'')
    :'<div class="panel"><p style="margin:0;font-size:15.5px">The building controls run the schedules. The app has not read their hours yet. Run <b data-noi18n>update_2027_01_02.bat</b> on the HVAC PC once to bring them in.</p></div>');
  const K=[['ahu','Air handlers'],['fcu','Fan coils'],['zone','Zones'],['held','Set from this app']],L=U.filter(u=>SUF==='held'?u.occ.held:u.kind===SUF),H=SUS.hours,now=new Date(),d0=new Date(H.start);
  h+='<div class="sec-h">When units were occupied, last 7 days</div><div class="filters" style="margin-bottom:10px">'+K.map(([k,l])=>'<div class="'+(SUF===k?'on':'')+'" onclick="SUF=\''+k+'\';suSchedDraw()">'+l+'</div>').join('')+'</div><div class="panel">';
  const names=[];for(let i=0;i<7;i++){const t=new Date(H.start+(i*24+12)*3600e3);names.push((i===6?'<b>':'')+t.toLocaleDateString([],{weekday:'short'})+(i===6?'</b>':''))}
  h+=L.length?'<div class="sudays">'+names.map(n=>'<span>'+n+'</span>').join('')+'</div>'+L.map(u=>'<button class="surm" onclick="suUnit(\''+esc(u.eid)+'\')"><span><span style="display:flex;justify-content:space-between;gap:10px"><b data-noi18n>'+esc(suName(u))+'</b>'+suTag(u.occ.on)+'</span>'+suWeekStrip(H.units[u.eid],H.start)+'</span></button>').join(''):'<div class="dim">Nothing here right now.</div>';
  b.innerHTML=h+'</div>';suSchedPoll();
}
function suUnit(eid){
  const u=SUS.units.find(x=>x.eid===eid),S=SUS.schedules.filter(s=>s.eids.includes(eid)),a=SUS.hours.units[eid],st=SUS.hours.start;let g='';
  if(a){const D={};a.forEach((v,i)=>{const t=new Date(st+i*3600e3),k=t.toDateString();(D[k]=D[k]||{t,h:{}}).h[t.getHours()]=v});
    g='<div class="sugrid">'+Object.values(D).slice(-7).map(d=>'<span>'+d.t.toLocaleDateString([],{weekday:'short'})+'</span><svg viewBox="0 0 24 10" preserveAspectRatio="none" aria-hidden="true"><rect class="t" width="24" height="10"/>'+Object.entries(d.h).map(([h,v])=>v==null?'<rect class="n" x="'+h+'" width="1.02" height="10"/>':v>=.5?'<rect x="'+h+'" width="1.02" height="10"/>':'').join('')+'</svg>').join('')+'<span></span><div class="ax"><span>12 AM</span><span>6</span><span>12 PM</span><span>6</span><span>12 AM</span></div></div>'}
  sheet(suTitle(u),[u.tag,u.building].filter(Boolean).join(' · '),suPanel(eid)+'<div class="panel"><div class="eyebrow">Occupied hours, last 7 days</div>'+(g||'<p class="suwhy">No history yet</p>')+(S.length?'<p class="suun">On schedule: <b data-noi18n>'+esc(S.map(s=>s.name).join(', '))+'</b></p>':'')+'</div>'+
    '<button class="btn-2" style="width:100%;min-height:48px" onclick="SUB=null;suBack(\''+esc(eid)+'\')">Open '+esc(u.tag)+'</button>');
  suLoad(eid,()=>{suUnit(eid);if(PLVIEW==='sched')suSchedLoad()});
}
function suShare(id){
  const s=SUS.schedules.find(x=>x.id===id);
  sheet('Units on '+s.name,'Tick every unit this schedule runs','<div class="sulist">'+SUS.units.map(u=>'<div><label style="display:flex;gap:12px;align-items:center;min-height:30px"><input type="checkbox" class="suck" value="'+esc(u.eid)+'" '+(s.eids.includes(u.eid)?'checked':'')+' style="width:22px;height:22px;margin:0;min-height:0"><span data-noi18n>'+esc(suName(u))+'</span></label></div>').join('')+'</div><p class="dim" style="font-size:14px">This only tells the app which units share it. It changes nothing in the building controls.</p><div class="suact"><button class="btn" onclick="suShareSave(\''+esc(id)+'\')">Save</button></div>');
}
async function suShareSave(id){
  const eids=[...document.querySelectorAll('.suck:checked')].map(x=>x.value);
  if(PLMODE==='demo'){SUDS.find(s=>s.id===id).eids=eids;closeSheet();suSchedLoad();return}
  try{SUS=await api('/plant/schedules/units',{method:'POST',body:{id,eids}});closeSheet();toast('Saved');suSchedDraw()}catch(e){toast(e.message)}
}
/* Editing hours. A day can have more than one occupied time. */
const suT24=m=>{m=Math.min(m,1439);return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
const suEv=w=>w.map(d=>d.flatMap(([a,b])=>[[suT24(a),1],[b>=1440?'24:00':suT24(b),0]]));
const suSch=id=>SUS.schedules.find(x=>x.id===id);
function suHours(id,keep){
  const s=suSch(id);if(!keep)SUE={id,note:'',expect:s.week,w:SUDAY.map((_,i)=>suSpans(s.week[i]).map(x=>x.slice()))};
  sheet('Hours for '+s.name,'When these units are occupied','<div id="suDays"></div><div class="suact" style="margin-top:4px"><button class="btn-2" style="flex:1;min-height:46px" onclick="suCopy()">Copy Monday to Friday</button></div><p class="suwhy">For midnight at the end of a day, use 11:59 PM.</p>'+(s.exceptions?'<p class="suwhy">Holidays and special days stay as they are in Compass.</p>':'')+'<div id="suErr" role="alert" style="color:var(--late);font-size:14.5px;margin-top:8px"></div><div class="suact"><button class="btn-2" onclick="closeSheet()">Back</button><button class="btn" onclick="suHoursReview()">Review change</button></div>');
  suDays();
}
function suDays(){
  $('suDays').innerHTML=SUE.w.map((L,i)=>'<div class="sued"><b>'+SUDAY[i]+'</b><div>'+L.map((x,k)=>'<div class="sut"><input type="time" aria-label="'+SUDAY[i]+' start" value="'+(x[0]==null?'':suT24(x[0]))+'" onchange="suTime('+i+','+k+',0,this.value)"><input type="time" aria-label="'+SUDAY[i]+' stop" value="'+(x[1]==null?'':suT24(x[1]))+'" onchange="suTime('+i+','+k+',1,this.value)"><button aria-label="Remove this time from '+SUDAY[i]+'" onclick="SUE.w['+i+'].splice('+k+',1);suDays()">'+'<span aria-hidden="true" style="font-size:22px;line-height:1">&times;</span></button></div>').join('')+(L.length?'':'<div class="off">Unoccupied all day</div>')+(L.length<4?'<div class="ac"><button onclick="suAdd('+i+')">'+(L.length?'Add another time':'Add hours')+'</button></div>':'')+'</div></div>').join('');
}
function suTime(i,k,e,v){SUE.w[i][k][e]=v?(e&&v==='23:59'?1440:suMin(v)):null}
function suAdd(i){const L=SUE.w[i],end=L.length?L[L.length-1][1]:null;L.push(L.length?(end!=null&&end<1320?[end+60,Math.min(end+180,1440)]:[null,null]):[360,1320]);suDays()}
function suCopy(){for(let i=1;i<5;i++)SUE.w[i]=SUE.w[0].map(x=>x.slice());suDays()}
function suHoursBad(w){
  for(let i=0;i<7;i++){const L=w[i].slice().sort((a,b)=>a[0]-b[0]);
    for(let k=0;k<L.length;k++){if(L[k][0]==null||L[k][1]==null)return SUDAY[i]+': fill in both times, or remove that line.';if(L[k][0]>=L[k][1])return SUDAY[i]+': the stop time has to be after the start time.';if(k&&L[k][0]<=L[k-1][1])return SUDAY[i]+': two occupied times overlap or touch. Make them one.'}}
  return '';
}
const suDayTxt=L=>L.length?L.map(x=>x[0]===0&&x[1]>=1440?'all day':suClock(x[0])+' to '+suClock(x[1])).join(', '):'unoccupied all day';
function suHoursReview(){
  const s=suSch(SUE.id),e=suHoursBad(SUE.w);if(e){$('suErr').textContent=e;return}
  SUE.w=SUE.w.map(L=>L.slice().sort((a,b)=>a[0]-b[0]));
  if(JSON.stringify(SUE.w)===JSON.stringify(SUDAY.map((_,i)=>suSpans(s.week[i])))){$('suErr').textContent='Those are the hours it has now.';return}
  suReviewHours(s,SUE.w,false);
}
function suPutBack(id){const s=suSch(id);SUE={id,back:s.back};suReviewHours(s,SUDAY.map((_,i)=>suSpans(s.last.old[i])),true)}
/* Both ways in end here: every day that changes, and every unit it changes. */
function suReviewHours(s,w,back){
  const demo=PLMODE==='demo',old=SUDAY.map((_,i)=>suSpans(s.week[i])),ch=SUDAY.map((d,i)=>[d,old[i],w[i]]).filter(x=>JSON.stringify(x[1])!==JSON.stringify(x[2])),N=suUnitsOf(s),none=w.every(d=>!d.length);
  sheet((back?'Put back hours for ':'Hours for ')+s.name,'Check before it changes','<div class="sulist" style="padding:4px 14px">'+ch.map(x=>'<div class="such"><b>'+x[0]+': '+suDayTxt(x[2])+'</b><small>Now '+suDayTxt(x[1])+'</small></div>').join('')+'</div>'+suBars(suEv(w))+
    '<div class="note n-warn" style="margin:14px 0"><b>'+(N.length===1?'This runs 1 unit.':N.length+' units share this schedule.')+'</b> '+(N.length===1?'It changes:':'All of them change:')+' <span data-noi18n>'+esc(N.join(', '))+'</span></div>'+
    (none?'<div class="note n-warn" style="margin:0 0 14px">With these hours the units are never occupied.</div>':'')+
    (back?'':'<label for="suNote">Note, optional</label><input id="suNote" maxlength="200" value="'+esc(SUE.note||'')+'" oninput="SUE.note=this.value">')+
    (demo?'':'<p class="suwhy">The HVAC PC saves the old hours first, writes the new ones, and reads them back. If they don\'t match, it puts the old hours back.</p>')+
    '<div id="suErr" role="alert" style="color:var(--late);font-size:14.5px;margin-top:8px"></div><div class="suact"><button class="btn-2" onclick="'+(back?'closeSheet()':'suHours(SUE.id,1)')+'">Back</button><button class="btn" id="suGo" onclick="suHoursSave('+(back?1:0)+')">'+(demo?'Apply to demo':back?'Put back old hours':'Change these hours')+'</button></div>'+(demo?'<p class="dim" style="font-size:13.5px;margin:10px 0 0">Demo: nothing is sent to the building controls.</p>':''));
}
async function suHoursSave(back){
  const b=$('suGo');b.disabled=true;
  if(PLMODE==='demo'){const s=SUDS.find(x=>x.id===SUE.id),old=s.week;s.week=back?s.last.old:suEv(SUE.w);s.last={id:1,status:'done',by:'Demo',at:new Date().toISOString(),reason:SUE.note||'',undo:!!back,old,week:s.week};closeSheet();toast('Demo changed');suSchedLoad();return}
  try{SUS=await api('/plant/schedules/'+(back?'back':'hours'),{method:'POST',body:back?{id:SUE.id,edit:SUE.back}:{id:SUE.id,week:SUE.w,expect:SUE.expect,note:SUE.note}});closeSheet();toast('Sent. Waiting for the HVAC PC.');suSchedDraw()}
  catch(e){b.disabled=false;$('suErr').textContent=e.message}
}
async function suEditCancel(id){try{SUS=await api('/plant/schedules/cancel',{method:'POST',body:{edit:id}});suSchedDraw()}catch(e){toast(e.message)}}
async function suReread(){try{await api('/plant/schedules/read',{method:'POST',body:{}});toast('Asked the HVAC PC. New hours show here in a few minutes.')}catch(e){toast(e.message)}}
/* Turning it on: one real test first, with someone who can see Compass. */
function suSetup(){
  const E=SUS.editing,t=suSch(E.test),step=(ok,h)=>'<div class="sustep'+(ok?' ok':'')+'">'+LK.icon(ok?'check':'none')+'<span>'+h+'</span></div>',off='<button class="btn-2" style="flex:1" onclick="suMode({mode:\'off\'})">Turn off</button>',err='<div id="suErr" role="alert" style="color:var(--late);font-size:14.5px;margin-top:8px"></div>';
  if(E.mode==='on')return sheet('Changing hours from here','On','<p style="font-size:15.5px;margin:0 0 4px">Admins and managers can change schedule hours. Every change is listed on its schedule.</p>'+(E.by?'<p class="suwhy">Turned on by <span data-noi18n>'+esc(E.by)+'</span>, '+suAgo(E.at)+'</p>':'')+err+'<div class="suact">'+off+'</div>');
  if(E.mode==='test')return sheet('Test on '+(t?t.name:''),'Have Compass open beside this',
    step(E.changed,'Change its hours by a few minutes here.')+step(false,'Look at the same schedule in Compass. It should show the new hours.')+step(E.back,'Put the old hours back here.')+
    (E.changed&&E.back?'<label style="display:flex;gap:12px;align-items:center;min-height:48px;font-size:15.5px;margin-top:8px"><input type="checkbox" id="suCmp" style="width:22px;height:22px;margin:0;min-height:0"><span>Compass showed the new hours, and then the old ones</span></label>':'')+(E.changed&&!E.back?'<p class="suwhy">Put the old hours back before you turn this off.</p>':'')+(E.why?'<p class="suwhy">'+esc(E.why)+'</p>':'')+err+
    '<div class="suact">'+off+(E.changed&&E.back?'<button class="btn" onclick="suMode({mode:\'on\',compass:$(\'suCmp\').checked})">Turn on for all</button>':'<button class="btn" onclick="closeSheet()">Go to the schedule</button>')+'</div>');
  const L=SUS.schedules.filter(s=>!s.blocked).sort((a,b)=>suUnitsOf(a).length-suUnitsOf(b).length);
  sheet('Changing hours from here','Test it on one schedule first','<p style="font-size:15.5px;margin:0 0 10px">Pick one that runs a single unit, where a few minutes either way bothers nobody. Only that one can be changed until the test passes.</p>'+(E.why?'<div class="note n-warn" style="margin:0 0 12px">'+esc(E.why)+'</div>':'')+
    (L.length?L.slice(0,12).map(s=>'<button class="suopt" aria-pressed="false" data-id="'+esc(s.id)+'" onclick="document.querySelectorAll(\'.suopt\').forEach(x=>x.setAttribute(\'aria-pressed\',x===this))"><i></i><span><b data-noi18n>'+esc(s.name)+'</b><small data-noi18n>'+esc(suUnitsOf(s).join(', '))+'</small></span></button>').join(''):'<p class="suwhy">No schedule is ready to test. Use Units on it to say what each one runs.</p>')+err+
    '<div class="suact"><button class="btn-2" onclick="closeSheet()">Back</button>'+(L.length&&!E.why?'<button class="btn" onclick="suTestPick()">Start the test</button>':'')+'</div>');
}
function suTestPick(){const p=document.querySelector('.suopt[aria-pressed=true]');if(!p){$('suErr').textContent='Choose a schedule first.';return}suMode({mode:'test',sched:p.dataset.id})}
async function suMode(b){try{SUS=await api('/plant/schedules/mode',{method:'POST',body:b});closeSheet();toast(b.mode==='off'?'Turned off':b.mode==='on'?'Turned on':'Test started');suSchedDraw()}catch(e){$('suErr').textContent=e.message}}
