/* Clubhouse IQ: discharge air (12/15). One screen on Plant > Air side with the
   air leaving every fan coil and every zone, live, and a trend chart for each
   group (fan coils, then each air handler's zones). A unit's own discharge
   sensor is used when the BAS has one; a multizone zone without one shows a
   value calculated from its air handler's hot and cold deck and its damper,
   marked "calc" and drawn dashed. Tap a row for the unit's full sheet. */
let DATGRP='', DATHIDE={}, DATDRAWN=0, DATSER=null, DATBUSY=false;
function datUnits(){ return (typeof eqVals==='function'?eqVals():[]).filter(e=>e.kind==='fcu'||e.kind==='zone'); }
function datVal(e){ const x=e.v||{}; if(x.sat!=null&&x.sat>-40&&x.sat<200) return {v:x.sat,src:'sensor'}; if(x.sat!=null) return {v:x.sat,src:'bad'}; if(x.sat_calc!=null) return {v:x.sat_calc,src:'calc'}; return {v:null,src:null}; }
function datGroups(){
  const U=datUnits(), A=typeof ahuMeta==='function'?ahuMeta():[], g=[];
  const f=U.filter(e=>e.kind==='fcu'); if(f.length) g.push({id:'fcu',name:'Fan coils',units:f});
  A.forEach(a=>{ const z=U.filter(e=>e.kind==='zone'&&String(e.ahu)===String(a.dev)); if(z.length) g.push({id:'ahu'+a.dev,name:a.tag+' zones',units:z}); });
  const rest=U.filter(e=>e.kind==='zone'&&!g.some(x=>x.units.includes(e))); if(rest.length) g.push({id:'other',name:'Other zones',units:rest});
  return g;
}
function datViewHtml(){
  const G=datGroups(); if(!G.some(g=>g.id===DATGRP)) DATGRP=G.length?G[0].id:'';
  return '<div class="ahsum" id="datSum"></div>'+
    '<div class="panel"><div class="plbar" style="justify-content:space-between;margin-bottom:4px">'+plRangeHtml('datChart')+
      '<select id="datGrp" aria-label="Which units" onchange="DATGRP=this.value;DATHIDE={};datChart()">'+G.map(g=>'<option value="'+g.id+'"'+(g.id===DATGRP?' selected':'')+'>'+esc(g.name)+'</option>').join('')+'</select></div>'+
      '<div id="datLeg"></div><div class="plchart" style="height:320px"><svg id="datChart"></svg></div>'+
      '<div class="dim" style="font-size:12px;margin-top:4px">Tap a name above the chart to hide or show its line. Dashed lines are calculated, not measured.</div></div>'+
    '<div id="datList"></div><div class="dim" style="font-size:12.5px;margin:8px 2px 0" id="datNote"></div>';
}
function datAfter(){ datChart(); }
function datRefresh(){
  if(!$('datList')) return;
  const G=datGroups(), T=v=>v==null?'--':plF(v,1)+'°';
  let sen=0,calc=0,none=0;
  $('datList').innerHTML=G.map(g=>'<div class="panel"><div class="eyebrow" style="display:flex;justify-content:space-between">'+esc(g.name)+
    '<span style="color:var(--ice);cursor:pointer" onclick="DATGRP=\''+g.id+'\';DATHIDE={};const s=$(\'datGrp\');if(s)s.value=\''+g.id+'\';datChart()">Chart ›</span></div>'+
    '<table class="eqpts"><tbody>'+g.units.map(e=>{ const d=datVal(e), x=e.v||{};
      if(d.src==='sensor'||d.src==='bad')sen++; else if(d.src==='calc')calc++; else none++;
      const old=PLMODE==='live'&&e.sat_ts&&Date.now()-Date.parse(e.sat_ts)>20*60000;
      const sub=d.src==='sensor'?'Discharge sensor'+(old?' · '+plAgo(e.sat_ts):''):d.src==='calc'?'Calculated from deck temps and damper'+(old?' · '+plAgo(e.sat_ts):''):d.src==='bad'?'Sensor reads '+plF(d.v,0)+'°F, check it':PLMODE==='live'?'No discharge air reading':'';
      return '<tr style="cursor:pointer" onclick="eqOpen(\''+e.id+'\')"><td class="ob" style="width:62px">'+esc(e.tag)+'</td><td><b style="font-size:13.5px">'+esc(e.name)+'</b><div class="dim" style="font-size:11.5px">'+esc(sub)+'</div></td>'+
        '<td class="n"><b style="font-size:17px'+(old?';opacity:.55':'')+'">'+(d.src==='calc'?'≈':'')+(d.src==='bad'?'BAD':T(d.v))+'</b><div class="dim" style="font-size:11px">room '+T(x.space)+'</div></td></tr>'; }).join('')+'</tbody></table></div>').join('');
  const sm=$('datSum'); if(sm) sm.innerHTML='<div><b>'+(sen+calc+none)+'</b><span>Fan coils and zones</span></div><div><b>'+sen+'</b><span>Sensor</span></div><div><b>'+calc+'</b><span>Calculated</span></div><div><b style="color:'+(none?'var(--rose)':'var(--mint)')+'">'+none+'</b><span>No reading</span></div>';
  const n=$('datNote'); if(n) n.textContent=PLMODE==='demo'?'Demo values. Live values come from the BAS scanner on the HVAC PC.':
    (none?none+(none===1?' unit has':' units have')+' no discharge air reading. Either the controller has no discharge sensor, or it names the point in a way Clubhouse IQ does not recognise yet. '+(typeof isMgr==='function'&&isMgr()?'Open the unit, find its discharge air point under BAS points and choose Supply air beside it. ':'A manager can pick the point on the unit\'s sheet. '):'')+
    'Calculated values (≈) are for multizone zones with no sensor: cold deck plus the damper\'s share of the hot deck.';
  if(Date.now()-DATDRAWN>(PLMODE==='demo'?5000:300000)) datChart();
}
async function datSeries(units){
  const H=PLRANGE, out={}, ok=p=>p[1]!=null&&!isNaN(p[1])&&p[1]>-40&&p[1]<200;
  if(PLMODE==='demo'){ units.forEach(e=>{ out[e.id]={pts:plDemoRows(EQHIST[e.id],H*60).map(r=>[r.t,r.sat]).filter(ok),calc:false}; }); return out; }
  const keys=[]; units.forEach(e=>{ keys.push(e.id+'.sat'); if(e.kind==='zone'&&e.ahu) keys.push(e.id+'.sat_calc'); });
  const res={}, parts=[]; for(let i=0;i<keys.length;i+=6) parts.push(keys.slice(i,i+6));
  await Promise.all(parts.map(p=>api('/plant/trend?hours='+H+'&keys='+p.join(',')).then(r=>Object.assign(res,r.series||{})).catch(()=>{})));
  units.forEach(e=>{ const s=(res[e.id+'.sat']||[]).filter(ok), c=(res[e.id+'.sat_calc']||[]).filter(ok); out[e.id]=s.length>1?{pts:s,calc:false}:{pts:c,calc:c.length>1}; });
  return out;
}
function datToggle(id){ DATHIDE[id]=!DATHIDE[id]; datDraw(); }
async function datChart(){
  if(!$('datChart')||DATBUSY) return; DATBUSY=true; DATDRAWN=Date.now();
  try{
    const g=datGroups().find(x=>x.id===DATGRP); if(!g){ $('datChart').innerHTML=''; return; }
    DATSER={g,s:await datSeries(g.units)};
  }finally{ DATBUSY=false; }
  datDraw();
}
function datDraw(){
  const svg=$('datChart'); if(!svg||!DATSER) return;
  const {g,s}=DATSER;
  // past five units the same colors come round again, lighter
  TR.draw(svg,{title:g.name||g.n||'Supply air',legend:$('datLeg'),empty:'No supply air readings in this window yet.',lines:g.units.map((e,i)=>{ const r=s[e.id]||{pts:[]};
    return {k:e.id,n:e.tag+(r.calc?' (calculated)':''),title:e.name,pts:r.pts,c:i%5+1,dim:i>=5,calc:r.calc,hidden:!!DATHIDE[e.id],tap:'datToggle(\''+e.id+'\')'}; })});
}
