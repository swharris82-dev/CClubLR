/* Clubhouse IQ: fan coils, exhaust fans, walk-ins, zones and every other BAS
   device on the Plant screen. Live values come from the BAS scanner on the
   plant gateway (bas.js). Demo mode simulates each unit, seeded with what
   was found on Compass in October and November. */
let EQSIM=null, EQHIST={}, EQSEL=null, EQBAS=null;
const EQ_VIEWS={fcus:'fcu',efs:'ef',refs:'ref',zones:'zone'};
const EQ_TITLE={fcu:'Fan coils',ef:'Exhaust fans',ref:'Walk-ins and refrigeration',zone:'Zones',other:'Other BAS devices'};
const EQ_CHECKS={
  fan:['Is it spinning? No: disconnect, breaker, motor, belt, starter or relay (RIB). Yes: bad status switch or current sensor.','Check the HOA switch at the fan. EF-5 was found in Auto, not running, and had to go to Hand.','After the fix, reset the fan alarm on the Compass page.'],
  offline:['Is the unit or its control transformer powered? Check the disconnect, breaker and 24V.','Open the unit in Compass. If Compass has no live values either, the controller is down.','Powered but not answering: check the MS/TP network wiring.'],
  fanoff:['Check Command Mode, the schedule and any hold on the fan output in Compass.','If the fan is really running, the status switch or its wiring is bad.','Water through a coil with no air moving can sweat or overheat the cabinet.'],
  sensor:['A reading like -148°F is an open or unplugged sensor, not the room.','Check the wall sensor and its wiring at the controller.','Until it is fixed the unit runs blind. Look for overrides people set to compensate (FCU-13 had its CHW valve held at 100%).'],
  temp:['Compare the wall sensor with a thermometer.','Check Command Mode for a manual override and the schedule.','Check the valve outputs for a held override (a number instead of null in the entry box).'],
  nocool:['Look for an override holding the valve.','Feel the CHW pipes at the coil. Both warm: no flow (isolation valves, strainer, actuator, air-bound coil).','Confirm the plant chilled water supply temperature.'],
  hwleak:['Feel the HW return pipe at the coil. Hot with the valve at 0% means water is passing.','Look at the actuator: does it move when commanded, is the linkage or manual override holding it open?','Check for an override on the HW valve in Compass, and compare the supply air sensor with a thermometer at the grille.'],
  noheat:['Look for an override holding the valve.','Feel the HW pipes at the coil. Both cool: no flow (isolation valves, strainer, actuator, air in the coil).','Confirm the boilers are firing and the HW pump is running.'],
  hot:['Put a thermometer in the box before acting. A defrost cycle runs warm for 20 to 30 minutes.','Check the door gasket, the evaporator for ice, the condenser and its water or fan.','If it is real and climbing, tell the kitchen and move product.']
};
function plEqChecks(rule){ const m=String(rule||'').match(/^(fcu|ef|ref|zone|dev)\.[\w-]+\.(\w+)$/); return m?EQ_CHECKS[m[2]]:null; }
function eqList(){ return PL&&Array.isArray(PL.equip)?PL.equip:[]; }
function eqRoles(kind){ return (PL&&PL.equip_roles&&(PL.equip_roles[kind]||PL.equip_roles.zone))||[]; }

/* ---------- demo simulation ---------- */
function eqSimReset(){
  EQSIM={}; EQHIST={};
  eqList().filter(e=>!e.discovered).forEach(e=>{
    const kit=/kitchen|pastry|grill/i.test(e.name);
    EQSIM[e.id]={e,space:kit?73:71+plR(1),sp:kit?70:72,chw:20,hw:0,sat:60,temp:e.hi===10?12.5:(e.tag==='REF-2'?35.5:36.9),def:0};
  });
}
function eqSimStep(s){
  if(!EQSIM||!Object.keys(EQSIM).length) eqSimReset();
  const hr=(s.t/60)%24, oa=s.oaDb, chws=(s.chws||46);
  Object.values(EQSIM).forEach(u=>{
    const e=u.e, t=e.tag; let v={};
    if(e.kind==='fcu'){
      const kit=/kitchen|pastry|grill/i.test(e.name);
      const occ=t==='FCU-6'?0:(kit?(hr>=5):(hr>=6&&hr<23));
      const cmd=occ?1:0; let st=cmd;
      if(t==='FCU-13'||t==='FCU-11') st=0;
      if(t==='FCU-3'){ u.vals=null; return; } // offline on the BAS
      const load=(oa-60)*.03+(kit?.12:.02);
      if(st){
        const err=u.space-u.sp;
        u.chw=plClamp(u.chw+err*10,0,100); u.hw=plClamp(u.hw-err*10,0,100);
        if(t==='FCU-4'){ u.chw=100; u.sat+=(68.6-u.sat)*.3; }
        else if(u.hw>5){ u.sat+=(u.space+u.hw*.35-u.sat)*.4; u.chw=0; }
        else u.sat+=(u.space-(u.space-(chws+6))*u.chw/100*.85-u.sat)*.4;
        u.space+=load-(u.space-u.sat)*.02+plR(.04);
      }else{ u.chw*=.5; u.hw=t==='FCU-11'?100:u.hw*.5; u.sat+=(u.space-u.sat)*.2; u.space+=((oa*.2+70*.8)-u.space)*.01+(t==='FCU-11'?-.01:0); }
      if(t==='FCU-11') u.space=Math.max(60,u.space);
      u.space=plClamp(u.space,t==='FCU-11'?60:66,t==='FCU-4'?75.5:78);
      if(t==='FCU-8'&&st){ u.chw=100; u.hw=100; u.sat+=(75.3-u.sat)*.3; }
      v={occ:occ?1:0,dehum:t==='FCU-8'&&st?1:0,fan_cmd:t==='FCU-13'?1:cmd,fan_status:st,fan_speed:st?(u.chw>60||u.hw>60?100:66):0,space_sp:u.sp,htg_sp:occ?u.sp-1:64,clg_sp:occ?u.sp+1:78,unocc_htg_sp:64,unocc_clg_sp:78,
        space:t==='FCU-13'?-148:u.space,sat:u.sat,chw_vlv:t==='FCU-13'?30:u.chw,hw_vlv:u.hw,hwst:140+plR(1),chwst:chws+plR(.3),rh:t==='FCU-13'?3:48+plR(2)};
    }else if(e.kind==='ef'){
      const st=(t==='EF-9'||t==='EF-MR')?0:1;
      v={cmd:1,status:st,temp:t==='EF-MR'?79+Math.sin(s.t/90)*2+plR(.2):null};
    }else if(e.kind==='ref'){
      // defrost every 6 hours for 25 minutes
      const inDef=(s.t%360)<25 && e.hi===10;
      const base=e.hi===10?12.5:(t==='REF-2'?35.5:(t==='WI-BEER'?37.5:36.9));
      u.temp+=((inDef?32:base)-u.temp)*(inDef?.15:.08)+plR(.15);
      v={temp:u.temp,sp:e.hi===10?0:36};
    }else if(e.kind==='zone'){
      if(t==='Z-5-1') v={occ:1,space_sp:68,space:71+plR(.2),sat:90+plR(.4),damper:0,htg:0,clg:100};
      else v={occ:1,space_sp:72,space:71+plR(.2),sat:77.9+plR(.4),damper:58,htg:17,clg:0};
    }else if(e.kind==='raypak'){
      // same demo numbers as the Heating boilers page
      v=typeof blrSim==='function'?Object.assign({},blrSim().commons):{};
    }
    u.vals=v;
    const h=EQHIST[e.id]=EQHIST[e.id]||[]; h.push(Object.assign({t:s.t},v)); if(h.length>480) h.shift();
  });
}
function eqVals(){
  return eqList().map(e=>{
    if(PLMODE==='demo'){ const u=EQSIM&&EQSIM[e.id]; return Object.assign({},e,{v:u&&u.vals?u.vals:{},ts:u&&u.vals?'demo':null}); }
    return Object.assign({},e,{v:fanAge(typeof ctlLiveEq==='function'?ctlLiveEq(e):(e.values||{}),e.ts)});
  });
}
function plEqRules(V){
  const out=[];
  eqVals().forEach(e=>{
    if(!e.ts) return;
    const x=e.v, add=(r,level,title,detail)=>out.push({rule:e.id+'.'+r,level,equipment:e.tag,title,detail});
    const bad=t=>t!=null&&(t<10||t>120);
    if(e.kind==='fcu'||e.kind==='zone'){
      if(e.kind==='fcu'&&fanState(x)==='failed') add('fan','critical',e.tag+' fan not proven',e.name+'. '+(x.fan_fail>=1?'The BAS fan failure point is active':'Commanded on, but the fan status is off')+'. The fan is not running, or its status switch is bad.');
      else if(e.kind==='fcu'&&x.fan_status===0&&x.occ>=1&&Math.max(x.chw_vlv||0,x.hw_vlv||0)>=20) add('fanoff','warn',e.tag+' fan off with a valve open',e.name+'. Occupied, valve at '+Math.round(Math.max(x.chw_vlv||0,x.hw_vlv||0))+'%, fan status off.');
      if(bad(x.space)) add('sensor','warn',e.tag+' space sensor reads '+plF(x.space)+'°F',e.name+'. A reading like this is a failed or open wall sensor, not the room.');
      else if(x.space!=null&&x.occ!==0){
        const band=x.htg_sp!=null&&x.clg_sp!=null&&x.htg_sp<=x.clg_sp?[x.htg_sp,x.clg_sp,4]:x.space_sp!=null?[x.space_sp,x.space_sp,5]:null;
        if(band&&(x.space-band[1]>band[2]||band[0]-x.space>band[2])){ const over=x.space>band[1], d=over?x.space-band[1]:band[0]-x.space;
          add('temp','warn',e.tag+' space '+Math.round(d)+'°F '+(over?'over':'under')+' setpoint',e.name+': '+plF(x.space)+'°F against '+(band[0]===band[1]?plF(band[0])+'°F':(over?'cooling setpoint '+plF(band[1]):'heating setpoint '+plF(band[0]))+'°F')+'.'); }
      }
      if(x.chw_vlv>=95&&x.sat!=null&&x.sat>62&&x.fan_status!==0&&!(x.dehum>=1)&&!(x.hw_vlv>20)) add('nocool','warn',e.tag+' CHW valve wide open, supply '+plF(x.sat)+'°F',x.chwst!=null&&x.chwst>60?e.name+'. Chilled water reaching the unit is '+plF(x.chwst)+'°F, so there is no cooling to give: check the chiller or PHX and the CHW pump.':e.name+". The coil isn't cooling: check CHW flow, isolation valves, actuator, or an override holding the valve.");
      if(e.kind==='fcu'&&x.hw_vlv!=null&&x.hw_vlv<=5&&x.sat!=null&&x.sat>95&&x.sat<200&&!(x.dehum>=1)&&x.fan_cmd!==0&&(x.space==null||x.sat-x.space>=15)&&(x.sa_htg_sp==null||x.sat>=x.sa_htg_sp+10))
        add('hwleak','warn',e.tag+' supply air '+plF(x.sat)+'°F with the HW valve closed',e.name+'. The HW valve reads '+Math.round(x.hw_vlv)+'%'+(x.chw_vlv!=null?' and the CW valve '+Math.round(x.chw_vlv)+'%':'')+'. Hot water is getting through: the HW valve may be passing or stuck open, its actuator may not be closing, or it is held open by hand. Feel the HW return at the coil; hot means flow. Also check the supply air sensor.');
      if(e.kind==='fcu'&&x.hw_vlv>=95&&x.sat!=null&&x.sat<75&&x.fan_status!==0&&x.occ!==0&&!(x.dehum>=1)&&!(x.chw_vlv>20)) add('noheat','warn',e.tag+' HW valve wide open, supply '+plF(x.sat)+'°F',x.hwst!=null&&x.hwst<100?e.name+'. Heating water reaching the unit is '+plF(x.hwst)+'°F: check the boilers and the HW pump.':e.name+". The coil isn't heating: check HW flow, isolation valves, the actuator, air in the coil, or an override holding the valve.");
    }
    if(e.kind==='ef'&&fanState(fanX(e))==='failed') add('fan','warn',e.tag+' fan not proven',e.name+'. '+(x.fail>=1?'The BAS fan failure point is active':'Commanded on, but the fan status is off')+'. The fan is not running, or its status switch is bad.');
    if(e.kind==='ref'&&x.temp!=null&&e.hi!=null){
      if(x.temp>e.hi+10) add('hot','critical',e.tag+' at '+plF(x.temp)+'°F',e.name+' is '+Math.round(x.temp-e.hi)+'°F over its '+e.hi+'°F limit.');
      else if(x.temp>e.hi) add('hot','warn',e.tag+' at '+plF(x.temp)+'°F',e.name+' is over its '+e.hi+'°F limit. Could be defrost; check again in 30 minutes.');
    }
  });
  return out;
}
/* One running test for every fan on the Air side, used by the cards, the
   drawings and the counts so they always agree. Fan coils and
   exhaust fans run only when proven. Zones have
   no fan of their own, so airflow evidence decides. */
