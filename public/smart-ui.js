/* Plant > Advisor (suggestions, forecast, how much it does alone), Plant >
   Trend log, and BAS > Adjust points. Server: advisor.js, forecast.js,
   trendlog.js, points.js. */
(function(){
const st=document.createElement('style');st.textContent=
'.sm-top{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:space-between}.sm-top p{margin:0;font-size:14px;color:var(--mid)}'+
'.sm-h{font-size:16px;font-weight:700;margin:20px 2px 8px}.sm-h small{font-weight:500;color:var(--dim);font-size:13px}'+
'.sm-i{background:var(--panel);border:1px solid var(--edge);border-radius:var(--r);padding:14px;margin-bottom:10px}'+
'.sm-i b.t{display:block;font-size:16px;line-height:1.3}.sm-i p{margin:5px 0 0;font-size:14.5px;line-height:1.45;color:var(--mid)}.sm-i ul{margin:6px 0 0;padding-left:18px;font-size:13.5px;color:var(--dim);line-height:1.45}'+
'.sm-lv{font-size:12.5px;font-weight:700;margin-bottom:3px}.sm-lv.critical{color:var(--rose)}.sm-lv.warn{color:#8A5A00}.sm-lv.info{color:var(--dim)}'+
'.sm-b{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.sm-b .btn,.sm-b .btn-2{min-height:44px}'+
'.sm-s{display:grid;grid-template-columns:1fr auto;gap:8px 14px;align-items:center;padding:12px 0;border-top:1px solid var(--edge)}.sm-s:first-of-type{border-top:0}.sm-s small{display:block;color:var(--dim);font-size:13px;line-height:1.4;margin-top:2px}'+
'.sm-s select{min-height:44px;margin:0;width:auto}'+
'.sm-p{display:grid;grid-template-columns:1fr auto;gap:4px 12px;padding:12px 0;border-top:1px solid var(--edge);cursor:pointer;width:100%;text-align:left;background:none;border-left:0;border-right:0;border-bottom:0;font:inherit;color:inherit;min-height:52px;border-radius:0}.sm-p:first-child{border-top:0}'+
'.sm-p b{font-size:15px}.sm-p small{display:block;color:var(--dim);font-size:13px;margin-top:2px;line-height:1.35;overflow-wrap:anywhere}.sm-p .v{text-align:right;font-weight:700;font-size:16px;font-variant-numeric:tabular-nums;white-space:nowrap}.sm-p .v small{font-weight:500}'+
'.sm-ch{position:relative;margin:4px 0 14px}.sm-ch svg{display:block;width:100%;height:170px;touch-action:pan-y}.sm-ch h4{margin:0 0 2px;font-size:14.5px;display:flex;justify-content:space-between;gap:8px;align-items:center}.sm-ch h4 button{min-width:44px;min-height:36px}'+
'.sm-tip{position:absolute;right:0;top:36px;background:var(--panel);border:1px solid var(--edge);border-radius:8px;padding:3px 8px;font-size:12.5px;pointer-events:none;display:none}'+
'.sm-f{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px}.sm-f input{flex:1 1 190px;margin:0}.sm-f select{flex:0 1 210px;margin:0}';
document.head.appendChild(st);
const J=x=>esc(JSON.stringify(x)).replace(/"/g,'&quot;'),n1=v=>v==null||isNaN(v)?'--':String(Math.round(v*10)/10),body=()=>$('smBody');
const ago=t=>t?(typeof plAgo==='function'?plAgo(t):new Date(t).toLocaleString()):'never',hm=t=>new Date(t).toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'});
const val=(c,v)=>v==null?'--':c.kind==='bin'?(+v>=.5?'On':'Off'):n1(v)+(c.units==='%'?'%':c.units?' '+c.units:'');
const err=e=>{const b=body();if(b)b.innerHTML='<div class="panel">'+esc(e.message)+'</div>'};
let A=null,T=null,TL=null,D=null,SEL=[],PICK='',AQ='',AO='',AD='',AT=null;
const LOAD={advisor:loadAdv,forecast:loadFc,adjust:loadAdj,history:loadHist};
window.SMART={has:v=>!!LOAD[v],html:()=>'<div id="smBody"><div class="panel"><span class="spin"></span> <span class="dim">Loading</span></div></div>',load:v=>{LOAD[v]&&LOAD[v]()}};

/* ---------- Advisor ---------- */
async function loadAdv(){try{A=await api('/plant/advisor');drawAdv()}catch(e){err(e)}}
/* What the change does, drawn as now and after. */
function flip(o){
  if(o.kind!=='change')return '';const u=/°F/.test(o.title)?'°F':/%/.test(o.title)?'%':'',bin=/start|stop|turn/i.test(o.title)&&!u,f=v=>v==null?'--':bin?(+v>=.5?'On':'Off'):n1(v)+u;
  const a=o.action==='release'?(o.prev!=null?'Held at '+f(o.prev):'Held by hand'):f(o.prev),b=o.action==='release'?'Auto':f(o.value);if(a==='--'&&b==='--')return '';
  return '<div class="sm-fl"><div><small>Now</small><b>'+esc(a)+'</b></div><svg viewBox="0 0 34 14" aria-hidden="true"><path d="M1 7h30M26 2l5 5-5 5"/></svg><div class="to"><small>After</small><b>'+esc(b)+'</b></div></div>';
}
/* Small line of the last day, or of a forecast with its margin. */
function spark(P,o){
  o=o||{};if(!P||P.length<2)return '';const W=300,H=o.h||46,ys=P.flatMap(p=>[p[1]-(p[2]||0),p[1]+(p[2]||0)]);let lo=Math.min(...ys),hi=Math.max(...ys);if(hi-lo<1){lo-=.5;hi+=.5}
  const x0=P[0][0],x1=P[P.length-1][0],X=t=>(4+(W-10)*(t-x0)/((x1-x0)||1)).toFixed(1),Y=v=>(5+(H-10)*(1-(v-lo)/(hi-lo))).toFixed(1),e=P[P.length-1],c=o.bad?'var(--rose)':'var(--ice)';
  return '<svg class="sm-sp" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" aria-hidden="true">'+(o.band?'<polygon fill="'+c+'" opacity=".13" points="'+P.map(p=>X(p[0])+','+Y(p[1]+p[2])).concat(P.slice().reverse().map(p=>X(p[0])+','+Y(p[1]-p[2]))).join(' ')+'"/>':'')+
    '<polyline vector-effect="non-scaling-stroke" fill="none" stroke="'+c+'" stroke-width="2"'+(o.band?' stroke-dasharray="5 4"':'')+' stroke-linejoin="round" points="'+P.map(p=>X(p[0])+','+Y(p[1])).join(' ')+'"/></svg>';
}
const RN={cd:'Supply air',hd:'Hot deck',space:'Space temp',sat:'Discharge air',mat:'Mixed air',chw_vlv:'CHW valve %',hw_vlv:'HW valve %',oa_dmp:'OA damper %',fan_status:'Fan status',fan_cmd:'Fan command',tank:'Tank temp',temp:'Box temp',chws:'CHW supply',hws:'HW supply'};
async function sparks(){
  const L=A.open.filter(o=>o.trend),K=[...new Set(L.map(o=>o.trend.split(',')[0]))].slice(0,12);if(!K.length)return;
  try{const r=await api('/plant/trend?hours=24&keys='+encodeURIComponent(K.join(',')));L.forEach(o=>{const el=$('smSp'+o.id),s=(r.series||{})[o.trend.split(',')[0]]||[];if(!el||s.length<4)return;const v=s.map(p=>p[1]);el.innerHTML=spark(s)+'<div class="sm-sl"><span>'+esc((RN[o.trend.split(',')[0].split('.').pop()]||'Trend')+', last 24 hours')+'</span><span>Low '+n1(Math.min(...v))+' · High '+n1(Math.max(...v))+'</span></div>';el.hidden=false})}catch(e){/* the card stands without it */}
}
function advHero(can){
  const n=k=>A.open.filter(o=>o.level===k).length,c=n('critical'),w=n('warn'),i=n('info'),live=A.last&&A.last.live,au=A.strategies.filter(s=>s.mode==='auto'),on=A.strategies.filter(s=>s.mode!=='off').length;
  const head=!live?'Waiting for live readings':c?(c===1?'One thing to do first':c+' things to do first'):w?(w===1?'One thing needs attention':w+' things need attention'):i?'Running well. '+(i===1?'One idea':i+' ideas')+' to save':'Nothing to change right now';
  return '<div class="sm-hero '+(!live?'idle':c?'red':w?'yellow':'green')+'"><div class="k">'+(live?'Checked '+esc(ago(A.last.at)):'Advisor')+'</div><h2>'+esc(head)+'</h2><div class="sm-ct"><div class="c"><b>'+c+'</b><span>Do first</span></div><div class="w"><b>'+w+'</b><span>Attention</span></div><div class="i"><b>'+i+'</b><span>Suggestions</span></div></div>'+
    '<ul class="sm-ch3"><li>'+on+' of '+A.strategies.length+' checks on</li><li class="'+(A.paused?'bad':'')+'">'+(A.paused?'Automatic changes paused'+(A.paused_by?' by '+esc(A.paused_by):''):au.length?'Automatic: '+esc(au.map(s=>s.name).join(', ')):'Every change waits for a person')+'</li><li class="'+(can?'':'bad')+'">'+(can?'Changes can be sent':'Changes can\'t be sent')+'</li></ul>'+
    '<div class="sm-b">'+(A.can.decide?'<button class="btn-hero" id="smChk" onclick="smCheck()">Check now</button>':'')+(A.can.set&&(au.length||A.paused)?'<button class="btn-ghost" onclick="smPause('+!A.paused+')">'+(A.paused?'Resume automatic':'Pause automatic')+'</button>':'')+'</div></div>';
}
const LV={critical:'Do this first',warn:'Needs attention',info:'Suggestion'};
function drawAdv(){
  const b=body();if(!b||PLVIEW!=='advisor')return;const g=A.gateway,ch=A.open.filter(o=>o.kind==='change'),ck=A.open.filter(o=>o.kind==='check'),au=A.strategies.filter(s=>s.mode==='auto');
  const can=g.enabled&&g.online&&g.writes_allowed;
  let h=advHero(can)+
    (can?'':'<div class="note" style="background:#FBF1DC;color:#6B4A00;margin-bottom:10px">Changes can\'t be sent right now: '+(!g.enabled?'remote control is off (Plant, Controls).':!g.online?'the HVAC PC is not checking in.':'writes are off on the HVAC PC.')+'</div>')+
    (A.last&&A.last.errors&&A.last.errors.length?'<div class="note" style="background:#FBEBE9;color:var(--rose);margin-bottom:10px">Some checks failed: '+esc(A.last.errors.join('; '))+'</div>':'');
  h+='<div class="sm-h">Suggested changes</div>'+(ch.length?ch.map(o=>item(o,can)).join(''):'<div class="panel dim">'+(A.last&&A.last.live?'Nothing to change right now.':'None.')+'</div>');
  if(ck.length)h+='<div class="sm-h">To look at</div>'+ck.map(o=>item(o,can)).join('');
  if(A.need.length&&A.can.set)h+='<div class="sm-h">Waiting for a BAS point</div><div class="panel">'+A.need.map(n=>'<div class="sm-s"><div><b>'+esc(n.label)+'</b><small>'+esc(n.strategy)+' can\'t suggest this until its Compass object is entered.</small></div><button class="btn-2" onclick="smMap(\''+n.key+'\')">Enter it</button></div>').join('')+'</div>';
  h+='<div class="sm-h">What it may do</div><div class="panel">'+A.strategies.map(s=>'<div class="sm-s"><div><b>'+esc(s.name)+'</b><small>'+esc(s.what)+'</small></div>'+
    '<select aria-label="'+esc(s.name)+'" '+(A.can.set?'':'disabled')+' onchange="smMode(\''+s.key+'\',this.value)">'+[['off','Off'],['suggest','Suggest']].concat(s.auto&&(A.can.auto||s.mode==='auto')?[['auto','Automatic']]:[]).map(([k,l])=>'<option value="'+k+'"'+(k===s.mode?' selected':'')+'>'+l+'</option>').join('')+'</select></div>').join('')+'</div>';
  h+='<div class="sm-h">What happened</div><div class="panel">'+(A.history.length?A.history.map(o=>'<div class="sm-s" style="grid-template-columns:1fr"><div><b>'+esc(o.title)+'</b><small>'+esc(({applied:o.cmd_status==='done'?'Written, checking the result':'Sent',done:'Done',reverted:'Put back',worse:'Made it worse',failed:'Not written',dismissed:'Dismissed',wo:'Work order'})[o.status]||o.status)+' · '+esc(o.mode==='auto'?'by itself':o.decided_by||'')+' · '+esc(ago(o.decided_at))+(o.outcome?' · '+esc(o.outcome):'')+'</small>'+
    (o.status==='worse'&&o.action==='write'&&o.prev!=null&&A.can.decide?'<div class="sm-b"><button class="btn-2" onclick="smAdjust('+J({key:o.ctl_key})+','+o.prev+')">Put back to '+esc(n1(o.prev))+'</button></div>':'')+'</div></div>').join(''):'<span class="dim">No decisions yet.</span>')+'</div>';
  b.innerHTML=h;sparks();
}
function item(o,can){
  return '<div class="sm-i '+o.level+'"><div class="sm-hd"><span class="sm-lv '+o.level+'">'+LV[o.level]+'</span>'+(o.unit?'<span class="sm-u" data-noi18n>'+esc(o.unit)+'</span>':'')+'</div><b class="t">'+esc(o.title)+'</b>'+flip(o)+'<p>'+esc(o.why)+'</p>'+(o.facts.length?'<ul>'+o.facts.map(f=>'<li>'+esc(f)+'</li>').join('')+'</ul>':'')+(o.expect?'<p class="sm-ex">'+esc(o.expect)+'</p>':'')+'<div class="sm-spk" id="smSp'+o.id+'" hidden></div>'+
    (o.waiting?'<p><b>Automatic is waiting:</b> '+esc(o.waiting)+'.</p>':'')+
    '<div class="sm-b">'+(A.can.decide?(o.kind==='change'?'<button class="btn" '+(can?'':'disabled')+' onclick="smDo('+o.id+',\'approve\',this)">'+(o.action==='release'?'Release it':o.value===1&&o.prev===0&&/start/i.test(o.title)?'Start it':'Make the change')+'</button>':'')+
      '<button class="btn-2" onclick="smDo('+o.id+',\'wo\',this)">Work order</button>':'')+'<span class="sm-q">'+(A.can.decide?'<button onclick="smDo('+o.id+',\'dismiss\',this)">Dismiss for a week</button>':'')+
      (o.trend?'<button onclick="smTrend('+J(o.trend.split(','))+')">See the trend</button>':'')+'</span></div></div>';
}
window.smDo=async(id,what,btn)=>{btn.disabled=true;try{A=await api('/plant/advisor/'+id+'/'+what,{method:'POST',body:{}});toast(what==='approve'?'Sent to the HVAC PC':what==='wo'?'Work order #'+A.wo_id+' made':'Hidden for a week');drawAdv();if(what==='approve')setTimeout(()=>{if(PLVIEW==='advisor')loadAdv()},20000)}catch(e){btn.disabled=false;toast(e.message);loadAdv()}};
window.smCheck=async()=>{$('smChk').disabled=true;try{A=await api('/plant/advisor/check',{method:'POST',body:{}});drawAdv()}catch(e){toast(e.message);loadAdv()}};
window.smPause=async p=>{try{A=await api('/plant/advisor/pause',{method:'POST',body:{paused:p}});drawAdv()}catch(e){toast(e.message)}};
window.smMode=async(s,m)=>{const x=A.strategies.find(y=>y.key===s);
  if(m==='auto'&&!confirm(x.name+' will change the BAS by itself, without asking.\n\n'+x.what+'\n\nEach change is logged and checked an hour later. Turn it on?')){drawAdv();return}
  try{A=await api('/plant/advisor/mode',{method:'POST',body:{strategy:s,mode:m}})}catch(e){toast(e.message)}drawAdv()};
window.smMap=async k=>{await ctlLoadQuiet();CTL_RETURN=()=>loadAdv();ctlMap(k)};

/* ---------- one chart: history, changes made, forecast ---------- */
function chart(id,s,fc,marks,u){
  const svg=$(id);if(!svg)return;const W=svg.clientWidth||340,H=170,now=Date.now(),F=fc&&fc.length?[[now,fc.now,0]].concat(fc):[];
  if(s.length<2&&!F.length){svg.innerHTML='<text x="6" y="40" fill="var(--dim)" font-size="13">No history in this range yet.</text>';return}
  const xs=s.map(p=>p[0]).concat(F.map(p=>p[0])),x0=Math.min(...xs),x1=Math.max(...xs),ys=s.map(p=>p[1]).concat(F.flatMap(p=>[p[1]-p[2],p[1]+p[2]]));let lo=Math.min(...ys),hi=Math.max(...ys);const pad=(hi-lo)*.1||1;lo-=pad;hi+=pad;
  const L=38,R=8,B=20,X=v=>L+(W-L-R)*(v-x0)/((x1-x0)||1),Y=v=>8+(H-8-B)*(1-(v-lo)/(hi-lo)),d=hi-lo>20?0:1,long=x1-x0>60*3600e3,lab=t=>new Date(t).toLocaleString([],long?{month:'short',day:'numeric'}:{weekday:'short',hour:'numeric'});
  let o='';for(let i=0;i<4;i++){const v=lo+(hi-lo)*i/3;o+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v)+'" y2="'+Y(v)+'" stroke="var(--edge)"/><text x="'+(L-5)+'" y="'+(Y(v)+4)+'" text-anchor="end" font-size="11" fill="var(--dim)">'+v.toFixed(d)+'</text>'}
  for(let i=0;i<3;i++){const t=x0+(x1-x0)*i/2;o+='<text x="'+X(t)+'" y="'+(H-4)+'" text-anchor="'+['start','middle','end'][i]+'" font-size="11" fill="var(--dim)">'+esc(lab(t))+'</text>'}
  if(F.length){o+='<polygon fill="var(--sky)" opacity=".3" points="'+F.map(p=>X(p[0])+','+Y(p[1]+p[2])).concat(F.slice().reverse().map(p=>X(p[0])+','+Y(p[1]-p[2]))).join(' ')+'"/><polyline fill="none" stroke="var(--ice)" stroke-width="2" stroke-dasharray="5 4" points="'+F.map(p=>X(p[0])+','+Y(p[1])).join(' ')+'"/>'}
  const steps=s.length>2?s.slice(1).map((p,i)=>p[0]-s[i][0]).sort((a,b)=>a-b)[s.length>>1]:0,gap=Math.max(steps*3,75*60000);
  let seg=[];const flush=()=>{if(seg.length>1)o+='<polyline fill="none" stroke="var(--ice)" stroke-width="2" points="'+seg.join(' ')+'"/>';seg=[]};s.forEach((p,i)=>{if(i&&p[0]-s[i-1][0]>gap)flush();seg.push(X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1))});flush();
  (marks||[]).filter(m=>m.t>=x0&&m.t<=x1).forEach(m=>{o+='<line x1="'+X(m.t)+'" x2="'+X(m.t)+'" y1="8" y2="'+(H-B)+'" stroke="var(--brass)" stroke-width="2"/>'});
  o+='<line class="c" y1="8" y2="'+(H-B)+'" stroke="var(--mid)" opacity="0"/>';svg.innerHTML=o;
  const tip=$(id+'t'),c=svg.querySelector('.c'),all=s.map(p=>[p[0],p[1]]).concat(F.slice(1));
  svg.onpointermove=svg.onpointerdown=ev=>{const px=ev.clientX-svg.getBoundingClientRect().left,t=x0+(x1-x0)*(px-L)/(W-L-R);let b=all[0];all.forEach(p=>{if(Math.abs(p[0]-t)<Math.abs(b[0]-t))b=p});c.setAttribute('x1',X(b[0]));c.setAttribute('x2',X(b[0]));c.setAttribute('opacity',.6);tip.style.display='block';tip.innerHTML=esc(new Date(b[0]).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))+' · <b>'+esc(n1(b[1])+(u?' '+u:''))+'</b>'+(b[2]?' ±'+n1(b[2]):'')};
  svg.onpointerleave=()=>{tip.style.display='none';c.setAttribute('opacity',0)};
}
const chBox=(id,name,x)=>'<div class="sm-ch"><h4><span>'+esc(name)+'</span>'+(x||'')+'</h4><svg id="'+id+'" role="img" aria-label="'+esc(name)+' trend"></svg><div class="sm-tip" id="'+id+'t"></div></div>';

