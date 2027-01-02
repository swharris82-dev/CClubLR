/* Temperature sensors that are missing or not working (server: sensors.js).
   A slave zone shows the zone it follows. A unit that should have a sensor
   shows NO SENSOR, and a manager can settle which is which. Wraps the
   equipment and floor plan drawings, so those files stay as they are. */
(function(){
  const s=document.createElement('style');
  s.textContent='.sn-r{display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--edge)}.sn-r .g{flex:1;min-width:0;font-size:14px}.sn-r small{display:block;color:var(--dim);font-size:12.5px;margin-top:2px}.sn-r .btn-2{flex:0 0 auto;width:auto;min-height:0;font-size:12.5px;padding:7px 11px}';
  document.head.appendChild(s);
  const live=()=>PLMODE!=='demo', T=v=>v==null?'--':plF(v,0)+'°';
  const badRoom=e=>e&&e.bad&&e.bad.space!=null;

  // cards: the first number is the room
  eqReadout=(o=>function(e){ const r=o(e), x=e.v||{};
    if(!live()||!(e.kind==='fcu'||e.kind==='zone')||x.space!=null||x.offline) return r;
    if(e.follows) r[0]=['Follows '+e.follows.tag,T(e.follows.space)]; else if(badRoom(e)) r[0]=['Space','NO SENSOR'];
    return r; })(eqReadout);

  // the unit's own sheet
  eqDetRefresh=(o=>function(A){ o(A); const e=eqVals().find(x=>x.id===EQSEL), at=$('eqDetAlm'); if(!e||!at||!live()) return;
    let n=$('snNote'); if(n) n.remove();
    const own=(e.v||{}).space; let h='';
    if(e.follows) h='<b>Slave zone</b>Its damper follows '+esc(e.follows.tag)+', '+esc(e.follows.name)+'. '+(own==null?'It has no room sensor of its own, so that is normal and it does not alarm. '+esc(e.follows.tag)+' reads '+T(e.follows.space)+'.':'');
    else if(badRoom(e)) h='<b>Room sensor not working</b>It reads '+plF(e.bad.space,1)+'°F, which is an unplugged, broken or missing sensor.';
    if(h) at.insertAdjacentHTML('beforebegin','<div class="note n-hist" id="snNote" style="margin:0 0 10px">'+h+'</div>'); })(eqDetRefresh);

  // zones and fan coils: a way into the list
  eqViewHtml=(o=>function(v){ const h=o(v); return live()&&(v==='zones'||v==='fcus')?'<div class="acts" style="margin:0 0 10px"><button class="btn-2" onclick="snOpen()">Sensor list</button></div>'+h:h; })(eqViewHtml);

  // floor plan: say whose temperature the room runs on
  if(typeof fpZones==='function'){
    fpZones=(o=>function(){ const by={}; if(live()) eqVals().forEach(e=>{ by[e.id]=e; }); return o().map(z=>{ const e=by[z.eid]; return e&&z.space==null&&e.follows?Object.assign(z,{follows:e.follows}):z; }); })(fpZones);
    fpPinInner=(o=>function(z){ return z.follows?'<span data-noi18n>'+T(z.follows.space)+'</span><small>as '+esc(z.follows.tag.replace(/^Z-/,''))+'</small>':o(z); })(fpPinInner);
  }

  window.snAlarmBtn=a=>/^(fcu|zone|ahu)\.[\w-]+\.sensor$/.test(String(a.rule||''))?'<button class="btn-2" onclick="snOpen()">Is there a sensor here?</button>':'';
})();

let SN=null;
async function snOpen(){
  sheet('Sensor list','Temperature sensors','<div class="panel"><span class="spin"></span></div>');
  try{ SN=await api('/plant/sensors'); snDraw(); }catch(e){ sheet('Sensor list','Temperature sensors','<div class="note n-safe"><b>Failed</b>'+esc(e.message)+'</div>'); }
}
function snDraw(){
  const L=SN.sensors, can=SN.can_edit, g=k=>L.filter(r=>r.state===k);
  const row=(r,btn)=>'<div class="sn-r"><div class="g"><b>'+esc(r.tag)+'</b> '+esc(r.name)+'<small>'+[r.role[0].toUpperCase()+r.role.slice(1),r.reads!=null?'reads '+plF(r.reads,1)+'°F':'',r.follows?'follows '+esc(r.follows):'',r.by?'set by '+esc(r.by):''].filter(Boolean).join(' · ')+'</small></div>'+(can&&btn?btn:'')+'</div>';
  const B=(r,m,t)=>'<button class="btn-2" onclick="snSet(\''+r.key+'\','+(m?'\''+m+'\'':'null')+',this)">'+t+'</button>';
  const F=g('failed'), N=g('none'), X=g('extra'), K=g('ok');
  sheet('Sensor list','Temperature sensors',
    '<div class="panel"><div class="eyebrow">Not working ('+F.length+')</div><div class="dim" style="font-size:13.5px">These should have a sensor and the reading is not a real temperature. Check the sensor and its wires at the unit.'+(can?' If there is no sensor there, say so and it stops showing as a problem.':'')+'</div>'+(F.length?F.map(r=>row(r,B(r,'none','No sensor here'))).join(''):'<div style="padding-top:8px;font-size:14px">None right now.</div>')+'</div>'+
    '<div class="panel"><div class="eyebrow">No sensor, and that is normal ('+N.length+')</div><div class="dim" style="font-size:13.5px">Slave zones follow another zone. These do not alarm and are left out of averages and trends.</div>'+N.map(r=>row(r,B(r,'has','It should have one'))).join('')+'</div>'+
    (X.length?'<div class="panel"><div class="eyebrow">Slave zones with a reading ('+X.length+')</div><div class="dim" style="font-size:13.5px">These follow another zone but still report a temperature, so it is shown.</div>'+X.map(r=>row(r,'')).join('')+'</div>':'')+
    (K.length?'<div class="panel"><div class="eyebrow">Marked by a manager, reading normally ('+K.length+')</div>'+K.map(r=>row(r,B(r,null,'Clear mark'))).join('')+'</div>':''));
}
async function snSet(key,mode,b){
  b.disabled=true;
  try{ SN=await api('/plant/sensors',{method:'POST',body:{key,mode}}); snDraw(); toast(mode==='none'?'Saved. It will not alarm.':'Saved'); plRefreshData(); }catch(e){ toast(e.message); b.disabled=false; }
}