function eqFanOn(e){
  const x=(e&&e.v)||{};
  if(e.kind==='fcu'||e.kind==='ef')return fanState(fanX(e))==='proven'; // proof only (fan-proof.js)
  if(x.fan_cmd!=null)return x.fan_cmd>=1;
  if(x.sat!=null&&x.space!=null&&Math.abs(x.sat-x.space)>5)return true;
  if((x.chw_vlv||0)>5||(x.hw_vlv||0)>5||(x.clg||0)>5||(x.htg||0)>5)return true;
  return false;
}
/* Is air moving through it? A zone box has no fan, so it depends on the air
   handler that feeds it being proven. */
function eqAir(e){
  if(!e||(e.v&&e.v.offline))return false;
  if(e.kind!=='zone')return eqFanOn(e);
  if(!e.ahu||typeof ahuVals!=='function')return true;
  const a=ahuVals().find(x=>String(x.dev)===String(e.ahu)); return !a||ahuOn(a.v);
}
function eqNoAir(e){
  if(e.kind!=='zone'||!e.ts||(e.v&&e.v.offline)||eqAir(e))return '';
  const a=ahuVals().find(x=>String(x.dev)===String(e.ahu));
  return a?'<div class="fanpf f-'+fanState(a.v)+'"><i></i><b>'+(/^(unproven|none)$/.test(fanState(a.v))?'AIR NOT PROVEN':'NO AIR')+'</b><em>'+esc(a.tag)+': '+esc(FAN_LBL[fanState(a.v)].toLowerCase())+'</em></div>':'';
}
function eqBadge(e,why){
  if(e.kind==='fcu'||e.kind==='ef')return e.ts||e.kind==='ef'?fanBadge(fanX(e),why,e.ts):'';
  return e.v&&e.v.offline?fanBadge(e.v,why,e.ts):eqNoAir(e);
}
function eqState(e,A){
  const mine=A.filter(a=>String(a.rule||'').startsWith(e.id+'.'));
  if(mine.some(a=>a.level==='critical')) return 'bad';
  if(mine.length) return 'warn';
  if(!e.ts) return 'none';
  const x=e.v;
  if(x.offline) return 'dead';
  if(e.kind==='zone'&&!eqAir(e)) return eqNoAir(e).includes('NOT PROVEN</b>')?'np':'off';
  if(e.kind==='ref') return 'run';
  if(e.kind==='raypak'){ const f=x.fire==null?null:+x.fire, er=x.err==null?null:+x.err;
    if(er!=null&&er>=1&&!(f>2)) return 'bad';
    if(f!=null) return f>2?'run':'off';
    return x.pump==null?'run':(+x.pump>=1?'run':'off'); }
  if(e.kind==='fcu'||e.kind==='ef') return {proven:'run',failed:'bad',unproven:'np',off:'off',none:'none',offline:'dead'}[fanState(fanX(e))];
  return 'run';
}

/* ---------- styles ---------- */
(function(){
  const s=document.createElement('style');
  s.textContent=
  '.eqc{background:linear-gradient(160deg,#13294b,#0c1c36);border-radius:var(--r);color:#fff;padding:10px 12px 12px;cursor:pointer;box-shadow:var(--shadow);border:2px solid transparent;animation:ahin .45s both;position:relative;overflow:hidden}'+
  '.eqc:active{transform:scale(.98)}.eqc.st-bad{border-color:#ff5a47;animation:ahin .45s both,ahglow 1.4s ease-in-out infinite}.eqc.st-warn{border-color:#ffc53d}.eqc.st-none{opacity:.72}'+
  '.eqc .hd{display:flex;justify-content:space-between;align-items:baseline;gap:6px}.eqc .tg{font-weight:800;font-size:17px}.eqc .nm{font-size:12px;color:#a9bdd6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
  '.eqc .chip{font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:99px;background:#1f3a63;color:#cfe0f5}.eqc.st-run .chip{background:#1e6b4f;color:#d6f5e6}.eqc.st-bad .chip{background:#b3362d}.eqc.st-warn .chip{background:#9a7b32}'+
  '.eqc svg{display:block;width:100%;height:auto;margin:6px 0 2px}.eqc .rd{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;font-size:11px;color:#a9bdd6}.eqc .rd b{display:block;font-size:15px;color:#fff}'+
  '.eqc .vf{position:absolute;right:10px;bottom:8px;font-size:10px;color:#ffd77a}'+
  '.eqbig{background:linear-gradient(160deg,#13294b,#0c1c36);border-radius:var(--r);padding:8px;margin-bottom:12px}.eqbig svg{display:block;width:100%;height:auto}'+
  '.eqpts{width:100%;border-collapse:collapse;font-size:13px}.eqpts td{padding:6px 4px;border-bottom:1px solid var(--edge);vertical-align:middle}.eqpts td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}'+
  '.eqpts select{font-size:12px;padding:3px 4px;max-width:120px}.eqpts .ob{font-family:var(--mono);font-size:11.5px;color:var(--dim)}'+
  '.eq-wheel{transform-box:fill-box;transform-origin:center;animation:eqspin .7s linear infinite}.eq-wheel.stop{animation-play-state:paused}'+
  '.eq-slide{animation:eqslide .25s linear infinite}.eq-slide.stop{animation-play-state:paused}@keyframes eqslide{to{transform:translateX(8px)}}'+
  '.eq-up{animation:equp 1.3s linear infinite;opacity:0}.eq-up.on{opacity:1}'+
  '.eq-frost{animation:eqtw 2.4s ease-in-out infinite}.eq-led{animation:eqled 1.2s steps(2) infinite}'+
  '@keyframes eqspin{to{transform:rotate(360deg)}}@keyframes equp{0%{transform:translateY(8px);opacity:0}30%{opacity:.9}100%{transform:translateY(-16px);opacity:0}}'+
  '@keyframes eqtw{0%,100%{opacity:.2}50%{opacity:1}}@keyframes eqled{50%{opacity:.25}}'+
  '@media(prefers-reduced-motion:reduce){.eq-slide,.eq-wheel,.eq-up,.eq-frost,.eq-led{animation:none}.eq-up.on{opacity:.8}}';
  document.head.appendChild(s);
})();

