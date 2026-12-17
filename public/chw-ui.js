/* Plant > Controls > Chilled water system.
   Plant-level actions: manual run / auto / hold off for the chiller, PHX-1
   heat exchanger enable / disable / force, CHW system enable / disable, and
   release every hold. Each action is a short sequence the server queues
   (controls.js SEQS); the HVAC PC writes the steps in order, waiting for pump
   flow before the chiller, and stops the rest if a step fails.
   Demo: the same steps run against the plant simulation, sped up. */
(function(){
  const s=document.createElement('style');
  s.textContent=
  '.chw{background:var(--panel);border:1px solid var(--edge);border-radius:var(--r);padding:14px;margin-bottom:12px;box-shadow:var(--shadow)}'+
  '.chw h3{margin:0 0 2px;font-size:17px}.chw .sub{font-size:12.5px;color:var(--dim)}'+
  '.chwstat{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px;margin:12px 0}'+
  '.chwstat div{background:var(--deep);border:1px solid var(--edge);border-radius:12px;padding:8px 10px}'+
  '.chwstat span{display:block;font-size:11px;color:var(--dim);font-weight:700;text-transform:uppercase;letter-spacing:.03em}'+
  '.chwstat b{font-size:19px;font-weight:800;font-variant-numeric:tabular-nums}.chwstat b.ok{color:var(--mint)}.chwstat b.bad{color:var(--rose)}'+
  '.chwmode{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}.chwmode span{font-size:12.5px;font-weight:800;padding:5px 11px;border-radius:99px;background:var(--raised);color:var(--mid)}'+
  '.chwmode span.hot{background:#FBF1DC;color:#8A5A00}.chwmode span.ok{background:#E4F3EC;color:var(--mint)}.chwmode span.bad{background:#FBEBE9;color:var(--rose)}'+
  '.chwgrp{margin-top:12px}.chwgrp>.eyebrow{margin:0 2px 6px}'+
  '.chwbtns{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}'+
  '.chwbtn{border:1.5px solid var(--edge-lit);background:var(--deep);border-radius:12px;padding:10px 12px;text-align:left;cursor:pointer;min-height:56px;color:var(--text)}'+
  '.chwbtn b{display:block;font-size:14.5px}.chwbtn i{font-style:normal;font-size:11.5px;color:var(--dim)}'+
  '.chwbtn.cur{border-color:var(--ice);background:#E7EEF8}.chwbtn.warn b{color:var(--rose)}.chwbtn:disabled{opacity:.5;cursor:default}'+
  '.chwseq{border-top:1px solid var(--edge);padding:9px 0;font-size:13px}.chwseq:first-child{border-top:0}'+
  '.chwseq ol{margin:6px 0 0;padding-left:20px}.chwseq li{margin:2px 0}.chwseq .chip{font-size:10.5px;font-weight:800;padding:1px 8px;border-radius:99px;margin-left:4px}'+
  '.chwseq .pending{background:#FBF1DC;color:#8A5A00}.chwseq .sent{background:#FBF1DC;color:#8A5A00}.chwseq .done{background:#E4F3EC;color:var(--mint)}.chwseq .failed,.chwseq .expired{background:#FBEBE9;color:var(--rose)}.chwseq .cancelled{background:var(--raised);color:var(--mid)}'+
  '.chwsteps{margin:10px 0;padding:0;list-style:none}.chwsteps li{padding:7px 10px;border-left:3px solid var(--ice);background:var(--deep);border-radius:0 10px 10px 0;margin-bottom:6px;font-size:14px}.chwsteps li small{color:var(--dim);display:block;font-size:12px}';
  document.head.appendChild(s);
})();

let CHW_DEMO={flags:{},seqs:[]};
const CHW_MODE_TXT={auto:['Chiller on AHU demand',''],continuous:['Chiller runs continuously','hot'],manual:['Chiller in manual run','hot'],held_off:['Chiller held off','bad'],disabled:['CHW system disabled','bad']};
const CHW_PHX_TXT={auto:['PHX-1: BAS decides',''],disabled:['PHX-1 disabled','hot'],forced:['PHX-1 forced on','bad']};
const CHW_HOW={program:'BAS program checkbox',direct:'Holds outputs at priority 8',mixed:'Program and output holds'};

