/* Drawing kit shared by the Forecast, Advisor and Autopilot screens (IQX), and
   Plant > Advisor > Forecast. Server: forecast.js. Styles: insight.css. */
(function(){
const C={navy:'var(--c-target)',line:'var(--c1)',bad:'var(--late-line)',ink:'var(--mid)',dim:'var(--dim)',grid:'var(--c-grid)',late:'var(--late)'};
const H=3600e3,n1=v=>v==null||isNaN(v)?'--':String(Math.round(v*10)/10),LG=()=>window.LANG||'en-US';
const hr=t=>new Date(t).toLocaleTimeString(LG(),{hour:'numeric'}),hm=t=>new Date(t).toLocaleTimeString(LG(),{hour:'numeric',minute:'2-digit'});
const near=t=>{const d=new Date(t),x=new Date();return d.toDateString()===x.toDateString()||(t>x&&t-x<14*H)?hr(t):d.toLocaleDateString(LG(),{weekday:'short'})+' '+hr(t)};
const J=x=>esc(JSON.stringify(x)).replace(/"/g,'&quot;'),F1=v=>(+v).toFixed(1);
/* A smooth line that never goes past the points it joins. */
function curve(P){
  const n=P.length;if(n<3)return P.map((p,i)=>(i?'L':'M')+F1(p[0])+' '+F1(p[1])).join('');
  const d=[],m=[];for(let i=0;i<n-1;i++)d.push((P[i+1][1]-P[i][1])/((P[i+1][0]-P[i][0])||1));
  m[0]=d[0];m[n-1]=d[n-2];for(let i=1;i<n-1;i++)m[i]=d[i-1]*d[i]<=0?0:2*d[i-1]*d[i]/(d[i-1]+d[i]);
  let o='M'+F1(P[0][0])+' '+F1(P[0][1]);for(let i=0;i<n-1;i++){const h=(P[i+1][0]-P[i][0])/3;o+='C'+[P[i][0]+h,P[i][1]+m[i]*h,P[i+1][0]-h,P[i+1][1]-m[i+1]*h,P[i+1][0],P[i+1][1]].map(F1).join(' ')}return o;
}
const ribbon=(up,dn)=>curve(up)+curve(dn.slice().reverse()).replace(/^M/,'L')+'Z';
/* Long gaps stay gaps. */
function split(P){const g=P.slice(1).map((p,i)=>p[0]-P[i][0]).sort((a,b)=>a-b),gap=Math.max((g[g.length>>1]||0)*4,75*60000),out=[];let s=[];P.forEach((p,i)=>{if(i&&p[0]-P[i-1][0]>gap){out.push(s);s=[]}s.push(p)});out.push(s);return out.filter(x=>x.length>1)}
const thin=(P,n)=>{if(P.length<=n)return P;const k=P.length/n,o=[];for(let i=0;i<n;i++){const a=P.slice(Math.floor(i*k),Math.floor((i+1)*k));if(a.length)o.push([a[a.length>>1][0],a.reduce((s,p)=>s+p[1],0)/a.length])}o.push(P[P.length-1]);return o};
let uid=0;
/* Past readings, then the forecast with its two bands, and the limit it has to respect. */
function fan(o){
  const W=o.W||340,Hh=o.H||200,now=o.now||Date.now(),fc=o.fc&&o.fc.length?[[now,o.cur,0,0]].concat(o.fc):[],past=(o.past||[]).filter(p=>p[0]>now-12*H&&p[0]<=now),id='fx'+(++uid);
  const x0=past.length?now-12*H:now,x1=fc.length?fc[fc.length-1][0]:now,ys=past.map(p=>p[1]).concat(fc.flatMap(p=>[p[1]-p[2],p[1]+p[2]]));if(!ys.length)return null;
  let lo=Math.min(...ys),hi=Math.max(...ys);const far=(hi-lo)||4;[o.top,o.bot].forEach(l=>{if(l!=null&&l<hi+far*1.6&&l>lo-far*1.6){lo=Math.min(lo,l);hi=Math.max(hi,l)}});const pd=Math.max((hi-lo)*.14,.6);lo-=pd;hi+=pd;
  const L=34,R=12,T=16,B=24,X=t=>L+(W-L-R)*(t-x0)/((x1-x0)||1),Y=v=>T+(Hh-T-B)*(1-(v-lo)/(hi-lo)),xy=p=>[X(p[0]),Y(p[1])];
  let s='<defs><linearGradient id="'+id+'a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+C.line+'" stop-opacity=".22"/><stop offset="1" stop-color="'+C.line+'" stop-opacity="0"/></linearGradient><linearGradient id="'+id+'n" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="'+C.line+'" stop-opacity=".07"/><stop offset="1" stop-color="'+C.line+'" stop-opacity=".02"/></linearGradient></defs>';
  if(fc.length)s+='<rect x="'+F1(X(now))+'" y="'+T+'" width="'+F1(X(x1)-X(now))+'" height="'+(Hh-T-B)+'" fill="url(#'+id+'n)"/>';
  const st=(hi-lo)/3,d=hi-lo>12?0:1;for(let i=0;i<4;i++){const v=lo+st*i;s+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+F1(Y(v))+'" y2="'+F1(Y(v))+'" stroke="'+C.grid+'" stroke-width="1"/><text x="'+(L-6)+'" y="'+F1(Y(v)+4)+'" text-anchor="end" font-size="12" fill="'+C.dim+'">'+v.toFixed(d)+'</text>'}
  const zone=(l,up)=>{const y=Y(l),a=up?T:y,h=up?y-T:Hh-B-y;if(h<1)return '';const lab=(up?'Over ':'Under ')+n1(l)+'°F',ty=up?y-6:y+14;return '<rect x="'+L+'" y="'+F1(a)+'" width="'+(W-L-R)+'" height="'+F1(h)+'" fill="'+C.bad+'" opacity=".08"/><line x1="'+L+'" x2="'+(W-R)+'" y1="'+F1(y)+'" y2="'+F1(y)+'" stroke="'+C.bad+'" stroke-width="1.5"/><text x="'+(L+6)+'" y="'+F1(ty)+'" font-size="12" font-weight="700" fill="'+C.late+'">'+esc(lab)+'</text>'};
  if(o.top!=null&&o.top<hi)s+=zone(o.top,true);if(o.bot!=null&&o.bot>lo)s+=zone(o.bot,false);
  const nt=W<430?2:W<700?4:6;for(let i=0;i<=nt;i++){const t=x0+(x1-x0)*i/nt;if(past.length&&fc.length&&Math.abs(t-now)<(x1-x0)/(nt*2.5))continue;s+='<text x="'+F1(X(t))+'" y="'+(Hh-6)+'" text-anchor="'+(i===0?'start':i===nt?'end':'middle')+'" font-size="12" fill="'+C.dim+'">'+esc(hr(t))+'</text>'}
  split(past).forEach(g=>{const q=thin(g,90).map(xy),c=curve(q);s+='<path d="'+c+'L'+F1(q[q.length-1][0])+' '+(Hh-B)+'L'+F1(q[0][0])+' '+(Hh-B)+'Z" fill="url(#'+id+'a)"/><path d="'+c+'" fill="none" stroke="'+C.line+'" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>'});
  if(fc.length){const u=k=>fc.map(p=>[X(p[0]),Y(p[1]+p[k])]),w=k=>fc.map(p=>[X(p[0]),Y(p[1]-p[k])]);
    s+='<path d="'+ribbon(u(2),w(2))+'" fill="'+C.line+'" opacity=".15"/>'+(fc.every(p=>p[3]!=null)?'<path d="'+ribbon(u(3),w(3))+'" fill="'+C.line+'" opacity=".2"/>':'')+'<path class="fx-go" pathLength="100" d="'+curve(fc.map(xy))+'" fill="none" stroke="'+C.line+'" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1.4 2.2"/>';
    if(o.warn){const a=X(o.warn.at),b=Y(o.warn.value),e=a>W-74?'end':a<L+60?'start':'middle';s+='<line x1="'+F1(a)+'" x2="'+F1(a)+'" y1="'+F1(b)+'" y2="'+(Hh-B)+'" stroke="'+C.bad+'" stroke-width="1.4" stroke-dasharray="3 3"/><circle cx="'+F1(a)+'" cy="'+F1(b)+'" r="9" fill="'+C.bad+'" opacity=".18"/><circle cx="'+F1(a)+'" cy="'+F1(b)+'" r="5" fill="'+C.bad+'" stroke="#fff" stroke-width="2"/><text x="'+F1(e==='end'?a+4:a)+'" y="'+F1(o.warn.side==='below'?Math.min(b+22,Hh-B-4):Math.max(b-13,12))+'" text-anchor="'+e+'" font-size="12" font-weight="700" fill="'+C.late+'">'+esc(n1(o.warn.value)+'°F by '+hr(o.warn.at))+'</text>'}
    s+='<line x1="'+F1(X(now))+'" x2="'+F1(X(now))+'" y1="'+T+'" y2="'+(Hh-B)+'" stroke="'+C.navy+'" stroke-width="1.4"/><circle cx="'+F1(X(now))+'" cy="'+F1(Y(o.cur))+'" r="5" fill="'+C.navy+'" stroke="#fff" stroke-width="2"/><text x="'+F1(X(now))+'" y="'+(Hh-6)+'" text-anchor="middle" font-size="12" font-weight="700" fill="'+C.navy+'">Now</text>'}
  s+='<g class="fx-cur" opacity="0"><line y1="'+T+'" y2="'+(Hh-B)+'" stroke="'+C.ink+'"/><circle r="4.5" fill="#fff" stroke="'+C.ink+'" stroke-width="2"/></g>';
  return {svg:s,W,H:Hh,X,Y,x0,x1,L,R,all:past.map(p=>[p[0],p[1]]).concat(fc.slice(1)),unit:'°F'};
}
/* One or two readings that share a unit. Names sit at the line ends. */
const SC=['var(--c1)','var(--c2)'];
function lines(o){
  const S=o.series.filter(s=>s.p.length>1);if(!S.length)return null;const W=o.W||340,Hh=o.H||130,L=34,R=12,T=10,B=22,all=S.flatMap(s=>s.p),x0=Math.min(...all.map(p=>p[0])),x1=Math.max(...all.map(p=>p[0]));
  let lo=Math.min(...all.map(p=>p[1])),hi=Math.max(...all.map(p=>p[1]));if(o.unit==='%'){lo=0;hi=100}else if(o.unit==='on'){lo=-.1;hi=1.15}else{const p=Math.max((hi-lo)*.15,o.unit==='in.'?.05:.8);lo-=p;hi+=p}
  const X=t=>L+(W-L-R)*(t-x0)/((x1-x0)||1),Y=v=>T+(Hh-T-B)*(1-(v-lo)/(hi-lo)),d=hi-lo<1?2:hi-lo<12?1:0;let s='';
  (o.unit==='on'?[0,1]:[0,1,2].map(i=>lo+(hi-lo)*i/2)).forEach(v=>{s+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+F1(Y(v))+'" y2="'+F1(Y(v))+'" stroke="'+C.grid+'"/><text x="'+(L-6)+'" y="'+F1(Y(v)+4)+'" text-anchor="end" font-size="12" fill="'+C.dim+'">'+(o.unit==='on'?(v?'On':'Off'):v.toFixed(d))+'</text>'});
  for(let i=0;i<3;i++){const t=x0+(x1-x0)*i/2;s+='<text x="'+F1(X(t))+'" y="'+(Hh-5)+'" text-anchor="'+['start','middle','end'][i]+'" font-size="12" fill="'+C.dim+'">'+esc(i===2&&Date.now()-t<H?'Now':near(t))+'</text>'}
  S.forEach((q,i)=>split(q.p).forEach(g=>{const P=thin(g,o.unit==='on'?400:110).map(p=>[X(p[0]),Y(p[1])]);s+=o.unit==='on'?'<path d="'+P.map((p,k)=>(k?'H'+F1(p[0])+'V'+F1(p[1]):'M'+F1(p[0])+' '+F1(p[1]))).join('')+'" fill="none" stroke="'+SC[i]+'" stroke-width="2.2"/>':(i===0&&S.length===1?'<path d="'+curve(P)+'L'+F1(P[P.length-1][0])+' '+(Hh-B)+'L'+F1(P[0][0])+' '+(Hh-B)+'Z" fill="'+SC[0]+'" opacity=".09"/>':'')+'<path d="'+curve(P)+'" fill="none" stroke="'+SC[i]+'" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>'}));
  s+='<g class="fx-cur" opacity="0"><line y1="'+T+'" y2="'+(Hh-B)+'" stroke="'+C.ink+'"/><circle r="4.5" fill="#fff" stroke="'+C.ink+'" stroke-width="2"/></g>';
  return {svg:s,W,H:Hh,X,Y,x0,x1,L,R,all:S[0].p,more:S.slice(1),names:S.map(q=>q.name),unit:o.unit==='on'?'':o.unit,on:o.unit==='on'};
}
/* Put a drawing in its box, redraw it when the box changes width, read it out under a finger. */
const ro=window.ResizeObserver?new ResizeObserver(L=>L.forEach(e=>{const b=e.target,w=Math.round(b.clientWidth);if(w&&b._w!==w&&b._mk)paint(b)})):null;
function paint(b){
  const w=Math.round(b.clientWidth)||340,d=b._mk(w);b._w=w;if(!d){b.innerHTML='<div class="fx-none">No readings in this window yet.</div>';return}
  b.innerHTML='<svg viewBox="0 0 '+d.W+' '+d.H+'" width="100%" height="'+d.H+'" role="img" aria-label="'+esc(b.dataset.name||'Trend')+'">'+d.svg+'</svg><div class="fx-tip"></div>';
  const svg=b.firstChild,tip=b.lastChild,g=svg.querySelector('.fx-cur');
  const at=(P,t)=>P.reduce((m,p)=>Math.abs(p[0]-t)<Math.abs(m[0]-t)?p:m,P[0]);
  svg.onpointermove=svg.onpointerdown=ev=>{const px=(ev.clientX-svg.getBoundingClientRect().left)*d.W/(svg.clientWidth||d.W),t=d.x0+(d.x1-d.x0)*(px-d.L)/(d.W-d.L-d.R),p=at(d.all,t),f=v=>d.on?(v>=.5?'On':'Off'):n1(v)+(d.unit==='%'?'%':d.unit?' '+d.unit:'').replace(' °','°');
    g.setAttribute('opacity',1);const l=g.firstChild,c=g.lastChild;l.setAttribute('x1',d.X(p[0]));l.setAttribute('x2',d.X(p[0]));c.setAttribute('cx',d.X(p[0]));c.setAttribute('cy',d.Y(p[1]));
    tip.innerHTML='<b>'+esc((d.names&&d.names.length>1?d.names[0]+' ':'')+f(p[1]))+'</b>'+(p[2]?' give or take '+n1(p[2]):'')+(d.more||[]).map((m,i)=>' · <b>'+esc(d.names[i+1]+' '+f(at(m.p,p[0])[1]))+'</b>').join('')+'<span>'+esc(hm(p[0]))+'</span>';tip.style.display='block'};
  svg.onpointerleave=()=>{tip.style.display='none';g.setAttribute('opacity',0)};
}
function draw(id,mk){const b=typeof id==='string'?$(id):id;if(!b)return;b._mk=mk;paint(b);if(ro)ro.observe(b)}
/* Ten dots: how many of ten past tests like this went past the limit. */
function odds(c){if(c==null)return '';const n=Math.max(1,Math.min(10,Math.round(c*10))),top=c>=.95;return '<div class="fx-odds"><span class="d" aria-hidden="true">'+Array.from({length:10},(_,i)=>'<i class="'+(i<n?'on':'')+'"></i>').join('')+'</span><span><b>'+(top?'Better than 9 in 10':n+' in 10')+'</b> chance, from past tests</span></div>'}
/* Three bars: how sure. */
const SURE={high:['High',3],medium:['Medium',2],low:['Low',1]};
const sure=s=>{const x=SURE[s]||SURE.medium;return '<span class="fx-sure s'+x[1]+'"><i></i><i></i><i></i></span>'};
window.IQX={C,SC,fan,lines,draw,odds,sure,SURE,curve,n1,hr,hm,near,J};

/* ---------- Forecast ---------- */
let T=null,OPEN={};
const KIND=[['box','Coolers and freezers'],['water','Hot and chilled water'],['room','Rooms'],['ahu','Air handlers']],grp=p=>({tank:'water',chw:'water',hw:'water'})[p.kind]||p.kind;
const full=p=>{const n=p.name.replace(/ space \/ return$/,'');return n.toLowerCase().startsWith(p.tag.toLowerCase())||p.tag==='Plant'?n:p.tag+' '+n};
/* What color a forecast value gets: past the limit for sure, past it, close enough that the band crosses, or fine. */
const tone=(p,v,b)=>p.top==null&&p.bot==null?'n':(p.top!=null&&v-b>p.top)||(p.bot!=null&&v+b<p.bot)?'bad':(p.top!=null&&v>p.top)||(p.bot!=null&&v<p.bot)?'hot':(p.top!=null&&v+b>p.top)||(p.bot!=null&&v-b<p.bot)?'may':'ok';
const state=p=>p.out?'out':p.warn?p.warn.likely?'bad':'hot':p.top==null&&p.bot==null?'n':p.points.some(x=>tone(p,x[1],x[2])==='may')?'may':'ok';
const body=()=>$('smBody'),when=w=>near(w.at);
async function load(){try{T=await api('/plant/forecast');drawFc()}catch(e){const b=body();if(b)b.innerHTML='<div class="panel">'+esc(e.message)+'</div>'}}
/* Outside air for the same 12 hours, drawn across the top. */
function sky(W){
  const P=T.sky,Hh=92,x0=T.now,x1=T.now+12*H,v=P.map(p=>p[1]),lo=Math.min(...v)-3,hi=Math.max(...v)+3,X=t=>2+(W-4)*Math.min(1,Math.max(0,(t-x0)/(x1-x0))),Y=t=>30+(Hh-36)*(1-(t-lo)/(hi-lo)),end=P.findIndex(p=>p[0]>=x1),cut=end>0?P.slice(0,end).concat([[x1,P[end-1][1]+(P[end][1]-P[end-1][1])*(x1-P[end-1][0])/(P[end][0]-P[end-1][0])]]):P,q=cut.map(p=>[X(p[0]),Y(p[1])]),c=curve(q);
  const fz=lo<32&&hi>32?'<line x1="0" x2="'+W+'" y1="'+F1(Y(32))+'" y2="'+F1(Y(32))+'" stroke="var(--night-mid)" stroke-dasharray="4 4" opacity=".7"/><text x="8" y="'+F1(Y(32)-5)+'" font-size="12" fill="var(--night-mid)">Freezing</text>':'';
  const step=W<520?3:2,lab=cut.filter((p,i)=>i%step===0&&p[0]<x1-H/2||p[0]===x1).map((p,i,a)=>'<text x="'+F1(X(p[0]))+'" y="'+F1(Y(p[1])-9)+'" text-anchor="'+(i===0?'start':i===a.length-1?'end':'middle')+'" font-size="13.5" font-weight="700" fill="#fff">'+Math.round(p[1])+'°</text>').join('');
  return {W,H:Hh,svg:'<defs><linearGradient id="fxsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--chwr)" stop-opacity=".5"/><stop offset="1" stop-color="var(--chwr)" stop-opacity="0"/></linearGradient></defs><path d="'+c+'L'+F1(q[q.length-1][0])+' '+Hh+'L'+F1(q[0][0])+' '+Hh+'Z" fill="url(#fxsky)"/><path d="'+c+'" fill="none" stroke="var(--chwr)" stroke-width="2.4" stroke-linecap="round"/>'+fz+lab};
}
/* When the line is past its limit, as parts of the 12 hours. */
function spans(p){
  const L=[[T.now,p.now]].concat(p.points),f=x=>p.top!=null&&x>p.top?1:p.bot!=null&&x<p.bot?-1:0,out=[];
  for(let i=0;i<L.length-1;i++){const [a,va]=L[i],[b,vb]=L[i+1],l=f(vb)>0||f(va)>0?p.top:p.bot,A=f(va),B=f(vb);if(!A&&!B)continue;const k=vb===va?0:(l-va)/(vb-va),m=a+(b-a)*k;const s=A?a:m,e=B?b:m,z=out[out.length-1];if(z&&s-z[1]<60000)z[1]=e;else out.push([s,e])}
  return out.map(([a,b])=>[(a-T.now)/(12*H)*100,(b-a)/(12*H)*100]);
}
const lane=p=>'<button class="fx-lane '+(p.warn.likely?'bad':'hot')+'" onclick="fxOpen('+J(p.key)+')"><span class="t"><b data-noi18n>'+esc(full(p))+'</b><em>'+esc(n1(p.now)+'°F now, '+n1(p.warn.value)+'°F by '+when(p.warn))+'</em></span><span class="b">'+spans(p).map(([x,w])=>'<i style="left:'+x.toFixed(1)+'%;width:'+Math.max(w,2).toFixed(1)+'%"></i>').join('')+'</span></button>';
const ev=e=>{const a=Math.max(0,(e.start-T.now)/(12*H)*100),b=Math.min(100,(e.end-T.now)/(12*H)*100);return '<button class="fx-lane ev" onclick="goScreen(\'autopilot\');apOpen('+e.id+')"><span class="t"><b data-noi18n>'+esc(e.title)+'</b><em>'+esc(e.start<=T.now?'On now, ends '+hm(e.end):'Starts '+hm(e.start))+'</em></span><span class="b"><i style="left:'+a.toFixed(1)+'%;width:'+Math.max(b-a,2).toFixed(1)+'%"></i></span></button>'};
function row(p){
  const s=state(p);return '<button class="fx-row" onclick="fxOpen('+J(p.key)+')"><span class="nm"><b data-noi18n>'+esc(full(p))+'</b>'+(p.out?'<em class="out">Out of range now</em>':p.warn?'<em class="'+(p.warn.likely?'out':'may')+'">'+(p.warn.likely?'Likely ':'Could go ')+esc(p.warn.side+' '+p.warn.name)+'</em>':'')+'</span>'+
    '<span class="cs"><i class="now '+(p.out?'bad':'')+'">'+n1(p.now)+'</i>'+p.points.map(x=>'<i class="'+tone(p,x[1],x[2])+'" title="'+esc(hm(x[0])+': '+n1(x[1])+'°F, give or take '+n1(x[2]))+'">'+n1(x[1])+'</i>').join('')+'</span></button>';
}
const FAM={rooms:'Rooms',coolers:'Coolers and freezers',water:'Hot and chilled water'};
function drawFc(){
  const b=body();if(!b||PLVIEW!=='forecast')return;const P=T.points,ok=P.filter(p=>p.state==='ok'),by=k=>ok.filter(p=>state(p)===k),out=by('out'),lk=by('bad'),hot=by('hot'),free=by('n'),fine=by('ok').concat(by('may')),lr=P.filter(p=>p.state==='learning'),old=P.filter(p=>p.state==='stale');
  const W=lk.concat(hot).sort((a,c)=>(c.warn.likely?1:0)-(a.warn.likely?1:0)||a.warn.at-c.warn.at);
  if(!ok.length){b.innerHTML='<div class="fx-hero idle"><div class="k">Next 12 hours</div><h2>'+(lr.length?'Still learning how the building behaves':'Nothing to forecast yet')+'</h2><p>It needs 5 days of readings, with the outside air sensor working. It starts by itself when it has them.</p>'+(lr.length?'<div class="fx-learn">'+lr.slice(0,12).map(p=>'<div><span data-noi18n>'+esc(full(p))+'</span><i><u style="width:'+Math.min(100,Math.round(100*p.hours/p.need))+'%"></u></i></div>').join('')+'</div>':'')+'</div>';return}
  const head=lk.length?(lk.length===1?esc(full(lk[0]))+' is likely to leave its range':lk.length+' readings are likely to leave their range'):hot.length?(hot.length===1?esc(full(hot[0]))+' could leave its range':hot.length+' readings could leave their range'):out.length?'Nothing new is headed out of range':'Everything stays in range';
  const axis=[0,3,6,9,12].map(h=>'<span>'+(h?esc(hr(T.now+h*H)):'Now')+'</span>').join('');
  let h='<div class="fx-hero '+(lk.length?'red':hot.length?'yellow':'green')+'"><div class="fx-h1"><div class="k">Next 12 hours</div><h2>'+head+'</h2><div class="fx-dots" role="img" aria-label="'+ok.length+' readings watched">'+[[out.concat(lk),'bad'],[hot,'hot'],[fine,'ok'],[free,'n']].map(([L,c])=>L.map(()=>'<i class="'+c+'"></i>').join('')).join('')+'</div>'+
    '<ul class="fx-key">'+[[out.length,'bad',out.length===1?'is out now':'are out now'],[lk.length,'bad','likely to go out'],[hot.length,'hot','could go out'],[fine.length,'ok','in range'],[free.length,'n','with no limit set']].filter(x=>x[0]).map(x=>'<li class="'+x[1]+'"><b>'+x[0]+'</b> '+x[2]+'</li>').join('')+'</ul></div>'+
    '<div class="fx-h2">'+(T.sky.length?'<div class="fx-sl">Outside air, weather service forecast</div><div id="fxSky" class="fx-sky"></div>':'<div class="fx-sl">The weather forecast is not available right now</div>')+'<div class="fx-ax">'+axis+'</div>'+W.slice(0,4).map(lane).join('')+T.events.map(ev).join('')+(W.length>4?'<div class="fx-sl">and '+(W.length-4)+' more below</div>':'')+'</div></div>';
  if(W.length)h+='<h3 class="fx-t">Headed out of range</h3><div class="fx-cards">'+W.slice(0,6).map((p,i)=>'<section class="fx-card '+(p.warn.likely?'bad':'hot')+'"><div class="hd"><div><b data-noi18n>'+esc(full(p))+'</b><small>'+(p.warn.likely?'Likely ':'Could go ')+esc(p.warn.side+' '+p.warn.name+' by '+when(p.warn))+'</small></div><div class="v"><b>'+n1(p.now)+'°F</b><small>now</small></div></div><div class="fx-ch" id="fxC'+i+'" data-name="'+esc(full(p))+' forecast"></div><div class="ft">'+odds(p.warn.chance)+'<button onclick="fxOpen('+J(p.key)+')">How it was worked out</button></div></section>').join('')+'</div>'+
    (lk.length?'<div class="fx-go2"><span>'+(lk.length===1?'The likely one is':'The likely ones are')+' also in Suggestions, with what to check.</span><button class="btn-2" onclick="fxGo(\'advisor\')">See suggestions</button></div>':'');
  const hrs=ok[0].points.map(x=>x[0]);
  h+='<h3 class="fx-t">Hour by hour</h3><div class="fx-lg"><span class="ok">In range</span><span class="may">Close to the limit</span><span class="hot">Could go out</span><span class="bad">Likely out</span><span class="n">No limit set</span></div><div class="fx-board">'+KIND.map(([k,n])=>{const L=ok.filter(p=>grp(p)===k);if(!L.length)return '';const bad=L.filter(p=>p.out||p.warn).length,o=OPEN[k]!=null?OPEN[k]:bad>0||innerWidth>=980,rk={out:0,bad:1,hot:2,may:3};
    return '<details class="panel" '+(o?'open':'')+' ontoggle="fxFold(\''+k+'\',this.open)"><summary><b>'+n+'</b><span>'+(bad?bad+' of '+L.length+' to watch':k==='ahu'?L.length+' followed, no limit set':'All '+L.length+' in range')+'</span></summary><div class="fx-hd"><span class="cs"><i>Now</i>'+hrs.map(t=>'<i>'+esc(hr(t).replace(/\s/,' '))+'</i>').join('')+'</span></div>'+L.slice().sort((a,c)=>(rk[state(a)]==null?4:rk[state(a)])-(rk[state(c)]==null?4:rk[state(c)])).map(row).join('')+'</details>'}).join('')+'</div>';
  const R=T.record,mx=Math.max(...R.families.map(f=>Math.max(f.miss,f.base)),.1);
  h+='<section class="panel fx-rec"><div><h3>How close it gets</h3><p>'+(R.live?'Since '+esc(new Date(R.live.since).toLocaleDateString(LG(),{month:'long',day:'numeric'}))+', <b>'+R.live.inside+'%</b> of '+R.live.n.toLocaleString()+' real forecasts landed inside the shaded band. It is built to hold 80%.':'Measured on past readings the forecast had not seen. From now on every forecast is also checked against what really happened.')+'</p></div><div class="fx-bars"><small>Average miss 6 hours ahead</small>'+R.families.map(f=>'<div><b>'+FAM[f.key]+'</b><span class="b"><i style="width:'+(f.miss/mx*100).toFixed(0)+'%"></i></span><em>'+f.miss.toFixed(1)+'°F</em><span class="b g"><i style="width:'+(f.base/mx*100).toFixed(0)+'%"></i></span><em class="g">'+f.base.toFixed(1)+'°F</em></div>').join('')+'<ul><li>This forecast</li><li class="g">Guessing that nothing changes</li></ul></div></section>';
  if(lr.length||old.length)h+='<details class="fx-more"><summary>'+esc([lr.length?lr.length+' still learning':'',old.length?old.length+' not reporting':''].filter(Boolean).join(', '))+'</summary>'+(lr.length?'<p>Still learning, 5 days of readings needed: <span data-noi18n>'+esc(lr.map(p=>p.tag).join(', '))+'</span>.</p>':'')+(old.length?'<p>Not reporting: <span data-noi18n>'+esc(old.map(p=>p.tag).join(', '))+'</span>.</p>':'')+'</details>';
  b.innerHTML=h;
  if(T.sky.length)draw('fxSky',w=>Object.assign(sky(w),{x0:0,x1:1,L:0,R:0,all:[[0,0]],X:x=>x,Y:y=>y}));const sk=$('fxSky');if(sk){const s=sk.querySelector('svg');if(s)s.onpointermove=s.onpointerdown=null}
  const mk=(p,past,Hh)=>w=>fan({W:w,H:Hh||190,now:T.now,cur:p.now,past,fc:p.points,top:p.top,bot:p.bot,warn:p.warn});
  W.slice(0,6).forEach((p,i)=>draw('fxC'+i,mk(p,[])));
  if(W.length)api('/plant/trend?hours=12&keys='+encodeURIComponent(W.slice(0,6).map(p=>p.key).join(','))).then(r=>W.slice(0,6).forEach((p,i)=>draw('fxC'+i,mk(p,(r.series||{})[p.key]||[])))).catch(()=>{});
}
window.fxFold=(k,o)=>{OPEN[k]=o};
window.fxGo=v=>{PLVIEW=v;plBuilt='';drawPlant();window.scrollTo(0,0)};
const HOW={same:'This one tends to stay where it is, and that guess did best in testing.',usual:'This one repeats itself. What it did at the same hour yesterday did best in testing.',fit:'Worked out from where it is heading, the time of day, yesterday and outside air.'};
window.fxOpen=async key=>{
  const p=T.points.find(x=>x.key===key);if(!p)return;const w=p.warn,e=p.points[3];
  sheet(full(p),'Last 12 hours and the next 12','<div class="fx-sh"><div class="fx-ch" id="fxBig" data-name="'+esc(full(p))+' forecast"></div><p class="fx-say">'+(p.out?'It is out of range now.':w?(w.likely?'Likely ':'Could go ')+esc(w.side+' '+w.name+' by '+when(w))+'.':'In 6 hours: '+n1(e[1])+'°F, give or take '+n1(e[2])+'.')+'</p>'+(w?odds(w.chance):'')+
    '<div class="fx-facts"><div><small>Average miss at 6 hours</small><b>'+n1(p.miss)+'°F</b></div><div><small>If nothing changed</small><b>'+n1(p.base)+'°F</b></div><div><small>Past tests</small><b>'+p.tests+'</b></div></div><p class="fx-how">'+HOW[p.method]+' The wide band held 8 of 10 past tests and the dark band held half of them.'+(p.top==null&&p.bot==null?' This reading has no limit set, so it is only followed.':'')+'</p></div>');
  const mk=past=>x=>fan({W:x,H:250,now:T.now,cur:p.now,past,fc:p.points,top:p.top,bot:p.bot,warn:w});draw('fxBig',mk([]));
  try{const r=await api('/plant/trend?hours=12&keys='+encodeURIComponent(p.key));draw('fxBig',mk((r.series||{})[p.key]||[]))}catch(x){/* the forecast stands without it */}
};
window.FCUI={load,get:()=>T,set:x=>{T=x},fetch:async()=>T=await api('/plant/forecast')};
})();