/* ---------- Forecast ---------- */
async function loadFc(){try{T=await api('/plant/forecast');drawFc()}catch(e){err(e)}}
function drawFc(){
  const b=body();if(!b||PLVIEW!=='forecast')return;const P=T.points,ok=P.filter(p=>p.state==='ok'),wn=ok.filter(p=>p.warn),lr=P.filter(p=>p.state==='learning'),old=P.filter(p=>p.state==='stale');
  const row=p=>{const i=P.indexOf(p),e=p.points[3];return '<button class="sm-p sm-fr'+(p.warn?p.warn.likely?' bad':' may':'')+'" onclick="smFc('+i+')"><span><b>'+esc(p.tag+' '+p.name)+'</b><small>'+(p.warn?(p.warn.likely?'Likely ':'Could go ')+esc(p.warn.side+' '+p.warn.name+' by '+hm(p.warn.at)):'In 6 hours '+n1(e[1])+'°F, give or take '+n1(e[2]))+'</small></span><span class="v">'+n1(p.now)+'°F<small>now</small></span><span class="g">'+spark([[Date.now(),p.now,0]].concat(p.points),{band:1,bad:p.warn&&p.warn.likely,h:52})+'<span class="sm-sl"><span>Now</span><span>In 12 hours '+n1(p.points[p.points.length-1][1])+'°F</span></span></span></button>'};
  const lk=wn.filter(p=>p.warn.likely).length;
  b.innerHTML=(ok.length?'<div class="sm-hero '+(lk?'red':wn.length?'yellow':'green')+'"><div class="k">Next 12 hours</div><h2>'+(lk?(lk===1?'One is likely to leave its range':lk+' are likely to leave their range'):wn.length?(wn.length===1?'One could leave its range':wn.length+' could leave their range'):'Everything stays in range')+'</h2><div class="sm-ct"><div class="c"><b>'+lk+'</b><span>Likely out</span></div><div class="w"><b>'+(wn.length-lk)+'</b><span>Could go out</span></div><div class="i"><b>'+(ok.length-wn.length)+'</b><span>In range</span></div></div></div>':'')+
    '<div class="panel"><p style="margin:0;font-size:14.5px;line-height:1.5;color:var(--mid)">The next 12 hours, worked out from each point\'s own history'+(T.weather?' and the weather forecast':'. The weather forecast is not available right now')+'. Tap one to see it with its margin of error.</p></div>'+
    (wn.length?'<div class="sm-h">Headed out of range</div><div class="panel">'+wn.sort((a,c)=>(c.warn.likely?1:0)-(a.warn.likely?1:0)).map(row).join('')+'</div>':'')+
    (ok.length>wn.length?'<div class="sm-h">Staying in range</div><div class="panel">'+ok.filter(p=>!p.warn).map(row).join('')+'</div>':'')+
    (!P.length?'<div class="panel dim">Nothing to forecast yet. It needs about 5 days of readings, and works on them a few minutes after the app starts.</div>':'')+
    (lr.length?'<div class="sm-h">Still learning</div><div class="panel dim" style="font-size:14px;line-height:1.5">These need 5 days of readings with the outside air sensor working: '+esc(lr.map(p=>p.tag).join(', '))+'.</div>':'')+
    (old.length?'<div class="sm-h">Not reporting</div><div class="panel dim" style="font-size:14px;line-height:1.5">'+esc(old.map(p=>p.tag).join(', '))+'</div>':'');
}
window.smFc=async i=>{const p=T.points[i];sheet(p.tag+' '+p.name,'Last 24 hours and the next 12',chBox('smF','')+'<p class="dim" style="font-size:13.5px;line-height:1.5">The dashed line is the forecast. The shaded band held 8 of 10 past tests. At 6 hours it missed by '+n1(p.miss)+'°F on average over '+p.tests+' tests.</p>');
  let s=[];try{s=(await api('/plant/trend?hours=24&keys='+encodeURIComponent(p.key))).series[p.key]||[]}catch(e){}const f=p.points.slice();f.now=p.now;chart('smF',s,f,[],'°F')};