/* State in one shape, live or demo */
function chwState(){
  const C=CTL&&CTL.chw;if(!C)return null;
  if(!CTL.demo)return C;
  const V=plView(),O=(PLSIM&&PLSIM.ov)||{},F=CHW_DEMO.flags;
  const holds=['chiller_en','chw_pump','cw_pump','tower_fan_en','phx_cond_vlv','phx_chw_vlv'].filter(k=>O[k]!=null);
  let mode='auto';
  if(F.chw_sys_disable===1)mode='disabled';else if(O.chiller_en===0)mode='held_off';else if(F.chiller_manual===1||O.chiller_en===1)mode='manual';else if(F.chw_continuous===1)mode='continuous';
  const phx=F.phx_disable===1||O.phx_cond_vlv===0?'disabled':O.phx_chw_vlv===1?'forced':'auto';
  const L=k=>(ctlFind(k)||{}).label||k,st=(key,act,sec)=>({key,act,sec:sec||0,label:L(key)}),H=k=>O[k]!=null;
  const mk=(base,steps)=>Object.assign({},base,{steps,nothing:!steps.length,missing:[]});
  const pumps=sec=>['chw_pump','cw_pump'].filter(H).map(k=>st(k,'auto',sec));
  const A=Object.assign({},C.actions);
  A.chiller_auto=mk(A.chiller_auto,[...(F.chiller_manual===1?[st('chiller_manual','off')]:[]),...(H('chiller_en')?[st('chiller_en','auto')]:[]),...pumps(180)]);
  A.chiller_off=mk(A.chiller_off,[...(F.chiller_manual===1?[st('chiller_manual','off')]:[]),st('chiller_en','off'),...pumps(180)]);
  A.phx_enable=mk(A.phx_enable,[...(F.phx_disable===1?[st('phx_disable','off')]:[]),...['phx_cond_vlv','phx_chw_vlv'].filter(H).map(k=>st(k,'auto'))]);
  A.release_all=mk(A.release_all,[...(F.chiller_manual===1?[st('chiller_manual','off')]:[]),...['chiller_en','tower_fan_en','phx_cond_vlv','phx_chw_vlv'].filter(H).map(k=>st(k,'auto')),...pumps(H('chiller_en')?180:0)]);
  ['continuous_on','continuous_off','chw_disable','chw_enable'].forEach(k=>{if(A[k])A[k]=mk(A[k],A[k].steps)});
  return Object.assign({},C,{mode,phx,holds,actions:A,seqs:CHW_DEMO.seqs,
    plant:{run:V.run,fla:V.fla,chws:V.chws,chwr:V.chwr,gpm:V.flow,ecwt:V.ecwt,oa_wb:V.oaWb,phx:V.phx,chwp:V.chwp,cwp:V.cwp,fault:V.fault,sp:PLSIM?PLSIM.sp:44}});
}
function chwF(v,u){return v==null||isNaN(v)?'--':(+v).toFixed(u==='gpm'?0:1)+(u==='°F'?'°':u?' '+u:'')}

