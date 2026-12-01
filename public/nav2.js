/* Clubhouse IQ navigation, version 2.
   - A Today screen as home: alerts, my work, PM due, plant status, quick actions.
   - Bottom bar by role: Today, Work, Diagnose, Equipment, Plant for the shop.
   - Everything else lives in the menu (header button), grouped.
   - Back button and browser history move between screens and close sheets.
   Loaded last. Shares the globals of index.html and the feature scripts. */
(function(){
const SVG={};
document.querySelectorAll('[data-tab]').forEach(e=>{const s=e.querySelector('svg');if(s&&!SVG[e.dataset.tab])SVG[e.dataset.tab]=s.outerHTML;});
SVG.filters='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9h16M4 14h16M9 4v16M14 4v16"/></svg>';
SVG.today='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7M5.5 9.5V20h13V9.5M10 20v-5.5h4V20"/></svg>';
const MENU_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';

const LABEL={today:'Today',work:'Work',diagnose:'Diagnose',record:'Equipment',plant:'Plant',dash:'Dashboard',kitchen:'Kitchen',
  map:'Map',filters:'Filters',lifesafety:'Life safety',parts:'Parts',vendors:'Vendors',capital:'Capital',reports:'Reports',team:'Team'};
const SHOP=['today','work','diagnose','record','plant'];
const BAR={admin:SHOP,manager:SHOP,tech:SHOP,viewer:['today','work','plant','dash'],staff:['work','kitchen']};
const GROUPS=[['Club',['dash','filters','map','lifesafety','kitchen','plant']],['Supplies',['parts','vendors']],['Planning',['capital','reports']],['Admin',['team']]];

// Today is a screen for everyone but request-only staff.
Object.keys(ROLE_TABS).forEach(r=>{if(r!=='staff'&&!ROLE_TABS[r].includes('today'))ROLE_TABS[r].unshift('today')});
if(!ALLTABS.includes('today'))ALLTABS.push('today');
TITLES.today='';

// Today pane and header menu button
const pane=document.createElement('div');pane.id='tab-today';pane.className='hide';pane.innerHTML='<div id="todayBody"></div>';
$('tab-work').parentNode.insertBefore(pane,$('tab-work'));
const mb=document.createElement('button');mb.className='bell';mb.id='menuBtn';mb.setAttribute('aria-label','Menu');mb.innerHTML=MENU_SVG;mb.onclick=()=>openMore();
$('whobox').insertBefore(mb,$('avatarBtn'));

const roleOf=()=>(ME&&ME.role)||'tech';
const allowedTabs=()=>ROLE_TABS[roleOf()]||ROLE_TABS.tech;
function bindTabs(root){root.querySelectorAll('.tab[data-tab]').forEach(t=>t.onclick=()=>{closeMore();showTab(t.dataset.tab);window.scrollTo(0,0)});}
function item(k,cls){return '<div class="tab'+(cls?' '+cls:'')+'" data-tab="'+k+'">'+(k==='work'&&isStaff()?'My requests':LABEL[k])+(SVG[k]||'')+(k==='work'?'<span class="bdg hide" id="woBadge"></span>':'')+'</div>';}

function navBuild(){
  const role=roleOf(),bar=(BAR[role]||BAR.tech).filter(k=>allowedTabs().includes(k));
  const nav=$('tabs');
  nav.innerHTML=bar.map(k=>item(k,k==='diagnose'?'tab-main':'')).join('')+
    '<div class="navbtn wide-only" id="moreBtn">More<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/></svg></div>';
  $('moreBtn').onclick=()=>openMore();
  bindTabs(nav);
  // menu: everything allowed and not on the bar, in groups
  const ok=allowedTabs().filter(k=>!bar.includes(k)&&!['history','today','diagnose'].includes(k));
  MORE_TABS.length=0;ok.forEach(k=>MORE_TABS.push(k));
  const g=document.querySelector('.more #moreGroups')||(()=>{const old=document.querySelector('.more .more-grid');const d=document.createElement('div');d.id='moreGroups';old.replaceWith(d);return d})();
  const used=new Set();
  let h='';
  GROUPS.forEach(([name,keys])=>{const ks=keys.filter(k=>ok.includes(k)&&!used.has(k));ks.forEach(k=>used.add(k));
    if(ks.length)h+='<div class="more-sec">'+name+'</div><div class="more-grid">'+ks.map(k=>item(k,k==='lifesafety'?'wr':'')).join('')+'</div>';});
  const rest=ok.filter(k=>!used.has(k));
  if(rest.length)h+='<div class="more-sec">Other</div><div class="more-grid">'+rest.map(k=>item(k)).join('')+'</div>';
  g.innerHTML=h;bindTabs(g);
  mb.classList.toggle('hide',!ok.length&&isStaff());
}

/* ---------- history: back moves between screens and closes sheets ---------- */
let popping=false,pendingBack=false,queued=[];
function pushNav(state,url){if(pendingBack){queued.push([state,url]);return}history.pushState(state,'',url);}
function tabFromHash(){const t=(location.hash||'').replace(/^#\/?/,'');return ALLTABS.includes(t)?t:'';}

showTab=(orig=>function(name){
  orig.apply(this,arguments);
  try{sessionStorage.setItem('ciq_tab',TAB)}catch(e){}
  if(!popping&&tabFromHash()!==TAB){if(!location.hash)history.replaceState({tab:TAB},'','#'+TAB);else pushNav({tab:TAB},'#'+TAB);}
  $('menuBtn').classList.toggle('on',MORE_TABS.includes(TAB));
  if(TAB==='today')loadToday();
})(showTab);

sheet=(orig=>function(){const had=!!$('sheetBg');const r=orig.apply(this,arguments);if(!had)pushNav({tab:TAB,sheet:1},'#'+TAB);return r})(sheet);
closeSheet=(orig=>function(){const had=!!$('sheetBg');orig.apply(this,arguments);if(had&&!popping&&history.state&&history.state.sheet){pendingBack=true;history.back();}})(closeSheet);
openMore=(orig=>function(){const was=!$('moreBg').classList.contains('hide');orig.apply(this,arguments);if(!was)pushNav({tab:TAB,more:1},'#'+TAB)})(openMore);
closeMore=(orig=>function(){const was=!$('moreBg').classList.contains('hide');orig.apply(this,arguments);if(was&&!popping&&history.state&&history.state.more){pendingBack=true;history.back();}})(closeMore);

addEventListener('popstate',()=>{
  if(pendingBack){pendingBack=false;const q=queued;queued=[];q.forEach(([s,u])=>history.pushState(s,'',u));return;}
  popping=true;
  try{
    if($('sheetBg')){closeSheet();return}
    if(!$('moreBg').classList.contains('hide')){closeMore();return}
    const t=tabFromHash();
    if(ME&&t&&t!==TAB&&allowedTabs().includes(t)){showTab(t);window.scrollTo(0,0);}
  }finally{popping=false}
});

/* ---------- start on Today, or where you left off ---------- */
let lastRole=null;
enterApp=(orig=>function(){
  if(ME&&ME.role!=='staff'){let s='';try{s=sessionStorage.getItem('ciq_tab')||''}catch(e){}
    const want=(lastRole&&lastRole!==ME.role)?'today':(tabFromHash()||s||'today');TAB=(ROLE_TABS[ME.role]||ROLE_TABS.tech).includes(want)?want:'today';}
  lastRole=ME&&ME.role;
  return orig.apply(this,arguments);
})(enterApp);
const _ar=applyRole;applyRole=function(){navBuild();return _ar.apply(this,arguments)};
if(ME&&!$('appView').classList.contains('hide')){navBuild();applyRole();showTab(allowedTabs().includes('today')?'today':TAB);}

/* ---------- Today ---------- */
let todayT=null;
function hello(){const h=new Date().getHours();return h<12?'Good morning':h<17?'Good afternoon':'Good evening';}
function sec(id,title,link){return '<div class="panel td-sec" id="'+id+'"><div class="td-hd"><div class="eyebrow">'+title+'</div>'+(link||'')+'</div><div class="td-bd"><span class="spin"></span></div></div>';}
function fill(id,html){const e=$(id);if(e)e.querySelector('.td-bd').innerHTML=html;}
function lnk(label,js){return '<button class="td-lnk" onclick="'+js+'">'+label+' ›</button>';}
const QA=[
  ['Scan a tag','scanTag()','<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 13v3"/>'],
  ['Find equipment',"showTab('record');setTimeout(()=>{$('dir').open=true;$('aptIn').focus()},60)",'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'],
  ['New work order',"WORKVIEW='wo';showTab('work');setTimeout(newWoForm,80)",'<path d="M12 5v14M5 12h14"/>'],
  ['Filters',"showTab('filters')",'<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9h16M4 14h16M9 4v16M14 4v16"/>'],
];
function woRow(a,t){
  const late=a.due_date&&a.due_date<t;
  return '<div class="att" onclick="openWo('+a.id+')"><div style="flex:1;min-width:0"><div class="t">'+esc(a.title)+'</div>'+
    '<div class="m">#'+a.id+(a.apt?' · <span data-noi18n>'+esc(a.apt)+'</span>':'')+(a.building?' · '+esc(a.building):'')+(late?' · <span style="color:var(--rose)">overdue</span>':'')+'</div></div>'+
    '<div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">'+prTag(a.priority)+(a.status==='new'?stTag('new'):'')+(a.source==='pm'?'<span class="tag tpm">PM</span>':'')+'</div></div>';
}
function plantVal(P,k){const p=(P.points||[]).find(x=>(x.key||x[0])===k);return p&&p.value!=null?p:null;}

async function loadToday(){
  const b=$('todayBody');if(!b||!ME)return;
  const role=roleOf(),shop=canWork(),mgr=isMgr()||role==='viewer',plantOk=allowedTabs().includes('plant');
  const d=new Date().toLocaleDateString(window.LANG||'en-US',{weekday:'long',month:'long',day:'numeric'});
  const first=(ME.name||'').trim().split(/\s+/)[0];
  if(!b.dataset.built||b.dataset.role!==role){
    b.innerHTML='<div class="td-hi"><div class="d" data-noi18n>'+esc(d)+'</div><h2><span>'+hello()+'</span><span data-noi18n>'+(first?', '+esc(first):'')+'</span></h2></div>'+
      (shop?'<div class="td-qa">'+QA.map(([l,js,p])=>'<button onclick="'+js.replace(/"/g,'&quot;')+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+p+'</svg><span>'+l+'</span></button>').join('')+'</div>':'')+
      sec('tdAlerts','Needs attention',lnk('All alerts','alertsSheet()'))+
      (plantOk?sec('tdPlant','Central plant',lnk('Open','showTab(\'plant\')')):'')+
      (shop?sec('tdMine','My work',lnk('All work',"WOFILTER='open';WOUNIT='';showTab('work')")):'')+
      sec('tdPm','Preventive maintenance',lnk('Schedule',"WORKVIEW='pm';showTab('work')"))+
      (mgr?sec('tdKpi','This month',lnk('Dashboard',"showTab('dash')")):'')+
      (MORE_TABS.length?'<div class="td-more">'+MORE_TABS.map(k=>'<span onclick="showTab(\''+k+'\');window.scrollTo(0,0)">'+LABEL[k]+'</span>').join('')+'</div>':'');
    b.dataset.built=1;b.dataset.role=role;
  }else{const h=b.querySelector('.td-hi h2 span');if(h)h.textContent=hello();}

  const jobs=[api('/alerts').then(r=>{ALERTS=r.alerts;
      const bn=$('bellN');bn.textContent=r.count>9?'9+':r.count;bn.classList.toggle('hide',!r.count);
      fill('tdAlerts',alertRows(ALERTS.slice(0,4))+(ALERTS.length>4?'<div class="dim" style="font-size:13px;margin-top:6px">'+(ALERTS.length-4)+' more</div>':''));}).catch(e=>fill('tdAlerts','<div class="dim">'+esc(e.message)+'</div>')),
    api('/dashboard').then(D=>{
      const pm=D.pm||{},w=D.wo||{};
      let h='<div class="td-stats"><div><b style="color:'+(pm.overdue?'var(--rose)':'inherit')+'">'+(pm.overdue||0)+'</b><span>overdue</span></div><div><b>'+(pm.due_7||0)+'</b><span>due this week</span></div><div><b>'+(pm.on_time_pct==null?'—':pm.on_time_pct+'%')+'</b><span>on time, 90 days</span></div></div>';
      (D.overduePms||[]).slice(0,3).forEach(p=>{h+='<div class="att" onclick="WORKVIEW=\'pm\';showTab(\'work\')"><div style="flex:1;min-width:0"><div class="t">'+esc(p.title)+'</div><div class="m">'+(p.apt?'<span data-noi18n>'+esc(p.apt)+'</span> · ':'')+'due '+esc(fmtDate(p.next_due))+'</div></div><span class="dim">›</span></div>'});
      fill('tdPm',h);
      if(mgr)fill('tdKpi','<div class="kpis">'+
        kpi(w.open||0,'Open repairs',(w.emergency?w.emergency+' emergency · ':'')+(w.high||0)+' high',w.emergency?'bad':'',"WOFILTER='open';WOUNIT='';showTab('work')")+
        kpi(w.new_requests||0,'New requests',(w.requests_30||0)+' in 30 days','',"WOFILTER='new';WOUNIT='';showTab('work')")+
        kpi(w.overdue||0,'Overdue',(w.in_progress||0)+' in progress',w.overdue?'bad':'good')+
        kpi(w.done_30||0,'Closed, 30 days',w.avg_close_days==null?'':w.avg_close_days+' days to close on average','')+'</div>');
    }).catch(e=>fill('tdPm','<div class="dim">'+esc(e.message)+'</div>'))];
  if(shop)jobs.push(api('/workorders?view=mine').then(r=>{const L=(r.workorders||[]).filter(x=>x.status!=='done');
    fill('tdMine',L.length?L.slice(0,5).map(a=>woRow(a,r.today)).join('')+(L.length>5?'<div class="dim" style="font-size:13px;margin-top:6px">'+(L.length-5)+' more</div>':''):'<div class="dim">Nothing assigned to you. Check new requests in Work.</div>');
    setBadge(r.counts&&r.counts.new||0);}).catch(e=>fill('tdMine','<div class="dim">'+esc(e.message)+'</div>')));
  if(plantOk)jobs.push(api('/plant').then(P=>{
    const al=(P.alarms||[]).length;
    let h='<div class="td-pl" onclick="showTab(\'plant\')"><span class="plmode '+(P.live?'pl-live':'pl-demo')+'"><i></i>'+(P.live?'Live from the BAS':'Gateway not reporting')+'</span>'+
      '<span class="dim" style="font-size:13px">'+(P.last_ts?esc(ago(P.last_ts)):'')+'</span>'+
      '<span class="td-al'+(al?' hot':'')+'">'+(al?al+' active alarm'+(al===1?'':'s'):'No active alarms')+'</span></div>';
    const keys=[['lchwt','Chilled water'],['hws','Hot water'],['tower_hz','Tower fan'],['oa_db','Outside']];
    const v=keys.map(([k,l])=>{const p=plantVal(P,k);return p?'<div><b data-noi18n>'+(Math.round(p.value*10)/10)+(p.unit||p[4]||'')+'</b><span>'+l+'</span></div>':''}).join('');
    if(P.live&&v)h+='<div class="td-stats">'+v+'</div>';
    fill('tdPlant',h);}).catch(e=>fill('tdPlant','<div class="dim">'+esc(e.message)+'</div>')));
  await Promise.all(jobs);
  clearTimeout(todayT);todayT=setTimeout(()=>{if(TAB==='today'&&!document.hidden)loadToday()},120000);
}
window.loadToday=loadToday;
})();