/* ---------- Trend log ---------- */
let HR=24;const RNG=[[24,'24 hrs'],[168,'7 days'],[720,'30 days'],[2160,'90 days'],[8760,'1 year']];
try{SEL=JSON.parse(localStorage.getItem('ciq_tlog')||'[]').filter(k=>typeof k==='string').slice(0,6)}catch(e){}
const keep=()=>{try{localStorage.setItem('ciq_tlog',JSON.stringify(SEL))}catch(e){}};
window.smTrend=keys=>{SEL=keys.slice(0,6);keep();closeSheet();PLVIEW='history';plBuilt='';drawPlant();window.scrollTo(0,0)};
async function loadHist(){try{TL=await api('/plant/trendlog');drawHist()}catch(e){err(e)}}
function drawHist(){
  const b=body();if(!b||PLVIEW!=='history')return;
  b.innerHTML='<div class="panel"><p style="margin:0 0 10px;font-size:14.5px;line-height:1.5;color:var(--mid)">'+(TL.points.length?TL.points.length.toLocaleString()+' points are logged on their own, around the clock. Hourly history is kept 13 months and daily history for good'+(TL.oldest?', going back to '+esc(new Date(TL.oldest+'T12:00').toLocaleDateString([],{month:'long',day:'numeric',year:'numeric'})):'')+'.':'The log starts a couple of minutes after the app does and picks up every reading already stored.')+'</p>'+
    (TL.low?'<div class="note" style="background:#FBEBE9;color:var(--rose);margin-bottom:10px">The app\'s disk has '+TL.free_mb+' MB left. Make it bigger in Render so history keeps saving.</div>':'')+
    '<div class="sm-f"><input type="search" id="smQ" placeholder="Find a point, like pro shop supply" aria-label="Find a point" value="'+esc(PICK)+'" oninput="smFind(this.value)"></div><div id="smR"></div></div>'+
    '<div class="panel"><div class="sm-top" style="margin-bottom:10px"><span class="plrange" role="group" aria-label="Time range">'+RNG.map(([h,l])=>'<button class="'+(h===HR?'on':'')+'" style="min-height:40px" onclick="smRange('+h+')">'+l+'</button>').join('')+'</span>'+(SEL.length?'<button class="btn-2" onclick="smCsv(this)">Download</button>':'')+'</div><div id="smCh"></div></div>';
  smFind(PICK);drawCh();
}
window.smFind=q=>{PICK=q;const r=$('smR');if(!r)return;const w=q.toLowerCase().split(/\s+/).filter(Boolean);if(!w.length){r.innerHTML='';return}
  const L=TL.points.filter(p=>{const s=(p.group+' '+p.name+' '+p.key).toLowerCase();return w.every(x=>s.includes(x))});
  r.innerHTML=L.slice(0,25).map(p=>'<button class="sm-p" onclick="smPick('+J(p.key)+')"><span><b>'+esc(p.name)+'</b><small>'+esc(p.group)+'</small></span><span class="v"><small>'+(SEL.includes(p.key)?'Remove':'Add')+'</small></span></button>').join('')+(L.length>25?'<div class="dim" style="font-size:13px;padding:8px 0">'+(L.length-25)+' more. Type another word.</div>':!L.length?'<div class="dim" style="padding:8px 0">No logged point matches.</div>':'')};
