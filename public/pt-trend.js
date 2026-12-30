/* Trend any BAS point (12/14).
   Every equipment sheet's "BAS points" list gets a ☆ on each point. A starred
   point gets its own chart under the list: range, yesterday dashed, low /
   avg / high and a tap readout. Points the app uses for a reading trend under
   that reading's key (longest history); every other point trends under
   pt.<dev>.<obj>, which bas.js records for every controller (rpk.* on the
   Commons Raypak). Choices are kept per sheet on this device.
   Also: Plant > Air handlers "Point check", which lists for every AHU which
   readings found a point, which are missing, the deck, damper and valve
   points that went unused, and whether remote damper control can reach it. */
const PTX_COL=['#e2603a','#3d8fd6','#2fa37a','#8a63d2','#a3372a','#e9a23b','#c0399b','#1f8fa3','#5b6b7d','#d2452b'];
let PTX_T={};
function ptxKeyOf(dev,obj){return (dev===202001||dev===201110?'rpk.':'pt.')+dev+'.'+String(obj).replace(/\s+/g,'_')}
function ptxSel(ctx){try{const s=JSON.parse(localStorage.getItem('ciq_ptx_'+ctx)||'[]');return Array.isArray(s)?s:[]}catch(e){return[]}}
function ptxSave(ctx,s){try{localStorage.setItem('ciq_ptx_'+ctx,JSON.stringify(s))}catch(e){}}
function ptxToggle(ctx,k,n,u){const s=ptxSel(ctx),i=s.findIndex(x=>x.k===k);if(i>=0)s.splice(i,1);else s.unshift({k,n,u:u||''});ptxSave(ctx,s);
  document.querySelectorAll('[data-ptx="'+ctx+'"][data-k="'+k+'"]').forEach(b=>{const on=i<0;b.classList.toggle('on',on);b.textContent=on?'★':'☆';b.setAttribute('aria-pressed',on)});
  ptxCharts(ctx,true);if(i<0){const el=$('ptx-'+ctx);if(el)el.scrollIntoView({behavior:'smooth',block:'nearest'})}}
function ptxStar(ctx,k,n,u){const on=ptxSel(ctx).some(x=>x.k===k);
  return '<button class="rpkst'+(on?' on':'')+'" data-ptx="'+esc(ctx)+'" data-k="'+esc(k)+'" aria-pressed="'+on+'" aria-label="Trend '+esc(n)+'" onclick="event.stopPropagation();ptxToggle('+esc(JSON.stringify(ctx)).replace(/"/g,'&quot;')+','+esc(JSON.stringify(k)).replace(/"/g,'&quot;')+','+esc(JSON.stringify(n)).replace(/"/g,'&quot;')+','+esc(JSON.stringify(u||'')).replace(/"/g,'&quot;')+')">'+(on?'★':'☆')+'</button>'}
