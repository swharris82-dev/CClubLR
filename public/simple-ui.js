/* The simple view, the alarm bar and the Setup screen. Server: simple.js.
   - Alarm bar: for everyone on the team, on every screen. Red while a critical
     plant alarm has nobody on it, dark when the plant data link is down.
   - Simple view: a switch in the menu, each person's own, off until they turn
     it on. It swaps the areas, Today and the Plant tabs for shorter ones.
     Nothing is removed: every screen still opens from search, its old link or
     Setup, and one tap brings the full app back.
   - Setup: background work with its switches, self-check, phone alert test,
     and the screens for setting things up.
   Loaded after the feature scripts. */
(function(){
const J=s=>esc(JSON.stringify(s)),ic=n=>LK.icon(n);
const team=()=>!!ME&&ME.role!=='staff',mgr=()=>typeof isMgr==='function'&&!!isMgr();
const at=t=>{try{const d=new Date(t),n=new Date();return d.toDateString()===n.toDateString()?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):d.toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'})}catch(e){return ''}};
const dayOf=t=>{const d=new Date(t),n=new Date(),y=new Date(Date.now()-864e5);return d.toDateString()===n.toDateString()?'Today':d.toDateString()===y.toDateString()?'Yesterday':d.toLocaleDateString(window.LANG||'en-US',{weekday:'long',month:'short',day:'numeric'})};

/* ---------- the shorter layout ---------- */
// [tab, label, work view, 1 = no tab of its own]
const AREAS=[
  ['today','Today','today',[['today','Overview']]],
  ['work','Work','work',[['work','Work orders','wo'],['work','PM schedule','pm'],['work','Events','events'],['filters','Filters','',1],['autopilot','Autopilot','',1]]],
  ['equip','Equipment','record',[['record','All equipment'],['assets','Assets'],['parts','Parts'],['map','Map','',1]]],
  ['plant','Plant','plant',[['plant','Plant']]],
  ['safety','Safety','safety',[['lifesafety','Life safety'],['kitchen','Kitchen']]],
  ['biz','Business','dash',[['reports','Reports'],['capital','Capital plan'],['vendors','Vendors'],['dash','Dashboard','',1]]],
  ['setup','Setup','setup',[['setup','Checks and settings'],['team','Team','',1]]]
];
const PLANT=[
  ['Overview',[['plant','Overview']]],
  ['Hot water',[['boilers','Heating boilers'],['raypak','Commons Raypak'],['dhw','Domestic hot water']]],
  ['Air side',[['ahus','Air handlers'],['fcus','Fan coils'],['zones','Zones'],['efs','Exhaust fans'],['refs','Walk-ins'],['floors','Rooms'],['sched','Schedules']]],
  ['Controls',[['controls','Controls']]],
  ['Advisor',[['advisor','Advisor']]],
  ['Forecast',[['forecast','Forecast']]],
  ['Trends',[['trends','Trends'],['history','Trend log']]]
];
// Plant screens with no tab: name, and where Back goes.
const AWAY={bas:['All points','setup'],adjust:['Adjust points','setup'],setup:['Gateway','setup'],faults:['York faults','plant'],dat:['Discharge air','ahus']};

const SIM=window.SIM={on:false,can:false,house:[],sort:true,home:null};

/* ---------- Setup screen ---------- */
ALLTABS.push('setup');TITLES.setup='Setup';
{const d=document.createElement('div');d.id='tab-setup';d.className='hide';d.innerHTML='<div id="setupBody"></div>';$('tab-work').parentNode.insertBefore(d,$('tab-work'));}
['admin','manager','tech'].forEach(r=>{if(ROLE_TABS[r]&&!ROLE_TABS[r].includes('setup'))ROLE_TABS[r].push('setup')});
if(window.navIcons)navIcons.setup='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.200"/><circle cx="9" cy="17" r="2.200"/></svg>';

/* ---------- turning it on and off ---------- */
function apply(){
  document.body.classList.toggle('sim',SIM.on);
  const b=$('todayBody');if(b){b.innerHTML='';delete b.dataset.built;delete b.dataset.sim}
  if(window.navAreas)navAreas(SIM.on?AREAS:null);
  menuSwitch();
  if(ME&&typeof refreshBadge==='function')refreshBadge();
}
async function boot(){
  if(!team()){SIM.on=false;SIM.can=false;apply();bar();return}
  try{const d=await api('/simple');SIM.can=!!d.can_switch;SIM.house=d.house||[];SIM.sort=d.sort!==false;const was=SIM.on;SIM.on=!!d.on;
    if(SIM.on||was){apply();if(TAB==='today')showTab('today');else if(TAB==='plant'&&PL){plBuilt='';drawPlant()}}else menuSwitch();
  }catch(e){menuSwitch()}
  now();
}
window.simSet=async function(v){
  try{const d=await api('/simple',{method:'POST',body:{on:!!v}});SIM.on=!!d.on;closeMore();apply();showTab('today');window.scrollTo(0,0);toast(SIM.on?'Simple view is on. The menu switches it back.':'Full app is back')}
  catch(e){toast(e.message)}
};
function menuSwitch(){
  let b=$('simSw');const g=$('moreGroups');
  if(!SIM.can||!g){if(b)b.remove();return}
  if(!b){b=document.createElement('button');b.id='simSw';b.type='button';b.className='sim-sw';b.setAttribute('role','switch');b.onclick=()=>simSet(!SIM.on)}
  if(b.nextSibling!==g)g.parentNode.insertBefore(b,g);
  b.setAttribute('aria-checked',SIM.on);
  b.innerHTML='<span><b>Simple view</b><small>Fewer screens, same data. Only changes your account.</small></span><i class="sim-t"></i>';
}
{const f=document.querySelector('.more-foot');if(f){
  [...f.querySelectorAll('button')].forEach(b=>{if(!b.classList.contains('langBtn')&&b.id!=='outBtn')b.classList.add('sim-gone')});
  const x=document.createElement('button');x.className='btn-2 wr mgr-only sim-gone';x.textContent='Setup and self-check';x.onclick=()=>goScreen('setup');f.insertBefore(x,f.firstChild)}}
enterApp=(o=>function(){const r=o.apply(this,arguments);NOW=null;boot();return r})(enterApp);

/* ---------- alarm bar ---------- */
let NOW=null,nowT=0,FAIL=0;
const hd=document.querySelector('header'),box=document.createElement('div');box.id='simBar';hd.appendChild(box);
const size=()=>document.documentElement.style.setProperty('--simbar',(box.firstChild?box.offsetHeight:0)+'px');
try{new ResizeObserver(size).observe(box)}catch(e){}
async function now(){
  clearTimeout(nowT);nowT=setTimeout(now,document.hidden?180000:45000);
  if(!TOKEN||!team()){NOW=null;bar();return}
  try{NOW=await api('/simple/now');FAIL=0}catch(e){FAIL++}
  bar();
}
function bar(){
  let h='';
  if(NOW&&team()){
    const C=NOW.critical||[],a=C[0],L=NOW.link||{};
    if(a)h+='<div class="simb red" role="alert">'+ic('alert')+'<div><b data-noi18n>'+esc(a.title)+'</b><small>'+esc(a.equipment||'Plant')+' · since '+esc(at(a.started_at))+(C.length>1?' · and '+(C.length-1)+' more':'')+'</small></div>'+
      '<button class="go" onclick="simOpen('+a.id+')">Open</button>'+(canWork()?'<button onclick="simAck('+a.id+',this)">Acknowledge</button>':'')+'</div>';
    if(L.dead)h+='<div class="simb old" role="status">'+ic('clock')+'<div><b>No live plant data since '+esc(at(L.last_ts))+'</b><small>Plant screens show the last real readings in grey.</small></div><button onclick="goScreen(\'plant\')">Plant</button></div>';
  }
  if(FAIL>2&&TOKEN)h='<div class="simb old" role="status">'+ic('clock')+'<div><b>No connection to Clubhouse IQ</b><small>What you see may be old. It reconnects by itself.</small></div></div>'+h;
  if(box.dataset.h!==h){box.dataset.h=h;box.innerHTML=h;size()}
}
window.simOpen=function(id){closeMore();alOpen(id)};
window.simAck=async function(id,b){
  if(b)b.disabled=true;
  try{PL=await api('/plant/alarms/'+id+'/ack',{method:'POST'});toast('Acknowledged. It stays on the list until it clears.');now();if(TAB==='plant')plRefresh();if(SIM.on&&TAB==='today')SIM.today($('todayBody'),1)}
  catch(e){toast(e.message);if(b)b.disabled=false}
};
if(typeof alAck==='function')alAck=(o=>async function(){await o.apply(this,arguments);now()})(alAck);
if(typeof plAck==='function')plAck=(o=>async function(){await o.apply(this,arguments);now()})(plAck);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)now()});