/* ---------- machine drawings ---------- */
const EQG='<defs>'+
  '<linearGradient id="eqMetal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3c5f8f"/><stop offset="1" stop-color="#1b3358"/></linearGradient>'+
  '<linearGradient id="eqMetal2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a7fae"/><stop offset="1" stop-color="#243f66"/></linearGradient>'+
  '<linearGradient id="eqBox" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dfe8f2"/><stop offset="1" stop-color="#a9b9cc"/></linearGradient>'+
  '<pattern id="eqFins" width="3" height="6" patternUnits="userSpaceOnUse"><rect width="3" height="6" fill="#1a3155"/><line x1="1.5" y1="0" x2="1.5" y2="6" stroke="#9fb7d6" stroke-width=".8"/></pattern>'+
  '</defs>';
function eqTempCol(t,lo,hi){ if(t==null) return '#6b7d95'; const k=plClamp((t-lo)/(hi-lo),0,1); return k<.5?'#3d8fd6':k<.8?'#e0a23a':'#e2603a'; }
// Setpoints in use as short text: heat/cool when the unit has both, else the one setpoint.
function eqSpText(x){
  const n=v=>v==null||v===''||isNaN(+v)?null:+v, h=n(x.htg_sp), c=n(x.clg_sp), o=n(x.space_sp);
  if(h!=null&&c!=null) return 'set '+plF(h,0)+'/'+plF(c,0)+'°';
  if(h!=null||c!=null) return (h!=null?'heat ':'cool ')+plF(h!=null?h:c,0)+'°';
  return o!=null?'set '+plF(o,0)+'°':'';
}
// A fan speed output reads in percent; a multistate speed point reads 1, 2, 3.
function eqSpeedText(x){ const v=+x.fan_speed; return isNaN(v)?'':(v>3||v!==Math.round(v))?Math.round(v)+'%':'speed '+Math.round(v); }
function eqSvg(e,big){ const h=eqSvg0(e,big); return e.v&&e.v.offline?h.replace('<svg ','<svg class="sigdead" '):h; }
function eqSvg0(e,big){
  const id=(big?'b':'c')+'-'+e.id.replace(/[^\w]/g,'_'), x=e.v||{};
  let s='<svg viewBox="0 0 260 110" aria-hidden="true">'+EQG;
  if(e.kind==='raypak') return s+'<g'+(typeof blrStale==='function'&&PLMODE!=='demo'&&blrStale(e.ts)?' class="blrstale"':'')+'>'+eqRaypakSvg(x)+'</g></svg>';
  if(e.kind==='fcu'){
    // 12/22: four-pipe fan coil as the Alerton page shows it: room air in
    // through the filter, blower, chilled water coil then hot water coil,
    // each with its valve and the water reaching it, discharge air out.
    const on=eqFanOn(e), n=v=>v==null||v===''||isNaN(+v)?null:+v, P=v=>v==null?'--':Math.round(v)+'%', T=v=>v==null?'--':plF(v,0)+'°';
    const cwv=n(x.chw_vlv), hwv=n(x.hw_vlv), cw=plClamp((cwv||0)/100,0,1), hw=plClamp((hwv||0)/100,0,1);
    const chwT=n(x.chwst)!=null?n(x.chwst):null, hwT=n(x.hwst)!=null?n(x.hwst):null, ewt=n(x.ewt);
    const sp=eqSpText(x), occ=n(x.occ), sat=n(x.sat), room=n(x.space), bad=room!=null&&(room<10||room>120);
    const valve=(cx,cy,k,col)=>'<g><path d="M'+(cx-6)+' '+(cy-4)+' L'+(cx+6)+' '+(cy+4)+' L'+(cx+6)+' '+(cy-4)+' L'+(cx-6)+' '+(cy+4)+' Z" fill="'+(k>.03?col:'#4a5a70')+'" stroke="#0b1a33"/><line x1="'+cx+'" y1="'+(cy-4)+'" x2="'+cx+'" y2="'+(cy-9)+'" stroke="#cfe0f5" stroke-width="1.5"/><rect x="'+(cx-4)+'" y="'+(cy-12)+'" width="8" height="4" rx="1" fill="#cfe0f5"/></g>';
    const pipe=(d,col,k)=>'<path d="'+d+'" fill="none" stroke="#071226" stroke-width="6" stroke-linecap="round"/><path d="'+d+'" fill="none" stroke="'+col+'" stroke-width="3.2" stroke-linecap="round"/>'+(k>.03?'<path class="blr-flow" d="'+d+'" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.4"/>':'');
    // room and mode
    s+='<text x="8" y="12" font-size="8.5" fill="#a9bdd6">ROOM</text><text x="8" y="26" font-size="14" font-weight="800" fill="'+(bad?'#ff8a7a':'#fff')+'">'+(bad?'BAD':T(room))+'</text>';
    s+='<text x="44" y="26" font-size="8.5" fill="#cfe0f5">'+(sp?esc(sp):'no setpoint')+'</text>';
    if(occ!=null) s+='<text x="44" y="12" font-size="8.5" font-weight="800" fill="'+(occ>=1?'#7CFF8E':'#9fb3cc')+'">'+(occ>=1?'OCC':'UNOCC')+'</text>';
    const dh=n(x.dehum)>=1||(cw>.5&&hw>.5);
    if(dh) s+='<rect x="150" y="2" width="56" height="13" rx="6" fill="#8a6fd1"/><text x="178" y="11.5" text-anchor="middle" font-size="8" font-weight="800" fill="#fff">'+(n(x.dehum)>=1?'DEHUMIDIFY':'BOTH COILS')+'</text>';
    // cabinet, return grille, filter
    s+='<rect x="6" y="32" width="200" height="56" rx="6" fill="url(#eqMetal)" stroke="#5d7aa3"/>';
    for(let i=0;i<5;i++) s+='<line x1="11" y1="'+(40+i*9)+'" x2="24" y2="'+(40+i*9)+'" stroke="#7f9cc4" stroke-width="2"/>';
    s+='<rect x="28" y="38" width="5" height="44" fill="#cfd8e3" opacity=".7"/>';
    // blower
    s+='<circle cx="56" cy="60" r="18" fill="#0b1a33" stroke="#8DB8E0" stroke-width="2"/>';
    s+='<g class="eq-wheel'+(on?'':' stop')+'">'+Array.from({length:12},(_,i)=>'<line x1="56" y1="60" x2="'+(56+14*Math.cos(i*Math.PI/6)).toFixed(1)+'" y2="'+(60+14*Math.sin(i*Math.PI/6)).toFixed(1)+'" stroke="#8DB8E0" stroke-width="2"/>').join('')+'<circle cx="56" cy="60" r="13.5" fill="none" stroke="#8DB8E0" stroke-width="1.4"/></g><circle cx="56" cy="60" r="3.5" fill="#e6eef8"/>';
    s+='<text x="56" y="86" text-anchor="middle" font-size="7.5" fill="#cfe0f5">'+({proven:'PROVEN',failed:'NOT PROVEN',unproven:'NO PROOF',off:'FAN OFF',none:'FAN --',offline:'NO SIGNAL'}[fanState(x)])+(on&&n(x.fan_speed)!=null?' '+eqSpeedText(x):'')+'</text>';
    // chilled water coil (blue) and hot water coil (red), tinted by their valves
    s+='<rect x="90" y="36" width="20" height="48" fill="url(#eqFins)" stroke="#5d7aa3"/><rect x="90" y="36" width="20" height="48" fill="#3d8fd6" opacity="'+(.12+cw*.65).toFixed(2)+'"/>';
    s+='<rect x="114" y="36" width="20" height="48" fill="url(#eqFins)" stroke="#5d7aa3"/><rect x="114" y="36" width="20" height="48" fill="#e2603a" opacity="'+(.08+hw*.65).toFixed(2)+'"/>';
    s+=pipe('M100 84 L100 104',chwT!=null?plTc(chwT):'#3d8fd6',cw)+valve(100,96,cw,'#3d8fd6');
    s+=pipe('M124 36 L124 14',hwT!=null?plTc(hwT):'#e2603a',hw)+valve(124,22,hw,'#e2603a');
    s+='<text x="108" y="102" font-size="8.5" fill="#8fc0ee">CHW '+P(cwv)+(chwT!=null?' · '+T(chwT):'')+'</text>';
    s+='<text x="132" y="'+(dh?28:18)+'" font-size="8.5" fill="#f2a58e">HW '+P(hwv)+(hwT!=null?' · '+T(hwT):'')+(dh&&hw>.03?' reheat':'')+'</text>';
    if(ewt!=null&&chwT==null&&hwT==null) s+='<text x="132" y="28" font-size="8" fill="#cfe0f5">coil water '+T(ewt)+'</text>';
    // discharge air out to the room
    for(let i=0;i<3;i++) s+='<path class="ah-flow'+(on?' on':'')+'" style="stroke:'+(sat!=null&&room!=null&&sat>room+3?'#ffb39a':sat!=null&&room!=null&&sat<room-3?'#bfe0ff':'#dfe8f2')+'" d="M140 '+(46+i*12)+' L204 '+(46+i*12)+'"/>';
    s+='<rect x="206" y="30" width="48" height="60" rx="4" fill="#13294b" stroke="#5d7aa3"/>';
    s+='<text x="230" y="44" text-anchor="middle" font-size="8" fill="#a9bdd6">DISCHARGE</text>';
    s+='<text x="230" y="64" text-anchor="middle" font-size="16" font-weight="800" fill="'+(sat==null?'#9fb3cc':room!=null&&sat>room+3?'#ffb39a':room!=null&&sat<room-3?'#8fc0ee':'#fff')+'">'+(sat==null?'--':plF(sat,0)+'°')+'</text>';
    s+='<text x="230" y="80" text-anchor="middle" font-size="8" fill="#a9bdd6">'+(sat==null?'no sensor':room!=null&&sat>room+3?'heating':room!=null&&sat<room-3?'cooling':'neutral')+'</text>';
  }else if(e.kind==='ef'){
    const on=eqFanOn(e), alarm=fanState(fanX(e))==='failed';
    s+='<rect x="0" y="92" width="260" height="18" fill="#2a3e5c"/><line x1="0" y1="92" x2="260" y2="92" stroke="#5d7aa3"/>';
    s+='<path d="M86 92 L94 70 L166 70 L174 92 Z" fill="url(#eqMetal2)" stroke="#7f9cc4"/>';
    s+='<path d="M80 70 Q130 22 180 70 Z" fill="url(#eqMetal)" stroke="#8DB8E0" stroke-width="1.5"/>';
    s+='<ellipse cx="130" cy="70" rx="44" ry="7" fill="#0b1a33" stroke="#8DB8E0"/>';
    const cid='efc'+id;
    s+='<clipPath id="'+cid+'"><ellipse cx="130" cy="70" rx="42" ry="6"/></clipPath>';
    s+='<g clip-path="url(#'+cid+')"><g class="eq-slide'+(on?'':' stop')+'">'+Array.from({length:14},(_,i)=>'<line x1="'+(78+i*8)+'" y1="62" x2="'+(82+i*8)+'" y2="78" stroke="#8DB8E0" stroke-width="2.4"/>').join('')+'</g></g>';
    s+='<circle cx="130" cy="70" r="3" fill="#e6eef8"/>';
    for(let i=0;i<4;i++) s+='<path class="eq-up'+(on?' on':'')+'" style="animation-delay:'+(i*.32)+'s" d="M'+(100+i*20)+' 40 l0 -14 m-5 5 l5 -5 l5 5" stroke="#cfe0f5" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
    if(alarm) s+='<g><circle cx="214" cy="40" r="16" fill="#b3362d"/><text x="214" y="46" text-anchor="middle" font-size="18" font-weight="900" fill="#fff">!</text></g>';
    if(x.temp!=null) s+='<text x="20" y="40" font-size="11" fill="#a9bdd6">ROOM</text><text x="20" y="58" font-size="17" font-weight="800" fill="#fff">'+plF(x.temp,0)+'°</text>';
  }else if(e.kind==='ref'){
    const t=x.temp, lim=e.hi||41, col=eqTempCol(t,lim-15,lim+8), frz=lim<=10;
    s+='<rect x="18" y="14" width="150" height="86" rx="5" fill="url(#eqBox)" stroke="#e9f0f8"/>';
    for(let i=1;i<4;i++) s+='<line x1="'+(18+i*37.5)+'" y1="14" x2="'+(18+i*37.5)+'" y2="100" stroke="#93a6bd"/>';
    s+='<rect x="62" y="28" width="44" height="72" rx="3" fill="#c7d4e2" stroke="#7d91aa"/><rect x="98" y="58" width="4" height="14" rx="2" fill="#5d6f86"/>';
    s+='<rect x="70" y="36" width="28" height="16" rx="2" fill="#0b1a33"/><text x="84" y="48" text-anchor="middle" font-size="10" font-weight="800" fill="'+col+'">'+(t==null?'--':plF(t,0))+'</text>';
    if(frz) for(let i=0;i<5;i++) s+='<text class="eq-frost" style="animation-delay:'+(i*.45)+'s" x="'+(28+i*28)+'" y="'+(24+(i%2)*62)+'" font-size="10" fill="#e9f6ff">✱</text>';
    // thermometer
    const k=t==null?0:plClamp((t-(lim-25))/40,0,1);
    s+='<rect x="196" y="12" width="16" height="78" rx="8" fill="#0b1a33" stroke="#8DB8E0"/><circle cx="204" cy="94" r="12" fill="'+col+'" stroke="#8DB8E0"/>';
    s+='<rect x="200" y="'+(86-70*k).toFixed(1)+'" width="8" height="'+(70*k+4).toFixed(1)+'" rx="4" fill="'+col+'" style="transition:all .8s"/>';
    const ly=(86-70*plClamp((lim-(lim-25))/40,0,1)).toFixed(1); s+='<line x1="190" y1="'+ly+'" x2="218" y2="'+ly+'" stroke="#ffc53d" stroke-dasharray="3 2"/><text x="222" y="'+(+ly+4)+'" font-size="9" fill="#ffd77a">'+lim+'°</text>';
  }else{
    const dmp=x.damper==null?null:x.damper/100;
    s+='<rect x="10" y="20" width="150" height="80" rx="6" fill="#13294b" stroke="#5d7aa3"/>';
    s+='<rect x="18" y="28" width="60" height="18" rx="3" fill="#e2603a" opacity=".55"/><text x="48" y="41" text-anchor="middle" font-size="9" fill="#fff">HOT DECK</text>';
    s+='<rect x="18" y="74" width="60" height="18" rx="3" fill="#3d8fd6" opacity=".55"/><text x="48" y="87" text-anchor="middle" font-size="9" fill="#fff">COLD DECK</text>';
    if(dmp!=null){ const ang=-60+120*(1-dmp); s+='<g transform="rotate('+ang.toFixed(0)+' 96 60)" style="transition:transform .8s"><rect x="94" y="40" width="4" height="40" rx="2" fill="#cfe0f5"/></g><circle cx="96" cy="60" r="4" fill="#fff"/>'; }
    s+='<path class="ah-flow'+(eqAir(e)?' on':'')+'" style="stroke:'+(x.sat!=null&&x.sat>80?'#ffb39a':'#bfe0ff')+'" d="M100 60 L156 60"/>';
    s+='<rect x="172" y="20" width="78" height="80" rx="6" fill="#18325a" stroke="#5d7aa3"/><text x="211" y="40" text-anchor="middle" font-size="9" fill="#a9bdd6">ROOM</text>';
    s+='<text x="211" y="64" text-anchor="middle" font-size="20" font-weight="800" fill="#fff">'+(x.space==null?'--':plF(x.space,0)+'°')+'</text>';
    s+='<text x="211" y="82" text-anchor="middle" font-size="9" fill="#a9bdd6">'+(x.space_sp==null?'':'set '+plF(x.space_sp,0)+'°')+'</text>';
    if(e.discovered&&x.space==null) s+='<circle class="eq-led" cx="150" cy="28" r="4" fill="#5ee6a0"/>';
  }
  return s+'</svg>';
}
/* Commons Raypak: boiler with flame, boiler pump and the loop to the building */
function eqRaypakSvg(x){
  const n=v=>v==null||v===''||isNaN(+v)?null:+v, T=v=>v==null?'--':Math.round(v)+'°';
  const fire=n(x.fire), err=n(x.err), flow=n(x.flow);
  const bad=err!=null&&err>=1&&!(fire>2), on=fire!=null&&fire>2&&!bad;
  const pumpOn=n(x.pump)!=null?n(x.pump)>=1:flow!=null?flow>1:on;
  const outT=n(x.blr_hws)!=null?n(x.blr_hws):n(x.sys_supply), inT=n(x.blr_hwr)!=null?n(x.blr_hwr):n(x.bldg_return);
  const pipe=(d,col)=>'<path d="'+d+'" fill="none" stroke="#071226" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>'+
    '<path d="'+d+'" fill="none" stroke="'+col+'" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'+
    '<path class="blr-flow'+(pumpOn?'':' stop')+'" d="'+d+'" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="2"/>';
  let s='';
  // flue and steam
  s+='<rect x="36" y="2" width="12" height="18" fill="#7d8b9c"/>';
  if(on) s+=[0,1,2].map(i=>'<circle class="blr-steam" style="animation-delay:'+(i*.8)+'s" cx="42" cy="2" r="5" fill="#c7d3e0"/>').join('');
  // pipes: supply out the top, return through the boiler pump
  s+=pipe('M80 34 L194 34',eqTempCol(outT,90,150));
  s+=pipe('M194 88 L80 88',eqTempCol(inT,90,150));
  // cabinet
  s+='<rect x="10" y="18" width="72" height="86" rx="7" fill="url(#eqMetal)" stroke="'+(bad?'#ff5a47':'#5d7aa3')+'" stroke-width="'+(bad?2.5:1)+'"/>';
  s+='<rect x="16" y="24" width="60" height="15" rx="3" fill="#071226"/>';
  s+='<text x="46" y="35" text-anchor="middle" font-size="8.5" font-weight="800" fill="'+(bad?'#ff6b5a':on?'#ffcf8a':'#7CFF8E')+'">'+(bad?'ERROR '+Math.round(err):on?'FIRING '+Math.round(fire)+'%':fire==null&&x.sys_supply==null?'NO DATA':'STANDBY')+'</text>';
  s+='<rect x="22" y="46" width="48" height="38" rx="5" fill="#120a05" stroke="#55657a" stroke-width="2"/>';
  if(on){ const k=Math.max(.45,Math.min(1,fire/100));
    s+='<g transform="translate(46,82) scale('+k.toFixed(2)+')"><path class="pl-flame" d="M-14 0 C-16 -14 -6 -18 -8 -30 C0 -22 6 -18 4 -8 C8 -12 10 -16 12 -22 C16 -12 16 -4 14 0Z" fill="#ff8a2a"/>'+
      '<path class="pl-flame pl-flame2" d="M-8 0 C-9 -9 -2 -12 -3 -20 C3 -14 6 -10 5 -4 C7 -6 8 -9 9 -12 C11 -6 10 -2 8 0Z" fill="#ffd25e"/></g>'; }
  s+='<text x="40" y="98" text-anchor="middle" font-size="8" font-weight="700" fill="#cfe0f5">RAYPAK</text>';
  s+='<circle cx="72" cy="95" r="3.5" fill="'+(bad?'#ff5a47':on?'#ffb347':'#4ee08f')+'"/>';
  // pipe temps
  s+='<text x="138" y="27" text-anchor="middle" font-size="9" fill="#ffd2bf">outlet '+T(outT)+'</text>';
  s+='<text x="164" y="81" text-anchor="middle" font-size="9" fill="#bfe0ff">inlet '+T(inT)+'</text>';
  // boiler pump
  s+='<circle cx="118" cy="88" r="10" fill="'+(pumpOn?'#1F7A56':'#4a5a70')+'" stroke="#0b1a33" stroke-width="2"/>';
  s+='<g class="eq-wheel'+(pumpOn?'':' stop')+'"><line x1="111" y1="88" x2="125" y2="88" stroke="#e6f4ff" stroke-width="2"/><line x1="118" y1="81" x2="118" y2="95" stroke="#e6f4ff" stroke-width="2"/></g>';
  s+='<text x="118" y="108" text-anchor="middle" font-size="8.5" fill="#a9bdd6">pump '+(x.pump==null?'--':pumpOn?'ON':'OFF')+(flow!=null?' · '+(Math.round(flow*10)/10)+' gpm':'')+'</text>';
  // the building loop
  s+='<rect x="194" y="14" width="60" height="90" rx="6" fill="#18325a" stroke="#5d7aa3"/>';
  s+='<text x="224" y="28" text-anchor="middle" font-size="8.5" fill="#a9bdd6">COMMONS</text>';
  s+='<text x="224" y="52" text-anchor="middle" font-size="19" font-weight="800" fill="#fff">'+T(n(x.sys_supply))+'</text>';
  s+='<text x="224" y="64" text-anchor="middle" font-size="8.5" fill="#a9bdd6">'+(x.sys_sp==null?'system supply':'target '+T(n(x.sys_sp)))+'</text>';
  s+='<text x="224" y="80" text-anchor="middle" font-size="8.5" fill="#ffd2bf">to bldg '+T(n(x.bldg_supply))+'</text>';
  s+='<text x="224" y="94" text-anchor="middle" font-size="8.5" fill="#bfe0ff">from '+T(n(x.bldg_return))+'</text>';
  return s;
}
function eqReadout(e){
  const x=e.v||{}, T=v=>v==null?'--':plF(v,0)+'°', P=v=>v==null?'--':Math.round(v)+'%';
  if(e.kind==='fcu'){ const sp=x.htg_sp!=null&&x.clg_sp!=null?plF(x.htg_sp,0)+'/'+plF(x.clg_sp,0)+'°':x.htg_sp!=null?T(x.htg_sp):x.clg_sp!=null?T(x.clg_sp):T(x.space_sp);
    return [['Space',x.space!=null&&(x.space<10||x.space>120)?'BAD':T(x.space)],[x.htg_sp!=null&&x.clg_sp!=null?'Heat/cool set':'Setpoint',sp],['Discharge',T(x.sat)]]; }
  if(e.kind==='ef') return [['Command',x.cmd==null?'--':x.cmd?'ON':'OFF'],['Status',x.status==null?'--':x.status?'RUNNING':'OFF'],x.temp!=null?['Room',T(x.temp)]:['BAS device',e.dev==null?'by name':String(e.dev)]];
  if(e.kind==='ref') return [['Box',T(x.temp)],['Limit',e.hi?e.hi+'°':'--'],['Setpoint',T(x.sp)]];
  if(e.kind==='raypak') return [['Supply',T(x.sys_supply)],['Firing',P(x.fire)],['Error',x.err==null?'--':+x.err>=1?String(Math.round(x.err)):'none']];
  return [['Space',T(x.space)],['Supply',(x.sat==null&&x.sat_calc!=null?'≈'+T(x.sat_calc):T(x.sat))],['Damper',P(x.damper)]];
}
const EQ_ST={bad:'ALARM',warn:'CHECK',run:'RUNNING',np:'NOT PROVEN',dead:'OFFLINE',off:'OFF',none:'NO DATA'};
function eqCard(e,i){
  return '<div class="eqc" id="eq-'+e.id.replace(/[^\w]/g,'_')+'" style="animation-delay:'+(i*40)+'ms" onclick="eqOpen(\''+e.id+'\')"></div>';
}
function eqCardInner(e,st){
  return '<div class="hd"><span class="tg">'+esc(e.tag)+'</span><span class="chip">'+(e.kind==='ref'&&st==='run'?'OK':e.kind==='zone'&&st==='off'?'NO AIR':EQ_ST[st])+'</span></div><div class="nm">'+esc(e.name)+'</div>'+(typeof suTag==='function'&&(e.kind==='fcu'||e.kind==='zone')&&e.ts&&!(e.v||{}).offline?suTag(suOcc((e.v||{}).occ)):'')+(window.H3?H3.holder('eq',e.id):'')+eqSvg(e,false)+eqBadge(e,false)+
    '<div class="rd">'+eqReadout(e).map(([l,v])=>'<div>'+l+'<b>'+v+'</b></div>').join('')+'</div>'+(e.verify?'<span class="vf">dev # to verify</span>':'');
}