window.smPick=k=>{const i=SEL.indexOf(k);if(i>=0)SEL.splice(i,1);else if(SEL.length>=6)return toast('Six at a time. Remove one first.');else SEL.push(k);keep();drawHist()};
window.smRange=h=>{HR=h;drawHist()};
async function drawCh(){
  const c=$('smCh');if(!SEL.length){c.innerHTML='<div class="dim">Find a point above and add it to see its history.</div>';return}
  const by=Object.fromEntries(TL.points.map(p=>[p.key,p])),N=k=>by[k]?by[k].group+' · '+by[k].name:k;
  c.innerHTML=SEL.map((k,i)=>chBox('smC'+i,N(k),'<button class="x" aria-label="Remove '+esc(N(k))+'" onclick="smPick('+J(k)+')">×</button>')).join('')+'<div id="smM"></div>';
  let r;const want=SEL.join(',')+HR;try{r=await api('/plant/trend?changes=1&hours='+HR+'&keys='+encodeURIComponent(SEL.join(',')))}catch(e){c.innerHTML=esc(e.message);return}
  if(want!==SEL.join(',')+HR||!$('smM'))return;
  SEL.forEach((k,i)=>chart('smC'+i,r.series[k]||[],null,(r.changes||[]).filter(m=>m.key===k),by[k]&&by[k].units));
  if((r.changes||[]).length)$('smM').innerHTML='<div class="sm-h" style="margin-top:4px">Changes in this range <small>gold lines on the charts</small></div>'+r.changes.slice(0,30).map(m=>'<div style="font-size:13.5px;padding:7px 0;border-top:1px solid var(--edge)"><b>'+esc(N(m.key))+'</b> '+(m.action==='release'?'back to Auto':(m.prev!=null?esc(n1(m.prev))+' to ':'')+esc(n1(m.value)))+'<br><span class="dim">'+esc(new Date(m.t).toLocaleString()+' · '+(m.by||'')+' · '+(m.reason||''))+'</span></div>').join('');
}
window.smCsv=async b=>{b.disabled=true;try{const r=await fetch('/api/plant/trendlog.csv?days='+Math.round(HR/24)+'&keys='+encodeURIComponent(SEL.join(',')),{headers:TOKEN?{Authorization:'Bearer '+TOKEN}:{}});if(!r.ok)throw new Error('Could not download');const a=document.createElement('a');a.href=URL.createObjectURL(await r.blob());a.download='trend-log.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000)}catch(e){toast(e.message)}b.disabled=false};

/* ---------- Adjust points ---------- */
async function loadAdj(){try{D=await api('/plant/adjust?q='+encodeURIComponent(AQ)+'&only='+AO+'&dev='+AD);drawAdj()}catch(e){err(e)}}
function drawAdj(){
  const b=body();if(!b||PLVIEW!=='adjust')return;
  if(!$('smA')){b.innerHTML='<div class="panel"><p id="smAn" style="margin:0 0 10px;font-size:14.5px;line-height:1.5;color:var(--mid)"></p><div class="sm-f"><input type="search" id="smAq" placeholder="Find a point, like ballroom minimum" aria-label="Find a point" value="'+esc(AQ)+'" oninput="smAq(this.value)">'+
    '<select aria-label="Controller" onchange="smAd(this.value)"><option value="">Every controller</option>'+D.devices.map(d=>'<option value="'+d.dev+'"'+(String(d.dev)===AD?' selected':'')+'>'+esc((d.name||'Device')+' ('+d.dev+')')+'</option>').join('')+'</select></div>'+
    '<div class="filters" id="smAf" style="margin:0"></div></div><div class="panel" id="smA"></div>'}
  $('smAn').innerHTML=D.devices.length?'<b>'+D.counts.open.toLocaleString()+'</b> points can be changed now. <b>'+D.counts.closed.toLocaleString()+'</b> more can be opened by a manager. '+D.counts.locked.toLocaleString()+' are equipment protection or live on a machine\'s own panel and stay locked.':'The BAS scanner has not sent any points yet.';
  $('smAf').innerHTML=[['','All'],['open','Can change'],['held','Held by hand'],['closed','Not opened'],['locked','Locked']].map(([k,l])=>'<div class="'+(AO===k?'on':'')+'" onclick="smAo(\''+k+'\')">'+l+'</div>').join('');
  $('smA').innerHTML=D.points.map((p,i)=>'<button class="sm-p" onclick="smPt('+i+')"><span><b>'+esc(p.named||p.name||p.obj)+'</b><small>'+esc((D.devices.find(d=>d.dev===p.dev)||{}).name||'')+' · '+p.dev+' '+esc(p.obj)+(p.held&&p.held.level===8?' · <b style="color:#8A5A00;font-size:13px">held by hand</b>':'')+'</small></span><span class="v">'+esc(val(p,p.value))+'<small>'+({open:'Change',closed:'Open it',locked:'Locked'})[p.state]+'</small></span></button>').join('')+(D.total>D.points.length?'<div class="dim" style="font-size:13px;padding:10px 0">Showing '+D.points.length+' of '+D.total.toLocaleString()+'. Search to narrow it down.</div>':!D.points.length?'<span class="dim">'+(AO==='held'?'No held outputs found. The HVAC PC checks a few outputs a minute, so a full pass takes a while.':'No points match.')+'</span>':'');
}
window.smAq=v=>{AQ=v;clearTimeout(AT);AT=setTimeout(loadAdj,300)};window.smAo=v=>{AO=v;loadAdj()};window.smHeld=()=>{AO='held';AQ='';AD=''};window.smAd=v=>{AD=v;loadAdj()};
let P0=null,WARNED=false;
window.smPt=i=>{const p=D.points[i];P0=p;const foot='<div class="sm-b"><button class="btn-2" onclick="smTrend(['+J(p.trend)+'])">See the trend</button>'+(p.state==='open'&&p.opened_by&&!p.named&&D.can_open?'<button class="btn-2" onclick="smClose()">Close this point</button>':'')+'</div>',sub=((D.devices.find(d=>d.dev===p.dev)||{}).name||'')+' · '+p.dev+' '+p.obj;
  if(p.state==='locked')return sheet(p.name||p.obj,sub,'<div class="ctlbig">'+esc(val(p,p.value))+'</div><p>'+esc(p.why)+'</p>'+foot);
  if(p.state==='closed'){if(!D.can_open)return sheet(p.name||p.obj,sub,'<div class="ctlbig">'+esc(val(p,p.value))+'</div><p>'+esc(p.why)+' A manager can open it.</p>'+foot);
    return sheet('Open '+(p.name||p.obj),sub,'<p style="margin-top:0">'+esc(p.why)+' It reads <b>'+esc(val(p,p.value))+'</b> now. Look it up in Compass, then say what it is'+(p.kind==='bin'?'.':' and how far it may be moved.')+'</p><label class="fl">Name</label><input id="smL" maxlength="80" value="'+esc(p.name||'')+'">'+(p.kind==='bin'?'':'<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px"><div><label class="fl">Low limit</label><input id="smLo" type="number" inputmode="decimal"></div><div><label class="fl">High limit</label><input id="smHi" type="number" inputmode="decimal"></div><div><label class="fl">Step</label><input id="smSt" type="number" inputmode="decimal" value="1"></div></div>')+
      '<button class="btn full" style="margin-top:14px" onclick="smOpen()">Open for changes</button><div id="smE" role="alert" style="color:var(--rose);font-size:14px;margin-top:8px"></div>'+foot)}
  smAdjust(p,null,foot)};
window.smOpen=async()=>{const b={key:'pt.'+P0.dev+'.'+P0.obj.replace(' ','_'),label:$('smL').value};if($('smLo'))Object.assign(b,{min:$('smLo').value,max:$('smHi').value,step:$('smSt').value});try{await api('/plant/adjust/open',{method:'POST',body:b});closeSheet();toast('Open for changes');loadAdj()}catch(e){$('smE').textContent=e.message}};
window.smClose=async()=>{try{await api('/plant/adjust/open',{method:'POST',body:{key:'pt.'+P0.dev+'.'+P0.obj.replace(' ','_'),close:true}});closeSheet();loadAdj()}catch(e){toast(e.message)}};
/* The change sheet. p: a row from Adjust, or {key} of any named control. */
window.smAdjust=async(p,start,foot)=>{
  await ctlLoadQuiet();const n=ctlFind(p.key)||(CTL.zones||[]).find(z=>z.key===p.key);
  if(n)p=Object.assign({},p,{kind:n.kind,units:n.units,min:n.min,max:n.max,step:n.step,help:n.help,named:(n.tag&&!String(n.label).startsWith(n.tag)?n.tag+' ':'')+n.label,ctl:n,value:p.value!=null?p.value:n.current?n.current.value:n.sp});
  P0=p;WARNED=false;const rel=/^(AO|BO|BV|MS)/.test(p.obj||(n&&n.object)||'')&&p.kind!=='sp'||p.kind==='bin'||p.kind==='ao',v=start!=null?start:p.value;
  sheet(p.named||p.name||'Change',(p.dev||(n&&n.device)||'')+' '+(p.obj||(n&&n.object)||''),'<div class="ctlbig">'+esc(val(p,p.value))+' <small>now</small></div>'+(p.held&&p.held.level===8?'<p>Held by hand at '+esc(val(p,p.held.value))+' since '+esc(ago(p.held.since))+'.</p>':'')+(p.help?'<p class="dim" style="font-size:14px;line-height:1.45">'+esc(p.help)+'</p>':'')+
    '<label class="fl" for="smV">Change to</label>'+(p.kind==='bin'?'<select id="smV"><option value="1">On</option><option value="0">Off</option></select>':'<input id="smV" type="number" inputmode="decimal" min="'+p.min+'" max="'+p.max+'" step="'+p.step+'" value="'+(v==null?'':n1(v))+'"><div class="dim" style="font-size:13px;margin-top:4px">'+p.min+' to '+p.max+' '+esc(p.units||'')+'</div>')+
    '<label class="fl" for="smH">Then</label><select id="smH">'+smHoldOpts(rel)+'</select><label class="fl" for="smW">Why</label><input id="smW" maxlength="200" placeholder="Comfort call, testing, energy">'+
    '<div id="smE" role="alert" style="color:var(--rose);font-size:14px;margin-top:8px"></div><div class="sm-b"><button class="btn" id="smG" style="flex:1" onclick="smSend(0)">Send to the BAS</button>'+(rel?'<button class="btn-2" onclick="smSend(1)">Set to Auto</button>':'')+'</div>'+(foot||''));
  if(p.kind==='bin')$('smV').value=v>=.5?'0':'1';
};
window.smHoldOpts=rel=>'<option value="">Leave it until someone changes it</option>'+[[1,'1 hour'],[4,'4 hours'],[12,'12 hours'],[24,'1 day'],[72,'3 days'],[168,'1 week']].map(([h,l])=>'<option value="'+h+'">'+(rel?'Back to Auto after ':'Put it back after ')+l+'</option>').join('');
window.smSend=async rel=>{
  const p=P0,v=+$('smV').value,e=$('smE'),why=$('smW').value.trim();if(why.length<3){e.textContent='Say why, so the log makes sense later.';$('smW').focus();return}
  if(CTL&&CTL.demo){e.textContent='The plant is in demo mode, so nothing can be sent to the BAS.';return}
  const w=!WARNED&&p.ctl&&typeof ctlWarn==='function'?ctlWarn(p.ctl,p.key,rel?'auto':v,!!rel):'';if(w){WARNED=true;e.textContent=w+' Tap again to send it.';return}
  $('smG').disabled=true;e.textContent='';
  try{const r=await api('/plant/controls/'+p.key+'?brief=1',{method:'POST',body:rel?{action:'release',reason:why}:{value:v,hours:$('smH').value,reason:why}});e.style.color='var(--mid)';e.textContent='Sent. Waiting for the HVAC PC.';follow(r.id,0)}
  catch(x){$('smG').disabled=false;e.textContent=x.message}
};
async function follow(id,n){const e=$('smE');if(!e||n>60)return;let c;try{c=await api('/plant/commands/'+id)}catch(x){return setTimeout(()=>follow(id,n+1),3000)}
  if(c.status==='pending'||c.status==='sent')return setTimeout(()=>follow(id,n+1),3000);
  if($('smE')!==e)return;const ok=c.status==='done';e.style.color=ok?'var(--mint)':'var(--rose)';e.textContent=c.result||c.status;if($('smG'))$('smG').disabled=false;if(PLVIEW==='adjust')loadAdj();if(PLVIEW==='advisor')loadAdv()}
})();