function ptxBoxHtml(ctx){return '<div class="ptxbox"><div class="plbar" style="justify-content:space-between;display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px"><div class="eyebrow" style="margin:0">Point trends</div>'+plRangeHtml('ptxAll')+'</div><div id="ptx-'+esc(ctx)+'" data-ctx="'+esc(ctx)+'"></div></div>'}
function ptxAll(){document.querySelectorAll('[id^="ptx-"][data-ctx]').forEach(el=>ptxCharts(el.dataset.ctx,true))}
async function ptxCharts(ctx,force){
  const box=$('ptx-'+ctx);if(!box)return;
  if(!force&&Date.now()-(PTX_T[ctx]||0)<120000)return;PTX_T[ctx]=Date.now();
  const S=ptxSel(ctx),sig=S.map(s=>s.k).join('|');
  if(box.dataset.sig!==sig){box.dataset.sig=sig;
    box.innerHTML=S.length?S.map((s,i)=>{const id=ctx.replace(/\W/g,'_')+'-'+s.k.replace(/\W/g,'_');return '<div class="rpkch"><h4><span><i style="display:inline-block;width:12px;height:4px;border-radius:2px;margin-right:6px;vertical-align:middle;background:'+PTX_COL[i%PTX_COL.length]+'"></i>'+esc(s.n)+(s.u?' <span class="dim" style="font-weight:600">('+esc(s.u)+')</span>':'')+'</span>'+
      '<button class="x" aria-label="Remove '+esc(s.n)+'" onclick="ptxToggle('+esc(JSON.stringify(ctx)).replace(/"/g,'&quot;')+','+esc(JSON.stringify(s.k)).replace(/"/g,'&quot;')+')">×</button></h4><div class="plstats" id="pxs-'+id+'"></div><div class="plchart" style="position:relative;height:160px"><svg id="pxv-'+id+'"></svg><div class="rpktip" id="pxt-'+id+'"></div></div></div>'}).join(''):
      '<div class="dim" style="font-size:13px">Tap ☆ on any point above to chart it here.</div>'}
  for(let i=0;i<S.length;i++)await ptxChart(ctx,S[i],PTX_COL[i%PTX_COL.length]);
}
async function ptxChart(ctx,s,col){
  const id=ctx.replace(/\W/g,'_')+'-'+s.k.replace(/\W/g,'_'),svg=$('pxv-'+id);if(!svg)return;
  const isCyc=/cycle/i.test(s.n);
  const TD=await plTrendData([['v',s.k]],null,null);if(!$('pxv-'+id))return;
  const fx=p=>[p[0],isCyc&&p[1]<0?p[1]+65536:p[1]];
  const ser=(TD.series.v||[]).map(fx),pv=TD.prev.map(fx);
  $('pxs-'+id).innerHTML=plStatsHtml([['v','']],{v:ser})+(pv.length>1?' <span class="dim">Dashed: '+esc(TD.prevName.toLowerCase())+'</span>':'');
  const W=svg.clientWidth||560,H=svg.clientHeight||160;
  if(ser.length<2){svg.innerHTML='<text x="14" y="34" fill="var(--dim)" font-size="13">'+(/^(pt|rpk)\./.test(s.k)?'Recording every point started with the 12/14 update; history builds from here.':'No readings in this window yet.')+'</text>';return}
  const x0=Math.min(...ser.map(p=>p[0])),x1=Math.max(...ser.map(p=>p[0])),pin=pv.filter(p=>p[0]>=x0&&p[0]<=x1);
  let lo=Math.min(...ser.map(p=>p[1]),...pin.map(p=>p[1])),hi=Math.max(...ser.map(p=>p[1]),...pin.map(p=>p[1]));const pad=(hi-lo)*.1||1;lo-=pad;hi+=pad;
  const fmt=v=>Math.abs(hi-lo)>50||Math.abs(hi)>=1000?v.toFixed(0):v.toFixed(1);
  const L=Math.max(34,10+6.6*Math.max(fmt(lo).length,fmt(hi).length)),R=8,T=8,B=22,X=v=>L+(W-L-R)*(v-x0)/((x1-x0)||1),Y=v=>T+(H-T-B)*(1-(v-lo)/(hi-lo));
  let o='';for(let i=0;i<=3;i++){const v=lo+(hi-lo)*i/3;o+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v)+'" y2="'+Y(v)+'" stroke="var(--edge)"/><text x="'+(L-5)+'" y="'+(Y(v)+4)+'" text-anchor="end" font-size="10.5" fill="var(--dim)">'+fmt(v)+'</text>'}
  for(let i=0;i<=3;i++){const v=x0+(x1-x0)*i/3;o+='<text x="'+X(v)+'" y="'+(H-5)+'" text-anchor="'+(i===0?'start':i===3?'end':'middle')+'" font-size="10.5" fill="var(--dim)">'+esc(plTLab(v))+'</text>'}
  o+=plPrevLine(pv,X,Y,x0,x1);
  // stored on change: hold each value until the next one (step line); a gap over an hour breaks it
  let seg=[],segs=[];ser.forEach((p,i)=>{if(i&&p[0]-ser[i-1][0]>3600e3*(/^pt\./.test(s.k)?1.1:1)){segs.push(seg);seg=[]}seg.push(p)});segs.push(seg);
  const step=/^pt\./.test(s.k);
  segs.forEach(g=>{if(g.length>1){let pts=[];g.forEach((p,i)=>{if(step&&i)pts.push(X(p[0]).toFixed(1)+','+Y(g[i-1][1]).toFixed(1));pts.push(X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1))});o+='<polyline fill="none" stroke="'+col+'" stroke-width="2.2" points="'+pts.join(' ')+'"/>'}else o+='<circle r="2" fill="'+col+'" cx="'+X(g[0][0]).toFixed(1)+'" cy="'+Y(g[0][1]).toFixed(1)+'"/>'});
  o+='<line class="pxc" y1="'+T+'" y2="'+(H-B)+'" stroke="var(--mid)" stroke-dasharray="3 3" opacity="0"/><circle class="pxd" r="4" fill="'+col+'" stroke="#fff" stroke-width="1.5" opacity="0"/>';
  svg.innerHTML=o;
  const tip=$('pxt-'+id),cur=svg.querySelector('.pxc'),dot=svg.querySelector('.pxd');
  const show=ev=>{const r=svg.getBoundingClientRect(),px=(ev.touches?ev.touches[0].clientX:ev.clientX)-r.left,xv=x0+(x1-x0)*(px-L)/((W-L-R)||1);
    let b=ser[0];for(const p of ser){if(step){if(p[0]<=xv)b=p}else if(Math.abs(p[0]-xv)<Math.abs(b[0]-xv))b=p}
    cur.setAttribute('x1',X(b[0]));cur.setAttribute('x2',X(b[0]));cur.setAttribute('opacity',1);dot.setAttribute('cx',X(b[0]));dot.setAttribute('cy',Y(b[1]));dot.setAttribute('opacity',1);
    tip.style.display='block';tip.innerHTML=esc(plTLab(b[0],true))+' · <b>'+esc((Math.round(b[1]*10)/10)+(s.u?' '+s.u:''))+'</b>'};
  const hide=()=>{tip.style.display='none';cur.setAttribute('opacity',0);dot.setAttribute('opacity',0)};
  svg.onmousemove=show;svg.ontouchstart=show;svg.ontouchmove=show;svg.onmouseleave=hide;svg.ontouchend=()=>setTimeout(hide,1800);
}

