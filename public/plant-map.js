/* Plant map (12/5). The centerpiece of Plant > Overview.
   A plain schematic of the central plant, top of the screen, readable on a
   phone without swiping:
     Cooling:  tower  <=CW=>  chiller  <=CHW=>  building
               walk-in        PHX-1 free cooling
     Heating:  boilers  <=====HW=====>  building
   Each pipe carries its live temperature and moves when its pump runs.
   Pipe color follows the water temperature (plTc / plHc, same as the
   drawing). Gray means stopped. Equipment with an alarm gets a red or amber
   outline and a count. Tap any equipment for its trend or its screen.
   Wide screens lay it out left to right; phones stack it top to bottom.
   Reads plView / plAlarms, so it runs the same in demo and live. */

(function(){const s=document.createElement('style');s.textContent=
'.pmap{padding-top:4px}'+
'.pm-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr) minmax(0,1fr) minmax(0,1.15fr) minmax(0,1fr);gap:10px 4px;align-items:center;margin-top:10px}'+
'.pm-sec{grid-column:1/-1;font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);display:flex;align-items:center;gap:8px}'+
'.pm-sec::after{content:"";flex:1;height:1px;background:var(--edge)}'+
/* equipment */
'.pm-node{position:relative;background:var(--deep);border:1.5px solid var(--edge);border-radius:14px;padding:10px 8px;text-align:center;cursor:pointer;min-width:0;transition:border-color .3s,box-shadow .3s}'+
'.pm-node:hover{border-color:var(--edge-lit)}.pm-node:focus-visible{outline:2px solid var(--ice);outline-offset:2px}'+
'.pm-node.alm{border-color:var(--rose);box-shadow:0 0 0 3px rgba(184,50,42,.12)}.pm-node.almw{border-color:#D99A06;box-shadow:0 0 0 3px rgba(217,154,6,.12)}'+
'.pm-ic{height:56px;display:flex;justify-content:center}.pm-ic svg{height:56px;width:64px;overflow:visible}'+
'.pm-nm{font-size:12.5px;font-weight:700;color:var(--mid);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
'.pm-cap{font-size:11px;color:var(--dim);margin-top:5px}'+
'.pm-big{font-size:22px;font-weight:800;color:var(--text);line-height:1.1;font-variant-numeric:tabular-nums;white-space:nowrap}'+
'.pm-big.warn{color:#A66A00}.pm-big.bad{color:var(--rose)}'+
'.pm-st{font-size:12px;color:var(--dim);margin-top:3px;line-height:1.3}.pm-st.bad{color:var(--rose);font-weight:700}'+
'.pm-node.sm .pm-big{font-size:18px}'+
'.pm-dot{position:absolute;top:-8px;right:-6px;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:var(--rose);color:#fff;font-size:12px;font-weight:800;line-height:22px;text-align:center;display:none;box-shadow:0 0 0 2px var(--panel)}'+
'.pm-node.alm .pm-dot,.pm-node.almw .pm-dot{display:block}.pm-node.almw .pm-dot{background:#D99A06}'+
/* icon parts */
'.pm-spin{transform-box:fill-box;transform-origin:center;animation:pmspin 1s linear infinite}.pm-spin.stop{animation-play-state:paused}'+
'@keyframes pmspin{to{transform:rotate(360deg)}}'+
'.pm-flame{transform-box:fill-box;transform-origin:50% 100%;animation:pmflick .5s ease-in-out infinite alternate;transition:opacity .4s}'+
'@keyframes pmflick{from{transform:scaleY(.86)}to{transform:scaleY(1.06)}}'+
'.pm-lit{transition:fill .4s}'+
/* pipes */
'.pm-link{display:flex;flex-direction:column;justify-content:center;gap:6px;min-width:0;padding:0 2px}'+
'.pm-pipe{display:flex;flex-direction:column;gap:3px;min-width:0}'+
'.pm-pipe .bar{display:block;height:10px;border-radius:5px;--c:#9AA6B4;background:repeating-linear-gradient(90deg,rgba(255,255,255,0) 0 14px,rgba(255,255,255,.55) 14px 20px),var(--c);background-size:20px 100%,auto;animation:pmR 1.2s linear infinite;transition:background-color .6s}'+
'.pm-pipe.r .bar{animation-name:pmL}'+
'@keyframes pmR{from{background-position:0 0,0 0}to{background-position:20px 0,0 0}}'+
'@keyframes pmL{from{background-position:0 0,0 0}to{background-position:-20px 0,0 0}}'+
'.pm-pipe.off .bar{--c:#CBD3DD!important;animation:none;background:#CBD3DD}'+
'.pm-v{font-size:12px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}'+
'.pm-v b{font-size:16px;color:var(--text);font-variant-numeric:tabular-nums}.pm-v.warn b{color:#A66A00}.pm-v.bad b{color:var(--rose)}'+
'.pm-v .ar::before{content:"\\2192";margin-right:3px;color:var(--mid)}.pm-pipe.r .pm-v .ar::before{content:"\\2190"}'+
'.pm-pump{align-self:center;display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:700;color:var(--dim);background:var(--panel);border:1px solid var(--edge);border-radius:99px;padding:2px 9px 2px 3px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}'+
'.pm-pump svg{width:20px;height:20px;flex:none;color:#9AA6B4}.pm-pump.on{color:var(--text)}.pm-pump.on svg{color:var(--mint)}'+
'.pm-leg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--dim);margin-top:12px;align-items:center}'+
'.pm-leg i{display:inline-block;width:18px;height:6px;border-radius:3px;margin-right:5px;vertical-align:2px}'+
/* wide placement */
'.pm-g-cool{grid-row:1}.pm-tower{grid-column:1;grid-row:2}.pm-l-cw{grid-column:2;grid-row:2}.pm-chiller{grid-column:3;grid-row:2}.pm-l-chw{grid-column:4;grid-row:2}.pm-bld{grid-column:5;grid-row:2}'+
'.pm-walk{grid-column:1;grid-row:3}.pm-phx{grid-column:3;grid-row:3}'+
'.pm-g-heat{grid-row:4}.pm-boil{grid-column:1;grid-row:5}.pm-l-hw{grid-column:2/5;grid-row:5}.pm-bldh{grid-column:5;grid-row:5}'+
/* phones: one column, pipes run down the page */
'@media(max-width:640px){'+
'.pm-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 10px}'+
'.pm-grid>*{grid-column:1/-1!important;grid-row:auto!important}.pm-grid>.pm-walk{grid-column:1!important;margin-top:10px}.pm-grid>.pm-phx{grid-column:2!important;margin-top:10px}'+
'.pm-sec{margin:12px 0 8px}.pm-g-cool{margin-top:0}'+
'.pm-node{display:flex;align-items:center;gap:12px;text-align:left;padding:10px 12px}'+
'.pm-node .pm-ic{flex:none;height:48px}.pm-node .pm-ic svg{height:48px;width:56px}.pm-node .pm-tx{flex:1;min-width:0}'+
'.pm-node .pm-nm{margin-top:0}.pm-node .pm-cap{margin-top:2px}'+
'.pm-node.sm{flex-direction:column;align-items:stretch;text-align:center;gap:2px;padding:8px}.pm-node.sm .pm-ic{height:40px}.pm-node.sm .pm-ic svg{height:40px;width:48px}'+
'.pm-link{flex-direction:row;justify-content:center;align-items:stretch;gap:10px;height:84px;padding:0}'+
'.pm-pipe{flex-direction:row;align-items:center;gap:8px;flex:1;min-width:0}.pm-pipe.s{justify-content:flex-end}.pm-pipe.r{justify-content:flex-start}'+
'.pm-pipe .bar{width:10px;height:auto;align-self:stretch;background:repeating-linear-gradient(180deg,rgba(255,255,255,0) 0 14px,rgba(255,255,255,.55) 14px 20px),var(--c);background-size:100% 20px,auto;animation-name:pmD}'+
'.pm-pipe.r .bar{animation-name:pmU}.pm-pipe.off .bar{background:#CBD3DD}'+
'@keyframes pmD{from{background-position:0 0,0 0}to{background-position:0 20px,0 0}}'+
'@keyframes pmU{from{background-position:0 0,0 0}to{background-position:0 -20px,0 0}}'+
'.pm-v{white-space:normal;line-height:1.2}.pm-node{padding:8px 12px}.pm-pipe.s .pm-v{text-align:right}.pm-pipe.r .pm-v{text-align:left}'+
'.pm-v .ar::before{content:"\\2193"}.pm-pipe.r .pm-v .ar::before{content:"\\2191"}'+
'.pm-pump{align-self:center;flex-direction:column;padding:4px 3px;border-radius:12px;gap:2px;font-size:10.5px;max-width:74px;white-space:normal;text-align:center;line-height:1.15}'+
'}'+
'@media(prefers-reduced-motion:reduce){.pm-pipe .bar,.pm-spin,.pm-flame{animation:none!important}}';
document.head.appendChild(s)})();

