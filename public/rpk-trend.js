/* Commons Raypak trend log (12/12).
   A full screen for looking back through the Commons Raypak's history:
   - ranges from 4 hours to 30 days, and the step between readings
     (5 min, 15 min, 1 hr, 4 hr, 1 day) picked separately
   - Older / Newer pages back through everything kept (90 days)
   - two charts sharing one time axis: temperatures, and firing rate with
     boiler flow; times the boiler showed an error are shaded red
   - tap or drag on a chart to read every value at that time; tap a row in
     the table to jump the charts to it
   - a table of the readings at the chosen step, and a CSV download
   Live data comes from /api/plant/trend (blr.commons.* keys, written by
   bas.js from devices 202001 / 201110, plus any controller trend logs the
   scanner's "trends" mode sent). Demo mode makes up a believable history. */
const RT_RANGES=[[4,'4 hr'],[12,'12 hr'],[24,'24 hr'],[72,'3 days'],[168,'7 days'],[336,'14 days'],[720,'30 days']];
const RT_STEPS=[[300,'5 min'],[900,'15 min'],[3600,'1 hr'],[14400,'4 hr'],[86400,'1 day']];
const RT_DEF={4:300,12:900,24:900,72:3600,168:3600,336:14400,720:14400};
const RT_KEEP_DAYS=90;
// key, label, colour, unit, chart (t = temps, f = firing/flow, null = table only)
const RT_S=[
  ['sys_supply','System supply','#e2603a','°F','t'],
  ['sys_sp','Target','#8e98a3','°F','t'],
  ['bldg_supply','To building','#d4a017','°F','t'],
  ['bldg_return','From building','#3d8fd6','°F','t'],
  ['blr_hws','Boiler outlet','#a3372a','°F','t'],
  ['blr_hwr','Boiler inlet','#6d5bd0','°F','t'],
  ['fire','Firing','#e2603a','%','f'],
  ['flow','Boiler flow','#1f8a70','gpm','f'],
  ['pump','Boiler pump','#5d6b7d','','x'],
  ['err','Error code','#c0392b','','x']
];
let RT={range:24,step:900,end:null,on:new Set(['sys_supply','sys_sp','bldg_return','blr_hws','fire','flow']),data:null,sel:null,rows:300,timer:null,busy:0};
(function(){const s=document.createElement('style');s.textContent=
  '.rtbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px}.rtbar .lb{font-size:12px;font-weight:700;color:var(--dim);min-width:58px}'+
  '.rtseg{display:flex;flex-wrap:wrap;gap:6px;flex:1}'+
  '.rtseg button{border:1.5px solid var(--edge);border-radius:10px;background:var(--panel);min-height:34px;padding:0 11px;font-weight:700;font-size:12.5px;color:var(--mid);cursor:pointer}'+
  '.rtseg button.on{background:var(--ice);border-color:var(--ice);color:#fff}.rtseg button:disabled{opacity:.35;cursor:default}'+
  '.rtnav{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 10px}.rtnav .w{font-weight:700;font-size:13.5px;text-align:center;flex:1}'+
  '.rtnav button{min-height:36px;padding:0 12px;border-radius:10px;border:1.5px solid var(--edge);background:var(--panel);font-weight:700;color:var(--text);cursor:pointer}.rtnav button:disabled{opacity:.35;cursor:default}'+
  '.rtchips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 4px}.rtchips button{display:inline-flex;align-items:center;gap:6px;border:1.5px solid var(--edge);background:var(--panel);border-radius:999px;padding:4px 10px;font-size:12.5px;font-weight:700;color:var(--dim);cursor:pointer}'+
  '.rtchips button i{width:10px;height:10px;border-radius:50%;background:var(--edge)}.rtchips button.on{color:var(--text);border-color:var(--mid)}'+
  '.rtch{position:relative;height:210px;touch-action:pan-y;user-select:none;-webkit-user-select:none}.rtch.f{height:150px}.rtch svg{position:absolute;inset:0;width:100%;height:100%}'+
  '.rtread{background:#0f2240;color:#fff;border-radius:10px;padding:7px 11px;font-size:12.5px;line-height:1.5;margin:6px 0 8px;min-height:40px}.rtread .t{font-weight:800}.rtread span{display:inline-block;margin-right:12px;white-space:nowrap}.rtread i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:-1px}'+
  '.rtread.dimr{background:var(--panel);color:var(--dim);border:1px dashed var(--edge)}'+
  '.rttbl{overflow:auto;max-height:420px;border:1px solid var(--edge);border-radius:10px;-webkit-overflow-scrolling:touch}'+
  '.rttbl table{border-collapse:collapse;font-size:12.5px;min-width:100%}.rttbl th,.rttbl td{padding:6px 8px;text-align:right;white-space:nowrap;border-bottom:1px solid var(--edge);font-variant-numeric:tabular-nums}'+
  '.rttbl th{position:sticky;top:0;background:var(--panel);z-index:1;font-size:11.5px;color:var(--dim)}.rttbl th:first-child,.rttbl td:first-child{text-align:left;position:sticky;left:0;background:var(--panel)}.rttbl th:first-child{z-index:2}'+
  '.rttbl tr{cursor:pointer}.rttbl tr.sel td{background:#E8F1FB}.rttbl td.bad{color:var(--rose);font-weight:800}.rttbl td.no{color:var(--dim)}'+
  '.rtsub{font-size:12px;color:var(--dim);margin:2px 0 6px}';
  document.head.appendChild(s)})();

