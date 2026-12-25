/* Club Autopilot screen: readiness by event, the room map, schedules from
   bookings, the live watch and the report after. Data from /api/autopilot. */
(function(){
let AP=null,ROOMS_ED=null,EV=null;
const WORD={green:'Ready',yellow:'Almost ready',red:'Not ready'},COL={green:'var(--mint)',yellow:'var(--brass)',red:'var(--rose)'};
const tm=t=>{if(!t)return '';const [h,m]=t.split(':').map(Number);return (h%12||12)+(m?':'+String(m).padStart(2,'0'):'')+(h<12?' AM':' PM')};
const day=(s,o)=>new Date(s+'T12:00:00').toLocaleDateString(window.LANG||'en-US',o||{weekday:'short',month:'short',day:'numeric'});
const when=e=>day(e.start_date)+(e.end_date&&e.end_date!==e.start_date?' to '+day(e.end_date):'')+(e.start_time?' · '+tm(e.start_time)+(e.end_time?' to '+tm(e.end_time):''):'');
const wl=s=>day(s.slice(0,10))+' '+tm(s.slice(11,16));
const away=e=>e.phase==='live'?'Happening now':e.phase==='done'?'Finished':e.hours<48?'In '+Math.max(1,Math.round(e.hours))+' hours':'In '+Math.round(e.hours/24)+' days';
const dial=(e,sz)=>'<svg class="ap-dial" style="width:'+sz+'px;height:'+sz+'px" viewBox="0 0 64 64" role="img" aria-label="Readiness '+e.score+' of 100"><circle cx="32" cy="32" r="27"/><circle class="v" cx="32" cy="32" r="27" pathLength="100" stroke-dasharray="'+e.score+' 100" style="stroke:'+COL[e.status]+'"/><text x="32" y="39" text-anchor="middle" data-noi18n>'+e.score+'</text></svg>';

window.apRow=e=>'<div class="ap-row" onclick="goScreen(\'autopilot\');apOpen('+e.id+')">'+dial(e,46)+'<div class="ap-m"><b data-noi18n>'+esc(e.title)+'</b><small>'+esc(when(e))+'</small></div><span class="ap-w '+e.status+'">'+WORD[e.status]+'</span></div>';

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
    h+='<div class="ap-next '+n.status+'" onclick="apOpen('+n.id+')">'+dial(n,132)+'<div class="ap-nx"><div class="k">'+away(n)+'</div><h2 data-noi18n>'+esc(n.title)+'</h2><p>'+esc(when(n))+(n.guests?' · '+n.guests+' guests':'')+'</p>'+
      '<div class="ap-st"><span class="ap-w '+n.status+'">'+WORD[n.status]+'</span>'+(n.issues.length?'<span>'+n.issues.length+' to clear</span>':'<span>Every check passed</span>')+'</div>'+
      (n.issues.length?'<ul>'+n.issues.slice(0,3).map(i=>'<li class="'+i.level+'">'+esc(i.title)+'</li>').join('')+'</ul>':'')+'</div></div>';
    h+='<div class="ap-list">'+L.slice(1).map(e=>'<button class="ap-card" onclick="apOpen('+e.id+')">'+dial(e,58)+'<div><b data-noi18n>'+esc(e.title)+'</b><small>'+esc(when(e))+'</small><small>'+(e.rooms.length?esc(e.rooms.map(r=>r.name).join(', ')):'No room picked')+'</small></div><span class="ap-w '+e.status+'">'+WORD[e.status]+'</span></button>').join('')+'</div>';
  }
  h+='<div class="ap-two"><section class="panel"><div class="td-hd"><h3>Room map</h3>'+(AP.can_map?'<button class="td-lnk" onclick="apRoom()">Add a room ›</button>':'')+'</div><p class="mid" style="margin:0 0 8px">Which unit serves which room. Autopilot uses this to know what to check.</p><div class="ap-rooms">'+
    AP.rooms.map(r=>'<button '+(AP.can_map?'onclick="apRoom('+r.id+')"':'disabled')+'><b data-noi18n>'+esc(r.name)+'</b><small data-noi18n>'+(r.equip.length?esc(r.equip.map(id=>(AP.units.find(u=>u.id===id)||{tag:id}).tag).join(', ')):'No unit')+' · '+r.target+'°F</small></button>').join('')+'</div></section>'+
    '<section class="panel"><div class="td-hd"><h3>After the event</h3></div>'+(AP.past.length?AP.past.map(e=>'<div class="att" onclick="apOpen('+e.id+')"><div style="flex:1;min-width:0"><div class="t" data-noi18n>'+esc(e.title)+'</div><div class="m">'+esc(when(e))+'</div></div><span class="dim">Report ›</span></div>').join(''):'<div class="dim">Reports on comfort, alarms and repairs show here once an event is over.</div>')+'</section></div>';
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
  h+='<div class="ap-top">'+dial(e,96)+'<div><span class="ap-w '+e.status+'">'+(e.phase==='done'?'Finished':WORD[e.status])+'</span><p>'+esc(when(e))+(e.guests?' · '+e.guests+' guests':'')+'</p><p class="dim">'+away(e)+(e.sample?' · sample readings':'')+'</p></div></div>';
  h+='<div class="ap-checks">'+e.checks.map(c=>'<span class="'+(c.ok?'ok':'no')+'">'+(c.ok?'✓':'!')+' '+c.name+'</span>').join('')+'</div>';
  if(e.phase!=='done')h+='<div class="panel"><div class="td-hd"><h3>Fix list</h3></div>'+(e.issues.length?e.issues.map((i,n)=>{const a=ACT[i.act];return '<div class="ap-is '+i.level+'"><div><b>'+esc(i.title)+'</b>'+(i.detail?'<small>'+esc(i.detail)+'</small>':'')+'</div>'+
    (i.wo?'<button class="btn-2" onclick="closeSheet();openWo('+i.wo+')">WO #'+i.wo+'</button>':a&&(can||i.act!=='rooms')?'<button class="btn-2" onclick="'+a[1]+'">'+a[0]+'</button>':can&&!a?'<button class="btn-2" onclick="apWo('+n+',this)">Make work order</button>':'')+'</div>'}).join(''):'<div class="dim">Nothing to fix. Every check passed.</div>')+'</div>';
  h+='<div class="panel"><div class="td-hd"><h3>Rooms</h3>'+(can?'<button class="td-lnk" onclick="apPick()">Change ›</button>':'')+'</div>'+(e.rooms.length?e.rooms.map(r=>'<div class="ap-rm"><div><b data-noi18n>'+esc(r.name)+'</b><small>Target '+r.target+'°F, give or take '+r.band+'°</small></div><div class="ap-us">'+r.units.map(u=>'<span data-noi18n>'+esc(u.tag)+(u.space!=null?' <b>'+Math.round(u.space*10)/10+'°F</b>':'')+(u.on==null?'':u.on?' on':' off')+'</span>').join('')+'</div></div>').join(''):'<div class="dim">No rooms picked yet.</div>')+'</div>';
  if(e.phase!=='done'&&e.plan.units.length)h+='<div class="panel"><div class="td-hd"><h3>Heating and cooling times</h3></div><div class="ap-plan"><div><small>On</small><b>'+esc(wl(e.plan.on))+'</b></div><div><small>Back to normal</small><b>'+esc(wl(e.plan.off))+'</b></div></div><p class="mid" style="margin:10px 0">'+esc(e.plan.why)+' '+e.plan.units.map(u=>esc(u.tag)).join(', ')+'.</p>'+
    (e.schedule?'<div class="note n-warr"><b>Approved by '+esc(e.schedule.approved_by)+'</b><a href="#" onclick="closeSheet();openWo('+e.schedule.wo_id+');return false">Work order #'+e.schedule.wo_id+'</a> covers setting it in Compass.</div>':can?'<button class="btn full" onclick="apApprove(this)">Approve these times</button><div class="dim" style="margin-top:8px;font-size:12.5px">Approving opens a work order to set the times in Compass. The app doesn\'t change the BAS schedule.</div>':'')+'</div>';
  if(e.report){const R=e.report;h+='<div class="panel"><div class="td-hd"><h3>'+(e.phase==='live'?'So far':'Event report')+'</h3></div>'+(R.rooms.length?R.rooms.map(r=>'<div class="ap-rm"><div><b data-noi18n>'+esc(r.name)+'</b><small>'+(r.n?'From '+Math.round(r.low)+' to '+Math.round(r.high)+'°F':'No room readings recorded')+'</small></div>'+(r.comfort!=null?'<b>'+r.comfort+'% in range</b>':'')+'</div>').join(''):'')+
    '<div class="td-stats" style="margin-top:10px"><div><b>'+R.alarms.length+'</b><span>alarms</span></div><div><b>'+R.wos.length+'</b><span>repairs reported</span></div></div>'+R.alarms.slice(0,6).map(a=>'<div class="ap-is '+(a.level==='critical'?'red':'yellow')+'"><div><b>'+esc(a.title)+'</b><small>'+(a.cleared_at?'Cleared':'Still open')+'</small></div></div>').join('')+'</div>'}
  sheet(e.title,e.kind,h);
}
window.apEvent=function(){closeSheet();goScreen('work','events')};
window.apPick=function(){
  const on=new Set(EV.rooms.map(r=>r.id));
  sheet('Rooms for this event',EV.title,'<div class="panel ap-pick">'+AP.rooms.map(r=>'<label class="ck-row"><input type="checkbox" value="'+r.id+'"'+(on.has(r.id)?' checked':'')+'><span data-noi18n>'+esc(r.name)+'</span></label>').join('')+'<button class="btn full" style="margin-top:14px" onclick="apPickSave(this)">Save rooms</button></div>');
};
window.apPickSave=async function(b){b.disabled=true;try{await api('/autopilot/events/'+EV.id+'/rooms',{method:'PUT',body:{rooms:[...document.querySelectorAll('.ap-pick input:checked')].map(x=>+x.value)}});toast('Rooms saved');await loadAutopilot();apOpen(EV.id)}catch(e){toast(e.message);b.disabled=false}};
window.apApprove=async function(b){b.disabled=true;try{const r=await api('/autopilot/events/'+EV.id+'/approve',{method:'POST',body:{}});toast('Approved. Work order #'+r.wo_id+' opened');loadAutopilot();apOpen(EV.id)}catch(e){toast(e.message);b.disabled=false}};
window.apWo=async function(n,b){const i=EV.issues[n];b.disabled=true;
  try{const r=await api('/workorders',{method:'POST',body:{title:i.title.slice(0,120),description:(i.detail?i.detail+'\n':'')+'Needed before '+EV.title+', '+when(EV)+'.',apt:i.tag||'',building:(EV.buildings||'Clubhouse').split(',')[0],priority:i.level==='red'?'high':'normal',category:'HVAC',due_date:EV.start_date}});
    const id=(r.workorder||r).id;toast('Work order #'+id+' opened');b.textContent='WO #'+id;b.disabled=false;b.onclick=()=>{closeSheet();openWo(id)};loadAutopilot()}catch(e){toast(e.message);b.disabled=false}};