function chwPanelHtml(){
  const C=chwState();if(!C)return '';
  return '<div class="chw" id="chwPanel">'+chwPanelInner(C)+'</div>';
}
function chwPanelInner(C){
  const P=C.plant||{},ok=CTL.demo||(CTL.enabled&&CTL.can_write),A=C.actions||{};
  const m=CHW_MODE_TXT[C.mode]||CHW_MODE_TXT.auto,px=CHW_PHX_TXT[C.phx]||CHW_PHX_TXT.auto;
  let h='<h3>Chilled water system</h3><div class="sub">Run the chiller by hand, take PHX-1 in or out, or hand everything back to the BAS.</div>'+
    '<div id="chwStat">'+chwStatHtml(C)+'</div>'+
    '<div class="chwmode"><span class="'+m[1]+'">'+esc(m[0])+'</span><span class="'+px[1]+'">'+esc(px[0])+'</span>'+
    (C.holds&&C.holds.length?'<span class="hot">'+C.holds.length+' output'+(C.holds.length>1?'s':'')+' held by the app</span>':'<span class="ok">No app holds</span>')+'</div>';
  if(!CTL.demo&&!CTL.enabled)h+='<div class="dim" style="font-size:12.5px">Turn remote control on (top of this screen) to use these.</div>';
  const btn=(k,title,cur,cls)=>{const a=A[k];if(!a)return '';
    const sub=a.nothing?'Already in Auto':a.missing.length&&!CTL.demo?'Map: '+a.missing.join(', '):CHW_HOW[a.how]||'';
    const dis=!ok||(!CTL.demo&&(a.missing.length||a.nothing));
    return '<button class="chwbtn'+(cur?' cur':'')+(cls?' '+cls:'')+'" '+(dis?'disabled':'')+' onclick="chwAsk(\''+k+'\')"><b>'+esc(title)+'</b><i>'+esc(sub)+'</i></button>'};
  const mapped=k=>CTL.demo||(C.flags&&C.flags[k]&&C.flags[k].mapped);
  h+='<div class="chwgrp"><div class="eyebrow">Chiller</div><div class="chwbtns">'+
    btn('manual_run','Manual run',C.mode==='manual')+btn('chiller_auto','Auto',C.mode==='auto'||C.mode==='continuous')+btn('chiller_off','Hold off',C.mode==='held_off','warn')+
    (mapped('chw_continuous')?btn(C.flags&&C.flags.chw_continuous&&C.flags.chw_continuous.value===1||C.mode==='continuous'?'continuous_off':'continuous_on',
      C.mode==='continuous'?'Back to polling':'Run continuously',false):'')+'</div></div>';
  h+='<div class="chwgrp"><div class="eyebrow">PHX-1 heat exchanger</div><div class="chwbtns">'+
    btn('phx_enable','Enable',C.phx==='auto')+btn('phx_disable','Disable',C.phx==='disabled')+btn('phx_force','Force on (test)',C.phx==='forced','warn')+'</div></div>';
  if(mapped('chw_sys_disable'))h+='<div class="chwgrp"><div class="eyebrow">Whole CHW system</div><div class="chwbtns">'+
    btn('chw_enable','Enable',C.mode!=='disabled')+btn('chw_disable','Disable',C.mode==='disabled','warn')+'</div></div>';
  h+='<div class="chwgrp"><div class="chwbtns">'+btn('release_all','Release every hold to the BAS',false)+'</div></div>';
  if(!CTL.demo&&C.flags&&Object.values(C.flags).some(f=>!f.mapped))
    h+='<div class="note" style="margin-top:12px;font-size:12.5px"><b>Safest path</b> Map the Compass checkboxes under <b>CHW system program</b> below (Manual Run Chiller, Disable PHX-1, Disable CHW system). Then these buttons flip the BAS program\'s own switches and every interlock stays in the BAS. Until then they hold the pump, chiller and valve outputs directly.</div>';
  const S=(C.seqs||[]).slice(0,4);
  if(S.length)h+='<div class="chwgrp"><div class="eyebrow">Recent sequences</div>'+S.map(chwSeqHtml).join('')+'</div>';
  return h;
}
function chwStatHtml(C){
  const P=C.plant||{},dt=P.chwr!=null&&P.chws!=null?P.chwr-P.chws:null;
  const cell=(l,v,c)=>'<div><span>'+l+'</span><b class="'+(c||'')+'">'+v+'</b></div>';
  return '<div class="chwstat">'+
    cell('Chiller',P.fault?'FAULT':P.run?'RUN'+(P.fla!=null?' '+Math.round(P.fla)+'%':''):'OFF',P.fault?'bad':P.run?'ok':'')+
    cell('CHW supply',chwF(P.chws,'°F'),P.chws!=null&&P.chws>52?'bad':'')+
    cell('CHW return',chwF(P.chwr,'°F')+(dt!=null?'<small style="display:block;font-size:11px;color:var(--dim);font-weight:700">ΔT '+dt.toFixed(1)+'°</small>':''))+
    cell('Flow',chwF(P.gpm,'gpm'),P.gpm!=null&&P.gpm<150?'bad':'')+
    cell('Cond water',chwF(P.ecwt,'°F'),P.run&&P.ecwt!=null&&P.ecwt<55?'bad':'')+
    cell('Wet bulb',chwF(P.oa_wb,'°F'))+
    cell('PHX-1',P.phx?'ON':'OFF',P.phx?'ok':'')+'</div>';
}
function chwStepTxt(st){
  const c=ctlFind(st.key)||{label:st.label||st.key};
  const act=st.action?(st.action==='release'?'Auto':(+st.value>=.5?'ON':'OFF')):(st.act==='auto'?'Auto':st.act.toUpperCase());
  return esc(c.label)+' → <b>'+act+'</b>';
}
function chwSeqHtml(q){
  const open=q.steps.some(s=>s.status==='pending'||s.status==='sent');
  return '<div class="chwseq"><b>'+esc(q.seq_label||'Sequence')+'</b> <span class="dim">· '+esc(q.requested_by||'')+' '+esc(ctlAgo(q.created_at))+'</span>'+
    (open&&!CTL.demo?' <button class="btn-2" style="padding:3px 10px;min-height:28px;font-size:12px" onclick="chwStop(\''+q.seq+'\')">Stop</button>':'')+
    '<ol>'+q.steps.map(s=>'<li>'+chwStepTxt(s)+'<span class="chip '+s.status+'">'+esc(s.status==='pending'&&s.not_before&&Date.parse(s.not_before)>Date.now()?'in '+Math.ceil((Date.parse(s.not_before)-Date.now())/1000)+' s':s.status)+'</span>'+
      (s.result&&s.status!=='done'?'<div class="dim" style="font-size:12px">'+esc(s.result)+'</div>':'')+'</li>').join('')+'</ol></div>';
}

