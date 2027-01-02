/* Plant > Air side > Rooms: which rooms need a look, then a plan of each
   floor, then every room as a list. Tap a room for its temperature and
   setpoint.
   - A room is a fan coil, a zone, or a space with its own air handler. Zones
     that follow another zone are part of that room.
   - Only rooms off target get a color on the plan. Nothing else competes.
   - The plan comes from the club's database (rooms.js), never from this code.
     Without one the screen works as a list.
   - Setpoint changes use the same remote control path as Plant > Controls:
     the server queues them, the HVAC PC writes them and reads them back.
     Demo mode changes the simulation only. */
let RM=null,RMC=null,RMT=null,RMLV=0,RMBIG=false,RMLIST=false,RMALL=false,RMNONE=false,RMSP={};
const RMOFF={}; // rooms shown off target now, so a reading on the line doesn't flicker
const RM_AHU=[101101,101106,101107,101109,101111]; // air handlers that serve one room
const RM_COMFORT=[66,76]; // used when the BAS gives no setpoint for the room
(function(){
  const s=document.createElement('style');
  s.textContent=
  '.rmsum{background:linear-gradient(160deg,var(--night-3),var(--night-2));color:var(--night-text);border-radius:var(--r);padding:18px 20px;margin-bottom:14px;box-shadow:var(--e1)}'+
  '.rmsum h2{font-family:var(--serif);font-size:23px;line-height:1.2;letter-spacing:-.2px;margin:0;text-wrap:balance}.rmsum p{margin:5px 0 0;font-size:15px;color:var(--night-mid)}.rmsum p span{white-space:nowrap}'+
  '.rmcard{padding:4px 18px}.rmr{display:flex;align-items:center;gap:14px;width:100%;min-height:64px;padding:11px 0;border:0;border-top:1px solid var(--edge);border-radius:0;background:none;color:var(--text);text-align:left;font:inherit;cursor:pointer}'+
  '.rmr:first-child{border-top:0}.rmr>span:first-child{flex:1;min-width:0}.rmr b{display:block;font-size:16.5px;font-weight:600;line-height:1.3}.rmr small{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;font-size:14px;color:var(--dim);line-height:1.4}'+
  '.rmr small .ic{width:15px;height:15px;margin-right:3px;stroke-width:2.1;vertical-align:-.18em}.rmr .t{min-width:54px;text-align:right;font-size:26px;font-weight:700;letter-spacing:-.5px;font-variant-numeric:tabular-nums}'+
  '.rmtog{min-height:52px;font-size:15.5px;font-weight:600;color:var(--mid)}.rmtog .ic{transition:transform var(--med)}.rmtog[aria-expanded=true] .ic{transform:rotate(180deg)}'+
  '.rmwarm{color:var(--late)!important}.rmcool{color:var(--info)!important}.rmr small .rmwarm,.rmr small .rmcool{font-weight:600}'+
  '.rmbar{position:relative;flex:none;width:96px;height:7px;border-radius:4px;background:var(--raised)}.rmbar i{position:absolute;top:0;bottom:0;border-radius:2px;background:var(--ok-line);opacity:.55}'+
  '.rmbar u{position:absolute;top:50%;width:13px;height:13px;margin:-6.5px 0 0 -6.5px;border-radius:50%;box-shadow:0 0 0 2.5px var(--panel);background:var(--late-line)}.rmbar u.rmcool{background:var(--info-line)}'+
  '.rmseg{display:flex;gap:4px;background:var(--raised);border-radius:13px;padding:4px;margin-bottom:12px}.rmseg button{flex:1;min-height:44px;border:0;border-radius:9px;background:none;color:var(--mid);font:inherit;font-size:15px;font-weight:600;cursor:pointer}'+
  '.rmseg em{display:inline-block;min-width:21px;padding:0 6px;border-radius:11px;background:var(--late);color:#fff;font-style:normal;font-size:13px;font-weight:700;line-height:21px;margin-left:8px}.rmseg em:empty{display:none}'+
  '.rmseg button.on{background:var(--panel);color:var(--ice);font-weight:700;box-shadow:var(--e1)}'+
  '.rmplan{overflow-x:auto;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch}.rmplan svg{display:block;cursor:pointer;touch-action:pan-x pan-y}'+
  '.rmplan .foot{fill:var(--panel);stroke:var(--ice)}.rmplan .porch{fill:var(--raised);stroke:none;opacity:.7}.rmplan .walls{fill:none;stroke:var(--edge-lit)}'+
  '.rmplan .rm{fill:var(--deep);stroke:var(--none-line)}.rmplan .rm.warm{fill:var(--late-bg);stroke:var(--late-line)}.rmplan .rm.cool{fill:var(--info-bg);stroke:var(--info-line)}.rmplan .rm.none{fill:var(--none-bg);stroke-dasharray:var(--dash)}'+
  '.rmplan text{font-family:var(--body);text-anchor:middle;pointer-events:none}.rmplan .nm{fill:var(--mid);font-weight:600}.rmplan .tp{fill:var(--dim);font-weight:600}.rmplan .nt{fill:var(--dim)}'+
  '.rmplan .pill rect{fill:var(--late)}.rmplan .pill.cool rect{fill:var(--info)}.rmplan .pill text{fill:#fff;font-weight:700}'+
  '.rmcap{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:12px 0 2px;font-size:14px;color:var(--dim);line-height:1.4}.rmcap .btn-2{flex:none;min-height:44px}'+
  '.rmmore{border-radius:0;padding:0;display:flex;align-items:center;justify-content:space-between;width:100%;min-height:52px;margin-top:10px;border:0;border-top:1px solid var(--edge);background:none;color:var(--text);font:inherit;font-size:16px;font-weight:600;cursor:pointer}.rmmore .ic{transition:transform var(--med)}.rmmore[aria-expanded=true] .ic{transform:rotate(180deg)}'+
  '.rmgrp{margin:16px 0 2px;font-size:15px;font-weight:700}.rmmgr{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 4px}.rmmgr .btn-2{min-height:44px}'+
  '.rmnow{display:flex;align-items:flex-end;justify-content:space-between;gap:14px;flex-wrap:wrap;margin:2px 0 14px}.rmnow .big{font-size:52px;font-weight:700;letter-spacing:-2px;line-height:1;font-variant-numeric:tabular-nums}.rmnow .big small{display:block;font-size:14px;font-weight:500;letter-spacing:0;color:var(--dim);margin-top:6px}'+
  '.rmset{display:flex;align-items:center;justify-content:space-between;gap:14px;background:var(--deep);border-radius:14px;padding:12px}.rmset button{width:58px;height:58px;border:0;border-radius:14px;background:var(--navy-tint);color:var(--ice);font-size:30px;font-weight:600;line-height:1;cursor:pointer}.rmset button:active{background:var(--navy-tint-2)}'+
  '.rmset output{font-size:38px;font-weight:700;letter-spacing:-1px;font-variant-numeric:tabular-nums}.rmact{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}.rmact .btn-2{flex:1;min-height:46px}.rmfull{width:100%;min-height:50px;margin-top:12px}'+
  '@media(max-width:430px){.rmbar{width:70px}}@media(prefers-reduced-motion:reduce){.rmmore .ic{transition:none}}';
  document.head.appendChild(s);
})();