/* ---------- views ---------- */
function eqViewHtml(view){
  if(view==='bas') return '<div id="eqBas"><div class="dim">Loading BAS devices…</div></div>';
  const kind=EQ_VIEWS[view], list=eqList().filter(e=>e.kind===kind);
  return '<div class="ahsum" id="eqSum"></div><div id="eqGap"></div>'+(kind==='fcu'&&PLMODE!=='demo'?'<div class="acts" style="margin:0 0 10px"><button class="btn-2" onclick="eqFcuAudit()">Point check</button></div>':kind==='ef'&&PLMODE!=='demo'?'<div class="acts" style="margin:0 0 10px"><button class="btn-2" onclick="eqEfAudit()">Point check and mapping</button></div>':'')+'<div class="ahgrid" id="eqGrid">'+list.map(eqCard).join('')+'</div>'+
    '<div class="dim" style="font-size:12.5px;margin-top:10px">'+(PLMODE==='demo'?'Demo values start from the Compass findings in October and November.':'Values come from the BAS scanner on the plant gateway.')+
    (list.some(e=>e.verify)?' "Dev # to verify" means the BAS device number came from the numbering pattern and should be checked on its Compass page.':'')+'</div>';
}
function eqRefresh(view,A){
  if(view==='bas') return;
  const kind=EQ_VIEWS[view]; const list=eqVals().filter(e=>e.kind===kind); let c={run:0,alarm:0,off:0,none:0};
  list.forEach(e=>{ const st=eqState(e,A), el=$('eq-'+e.id.replace(/[^\w]/g,'_')); if(!el) return;
    if(st==='bad'||st==='warn'||st==='dead')c.alarm++; else c[st]=(c[st]||0)+1;
    el.className='eqc st-'+st+(el.classList.contains('h3on')?' h3on':''); el.innerHTML=eqCardInner(e,st); });
  const sm=$('eqSum'); if(sm) sm.innerHTML='<div><b>'+list.length+'</b><span>'+esc(EQ_TITLE[kind])+'</span></div><div><b>'+c.run+'</b><span>'+(kind==='ref'?'In range':kind==='fcu'||kind==='ef'?'Fans proven':'Running')+'</span></div><div><b style="color:'+(c.alarm?'var(--rose)':'var(--mint)')+'">'+c.alarm+'</b><span>Need a look</span></div><div><b>'+(c.off+c.none+(c.np||0))+'</b><span>Off'+(c.np?' / not proven':'')+(c.none?' / no data':'')+'</span></div>';
  if($('eqGap')) $('eqGap').innerHTML=(kind==='fcu'||kind==='ef')&&PLMODE!=='demo'?fanGapHtml(list):'';
  if(EQSEL&&$('eqDet')) eqDetRefresh(A);
}
async function eqBasLoad(){
  const el=$('eqBas'); if(!el) return;
  let d=null; try{ d=await api('/plant/bas'); }catch(e){}
  const devs=d&&d.devices||[];
  const known={}; (d&&d.known||eqList()).forEach(k=>{ if(k.dev!=null) known[k.dev]=known[k.dev]?known[k.dev]+', '+k.tag:k.tag; });
  const ahu=typeof ahuMeta==='function'?ahuMeta():[]; ahu.forEach(a=>known[a.dev]=a.tag);
  known[120]='Plant controller (VLX)'; known[5001]='York chiller'; known[505002]='Tower VFD';
  let h='<div class="panel"><div class="eyebrow">Every BAS device</div>';
  if(!devs.length){
    h+='<p style="font-size:14px;margin-top:0">No scan has come in yet. Once the BAS scanner runs on the plant PC, every controller it finds is listed here with all of its points and live values. These are the devices Clubhouse IQ already expects:</p>'+
      '<table class="eqpts"><tbody>'+Object.entries(known).sort((a,b)=>a[0]-b[0]).map(([dv,t])=>'<tr><td class="ob">'+dv+'</td><td>'+esc(t)+'</td></tr>').join('')+'</tbody></table>';
  }else{
    h+='<p class="dim" style="font-size:13px;margin-top:0">'+devs.length+' devices, '+devs.reduce((s,x)=>s+x.points,0).toLocaleString()+' points. Tap a device for every point and its live value.</p>'+
      '<table class="eqpts"><tbody>'+devs.map(x=>'<tr onclick="eqDevSheet('+x.dev+')" style="cursor:pointer"><td class="ob">'+x.dev+'</td><td><b>'+esc(x.name||'Device '+x.dev)+'</b><div class="dim" style="font-size:11.5px">'+esc([known[x.dev],x.model].filter(Boolean).join(' · '))+'</div></td><td class="n">'+x.points+' pts<div class="dim" style="font-size:11px">'+(x.last_seen?plAgo(x.last_seen):'')+'</div></td></tr>').join('')+'</tbody></table>';
  }
  el.innerHTML=h+'</div>';
}
async function eqDevSheet(dev){
  let d; try{ d=await api('/plant/bas/'+dev); }catch(e){ toast(e.message); return; }
  const pts=d.points||[];
  sheet((d.device&&d.device.name)||('Device '+dev),'BAS device '+dev+(d.device&&d.device.address?' · '+d.device.address:''),
    '<div class="panel"><input id="eqPtQ" placeholder="Filter points" oninput="eqPtFilter()" style="width:100%;margin-bottom:8px"><table class="eqpts" id="eqPtT"><tbody>'+
    pts.map(p=>'<tr data-q="'+esc((p.obj+' '+p.name).toLowerCase())+'"><td class="ob">'+esc(p.obj)+'</td><td>'+esc(p.name)+'</td><td class="n">'+eqFmtPt(p)+'</td></tr>').join('')+'</tbody></table></div>');
}
function eqPtFilter(){ const q=($('eqPtQ').value||'').toLowerCase(); document.querySelectorAll('#eqPtT tr').forEach(r=>r.style.display=r.dataset.q.includes(q)?'':'none'); }
function eqFmtPt(p){ if(p.value==null) return '<span class="dim">'+esc(p.text||'--')+'</span>'; const b=/^(BI|BO|BV)/.test(p.obj); return b?(p.value?'ON':'OFF'):(Math.round(p.value*10)/10)+' '+esc(p.units||''); }