/* ---------- the bell counts what needs a person ---------- */
const isHouse=a=>SIM.house.includes(a.kind)||(a.level==='info'&&!['account','plant'].includes(a.kind));
function bell(){if(!SIM.on||!SIM.sort)return;const n=ALERTS.filter(a=>a.level!=='info'&&!isHouse(a)).length,b=$('bellN');b.textContent=n>99?'99+':n;b.classList.toggle('hide',!n)}
refreshAlerts=(o=>async function(){await o.apply(this,arguments);bell()})(refreshAlerts);

/* ---------- Today ---------- */
const ICON={plant:'fan',emergency:'alert',requests:'people',overdue:'wrench',pm:'calendar',weather:'snow',lifesafety:'shield',autopilot:'calendar',event:'calendar',kitchen:'kitchen',temps:'thermometer',account:'people',advisor:'chart',stock:'box',contract:'file',visit:'truck',insurance:'certificate',invoice:'money',warranty:'certificate',capital:'money',monthly:'chart',job:'history',check:'phone',backup:'history',safety:'shield',security:'shield'};
const tone=a=>a.level==='critical'?'late':a.level==='warn'?'soon':'info';
let LIST=[];
const put=a=>LIST.push(a)-1;
window.simGo=function(i){const a=LIST[i];if(!a)return;
  if(a.alarm){alOpen(a.alarm);return}
  if(a.kind==='advisor'||(a.go&&a.go.view&&a.go.tab==='plant')){goPlant(a.kind==='advisor'?'advisor':a.go.view);return}
  if(a.kind==='monthly'){RPT_MONTH=a.month;goScreen('reports');return}
  if(!a.go){if(a.kind==='backup'&&typeof dataSheet==='function')dataSheet();return}
  ALERTS.push(a);goAlert(ALERTS.length-1);ALERTS.pop()};