/* ---------- rooms and how they are doing ---------- */
const rmBad=t=>t==null||t<10||t>120;
const rmDeg=t=>Math.round(t)+'°';
const rmHalf=t=>(Math.round(t*2)/2).toFixed(1).replace(/\.0$/,'')+'°';
const rmMgr=()=>!!(ME&&['admin','manager'].includes(ME.role));
function rmClean(tag,name){
  const z=/^Z-(.+)$/.exec(tag||''),n=String(name||'').replace(/\s*\([^)]*\)/g,'').trim();
  return z&&(!n||/^AHU-\d+ zone \d+$/i.test(n))?'Zone '+z[1]:n||tag;
}
function rmRooms(){
  const lv=(RM&&RM.levels)||[],nm=(RM&&RM.names)||{},at={};
  lv.forEach((l,i)=>l.rooms.forEach(r=>{at[r.eid]={i,name:r.name}}));
  const mk=(eid,tag,name,building,v,o)=>{const p=at[eid];
    return Object.assign({eid,tag,bas:name,name:nm[eid]||(p&&p.name)||rmClean(tag,name),level:p?p.i:-1,building:building||'Other',v},rmJudge(eid,v),o)};
  const out=(typeof eqVals==='function'?eqVals():[]).filter(e=>(e.kind==='fcu'||e.kind==='zone')&&!/slave/i.test(e.name||''))
    .map(e=>mk(e.id,e.tag,e.name,e.building,e.ts?e.v||{}:{},{ctl:true}));
  (typeof ahuVals==='function'?ahuVals():[]).filter(a=>RM_AHU.includes(+a.dev))
    .forEach(a=>out.push(mk('ahu.'+a.dev,a.tag,a.name,a.building,a.ts?a.v||{}:{},{dev:a.dev})));
  // Two rooms can share a name on the BAS; the unit tells them apart.
  const n={};out.forEach(r=>n[r.name]=(n[r.name]||0)+1);
  out.forEach(r=>{if(n[r.name]>1)r.name+=' '+r.tag});
  return out;
}
/* st: ok, warm, cool, idle (unoccupied and nothing to hold it to), none. */
function rmJudge(eid,v){
  if(v.offline)return {st:'none',t:null,why:'Controller not answering'};
  if(v.space==null)return {st:'none',t:null,why:'No temperature reading'};
  if(rmBad(v.space))return {st:'none',t:null,why:'Sensor has failed'};
  const t=v.space,pair=(a,b)=>a!=null&&b!=null&&a<=b;
  let lo,hi,tol=2,sp=v.space_sp;
  if(v.occ===0){
    if(!pair(v.unocc_htg_sp,v.unocc_clg_sp))return {st:'idle',t,sp};
    lo=v.unocc_htg_sp;hi=v.unocc_clg_sp;sp=null;
  }else if(pair(v.htg_sp,v.clg_sp)){lo=v.htg_sp;hi=v.clg_sp}
  else if(sp!=null){lo=hi=sp;tol=3}
  else{lo=RM_COMFORT[0];hi=RM_COMFORT[1];tol=0}
  const k=RMOFF[eid]?Math.max(0,tol-.5):tol,st=t>hi+k?'warm':t<lo-k?'cool':'ok';
  RMOFF[eid]=st!=='ok';
  const from=sp!=null?sp:st==='cool'?lo:hi;
  return {st,t,sp,lo:lo-tol,hi:hi+tol,band:[lo,hi],by:Math.max(1,Math.round(Math.abs(t-from)))};
}
const rmOff=r=>r.st==='warm'||r.st==='cool';
const rmAim=r=>r.sp!=null?'Setpoint '+rmHalf(r.sp):r.band?'Target '+rmHalf(r.band[0]).replace('°','')+' to '+rmHalf(r.band[1]):'';
const rmCtl=eid=>RMC&&RMC.zones?RMC.zones.find(z=>z.zone===eid):null;
function rmPend(eid){const c=rmCtl(eid);return !!(c&&c.last&&(c.last.status==='pending'||c.last.status==='sent'))}

