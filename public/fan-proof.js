/* Clubhouse IQ: is the fan really running? One answer for the cards, sheets,
   3D views, floor plans and counts. Same states as fanproof.js on the server.
   A fan is only drawn running when its status input proves it. A command by
   itself shows as not proven, with the wheel stopped. */
function fanState(x){
  x=x||{};
  if(x.fan_status!=null&&x.fan_status>=1)return 'proven';
  if(x.fan_fail!=null&&x.fan_fail>=1)return 'failed';
  if(x.fan_status!=null)return x.fan_cmd!=null&&x.fan_cmd>=1?'failed':'off';
  if(x.fan_cmd!=null)return x.fan_cmd>=1?'unproven':'off';
  return x.occ!=null&&x.occ>=1?'unproven':'none';
}
/* Called to run, proven or not: what the damper and valve drawings follow. */
function fanCalled(x){const s=fanState(x);return s==='proven'||s==='unproven'}
/* Exhaust fans name the same readings cmd, status and fail. */
function fanX(e){const x=(e&&e.v)||{};return e&&e.kind==='ef'?{fan_cmd:x.cmd,fan_status:x.status,fan_fail:x.fail}:x}
const FAN_LBL={proven:'FAN PROVEN',failed:'FAN NOT PROVEN',off:'FAN OFF',unproven:'NO FAN PROOF',none:'NO FAN DATA'};
const FAN_WHY={
  proven:'The fan status input reads on.',
  failed:'The fan should be running and is not proven. Check the fan, then its status switch.',
  off:'Not commanded on, and the status is off.',
  unproven:'Called to run, but no status reading confirms it. Pick the fan status point under BAS points below.',
  none:'No fan command or status reading from this unit.'};
function fanBadge(x,why){
  const s=fanState(x);
  return '<div class="fanpf f-'+s+'"><i></i><b>'+FAN_LBL[s]+'</b>'+(why?'<span>'+esc(FAN_WHY[s])+'</span>':'')+'</div>';
}
/* Units that cannot alarm on a fan failure because nothing proves the fan. */
function fanGapHtml(list){
  const g=list.filter(u=>u.v&&fanX(u).fan_status==null&&(u.ts||u.kind==='ef'));
  return g.length?'<div class="fangap"><b>No fan status reading: '+g.map(u=>esc(u.tag)).join(', ')+'</b><br>A fan failure on '+(g.length===1?'this unit':'these units')+' only alarms if the BAS has a fan failure point. Run the point check below to find the status point.</div>':'';
}
(function(){
  const s=document.createElement('style');
  s.textContent=
  '.fanpf{display:flex;flex-wrap:wrap;align-items:center;gap:7px;margin:6px 0 8px;padding:5px 9px;border-radius:8px;background:rgba(255,255,255,.07);color:#cfe0f5;font-size:12px}'+
  '.fanpf i{width:10px;height:10px;border-radius:50%;background:#8592a3;flex:none}.fanpf b{font-weight:800;letter-spacing:.3px}.fanpf span{flex-basis:100%;font-size:12.5px;line-height:1.4}'+
  '.fanpf.f-proven i{background:#4ee08f;box-shadow:0 0 7px #4ee08f}.fanpf.f-proven b{color:#8ff0b9}'+
  '.fanpf.f-failed{background:#b3362d;color:#fff}.fanpf.f-failed i{background:#fff;animation:fanpf 1s steps(2) infinite}'+
  '.fanpf.f-unproven i{background:#ffc53d}.fanpf.f-unproven b{color:#ffd77a}'+
  '.ahdet .fanpf,.eqbig .fanpf{margin:8px}'+
  '.fangap{background:#FBF1DC;color:#6b4700;border-radius:var(--r-s);padding:9px 11px;font-size:13px;line-height:1.45;margin-bottom:12px}'+
  '.ahc.st-np,.eqc.st-np{border-color:#8a6a1f}.ahc.st-np .chip,.eqc.st-np .chip{background:#9a7b32;color:#fff}'+
  '@keyframes fanpf{50%{opacity:.25}}@media(prefers-reduced-motion:reduce){.fanpf i{animation:none!important}}';
  document.head.appendChild(s);
})();