window.apRoom=function(id){
  const r=id?AP.rooms.find(x=>x.id===id):{name:'',building:'Clubhouse',target:71,band:3,equip:[]};ROOMS_ED=r;
  sheet(id?r.name:'Add a room','Room map','<div class="panel">'+F('Room',inp('arN',r.name,'Ballroom'))+F('Building',inp('arB',r.building,'Clubhouse'))+row2(F('Target °F',inp('arT',r.target,'','number')),F('Give or take °F',inp('arG',r.band,'','number')))+
    '<label class="fl">Units that serve it</label><div class="ap-units">'+(AP.units.length?AP.units.map(u=>'<label><input type="checkbox" value="'+esc(u.id)+'"'+(r.equip.includes(u.id)?' checked':'')+'><span data-noi18n><b>'+esc(u.tag)+'</b> '+esc(u.name||'')+'</span></label>').join(''):'<div class="dim">No units found on the BAS.</div>')+'</div>'+
    '<div class="acts" style="margin-top:14px"><button class="btn" onclick="apRoomSave(this)">Save room</button>'+(id?'<button class="btn-2 btn-danger" onclick="apRoomDel('+id+')">Remove</button>':'')+'</div></div>');
};
window.apRoomSave=async function(b){b.disabled=true;try{await api('/autopilot/rooms',{method:'POST',body:{id:ROOMS_ED.id,name:$('arN').value,building:$('arB').value,target:$('arT').value,band:$('arG').value,equip:[...document.querySelectorAll('.ap-units input:checked')].map(x=>x.value)}});toast('Room saved');closeSheet();loadAutopilot()}catch(e){toast(e.message);b.disabled=false}};
window.apRoomDel=async function(id){if(!confirm('Remove this room from the map?'))return;try{await api('/autopilot/rooms/'+id,{method:'DELETE'});closeSheet();loadAutopilot()}catch(e){toast(e.message)}};
})();