/* ---------- fan coil point check (12/22) ----------
   For each fan coil: which BAS point feeds each reading, readings with no
   point, readings whose value doesn't look like what they are, and the
   unused points that look like a setpoint, temperature, valve or fan. A
   manager fixes one on the unit's sheet (BAS points, role next to the point). */
async function eqFcuAudit(){
  let d; try{ d=await api('/plant/fcu-audit'); }catch(e){ toast(e.message); return; }
  const roles=d.roles||[], lab=k=>(roles.find(r=>r[0]===k)||[,k])[1], unit=k=>(roles.find(r=>r[0]===k)||[,,''])[2];
  const fv=(k,v)=>v==null?'--':/^(occ|fan_cmd|fan_status|fan_fail|dehum)$/.test(k)?(+v>=1?'ON':'OFF'):plF(v,unit(k)==='%'?0:1)+(unit(k)&&!/^(occ|fan)/.test(k)?unit(k):'');
  const fc=d.fcus||[], nOdd=fc.filter(f=>f.odd.length||f.name_mismatch).length, nNone=fc.filter(f=>!f.points).length;
  let h='<div class="panel"><p style="font-size:14px;margin-top:0">'+fc.length+' fan coils. '+(nNone?nNone+' with no points from the BAS yet. ':'')+(nOdd?nOdd+' with a reading to check.':'Every mapped reading looks believable.')+'</p>'+
    '<p class="dim" style="font-size:12.5px">A wrong or blank reading is fixed on the unit: tap it, then under BAS points pick the reading next to the right point.</p></div>';
  fc.forEach(f=>{
    const bad=new Set(f.odd), hdr=esc(f.tag)+' · '+esc(f.name)+' <span class="dim" style="font-weight:400">BAS '+f.dev+(f.device&&f.device.name?' "'+esc(f.device.name)+'"':'')+'</span>';
    h+='<div class="panel"><div class="eyebrow" style="cursor:pointer" onclick="eqOpen(\''+f.id+'\')">'+hdr+'</div>';
    if(f.name_mismatch) h+='<div class="plalm pl-warn"><p>The controller at BAS '+f.dev+' calls itself "'+esc(f.device.name)+'", not '+esc(f.tag)+'. The device number for '+esc(f.tag)+' may be wrong.</p></div>';
    if(!f.points){ h+='<div class="dim" style="font-size:13px">No points from this controller yet'+(f.verify?' (its device number came from the numbering pattern and may be wrong)':'')+'.</div></div>'; return; }
    h+='<table class="eqpts"><tbody>'+roles.map(([k])=>{ const r=f.roles[k];
      return '<tr'+(bad.has(k)?' style="background:rgba(255,197,61,.12)"':'')+'><td>'+esc(lab(k))+'</td>'+(r?'<td class="ob">'+esc(r.obj)+'</td><td>'+esc(r.name)+(r.manual?' <span class="dim">(set by a manager)</span>':'')+'</td><td class="n">'+fv(k,r.value)+(bad.has(k)?' ⚠':'')+'</td>':'<td class="ob">--</td><td class="dim">No point found</td><td></td>')+'</tr>'; }).join('')+'</tbody></table>';
    if(f.unused.length) h+='<details style="margin-top:6px"><summary class="dim" style="font-size:12.5px;cursor:pointer">'+f.unused.length+' other points that look like readings</summary><table class="eqpts"><tbody>'+
      f.unused.map(p=>'<tr><td class="ob">'+esc(p.obj)+'</td><td>'+esc(p.name)+'</td><td class="n">'+(p.value==null?'--':plF(p.value,1)+' '+esc(p.units||''))+'</td></tr>').join('')+'</tbody></table></details>';
    h+='</div>';
  });
  sheet('Fan coil point check','Which BAS point feeds each fan coil reading',h);
}