function rtOpen(){
  if(typeof sheet!=='function')return;
  RT.end=null;RT.sel=null;RT.rows=300;
  if(!RT_STEPS.some(([s])=>s===RT.step&&rtStepOk(s)))RT.step=RT_DEF[RT.range];
  sheet('Commons Raypak · trend log','Mech 101 · BAS 202001 / 201110',
    '<div class="panel"><div class="rtbar"><span class="lb">Show</span><span class="rtseg" id="rtRange"></span></div>'+
    '<div class="rtbar"><span class="lb">Every</span><span class="rtseg" id="rtStep"></span></div>'+
    '<div class="rtnav"><button id="rtOlder" onclick="rtPage(-1)">‹ Older</button><div class="w" id="rtWin"></div><button id="rtNewer" onclick="rtPage(1)">Newer ›</button></div>'+
    '<div class="rtsub" id="rtSrc"></div></div>'+
    '<div class="panel"><div class="eyebrow">Readings at a time</div><div class="rtread dimr" id="rtRead">Tap or drag on a chart to read the values at that time.</div>'+
    '<div class="eyebrow" style="margin-top:6px">Temperatures (°F)</div><div class="rtch" id="rtBoxT"><svg id="rtT"></svg></div><div class="rtchips" id="rtChipsT"></div><div class="plstats" id="rtStT"></div>'+
    '<div class="eyebrow" style="margin-top:10px">Firing (%) and boiler flow (gpm)</div><div class="rtch f" id="rtBoxF"><svg id="rtF"></svg></div><div class="rtchips" id="rtChipsF"></div><div class="plstats" id="rtStF"></div>'+
    '<div class="rtsub"><span style="display:inline-block;width:12px;height:10px;background:rgba(192,57,43,.18);border:1px solid rgba(192,57,43,.5);vertical-align:-1px;margin-right:5px"></span>Shaded red: the boiler reported an error code.</div></div>'+
    '<div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px"><div class="eyebrow" style="margin:0">Readings table</div><button class="btn-2" onclick="rtCsv()">Download CSV</button></div>'+
    '<div class="rtsub">Newest first. Each row is the start of its step. Temperatures and flow are averages over each step; pump and error show the highest value in the step. Tap a row to mark it on the charts.</div><div class="rttbl" id="rtTbl"></div><div id="rtMore"></div></div>');
  rtControls();rtLoad();
  clearInterval(RT.timer);
  RT.timer=setInterval(()=>{if(!$('rtT')){clearInterval(RT.timer);return}if(RT.end==null&&!RT.busy)rtLoad(true)},PLMODE==='demo'?30000:120000);
  window.removeEventListener('resize',rtResize);window.addEventListener('resize',rtResize);
}
let RT_RZ=0;function rtResize(){clearTimeout(RT_RZ);RT_RZ=setTimeout(()=>{if($('rtT')&&RT.data)rtDraw()},150)}
function rtStepOk(s){const n=RT.range*3600/s;return n>=4&&n<=2000}
function rtControls(){
  $('rtRange').innerHTML=RT_RANGES.map(([h,l])=>'<button class="'+(h===RT.range?'on':'')+'" onclick="rtSetRange('+h+')">'+l+'</button>').join('');
  $('rtStep').innerHTML=RT_STEPS.map(([s,l])=>'<button class="'+(s===RT.step?'on':'')+'"'+(rtStepOk(s)?'':' disabled')+' onclick="rtSetStep('+s+')">'+l+'</button>').join('');
  const chips=c=>RT_S.filter(x=>x[4]===c).map(([k,n,col])=>'<button class="'+(RT.on.has(k)?'on':'')+'" onclick="rtToggle(\''+k+'\')"><i style="background:'+(RT.on.has(k)?col:'var(--edge)')+'"></i>'+esc(n)+'</button>').join('');
  $('rtChipsT').innerHTML=chips('t');$('rtChipsF').innerHTML=chips('f');
  const end=rtEnd(),start=end-RT.range*3600e3,oldest=Date.now()-RT_KEEP_DAYS*864e5;
  const f=t=>new Date(t).toLocaleDateString([],{month:'short',day:'numeric'})+' '+new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  $('rtWin').textContent=f(start)+' to '+(RT.end==null?'now':f(end));
  $('rtOlder').disabled=start<=oldest+60e3;
  $('rtNewer').disabled=RT.end==null;
}
function rtEnd(){return RT.end==null?Date.now():RT.end}
function rtSetRange(h){
  // keep the end of the window where it is; pick the step that suits the new range
  RT.range=h;RT.step=RT_DEF[h];
  RT.sel=null;RT.rows=300;rtControls();rtLoad();
}
function rtSetStep(s){if(!rtStepOk(s))return;RT.step=s;RT.sel=null;RT.rows=300;rtControls();rtLoad()}
function rtToggle(k){RT.on.has(k)?RT.on.delete(k):RT.on.add(k);rtControls();if(RT.data)rtDraw()}
function rtPage(dir){
  const w=RT.range*3600e3,oldest=Date.now()-RT_KEEP_DAYS*864e5;let e=rtEnd()+dir*w;
  if(e>=Date.now()-60e3)e=null;else if(e-w<oldest)e=oldest+w;
  RT.end=e;RT.sel=null;RT.rows=300;rtControls();rtLoad();
}