function row(a){
  const i=put(a);let b='';
  if(a.alarm&&canWork())b=a.wo_id?'<button class="btn-2" onclick="openWo('+a.wo_id+')">#'+a.wo_id+'</button>':'<button class="btn-2" onclick="simWo('+a.alarm+',this)">Work order</button>';
  else if(a.kind==='monthly')b='<button class="btn-2" onclick="simMonthly(this)">Looks good</button>';
  return '<div class="sim-r"><button class="m" onclick="simGo('+i+')">'+LK.tile(ICON[a.kind]||'info',tone(a))+'<span class="x"><b>'+esc(a.title)+'</b><small>'+(a.level==='critical'?'Critical. ':'')+esc(a.detail||'')+(a.acked_by?' · '+esc(a.acked_by)+' has it':'')+(a.alarm&&a.at?' · since '+esc(at(a.at)):'')+'</small></span></button>'+b+'</div>';
}
window.simMonthly=async function(b){b.disabled=true;try{await api('/simple/monthly/done',{method:'POST'});toast('Done. Send or print it any time from Reports.');SIM.today($('todayBody'),1)}catch(e){toast(e.message);b.disabled=false}};
const hello=()=>{const h=new Date().getHours();return h<12?'Good morning':h<17?'Good afternoon':'Good evening'};
const ringTone={ok:'ok',soon:'soon',late:'late'},MI={weather:'snow',plant:'fan',pm:'calendar',work:'wrench',events:'people'};
let ALLN=false,OPEN={};
window.simAll=()=>{ALLN=!ALLN;drawToday()};
function fold(id,icon,title,sub,body,tn){
  return '<details class="panel sim-d" id="sd-'+id+'"'+(OPEN[id]?' open':'')+' ontoggle="simFold(\''+id+'\',this.open)"><summary>'+LK.tile(icon,tn)+'<span class="x"><b>'+title+'</b><small>'+sub+'</small></span>'+LK.icon('down','v')+'</summary><div class="sim-l">'+body+'</div></details>';
}
window.simFold=(id,v)=>{OPEN[id]=v};
function drawToday(){
  const b=$('todayBody'),H=SIM.home;if(!b||!H)return;LIST=[];
  const first=(ME.name||'').trim().split(/\s+/)[0],L=H.link||{},N=H.needs,show=ALLN?N:N.slice(0,5),W=SIM.mine||[],M=H.morning,D=H.handled||[],P=H.house||[];
  const live=!L.last_ts?'<button class="sim-live off" onclick="goScreen(\'plant\')"><i></i><span>No plant data yet</span></button>':'<button class="sim-live'+(L.dead?' bad':'')+'" onclick="goScreen(\'plant\')"><i></i><span>'+(L.dead?'Plant data stopped '+esc(at(L.last_ts)):'Plant data live')+'</span></button>';
  let h='<div class="sim-hi"><div><div class="d" data-noi18n>'+esc(new Date().toLocaleDateString(window.LANG||'en-US',{weekday:'long',month:'long',day:'numeric'}))+'</div><h2><span>'+hello()+'</span><span data-noi18n>'+(first?', '+esc(first):'')+'</span></h2></div>'+live+'</div>';
  h+='<div class="sim-g"><div><div class="panel"><div class="sim-h"><h3>Needs you'+(N.length?' <em>'+N.length+'</em>':'')+'</h3></div>'+
    (N.length?show.map(row).join('')+(N.length>5?'<button class="btn-2 full" style="margin-top:6px" onclick="simAll()">'+(ALLN?'Show fewer':'Show all '+N.length)+'</button>':''):'<div class="sim-ok">'+LK.tile('check','ok')+'<span>Nothing needs you right now.</span></div>')+'</div>';
  if(canWork()){
    h+='<div class="sim-acts"><button class="btn" onclick="goScreen(\'work\',\'wo\');setTimeout(newWoForm,120)">New work order</button><button class="btn-2" onclick="scanTag()">Scan a tag</button></div>';
    const t=new Date().toLocaleDateString('en-CA');
    h+='<div class="panel"><div class="sim-h"><h3>Your work'+(W.length?' <em>'+W.length+'</em>':'')+'</h3><button class="td-lnk" onclick="goScreen(\'work\',\'wo\')">All work ›</button></div>'+
      (W.length?W.slice(0,4).map(w=>'<div class="sim-r"><button class="m" onclick="openWo('+w.id+')">'+LK.tile(w.source==='pm'?'calendar':'wrench',w.priority==='emergency'||(w.due_date&&w.due_date<t)?'late':w.priority==='high'?'soon':'')+'<span class="x"><b>'+esc(w.title)+'</b><small>#'+w.id+(w.building?' · '+esc(w.building):'')+(w.due_date?(w.due_date<t?' · overdue':w.due_date===t?' · due today':''):'')+'</small></span></button></div>').join(''):'<div class="sim-ok">'+LK.tile('check','ok')+'<span>No open work assigned to you.</span></div>')+'</div>';
  }
  h+='</div><div>';
  if(M)h+=fold('morning','calendar','Morning list','Made at '+esc(at(M.made_at)),M.lines.map(l=>{const i=put({go:l.go,kind:'x'});return '<div class="sim-r"><button class="m" onclick="simGo('+i+')">'+LK.tile(MI[l.k]||'info',ringTone[l.state])+'<span class="x"><b>'+esc(l.text)+'</b>'+(l.sub?'<small>'+esc(l.sub)+'</small>':'')+'</span></button></div>'}).join(''));
  if(P.length)h+=fold('house','box','Housekeeping',P.length+' thing'+(P.length===1?'':'s')+' for a quiet hour',P.map(row).join(''));
  h+=fold('handled','history','Handled for you',D.length?'Last: '+esc(D[0].text):'Nothing in the last 7 days',D.length?(()=>{let d='',o='';D.slice(0,20).forEach(x=>{const k=dayOf(x.at);if(k!==d){d=k;o+='<div class="sim-sh" style="margin:14px 0 2px;font-size:14px">'+esc(k)+'</div>'}const i=put({go:x.go,kind:'x'});o+='<div class="sim-r"><button class="m" '+(x.go?'onclick="simGo('+i+')"':'style="cursor:default"')+'><span class="x"><b>'+esc(x.text)+'</b>'+(x.sub?'<small>'+esc(x.sub)+'</small>':'')+'</span></button><span class="w">'+esc(new Date(x.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}))+'</span></div>'});return o})():'<div class="dim" style="padding:12px 0">When the app does something by itself, it shows here.</div>');
  if(window.VIEWS3D&&(ROLE_TABS[ME.role]||[]).includes('plant'))h+='<div class="panel"><div class="sim-h"><h3>Equipment in 3D</h3></div><div class="td-3d">'+VIEWS3D.map(v=>'<button onclick="goPlant(\''+v[1]+'\''+(v[2]?',1':'')+')">'+navIcons.cube+'<span>'+v[0]+'</span></button>').join('')+'</div></div>';
  h+='</div></div><div class="sim-foot"><button onclick="openFind()">Find any screen</button><button onclick="simSet(false)">Show the full app</button></div>';
  b.innerHTML=h;
}
let busy=false;
SIM.today=async function(b,force){
  if(!b)return;if(!b.dataset.sim){b.dataset.sim=1;if(OPEN.morning==null)OPEN.morning=new Date().getHours()<11||innerWidth>=900;b.innerHTML='<div class="panel"><span class="spin"></span><span class="dim">Loading today</span></div>'}
  if(SIM.home&&!force)drawToday();
  if(busy)return;busy=true;
  try{const [H,W]=await Promise.all([api('/simple/home'),canWork()?api('/workorders?view=mine').catch(()=>null):null]);
    SIM.home=H;SIM.mine=W?(W.workorders||[]).filter(w=>!['done','cancelled'].includes(w.status)):[];
    const n=$('bellN');n.textContent=H.count>99?'99+':H.count;n.classList.toggle('hide',!H.count);
    if(SIM.on&&TAB==='today')drawToday();
  }catch(e){if(!SIM.home)b.innerHTML='<div class="panel"><b>Today did not load</b><div class="dim">'+esc(e.message)+'</div><button class="btn-2" style="margin-top:10px" onclick="SIM.today($(\'todayBody\'),1)">Try again</button></div>'}
  finally{busy=false}
};
setInterval(()=>{if(SIM.on&&TAB==='today'&&!document.hidden&&TOKEN)SIM.today($('todayBody'))},120000);