/* ---------- detail ---------- */
async function eqOpen(id){
  EQSEL=id; const e=eqVals().find(x=>x.id===id); if(!e) return;
  const wr=!(ME&&(ME.role==='viewer'||ME.role==='staff'));
  sheet(e.tag+' · '+e.name,[e.building,e.dev!=null?'BAS '+e.dev:'found by name on the BAS',e.verify?'device number to verify':''].filter(Boolean).join(' · '),
    '<div class="eqbig">'+(window.H3?H3.holder('eq',e.id,true):'')+eqSvg(e,true).replace('<svg ','<svg id="eqBigSvg" ')+'<div id="eqDetFan"></div>'+'</div>'+
    (typeof suJump==='function'&&(e.kind==='fcu'||e.kind==='zone')?suJump():'')+
    '<div class="panel"><div class="eyebrow">Alarms</div><div id="eqDetAlm"></div></div>'+
    (typeof suPanel==='function'&&(e.kind==='fcu'||e.kind==='zone')?suPanel(e.id):'')+
    '<div class="panel"><div class="eyebrow">Readings</div><div class="pltiles" id="eqDetTiles"></div></div>'+
    '<div class="panel"><div class="plbar" style="justify-content:space-between;margin-bottom:6px"><div class="eyebrow" style="margin:0">Trend</div>'+plRangeHtml('eqChart')+'</div><div class="pllegend" id="eqLeg"></div><div class="plstats" id="eqStats"></div><div class="plchart" style="height:200px"><svg id="eqChart"></svg></div></div>'+
    eqChartPanels(e)+
    '<div class="panel"><div class="eyebrow">BAS points'+(typeof isMgr==='function'&&isMgr()?' and mapping':'')+'</div><div id="eqDetPts" class="dim" style="font-size:13px">'+(PLMODE==='demo'?'Shows every point on this device once the BAS scanner sends data.':'Loading…')+'</div></div>'+
    '<div class="acts" style="margin-bottom:12px">'+(wr?'<button class="btn" onclick="eqWo(\''+id+'\',this)">Make work order</button>':'')+'</div><div id="eqDet"></div>');
  eqDetRefresh(plAlarms()); eqChart(); if(PLMODE!=='demo') eqPts(id);
  if($('suBox')) suLoad(id,()=>eqOpen(id));
}
function eqDetRefresh(A){
  const e=eqVals().find(x=>x.id===EQSEL); if(!e||!$('eqDetTiles')) return;
  const big=$('eqBigSvg'); if(big){ big.outerHTML=eqSvg(e,true).replace('<svg ','<svg id="eqBigSvg" '); }
  if($('eqDetFan')) $('eqDetFan').innerHTML=eqBadge(e,true);
  const mine=A.filter(a=>String(a.rule||'').startsWith(e.id+'.'));
  $('eqDetAlm').innerHTML=mine.length?mine.map(r=>'<div class="plalm '+(r.level==='critical'?'':'pl-warn')+'"><h4>'+esc(r.title)+'</h4><p>'+esc(r.detail)+'</p><ul>'+(plEqChecks(r.rule)||[]).map(c=>'<li>'+esc(c)+'</li>').join('')+'</ul></div>').join(''):'<div class="dim" style="font-size:14px">No alarms.</div>';
  const roles=eqRoles(e.kind), x=e.v;
  $('eqDetTiles').innerHTML=(x.sat==null&&x.sat_calc!=null?plTile('Supply air (calculated)','≈'+plF(x.sat_calc,1),'°F'):'')+roles.map(([k,l,u])=>{ const v=x[k]; const onoff=/^(occ|fan_cmd|fan_status|fan_fail|cmd|status|fail|pump|dehum)$/.test(k); let t=v==null?'?':k==='occ'&&(+v===0||+v===1)?(+v?'Occupied':'Unoccupied'):(onoff?(+v>=1?'ON':'OFF'):k==='err'?(+v>=1?String(Math.round(v)):'none'):k==='fan_speed'?eqSpeedText(x):plF(v,u==='%'?0:1)); return plTile(e.sp_calc&&(k==='htg_sp'||k==='clg_sp')?l+(k==='htg_sp'?' (occupied − offset)':' (occupied + offset)'):l,t,u&&v!=null&&!onoff?u:''); }).join('');
  if(PLMODE==='demo') eqChart();
}
/* Exhaust fan point check: what feeds each fan, and a tap to map it. */
async function eqEfAudit(){
  sheet('Exhaust fan points','Which BAS point feeds each fan. Tap a fan to map it.','<div id="efAud"><span class="spin"></span></div>');
  const L=eqVals().filter(e=>e.kind==='ef'), R=await Promise.all(L.map(e=>api('/plant/equip/'+encodeURIComponent(e.id)).catch(()=>null)));
  if(!$('efAud')) return;
  $('efAud').innerHTML=L.map((e,i)=>{ const d=R[i]; return '<div class="panel" style="cursor:pointer" onclick="eqOpen(\''+e.id+'\')"><div class="eyebrow">'+esc(e.tag)+' · '+esc(e.name)+'</div>'+
    (d?'<table class="eqpts"><tbody>'+[['cmd','Command'],['status','Status (proof)'],['fail','BAS fan failure']].map(([k,l])=>{ const m=d.map[k], p=m&&d.points.find(q=>q.dev===m.dev&&q.obj===m.obj);
      return '<tr><td>'+l+'</td><td class="ob">'+(m?m.dev+' '+esc(m.obj):'--')+'</td><td>'+(p?esc(p.name):m?'':'<b style="color:var(--rose)">not mapped</b>')+'</td><td class="n">'+(p&&p.value!=null?(p.value>=1?'ON':'OFF'):'--')+'</td></tr>'; }).join('')+'</tbody></table>':'<div class="dim">Could not load.</div>')+'</div>'; }).join('');
}
let EQPTDEV={};
async function eqPts(id){
  const el=$('eqDetPts'); if(!el) return;
  let d; try{ d=await api('/plant/equip/'+encodeURIComponent(id)+(EQPTDEV[id]?'?dev='+EQPTDEV[id]:'')); }catch(e){ el.textContent=e.message; return; }
  const pts=d.points||[], map=d.map||{}, roles=d.roles||(id.startsWith('ahu.')?((PL&&PL.ahu_points)||[]).map(p=>[p.key,p.label,p.units]):eqRoles((eqList().find(x=>x.id===id)||{}).kind||'zone'));
  if(!pts.length){ el.textContent='No points from this device yet. It shows up after the BAS scanner reaches it.'; return; }
  const roleOf={}; Object.entries(map).forEach(([r,ref])=>{ if(ref) roleOf[ref.dev+':'+ref.obj]=r; });
  const mgr=typeof isMgr==='function'&&isMgr();
  const ctx=id, tr=typeof ptxStar==='function';
  el.className=''; el.innerHTML=(d.devices?'<label style="display:block;margin-bottom:8px">Controller <select style="max-width:100%" onchange="EQPTDEV[\''+id+'\']=this.value;eqPts(\''+id+'\')">'+d.devices.map(z=>'<option value="'+z.dev+'"'+(z.dev===d.dev?' selected':'')+'>'+z.dev+(z.name?' · '+esc(z.name):'')+'</option>').join('')+'</select></label>':'')+'<table class="eqpts"><tbody>'+pts.map(p=>{ const r=roleOf[p.dev+':'+p.obj]||'';
    const tk=r?id+'.'+r:(typeof ptxKeyOf==='function'?ptxKeyOf(p.dev,p.obj):''), rn=r?(roles.find(z=>z[0]===r)||[])[2]:'';
    return '<tr><td class="ob">'+esc(p.obj)+'</td><td>'+esc(p.name)+'</td><td class="n">'+eqFmtPt(p)+'</td>'+(tr?'<td style="width:46px">'+ptxStar(ctx,tk,p.name||p.obj,rn||p.units||'')+'</td>':'')+(mgr?'<td><select onchange="eqMap(\''+id+'\','+p.dev+',\''+p.obj+'\',this.value,\''+r+'\')"><option value="">—</option>'+roles.map(([k,l])=>'<option value="'+k+'"'+(k===r?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></td>':(r?'<td class="dim">'+esc((roles.find(z=>z[0]===r)||[,r])[1])+'</td>':'<td></td>'))+'</tr>'; }).join('')+'</tbody></table>'+
    (mgr?'<p class="dim" style="font-size:12px">Clubhouse IQ picks the points by name. If one is wrong, choose the right role next to the right point.</p>':'')+
    (tr?'<p class="dim" style="font-size:12px">Tap ☆ on any point to chart it below.</p>'+ptxBoxHtml(ctx):'');
  if(tr) ptxCharts(ctx,true);
}
async function eqMap(id,dev,obj,role,prev){
  try{
    if(prev&&prev!==role) await api('/plant/bas/map',{method:'POST',body:{eid:id,role:prev,dev:null,obj:null}});
    if(role) await api('/plant/bas/map',{method:'POST',body:{eid:id,role,dev,obj}});
    toast('Mapping saved'); await plRefreshData(); eqPts(id);
  }catch(e){ toast(e.message); }
}
// Trend series per kind. Fan coils (12/22) get three charts: temperatures
// (room, discharge, the heating and cooling setpoints in use), valves and fan,
// and the water reaching the coils when the unit carries those points.
function eqChartSets(e){
  const x=(e&&e.v)||{};
  if(e.kind==='fcu'){
    const sp=!e.sp_calc&&(x.htg_sp!=null||x.clg_sp!=null)?[['htg_sp','Heating setpoint','#e9a23b'],['clg_sp','Cooling setpoint','#7fb2e5']]:[['space_sp','Occupied setpoint','#9aa3ad']];
    return [{id:'eqChart',S:[['space','Space','#17325C'],['sat','Discharge','#1F7A56']].concat(sp)},
      {id:'eqChart2',S:[['chw_vlv','CHW valve %','#3d8fd6'],['hw_vlv','HW valve %','#e2603a'],['fan_status','Fan (on = 100)','#7a8796',100]],pct:true},
      {id:'eqChart3',S:[['hwst','HW supply','#d2452b'],['chwst','CHW supply','#3d8fd6']].concat(x.ewt!=null?[['ewt','Coil water','#8a6fd1']]:[])}];
  }
  const S=({ef:[['status','Status (on=1)','#1F7A56'],['temp','Room','#e2603a']],
    ref:[['temp','Box','#3d8fd6']],raypak:[['sys_supply','System supply','#e2603a'],['bldg_return','From building','#3d8fd6'],['sys_sp','Target','#9aa3ad']],
    hwplant:[['hws','HW supply','#d2452b'],['hwr','HW return','#e9a23b'],['hws_sp','Setpoint','#9aa3ad']],dhw:[['tank','Tank','#e2603a'],['tank_sp','Setpoint','#9aa3ad']],zone:[['space','Space','#17325C'],['sat','Supply','#e2603a'],['space_sp','Setpoint','#9aa3ad']]})[e.kind]||[['space','Space','#17325C']];
  if(e.kind==='zone'&&x.sat==null&&x.sat_calc!=null){ const i=S.findIndex(z=>z[0]==='sat'); if(i>=0) S[i]=['sat_calc','Supply (calculated)','#e2603a']; }
  return [{id:'eqChart',S}];
}
// The first chart's panel is in eqOpen; fan coils add two more.
function eqChartPanels(e){
  if(e.kind!=='fcu') return '';
  const p=(id,t,h)=>'<div class="panel"><div class="eyebrow">'+t+'</div><div class="pllegend" id="'+id+'Leg"></div><div class="plstats" id="'+id+'Stats"></div><div class="plchart" style="height:'+h+'px"><svg id="'+id+'"></svg></div></div>';
  return p('eqChart2','Valves and fan',170)+p('eqChart3','Water to the coils',150);
}
async function eqChart(){
  const e0=eqList().find(x=>x.id===EQSEL); if(!e0||!$('eqChart')) return;
  const e=eqVals().find(x=>x.id===EQSEL)||e0;
  for(const set of eqChartSets(e)){
    const leg=set.id==='eqChart'?'eqLeg':set.id+'Leg', st=set.id==='eqChart'?'eqStats':set.id+'Stats';
    if(!$(set.id)) continue;
    const TD=await plTrendData(set.S.map(([k,,,sc])=>[k,e.id+'.'+k,sc]),EQHIST[e.id],v=>v>-100);
    // demo rows are scaled here; live rows are scaled in plTrendData
    if(PLMODE==='demo') set.S.forEach(([k,,,sc])=>{ if(sc) TD.series[k]=(TD.series[k]||[]).map(([t,v])=>[t,v*sc]); });
    eqDrawChart(set.id,leg,st,set.S,TD,{hi:set.id==='eqChart'?e.hi:null,pct:set.pct,prev:set.id==='eqChart'});
  }
}
function eqDrawChart(id,legId,statsId,S,TD,o){
  const svg=$(id); if(!svg) return;
  const series=TD.series, lab=x=>plTLab(x);
  if($(legId)){ $(legId).innerHTML=S.map(([,n,c])=>'<span><i style="background:'+c+'"></i>'+n+'</span>').join('');
    if(o.prev&&TD.prev.length>1) $(legId).innerHTML+='<span class="prev"><i></i>'+esc(S[0][1])+', '+esc(TD.prevName.toLowerCase())+'</span>'; }
  if($(statsId)) $(statsId).innerHTML=plStatsHtml(S.filter(z=>!z[3]),series);
  const W=svg.clientWidth||600,H=svg.clientHeight||200,all=S.flatMap(([k])=>series[k]||[]);
  if(all.length<2){ svg.innerHTML='<text x="20" y="40" fill="var(--dim)" font-size="14">No readings in this window yet.</text>'+(id==='eqChart3'?'<text x="20" y="62" fill="var(--dim)" font-size="12">Shows once this unit has a water temperature point.</text>':''); return; }
  const xs=all.map(p=>p[0]),x0=Math.min(...xs),x1=Math.max(...xs);
  const pv=o.prev?TD.prev.filter(p=>p[0]>=x0&&p[0]<=x1):[];
  let lo=Math.min(...all.map(p=>p[1]),...pv.map(p=>p[1])),hi=Math.max(...all.map(p=>p[1]),...pv.map(p=>p[1]));
  if(o.hi){hi=Math.max(hi,o.hi+2)} if(o.pct){lo=Math.min(lo,0);hi=Math.max(hi,100)}
  const pad=o.pct?0:((hi-lo)*.1||2); lo-=pad; hi+=pad;
  const L=34,R=8,T=8,B=24,X=v=>L+(W-L-R)*(v-x0)/((x1-x0)||1),Y=v=>T+(H-T-B)*(1-(v-lo)/((hi-lo)||1));
  let g=''; for(let i=0;i<=4;i++){ const v=lo+(hi-lo)*i/4; g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v)+'" y2="'+Y(v)+'" stroke="var(--edge)"/><text x="'+(L-5)+'" y="'+(Y(v)+4)+'" text-anchor="end" font-size="11" fill="var(--dim)">'+v.toFixed(0)+'</text>'; }
  if(o.hi) g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(o.hi)+'" y2="'+Y(o.hi)+'" stroke="#e0a23a" stroke-dasharray="5 4"/>';
  for(let i=0;i<=3;i++){ const v=x0+(x1-x0)*i/3; g+='<text x="'+X(v)+'" y="'+(H-6)+'" text-anchor="'+(i===0?'start':i===3?'end':'middle')+'" font-size="11" fill="var(--dim)">'+esc(lab(PLMODE==='demo'?Math.round(v):v))+'</text>'; }
  if(o.prev) g+=plPrevLine(TD.prev,X,Y,x0,x1);
  S.forEach(([k,,c,sc])=>{ const s=series[k]||[]; if(s.length>1) g+='<polyline fill="none" stroke="'+c+'" stroke-width="'+(sc?1.6:2.2)+'"'+(/_sp$/.test(k)?' stroke-dasharray="6 4"':'')+' points="'+s.map(p=>X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join(' ')+'"/>'; });
  svg.innerHTML=g;
}
function eqWo(id,btn){ return woOnce('eq.'+id,btn,()=>eqWoGo(id)); }
async function eqWoGo(id){
  const e=eqVals().find(x=>x.id===id); if(!e) return;
  const demo=PLMODE==='demo';
  const mine=plAlarms().filter(a=>String(a.rule||'').startsWith(id+'.'));
  const desc=(mine.length?mine.map(r=>r.title+': '+r.detail+'\nChecks:\n'+(plEqChecks(r.rule)||[]).map(c=>'- '+c).join('\n')).join('\n\n')+'\n\n':'')+
    'BAS readings: '+eqRoles(e.kind).map(([k,l,u])=>e.v[k]==null?'':l+' '+plF(e.v[k],u==='%'?0:1)+(u||'')).filter(Boolean).join(', ')+'.'+(demo?'\n\n(Raised from simulated plant data. The plant gateway was not reporting when this was made.)':'');
  try{
    const r=await api('/workorders',{method:'POST',body:{title:(mine[0]?mine[0].title:e.tag+' '+e.name+' check').slice(0,160),building:e.building||'',location:e.tag+' · '+e.name,
      category:e.kind==='ref'?'Kitchen':'HVAC',alarm_ids:demo?[]:mine.map(m=>m.id),problem:'equip:'+(demo?'demo ':'')+id,priority:'auto',priority_hint:mine.length?(mine.some(m=>m.level==='critical')?'high':'normal'):'',description:desc}});
    woMadeFromAlert(r.workorder,r); plRefreshData();
  }catch(err){ toast(err.message); }
}

async function plRefreshData(){ try{ PL=await api('/plant'); }catch(e){} plRefresh(); }