/* ---------- data ---------- */
async function rtLoad(quiet){
  const end=rtEnd(),H=RT.range,step=RT.step,my=++RT.busy;
  if(!quiet&&$('rtT')){$('rtT').innerHTML='<text x="20" y="40" fill="var(--dim)" font-size="14">Loading…</text>';$('rtF').innerHTML=''}
  let series={},src='';
  if(PLMODE==='demo'){series=rtDemo(end-H*3600e3,end,step);src='Simulated history (demo mode).'}
  else{
    const keys=RT_S.map(([k])=>'blr.commons.'+k);
    try{
      const tz=-new Date().getTimezoneOffset();
      const r=await api('/plant/trend?hours='+H+'&end='+Math.round(end)+'&bucket='+step+'&tz='+tz+'&keys='+keys.join(',')+'&max=blr.commons.err,blr.commons.pump');
      RT_S.forEach(([k])=>series[k]=((r.series||{})['blr.commons.'+k]||[]).filter(p=>p[1]!=null&&!isNaN(p[1])&&(k==='err'||k==='pump'||p[1]>-100)));
      if(r.bucket&&r.bucket!==step)RT.step=r.bucket;
    }catch(e){src='Could not load history: '+e.message}
    if(!src){
      try{const logs=typeof blrTrendLogs==='function'?await blrTrendLogs():[];src=typeof blrSrcText==='function'?blrSrcText({p:'blr.commons.',S:RT_S.map(x=>[x[0]])},logs):''}catch(e){}
    }
  }
  if(my!==RT.busy||!$('rtT'))return;
  RT.busy=0;
  RT.data={series,end,start:end-H*3600e3,step};
  $('rtSrc').textContent=src;
  rtDraw();rtTable();
}
// Demo: a winter day for the Commons loop, outdoor reset around 127°F, the
// boiler cycling, and one short flow error a few days back.
function rtDemo(t0,t1,step){
  const out={};RT_S.forEach(([k])=>out[k]=[]);
  const ms=step*1000;let t=Math.ceil(t0/ms)*ms;
  for(;t<=t1;t+=ms){
    const h=t/3600e3,day=Math.sin(h*2*Math.PI/24-1.2),d=Math.floor(h/24);
    const errOn=Math.floor((Date.now()-t)/3600e3)>=70&&Math.floor((Date.now()-t)/3600e3)<73;
    const sp=127+day*-4+Math.sin(d*1.7)*1.5;
    const fire=errOn?0:Math.max(0,Math.min(100,38-day*25+Math.sin(h*3.1)*18));
    const sup=errOn?sp-30+Math.sin(h)*2:sp+Math.sin(h*1.9)*2.2-(fire<5?3:0);
    const ret=sup-14+Math.sin(h*.8)*2;
    const v={sys_supply:sup,sys_sp:sp,bldg_supply:sup-1.2,bldg_return:ret,blr_hws:errOn?sup+2:sup+10+fire*.08,blr_hwr:errOn?sup+1:ret+1.5,fire,flow:errOn?0:24+Math.sin(h*.4)*1.5,pump:1,err:errOn?59:0};
    for(const k in v)out[k].push([t,Math.round(v[k]*10)/10]);
  }
  return out;
}