/* ---------- loading ---------- */
function rmViewHtml(){setTimeout(rmLoad,0);return '<div id="rmBody"><div class="panel"><span class="spin"></span> <span class="dim">Loading rooms</span></div></div>'}
async function rmLoad(){
  const [p,c]=await Promise.all([api('/rooms/plan').catch(e=>({levels:[],names:{},can_edit:false,error:e.message})),api('/plant/controls').catch(()=>RMC||{zones:[]})]);
  RM=p;RMC=c;if(RMLV>=RM.levels.length)RMLV=0;
  rmDraw();rmTimer();
}
function rmTimer(){
  clearTimeout(RMT);if(TAB!=='plant'||PLVIEW!=='floors')return;
  const busy=PLMODE!=='demo'&&RMC&&(RMC.zones||[]).some(z=>rmPend(z.zone));
  RMT=setTimeout(async()=>{
    if(TAB!=='plant'||PLVIEW!=='floors')return;
    try{RMC=await api('/plant/controls')}catch(e){}
    rmRefresh();rmTimer();
  },busy?3000:30000);
}

/* ---------- screen ---------- */
function rmDraw(){
  const b=$('rmBody');if(!b||!RM)return;
  const L=RM.levels,one='<button class="rmmore" id="rmMore" aria-expanded="'+RMLIST+'" onclick="rmToggleList()"><span>All rooms, as a list</span>'+LK.icon('down')+'</button><div id="rmList"></div>';
  b.innerHTML='<div class="rmsum" id="rmSum"></div><div id="rmTop"></div>'+
    (L.length?'<div class="panel">'+(L.length>1?'<div class="rmseg">'+L.map((l,i)=>'<button class="'+(i===RMLV?'on':'')+'" aria-pressed="'+(i===RMLV)+'" onclick="RMLV='+i+';rmDraw()">'+esc(l.name)+'<em></em></button>').join('')+'</div>':'')+
      '<div class="rmplan" id="rmPlan"></div><div class="rmcap"><span>Only rooms off target get a color. Tap any room.</span><button class="btn-2" id="rmBigB" onclick="RMBIG=!RMBIG;rmDraw()">'+(RMBIG?'Fit to screen':'Bigger')+'</button></div>'+one+'<div id="rmMgr"'+(RMLIST?'':' hidden')+'>'+rmMgrHtml()+'</div></div>'
    :'<div class="panel">'+(RM.can_edit?'<div class="eyebrow">Add your floor plan</div><p class="dim" style="margin:4px 0 0">Load the floor plan file once and every floor shows here, for everyone who can see the plant.</p>'+rmMgrHtml():'')+
      '<div id="rmList"></div></div>');
  rmDraw.sum=rmDraw.top=rmDraw.plan=rmDraw.list='';
  rmRefresh();
  const box=$('rmPlan');
  if(box){box.onclick=rmTap;try{if(rmDraw.ro)rmDraw.ro.disconnect();rmDraw.ro=new ResizeObserver(()=>rmPlan(rmRooms()));rmDraw.ro.observe(box)}catch(e){}}
}
function rmMgrHtml(){
  if(!RM.can_edit)return '';
  return '<div class="rmmgr"><button class="btn-2" onclick="$(\'rmFile\').click()">'+(RM.levels.length?'Change the floor plan':'Choose the file')+'</button>'+
    (RM.levels.length?'<button class="btn-danger" style="min-height:44px" onclick="rmRemovePlan()">Remove it</button>':'')+
    '<input type="file" id="rmFile" accept=".json,application/json" hidden onchange="rmAddPlan(this)"></div>';
}
function rmToggleList(){RMLIST=!RMLIST;$('rmMore').setAttribute('aria-expanded',RMLIST);$('rmMgr').hidden=!RMLIST;rmDraw.list='';rmListDraw(rmRooms())}
const rmPut=(id,key,h)=>{const el=$(id);if(el&&rmDraw[key]!==h){el.innerHTML=h;rmDraw[key]=h}};
function rmRefresh(){
  if(PLVIEW!=='floors'||!RM||!$('rmBody'))return;
  const R=rmRooms(),off=R.filter(rmOff).sort((a,b)=>b.by-a.by||a.name.localeCompare(b.name)),none=R.filter(r=>r.st==='none'),idle=R.filter(r=>r.st==='idle'),ok=R.filter(r=>r.st==='ok').length,all=ok+off.length+none.length;
  let oa=null;try{oa=plView().oaDb}catch(e){}
  const head=!R.length||none.length===R.length?'No room readings right now':!all?'No rooms are in use right now':ok===all?'All '+all+' rooms are comfortable':ok+' of '+all+' rooms are comfortable';
  const say=[off.length?off.length+(off.length===1?' needs a look':' need a look'):'',none.length?none.length+(none.length===1?' has no reading':' have no reading'):'',idle.length?idle.length+' not in use':''].filter(Boolean);
  rmPut('rmSum','sum','<h2>'+head+'</h2><p>'+say.map(x=>'<span>'+x+'</span>').join(' · ')+(oa!=null?(say.length?' · ':'')+'<span>'+Math.round(oa)+'° outside</span>':'')+'</p>');
  // Worst first. A long list stays short until asked, so the plan is never far down.
  const top=RMALL||off.length<=6?off:off.slice(0,5),bar=(k,t,open)=>'<button class="rmr rmtog" aria-expanded="'+open+'" onclick="'+k+'=!'+k+';rmRefresh()"><span>'+t+'</span>'+LK.icon('down')+'</button>';
  rmPut('rmTop','top',off.length||none.length?'<div class="panel rmcard">'+top.map(rmRow).join('')+(off.length>6?bar('RMALL',RMALL?'Show fewer':'Show all '+off.length,RMALL):'')+
    (none.length===1?rmRow(none[0]):none.length?bar('RMNONE',none.length+' rooms have no reading',RMNONE)+(RMNONE?none.map(rmRow).join(''):''):'')+'</div>':'');
  document.querySelectorAll('.rmseg em').forEach((e,i)=>{const n=off.filter(r=>r.level===i).length,t=n?String(n):'';if(e.textContent!==t){e.textContent=t;e.title=n?n+' off target':''}});
  rmPlan(R);rmListDraw(R);
  const s=$('rmNow');if(s){const r=R.find(x=>x.eid===s.dataset.eid);if(r)rmPut('rmNow','now',rmNowHtml(r))}
}
function rmWords(r){
  if(rmOff(r))return '<span class="rm'+r.st+'">'+LK.icon(r.st==='warm'?'flame':'snow')+r.by+'° '+r.st+'</span>';
  return r.st==='none'?'<span>'+r.why+'</span>':r.st==='idle'?'<span>Not in use</span>':'';
}
function rmRow(r){
  const aim=r.st==='none'?'':rmAim(r);
  let bar='';
  if(rmOff(r)){const a=(r.lo+r.hi)/2-10,x=t=>Math.max(0,Math.min(100,(t-a)*5));
    bar='<span class="rmbar" aria-hidden="true"><i style="left:'+x(r.lo).toFixed(0)+'%;width:'+(x(r.hi)-x(r.lo)).toFixed(0)+'%"></i><u class="rm'+r.st+'" style="left:'+Math.max(4,Math.min(96,x(r.t))).toFixed(0)+'%"></u></span>'}
  return '<button class="rmr" onclick="rmOpen(\''+r.eid+'\')"><span><b data-noi18n>'+esc(r.name)+'</b><small>'+(aim?'<span>'+aim+'</span>':'')+rmWords(r)+(rmPend(r.eid)?'<span>Change on its way</span>':'')+'</small></span>'+bar+
    '<span class="t'+(rmOff(r)?' rm'+r.st:'')+'">'+(r.t==null?'<span class="dim" aria-hidden="true">--</span>':rmDeg(r.t))+'</span></button>';
}
function rmListDraw(R){
  const has=RM.levels.length;
  if(has&&!RMLIST){rmPut('rmList','list','');return}
  const by=(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true});
  const G=has?RM.levels.map((l,i)=>[l.name,R.filter(r=>r.level===i)]).concat([['Not on the plan',R.filter(r=>r.level<0)]])
    :[...new Set(R.map(r=>r.building))].map(b=>[b,R.filter(r=>r.building===b)]);
  rmPut('rmList','list',G.filter(g=>g[1].length).map(([n,L])=>'<div class="rmgrp">'+esc(n)+'</div>'+L.sort(by).map(rmRow).join('')).join(''));
}

