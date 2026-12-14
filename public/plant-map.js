/* Plant map (12/5). The centerpiece of Plant > Overview.
   Side-view equipment drawn with depth (lit tops, shaded sides, round
   shells) on modular cards, joined by round pipes. The full 3D scene lives
   under "Full drawing".
   A plain schematic of the central plant, top of the screen, readable on a
   phone without swiping:
     Cooling:  tower  <=CW=>  chiller  <=CHW=>  building
                               PHX-1 free cooling
     Heating:  boilers  <=====HW=====>  building
     Commons:  Raypak   <==boiler pump==> Commons building
     Walk-ins and coolers: main walk-in, walk-in freezer, cook line
               reach-in, bar cooler (plant-boxes.js, 12/10)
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
'.pm-node{position:relative;background:linear-gradient(180deg,#fff 0,#F3F6FA 100%);border:1.5px solid var(--edge);border-radius:14px;padding:10px 8px;box-shadow:inset 0 1px 0 #fff,0 8px 18px -12px rgba(23,50,92,.45);text-align:center;cursor:pointer;min-width:0;transition:border-color .3s,box-shadow .3s}'+
'.pm-node:hover{border-color:var(--edge-lit)}.pm-node:focus-visible{outline:2px solid var(--ice);outline-offset:2px}'+
'.pm-node.alm{border-color:var(--rose);box-shadow:0 0 0 3px rgba(184,50,42,.12)}.pm-node.almw{border-color:#D99A06;box-shadow:0 0 0 3px rgba(217,154,6,.12)}'+
'.pm-ic{height:84px;display:flex;justify-content:center}.pm-ic svg{height:84px;width:112px;overflow:visible}.pm-node.sm .pm-ic,.pm-node.sm .pm-ic svg{height:70px}.pm-node.sm .pm-ic svg{width:94px}'+
'.pm-rain path{stroke:#5FA5E0;stroke-width:1.6;stroke-linecap:round;animation:pmrain .7s linear infinite}.pm-rain.off{opacity:0}'+
'@keyframes pmrain{from{transform:translateY(0);opacity:0}25%{opacity:1}to{transform:translateY(13px);opacity:0}}'+
'.pm-plume circle{fill:#fff;opacity:0;animation:pmplume 2.4s ease-out infinite}.pm-plume.off circle{animation:none;opacity:0}'+
'@keyframes pmplume{0%{transform:translate(0,0) scale(.5);opacity:0}30%{opacity:.75}100%{transform:translate(4px,-14px) scale(1.5);opacity:0}}'+
'.pm-plume circle{transform-box:fill-box;transform-origin:center}'+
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
'.pm-pipe .bar{display:block;position:relative;height:16px;border-radius:8px;--c:#9AA6B4;background:linear-gradient(180deg,rgba(11,30,58,.18) 0,rgba(255,255,255,.7) 22%,rgba(255,255,255,.08) 45%,rgba(11,30,58,0) 62%,rgba(11,30,58,.35) 100%),repeating-linear-gradient(90deg,rgba(255,255,255,0) 0 18px,rgba(255,255,255,.5) 18px 26px),var(--c);background-size:auto,26px 100%,auto;animation:pmR 1.2s linear infinite;transition:background-color .6s;box-shadow:0 5px 8px -5px rgba(11,30,58,.45)}'+
'.pm-pipe .bar::before,.pm-pipe .bar::after{content:"";position:absolute;top:-3px;bottom:-3px;width:6px;border-radius:2px;background:linear-gradient(180deg,#E6EDF5,#7D8A9B);box-shadow:inset 0 0 0 1px rgba(23,50,92,.35)}.pm-pipe .bar::before{left:6px}.pm-pipe .bar::after{right:6px}'+
'.pm-pipe.r .bar{animation-name:pmL}'+
'@keyframes pmR{from{background-position:0 0,0 0,0 0}to{background-position:0 0,26px 0,0 0}}'+
'@keyframes pmL{from{background-position:0 0,0 0,0 0}to{background-position:0 0,-26px 0,0 0}}'+
'.pm-pipe.off .bar{animation:none;background:linear-gradient(180deg,rgba(11,30,58,.12) 0,rgba(255,255,255,.7) 22%,rgba(255,255,255,.08) 45%,rgba(11,30,58,.3) 100%),#CBD3DD}'+
'.pm-v{font-size:12px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}'+
'.pm-v b{font-size:16px;color:var(--text);font-variant-numeric:tabular-nums}.pm-v.warn b{color:#A66A00}.pm-v.bad b{color:var(--rose)}'+
'.pm-v .ar::before{content:"\\2192";margin-right:3px;color:var(--mid)}.pm-pipe.r .pm-v .ar::before{content:"\\2190"}'+
'.pm-pump{align-self:center;display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:700;color:var(--dim);background:var(--panel);border:1px solid var(--edge);border-radius:99px;padding:2px 9px 2px 3px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}'+
'.pm-pump svg{width:24px;height:24px;flex:none;color:#9AA6B4}.pm-pump.on{color:var(--text)}.pm-pump.on svg{color:var(--mint)}'+
'.pm-leg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--dim);margin-top:12px;align-items:center}'+
'.pm-leg i{display:inline-block;width:18px;height:6px;border-radius:3px;margin-right:5px;vertical-align:2px}'+
/* wide placement */
'.pm-g-cool{grid-row:1}.pm-tower{grid-column:1;grid-row:2}.pm-l-cw{grid-column:2;grid-row:2}.pm-chiller{grid-column:3;grid-row:2}.pm-l-chw{grid-column:4;grid-row:2}.pm-bld{grid-column:5;grid-row:2}'+
'.pm-phx{grid-column:3;grid-row:3}'+
'.pm-g-heat{grid-row:4}.pm-boil{grid-column:1;grid-row:5}.pm-l-hw{grid-column:2/5;grid-row:5}.pm-bldh{grid-column:5;grid-row:5}'+
'.pm-g-com{grid-row:6}.pm-rpk{grid-column:1;grid-row:7}.pm-l-rhw{grid-column:2/5;grid-row:7}.pm-bldc{grid-column:5;grid-row:7}'+
'.pm-g-ref{grid-row:8}.pm-refs{grid-column:1/-1;grid-row:9;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}'+
/* phones: one column, pipes run down the page */
'@media(max-width:640px){'+
'.pm-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 10px}'+
'.pm-grid>*{grid-column:1/-1!important;grid-row:auto!important}.pm-grid>.pm-phx{margin-top:10px}.pm-grid>.pm-refs{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}'+
'.pm-sec{margin:12px 0 8px}.pm-g-cool{margin-top:0}'+
'.pm-node{display:flex;align-items:center;gap:12px;text-align:left;padding:10px 12px}'+
'.pm-node .pm-ic{flex:none;height:64px}.pm-node .pm-ic svg{height:64px;width:86px}.pm-node .pm-tx{flex:1;min-width:0}'+
'.pm-node .pm-nm{margin-top:0}.pm-node .pm-cap{margin-top:2px}'+
'.pm-node.sm{flex-direction:column;align-items:stretch;text-align:center;gap:2px;padding:8px}.pm-node.sm .pm-ic,.pm-node.sm .pm-ic svg{height:54px}.pm-node.sm .pm-ic svg{width:72px}'+
'.pm-link{flex-direction:row;justify-content:center;align-items:stretch;gap:10px;height:84px;padding:0}'+
'.pm-pipe{flex-direction:row;align-items:center;gap:8px;flex:1;min-width:0}.pm-pipe.s{justify-content:flex-end}.pm-pipe.r{justify-content:flex-start}'+
'.pm-pipe .bar{width:16px;height:auto;align-self:stretch;background:linear-gradient(90deg,rgba(11,30,58,.18) 0,rgba(255,255,255,.7) 22%,rgba(255,255,255,.08) 45%,rgba(11,30,58,0) 62%,rgba(11,30,58,.35) 100%),repeating-linear-gradient(180deg,rgba(255,255,255,0) 0 18px,rgba(255,255,255,.5) 18px 26px),var(--c);background-size:auto,100% 26px,auto;animation-name:pmD}'+
'.pm-pipe .bar::before,.pm-pipe .bar::after{top:auto;bottom:auto;left:-3px!important;right:-3px!important;width:auto;height:6px;background:linear-gradient(90deg,#E6EDF5,#7D8A9B)}.pm-pipe .bar::before{top:6px}.pm-pipe .bar::after{bottom:6px}'+
'.pm-pipe.r .bar{animation-name:pmU}.pm-pipe.off .bar{background:linear-gradient(90deg,rgba(11,30,58,.12) 0,rgba(255,255,255,.7) 22%,rgba(255,255,255,.08) 45%,rgba(11,30,58,.3) 100%),#CBD3DD}'+
'@keyframes pmD{from{background-position:0 0,0 0,0 0}to{background-position:0 0,0 26px,0 0}}'+
'@keyframes pmU{from{background-position:0 0,0 0,0 0}to{background-position:0 0,0 -26px,0 0}}'+
'.pm-v{white-space:normal;line-height:1.2}.pm-node{padding:8px 12px}.pm-pipe.s .pm-v{text-align:right}.pm-pipe.r .pm-v{text-align:left}'+
'.pm-v .ar::before{content:"\\2193"}.pm-pipe.r .pm-v .ar::before{content:"\\2191"}'+
'.pm-pump{align-self:center;flex-direction:column;padding:4px 3px;border-radius:12px;gap:2px;font-size:10.5px;max-width:74px;white-space:normal;text-align:center;line-height:1.15}'+
'}'+
'@media(prefers-reduced-motion:reduce){.pm-pipe .bar,.pm-spin,.pm-flame,.pm-rain path,.pm-plume circle{animation:none!important}}';
document.head.appendChild(s)})();