/* Demo warnings from the simulation (live warnings come from the server) */
function chwDemoCheck(name){
  const V=plView(),sp=PLSIM?PLSIM.sp:44,w=[];let block='';
  const start=['manual_run','direct_start','continuous_on'].includes(name);
  if(start&&V.chws!=null&&V.chws<sp+2)w.push('Chilled water is already '+V.chws.toFixed(1)+'°F. With little load the York may trip on low leaving temperature.');
  if(start&&V.phx)block='PHX-1 is in free cooling. Disable PHX-1 first.';
  if(name==='phx_force'&&V.run)block='The chiller is running. Hold it off first, or the evaporator loses flow.';
  if(name==='chiller_off'||name==='chw_disable')w.push('The building loses chilled water.');
  if(name==='chw_disable')w.push('The walk-in loses condenser water.');
  if(name==='phx_force')w.push('Watch CHW supply. If it climbs above 50°F, release.');
  return {warn:w,block};
}

function chwAsk(name){
  const C=chwState(),a=C&&C.actions[name];if(!a)return;
  const chk=CTL.demo?chwDemoCheck(name):{warn:a.warn||[],block:a.block||''};
  const canOver=CTL.demo||CTL.can_map;
  const steps=a.steps.map(st=>'<li>'+chwStepTxt(st)+'<small>'+(st.sec?'After '+(st.sec>=60?Math.round(st.sec/60*10)/10+' min':st.sec+' s'):'Right away')+
    (ctlFind(st.key)&&ctlFind(st.key).kind==='flag'?' · program checkbox':st.act==='auto'?' · releases priority 8':' · held at priority 8')+'</small></li>').join('');
  sheet(a.label,CTL.demo?'Demo · simulation only':CHW_HOW[a.how]||'',
    '<ul class="chwsteps">'+steps+'</ul>'+
    (chk.block?'<div class="note" style="background:#FBEBE9;color:var(--rose);margin:10px 0"><b>Stop</b> '+esc(chk.block)+'</div>'+
      (canOver?'<label style="display:flex;gap:8px;align-items:center;font-size:13.5px;margin:6px 0"><input type="checkbox" id="chwOver" style="width:auto;min-height:0"> I checked it at the plant. Send anyway.</label>':''):'')+
    chk.warn.map(t=>'<div class="note" style="background:#FBF1DC;color:#6B4A00;margin:8px 0"><b>Heads up</b> '+esc(t)+'</div>').join('')+
    '<label class="fl">Why</label><textarea id="ctlWhy" rows="2" placeholder="Comfort call, testing PHX-1, linkage not fixed..."></textarea>'+
    '<div class="ctlchips">'+['Comfort complaint','Event in the clubhouse','Testing','Troubleshooting','Mild weather','Back to normal'].map(t=>'<span onclick="$(\'ctlWhy\').value=\''+t+'\'">'+t+'</span>').join('')+'</div>'+
    '<button class="btn full" id="ctlGo" onclick="chwSend(\''+name+'\')">'+(CTL.demo?'Run in demo':'Send to the BAS')+'</button>'+
    '<div class="dim" id="ctlErr" style="margin-top:8px;font-size:13px">'+(CTL.demo?'':'The HVAC PC writes each step in order and reads it back. If a step fails, the rest are not sent.')+'</div>');
}
async function chwSend(name){
  const why=($('ctlWhy').value||'').trim();
  if(why.length<3){$('ctlErr').innerHTML='<span style="color:var(--rose)">Say why, so the log makes sense later.</span>';return}
  const C=chwState(),a=C.actions[name],chk=CTL.demo?chwDemoCheck(name):{block:a.block};
  const over=$('chwOver')&&$('chwOver').checked;
  if(chk.block&&!over){$('ctlErr').innerHTML='<span style="color:var(--rose)">'+esc(chk.block)+'</span>';return}
  if(CTL.demo){chwDemoRun(name,a,why);closeSheet();ctlDraw();return}
  $('ctlGo').disabled=true;
  try{CTL=await api('/plant/chw/'+name,{method:'POST',body:{reason:why,override_block:!!over}});closeSheet();toast('Sent. The HVAC PC runs the steps in order.');ctlDraw();ctlTimer()}
  catch(e){$('ctlGo').disabled=false;$('ctlErr').innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'}
}
async function chwStop(seq){
  if(!confirm('Stop this sequence? Steps already written stay as they are.'))return;
  try{CTL=await api('/plant/chw/seq/'+encodeURIComponent(seq)+'/cancel',{method:'POST'});ctlDraw()}catch(e){toast(e.message)}
}

/* Demo: run the steps against the simulation, 15x faster */
function chwDemoRun(name,a,why){
  const s=PLSIM;s.ov=s.ov||{};
  const q={seq:'demo-'+Date.now(),seq_label:a.label,requested_by:(ME&&ME.name)||'You',created_at:new Date().toISOString(),
    steps:a.steps.map(st=>({key:st.key,action:st.act==='auto'?'release':'write',value:st.act==='on'?1:0,status:'pending',not_before:new Date(Date.now()+st.sec*1000/15).toISOString()}))};
  CHW_DEMO.seqs.unshift(q);CHW_DEMO.seqs=CHW_DEMO.seqs.slice(0,6);
  plDemoLog('Controls: '+a.label+' ('+why+')');
  q.steps.forEach((st,i)=>setTimeout(()=>{
    const c=ctlFind(st.key)||{};
    if(c.kind==='flag')CHW_DEMO.flags[st.key]=st.value;
    else if(st.action==='release')delete s.ov[st.key];else s.ov[st.key]=st.value;
    st.status='done';
    if(name==='chiller_auto'||name==='release_all'){if(st.key==='chiller_en'||st.key==='chiller_manual')delete s.ov.chiller_en}
    ctlDraw();
  },Math.max(600*(i+1),Date.parse(st.not_before)-Date.now())));
}
/* Demo hook for plStep: program checkboxes and PHX-1 holds */
function chwDemoStep(s){
  const F=CHW_DEMO.flags,O=s.ov||{};
  if(F.chw_sys_disable===1){s.chwp=false;s.cwp=false;s.flow=0;if(s.run){s.run=false;plDemoLog('Chiller stopped: CHW system disabled')}return 'off'}
  if(F.phx_disable===1||O.phx_cond_vlv===0||O.phx_chw_vlv===0)s.phx=false;
  if(O.phx_chw_vlv===1&&O.phx_cond_vlv===1){s.phx=true;if(s.run){s.run=false;plDemoLog('Chiller stopped: PHX-1 forced on')}return 'phx'}
  if(F.chiller_manual===1&&!s.run&&!s.fault&&s.ar===0)return 'start';
  return '';
}
function chwRefresh(){const C=chwState(),e=$('chwStat');if(C&&e)e.innerHTML=chwStatHtml(C)}