/* ---------- the plan ---------- */
const rmPts=p=>p.map(q=>q[0]+','+q[1]).join(' ');
function rmMid(r){ // label point: the one in the file, or the middle of the biggest shape
  if(r.at)return r.at;
  const box=s=>{const x=s.map(p=>p[0]),y=s.map(p=>p[1]);return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)]};
  const b=r.shapes.map(box).sort((a,c)=>(c[2]-c[0])*(c[3]-c[1])-(a[2]-a[0])*(a[3]-a[1]))[0];
  return [(b[0]+b[2])/2,(b[1]+b[3])/2];
}
function rmPlan(R){
  const box=$('rmPlan'),l=RM&&RM.levels[RMLV];if(!box||!l)return;
  const fit=Math.max(260,box.clientWidth||340),pad=l.w*.008,P=l.foot.length?l.foot.flat():l.rooms.flatMap(r=>r.shapes.flat());
  const x0=Math.min(...P.map(p=>p[0]))-pad,x1=Math.max(...P.map(p=>p[0]))+pad,y0=Math.min(...P.map(p=>p[1]))-pad,y1=Math.max(...P.map(p=>p[1]))+pad;
  const W=RMBIG?Math.max(fit,1180):fit,k=(x1-x0)/W,H=(y1-y0)/k,f=n=>(n*k).toFixed(1),names=W>=900;
  const Z=Object.fromEntries(R.map(r=>[r.eid,r]));
  let h='<svg width="'+W+'" height="'+H.toFixed(0)+'" viewBox="'+[x0,y0,x1-x0,y1-y0].map(n=>n.toFixed(1)).join(' ')+'" role="img" aria-label="'+esc(l.name)+' floor plan. The list below has every room." style="--dash:'+f(4)+' '+f(3)+'">';
  l.foot.forEach(p=>h+='<polygon class="foot" stroke-width="'+f(2.4)+'" stroke-linejoin="round" points="'+rmPts(p)+'"/>');
  l.porch.forEach(p=>h+='<polygon class="porch" points="'+rmPts(p)+'"/>');
  l.walls.forEach(p=>h+='<polyline class="walls" stroke-width="'+f(.9)+'" points="'+rmPts(p)+'"/>');
  // Rooms off target go last so their outline is never covered.
  const on=l.rooms.slice().sort((a,b)=>(Z[a.eid]&&rmOff(Z[a.eid])?1:0)-(Z[b.eid]&&rmOff(Z[b.eid])?1:0));
  on.forEach(r=>{const z=Z[r.eid],st=z?z.st:'none';r.shapes.forEach(p=>h+='<polygon class="rm '+st+'" stroke-width="'+f(z&&rmOff(z)?2:1.2)+'" stroke-linejoin="round" points="'+rmPts(p)+'"/>')});
  l.foot.forEach(p=>h+='<polygon fill="none" stroke="var(--ice)" stroke-width="'+f(2.4)+'" stroke-linejoin="round" points="'+rmPts(p)+'"/>');
  const put=[];
  on.slice().reverse().forEach(r=>{
    const z=Z[r.eid];if(!z)return;
    const c=rmMid(r),s=r.shapes.find(p=>rmIn(c,p))||r.shapes[0],xs=s.map(p=>p[0]),ys=s.map(p=>p[1]),rw=(Math.max(...xs)-Math.min(...xs))/k-8,rh=(Math.max(...ys)-Math.min(...ys))/k;
    let y=c[1];
    if(names){
      const wrap=rmWrap(z.name,rw/6.7),low=rmOff(z)?28:18,lines=wrap&&rh>=wrap.length*15+(z.t!=null?low+2:4)?wrap:null,
        one=!lines&&z.t!=null&&!rmOff(z)&&rh>=18&&(z.name.length+5)*6.7<=rw; // a hallway: name and reading on one line
      if(one)h+='<text class="nm" data-noi18n x="'+c[0]+'" y="'+(y+4*k).toFixed(1)+'" font-size="'+f(12.5)+'">'+esc(z.name)+' · '+rmDeg(z.t)+'</text>';
      if(lines){y=c[1]-(lines.length*15+(z.t!=null?low:0))*k/2+12*k;lines.forEach(t=>{h+='<text class="nm" data-noi18n x="'+c[0]+'" y="'+y.toFixed(1)+'" font-size="'+f(12.5)+'">'+esc(t)+'</text>';y+=15*k});y+=3*k}
      if(!one&&z.t!=null&&!rmOff(z)&&rw>=22&&rh>=16)h+='<text class="tp" x="'+c[0]+'" y="'+(lines?y:y+4*k).toFixed(1)+'" font-size="'+f(12.5)+'">'+rmDeg(z.t)+'</text>';
      if(lines)y+=3*k;
    }
    if(rmOff(z)){ // keep temperature pills off each other
      let n=0;while(n++<8&&put.some(q=>Math.abs(q[0]-c[0])<48*k&&Math.abs(q[1]-y)<25*k))y+=6*k;
      put.push([c[0],y]);
      h+='<g class="pill '+z.st+'"><rect x="'+(c[0]-21*k).toFixed(1)+'" y="'+(y-11.5*k).toFixed(1)+'" width="'+f(42)+'" height="'+f(23)+'" rx="'+f(11.5)+'"/><text x="'+c[0]+'" y="'+(y+4.8*k).toFixed(1)+'" font-size="'+f(13.5)+'">'+rmDeg(z.t)+'</text></g>';
    }
  });
  if(names)l.notes.forEach(n=>h+='<text class="nt" x="'+n.at[0]+'" y="'+n.at[1]+'" font-size="'+f(12)+'">'+esc(n.text)+'</text>');
  rmPut('rmPlan','plan',h+'</svg>');
  const bb=$('rmBigB');if(bb)bb.style.display=!RMBIG&&names?'none':''; // already big enough to read
}
function rmWrap(t,n){
  const out=[];let cur='';
  for(const w of t.split(' ')){if(w.length>n)return null;if(cur&&(cur+' '+w).length>n){out.push(cur);cur=w}else cur=cur?cur+' '+w:w}
  out.push(cur);return out.length>3?null:out;
}
function rmIn(p,s){let c=false;for(let i=0,j=s.length-1;i<s.length;j=i++){const a=s[i],b=s[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])c=!c}return c}
function rmGap(p,s){let m=1e9;for(let i=0,j=s.length-1;i<s.length;j=i++){const a=s[j],b=s[i],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));m=Math.min(m,Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy))}return m}
/* The room under the finger, or the nearest one within half a fingertip. */
function rmHit(l,p,reach){
  let best=null,d=reach;
  for(const r of l.rooms)for(const s of r.shapes){if(rmIn(p,s))return r.eid;const g=rmGap(p,s);if(g<d){d=g;best=r.eid}}
  return best;
}
function rmTap(ev){
  const svg=$('rmPlan').querySelector('svg'),l=RM.levels[RMLV];if(!svg||!l)return;
  const b=svg.getBoundingClientRect(),v=svg.getAttribute('viewBox').split(' ').map(Number),k=v[2]/b.width;
  const eid=rmHit(l,[v[0]+(ev.clientX-b.left)*k,v[1]+(ev.clientY-b.top)*k],22*k);
  if(eid)rmOpen(eid);
}

