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
  '.suact{display:flex;gap:10px;margin-top:12px}.suact .btn{flex:1;min-height:50px}.suact .btn-2{min-height:50px}'+
  '.surm{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:10px 0;border:0;border-top:1px solid var(--edge);border-radius:0;background:none;text-align:left;font:inherit;color:var(--text);cursor:pointer}.surm>span:first-child{flex:1;min-width:0}.surm b{display:block;font-size:16px;font-weight:600}.surm small{display:block;font-size:14px;color:var(--dim);line-height:1.4}'+
  '.suoc{display:inline-flex;align-items:center;gap:4px;font-size:13px;font-weight:600;color:var(--ice)}.suoc.un{color:var(--dim)}.suoc .ic{width:15px;height:15px}.eqc .suoc,.ahc .suoc{color:var(--night-text);margin-top:3px}.eqc .suoc.un,.ahc .suoc.un{color:var(--night-mid)}'+
  '.suwk{display:block;width:100%;height:22px;margin-top:7px}.suwk rect{fill:var(--c1)}.suwk .t{fill:var(--raised)}.suwk .n{fill:var(--none-bg)}'+
  '.sudays{display:grid;grid-template-columns:repeat(7,1fr);font-size:13px;color:var(--dim);margin:2px 0 -4px;text-align:center}.sudays b{color:var(--text)}'+
  '.sugrid{display:grid;grid-template-columns:38px 1fr;gap:5px 9px;align-items:center;font-size:13.5px;color:var(--mid);margin:12px 0 4px}.sugrid svg{width:100%;height:15px;display:block}.sugrid .ax{display:flex;justify-content:space-between;font-size:12px;color:var(--dim)}.sugrid rect{fill:var(--c1)}.sugrid .t{fill:var(--raised)}.sugrid .n{fill:var(--none-bg)}'+
  '.suun{font-size:14.5px;line-height:1.5;margin:6px 0 0;color:var(--mid)}.suun b{color:var(--text)}'+
  '.sued{display:grid;grid-template-columns:44px 1fr 1fr 46px;gap:8px;align-items:center;margin-bottom:8px;font-size:15px}.sued input{margin:0;min-height:46px;padding:0 8px;min-width:0}.sued button{min-height:46px;border:0;border-radius:11px;background:var(--raised);color:var(--mid);cursor:pointer;font:inherit;font-size:13px;font-weight:700}.sued.off input{opacity:.35}.sued.off button{background:var(--ice);color:#fff}'+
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
  return {units:all,hours:{start:start*3600e3,units:H},schedules:SUDS,gate:{can_map:true,why:''}};
}
async function suSchedLoad(){
  if(PLMODE==='demo')SUS=suDemoSched();else try{SUS=await api('/plant/schedules')}catch(e){SUS={error:e.message}}
  suSchedDraw();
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
  h+=S.length?S.map(s=>'<div class="panel"><div class="suhd"><div class="eyebrow" data-noi18n>'+esc(s.name)+'</div>'+(s.value!=null?suChip(s.value>=1):'')+'</div>'+suBars(s.week)+suWeekText(s.week).map(t=>'<p class="suwhy" style="margin-top:3px">'+t+'</p>').join('')+(s.exceptions?'<p class="suwhy">'+s.exceptions+(s.exceptions===1?' holiday or special day':' holidays or special days')+' set in Compass</p>':'')+
      '<p class="suun">'+(s.eids.length?'Runs <b>'+s.eids.length+(s.eids.length===1?' unit':' units')+'</b>: <span data-noi18n>'+esc(s.eids.map(e=>name[e]?name[e].tag:e).join(', '))+'</span>'+(s.how==='name'?'. Matched by name, so check it.':''):'The app does not know which units this runs yet.')+'</p>'+
      '<div class="suact">'+(demo?'<button class="btn-2" style="flex:1" onclick="suHours(\''+esc(s.id)+'\')">Change hours</button>':'')+(g.can_map?'<button class="btn-2" style="flex:1" onclick="suShare(\''+esc(s.id)+'\')">Units on it</button>':'')+'</div></div>').join('')+
      (demo?'':'<p class="suwhy" style="margin:0 2px 14px">The building controls run these. Change the hours in Compass for now.</p>')+
      (left.length?'<p class="suwhy" style="margin:0 2px 14px">'+left.length+(left.length===1?' unit is':' units are')+' not on a schedule the app knows: <span data-noi18n>'+esc(left.map(u=>u.tag).join(', '))+'</span></p>':'')
    :'<div class="panel"><p style="margin:0;font-size:15.5px">The building controls run the schedules. The app has not read their hours yet. Run <b data-noi18n>update_2027_01_02.bat</b> on the HVAC PC once to bring them in.</p></div>';
  const K=[['ahu','Air handlers'],['fcu','Fan coils'],['zone','Zones'],['held','Set from this app']],L=U.filter(u=>SUF==='held'?u.occ.held:u.kind===SUF),H=SUS.hours,now=new Date(),d0=new Date(H.start);
  h+='<div class="sec-h">When units were occupied, last 7 days</div><div class="filters" style="margin-bottom:10px">'+K.map(([k,l])=>'<div class="'+(SUF===k?'on':'')+'" onclick="SUF=\''+k+'\';suSchedDraw()">'+l+'</div>').join('')+'</div><div class="panel">';
  const names=[];for(let i=0;i<7;i++){const t=new Date(H.start+(i*24+12)*3600e3);names.push((i===6?'<b>':'')+t.toLocaleDateString([],{weekday:'short'})+(i===6?'</b>':''))}
  h+=L.length?'<div class="sudays">'+names.map(n=>'<span>'+n+'</span>').join('')+'</div>'+L.map(u=>'<button class="surm" onclick="suUnit(\''+esc(u.eid)+'\')"><span><span style="display:flex;justify-content:space-between;gap:10px"><b data-noi18n>'+esc(suName(u))+'</b>'+suTag(u.occ.on)+'</span>'+suWeekStrip(H.units[u.eid],H.start)+'</span></button>').join(''):'<div class="dim">Nothing here right now.</div>';
  b.innerHTML=h+'</div>';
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
/* Editing hours, sample only until he decides how far this goes. */
function suHours(id,w){
  const s=SUDS.find(x=>x.id===id);SUE={id,week:w||s.week.map(d=>d.map(e=>e.slice()))};
  sheet('Hours for '+s.name,'When these units are occupied',SUDAY.map((d,i)=>{const p=suSpans(SUE.week[i])[0],t=m=>String(Math.floor(Math.min(m,1439)/60)).padStart(2,'0')+':'+String(Math.min(m,1439)%60).padStart(2,'0');
    return '<div class="sued'+(p?'':' off')+'" id="suD'+i+'"><b>'+d+'</b><input type="time" aria-label="'+d+' start" value="'+t(p?p[0]:360)+'"'+(p?'':' disabled')+'><input type="time" aria-label="'+d+' stop" value="'+t(p?p[1]:1320)+'"'+(p?'':' disabled')+'><button aria-pressed="'+!p+'" aria-label="'+d+' unoccupied all day" onclick="suClosed('+i+')">Off</button></div>'}).join('')+
    '<button class="btn-2" style="min-height:44px" onclick="suCopy()">Copy Monday to Friday</button><div id="suErr" role="alert" style="color:var(--late);font-size:14.5px;margin-top:8px"></div><div class="suact"><button class="btn-2" onclick="closeSheet()">Back</button><button class="btn" onclick="suHoursReview()">Review change</button></div>');
}
function suClosed(i){const r=$('suD'+i),off=!r.classList.contains('off');r.classList.toggle('off',off);r.querySelector('button').setAttribute('aria-pressed',off);r.querySelectorAll('input').forEach(x=>x.disabled=off)}
function suCopy(){const m=$('suD0'),v=[...m.querySelectorAll('input')].map(x=>x.value),off=m.classList.contains('off');for(let i=1;i<5;i++){const r=$('suD'+i);r.querySelectorAll('input').forEach((x,k)=>x.value=v[k]);if(r.classList.contains('off')!==off)suClosed(i)}}
function suHoursReview(){
  const s=SUDS.find(x=>x.id===SUE.id),w=SUDAY.map((d,i)=>{const r=$('suD'+i);if(r.classList.contains('off'))return [];const [a,b]=[...r.querySelectorAll('input')].map(x=>x.value);return [[a,1],[b==='23:59'?'24:00':b,0]]});
  const bad=w.findIndex(d=>d.length&&!(d[0][0]&&d[1][0]&&d[0][0]<d[1][0]));if(bad>=0){$('suErr').textContent=SUDAY[bad]+': the stop time has to be after the start time.';return}
  SUE.week=w;const U=Object.fromEntries(SUS.units.map(u=>[u.eid,u]));
  sheet('Hours for '+s.name,'Check before it changes',suBars(w)+suWeekText(w).map(t=>'<p class="suwhy" style="margin-top:3px">'+t+'</p>').join('')+'<div class="note n-warn" style="margin:14px 0"><b>'+s.eids.length+' units share this schedule.</b> All of them change: <span data-noi18n>'+esc(s.eids.map(e=>U[e]?suName(U[e]):e).join(', '))+'</span></div><div class="suact"><button class="btn-2" onclick="suHours(SUE.id,SUE.week)">Back</button><button class="btn" onclick="suHoursSave()">Apply to demo</button></div><p class="dim" style="font-size:13.5px;margin:10px 0 0">Demo: nothing is sent to the building controls.</p>');
}
function suHoursSave(){SUDS.find(x=>x.id===SUE.id).week=SUE.week;closeSheet();toast('Demo changed');suSchedLoad()}