/* ---------- a work order filled in from an alarm; a person creates it ---------- */
window.simWo=async function(id,b){
  if(b)b.disabled=true;
  try{
    AL=Object.assign({demo:false},await api('/plant/alarms/'+id));const a=AL.alarm,{checks}=alChecks(a);
    let d=alSummary(true);if(!AL.diagnosis&&checks.length)d+='\n\nChecks:\n'+checks.map(c=>'- '+c).join('\n');
    sheet('New work order','Filled in from the alarm','<div class="panel">'+F('Title',inp('swT',a.title.slice(0,160)))+'<label class="fl">Details</label><textarea id="swD" style="min-height:210px">'+esc(d.slice(0,4000))+'</textarea>'+
      '<div class="dim" style="font-size:13.5px;margin-top:6px">Where: '+esc([AL.unit?AL.unit.apt:'',a.equipment].filter(Boolean).join(' · ')||'Central plant')+'. Priority is set from the alarm and you can change it after.</div>'+
      '<button class="btn full" id="swB" style="margin-top:14px;min-height:50px" onclick="simWoGo()">Create work order</button>'+errBox('swM')+'</div>');
  }catch(e){toast(e.message)}finally{if(b)b.disabled=false}
};
window.simWoGo=()=>woOnce('al.'+AL.alarm.id,$('swB'),async()=>{
  const a=AL.alarm,dev=alAhuDev(a),ahu=dev?ahuMeta().find(x=>String(x.dev)===String(dev)):null,u=AL.unit,t=val('swT');if(!t){showErr('swM','Give it a title');return}
  try{const r=await api('/workorders',{method:'POST',body:{title:t.slice(0,160),apt:u?u.apt:'',building:u&&u.building?u.building:ahu?ahu.building:'Central plant',location:ahu?ahu.tag+' · '+ahu.name:(a.equipment||''),
      category:['tower','coldcw','frz.cw'].includes(a.rule)?'Cooling tower':'HVAC',alarm_id:a.id,priority:'auto',priority_hint:a.level==='critical'?'high':'normal',description:$('swD').value.slice(0,4000)}});
    closeSheet();woMadeFromAlert(r.workorder,r);if(TAB==='today')SIM.today($('todayBody'),1)}
  catch(e){showErr('swM',e)}
});

