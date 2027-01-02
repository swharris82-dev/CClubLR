/* Club Autopilot screen: readiness by event, the room map, schedules from
   bookings, the live watch and the report after. Data from /api/autopilot. */
(function(){
let AP=null,ROOMS_ED=null,EV=null,MAPO=false;
const WORD={green:'Ready',yellow:'Almost ready',red:'Not ready'},COL={green:'var(--ok-line)',yellow:'var(--soon-line)',red:'var(--late-line)'};
const tag=k=>LK.status({green:'ok',yellow:'soon',red:'late'}[k],WORD[k]);
const tm=t=>{if(!t)return '';const [h,m]=t.split(':').map(Number);return (h%12||12)+(m?':'+String(m).padStart(2,'0'):'')+(h<12?' AM':' PM')};
const day=(s,o)=>new Date(s+'T12:00:00').toLocaleDateString(window.LANG||'en-US',o||{weekday:'short',month:'short',day:'numeric'});
const when=e=>day(e.start_date)+(e.end_date&&e.end_date!==e.start_date?' to '+day(e.end_date):'')+(e.start_time?' · '+tm(e.start_time)+(e.end_time?' to '+tm(e.end_time):''):'');
const wl=s=>day(s.slice(0,10))+', '+tm(s.slice(11,16));
const away=e=>e.phase==='live'?'Happening now':e.phase==='done'?'Finished':e.hours<48?'In '+Math.max(1,Math.round(e.hours))+' hours':'In '+Math.round(e.hours/24)+' days';
const dial=(e,sz)=>'<svg class="ap-dial" style="width:'+sz+'px;height:'+sz+'px" viewBox="0 0 64 64" role="img" aria-label="Readiness '+e.score+' of 100"><circle cx="32" cy="32" r="27"/><circle class="v" cx="32" cy="32" r="27" pathLength="100" stroke-dasharray="'+e.score+' 100" style="stroke:'+COL[e.status]+'"/><text x="32" y="39" text-anchor="middle" data-noi18n>'+e.score+'</text></svg>';

const CK={'Air handlers':'fan','Central plant':'building','Repairs and PM':'wrench','Life safety':'shield','No work in the way':'calendar','Kitchen':'kitchen'};
const ckIc=n=>LK.icon(CK[n]||'info');
const checks=(L,note)=>'<div class="ap-tiles">'+L.map(c=>'<div class="'+(c.ok?'ok':'no')+'">'+ckIc(c.name)+'<b>'+esc(c.name)+'</b><small>'+(c.ok?'Clear':'Check')+'</small></div>').join('')+'</div>';
/* Score ring: the bright arc is the score, and each open part is one thing to fix. */
function ring(e,sz,dark){
  const C=(dark?{green:'var(--night-ok)',yellow:'var(--night-soon)',red:'var(--night-late)'}:{green:'var(--ok-line)',yellow:'var(--soon-line)',red:'var(--late-line)'})[e.status],L=e.issues||[],lost=100-e.score,red=L.filter(i=>i.level==='red').length,yel=L.length-red,rw=Math.min(80,red*30)/(red||1),yw=Math.min(35,yel*7)/(yel||1);let at=e.score,o='';
  if(lost>0)L.forEach(i=>{const w=Math.min(i.level==='red'?rw:yw,100-at);if(w<=0)return;o+='<circle class="p" cx="80" cy="80" r="66" pathLength="100" stroke="'+(dark?i.level==='red'?'var(--night-late)':'var(--night-soon)':i.level==='red'?'var(--late-line)':'var(--soon-line)')+'" stroke-dasharray="'+Math.max(w-1.4,.8).toFixed(1)+' 100" stroke-dashoffset="'+(-(at+.7)).toFixed(1)+'" transform="rotate(-90 80 80)"/>';at+=w});
  return '<svg class="ap-ring" style="width:'+sz+'px;height:'+sz+'px" viewBox="0 0 160 160" role="img" aria-label="Readiness '+e.score+' of 100"><circle class="b" cx="80" cy="80" r="66"/>'+o+'<circle class="v" cx="80" cy="80" r="66" pathLength="100" stroke="'+C+'" stroke-dasharray="'+Math.max(e.score-.7,.5)+' 100" transform="rotate(-90 80 80)"/><text x="80" y="90" text-anchor="middle" data-noi18n>'+e.score+'</text><text class="s" x="80" y="111" text-anchor="middle">of 100</text></svg>';
}
/* The next two weeks on one line, each event where it falls. */
function road(L){
  const d0=new Date();d0.setHours(0,0,0,0);const DAY=864e5,days=Array.from({length:14},(_,i)=>new Date(d0.getFullYear(),d0.getMonth(),d0.getDate()+i,12)),key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const on=d=>L.filter(e=>e.start_date<=key(d)&&(e.end_date||e.start_date)>=key(d));if(!days.some(d=>on(d).length))return '';
  return '<div class="ap-road" role="list" aria-label="The next two weeks">'+days.map((d,i)=>{const E=on(d);return '<div role="listitem" class="'+(i===0?'now ':'')+(E.length?'has':'')+'"><small>'+(i===0?'Today':d.toLocaleDateString(window.LANG||'en-US',{weekday:'short'}))+'</small><b>'+d.getDate()+'</b><span>'+E.slice(0,3).map(e=>'<button class="'+e.status+'" aria-label="'+esc(e.title+', '+WORD[e.status])+'" title="'+esc(e.title)+'" onclick="apOpen('+e.id+')"></button>').join('')+'</span></div>'}).join('')+'</div>';
}
/* One thing to fix: what it is, what to do, and what it is worth. */
function fix(i,n,e,can){
  const a=ACT[i.act];return '<div class="ap-fx '+i.level+'"><span class="w" title="Points this adds to the score">'+(i.worth>0?'+'+i.worth:'·')+'</span><div><b>'+esc(i.title)+'</b>'+(i.detail?'<small>'+esc(i.detail)+'</small>':'')+(i.next?'<em>'+esc(i.next)+'</em>':'')+'</div>'+
    (i.wo?'<button class="btn-2" onclick="event.stopPropagation();closeSheet();openWo('+i.wo+')">WO #'+i.wo+'</button>':a&&(can||i.act!=='rooms')?'<button class="btn-2" onclick="event.stopPropagation();apFix('+e.id+','+n+',this)">'+a[0]+'</button>':can&&!a?'<button class="btn-2" onclick="event.stopPropagation();apFix('+e.id+','+n+',this)">Make work order</button>':'')+'</div>';
}
/* Room gauge: the green span is the target band, each dot is one unit's reading, and the ring is where it should be at the start. */
function gauge(r){
  const L=r.units.filter(u=>u.space!=null&&u.space>30&&u.space<110);if(!L.length)return '<div class="ap-gn">No room reading</div>';
  const D=L.filter(u=>u.doors),lo=Math.min(r.target-r.band*2.4,...L.map(u=>u.space-1),...D.map(u=>u.doors.v-1)),hi=Math.max(r.target+r.band*2.4,...L.map(u=>u.space+1),...D.map(u=>u.doors.v+1)),X=v=>((v-lo)/(hi-lo)*100).toFixed(1);
  return '<div class="ap-g"><div class="t"><i class="bd" style="left:'+X(r.target-r.band)+'%;width:'+(X(r.target+r.band)-X(r.target-r.band)).toFixed(1)+'%"></i><i class="tg" style="left:'+X(r.target)+'%"></i>'+D.map(u=>'<i class="hd" style="left:'+Math.min(X(u.space),X(u.doors.v))+'%;width:'+Math.abs(X(u.doors.v)-X(u.space)).toFixed(1)+'%"></i><i class="dr'+(Math.abs(u.doors.v-r.target)>r.band?' out':'')+'" style="left:'+X(u.doors.v)+'%"></i>').join('')+L.map(u=>'<i class="dt'+(Math.abs(u.space-r.target)>r.band?' out':'')+(u.on===false?' off':'')+'" style="left:'+X(u.space)+'%"></i>').join('')+'</div><div class="s"><span style="left:'+X(r.target-r.band)+'%">'+(r.target-r.band)+'°</span><span style="left:'+X(r.target)+'%">'+r.target+'°F</span><span style="left:'+X(r.target+r.band)+'%">'+(r.target+r.band)+'°</span></div>'+(D.length?'<div class="ap-dr">At the start: '+D.map(u=>'<b>'+u.doors.v+'°F</b>, give or take '+u.doors.band).join(' · ')+'</div>':'')+'</div>';
}
/* Event clock: heating and cooling on, doors, end, back to normal, and now. */
function clock(e){
  /* wall clock times: read and shown without a time zone */
  const P=s=>Date.parse(s.replace(' ','T')+'Z'),on=P(e.plan.on),off=P(e.plan.off),st=P(e.start_date+'T'+(e.start_time||'00:00')),en=P((e.end_date||e.start_date)+'T'+(e.end_time||'23:59')),now=Date.now()-new Date().getTimezoneOffset()*6e4;
  if(!(on<=st&&st<en&&en<=off))return '';
  const steps=[['Units on',on,'set'],['Doors',st,'ev'],['Ends',en,'ev'],['Back to normal',off,'set']],i=steps.filter(s=>s[1]<=now).length;
  return '<ol class="ap-clk">'+steps.map((s,k)=>{const d=new Date(s[1]);return '<li class="'+s[2]+(k<i?' past':k===i?' next':'')+'"><i></i><b>'+s[0]+'</b><span>'+d.toLocaleTimeString(window.LANG||'en-US',{hour:'numeric',minute:'2-digit',timeZone:'UTC'})+'</span><small>'+d.toLocaleDateString(window.LANG||'en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'})+'</small></li>'}).join('')+'</ol>';
}
window.apRow=e=>'<div class="ap-row" onclick="goScreen(\'autopilot\');apOpen('+e.id+')">'+dial(e,46)+'<div class="ap-m"><b data-noi18n>'+esc(e.title)+'</b><small>'+esc(when(e))+'</small></div>'+tag(e.status)+'</div>';

window.loadAutopilot=async function(){
  const b=$('apBody');if(!AP)b.innerHTML='<div class="panel"><span class="spin"></span><span class="dim">Checking events</span></div>';
  try{AP=await api('/autopilot');draw()}catch(e){b.innerHTML='<div class="panel"><div class="note n-safe"><b>Failed</b>'+esc(e.message)+'</div></div>'}
};
function draw(){
  const b=$('apBody'),L=AP.events,n=L[0];
  let h='';
  if(AP.sample)h+='<div class="ap-note">Sample readings. This server has no live BAS connection.</div>';
  else if(!AP.live)h+='<div class="ap-note warn">Live BAS readings are '+(AP.last_ts?'stopped. Last report '+esc(ago(AP.last_ts)):'not connected')+'. Room temperatures and fans can\'t be confirmed until they return.</div>';
  if(!n)h+='<div class="empty"><div class="big">No events coming up</div>Add events in Work, or link the club calendar there. Autopilot checks each one 48 hours ahead.</div>';
  else{
    const can=AP.can_work,F4=n.issues.slice(0,4),plans=L.filter(e=>e.plan);
    h+=road(L);
    h+='<div class="ap-hero '+n.status+'"><div class="ap-h1" onclick="apOpen('+n.id+')">'+ring(n,172,1)+'<div><div class="k">'+away(n)+'</div><h2 data-noi18n>'+esc(n.title)+'</h2><p>'+esc(when(n))+(n.guests?' · '+n.guests+' guests':'')+'</p><p data-noi18n>'+esc(n.rooms.map(r=>r.name).join(', '))+'</p>'+tag(n.status)+'</div></div>'+
      '<div class="ap-h2"><h3>'+(n.issues.length?(n.issues.length===1?'One thing to clear first':n.issues.length+' things to clear first'):'Every check passed')+'</h3>'+(n.issues.length?F4.map((i,k)=>fix(i,k,n,can)).join('')+(n.issues.length>4?'<button class="ap-all" onclick="apOpen('+n.id+')">See all '+n.issues.length+'</button>':''):'<p class="ap-ok">It keeps checking until the event starts and alerts you if something changes.</p>')+'</div>'+(n.checks?checks(n.checks):'')+'</div>';
    if(plans.length)h+='<h3 class="fx-t">Waiting for your OK</h3><div class="ap-plans">'+plans.map(e=>'<section class="panel"><div class="hd"><div><b data-noi18n>'+esc(e.title)+'</b><small>'+esc('Start '+e.plan.units.map(u=>u.tag).join(', ')+' at '+wl(e.plan.on)+', '+e.plan.lead+' hours ahead')+'</small></div></div>'+clock(e)+'<p>'+esc(e.plan.why)+'</p>'+(can?'<div class="ft"><button class="btn" onclick="apApprove(this,'+e.id+')">Approve these times</button><small>Opens a work order to set them in Compass.</small></div>':'')+'</section>').join('')+'</div>';
    if(L.length>1)h+='<h3 class="fx-t">After that</h3><div class="ap-list">'+L.slice(1).map(e=>'<button class="ap-card" onclick="apOpen('+e.id+')">'+dial(e,58)+'<div><b data-noi18n>'+esc(e.title)+'</b><small>'+esc(when(e))+'</small><small>'+(e.rooms.length?esc(e.rooms.map(r=>r.name).join(', ')):'No room picked')+(e.issues.length?' · '+e.issues.length+' to clear':'')+'</small></div>'+tag(e.status)+'</button>').join('')+'</div>';
  }
  if(AP.past.length)h+='<h3 class="fx-t">How past events went</h3><section class="panel">'+AP.past.map(e=>'<div class="att" onclick="apOpen('+e.id+')"><div style="flex:1;min-width:0"><div class="t" data-noi18n>'+esc(e.title)+'</div><div class="m">'+esc(when(e))+'</div></div><span class="dim">Report ›</span></div>').join('')+'</section>';
  h+='<details class="fx-more ap-map" '+(MAPO?'open':'')+' ontoggle="apMapO(this.open)"><summary>Room map: which unit serves which room</summary>'+(AP.can_map?'<button class="btn-2" onclick="apRoom()">Add a room</button>':'')+'<div class="ap-rooms">'+
    AP.rooms.map(r=>'<button '+(AP.can_map?'onclick="apRoom('+r.id+')"':'disabled')+'><b data-noi18n>'+esc(r.name)+'</b><small data-noi18n>'+(r.equip.length?esc(r.equip.map(id=>(AP.units.find(u=>u.id===id)||{tag:id}).tag).join(', ')):'No unit')+' · '+r.target+'°F</small></button>').join('')+'</div></details>';
  b.innerHTML=h;
}
const ACT={rooms:['Pick rooms','apPick()'],map:['Room map','closeSheet()'],pm:['Open PM',"closeSheet();goScreen('work','pm')"],kitchen:['Kitchen log',"closeSheet();goScreen('kitchen')"],lifesafety:['Life safety',"closeSheet();goScreen('lifesafety')"],event:['Open event',"apEvent()"]};
window.apOpen=async function(id){
  sheet('Loading','Autopilot','<span class="spin"></span>');
  try{EV=await api('/autopilot/events/'+id)}catch(e){sheet('Autopilot','','<div class="panel">'+esc(e.message)+'</div>');return}
  if(!AP)AP=await api('/autopilot').catch(()=>null);drawEv();
};
function drawEv(){
  const e=EV,can=AP&&AP.can_work;let h='';
  h+='<div class="ap-top">'+ring(e,104)+'<div>'+(e.phase==='done'?LK.status('none','Finished'):tag(e.status))+'<p>'+esc(when(e))+(e.guests?' · '+e.guests+' guests':'')+'</p><p class="dim">'+away(e)+(e.sample?' · sample readings':'')+'</p></div></div>';
  h+=checks(e.checks);
  if(e.phase!=='done')h+='<div class="panel"><div class="td-hd"><h3>To reach 100</h3></div>'+(e.issues.length?e.issues.map((i,n)=>fix(i,n,e,can)).join(''):'<div class="dim">Nothing to fix. Every check passed.</div>')+'</div>';
  h+='<div class="panel"><div class="td-hd"><h3>Rooms</h3>'+(can?'<button class="td-lnk" onclick="apPick()">Change ›</button>':'')+'</div>'+(e.rooms.length?e.rooms.map(r=>'<div class="ap-rm ap-rg"><div class="ap-rh"><b data-noi18n>'+esc(r.name)+'</b>'+gauge(r)+'</div><div class="ap-us">'+r.units.map(u=>'<span data-noi18n>'+esc(u.tag)+(u.space!=null?' <b class="'+(Math.abs(u.space-r.target)>r.band?'out':'')+'">'+Math.round(u.space*10)/10+'°F</b>':'')+(u.on==null?'':u.on?' on':' off')+'</span>').join('')+'</div></div>').join(''):'<div class="dim">No rooms picked yet.</div>')+'</div>';
  if(e.phase!=='done'&&e.plan.units.length)h+='<div class="panel"><div class="td-hd"><h3>Heating and cooling times</h3></div>'+(clock(e)||'<div class="ap-plan"><div><small>On</small><b>'+esc(wl(e.plan.on))+'</b></div><div><small>Back to normal</small><b>'+esc(wl(e.plan.off))+'</b></div></div>')+'<p class="mid" style="margin:10px 0">'+esc(e.plan.why)+' '+e.plan.units.map(u=>esc(u.tag)).join(', ')+'.</p>'+
    (e.schedule?'<div class="note n-warr"><b>Approved by '+esc(e.schedule.approved_by)+'</b><a href="#" onclick="closeSheet();openWo('+e.schedule.wo_id+');return false">Work order #'+e.schedule.wo_id+'</a> covers setting it in Compass.</div>':can?'<button class="btn full" onclick="apApprove(this)">Approve these times</button><div class="dim" style="margin-top:8px;font-size:12.5px">Approving opens a work order to set the times in Compass. The app doesn\'t change the BAS schedule.</div>':'')+'</div>';
  if(e.report){const R=e.report;h+='<div class="panel"><div class="td-hd"><h3>'+(e.phase==='live'?'So far':'Event report')+'</h3></div>'+(R.rooms.length?R.rooms.map(r=>'<div class="ap-rm"><div><b data-noi18n>'+esc(r.name)+'</b><small>'+(r.n?'From '+Math.round(r.low)+' to '+Math.round(r.high)+'°F':'No room readings recorded')+'</small></div>'+(r.comfort!=null?'<b>'+r.comfort+'% in range</b>':'')+'</div>').join(''):'')+
    '<div class="td-stats" style="margin-top:10px"><div><b>'+R.alarms.length+'</b><span>'+(R.alarm_times>R.alarms.length?'alarms, '+R.alarm_times+' times':'alarms')+'</span></div><div><b>'+R.wos.length+'</b><span>repairs reported</span></div></div>'+R.alarms.filter((a,n)=>n<6||a.level==='critical'||!a.cleared_at).map(a=>'<div class="ap-is '+(a.level==='critical'?'red':'yellow')+'"><div><b>'+esc(a.title)+(a.count>1?' ×'+a.count:'')+'</b><small>'+(a.cleared_at?'Cleared':'Still open')+(a.count>1||!a.equipment?(a.detail&&!a.equipment?' · '+esc(a.detail):''):'')+'</small></div></div>').join('')+(R.alarms.length>6?'<div class="dim" style="font-size:13px;margin-top:6px">Alarms that are still open or critical are always listed. Others past six are only in the count.</div>':'')+'</div>'}
  sheet(e.title,e.kind,h);
}
window.apMapO=o=>{MAPO=o};
/* Act on one thing to fix, from the main screen or from inside the event. */
window.apFix=async function(id,n,b){
  if(!EV||EV.id!==id){b.disabled=true;try{EV=await api('/autopilot/events/'+id)}catch(e){toast(e.message);b.disabled=false;return}b.disabled=false}
  const from=(AP&&AP.events.find(e=>e.id===id)||EV).issues[n]||EV.issues[n],i=EV.issues.find(x=>from&&x.title===from.title)||from;if(!i)return loadAutopilot();
  if(i.act==='rooms')return apPick();if(i.act==='map'){closeSheet();MAPO=true;draw();const m=document.querySelector('.ap-map');if(m)m.scrollIntoView({behavior:'smooth'});return}
  if(ACT[i.act]){({pm:()=>{closeSheet();goScreen('work','pm')},kitchen:()=>{closeSheet();goScreen('kitchen')},lifesafety:()=>{closeSheet();goScreen('lifesafety')},event:()=>apEvent()})[i.act]();return}
  apWo(EV.issues.indexOf(i),b);
};
window.apEvent=function(){closeSheet();goScreen('work','events')};
window.apPick=function(){
  const on=new Set(EV.rooms.map(r=>r.id));
  sheet('Rooms for this event',EV.title,'<div class="panel ap-pick">'+AP.rooms.map(r=>'<label class="ck-row"><input type="checkbox" value="'+r.id+'"'+(on.has(r.id)?' checked':'')+'><span data-noi18n>'+esc(r.name)+'</span></label>').join('')+'<button class="btn full" style="margin-top:14px" onclick="apPickSave(this)">Save rooms</button></div>');
};
window.apPickSave=async function(b){b.disabled=true;try{await api('/autopilot/events/'+EV.id+'/rooms',{method:'PUT',body:{rooms:[...document.querySelectorAll('.ap-pick input:checked')].map(x=>+x.value)}});toast('Rooms saved');await loadAutopilot();apOpen(EV.id)}catch(e){toast(e.message);b.disabled=false}};
window.apApprove=async function(b,id){b.disabled=true;const was=!id;id=id||EV.id;try{const r=await api('/autopilot/events/'+id+'/approve',{method:'POST',body:{}});toast('Approved. Work order #'+r.wo_id+' opened');loadAutopilot();if(was)apOpen(id)}catch(e){toast(e.message);b.disabled=false}};
window.apWo=async function(n,b){const i=EV.issues[n];b.disabled=true;
  try{const r=await api('/workorders',{method:'POST',body:{title:i.title.slice(0,120),description:(i.detail?i.detail+'\n':'')+'Needed before '+EV.title+', '+when(EV)+'.',apt:i.tag||'',alarm_id:i.alarm||undefined,problem:i.alarm?undefined:('ready:'+(i.tag||'')+' '+i.title.replace(/[\d.]+/g,'')).replace(/[^\w .:°'()\/#&,-]/g,'').slice(0,150),building:(EV.buildings||'Clubhouse').split(',')[0],priority:i.level==='red'?'high':'normal',category:'HVAC',due_date:EV.start_date}});
    const id=(r.workorder||r).id;toast(r.existing?'Already open as #'+id:'Work order #'+id+' opened');b.textContent='WO #'+id;b.disabled=false;b.onclick=()=>{closeSheet();openWo(id)};loadAutopilot()}catch(e){toast(e.message);b.disabled=false}};
window.apRoom=function(id){
  const r=id?AP.rooms.find(x=>x.id===id):{name:'',building:'Clubhouse',target:71,band:3,equip:[]};ROOMS_ED=r;
  sheet(id?r.name:'Add a room','Room map','<div class="panel">'+F('Room',inp('arN',r.name,'Ballroom'))+F('Building',inp('arB',r.building,'Clubhouse'))+row2(F('Target °F',inp('arT',r.target,'','number')),F('Give or take °F',inp('arG',r.band,'','number')))+
    '<label class="fl">Units that serve it</label><div class="ap-units">'+(AP.units.length?AP.units.map(u=>'<label><input type="checkbox" value="'+esc(u.id)+'"'+(r.equip.includes(u.id)?' checked':'')+'><span data-noi18n><b>'+esc(u.tag)+'</b> '+esc(u.name||'')+'</span></label>').join(''):'<div class="dim">No units found on the BAS.</div>')+'</div>'+
    '<div class="acts" style="margin-top:14px"><button class="btn" onclick="apRoomSave(this)">Save room</button>'+(id?'<button class="btn-2 btn-danger" onclick="apRoomDel('+id+')">Remove</button>':'')+'</div></div>');
};
window.apRoomSave=async function(b){b.disabled=true;try{await api('/autopilot/rooms',{method:'POST',body:{id:ROOMS_ED.id,name:$('arN').value,building:$('arB').value,target:$('arT').value,band:$('arG').value,equip:[...document.querySelectorAll('.ap-units input:checked')].map(x=>x.value)}});toast('Room saved');closeSheet();loadAutopilot()}catch(e){toast(e.message);b.disabled=false}};
window.apRoomDel=async function(id){if(!confirm('Remove this room from the map?'))return;try{await api('/autopilot/rooms/'+id,{method:'DELETE'});closeSheet();loadAutopilot()}catch(e){toast(e.message)}};
})();