/* ---------- icons (light theme, navy ink) ---------- */
const PM_INK='#17325C';
const PM_IC={
  tower:'<svg viewBox="0 0 64 56" aria-hidden="true"><path d="M14 52 L19 20 L45 20 L50 52 Z" fill="#E6EDF5" stroke="'+PM_INK+'" stroke-width="2" stroke-linejoin="round"/>'+
    '<path d="M17 30 H47 M16 38 H48 M15 46 H49" stroke="'+PM_INK+'" stroke-opacity=".35" stroke-width="1.6"/>'+
    '<rect x="17" y="15" width="30" height="6" rx="2" fill="#D3DDE9" stroke="'+PM_INK+'" stroke-width="2"/>'+
    '<ellipse cx="32" cy="9" rx="13" ry="6" fill="#fff" stroke="'+PM_INK+'" stroke-width="2"/>'+
    '<g id="pmFan" class="pm-spin"><path d="M32 9 L42 7.5 M32 9 L22 10.5 M32 9 L33.5 4 M32 9 L30.5 14" stroke="'+PM_INK+'" stroke-width="2.4" stroke-linecap="round"/></g></svg>',
  chiller:'<svg viewBox="0 0 64 56" aria-hidden="true"><rect id="pmMotor" class="pm-lit" x="22" y="2" width="22" height="11" rx="3" fill="#C9D3DF" stroke="'+PM_INK+'" stroke-width="2"/>'+
    '<rect x="5" y="15" width="54" height="15" rx="7.5" fill="#D9EFEC" stroke="'+PM_INK+'" stroke-width="2"/>'+
    '<rect x="5" y="32" width="54" height="15" rx="7.5" fill="#DCEAF8" stroke="'+PM_INK+'" stroke-width="2"/>'+
    '<path d="M12 47 V53 M52 47 V53" stroke="'+PM_INK+'" stroke-width="2.4" stroke-linecap="round"/>'+
    '<circle id="pmLamp" class="pm-lit" cx="52" cy="7.5" r="3.4" fill="#9AA6B4"/></svg>',
  bld:'<svg viewBox="0 0 64 56" aria-hidden="true"><path d="M5 26 L32 8 L59 26" fill="#E6EDF5" stroke="'+PM_INK+'" stroke-width="2" stroke-linejoin="round"/>'+
    '<rect x="10" y="25" width="44" height="27" fill="#fff" stroke="'+PM_INK+'" stroke-width="2"/>'+
    '<rect class="pm-win-c pm-lit" x="15" y="31" width="8" height="8" rx="1" fill="#DCEAF8" stroke="'+PM_INK+'" stroke-width="1.4"/><rect class="pm-win-c pm-lit" x="41" y="31" width="8" height="8" rx="1" fill="#DCEAF8" stroke="'+PM_INK+'" stroke-width="1.4"/>'+
    '<rect x="28" y="36" width="8" height="16" fill="#D3DDE9" stroke="'+PM_INK+'" stroke-width="1.4"/></svg>',
  bldh:'<svg viewBox="0 0 64 56" aria-hidden="true"><path d="M5 26 L32 8 L59 26" fill="#E6EDF5" stroke="'+PM_INK+'" stroke-width="2" stroke-linejoin="round"/>'+
    '<rect x="10" y="25" width="44" height="27" fill="#fff" stroke="'+PM_INK+'" stroke-width="2"/>'+
    '<rect class="pm-win-h pm-lit" x="15" y="31" width="8" height="8" rx="1" fill="#F8E3D2" stroke="'+PM_INK+'" stroke-width="1.4"/><rect class="pm-win-h pm-lit" x="41" y="31" width="8" height="8" rx="1" fill="#F8E3D2" stroke="'+PM_INK+'" stroke-width="1.4"/>'+
    '<rect x="28" y="36" width="8" height="16" fill="#D3DDE9" stroke="'+PM_INK+'" stroke-width="1.4"/></svg>',
  boil:'<svg viewBox="0 0 64 56" aria-hidden="true">'+[[4,1],[34,2]].map(([x,n])=>
    '<rect x="'+x+'" y="10" width="26" height="42" rx="3" fill="#E6EDF5" stroke="'+PM_INK+'" stroke-width="2"/><rect x="'+(x+5)+'" y="30" width="16" height="15" rx="2" fill="#fff" stroke="'+PM_INK+'" stroke-width="1.4"/>'+
    '<path id="pmFl'+n+'" class="pm-flame" d="M'+(x+13)+' 44 C'+(x+7)+' 41 '+(x+9)+' 35 '+(x+13)+' 31 C'+(x+14)+' 35 '+(x+19)+' 38 '+(x+13)+' 44 Z" fill="#E8692E" opacity="0"/>'+
    '<text x="'+(x+13)+'" y="23" text-anchor="middle" font-size="9" font-weight="800" fill="'+PM_INK+'">B-'+n+'</text>').join('')+'</svg>',
  phx:'<svg viewBox="0 0 64 56" aria-hidden="true"><rect x="10" y="6" width="44" height="6" rx="2" fill="#C9D3DF" stroke="'+PM_INK+'" stroke-width="2"/><rect x="10" y="44" width="44" height="6" rx="2" fill="#C9D3DF" stroke="'+PM_INK+'" stroke-width="2"/>'+
    [16,22,28,34,40,46].map((x,i)=>'<rect class="pm-plate pm-lit" x="'+(x-2)+'" y="12" width="4" height="32" fill="'+(i%2?'#DCEAF8':'#D9EFEC')+'" stroke="'+PM_INK+'" stroke-width="1.2"/>').join('')+'</svg>',
  walk:'<svg viewBox="0 0 64 56" aria-hidden="true"><rect x="8" y="6" width="48" height="46" rx="3" fill="#EEF4FA" stroke="'+PM_INK+'" stroke-width="2"/><rect x="14" y="12" width="24" height="40" fill="#fff" stroke="'+PM_INK+'" stroke-width="1.6"/><rect x="33" y="28" width="3" height="9" rx="1.5" fill="'+PM_INK+'"/>'+
    '<g id="pmSnow" stroke="#3B83C8" stroke-width="2" stroke-linecap="round"><path d="M47 18 V34 M40 26 H54 M42 21 L52 31 M52 21 L42 31"/></g></svg>'
};
const PM_IMP='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#fff" stroke="currentColor" stroke-width="2"/><g class="pm-spin stop"><path d="M12 12 L12 4.5 M12 12 L18.5 15.8 M12 12 L5.5 15.8" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></g></svg>';