/* ---------- Plant ---------- */
window.simPl=v=>{PLVIEW=v;plBuilt='';drawPlant();const o=document.querySelector('.sim-pl .on');if(o)o.scrollIntoView({block:'nearest',inline:'center'})};
SIM.plantTabs=function(){
  const w=AWAY[PLVIEW];
  if(w)return '<button class="sim-back" onclick="'+(w[1]==='setup'?'goScreen(\'setup\')':'simPl(\''+w[1]+'\')')+'">‹ '+(w[1]==='setup'?'Setup':w[1]==='plant'?'Plant overview':'Air side')+'</button><div class="sim-sh" style="margin-top:0">'+w[0]+'</div>';
  const g=PLANT.find(x=>x[1].some(v=>v[0]===PLVIEW))||PLANT[0],H=SIM.home;
  let h='<div class="subnav sim-pl">'+PLANT.map(x=>'<div class="'+(x===g?'on':'')+'" onclick="simPl(\''+x[1][0][0]+'\')">'+x[0]+'</div>').join('')+'</div>';
  if(g[1].length>1)h+='<div class="filters">'+g[1].map(v=>'<div class="'+(v[0]===PLVIEW?'on':'')+'" onclick="simPl(\''+v[0]+'\')">'+v[1]+'</div>').join('')+'</div>';
  if(PLVIEW==='plant'&&H&&H.held)h+='<button class="sim-held" onclick="simHeld()">'+ic('clock')+'<span><b>'+H.held+' point'+(H.held===1?'':'s')+' held by hand</b><small>'+(H.held_late?esc(H.held_late):'These don\'t follow the schedule until someone lets go of them.')+'</small></span>'+ic('right')+'</button>';
  return h;
};
window.simHeld=function(){if(window.smHeld)smHeld();simPl('adjust')};

