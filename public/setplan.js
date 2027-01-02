/* Heating and cooling setpoints: how a pair of temperatures becomes BAS values.
   Shared by the server (setpoints.js) and the screens, so the change a person
   reviews is the change that is sent.

   Alerton room controllers hold one occupied setpoint and two offsets:
     heat to = setpoint - heating offset      cool to = setpoint + cooling offset
   The heating and cooling setpoints they show are worked out from those, so
   they can't be written. Unoccupied heating and cooling are two plain values. */
(function(root,make){ if(typeof module==='object'&&module.exports)module.exports=make(); else root.SETPLAN=make(); })(typeof self!=='undefined'?self:this,function(){
  const LIM={ heat:[60,78], cool:[62,82], sp:[62,80], off:[0,10], uheat:[50,72], ucool:[68,90], gap:2, step:0.5, timer:[0,12] };
  const half=v=>Math.round(v*2)/2, near=(a,b)=>a!=null&&b!=null&&Math.abs(a-b)<0.05;
  const txt=v=>half(v).toFixed(1).replace(/\.0$/,'')+'°F';
  const fail=m=>({error:m});
  const inside=(v,l,n)=>v<l[0]||v>l[1]?n+' goes from '+l[0]+' to '+l[1]+'°F.':'';

  /* Occupied pair on a setpoint with two offsets.
     cur {sp,ho,co,lo,hi} are the values there now; lo and hi are the
     controller's own limits when it has them. */
  function occupied(cur,heat,cool){
    heat=half(heat); cool=half(cool);
    const e=inside(heat,LIM.heat,'Occupied heating')||inside(cool,LIM.cool,'Occupied cooling'); if(e)return fail(e);
    if(cool-heat<LIM.gap)return fail('Keep cooling at least '+LIM.gap+'° above heating, or the unit heats and cools against itself.');
    const lo=Math.max(LIM.sp[0],cur.lo!=null&&cur.lo>50&&cur.lo<80?cur.lo:0), hi=Math.min(LIM.sp[1],cur.hi!=null&&cur.hi>60&&cur.hi<95?cur.hi:99);
    const ok=s=>s>=lo-1e-6&&s<=hi+1e-6&&s-heat>=-1e-6&&s-heat<=LIM.off[1]&&cool-s>=-1e-6&&cool-s<=LIM.off[1];
    const tries=[]; if(cur.sp!=null)tries.push(half(cur.sp)); if(cur.co!=null)tries.push(half(cool-cur.co)); if(cur.ho!=null)tries.push(half(heat+cur.ho));
    tries.push(half((heat+cool)/2)); for(let s=Math.ceil(heat*2)/2;s<=cool;s+=LIM.step)tries.push(s);
    let best=null;
    for(const s of tries){ if(!ok(s))continue;
      const w=[['sp',s],['ho',half(s-heat)],['co',half(cool-s)]].filter(([r,v])=>!near(v,cur[r])).map(([role,value])=>({role,value}));
      if(!best||w.length<best.length)best=w; }
    if(!best)return fail('The controller limits its setpoint to '+txt(lo)+' through '+txt(hi)+', and no setpoint in that range gives '+txt(heat)+' and '+txt(cool)+'.');
    return {writes:best,heat,cool};
  }
  /* Two plain values, heating and cooling. The one that keeps them apart goes first. */
  function pair(cur,heat,cool,roles,lim,names){
    heat=half(heat); cool=half(cool);
    const e=inside(heat,lim[0],names[0])||inside(cool,lim[1],names[1]); if(e)return fail(e);
    if(cool-heat<LIM.gap)return fail('Keep cooling at least '+LIM.gap+'° above heating.');
    const h={role:roles[0],value:heat}, c={role:roles[1],value:cool}, up=cur.cool!=null&&cool>cur.cool;
    return {writes:(up?[c,h]:[h,c]).filter(w=>!near(w.value,w===h?cur.heat:cur.cool)),heat,cool};
  }
  const unoccupied=(cur,h,c)=>pair(cur,h,c,['uh','uc'],[LIM.uheat,LIM.ucool],['Unoccupied heating','Unoccupied cooling']);
  const direct=(cur,h,c)=>pair(cur,h,c,['dh','dc'],[LIM.heat,LIM.cool],['Occupied heating','Occupied cooling']);
  function single(cur,sp){ sp=half(sp); const e=inside(sp,LIM.sp,'The setpoint'); return e?fail(e):{writes:near(sp,cur.sp)?[]:[{role:'sp',value:sp}],sp}; }

  /* Things worth saying before it is sent. */
  function notes(o,u,which){
    const n=[];
    if(!o||!u)return n;
    if(u.cool!=null&&o.cool!=null&&u.cool<o.cool)n.push('Unoccupied cooling ('+txt(u.cool)+') is lower than occupied cooling ('+txt(o.cool)+'), so an empty room is cooled harder than a full one.');
    if(u.heat!=null&&o.heat!=null&&u.heat>o.heat)n.push('Unoccupied heating ('+txt(u.heat)+') is higher than occupied heating ('+txt(o.heat)+'), so an empty room is kept warmer than a full one.');
    if(which==='unocc'&&u.cool>82)n.push('Above 82°F a room can get humid while it is empty.');
    return n;
  }
  return {LIM,half,near,txt,occupied,unoccupied,direct,single,notes};
});