/* ---------- Air handler point check ---------- */
const PTX_ROLE_N={fan_cmd:'Supply fan command',fan_status:'Supply fan status (proof)',fan_fail:'Supply fan failure (BAS)',cd:'Cold deck / supply air',cd_sp:'Cold deck / supply setpoint',hd:'Hot deck',hd_sp:'Hot deck setpoint',
  mat:'Mixed air',chw_vlv:'CHW valve',hw_vlv:'HW valve',oa_dmp:'OA damper',oa_min:'OA damper minimum',space:'Space / return air',occ:'Occupied',chw_req:'CHW request',hw_req:'HW request',
  oat:'Outside air (unit)',sf_hours:'Fan runtime',filter_dp:'Filter pressure drop',clg_sig:'Highest cooling signal',htg_sig:'Highest heating signal'};
async function ahuAudit(){
  sheet('Air handler point check','Which readings found a BAS point, which are missing, and whether damper control can reach each unit','<div id="ahAud"><span class="spin"></span></div>');
  let d;try{d=await api('/plant/ahu-audit')}catch(e){$('ahAud').textContent=e.message;return}
  const g=d.gateway||{},ago=t=>t&&typeof plAgo==='function'?plAgo(t):'never';
  let h='<div class="panel"><div class="eyebrow">Remote control (HVAC PC)</div><div style="font-size:14px;line-height:1.5">'+
    (g.enabled?'Remote control is <b>on</b> in the app.':'Remote control is <b style="color:var(--rose)">off</b> in the app. A manager turns it on under Plant › Controls.')+'<br>'+
    'Control program: '+(g.online?'<b style="color:var(--mint)">online</b>':'<b style="color:var(--rose)">not polling</b>')+', last check-in '+esc(ago(g.last_poll))+(g.version?' · version '+esc(g.version):'')+'<br>'+
    (g.version&&!g.ahu_capable?'<b style="color:var(--rose)">This version is older than 12/3 and cannot write air handler or zone damper commands.</b> Run install_bas_control.bat on the HVAC PC.<br>':'')+
    (g.writes_allowed?'Writes allowed on the PC.':'<b style="color:#8A5A00">Writes are turned off on the PC (allow_writes).</b>')+'</div>'+
    ((g.recent||[]).length?'<details style="margin-top:6px"><summary style="cursor:pointer;font-weight:700;font-size:13.5px">Last damper and AHU commands</summary><table class="rpkpts"><tbody>'+g.recent.map(c=>'<tr><td>'+esc(c.key)+'<div class="o">'+esc(new Date(c.created_at).toLocaleString())+'</div></td><td>'+esc(c.action==='auto'?'Auto':c.value)+'</td><td><b style="color:'+(c.status==='done'?'var(--mint)':c.status==='pending'||c.status==='sent'?'#8A5A00':'var(--rose)')+'">'+esc(c.status)+'</b><div class="o">'+esc((c.result||'').slice(0,90))+'</div></td></tr>').join('')+'</tbody></table></details>':'')+'</div>';
  for(const a of d.ahus||[]){
    const miss=a.missing||[],ctl=a.controls||[],oa=ctl.find(c=>c.role==='oa_dmp');
    h+='<div class="panel"><div class="eyebrow" style="display:flex;justify-content:space-between;gap:8px"><span>'+esc(a.tag)+' · '+esc(a.name)+(a.mz?' · multizone':'')+'</span><span class="dim">BAS '+a.dev+'</span></div>';
    if(!a.points){h+='<div style="color:var(--rose);font-size:14px"><b>No points from this controller.</b> The BAS scanner has not reached device '+a.dev+'. Check that it is in the scanner\'s device list on the HVAC PC.</div></div>';continue}
    h+='<div class="dim" style="font-size:12.5px;margin-bottom:6px">'+a.points+' points · last scan '+esc(ago(a.device&&a.device.last_seen))+'</div>';
    h+=miss.length?'<div style="font-size:14px;margin-bottom:6px"><b style="color:var(--rose)">Missing:</b> '+miss.map(k=>esc(PTX_ROLE_N[k]||k)).join(', ')+'</div>':'<div style="font-size:14px;margin-bottom:6px;color:var(--mint)"><b>Every main reading found a point.</b></div>';
    h+='<div style="font-size:14px;margin-bottom:6px"><b>OA damper control:</b> '+(oa&&oa.obj?esc(oa.obj)+' '+esc(oa.point)+(oa.current?' · now '+esc(Math.round(oa.current.value))+'%':''):'<span style="color:var(--rose)">no damper output found</span>')+'</div>';
    h+='<details><summary style="cursor:pointer;font-weight:700;font-size:13.5px">Readings and the points they use</summary><table class="rpkpts"><tbody>'+
      Object.keys(PTX_ROLE_N).filter(k=>a.roles[k]||miss.includes(k)).map(k=>{const r=a.roles[k];return '<tr><td>'+esc(PTX_ROLE_N[k])+'</td><td>'+(r?esc(r.obj)+' '+esc(r.name)+(r.manual?' <span class="rpkrole">set by hand</span>':''):'<b style="color:var(--rose)">not found</b>')+'</td><td class="n">'+(r&&r.value!=null?esc(Math.round(r.value*10)/10):'--')+'</td></tr>'}).join('')+'</tbody></table></details>';
    if((a.unused||[]).length)h+='<details><summary style="cursor:pointer;font-weight:700;font-size:13.5px">Fan, deck, damper and valve points not used ('+a.unused.length+')</summary><table class="rpkpts"><tbody>'+a.unused.map(p=>'<tr><td>'+esc(p.obj)+'</td><td>'+esc(p.name)+'</td><td class="n">'+(p.value!=null?esc(Math.round(p.value*10)/10):'--')+'</td></tr>').join('')+'</tbody></table><div class="dim" style="font-size:12px">If one of these is the missing reading, open the unit and pick it next to that point under BAS points and mapping.</div></details>';
    h+='<div style="margin-top:8px"><button class="btn-2" onclick="closeSheet();ahuOpen('+a.dev+')">Open '+esc(a.tag)+'</button></div></div>';
  }
  $('ahAud').innerHTML=h;
}