/* ---------- icons: side elevations with depth (12/5) ----------
   Each piece of equipment is drawn as a side view with a lit top face, a
   shaded side face and round shells, so it reads as a solid object but the
   layout stays a flat, readable schematic. Shading comes from shared
   gradient overlays (pmDefs), so live color changes keep the 3D look. */
const PM_INK='#17325C';
const PM_DX=.62,PM_DY=.42; /* oblique depth direction */
function pmP(a){return a.map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join(' ')}
/* solid box: front face, top face, right side face */
function pmBox(x,y,w,h,d,fill,o){o=o||{};const dx=d*PM_DX,dy=d*PM_DY,id=o.id?' id="'+o.id+'"':'',cl=o.cls?' class="'+o.cls+'"':'';
  return '<polygon points="'+pmP([[x,y],[x+dx,y-dy],[x+w+dx,y-dy],[x+w,y]])+'" fill="'+fill+'"/><polygon points="'+pmP([[x,y],[x+dx,y-dy],[x+w+dx,y-dy],[x+w,y]])+'" fill="#fff" opacity=".45"/>'+
    '<polygon points="'+pmP([[x+w,y],[x+w+dx,y-dy],[x+w+dx,y+h-dy],[x+w,y+h]])+'" fill="'+fill+'"/><polygon points="'+pmP([[x+w,y],[x+w+dx,y-dy],[x+w+dx,y+h-dy],[x+w,y+h]])+'" fill="url(#pmgSide)"/>'+
    '<rect'+id+cl+' x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'"/><rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="url(#pmgFace)"/>'+
    '<path d="M'+x+' '+y+' l'+dx.toFixed(1)+' '+(-dy).toFixed(1)+' h'+w+' v'+h+' l'+(-dx).toFixed(1)+' '+dy.toFixed(1)+' h'+(-w)+' z M'+(x+w)+' '+y+' l'+dx.toFixed(1)+' '+(-dy).toFixed(1)+' M'+(x+w)+' '+y+' v'+h+'" fill="none" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1" stroke-linejoin="round"/>';
}
/* horizontal shell lying left to right, with a visible round end */
function pmCylH(x,y,w,h,fill,id){const r=h/2,e=r*.42;
  return '<rect'+(id?' id="'+id+'" class="pm-lit"':'')+' x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+(e*.6).toFixed(1)+'" fill="'+fill+'"/>'+
    '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+(e*.6).toFixed(1)+'" fill="url(#pmgCylH)"/>'+
    '<ellipse cx="'+(x+w)+'" cy="'+(y+r)+'" rx="'+e.toFixed(1)+'" ry="'+r+'" fill="'+fill+'"/><ellipse cx="'+(x+w)+'" cy="'+(y+r)+'" rx="'+e.toFixed(1)+'" ry="'+r+'" fill="url(#pmgCap)"/>'+
    '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+(e*.6).toFixed(1)+'" fill="none" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1"/>'+
    '<ellipse cx="'+(x+w)+'" cy="'+(y+r)+'" rx="'+e.toFixed(1)+'" ry="'+r+'" fill="none" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1"/>';
}
/* upright round stack with an elliptical top */
function pmCylV(x,y,w,h,fill){const e=w*.2;
  return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'"/><rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="url(#pmgCylV)"/>'+
    '<ellipse cx="'+(x+w/2)+'" cy="'+y+'" rx="'+(w/2)+'" ry="'+e.toFixed(1)+'" fill="#3A4656"/>'+
    '<path d="M'+x+' '+y+' v'+h+' M'+(x+w)+' '+y+' v'+h+'" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1"/>'+
    '<ellipse cx="'+(x+w/2)+'" cy="'+y+'" rx="'+(w/2)+'" ry="'+e.toFixed(1)+'" fill="none" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1"/>';
}
function pmGnd(cx,w){return '<ellipse cx="'+cx+'" cy="85" rx="'+w+'" ry="4.5" fill="url(#pmgGnd)"/>'}
function pmSvg(b){return '<svg viewBox="0 0 120 90" aria-hidden="true">'+b+'</svg>'}

const PM_DEFS='<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>'+
  '<linearGradient id="pmgFace" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#0B1E3A" stop-opacity=".12"/></linearGradient>'+
  '<linearGradient id="pmgSide" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0B1E3A" stop-opacity=".22"/><stop offset="1" stop-color="#0B1E3A" stop-opacity=".38"/></linearGradient>'+
  '<linearGradient id="pmgCylH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B1E3A" stop-opacity=".1"/><stop offset=".22" stop-color="#fff" stop-opacity=".75"/><stop offset=".45" stop-color="#fff" stop-opacity=".1"/><stop offset=".8" stop-color="#0B1E3A" stop-opacity=".18"/><stop offset="1" stop-color="#0B1E3A" stop-opacity=".38"/></linearGradient>'+
  '<linearGradient id="pmgCylV" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0B1E3A" stop-opacity=".25"/><stop offset=".3" stop-color="#fff" stop-opacity=".6"/><stop offset=".55" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#0B1E3A" stop-opacity=".4"/></linearGradient>'+
  '<radialGradient id="pmgCap" cx=".35" cy=".35" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#0B1E3A" stop-opacity=".3"/></radialGradient>'+
  '<radialGradient id="pmgGnd"><stop offset="0" stop-color="#0B1E3A" stop-opacity=".28"/><stop offset="1" stop-color="#0B1E3A" stop-opacity="0"/></radialGradient>'+
  '<radialGradient id="pmgVol" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#DDE5EE"/><stop offset="1" stop-color="#9FB0C4"/></radialGradient>'+
  '<linearGradient id="pmgGlass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>'+
'</defs></svg>';

const PM_IC={
  tower:pmSvg(pmGnd(58,48)+
    pmBox(20,34,64,48,16,'#DCE5EF')+
    /* louvers on the lower front, rain through the fill above */
    [64,69,74,79].map(y=>'<path d="M24 '+y+' h56" stroke="'+PM_INK+'" stroke-opacity=".3" stroke-width="1.6"/>').join('')+
    '<rect x="25" y="39" width="54" height="21" rx="1.5" fill="#C7D5E4"/><rect x="25" y="39" width="54" height="21" fill="url(#pmgFace)"/>'+
    '<g id="pmRain" class="pm-rain">'+[0,1,2,3,4,5,6,7,8].map(i=>'<path d="M'+(29+i*6)+' 40 v6" style="animation-delay:-'+((i*.23)%.7).toFixed(2)+'s"/>').join('')+'</g>'+
    /* fan stack and fan seen from a little above */
    pmCylV(43,18,30,13,'#C9D5E2')+
    '<g transform="translate(58 18) scale(1 .3)"><circle r="14" fill="#263547"/><g id="pmFan" class="pm-spin"><path d="M0 0 L13 -3 L13 3 Z M0 0 L-13 3 L-13 -3 Z M0 0 L3 13 L-3 13 Z M0 0 L-3 -13 L3 -13 Z" fill="#B9C7D8"/><circle r="3" fill="#E6EDF5"/></g></g>'+
    '<g id="pmPlume" class="pm-plume">'+[0,1,2].map(i=>'<circle cx="'+(52+i*6)+'" cy="12" r="5" style="animation-delay:-'+(i*.8).toFixed(1)+'s"/>').join('')+'</g>'),
  chiller:pmSvg(pmGnd(58,52)+
    '<rect x="10" y="78" width="92" height="5" rx="1" fill="#4B5A6E"/>'+
    '<path d="M18 74 v5 M90 74 v5" stroke="#4B5A6E" stroke-width="4"/>'+
    pmCylH(8,52,86,22,'#CFE3F7')+   /* evaporator */
    pmCylH(8,29,86,21,'#CFEDE7')+   /* condenser */
    /* motor and compressor on top */
    pmCylH(24,11,38,15,'#C9D3DF','pmMotor')+
    '<path d="M62 18 h8 v11" fill="none" stroke="#7D8A9B" stroke-width="5"/>'+
    /* OptiView panel */
    pmBox(76,6,20,18,6,'#E6EDF5')+'<rect x="79" y="9" width="11" height="7" rx="1" fill="#1D3B66"/><rect x="79" y="9" width="11" height="7" fill="url(#pmgGlass)"/>'+
    '<circle id="pmLamp" class="pm-lit" cx="92" cy="20" r="2.6" fill="#9AA6B4"/>'),
  bld:'',bldh:'',
  boil:pmSvg(pmGnd(58,50)+[[10,1],[60,2]].map(([x,n])=>
    pmCylV(x+22,10,8,22,'#8C99AA')+
    pmBox(x,32,38,50,12,'#E3E9F1')+
    '<rect x="'+(x+7)+'" y="54" width="22" height="18" rx="2.5" fill="#1C2735"/>'+
    '<path id="pmFl'+n+'" class="pm-flame" d="M'+(x+18)+' 71 C'+(x+9)+' 67 '+(x+12)+' 60 '+(x+18)+' 55 C'+(x+20)+' 60 '+(x+27)+' 64 '+(x+18)+' 71 Z" fill="#E8692E" opacity="0"/>'+
    '<rect x="'+(x+7)+'" y="54" width="22" height="18" rx="2.5" fill="url(#pmgGlass)"/>'+
    '<text x="'+(x+18)+'" y="46" text-anchor="middle" font-size="10" font-weight="800" fill="'+PM_INK+'">B-'+n+'</text>').join('')),
  /* Commons Raypak: one boiler */
  rpk:pmSvg(pmGnd(58,30)+
    pmCylV(62,10,8,22,'#8C99AA')+
    pmBox(40,32,38,50,12,'#E3E9F1')+
    '<rect x="47" y="54" width="22" height="18" rx="2.5" fill="#1C2735"/>'+
    '<path id="pmFlR" class="pm-flame" d="M58 71 C49 67 52 60 58 55 C60 60 67 64 58 71 Z" fill="#E8692E" opacity="0"/>'+
    '<rect x="47" y="54" width="22" height="18" rx="2.5" fill="url(#pmgGlass)"/>'+
    '<text x="59" y="46" text-anchor="middle" font-size="8" font-weight="800" fill="'+PM_INK+'">RAYPAK</text>'),
  phx:pmSvg(pmGnd(60,50)+
    '<rect x="12" y="79" width="94" height="4" rx="1" fill="#4B5A6E"/>'+
    pmCylH(18,16,76,6,'#AEB9C7')+
    pmBox(12,18,12,62,14,'#7D8A9B')+
    [0,1,2,3,4,5,6,7].map(i=>{const x=29+i*7.2;return pmBox(x,24,4,52,12,i%2?'#DCEAF8':'#D9EFEC',{cls:'pm-plate pm-lit'})}).join('')+
    pmBox(88,20,10,60,14,'#7D8A9B')+
    '<circle cx="18" cy="32" r="4" fill="#3B83C8" stroke="'+PM_INK+'" stroke-width="1"/><circle cx="18" cy="66" r="4" fill="#E8692E" opacity=".85" stroke="'+PM_INK+'" stroke-width="1"/>'),
  walk:pmSvg(pmGnd(56,50)+
    pmBox(52,16,22,10,10,'#C9D3DF')+'<g transform="translate(63 21)"><circle r="3.6" fill="#263547"/></g>'+
    pmBox(10,28,76,54,16,'#EEF4FA')+
    '<rect x="18" y="38" width="30" height="44" fill="#F8FBFE" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1"/><rect x="18" y="38" width="30" height="44" fill="url(#pmgFace)"/>'+
    '<rect x="42" y="56" width="3.5" height="11" rx="1.5" fill="'+PM_INK+'"/>'+
    '<g id="pmSnow" stroke="#3B83C8" stroke-width="2.4" stroke-linecap="round"><path d="M68 44 V64 M58 54 H78 M61 47 L75 61 M75 47 L61 61"/></g>')
};
function pmHouse(cls,win){return pmSvg(pmGnd(56,52)+
  pmBox(12,40,72,42,20,'#F4F7FB')+
  /* gable roof */
  '<polygon points="'+pmP([[48,18],[48+20*PM_DX,18-20*PM_DY],[84+20*PM_DX,40-20*PM_DY],[84,40]])+'" fill="#7D8A9B"/>'+
  '<polygon points="'+pmP([[48,18],[48+20*PM_DX,18-20*PM_DY],[84+20*PM_DX,40-20*PM_DY],[84,40]])+'" fill="url(#pmgSide)"/>'+
  '<polygon points="'+pmP([[8,41],[48,18],[88,41]])+'" fill="#E6EDF5" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1" stroke-linejoin="round"/>'+
  '<circle cx="48" cy="32" r="4" fill="#fff" stroke="'+PM_INK+'" stroke-opacity=".5"/>'+
  [[18,48],[34,48],[56,48],[70,48],[18,64],[70,64]].map(([x,y])=>'<rect class="'+cls+' pm-lit" x="'+x+'" y="'+y+'" width="9" height="10" rx="1" fill="'+win+'" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1"/><rect x="'+x+'" y="'+y+'" width="9" height="10" fill="url(#pmgGlass)"/>').join('')+
  '<rect x="40" y="62" width="14" height="20" fill="#C9D3DF" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1"/><rect x="40" y="62" width="14" height="20" fill="url(#pmgFace)"/>')}
PM_IC.bld=pmHouse('pm-win-c','#DCEAF8');
PM_IC.bldh=pmHouse('pm-win-h','#F8E3D2');
PM_IC.bldc=pmHouse('pm-win-r','#F8E3D2');
const PM_IMP='<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="21.5" rx="8" ry="1.6" fill="#0B1E3A" opacity=".18"/><circle cx="12" cy="12" r="10" fill="url(#pmgVol)" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="6.4" fill="#fff" stroke="currentColor" stroke-opacity=".5"/><g class="pm-spin stop"><path d="M12 12 L12 6 M12 12 L17.2 15 M12 12 L6.8 15" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></g><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>';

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
  return PM_DEFS+'<div class="pm-grid" id="pmGrid">'+
    '<div class="pm-sec pm-g-cool">Cooling</div>'+
    pmNode('tower','Cooling tower')+pmLink('cw','to chiller','to tower','CW pump')+pmNode('chiller','Chiller · York YK')+
    pmLink('chw','supply','return','CHW pump')+pmNode('bld','Building cooling')+
    pmNode('phx','PHX-1 free cooling',1)+
    '<div class="pm-sec pm-g-heat">Heating</div>'+
    pmNode('boil','Boilers B-1 / B-2')+pmLink('hw','supply','return','HW pump')+pmNode('bldh','Building heating')+
    '<div class="pm-sec pm-g-com">Commons heating</div>'+
    pmNode('rpk','Commons Raypak')+pmLink('rhw','to building','from building','Boiler pump')+pmNode('bldc','Commons building')+
    (typeof plBoxMapHtml==='function'?plBoxMapHtml():pmNode('walk','Walk-in cooler',1))+
    '</div>'+
    '<div class="pm-leg"><span><i style="background:'+plTc(44)+'"></i>Chilled water</span><span><i style="background:'+plTc(72)+'"></i>Condenser water</span>'+
    '<span><i style="background:'+plHc(150)+'"></i>Hot water</span><span><i style="background:#CBD3DD"></i>Stopped</span><span>Tap any equipment for its trend.</span></div>';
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
  const rn=$('pmRain');if(rn)rn.classList.toggle('off',!cw);
  const pl=$('pmPlume');if(pl)pl.classList.toggle('off',!(hz>=1&&cw));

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
  pmTx('pmS-walk','Keep 33 to 41°F · water-cooled');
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

  /* Commons Raypak, its own loop in Mech 101 */
  const C=typeof blrVals==='function'?blrVals('blr.commons'):{v:{},found:false}, c=C.v||{}, cn=v=>v==null||v===''||isNaN(+v)?null:+v;
  // old readings (BAS scanner not reporting): no flame or flow, and say so
  const rold=!!C.stale, rf=cn(c.fire), re=cn(c.err), rbad=re!=null&&re>=1&&!(rf>2), ron=rf!=null&&rf>2&&!rbad&&!rold, rflow=cn(c.flow);
  const rfl=$('pmFlR');if(rfl){rfl.setAttribute('opacity',ron?(.45+.55*Math.min(1,rf/100)).toFixed(2):rbad?'1':'0');rfl.setAttribute('fill',rbad?'#B8322A':'#E8692E');rfl.style.animationPlayState=ron?'running':'paused'}
  pmTx('pmC-rpk','Firing');pmTx('pmB-rpk',rbad?'Error '+Math.round(re):rf==null?'--':ron?Math.round(rf)+'%':'Idle');pmCls('pmB-rpk','pm-big',rbad?'bad':'');
  pmTx('pmS-rpk',!C.found?'Not on the BAS scan yet':rold?'Not live: last reading '+(typeof plAgo==='function'?plAgo(C.ts):''):c.sys_supply==null?'No supply reading':'Supply '+deg(cn(c.sys_supply))+(c.sys_sp!=null?' · target '+deg(cn(c.sys_sp)):''));
  const rp=!rold&&(cn(c.pump)!=null?cn(c.pump)>=1:rflow!=null?rflow>1:ron);
  const rs=cn(c.bldg_supply)!=null?cn(c.bldg_supply):cn(c.sys_supply), rr=cn(c.bldg_return);
  pmPipe('rhw','s',deg(rs),rp,plHc(rs),'');
  pmPipe('rhw','r',deg(rr),rp,plHc(rr),'');
  pmPump('rhw',rp,'Boiler pump'+(c.pump==null&&rflow==null?' --':rp?(rflow!=null?' · '+Math.round(rflow)+' gpm':''):' off'));
  const rdt=rs!=null&&rr!=null?rs-rr:null;
  pmTx('pmC-bldc','Delta T');pmTx('pmB-bldc',rdt==null?'--':rdt.toFixed(0)+'°F');
  pmTx('pmS-bldc',rp&&rflow!=null?Math.round(rflow)+' gpm to the building':rp?'Pump on':'No flow');
  document.querySelectorAll('.pm-win-r').forEach(w=>w.setAttribute('fill',rp&&rs!=null&&rs>=110?'#F6C79E':'#E6EDF5'));

  if(typeof plBoxMapRefresh==='function')plBoxMapRefresh(V);

  /* alarms onto equipment */
  const cnt={},lv={};
  A.forEach(a=>{const e=(typeof PL_EQ!=='undefined'?PL_EQ[a.rule]:'')||(typeof plBoxOfRule==='function'?plBoxOfRule(a.rule):'')||(/^blr\.commons\./.test(a.rule||'')?'rpk':'');/* plant alarms only; air-side alarms have their own strip below */
    if(!e)return;cnt[e]=(cnt[e]||0)+1;if(a.level==='critical')lv[e]='critical';else if(!lv[e])lv[e]='warn'});
  ['tower','chiller','bld','walk','phx','boil','bldh','rpk','bldc','frz','reach','bar'].forEach(k=>{
    const n=$('pmN-'+k);if(!n)return;n.classList.toggle('alm',lv[k]==='critical');n.classList.toggle('almw',lv[k]==='warn');
    pmTx('pmA-'+k,cnt[k]?String(cnt[k]):'');
  });
  const ch=$('pmN-chiller');if(ch)ch.setAttribute('aria-label','Chiller '+(V.fault?'tripped':run?'running':'off'));
}

/* tap: equipment to its trend or screen */
function plMapTap(k){
  if(k==='rpk'){PLVIEW='raypak';plBuilt='';drawPlant();return}
  if(k==='boil'||k==='bldc'){PLVIEW='boilers';plBuilt='';drawPlant();return}
  if((k==='frz'||k==='reach'||k==='bar')&&typeof plBoxSheet==='function'){plBoxSheet(k);return}
  const t={tower:'tower',chiller:'chw',bld:'chw',phx:'chw',walk:'walkin',bldh:'hw'}[k];
  if(t){PLTREND=t;PLVIEW='trends';plBuilt='';drawPlant()}
}