/* ---------- charts ---------- */
function rtTicks(x0,x1){
  const span=x1-x0,H=span/3600e3;
  const steps=[3600e3,2*3600e3,3*3600e3,6*3600e3,12*3600e3,864e5,2*864e5,7*864e5];
  const st=steps.find(s=>span/s<=5)||7*864e5,tz=new Date().getTimezoneOffset()*60e3,out=[];
  for(let t=Math.ceil((x0-tz)/st)*st+tz;t<=x1;t+=st)out.push(t);
  const lab=t=>{const d=new Date(t);
    if(H<=24)return d.toLocaleTimeString([],{hour:'numeric'});
    if(st<864e5)return d.toLocaleDateString([],{month:'numeric',day:'numeric'})+' '+d.toLocaleTimeString([],{hour:'numeric'});
    return d.toLocaleDateString([],{weekday:H<=336?'short':undefined,month:'numeric',day:'numeric'})};
  return out.map(t=>[t,lab(t)]);
}
function rtDraw(){
  const D=RT.data;if(!D)return;
  rtChart('t','rtT',D);rtChart('f','rtF',D);
  const st=c=>plStatsHtml(RT_S.filter(x=>x[4]===c&&RT.on.has(x[0])).map(x=>[x[0],x[1]]),D.series);
  $('rtStT').innerHTML=st('t');$('rtStF').innerHTML=st('f');
  rtReadout();
}
function rtChart(c,id,D){
  const svg=$(id);if(!svg)return;
  const S=RT_S.filter(x=>x[4]===c&&RT.on.has(x[0]));
  const W=svg.clientWidth||600,H=svg.clientHeight||(c==='t'?210:150);
  const x0=D.start,x1=D.end,all=S.flatMap(([k])=>D.series[k]||[]);
  const L=38,R=10,T=8,B=24,X=v=>L+(W-L-R)*(v-x0)/((x1-x0)||1);
  let lo,hi;
  if(c==='f'){lo=0;hi=Math.ceil(Math.max(100,...all.map(p=>p[1]))/25)*25}
  else if(all.length){lo=Math.min(...all.map(p=>p[1]));hi=Math.max(...all.map(p=>p[1]));const pad=(hi-lo)*.1||2;lo-=pad;hi+=pad}
  else{lo=0;hi=1}
  const Y=v=>T+(H-T-B)*(1-(v-lo)/((hi-lo)||1));
  let o='';
  // error shading from the error-code buckets
  const err=D.series.err||[],ms=D.step*1000;
  err.forEach(p=>{if(p[1]>=1){const a=Math.max(L,X(p[0])),b=Math.min(W-R,X(p[0]+ms));if(b>a)o+='<rect x="'+a.toFixed(1)+'" y="'+T+'" width="'+(b-a).toFixed(1)+'" height="'+(H-T-B)+'" fill="rgba(192,57,43,.16)"/>'}});
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4;o+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v).toFixed(1)+'" y2="'+Y(v).toFixed(1)+'" stroke="var(--edge)"/><text x="'+(L-5)+'" y="'+(Y(v)+4).toFixed(1)+'" text-anchor="end" font-size="11" fill="var(--dim)">'+v.toFixed(0)+'</text>'}
  rtTicks(x0,x1).forEach(([t,l])=>{const x=X(t);if(x<L+14||x>W-R-14)return;o+='<line x1="'+x.toFixed(1)+'" x2="'+x.toFixed(1)+'" y1="'+T+'" y2="'+(H-B)+'" stroke="var(--edge)" stroke-opacity=".5"/><text x="'+x.toFixed(1)+'" y="'+(H-6)+'" text-anchor="middle" font-size="11" fill="var(--dim)">'+esc(l)+'</text>'});
  if(!all.length){o+='<text x="'+(L+10)+'" y="'+(T+30)+'" fill="var(--dim)" font-size="14">'+(S.length?'No readings in this window.':'Pick a reading above to plot it.')+'</text>'}
  // a gap of more than 2.5 steps (or an hour, whichever is longer) breaks the line
  const gap=Math.max(2.5*ms,3600e3);
  S.forEach(([k,,col])=>{const s=D.series[k]||[];if(!s.length)return;let seg=[];const segs=[];
    s.forEach((p,i)=>{if(i&&p[0]-s[i-1][0]>gap){segs.push(seg);seg=[]}seg.push(p)});segs.push(seg);
    const dash=k==='sys_sp'?' stroke-dasharray="6 4"':'';
    segs.forEach(g=>{if(g.length>1)o+='<polyline fill="none" stroke="'+col+'" stroke-width="2.2" stroke-linejoin="round"'+dash+' points="'+g.map(p=>X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join(' ')+'"/>';else o+='<circle r="2.5" fill="'+col+'" cx="'+X(g[0][0]).toFixed(1)+'" cy="'+Y(g[0][1]).toFixed(1)+'"/>'})});
  // crosshair
  if(RT.sel!=null&&RT.sel>=x0&&RT.sel<=x1){const x=X(RT.sel);
    o+='<line x1="'+x.toFixed(1)+'" x2="'+x.toFixed(1)+'" y1="'+T+'" y2="'+(H-B)+'" stroke="var(--text)" stroke-width="1.3" stroke-dasharray="3 3"/>';
    S.forEach(([k,,col])=>{const p=(D.series[k]||[]).find(q=>q[0]===RT.sel);if(p)o+='<circle r="4.5" cx="'+x.toFixed(1)+'" cy="'+Y(p[1]).toFixed(1)+'" fill="'+col+'" stroke="#fff" stroke-width="2"/>'})}
  o+='<rect class="rthit" x="'+L+'" y="'+T+'" width="'+Math.max(0,W-L-R)+'" height="'+(H-T-B)+'" fill="transparent"/>';
  svg.innerHTML=o;
  const hit=svg.querySelector('.rthit');
  const pick=ev=>{const rc=svg.getBoundingClientRect(),cx=ev.clientX-rc.left,t=x0+(cx-L)/((W-L-R)||1)*(x1-x0);rtSelect(rtNearest(t),false)};
  hit.addEventListener('pointerdown',ev=>{pick(ev);hit.setPointerCapture&&hit.setPointerCapture(ev.pointerId)});
  hit.addEventListener('pointermove',ev=>{if(ev.buttons||ev.pointerType==='mouse')pick(ev)});
}
function rtTimes(){
  const D=RT.data;if(!D)return [];const s=new Set();
  RT_S.forEach(([k])=>(D.series[k]||[]).forEach(p=>s.add(p[0])));
  return [...s].sort((a,b)=>a-b);
}
function rtNearest(t){const ts=rtTimes();if(!ts.length)return null;let b=ts[0];for(const x of ts)if(Math.abs(x-t)<Math.abs(b-t))b=x;return b}
function rtSelect(t,fromTable){
  if(t==null||t===RT.sel)return;RT.sel=t;
  rtChart('t','rtT',RT.data);rtChart('f','rtF',RT.data);rtReadout();
  document.querySelectorAll('#rtTbl tr.sel').forEach(r=>r.classList.remove('sel'));
  const row=document.querySelector('#rtTbl tr[data-t="'+t+'"]');
  if(row){row.classList.add('sel');if(!fromTable){const box=$('rtTbl');const top=row.offsetTop-box.clientHeight/2;box.scrollTo({top:Math.max(0,top)})}}
  if(fromTable){const b=$('rtBoxT');if(b)b.scrollIntoView({behavior:'smooth',block:'center'})}
}
function rtFmt(k,v){
  if(v==null)return '--';
  if(k==='err')return v>=1?String(Math.round(v)):'none';
  if(k==='pump')return v>=0.5?'on':'off';
  const u=(RT_S.find(x=>x[0]===k)||[])[3]||'';
  return (u==='%'?Math.round(v):(+v).toFixed(1))+(u==='°F'?'°':u?' '+u:'');
}
function rtAt(t){const D=RT.data,o={};RT_S.forEach(([k])=>{const p=(D.series[k]||[]).find(q=>q[0]===t);o[k]=p?p[1]:null});return o}
function rtTimeLab(t){
  const a=new Date(t),b=new Date(t+RT.data.step*1000),day=a.toLocaleDateString([],{weekday:'short',month:'numeric',day:'numeric'});
  const tm=d=>d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  if(RT.data.step>=86400)return day;
  return day+' '+tm(a)+(RT.data.step>300?'–'+tm(b):'');
}
// short label for the table's time column
function rtRowLab(t){
  const d=new Date(t),day=(d.getMonth()+1)+'/'+d.getDate();
  if(RT.data.step>=86400)return d.toLocaleDateString([],{weekday:'short'})+' '+day;
  return day+' '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
}
function rtReadout(){
  const el=$('rtRead');if(!el)return;
  if(RT.sel==null||!RT.data){el.className='rtread dimr';el.textContent='Tap or drag on a chart to read the values at that time.';return}
  const v=rtAt(RT.sel);el.className='rtread';
  el.innerHTML='<div class="t">'+esc(rtTimeLab(RT.sel))+'</div>'+RT_S.map(([k,n,col])=>v[k]==null?'':'<span>'+(k==='pump'||k==='err'?'':'<i style="background:'+col+'"></i>')+esc(n)+' <b'+(k==='err'&&v[k]>=1?' style="color:#ff9b8f"':'')+'>'+esc(rtFmt(k,v[k]))+'</b></span>').join('');
}