/* ---------- html ---------- */
function pmNode(id,name,sm){
  return '<div class="pm-node pm-'+id+(sm?' sm':'')+'" id="pmN-'+id+'" role="button" tabindex="0" onclick="plMapTap(\''+id+'\')" onkeydown="if(event.key===\'Enter\')plMapTap(\''+id+'\')">'+
    '<span class="pm-dot" id="pmA-'+id+'"></span><div class="pm-ic">'+PM_IC[id]+'</div>'+
    '<div class="pm-tx"><div class="pm-nm">'+esc(name)+'</div><div class="pm-cap" id="pmC-'+id+'"></div><div class="pm-big" id="pmB-'+id+'">--</div><div class="pm-st" id="pmS-'+id+'"></div></div></div>';
}
function pmLink(id,sl,rl,pump){
  return '<div class="pm-link pm-l-'+id+'">'+
    '<div class="pm-pipe s" id="pmP-'+id+'-s"><span class="pm-v" id="pmV-'+id+'-s"><span class="ar"></span><b>--</b> '+esc(sl)+'</span><i class="bar"></i></div>'+
    '<span class="pm-pump" id="pmU-'+id+'">'+PM_IMP+'<span>'+esc(pump)+'</span></span>'+
    '<div class="pm-pipe r" id="pmP-'+id+'-r"><i class="bar"></i><span class="pm-v" id="pmV-'+id+'-r"><span class="ar"></span><b>--</b> '+esc(rl)+'</span></div></div>';
}
function plMapHtml(){
  return '<div class="pmap3">'+(window.H3&&H3.holder?H3.holder('pmap'):'')+'<div class="pm-grid h3hide" id="pmGrid">'+
    '<div class="pm-sec pm-g-cool">Cooling</div>'+
    pmNode('tower','Cooling tower')+pmLink('cw','to chiller','to tower','CW pump')+pmNode('chiller','Chiller · York YK')+
    pmLink('chw','supply','return','CHW pump')+pmNode('bld','Building cooling')+
    pmNode('walk','Walk-in cooler',1)+pmNode('phx','PHX-1 free cooling',1)+
    '<div class="pm-sec pm-g-heat">Heating</div>'+
    pmNode('boil','Boilers B-1 / B-2')+pmLink('hw','supply','return','HW pump')+pmNode('bldh','Building heating')+
    '</div></div>'+
    '<div class="pm-leg"><span><i style="background:'+plTc(44)+'"></i>Chilled water</span><span><i style="background:'+plTc(72)+'"></i>Condenser water</span>'+
    '<span><i style="background:'+plHc(150)+'"></i>Hot water</span><span><i style="background:#CBD3DD"></i>Stopped</span><span>Tap any equipment or label for its trend.</span></div>';
}