/* ---------- one room ---------- */
function rmNowHtml(r){
  const c=rmCtl(r.eid),L=c&&c.last;
  const st=rmOff(r)?LK.status(r.st==='warm'?'late':'info',r.by+'° '+r.st):r.st==='ok'?LK.status('ok','Comfortable'):r.st==='idle'?LK.status('none','Not in use'):LK.status('none',r.why);
  return '<div class="rmnow"><div class="big'+(rmOff(r)?' rm'+r.st:'')+'">'+(r.t==null?'--':(Math.round(r.t*10)/10).toFixed(1)+'°')+'<small>'+(rmAim(r)||'Room temperature')+'</small></div>'+st+'</div>'+
    (L&&PLMODE!=='demo'?'<p class="dim" style="margin:-4px 0 14px;font-size:14px">'+({pending:'Change waiting for the HVAC PC',sent:'Change sent, waiting to read it back',done:'Last change went through',failed:"Last change didn't go through",expired:'Last change ran out of time and was not made',cancelled:'Last change was cancelled'}[L.status]||'Last change')+
      '<span data-noi18n>'+esc((L.value!=null?': '+rmHalf(+L.value):'')+(L.requested_by?' · '+L.requested_by:'')+(L.result&&L.status==='failed'?' · '+L.result:''))+'</span></p>':'');
}
function rmOpen(eid){
  const r=rmRooms().find(x=>x.eid===eid);if(!r){toast('The BAS has no reading for this room');return}
  const c=rmCtl(eid),demo=PLMODE==='demo',lim=(RMC&&RMC.zone_limits)||[62,80],can=ME&&['admin','manager','tech'].includes(ME.role);
  let why='';
  if(!r.ctl)why='This room has its own air handler. Its setpoints are on '+r.tag+'.';
  else if(!can)why='Your role can see room temperatures but not change them.';
  else if(!demo&&!(RMC&&RMC.enabled))why='Remote control is off. An admin or manager can turn it on at the top of Plant > Controls.';
  else if(!demo&&!(c&&c.mapped))why=c&&/can't be written/.test(c.help||'')?c.help:'No setpoint the app can change is matched for '+r.tag+' yet. Open the unit below to set its Space setpoint point.';
  const start=Math.max(lim[0],Math.min(lim[1],r.sp!=null?Math.round(r.sp*2)/2:c&&c.sp!=null?Math.round(c.sp*2)/2:72)),slow=!demo&&RMC&&RMC.gateway&&!RMC.gateway.online;
  const lv=r.level>=0?RM.levels[r.level].name:'';
  rmDraw.now='';
  sheet(r.name,[r.tag,lv].filter(Boolean).join(' · '),
    '<div id="rmNow" data-eid="'+esc(eid)+'"></div>'+
    (why?'<div class="note n-sys">'+esc(why)+'</div>':
      '<label class="fl">New setpoint</label><div class="rmset"><button onclick="rmStep(-.5)" aria-label="Down half a degree">−</button><output id="rmSp" data-v="'+start+'">'+rmHalf(start)+'</output><button onclick="rmStep(.5)" aria-label="Up half a degree">+</button></div>'+
      '<label class="fl">Note (optional)</label><input id="rmWhy" maxlength="200" placeholder="Event at 6, guests said it was cold">'+
      (slow?'<div class="note n-warn" style="margin-top:12px">The HVAC PC is not answering right now, so this change will wait for it.</div>':'')+
      '<button class="btn rmfull" id="rmGo" onclick="rmSend(\''+eid+'\')">Change setpoint</button>')+
    '<div class="rmact"><button class="'+(r.ctl?'btn-2':'btn')+'" style="min-height:46px" onclick="'+(r.ctl?'eqOpen(\''+eid+'\')':'ahuOpen('+r.dev+')')+'">Open '+esc(r.tag)+'</button>'+
    (RM.can_edit?'<button class="btn-2" onclick="rmRename(\''+eid+'\')">Rename room</button>':'')+'</div>');
  rmPut('rmNow','now',rmNowHtml(r));
}
function rmStep(d){
  const o=$('rmSp'),lim=(RMC&&RMC.zone_limits)||[62,80],v=Math.max(lim[0],Math.min(lim[1],+o.dataset.v+d));
  if(v===+o.dataset.v){toast('Setpoints go from '+lim[0]+' to '+lim[1]+'°');return}
  o.dataset.v=v;o.textContent=rmHalf(v);
}
async function rmSend(eid){
  const v=+$('rmSp').dataset.v,r=rmRooms().find(x=>x.eid===eid),note=($('rmWhy').value||'').trim(),b=$('rmGo');
  if(PLMODE==='demo'){RMSP[eid]=v;const u=typeof EQSIM!=='undefined'&&EQSIM&&EQSIM[eid];if(u&&u.sp!=null)u.sp=v;closeSheet();toast('Demo setpoint changed');rmRefresh();return}
  b.disabled=true;
  try{RMC=await api('/plant/controls/zsp.'+eid,{method:'POST',body:{value:v,reason:'Comfort: '+(r?r.name:eid)+(note?'. '+note:'')}});closeSheet();toast('Sent. Waiting for the HVAC PC.');rmRefresh();rmTimer()}
  catch(e){b.disabled=false;toast(e.message)}
}
function rmRename(eid){
  const r=rmRooms().find(x=>x.eid===eid);if(!r)return;
  sheet('Rename room',r.tag,'<label class="fl">Name people use for it</label><input id="rmNm" maxlength="40" value="'+esc(RM.names[eid]||'').replace(/"/g,'&quot;')+'" placeholder="'+esc(r.name).replace(/"/g,'&quot;')+'">'+
    '<p class="dim" style="font-size:14px;margin:8px 0 0">Changes the name in this app only. Leave it empty to go back to the original name.</p>'+
    '<button class="btn rmfull" onclick="rmRenameSave(\''+eid+'\')">Save name</button>');
  setTimeout(()=>{const i=$('rmNm');if(i)i.focus()},50);
}
async function rmRenameSave(eid){
  try{RM=await api('/rooms/name',{method:'POST',body:{eid,name:$('rmNm').value}});closeSheet();toast('Name saved');rmDraw()}catch(e){toast(e.message)}
}
async function rmAddPlan(el){
  const f=el.files&&el.files[0];if(!f)return;
  try{
    let d;try{d=JSON.parse(await f.text())}catch(e){throw new Error("This file isn't a floor plan for this app")}
    RM=await api('/rooms/plan',{method:'POST',body:{levels:d&&d.levels}});RMLV=0;rmDraw();toast('Floor plan added');
  }catch(e){el.value='';toast(e.message)}
}
async function rmRemovePlan(){
  if(!confirm('Remove the floor plan from this screen? Rooms, names and setpoints stay. You can add the file again.'))return;
  try{RM=await api('/rooms/plan',{method:'DELETE'});RMLV=0;rmDraw();toast('Floor plan removed')}catch(e){toast(e.message)}
}

/* Demo only: a room drifts toward the setpoint picked here. */
if(typeof eqVals==='function'){
  const _ev=eqVals;
  eqVals=function(){const L=_ev.apply(this,arguments);if(PLMODE!=='demo')return L;
    return L.map(e=>{const sp=RMSP[e.id];if(sp==null||!e.v||rmBad(e.v.space))return e;
      const u=EQSIM&&EQSIM[e.id];if(u){u._rm=u._rm==null?e.v.space:u._rm;u._rm+=(sp-u._rm)*.02}
      return Object.assign({},e,{v:Object.assign({},e.v,{space_sp:sp,space:u&&u._rm!=null?u._rm:e.v.space})})})};
}
