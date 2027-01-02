/* Clubhouse IQ navigation, version 3.
   - Six areas: Today, Work, Equipment, Plant, Safety, Business. Each area shows
     its own screens as tabs, so nothing sits more than two taps away.
   - Wide screens: a navy side rail with the open area's screens under it.
     Phones: a five-button bar by role, everything else in the menu.
   - One search for equipment, rooms, work orders, parts, vendors and screens
     (Ctrl K or / on a keyboard).
   - Clubhouse / Course switch opens Course IQ inside the app.
   - Back button and browser history move between screens and close sheets.
   Loaded after the feature scripts and shares their globals. */
(function(){
const ic=p=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+p+'</svg>';
const SVG={};
document.querySelectorAll('[data-tab]').forEach(e=>{const s=e.querySelector('svg');if(s&&!SVG[e.dataset.tab])SVG[e.dataset.tab]=s.outerHTML;});
Object.assign(SVG,{
  filters:ic('<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9h16M4 14h16M9 4v16M14 4v16"/>'),
  today:ic('<path d="M3.5 11 12 4l8.5 7M5.5 9.5V20h13V9.5M10 20v-5.5h4V20"/>'),
  autopilot:ic('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2M7.500 3.200 5 5M16.500 3.200 19 5"/>'),
  course:ic('<path d="M7 21V3l10 4.500L7 12M4 21h9"/>'),
  pm:ic('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.500 3v4M15.500 3v4M9 15l2 2 4-4"/>'),
  safety:ic('<path d="M12 3 5 6v5.500c0 4.300 2.900 7.600 7 9.500 4.100-1.900 7-5.200 7-9.500V6zM9 12l2.200 2.200L15.200 10"/>'),
  events:ic('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.500 3v4M15.500 3v4M8 14h3M8 17h6"/>'),
  assets:ic('<path d="M4 12V5a1 1 0 0 1 1-1h7l8 8-8 8z"/><circle cx="8.500" cy="8.500" r="1.500"/>'),
  cube:ic('<path d="M12 3 4 7.500v9L12 21l8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>'),
  search:ic('<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>'),
  plus:ic('<path d="M12 5v14M5 12h14"/>'),
  scan:ic('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 13v3"/>'),
  menu:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'
});
window.navIcons=SVG;
const LABEL={setup:'Setup',today:'Today',work:'Work orders',diagnose:'Diagnose',record:'Equipment',plant:'Plant',dash:'Dashboard',kitchen:'Kitchen',autopilot:'Autopilot',course:'Golf course',
  map:'Map',assets:'Assets',filters:'Filters',lifesafety:'Life safety',parts:'Parts',vendors:'Vendors',capital:'Capital plan',reports:'Reports',team:'Team'};
/* Area: key, name, icon, screens. A screen is [tab, label, work view]. */
let AREAS=[
  ['today','Today','today',[['today','Overview'],['autopilot','Autopilot']]],
  ['work','Work','work',[['work','Work orders','wo'],['work','PM schedule','pm'],['filters','Filters'],['work','Events','events']]],
  ['equip','Equipment','record',[['record','All equipment'],['assets','Assets'],['map','Map'],['parts','Parts']]],
  ['plant','Plant','plant',[['plant','Plant']]],
  ['safety','Safety','safety',[['lifesafety','Life safety'],['kitchen','Kitchen']]],
  ['biz','Business','dash',[['dash','Dashboard'],['reports','Reports'],['capital','Capital plan'],['vendors','Vendors'],['team','Team']]]
];
/* 3D and animated equipment views, each one tap from Today and the menu.
   [label, plant view, 1 for the full 3D plant drawing] */
const VIEWS3D=[['3D plant','plant',1],['Air handlers','ahus'],['Fan coils','fcus'],['Zones','zones'],['Exhaust fans','efs'],['Walk-ins','refs'],['Heating boilers','boilers'],['Commons Raypak','raypak'],['Domestic hot water','dhw']];
window.goPlant=function(view,draw){closeMore();PLVIEW=view;plBuilt='';
  if(draw){PLOV='draw';try{localStorage.setItem('plOv2','draw')}catch(e){}if(window.H3&&H3.webgl()&&!H3.plantOn())H3.setPlant(1)}
  goScreen('plant')};
const PHONE={admin:['today','work','diagnose','equip','plant'],manager:['today','work','diagnose','equip','plant'],tech:['today','work','diagnose','equip','plant'],viewer:['today','work','plant','safety','biz'],staff:[]};

/* ---------- screens this file adds ---------- */
const add=(t,html)=>{if(!ALLTABS.includes(t))ALLTABS.push(t);TITLES[t]='';const d=document.createElement('div');d.id='tab-'+t;d.className='hide';d.innerHTML=html;$('tab-work').parentNode.insertBefore(d,$('tab-work'));};
add('today','<div id="todayBody"></div>');add('autopilot','<div id="apBody"></div>');add('course','<div id="courseBody"></div>');
const grant=(roles,t)=>roles.forEach(r=>{if(ROLE_TABS[r]&&!ROLE_TABS[r].includes(t))ROLE_TABS[r].unshift(t)});
grant(['admin','manager','tech'],'course');grant(['admin','manager','tech','viewer'],'autopilot');grant(['admin','manager','tech','viewer'],'today');
Object.assign(TITLES,{plant:'Central plant',lifesafety:'Life safety',capital:'Capital plan',autopilot:'Club Autopilot'});

const roleOf=()=>(ME&&ME.role)||'tech';
const allowedTabs=()=>ROLE_TABS[roleOf()]||ROLE_TABS.tech;
const FULL=AREAS;
/* The simple view (simple-ui.js) swaps in a shorter list. A screen with a 4th value
   has no tab of its own: it opens from a button, search or an old link. */
window.navAreas=L=>{AREAS=L||FULL;if(ME)navBuild()};
const screens=a=>a[3].filter(s=>!s[3]&&allowedTabs().includes(s[0])&&(!isStaff()||!s[2]||s[2]==='wo'));
const areas=()=>AREAS.filter(a=>screens(a).length);
const isOn=s=>TAB===s[0]&&(!s[2]||WORKVIEW===s[2])||(s[0]==='record'&&TAB==='history');
const areaOf=()=>TAB==='diagnose'||TAB==='course'?null:AREAS.find(a=>a[3].some(isOn))||AREAS.find(a=>a[3].some(s=>s[0]===TAB))||null;
window.goScreen=function(tab,view){closeMore();if(view){if(view==='wo')WOUNIT='';WORKVIEW=view}showTab(tab);window.scrollTo(0,0)};
const goJs=s=>"goScreen('"+s[0]+"'"+(s[2]?",'"+s[2]+"'":'')+')';

/* ---------- header: search, menu, Clubhouse / Course ---------- */
const mb=document.createElement('button');mb.className='bell';mb.id='menuBtn';mb.setAttribute('aria-label','Menu');mb.innerHTML=SVG.menu;mb.onclick=()=>openMore();
$('whobox').insertBefore(mb,$('avatarBtn'));
const sb=document.createElement('button');sb.id='findBtn';sb.type='button';sb.innerHTML=SVG.search+'<span>Search equipment, work, parts</span><kbd data-noi18n>Ctrl K</kbd>';sb.setAttribute('aria-label','Search');sb.onclick=()=>openFind();
$('whobox').insertBefore(sb,$('bellBtn'));
const sw=document.createElement('div');sw.id='appSwitch';sw.setAttribute('role','group');sw.setAttribute('aria-label','App');
sw.innerHTML='<button data-app="club" data-noi18n>Clubhouse</button><button data-app="course">Course</button>';
document.querySelector('.hdr-top').insertBefore(sw,$('whobox'));
sw.querySelectorAll('button').forEach(b=>b.onclick=()=>{if(b.dataset.app==='course')goScreen('course');else if(TAB==='course')goScreen(lastClub||'today')});
let lastClub='today';

const hub=document.createElement('nav');hub.id='hubNav';hub.setAttribute('aria-label','Screens in this area');$('pageTitle').insertAdjacentElement('afterend',hub);

const tile=(l,js,svg,s)=>'<button class="more-t" onclick="'+js+'"'+(s?' data-t="'+s[0]+'" data-v="'+(s[2]||'')+'"':'')+'>'+(svg||'')+'<span>'+l+'</span></button>';
window.VIEWS3D=VIEWS3D;
/* The 3D view of one piece of equipment, from its record: [plant view, id to open]. null when there is none. */
window.unit3d=function(tag){
  const t=String(tag||'').toUpperCase().trim(),L=(typeof ahuMeta==='function'?ahuMeta():[]),a=L.find(x=>x.tag.toUpperCase()===t);
  if(a)return ['ahus',a.dev];
  if(/^FCU-\d+$/.test(t))return ['fcus',t];
  if(/^EF-/.test(t))return ['efs',t];
  if(/^Z-\d/.test(t))return ['zones',t];
  if(/^(BLR|B)-\d+$/.test(t))return ['boilers'];
  if(/^DHW/.test(t))return ['dhw'];
  if(/RAYPAK|^B-C\d/.test(t))return ['raypak'];
  if(/WIC|WIF|^WI-|WALK/.test(t))return ['refs'];
  if(/^(CT|CH|P|HX|PHX|ET|CHWP|CWP|HWP)-\d+$/.test(t))return ['plant'];
  return null};
window.goUnit3d=function(tag){
  const u=unit3d(tag);if(!u)return;
  if(window.H3&&H3.webgl()&&!H3.on()&&u[0]!=='plant')H3.set(1);
  goPlant(u[0],u[0]==='plant'?1:0);if(u[1]==null)return;
  let n=0;const go=()=>{if(TAB!=='plant')return;
    if(typeof PL!=='undefined'&&PL&&(typeof plBuilt==='undefined'||plBuilt)){
      if(u[0]==='ahus')return ahuOpen(u[1]);
      const e=eqVals().find(x=>x.tag.toUpperCase()===u[1]);if(e)eqOpen(e.id);return}
    if(++n<60)setTimeout(go,150)};setTimeout(go,150)};
const goV=v=>"goPlant('"+v[1]+"'"+(v[2]?',1':'')+')';
function navBuild(){
  const role=roleOf(),A=areas(),nav=$('tabs'),phone=PHONE[role]||PHONE.tech;
  const cta=allowedTabs().includes('diagnose');
  nav.innerHTML='<div class="rail">'+(cta?'<div class="tab rail-cta" data-tab="diagnose">Diagnose'+SVG.diagnose+'</div>':'')+
    A.map(a=>'<div class="area" data-area="'+a[0]+'"><button class="area-b" onclick="'+goJs(screens(a)[0])+'">'+(SVG[a[2]]||'')+'<span>'+(isStaff()?(a[0]==='work'?'My requests':LABEL[screens(a)[0][0]]):a[1])+'</span>'+(a[0]==='work'?'<i class="bdg hide" id="woBadge"></i>':'')+'</button>'+
      (screens(a).length>1?'<div class="area-s">'+screens(a).map((s,i)=>'<button data-s="'+i+'" onclick="'+goJs(s)+'">'+s[1]+'</button>').join('')+'</div>':'')+'</div>').join('')+
    '<div class="navbtn" id="moreBtn">Settings'+SVG.menu+'</div></div>'+
    '<div class="pbar">'+(isStaff()?A:phone.map(k=>k==='diagnose'?k:A.find(a=>a[0]===k)).filter(Boolean)).map(a=>a==='diagnose'?(cta?'<button class="bar-b mid" data-dx="1" onclick="goScreen(\'diagnose\')"><i>'+SVG.diagnose+'</i><span>Diagnose</span></button>':''):
      '<button class="bar-b" data-area="'+a[0]+'" onclick="'+goJs(screens(a)[0])+'">'+(SVG[a[2]]||'')+'<span>'+(isStaff()&&a[0]==='work'?'My requests':isStaff()?LABEL[screens(a)[0][0]]:a[1])+'</span>'+(a[0]==='work'?'<i class="bdg hide" data-wob="1"></i>':'')+'</button>').join('')+'</div>';
  nav.querySelector('.rail-cta')&&(nav.querySelector('.rail-cta').onclick=()=>goScreen('diagnose'));
  $('moreBtn').onclick=()=>openMore();
  // menu: every area and its screens, then settings
  MORE_TABS.length=0;
  const g=document.querySelector('.more #moreGroups')||(()=>{const old=document.querySelector('.more .more-grid');const d=document.createElement('div');d.id='moreGroups';old.replaceWith(d);return d})();
  g.innerHTML=(allowedTabs().includes('course')?'<button class="more-course" onclick="goScreen(\'course\')">'+SVG.course+'<span><b>Course IQ</b><small>Crew, spray, fleet and the course map</small></span><em>›</em></button>':'')+
    (isStaff()?'':A.filter(a=>!(window.SIM&&SIM.on)||!phone.includes(a[0])).map(a=>'<div class="more-sec">'+a[1]+'</div><div class="more-grid">'+screens(a).map(s=>tile(s[1],goJs(s),SVG[s[2]==='pm'||s[2]==='events'?s[2]:s[0]],s)).join('')+
      (a[0]==='plant'&&!(window.SIM&&SIM.on)?VIEWS3D.map(v=>tile(v[0],goV(v),SVG.cube)).join(''):'')+'</div>').join(''));
  if(window.SIM&&SIM.on&&allowedTabs().includes('plant'))g.insertAdjacentHTML('afterbegin','<div class="more-sec">Equipment in 3D</div><div class="more-grid">'+VIEWS3D.map(v=>tile(v[0],goV(v),SVG.cube)).join('')+'</div>');
  $('findBtn').classList.toggle('hide',isStaff());
  sw.classList.toggle('hide',!allowedTabs().includes('course'));
  mark();
}
function mark(){
  if(!ME)return;
  const a=areaOf(),k=a&&a[0];
  document.querySelectorAll('#tabs [data-area]').forEach(e=>{const on=e.dataset.area===k;e.classList.toggle('on',on);
    if(on)e.querySelectorAll('.area-s button').forEach(b=>b.classList.toggle('on',isOn(screens(a)[+b.dataset.s])))});
  document.querySelectorAll('#tabs [data-dx]').forEach(e=>e.classList.toggle('on',TAB==='diagnose'));
  document.querySelectorAll('.more-t[data-t]').forEach(e=>e.classList.toggle('on',isOn([e.dataset.t,'',e.dataset.v])));
  sw.querySelectorAll('button').forEach(b=>b.classList.toggle('on',(b.dataset.app==='course')===(TAB==='course')));
  document.body.classList.toggle('in-course',TAB==='course');
  document.body.dataset.tab=TAB;
  const L=a?screens(a):[];
  hub.classList.toggle('hide',isStaff()||L.length<2);
  hub.innerHTML=L.map(s=>'<button class="'+(isOn(s)?'on':'')+'" onclick="'+goJs(s)+'">'+s[1]+'</button>').join('');
  const on=hub.querySelector('.on');if(on&&hub.scrollWidth>hub.clientWidth)hub.scrollLeft=on.offsetLeft-60;
  if(TAB==='work'&&!isStaff())$('pageTitle').textContent={wo:'Work orders',pm:'PM schedule',events:'Events'}[WORKVIEW]||'Work orders';
  else if(TAB==='record'||TAB==='history')$('pageTitle').textContent='Equipment';
}
setBadge=(orig=>function(n){try{orig.apply(this,arguments)}catch(e){}document.querySelectorAll('[data-wob]').forEach(b=>{b.textContent=n>99?'99+':n||'';b.classList.toggle('hide',!n)})})(setBadge);
if(typeof loadPm==='function')loadPm=(o=>function(){const r=o.apply(this,arguments);mark();return r})(loadPm);
if(typeof loadWos==='function')loadWos=(o=>function(){const r=o.apply(this,arguments);mark();return r})(loadWos);
if(typeof loadEvents==='function')loadEvents=(o=>function(){const r=o.apply(this,arguments);mark();return r})(loadEvents);

/* ---------- history: back moves between screens and closes sheets ---------- */
let popping=false,pendingBack=false,queued=[];
function pushNav(state,url){if(pendingBack){queued.push([state,url]);return}history.pushState(state,'',url);}
function tabFromHash(){const t=(location.hash||'').replace(/^#\/?/,'');return ALLTABS.includes(t)?t:'';}
showTab=(orig=>function(name){
  orig.apply(this,arguments);
  if(TAB!=='course')lastClub=TAB;
  try{sessionStorage.setItem('ciq_tab',TAB)}catch(e){}
  if(!popping&&tabFromHash()!==TAB){if(!location.hash)history.replaceState({tab:TAB},'','#'+TAB);else pushNav({tab:TAB},'#'+TAB);}
  mark();
  if(TAB==='today')loadToday();
  if(TAB==='course')loadCourse();
  if(TAB==='autopilot'&&window.loadAutopilot)loadAutopilot();
})(showTab);
sheet=(orig=>function(){const had=!!$('sheetBg');const r=orig.apply(this,arguments);if(!had)pushNav({tab:TAB,sheet:1},'#'+TAB);return r})(sheet);
closeSheet=(orig=>function(){const had=!!$('sheetBg');orig.apply(this,arguments);if(had&&!popping&&history.state&&history.state.sheet){pendingBack=true;history.back();}})(closeSheet);
openMore=(orig=>function(){const was=!$('moreBg').classList.contains('hide');orig.apply(this,arguments);if(!was)pushNav({tab:TAB,more:1},'#'+TAB)})(openMore);
closeMore=(orig=>function(){const was=!$('moreBg').classList.contains('hide');orig.apply(this,arguments);if(was&&!popping&&history.state&&history.state.more){pendingBack=true;history.back();}})(closeMore);
addEventListener('popstate',()=>{
  if(pendingBack){pendingBack=false;const q=queued;queued=[];q.forEach(([s,u])=>history.pushState(s,'',u));return;}
  popping=true;
  try{
    if($('findBg')){closeFind();return}
    if($('sheetBg')){closeSheet();return}
    if(!$('moreBg').classList.contains('hide')){closeMore();return}
    const t=tabFromHash();
    if(ME&&t&&t!==TAB&&allowedTabs().includes(t)){showTab(t);window.scrollTo(0,0);}
  }finally{popping=false}
});

/* ---------- search ---------- */
let FI=null,FI_AT=0,FSEL=0,FHITS=[];
const ACTIONS=()=>[
  canWork()&&['New work order','Action',()=>{WORKVIEW='wo';goScreen('work','wo');setTimeout(newWoForm,120)},'add create request repair'],
  canWork()&&['Scan a tag','Action',()=>scanTag(),'qr camera nfc'],
  canWork()&&['Start live video diagnosis','Action',()=>{goScreen('diagnose')},'camera ai help'],
  canWork()&&['Setpoints and overrides','Action',()=>{PLVIEW='controls';plBuilt='';goScreen('plant')},'controls damper bas chiller'],
  ['Rooms','Plant',()=>{PLVIEW='floors';plBuilt='';goScreen('plant')},'floor plan map temperature zones setpoint comfort'],
  ['Schedules','Plant',()=>{PLVIEW='sched';plBuilt='';goScreen('plant')},'schedule occupied unoccupied hours work week after hours alerton'],
  ['Air handlers','Plant',()=>{PLVIEW='ahus';plBuilt='';goScreen('plant')},'ahu doas'],
  ['Plant Advisor','Plant',()=>{PLVIEW='advisor';plBuilt='';goScreen('plant')},'suggestions automatic autopilot'],
  ['Forecast','Plant',()=>{PLVIEW='forecast';plBuilt='';goScreen('plant')},'prediction predict next hours'],
  ['Trend log','Plant',()=>{PLVIEW='history';plBuilt='';goScreen('plant')},'history graph download'],
  ['Adjust points','BAS',()=>{PLVIEW='adjust';plBuilt='';goScreen('plant')},'setpoint override point held'],
  ['Trends','Plant',()=>{PLVIEW='trends';plBuilt='';goScreen('plant')},'graph history chart'],
  ['Commons Raypak boiler','Plant',()=>{PLVIEW='raypak';plBuilt='';goScreen('plant')},'boiler hot water'],
  ['Alerts','Action',()=>alertsSheet(),'notifications bell'],
  !isStaff()&&['Staff request page and QR signs','Settings',()=>requestSheet(),'portal link kitchen'],
  ['Email and text alert settings','Settings',()=>alertSettings(),'notify sms'],
].filter(Boolean);
async function findLoad(){
  if(FI&&Date.now()-FI_AT<60000)return FI;
  const g=(p,f)=>api(p).then(f).catch(()=>[]);
  const [u,w,p,v,as]=await Promise.all([
    g('/units',d=>d.units.map(x=>{let m={};try{m=typeof x.system_meta==='string'?JSON.parse(x.system_meta||'{}'):x.system_meta||{}}catch(e){}return{t:x.apt,s:[x.system_type,m.serves,x.building].filter(Boolean).join(' · '),k:'Equipment',x:[x.manufacturer,m.model,m.serial,m.location].join(' '),go:()=>canWork()?openRecord(x.apt):goScreen('map')}})),
    g('/workorders?view=open',d=>d.workorders.map(x=>({t:x.title,s:'#'+x.id+' · '+[x.apt,x.building].filter(Boolean).join(' · '),k:'Work order',x:x.description,go:()=>openWo(x.id)}))),
    g('/parts',d=>d.parts.map(x=>({t:x.name,s:x.on_hand+' '+(x.uom||'')+' on hand'+(x.location?' · '+x.location:''),k:'Part',x:[x.part_no,x.fits,x.category].join(' '),go:()=>partSheet(x.id)}))),
    g('/vendors',d=>d.vendors.map(x=>({t:x.name,s:[x.trade,x.phone].filter(Boolean).join(' · '),k:'Vendor',x:x.contact,go:()=>vendorSheet(x.id)}))),
    g('/assets',d=>d.assets.filter(x=>x.id&&x.status!=='retired').map(x=>({t:x.name,s:[x.place,x.building,x.apt].filter(Boolean).join(' · '),k:'Asset',x:[x.make,x.model,x.serial,x.note,'AST-'+x.id].join(' '),go:()=>openAsset(x.id)})))]);
  FI=[...u,...w,...p,...v,...as];FI_AT=Date.now();return FI;
}
const fold=s=>String(s||'').toLowerCase().replace(/[^a-z0-9#]+/g,' ');
function findRun(q){
  const words=fold(q).split(' ').filter(Boolean);
  const nav=ACTIONS().concat(window.SIM?SIM.find():[]).map(([t,k,go,x])=>({t,s:'',k,x,go})).concat(areas().flatMap(a=>screens(a).map(s=>({t:s[0]==='today'?'Today':s[1],s:a[1],k:'Screen',x:'',go:()=>goScreen(s[0],s[2])}))));
  if(!words.length)return nav.slice(0,8);
  const all=nav.concat(FI||[]);
  return all.map(h=>{const t=fold(h.t),b=t+' '+fold(h.s)+' '+fold(h.x),tight=t.replace(/ /g,''),qq=words.join('');
    if(!words.every(w=>b.includes(w))&&!tight.includes(qq))return null;
    return [h,(tight===qq?100:0)+(tight.startsWith(qq)?40:0)+(t.includes(words[0])?20:0)+(h.k==='Equipment'?6:h.k==='Screen'||h.k==='Action'?8:0)-t.length/50]}).filter(Boolean).sort((a,b)=>b[1]-a[1]).slice(0,24).map(x=>x[0]);
}
function findDraw(){
  const q=$('findIn').value;FHITS=findRun(q);FSEL=Math.min(FSEL,Math.max(0,FHITS.length-1));
  $('findOut').innerHTML=FHITS.length?FHITS.map((h,i)=>'<button class="fh'+(i===FSEL?' on':'')+'" data-i="'+i+'"><span class="fh-k">'+h.k+'</span><span class="fh-t"><b>'+esc(h.t)+'</b>'+(h.s?'<small>'+esc(h.s)+'</small>':'')+'</span></button>').join(''):
    '<div class="empty">'+(FI?'Nothing matches. Try a tag, a room or a part number.':'<span class="spin"></span>Loading')+'</div>';
  $('findOut').querySelectorAll('.fh').forEach(b=>b.onclick=()=>findGo(+b.dataset.i));
}
function findGo(i){const h=FHITS[i];if(!h)return;closeFind();setTimeout(h.go,30)}
window.openFind=function(){
  if($('findBg')||!ME||isStaff())return;closeMore();FSEL=0;
  const d=document.createElement('div');d.id='findBg';d.innerHTML='<div class="find" role="dialog" aria-label="Search"><div class="find-in">'+SVG.search+'<input id="findIn" type="search" autocomplete="off" placeholder="AHU-4, Garden Room, belt, boiler vendor"><button onclick="closeFind()">Close</button></div><div id="findOut"></div></div>';
  d.onclick=e=>{if(e.target===d)closeFind()};document.body.appendChild(d);document.body.style.overflow='hidden';
  const i=$('findIn');i.oninput=()=>{FSEL=0;findDraw()};
  i.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();FSEL=Math.max(0,Math.min(FHITS.length-1,FSEL+(e.key==='ArrowDown'?1:-1)));findDraw();const o=$('findOut').querySelector('.on');if(o)o.scrollIntoView({block:'nearest'})}
    else if(e.key==='Enter'){e.preventDefault();findGo(FSEL)}else if(e.key==='Escape')closeFind()};
  findDraw();i.focus();findLoad().then(()=>{if($('findIn'))findDraw()});
};
window.closeFind=function(){const d=$('findBg');if(d)d.remove();if(!$('sheetBg'))document.body.style.overflow=''};
addEventListener('keydown',e=>{const typing=/^(INPUT|TEXTAREA|SELECT)$/.test((e.target||{}).tagName||'');
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openFind()}else if(e.key==='/'&&!typing&&ME&&!$('sheetBg')){e.preventDefault();openFind()}});

/* ---------- settings that used to sit at the bottom of other screens ---------- */
window.requestSheet=function(){const u=location.origin+'/request';closeMore();
  sheet('Staff request page','No login needed','<div class="panel"><div class="mid" style="margin-bottom:12px">Any employee can report a problem from their phone. Requests land in New requests, with a photo if they took one.</div><div class="linkbox">'+esc(u)+'</div>'+
    '<div class="acts" style="margin-top:12px"><button class="btn" onclick="window.open(\'/signs\',\'_blank\')">Print QR signs</button><button class="btn-2" onclick="copyText(\''+esc(u)+'\')">Copy link</button><button class="btn-2" onclick="window.open(\'/request\',\'_blank\')">Open it</button></div></div>')};
window.alertSettings=function(){closeMore();goScreen('reports');setTimeout(()=>{const e=$('notifyPanel');if(e)e.scrollIntoView({behavior:'smooth',block:'center'})},700)};
(()=>{const f=document.querySelector('.more-foot');if(!f)return;const t=document.createElement('div');t.className='more-sec';t.textContent='Settings';f.parentNode.insertBefore(t,f);
  const b=(l,js)=>{const x=document.createElement('button');x.className='btn-2 nostaff';x.textContent=l;x.onclick=js;f.insertBefore(x,f.firstChild)};
  b('Staff request page',()=>requestSheet());b('Alert settings',()=>alertSettings());})();
const _dd=window.drawDash;
if(_dd)window.drawDash=function(){_dd.apply(this,arguments);const b=$('dashBody');if(!b)return;
  b.querySelectorAll(':scope>.panel').forEach(p=>{const h=p.querySelector('.eyebrow'),t=h&&h.textContent;if(t==='Needs attention'&&!p.querySelector('.lv'))h.textContent='Urgent and overdue work';else if(/^Right now/.test(t||'')){p.id='dashKpi';b.insertBefore(p,b.firstChild)}})};
if(typeof dashAlerts==='function')dashAlerts=(o=>function(){const r=o.apply(this,arguments);const f=()=>{const k=$('dashKpi');if(k&&k.previousElementSibling)k.parentNode.insertBefore(k,k.parentNode.firstChild)};Promise.resolve(r).then(f,f);return r})(dashAlerts);

/* ---------- start on Today, or where you left off ---------- */
let lastRole=null;
enterApp=(orig=>function(){
  if(ME&&ME.role!=='staff'){let s='';try{s=sessionStorage.getItem('ciq_tab')||''}catch(e){}
    const want=(lastRole&&lastRole!==ME.role)?'today':(tabFromHash()||s||'today');TAB=(ROLE_TABS[ME.role]||ROLE_TABS.tech).includes(want)?want:'today';}
  lastRole=ME&&ME.role;FI=null;
  return orig.apply(this,arguments);
})(enterApp);
const _ar=applyRole;applyRole=function(){navBuild();const r=_ar.apply(this,arguments);$('workNav').classList.add('hide');return r};

/* ---------- Course IQ, inside the app ---------- */
let CF=null;
async function loadCourse(force){
  const b=$('courseBody');if(CF&&!force)return;
  b.innerHTML='<div class="course-load"><span class="spin"></span>Opening Course IQ</div>';
  try{
    const d=await api('/course/link');
    b.innerHTML='<iframe id="courseFrame" title="Course IQ" allow="geolocation; camera; fullscreen; clipboard-write"></iframe>';
    CF=d;$('courseFrame').src=d.url;
  }catch(e){CF=null;b.innerHTML='<div class="empty"><div class="big">Course IQ did not open</div>'+esc(e.message)+'<br><button class="btn" style="margin-top:14px" onclick="loadCourse(1)">Try again</button></div>'}
}
window.loadCourse=loadCourse;
addEventListener('message',e=>{if(CF&&e.origin===CF.origin&&e.data==='course-iq:expired'&&CF.linked)loadCourse(1)});
$('outBtn').addEventListener('click',()=>{CF=null;$('courseBody').innerHTML='';FI=null});

/* ---------- Today ---------- */
let todayT=null;
function hello(){const h=new Date().getHours();return h<12?'Good morning':h<17?'Good afternoon':'Good evening';}
function sec(id,title,link,cls){return '<section class="panel td-sec'+(cls?' '+cls:'')+'" id="'+id+'"><div class="td-hd"><h3>'+title+'</h3>'+(link||'')+'</div><div class="td-bd"><span class="spin"></span></div></section>';}
function fill(id,html){const e=$(id);if(e)e.querySelector('.td-bd').innerHTML=html;}
function lnk(label,js){return '<button class="td-lnk" onclick="'+js+'">'+label+' ›</button>';}
const QA=[['New work order',"goScreen('work','wo');setTimeout(newWoForm,120)",SVG.plus],['Scan a tag','scanTag()',SVG.scan],['Find equipment','openFind()',SVG.search],['PM due',"goScreen('work','pm')",SVG.pm],['Filters',"goScreen('filters')",SVG.filters],['3D plant',"goPlant('plant',1)",SVG.cube]];
function woRow(a,t){
  const late=a.due_date&&a.due_date<t;
  return '<div class="att" onclick="openWo('+a.id+')"><div style="flex:1;min-width:0"><div class="t">'+esc(a.title)+'</div>'+
    '<div class="m">#'+a.id+(a.apt?' · <span data-noi18n>'+esc(a.apt)+'</span>':'')+(a.building?' · '+esc(a.building):'')+(late?' · <span style="color:var(--rose)">overdue</span>':'')+'</div></div>'+
    '<div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">'+prTag(a.priority)+(a.status==='new'?stTag('new'):'')+(a.source==='pm'?'<span class="tag tpm">PM</span>':'')+'</div></div>';
}
function plantVal(P,k){return (P.points||[]).find(x=>x.key===k&&x.value!=null)||null;}
function heroFly(){
  const h=$('tdHero');if(!h||h.dataset.fly)return;h.dataset.fly=1;
  const c=navigator.connection||{};if(c.saveData||/(^|-)[23]g$/.test(c.effectiveType||'')||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  fetch('/api/public/flyover?o=landscape').then(r=>r.json()).then(j=>{if(!j||!j.url||!h.isConnected)return;const v=h.querySelector('video');
    v.addEventListener('playing',()=>{h.classList.add('fly');h.querySelector('.td-cr').textContent=j.credit||'Imagery © Google'},{once:true});
    v.src=j.url;const p=v.play();if(p&&p.catch)p.catch(()=>{});}).catch(()=>{});
}
// Stop the background video when it can't be seen.
setInterval(()=>{const v=document.querySelector('#tdHero video');if(!v||!v.src)return;const see=TAB==='today'&&!document.hidden&&v.getBoundingClientRect().bottom>0;if(see&&v.paused)v.play().catch(()=>{});else if(!see&&!v.paused)v.pause()},1500);

const ringS=(n,label,sub,js,col)=>'<button class="td-ring" onclick="'+js+'"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27"/><circle class="v" cx="32" cy="32" r="27" pathLength="100" stroke-dasharray="'+n+' 100" style="stroke:'+(col||(n>=90?'var(--mint)':n>=70?'var(--brass)':'var(--rose)'))+'"/><text x="32" y="38" text-anchor="middle" data-noi18n>'+n+'</text></svg><span><b>'+label+'</b><small>'+sub+'</small></span></button>';
const CARTS={full:'carts anywhere',ninety:'carts 90 degree',path_only:'cart path only',no_carts:'no carts'};

async function loadToday(){
  const b=$('todayBody');if(!b||!ME)return;
  if(window.SIM&&SIM.on&&!isStaff()){SIM.today(b);return}
  const role=roleOf(),shop=canWork(),mgr=isMgr()||role==='viewer',plantOk=allowedTabs().includes('plant'),courseOk=!isStaff();
  const d=new Date().toLocaleDateString(window.LANG||'en-US',{weekday:'long',month:'long',day:'numeric'});
  const first=(ME.name||'').trim().split(/\s+/)[0];
  if(!b.dataset.built||b.dataset.role!==role){
    b.innerHTML='<div class="td-hero" id="tdHero"><video muted playsinline loop preload="none"></video><div class="td-shade"></div><div class="td-in">'+
        '<div class="td-l"><div class="d" data-noi18n>'+esc(d)+'</div><h2><span>'+hello()+'</span><span data-noi18n>'+(first?', '+esc(first):'')+'</span></h2><p id="tdSay"></p></div><div class="td-wx" id="tdWx"></div></div><span class="td-cr"></span></div>'+
      (shop?'<div class="td-qa">'+QA.map(([l,js,s])=>'<button onclick="'+js.replace(/"/g,'&quot;')+'">'+s+'<span>'+l+'</span></button>').join('')+'</div>':'')+
      '<div class="td-grid"><div>'+sec('tdAp','Next events',lnk('Autopilot',"goScreen('autopilot')"),'td-ap')+sec('tdAlerts','Needs attention',lnk('All alerts','alertsSheet()'))+(shop?sec('tdMine','My work',lnk('All work',"goScreen('work','wo')")):'')+sec('tdPm','Preventive maintenance',lnk('Schedule',"goScreen('work','pm')"))+'</div>'+
      '<div>'+(plantOk?sec('tdPlant','Central plant',lnk('Open plant',"goScreen('plant')"))+sec('td3d','Equipment in 3D'):'')+(mgr?sec('tdKpi','This month',lnk('Dashboard',"goScreen('dash')")):'')+sec('tdScore','Club scorecard',lnk('Dashboard',"goScreen('dash')"))+(courseOk?sec('tdCourse','Golf course',allowedTabs().includes('course')?lnk('Open Course IQ',"goScreen('course')"):''):'')+'</div></div>'+
      '<div class="td-more">'+areas().flatMap(a=>screens(a)).filter(x=>!['today','work','diagnose','record','plant'].includes(x[0])).map(x=>'<span onclick="'+goJs(x)+'">'+x[1]+'</span>').join('')+'</div>';
    fill('td3d','<div class="td-3d">'+VIEWS3D.map(v=>'<button onclick="'+goV(v)+'">'+SVG.cube+'<span>'+v[0]+'</span></button>').join('')+(allowedTabs().includes('map')?'<button onclick="goScreen(\'map\')">'+(SVG.map||'')+'<span>Property map</span></button>':'')+'</div>');
    b.dataset.built=1;b.dataset.role=role;heroFly();
  }else{const h=b.querySelector('.td-l h2 span');if(h)h.textContent=hello();}
  const er=id=>e=>fill(id,'<div class="dim">'+esc(e.message)+'</div>');
  const jobs=[
    api('/alerts').then(r=>{ALERTS=r.alerts;const bn=$('bellN');bn.textContent=r.count>99?'99+':r.count;bn.classList.toggle('hide',!r.count);
      const seen=alertRows(ALERTS.map((a,i)=>Object.assign({i},a)).slice(0,5));
      fill('tdAlerts',seen+(ALERTS.length>5?'<button class="td-lnk" style="margin-top:10px" onclick="alertsSheet()">'+(ALERTS.length-5)+' more ›</button>':''));}).catch(er('tdAlerts')),
    Promise.all([api('/dashboard').catch(e=>{fill('tdPm','<div class="dim">'+esc(e.message)+'</div>');fill('tdKpi','<div class="dim">'+esc(e.message)+'</div>');throw e}),api('/ls').catch(()=>null),api('/kitchen').catch(()=>null)]).then(([D,L,K])=>{
      const w=D.wo||{},pm=D.pm||{};
      const bits=[];if(w.emergency)bits.push(w.emergency+' emergency');if(w.high)bits.push(w.high+' high priority');
      const say=$('tdSay');if(say)say.textContent=(w.open?w.open+' open repair'+(w.open===1?'':'s')+(bits.length?', '+bits.join(' and '):''):'No open repairs')+'. '+(pm.overdue?pm.overdue+' PM overdue.':'PM is on schedule.');
      let h='<div class="td-rings">'+(pm.on_time_pct!=null?ringS(pm.on_time_pct,'PM on time','90 days',"goScreen('work','pm')"):'')+(L&&L.score!=null?ringS(L.score,'Fire marshal','ready',"goScreen('lifesafety')"):'')+(K&&K.score!=null?ringS(K.score,'Health inspector','ready',"goScreen('kitchen')"):'')+'</div>'+
        '<div class="td-stats">'+(mgr?'':'<button onclick="WOFILTER=\'new\';goScreen(\'work\',\'wo\')"><b>'+(w.new_requests||0)+'</b><span>new requests</span></button><button onclick="WOFILTER=\'open\';goScreen(\'work\',\'wo\')"><b'+(w.overdue?' class="bad"':'')+'>'+(w.overdue||0)+'</b><span>overdue</span></button><button onclick="goScreen(\'dash\')"><b>'+(w.done_30||0)+'</b><span>closed, 30 days</span></button>')+'<button onclick="goScreen(\'dash\')"><b class="good">$'+((D.ytd||{}).cost_avoided||0).toLocaleString()+'</b><span>saved this year</span></button></div>';
      fill('tdScore',h);
      let q='<div class="td-stats"><div><b'+(pm.overdue?' class="bad"':'')+'>'+(pm.overdue||0)+'</b><span>overdue</span></div><div><b>'+(pm.due_7||0)+'</b><span>due this week</span></div><div><b>'+(pm.on_time_pct==null?'--':pm.on_time_pct+'%')+'</b><span>on time, 90 days</span></div></div>';
      (D.overduePms||[]).slice(0,3).forEach(p=>{q+='<div class="att" onclick="goScreen(\'work\',\'pm\')"><div style="flex:1;min-width:0"><div class="t">'+esc(p.title)+'</div><div class="m">'+(p.apt?'<span data-noi18n>'+esc(p.apt)+'</span> · ':'')+'due '+esc(fmtDate(p.next_due))+'</div></div><span class="dim">›</span></div>'});
      fill('tdPm',q);
      if(mgr)fill('tdKpi','<div class="kpis">'+
        kpi(w.open||0,'Open repairs',(w.emergency?w.emergency+' emergency · ':'')+(w.high||0)+' high',w.emergency?'bad':'',"WOFILTER='open';goScreen('work','wo')")+
        kpi(w.new_requests||0,'New requests',(w.requests_30||0)+' in 30 days','',"WOFILTER='new';goScreen('work','wo')")+
        kpi(w.overdue||0,'Overdue',(w.in_progress||0)+' in progress',w.overdue?'bad':'good')+
        kpi(w.done_30||0,'Closed, 30 days',w.avg_close_days==null?'':w.avg_close_days+' days to close on average','')+'</div>');}).catch(er('tdScore')),
    api('/autopilot').then(A=>{const L=(A.events||[]).slice(0,3);fill('tdAp',L.length?L.map(e=>apRow(e)).join('')+(A.sample?'<div class="dim" style="margin-top:8px;font-size:12.5px">Sample readings</div>':''):'<div class="dim">No events on the calendar.</div>');}).catch(er('tdAp')),
    api('/weather').then(w=>{const e=$('tdWx');if(!e||!w||w.off||!w.now)return;const n=w.now,p=(w.periods||[]).slice(0,3);
      e.innerHTML='<div class="now"><b data-noi18n>'+Math.round(n.temp)+'°</b><span>'+esc(n.short||'')+'</span></div><div class="per">'+p.map(x=>'<span><small>'+esc(x.name)+'</small><b data-noi18n>'+x.temp+'°</b></span>').join('')+'</div>'+((w.warnings||[])[0]?'<div class="wn">'+esc(w.warnings[0].title)+'</div>':'');
      e.onclick=()=>wxSheet();e.classList.add('on');}).catch(()=>{})
  ];
  if(shop)jobs.push(api('/workorders?view=mine').then(r=>{const L=(r.workorders||[]).filter(x=>x.status!=='done');
    fill('tdMine',L.length?L.slice(0,5).map(a=>woRow(a,r.today)).join(''):'<div class="dim">Nothing assigned to you. Check new requests in Work.</div>');
    setBadge(r.counts&&r.counts.new||0);}).catch(er('tdMine')));
  if(plantOk)jobs.push(api('/plant').then(P=>{
    const al=(P.alarms||[]).length;
    if(!P.live){fill('tdPlant','<div class="td-quiet"><b>'+(P.last_ts?'Live readings stopped '+esc(ago(P.last_ts)):'No live readings yet')+'</b><span>Alarms can\'t be seen until the plant gateway reports again. The Plant screen shows the demo meanwhile.</span></div>');return}
    const v=[['lchwt','Chilled water'],['hws','Hot water'],['tower_hz','Tower fan'],['oa_db','Outside']].map(([k,l])=>{const p=plantVal(P,k);return p?'<button onclick="goScreen(\'plant\')"><b data-noi18n>'+(Math.round(p.value*10)/10)+'<i>'+esc(p.unit||p.units||'')+'</i></b><span>'+l+'</span></button>':''}).join('');
    fill('tdPlant','<div class="td-pl" onclick="goScreen(\'plant\')"><span class="plmode pl-live"><i></i>Live from the BAS</span><span class="td-al'+(al?' hot':'')+'">'+(al?al+' active alarm'+(al===1?'':'s'):'No active alarms')+'</span></div>'+(v?'<div class="td-stats">'+v+'</div>':''));}).catch(er('tdPlant')));
  if(courseOk)jobs.push(api('/course/summary').then(c=>{const e=$('tdCourse');if(!e)return;
    if(!c.linked){fill('tdCourse','<div class="dim">Crew, spray, fleet and the course map live in Course IQ.</div>');return}
    if(!c.ok){fill('tdCourse','<div class="dim">Course IQ is not answering right now.</div>');return}
    fill('tdCourse',(c.course?'<div class="td-cs"><span class="tag '+(c.course.state==='open'?'s-done':'late')+'">Course '+esc(c.course.state)+'</span><span class="mid">'+esc(CARTS[c.course.carts]||'')+'</span></div>':'')+
      '<div class="td-stats"><button onclick="goScreen(\'course\')"><b data-noi18n>'+c.jobs.done+'/'+c.jobs.total+'</b><span>crew jobs done</span></button><button onclick="goScreen(\'course\')"><b'+(c.fleet.down?' class="bad"':'')+'>'+c.fleet.down+'</b><span>machines down</span></button><button onclick="goScreen(\'course\')"><b style="text-transform:capitalize">'+esc(c.spray?c.spray.rating:'–')+'</b><span>spray window</span></button></div>');}).catch(er('tdCourse')));
  await Promise.all(jobs);
  clearTimeout(todayT);todayT=setTimeout(()=>{if(TAB==='today'&&!document.hidden)loadToday()},120000);
}
window.loadToday=loadToday;
window.wxSheet=async function(){sheet('Weather','At the club','<div class="panel" id="wxS"><span class="spin"></span></div>');try{const w=await api('/weather');$('wxS').innerHTML=window.wxHtml?wxHtml(w):''}catch(e){$('wxS').textContent=e.message}};
/* Last on purpose: when the sign-in check answers before this file has loaded,
   Today needs everything above to exist or it stays blank. */
if(ME&&!$('appView').classList.contains('hide')){navBuild();applyRole();showTab(allowedTabs().includes('today')?'today':TAB);}
})();