/* ---------- buttons for screens that lost their tab ---------- */
const links=(pane,L)=>{if(!pane||pane.querySelector(':scope>.sim-more'))return;const d=document.createElement('div');d.className='sim-more';d.innerHTML=L.map(([l,j])=>'<button class="btn-2" onclick="'+j+'">'+l+'</button>').join('');pane.insertBefore(d,pane.firstChild)};
function extras(){
  document.querySelectorAll('.sim-more').forEach(e=>{if(!SIM.on)e.remove()});
  if(!SIM.on)return;
  if(TAB==='work'&&WORKVIEW==='pm')links($('pmPane'),[['Filters',"goScreen('filters')"]]);
  if(TAB==='record')links($('tab-record'),[['Property map',"goScreen('map')"]]);
  if(TAB==='reports')links($('reportsBody'),[['Dashboard and scorecard',"goScreen('dash')"]]);
  if(TAB==='work'&&WORKVIEW==='events')apPanel();
}
// The Autopilot, on top of Events.
let APD=null,APT=0;
async function apPanel(){
  const p=$('evPane');if(!p||p.classList.contains('hide'))return;
  if(!APD||Date.now()-APT>120000){APT=Date.now();try{APD=await api('/autopilot')}catch(e){APD={events:[]}}}
  if(!SIM.on||TAB!=='work'||WORKVIEW!=='events'||$('simAp')||!(APD.events||[]).length)return;
  const d=document.createElement('div');d.id='simAp';d.className='panel';
  d.innerHTML='<div class="sim-h"><h3>Getting rooms ready</h3><button class="td-lnk" onclick="goScreen(\'autopilot\')">Autopilot ›</button></div>'+APD.events.slice(0,3).map(e=>apRow(e)).join('');
  p.insertBefore(d,p.firstChild);
}
let xT=0;
new MutationObserver(()=>{if(!SIM.on)return;clearTimeout(xT);xT=setTimeout(extras,30)}).observe($('tab-work').parentNode,{childList:true,subtree:true});

/* ---------- search finds everything by its old name ---------- */
const V=(t,v,x)=>[t,'Plant',()=>goPlant(v),x||''],S=(t,k,tab,x)=>[t,k,()=>goScreen(tab),x||''];
SIM.find=()=>{
  if(!team())return [];
  const ok=t=>(ROLE_TABS[ME.role]||[]).includes(t),L=[];
  if(ok('plant'))L.push(V('York faults','faults','chiller panel message code'),V('Heating boilers','boilers','hot water b-1 b-2'),V('Domestic hot water','dhw','dhw tank'),V('Fan coils','fcus','fcu'),V('Zones','zones','vav room'),V('Exhaust fans','efs','ef'),V('Walk-ins','refs','cooler freezer box'),V('Discharge air','dat','supply air temperature'),V('All points','bas','bas device bacnet'),V('Gateway','setup','hvac pc data link demo mode simulation'));
  if(ok('setup'))L.push(S('Setup','Settings','setup','self-check background work backup ai phone alerts'));
  if(SIM.on)[['Filters','Work','filters','filter sizes change'],['Autopilot','Work','autopilot','event rooms ready'],['Property map','Equipment','map','map buildings'],['Dashboard','Business','dash','scorecard kpi numbers'],['Team','Setup','team','accounts people users']].forEach(x=>{if(ok(x[2]))L.push(S(...x))});
  return L;
};