/* ---------- table and CSV ---------- */
function rtTable(){
  const el=$('rtTbl');if(!el||!RT.data)return;
  const ts=rtTimes().reverse();
  if(!ts.length){el.innerHTML='<div class="dim" style="padding:12px;font-size:13px">No readings in this window.</div>';$('rtMore').innerHTML='';return}
  const shown=ts.slice(0,RT.rows),short={sys_supply:'Supply',sys_sp:'Target',bldg_supply:'To bldg',bldg_return:'From bldg',blr_hws:'Blr out',blr_hwr:'Blr in',fire:'Fire %',flow:'Flow gpm',pump:'Pump',err:'Error'};
  // one lookup per key instead of a search per cell
  const idx={};RT_S.forEach(([k])=>{const m=new Map();(RT.data.series[k]||[]).forEach(p=>m.set(p[0],p[1]));idx[k]=m});
  el.innerHTML='<table><thead><tr><th>Time</th>'+RT_S.map(([k])=>'<th>'+short[k]+'</th>').join('')+'</tr></thead><tbody>'+
    shown.map(t=>'<tr data-t="'+t+'"'+(t===RT.sel?' class="sel"':'')+' onclick="rtSelect('+t+',true)"><td>'+esc(rtRowLab(t))+'</td>'+RT_S.map(([k])=>{const v=idx[k].get(t);
      const cls=v==null?'no':(k==='err'&&v>=1)||(k==='flow'&&v<1)||(k==='pump'&&v<0.5)?'bad':'';
      return '<td'+(cls?' class="'+cls+'"':'')+'>'+esc(rtFmt(k,v==null?null:v).replace(/ (gpm|%)$/,''))+'</td>'}).join('')+'</tr>').join('')+'</tbody></table>';
  $('rtMore').innerHTML=ts.length>RT.rows?'<button class="btn-2 full" style="margin-top:8px" onclick="RT.rows+=300;rtTable()">Show more ('+(ts.length-RT.rows)+' left)</button>':'';
}
function rtCsv(){
  if(!RT.data)return;
  const ts=rtTimes(),idx={};RT_S.forEach(([k])=>{const m=new Map();(RT.data.series[k]||[]).forEach(p=>m.set(p[0],p[1]));idx[k]=m});
  const pad=n=>String(n).padStart(2,'0'),loc=t=>{const d=new Date(t);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())};
  const head=['Time (local)'].concat(RT_S.map(([,n,,u])=>n+(u?' ('+u+')':'')));
  const lines=[head.join(',')].concat(ts.map(t=>[loc(t)].concat(RT_S.map(([k])=>{const v=idx[k].get(t);return v==null?'':v})).join(',')));
  const blob=new Blob([lines.join('\n')+'\n'],{type:'text/csv'}),a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download='commons-raypak-trend-'+loc(RT.data.end).slice(0,10)+'.csv';
  document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000);
  if(typeof toast==='function')toast('CSV saved: '+ts.length+' rows');
}