/* ---------- refresh (in place, so the motion never restarts) ---------- */
function pmTx(id,t){const e=$(id);if(e&&e.textContent!==t)e.textContent=t}
function pmCls(id,base,c){const e=$(id);if(!e)return;const n=base+(c?' '+c:'');if(e.className!==n)e.className=n}
function pmPipe(id,end,val,on,col,sev,secs){
  const p=$('pmP-'+id+'-'+end);if(!p)return;
  p.classList.toggle('off',!on);
  const bar=p.querySelector('.bar');bar.style.setProperty('--c',col);if(secs)bar.style.animationDuration=secs+'s';
  const v=$('pmV-'+id+'-'+end);v.className='pm-v'+(sev?' '+sev:'');const b=v.querySelector('b');if(b.textContent!==val)b.textContent=val;
}
function pmPump(id,on,txt){
  const u=$('pmU-'+id);if(!u)return;u.classList.toggle('on',!!on);
  u.querySelector('.pm-spin').classList.toggle('stop',!on);
  const t=u.querySelector('span');if(t.textContent!==txt)t.textContent=txt;
}
function plMapRefresh(V,A){
  if(!$('pmGrid'))return;
  const R=plSumRows(V),S={};['chw','cw','hw','oth'].forEach(g=>R[g].forEach(r=>{if(r.k)S[r.k]=r.s}));
  const deg=v=>v==null||isNaN(v)?'--':plF(v)+'°';
  const run=!!V.run, hz=V.hz||0;

  /* tower */
  const fan=$('pmFan');if(fan){fan.classList.toggle('stop',hz<1);if(hz>=1)fan.style.animationDuration=plClamp(18/hz,.3,3).toFixed(2)+'s'}
  pmTx('pmC-tower','Fan drive');pmTx('pmB-tower',hz>=1?Math.round(hz)+' Hz':'Off');pmCls('pmB-tower','pm-big',S.tower_hz);
  pmTx('pmS-tower',V.oaWb!=null?'Wet bulb '+plF(V.oaWb,0)+'°F':'');

  /* condenser loop */
  const cw=!!V.cwp;
  pmPipe('cw','s',deg(V.ecwt),cw,plTc(V.ecwt),S.ecwt);
  pmPipe('cw','r',deg(V.lcwt),cw,plTc(V.lcwt),S.lcwt);
  pmPump('cw',cw,'CW pump'+(cw?'':' off'));

  /* chiller */
  const mo=$('pmMotor');if(mo)mo.setAttribute('fill',V.fault?'#F2C4BE':run?'#BFE5D2':'#C9D3DF');
  const lp=$('pmLamp');if(lp)lp.setAttribute('fill',V.fault?'#B8322A':run?'#1F7A56':'#9AA6B4');
  pmTx('pmC-chiller','Leaving water');pmTx('pmB-chiller',V.lchw==null?'--':plF(V.lchw)+'°F');pmCls('pmB-chiller','pm-big',run?S.lchwt:'');
  const sp=PLMODE==='demo'?(PLSIM?PLSIM.sp:null):(()=>{const p=(PL.points||[]).find(x=>x.key==='chw_sp');return p&&p.value!=null&&+p.value>30?+p.value:null})();
  pmTx('pmS-chiller',V.fault?'Tripped: '+V.fault:run?'Running · '+(V.fla==null?'--':Math.round(V.fla))+'% FLA'+(sp!=null?' · set '+plF(sp)+'°':''):'Off'+(sp!=null?' · set '+plF(sp)+'°':''));
  pmCls('pmS-chiller','pm-st',V.fault?'bad':'');

  /* chilled water loop */
  const chw=!!V.chwp, fl=V.flow;
  const fsec=fl!=null&&fl>20?plClamp(500/fl,.45,3).toFixed(2):null;
  pmPipe('chw','s',deg(V.chws),chw,plTc(V.chws),S.chws,fsec);
  pmPipe('chw','r',deg(V.chwr),chw,plTc(V.chwr),S.chwr,fsec);
  pmPump('chw',chw,'CHW pump'+(chw?(fl!=null?' · '+Math.round(fl)+' gpm':''):' off'));

  /* building cooling */
  const dt=V.chwr!=null&&V.chws!=null?V.chwr-V.chws:null;
  pmTx('pmC-bld','Delta T');pmTx('pmB-bld',dt==null?'--':dt.toFixed(1)+'°F');
  pmCls('pmB-bld','pm-big',run&&V.fla>45&&V.flow>300&&dt!=null&&dt<5?'warn':'');
  pmTx('pmS-bld',dt!=null&&fl!=null&&chw?'About '+Math.max(0,Math.round(fl*dt/24))+' tons · '+Math.round(fl)+' gpm':'No flow');
  document.querySelectorAll('.pm-win-c').forEach(w=>w.setAttribute('fill',chw&&V.chws!=null&&V.chws<=50?'#BCD8F2':'#F3E2C4'));

  /* walk-in */
  pmTx('pmC-walk','Box');pmTx('pmB-walk',V.walk==null?'--':plF(V.walk)+'°F');pmCls('pmB-walk','pm-big',S.walkin_temp);
  pmTx('pmS-walk','Keep 33 to 41°F');
  const sn=$('pmSnow');if(sn)sn.setAttribute('stroke',V.walk>41?'#B8322A':'#3B83C8');

  /* PHX-1 */
  pmTx('pmC-phx','Free cooling');pmTx('pmB-phx',V.phx?'On':'Off');pmCls('pmB-phx','pm-big',V.phx&&V.chws>50?'bad':'');
  pmTx('pmS-phx',V.phx?'In '+deg(V.phxIn)+' · out '+deg(V.phxOut):V.oaWb!=null&&V.oaWb<52?'Weather allows it':'Cold weather only');
  document.querySelectorAll('.pm-plate').forEach((p,i)=>p.setAttribute('fill',V.phx?(i%2?'#9FC7EE':'#9FD8CF'):(i%2?'#DCEAF8':'#D9EFEC')));

  /* boilers */
  const lk1=PLMODE==='demo'?V.bLock:V.bLock1, lk2=PLMODE==='demo'?V.bLock:V.bLock2;
  const fire=[[V.b1,lk1],[V.b2,lk2]];
  fire.forEach(([f,lk],i)=>{const fl=$('pmFl'+(i+1));if(!fl)return;const on=!lk&&f!=null&&f>2;
    fl.setAttribute('opacity',on?(.45+.55*Math.min(1,f/100)).toFixed(2):lk?'1':'0');fl.setAttribute('fill',lk?'#B8322A':'#E8692E');fl.style.animationPlayState=on?'running':'paused'});
  const nf=fire.filter(([f,lk])=>!lk&&f!=null&&f>2).length, nl=fire.filter(([,lk])=>lk).length;
  pmTx('pmC-boil','Firing');pmTx('pmB-boil',nl?nl+' locked out':nf+' of 2');pmCls('pmB-boil','pm-big',nl?'bad':'');
  const bs=(n,f,lk)=>'B-'+n+' '+(lk?'lockout':f==null?'--':f>2?Math.round(f)+'%':'idle');
  pmTx('pmS-boil',bs(1,V.b1,lk1)+' · '+bs(2,V.b2,lk2));

  /* hot water loop */
  const hw=V.hwp===true||(V.hwp==null&&V.hwFlow!=null&&V.hwFlow>5);
  pmPipe('hw','s',deg(V.hws),hw,plHc(V.hws),S.hws);
  pmPipe('hw','r',deg(V.hwr),hw,plHc(V.hwr),S.hwr);
  pmPump('hw',hw,'HW pump'+(hw?(V.hwFlow!=null?' · '+Math.round(V.hwFlow)+' gpm':''):(V.hwp==null?' --':' off')));

  /* building heating */
  const hdt=V.hws!=null&&V.hwr!=null?V.hws-V.hwr:null;
  pmTx('pmC-bldh','Delta T');pmTx('pmB-bldh',hdt==null?'--':hdt.toFixed(0)+'°F');
  pmTx('pmS-bldh',hw&&V.hwFlow!=null?Math.round(V.hwFlow)+' gpm to the coils':'No flow');
  document.querySelectorAll('.pm-win-h').forEach(w=>w.setAttribute('fill',hw&&V.hws>=120?'#F6C79E':'#E6EDF5'));

  /* alarms onto equipment */
  const cnt={},lv={};
  A.forEach(a=>{const e=typeof PL_EQ!=='undefined'?PL_EQ[a.rule]:'';/* plant alarms only; air-side alarms have their own strip below */
    if(!e)return;cnt[e]=(cnt[e]||0)+1;if(a.level==='critical')lv[e]='critical';else if(!lv[e])lv[e]='warn'});
  ['tower','chiller','bld','walk','phx','boil','bldh'].forEach(k=>{
    const n=$('pmN-'+k);if(!n)return;n.classList.toggle('alm',lv[k]==='critical');n.classList.toggle('almw',lv[k]==='warn');
    pmTx('pmA-'+k,cnt[k]?String(cnt[k]):'');
  });
  const ch=$('pmN-chiller');if(ch)ch.setAttribute('aria-label','Chiller '+(V.fault?'tripped':run?'running':'off'));
}

/* tap: equipment to its trend or screen */
function plMapTap(k){
  if(k==='boil'){PLVIEW='boilers';plBuilt='';drawPlant();return}
  const t={tower:'tower',chiller:'chw',bld:'chw',phx:'chw',walk:'walkin',bldh:'hw'}[k];
  if(t){PLTREND=t;PLVIEW='trends';plBuilt='';drawPlant()}
}