/* ---------- Setup ---------- */
let SD=null;
const srow=(icon,t,sub,js,right)=>'<div class="sim-r"><button class="m" onclick="'+js+'">'+LK.tile(icon)+'<span class="x"><b>'+t+'</b><small>'+sub+'</small></span></button>'+(right||LK.icon('right'))+'</div>';
async function loadSetup(){
  const b=$('setupBody');if(!b)return;if(!SD&&mgr())b.innerHTML='<div class="panel"><span class="spin"></span><span class="dim">Loading setup</span></div>';
  if(mgr())try{SD=await api('/simple/setup')}catch(e){SD=null;b.innerHTML='<div class="panel">'+esc(e.message)+'</div>'}
  drawSetup();
}
window.loadSetup=loadSetup;
const WORD={on:['ok','On'],off:['none','Off'],failed:['late','Failed'],stopped:['late','Stopped']},CW={ok:'OK',soon:'Look at it',late:'Needs fixing',none:'Not used'};
function drawSetup(){
  const b=$('setupBody');if(!b)return;let h='';const adm=ME.role==='admin';
  if(SIM.can)h+='<button class="sim-sw" role="switch" aria-checked="'+SIM.on+'" onclick="simSet('+!SIM.on+')"><span><b>Simple view</b><small>Fewer screens, same data. Only changes your account.</small></span><i class="sim-t"></i></button>';
  h+='<div class="sim-g"><div>';
  if(SD){
    h+='<div class="sim-sh" style="margin-top:4px">Self-check</div><div class="panel sim-l">'+SD.checks.map(c=>'<div class="sim-r"><span class="x"><b>'+esc(c.name)+'</b><small>'+esc(c.text.replace(/\.$/,''))+(c.fix&&c.state!=='ok'?'. '+esc(c.fix):'')+'</small></span>'+LK.status(c.state,CW[c.state])+'</div>').join('')+'</div>';
    const p=SD.phone;
    h+='<div class="sim-sh">Phone alerts</div><div class="panel"><div class="sim-h"><h3>'+(p.ready?'Set up':'Not set up yet')+'</h3>'+LK.status(p.state,p.state==='ok'?'Working':p.state==='soon'?'Not tested':'Not working')+'</div><p class="mid" style="margin:4px 0 12px;font-size:14.5px">'+
      (p.ready?'A test goes to the phones that get plant alarms. '+(p.last_ok?'Last one that went through: '+esc(at(p.last_ok))+'.':'None has gone through yet.'):'Right now an alarm only shows while the app is open. Three steps: install the free ntfy app, subscribe to a long private name you make up, then add that name on Render as NTFY_TOPIC. Acknowledge open alarms first, because they repeat as soon as it is set.')+'</p>'+
      '<button class="btn full" id="simTst" onclick="simTest()"'+(p.ready?'':' disabled')+'>Send a test alert</button><div class="dim" id="simTM" style="margin-top:8px"></div></div>';
    h+='<div class="sim-sh">Working in the background</div><div class="panel sim-l">'+SD.jobs.map(j=>'<div class="sim-r"><span class="x"><b>'+esc(j.name)+'</b><small>'+esc(j.what)+(j.state==='failed'||j.state==='stopped'?' <span style="color:var(--late);font-weight:700">'+WORD[j.state][1]+(j.note?': '+esc(j.note):'')+'</span>':j.off?' Turned off'+(j.set_by?' by '+esc(j.set_by):'')+'.':'')+'</small></span><button role="switch" aria-label="'+esc(j.name)+'" aria-checked="'+!j.off+'" onclick="simJob(\''+j.job+'\','+j.off+')" style="border:0;background:none;padding:8px 0;cursor:pointer"><i class="sim-t" style="display:block"></i></button></div>').join('')+
      '<div class="dim" style="font-size:13.5px;padding:10px 0;border-top:1px solid var(--edge)">None of these change equipment or delete anything. Alarm watching, joining repeat work orders, opening PM work and the nightly backup always run.</div></div>';
  }
  h+='</div><div><div class="sim-sh" style="margin-top:4px">Plant data</div><div class="panel sim-l">'+srow('search','All points','Every point on every controller',"goPlant('bas')")+srow('edit','Adjust points','Change one point, or see what is held by hand',"goPlant('adjust')")+srow('bolt','Gateway and demo mode','The link to the HVAC PC, and the practice simulation',"goPlant('setup')")+'</div>';
  if(mgr())h+='<div class="sim-sh">People and alerts</div><div class="panel sim-l">'+((ROLE_TABS[ME.role]||[]).includes('team')?srow('people','Team','Accounts and what each person can do',"goScreen('team')"):'')+srow('phone','Alert settings','Who gets emails and texts',"alertSettings()")+srow('qr','Staff request page','The link and QR signs for reporting a problem',"requestSheet()")+'</div>'+
    '<div class="sim-sh">Safekeeping</div><div class="panel sim-l">'+(adm&&typeof dataSheet==='function'?srow('history','Back up data','Download a copy or restore one',"dataSheet()"):'')+(typeof aiCheck==='function'?srow('bolt','Check AI connection','Tests the AI keys on the server',"aiCheck()"):'')+'</div>';
  if(SD){
    const N={today:'Today',work:'Work orders',pm:'PM schedule',events:'Events',record:'Equipment',history:'Equipment record',diagnose:'Diagnose',dash:'Dashboard',lifesafety:'Life safety',capital:'Capital plan',map:'Property map',boilers:'Heating boilers',raypak:'Commons Raypak',dhw:'Domestic hot water',ahus:'Air handlers',fcus:'Fan coils',efs:'Exhaust fans',refs:'Walk-ins',dat:'Discharge air',bas:'All points',adjust:'Adjust points',history2:'Trend log',faults:'York faults',course:'Golf course'};
    const nm=s=>{const [a,b2]=s.split(':');if(a==='plant')return b2==='history'?'Trend log':b2==='setup'?'Gateway':b2==='floors'?'Rooms':!b2||b2==='plant'?'Plant overview':N[b2]||b2[0].toUpperCase()+b2.slice(1);if(a==='work')return b2==='pm'?N.pm:b2==='events'?N.events:N.work;return N[a]||a[0].toUpperCase()+a.slice(1)};
    h+='<div class="sim-sh">Screens people open</div><div class="panel"><div class="dim" style="font-size:13.5px;margin-bottom:6px">Last 30 days'+(SD.first?', counting since '+esc(new Date(SD.first+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric'})):'')+'. No names are kept.</div>'+
      (SD.opens.length?SD.opens.map(o=>'<div class="sim-c"><span>'+esc(nm(o.screen))+'</span><b>'+o.n+'</b></div>').join(''):'<div class="dim">Nothing counted yet.</div>')+'</div>';
  }
  b.innerHTML=h+'</div></div>';
}
window.simJob=async(j,on)=>{try{SD.jobs=(await api('/simple/jobs/'+j,{method:'POST',body:{on}})).jobs;if(j==='sort')SIM.sort=!!on;drawSetup();toast(on?'Turned on':'Turned off')}catch(e){toast(e.message)}};
window.simTest=async function(){
  const b=$('simTst'),m=$('simTM');b.disabled=true;m.textContent='Sending';
  try{const d=await api('/alerts/test',{method:'POST'}),ok=d.push||d.sms;await loadSetup();$('simTM').textContent=ok?'Sent. Check that it shows on your phone with the app closed.':'It did not go through. The reason is under Self-check.'}
  catch(e){m.textContent=e.message;b.disabled=false}
};

/* ---------- opening a screen: counts, and the extras above ---------- */
let LASTC='',LASTAT=0;
function count(){
  if(!ME||!TOKEN||!navigator.onLine)return;
  const k=TAB+(TAB==='work'&&WORKVIEW!=='wo'?':'+WORKVIEW:TAB==='plant'?':'+PLVIEW:'');
  if(k===LASTC&&Date.now()-LASTAT<60000)return;LASTC=k;LASTAT=Date.now();
  api('/simple/open',{method:'POST',body:{screen:k}}).catch(()=>{});
}
showTab=(o=>function(){const r=o.apply(this,arguments);if(TAB==='setup')loadSetup();setTimeout(()=>{count();extras()},0);return r})(showTab);
drawPlant=(o=>function(){const r=o.apply(this,arguments);if(TAB==='plant')count();return r})(drawPlant);
// Signed in before this file finished loading.
if(ME&&TOKEN)boot();
})();
