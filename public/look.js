/* Clubhouse IQ shared look: one icon set, status labels, meters and gauges.
   Every screen draws these through LK so they match. Loaded before the screens.
     LK.icon('flame')              an icon that takes the text color
     LK.tile('flame','late')       an icon on a colored tile
     LK.status('late','Overdue')   icon + word + color
     LK.meter(72)                  a bar, green at 90, amber at 75, red below
     LK.mix({ok:9,soon:2,late:1})  one bar split by state
     LK.gauge(81,{size:150})       the big dial, for dark surfaces
   Nothing here changes data. */
(function(){
const P={
  // status
  check:'<circle cx="12" cy="12" r="9"/><path d="m8 12.300 2.700 2.700L16 9.500"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5.200l3.300 2"/>',
  alert:'<path d="M12 3.500 2.800 19.500h18.400z"/><path d="M12 10v4.500M12 17v.1"/>',
  stop:'<path d="M8.300 3h7.400L21 8.300v7.400L15.700 21H8.300L3 15.700V8.300z"/><path d="m9 9 6 6M15 9l-6 6"/>',
  none:'<circle cx="12" cy="12" r="9" stroke-dasharray="3.500 3"/><path d="M8.500 12h7"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.500v.1"/>',
  // life safety
  extinguisher:'<path d="M8.500 9.500a3.500 3.500 0 0 1 7 0V20a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1z"/><path d="M10.500 6V3.500h3V6M13.500 4.500H17l2-1M10.500 4.500C7.500 4.500 5.500 6.500 5.500 10v2M8.500 13h7M8.500 17h7"/>',
  emergency_light:'<rect x="3" y="11" width="18" height="8.500" rx="1.500"/><circle cx="7.500" cy="7" r="2.800"/><circle cx="16.500" cy="7" r="2.800"/><path d="M8 15.300h6.500M12.300 13l2.300 2.300-2.300 2.300"/>',
  aed:'<path d="M12 20.500C6 16.500 3 13 3 9.200A4.700 4.700 0 0 1 12 7a4.700 4.700 0 0 1 9 2.200c0 3.800-3 7.300-9 11.300z"/><path d="m12.800 8.500-2.800 4.200h4L11.200 17"/>',
  fire_door:'<path d="M4 21h16M6 21V3.500h12V21"/><path d="M9 7h6v5H9zM15 16v.1"/>',
  sprinkler:'<path d="M3 4h18M12 4v4.500M9 8.500h6M12 8.500v4M8 12.500h8"/><path d="M7 16l-1.500 3M12 16v4M17 16l1.500 3M9.500 15.800l-.6 2.200M14.500 15.800l.6 2.200"/>',
  fire_alarm:'<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4"/><path d="M3 9.500c.2-2 1-3.700 2.300-5M21 9.500c-.2-2-1-3.700-2.300-5"/>',
  generator:'<rect x="2.500" y="7" width="19" height="11" rx="1.500"/><path d="M5 18v2.500M19 18v2.500M16 10.500h2.500M16 13h2.500"/><path d="m10.500 9-3 4h4l-2.700 3.500"/>',
  elevator:'<rect x="4" y="3" width="16" height="18" rx="1.500"/><path d="M12 3v18M6.800 11 8 9.300 9.200 11M14.800 13l1.200 1.700 1.200-1.700"/>',
  flame:'<path d="M12 21.500c-4 0-6.800-2.700-6.800-6.500 0-3 1.800-5 3.500-6.700.2 1.700.9 2.800 2 3.400-.2-3.500 1-6.700 3.600-9.200.2 3.200 4.500 5.800 4.500 12 0 4.200-2.800 7-6.800 7z"/><path d="M12 21.500c-1.700 0-2.900-1.200-2.900-2.900 0-1.600 1.200-2.700 2.900-4.400 1.700 1.700 2.900 2.800 2.900 4.400 0 1.700-1.200 2.900-2.900 2.900z"/>',
  shield:'<path d="M12 3 4.500 6v5.600c0 4.300 3 7.600 7.500 9.400 4.500-1.800 7.500-5.100 7.500-9.400V6z"/><path d="m8.800 12 2.300 2.300 4.200-4.500"/>',
  certificate:'<path d="M5 3h14v12H5zM8.500 7h7M8.500 10.500h4"/><circle cx="15.500" cy="15" r="3"/><path d="m13.800 17.500-.8 4 2.500-1.300 2.500 1.300-.8-4"/>',
  // places and things
  building:'<path d="M4 21V8l8-4.500L20 8v13M2.500 21h19M9.500 21v-5h5v5M8 11.500h.1M12 11.500h.1M16 11.500h.1"/>',
  pin:'<path d="M12 21.500c-4.500-4.300-7-7.700-7-11.200a7 7 0 0 1 14 0c0 3.500-2.500 6.900-7 11.200z"/><circle cx="12" cy="10.300" r="2.500"/>',
  calendar:'<rect x="3.500" y="5" width="17" height="15.500" rx="2"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
  walk:'<circle cx="13" cy="4.200" r="1.700"/><path d="m8 11 3-3.500 3 .7 1.500 3 3 1.300M11 8l-1 5.500 3.500 3V21.500M10 13.500l-1 4-3 4"/>',
  clipboard:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.500V3.300c0-.4.400-.8.800-.8h4.400c.400 0 .800.400.800.800v1.200M8.800 11h6.400M8.800 15h6.400"/>',
  binder:'<path d="M6 3h12.500A1.500 1.500 0 0 1 20 4.500v15a1.500 1.500 0 0 1-1.500 1.500H6zM6 3v18M3.500 7H8M3.500 12H8M3.500 17H8M12 8h4.500M12 11.500h4.500"/>',
  file:'<path d="M6.500 3H14l4.500 4.500V21h-12zM14 3v4.500h4.500M9.500 12.500h6M9.500 16h6"/>',
  print:'<path d="M7 8V3h10v5M7 17H4.500A1.500 1.500 0 0 1 3 15.500v-6A1.500 1.500 0 0 1 4.500 8h15A1.500 1.500 0 0 1 21 9.500v6a1.500 1.500 0 0 1-1.500 1.500H17M7 14h10v7H7z"/>',
  wrench:'<path d="M14.500 6.500a4.500 4.500 0 0 1 5.800-1.300L17.500 8l.5 2.500 2.500.5 2-2a4.500 4.500 0 0 1-6.300 5L9 21.200a2 2 0 0 1-3-3L13.300 11a4.500 4.500 0 0 1 1.200-4.500z" transform="translate(-1.500 0)"/>',
  box:'<path d="M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10"/>',
  truck:'<path d="M2.500 6.500h11V16h-11zM13.500 10H18l3.500 3.300V16h-8"/><circle cx="7" cy="17.500" r="2"/><circle cx="17" cy="17.500" r="2"/>',
  money:'<path d="M12 3v18M16.500 7.500c-.700-1.500-2.300-2.300-4.500-2.300-2.700 0-4.500 1.200-4.500 3.300 0 4.700 9.300 2.300 9.300 7 0 2.100-2 3.400-4.800 3.400-2.500 0-4.300-1-5-2.700"/>',
  people:'<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.5-3.600 3-5.500 6.500-5.500s6 1.900 6.500 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.800c1.800.8 2.800 2.500 3 5.200"/>',
  chart:'<path d="M4 20.500h16.500M7 17v-5M12 17V5.500M17 17V9"/>',
  trend:'<path d="M3.500 4v16.500h17M7 15.500l4-4.500 3 2.500 5.500-7M15.500 6.500h4v4"/>',
  thermometer:'<path d="M10 13.800V5a2.300 2.300 0 0 1 4.600 0v8.800a4.300 4.300 0 1 1-4.600 0zM12.300 9v8.500"/>',
  drop:'<path d="M12 3c4 4.800 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6.200 6-11z"/>',
  fan:'<circle cx="12" cy="12" r="1.800"/><path d="M12 10.200C10 7 11 3.500 14 3.500c2.500 0 2.800 3.500-.700 7.200M13.800 12c3.200-2 6.700-1 6.700 2 0 2.500-3.500 2.800-7.200-.7M12 13.800c2 3.200 1 6.700-2 6.700-2.500 0-2.800-3.500.7-7.200M10.200 12c-3.200 2-6.700 1-6.700-2 0-2.500 3.500-2.800 7.200.7"/>',
  snow:'<path d="M12 2.500v19M3.800 7.300l16.400 9.400M20.200 7.300 3.800 16.700M9.500 4 12 6.500 14.500 4M9.500 20l2.500-2.500 2.500 2.500"/>',
  bolt:'<path d="M13 2.500 5 13.500h6.500L10.500 21.500 19 10h-6.500z"/>',
  kitchen:'<path d="M7 3v7a2 2 0 0 0 2 2v9M5 3v6M9 3v6M17 3c-1.700 1.500-2.500 3.600-2.500 6.500V13H17v8"/>',
  tag:'<path d="M4 12V5a1 1 0 0 1 1-1h7l8 8-8 8z"/><circle cx="8.500" cy="8.500" r="1.500"/>',
  qr:'<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h3v3h-3zM20 14v.1M17.500 20H20v-2.500"/>',
  // actions
  okmark:'<path d="m5.500 12.500 4.200 4.200L18.500 7.800" stroke-width="2.600"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',search:'<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
  scan:'<path d="M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16M4 12h16"/>',
  edit:'<path d="M4 20h4L19.500 8.500l-4-4L4 16zM13 7l4 4"/>',down:'<path d="m6 9.500 6 6 6-6"/>',left:'<path d="m14.500 6-6 6 6 6"/>',right:'<path d="m9.500 6 6 6-6 6"/>',
  phone:'<path d="M5 4h4l1.700 4.500-2.200 1.700a12 12 0 0 0 5.300 5.300l1.700-2.200L20 15v4a1.500 1.500 0 0 1-1.600 1.500C10.500 20 4 13.500 3.500 5.600A1.500 1.500 0 0 1 5 4z"/>',
  history:'<path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4.300l3 1.700"/>'
};
const icon=(n,c)=>'<svg class="ic'+(c?' '+c:'')+'" viewBox="0 0 24 24" aria-hidden="true">'+(P[n]||P.info)+'</svg>';
const ST={ok:'check',soon:'clock',late:'alert',never:'none',failed:'stop',info:'info',none:'none'};
const col=(p,a,b)=>p>=(a||90)?'ok':p>=(b||75)?'soon':'late';
const num=p=>Math.max(0,Math.min(100,+p||0));
/* What kind of work or equipment something is, by its category or type words. */
const CAT=[[/life|fire|safety/i,'shield'],[/heat pump|rooftop|package|split|air hand|fan coil|hvac/i,'fan'],[/control|\bbas\b/i,'chart'],[/boiler|heater|heating|steam/i,'flame'],[/tower|chill|refriger|cooler|freez|ice/i,'snow'],[/water|plumb|pool|pump/i,'drop'],[/electr|light|power/i,'bolt'],[/kitchen|hood|grease/i,'kitchen'],[/hvac|air|fan|coil|heat pump|filter/i,'fan'],[/ground|golf|course/i,'pin'],[/build|door|roof/i,'building'],[/^pm$/i,'calendar']];
const cat=s=>{const m=CAT.find(x=>x[0].test(s||''));return m?m[1]:'wrench'};
const MO=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
window.LK={icon,has:n=>!!P[n],cat,
  /* A little calendar page for a date: LK.leaf('2027-01-05','late') */
  leaf:(d,s)=>{const p=String(d||'').split('-');return '<span class="leaf'+(s?' '+s:'')+'"><small>'+(MO[+p[1]-1]||'')+'</small><b data-noi18n>'+(+p[2]||'')+'</b></span>'},
  /* Small labelled columns: LK.load([{l:'This week',n:7,s:'late'}]) */
  load:a=>{const m=Math.max(1,...a.map(x=>x.n));return '<div class="load">'+a.map(x=>'<div><b data-noi18n>'+x.n+'</b><i class="'+(x.s||'')+'" style="height:'+(x.n?Math.max(4,Math.round(x.n/m*58)):2)+'px"></i><span>'+x.l+'</span></div>').join('')+'</div>'},
  tile:(n,s)=>'<span class="ic-t'+(s?' '+s:'')+'">'+icon(n)+'</span>',
  status:(s,l)=>'<span class="st '+s+'">'+icon(ST[s]||'info')+'<span>'+l+'</span></span>',
  tone:col,
  meter:(p,s)=>'<span class="mtr"><i class="'+(s||col(p))+'" style="width:'+num(p)+'%"></i></span>',
  mix:m=>{const t=(m.ok||0)+(m.soon||0)+(m.late||0);return '<span class="mix">'+(t?['ok','soon','late'].filter(k=>m[k]).map(k=>'<i class="'+k+'" style="flex:'+m[k]+'"></i>').join(''):'<i class="none" style="flex:1"></i>')+'</span>'},
  /* Three-quarter dial. On navy by default; light:1 for white cards. */
  gauge:(p,o)=>{o=o||{};const s=o.size||148,c={ok:['--night-ok','--ok-line'],soon:['--night-soon','--soon-line'],late:['--night-late','--late-line']}[o.state||col(p)][o.light?1:0],d='M22 94.500A44 44 0 1 1 98 94.500';
    return '<svg class="gauge" viewBox="0 0 120 112" width="'+s+'" height="'+Math.round(s*.933)+'" role="img" aria-label="'+num(p)+' of 100">'+
      '<path d="'+d+'" stroke="'+(o.light?'var(--raised)':'rgba(255,255,255,.13)')+'" stroke-width="9"/>'+
      (num(p)?'<path class="v" d="'+d+'" pathLength="100" stroke-dasharray="'+num(p)+' 100" stroke="var('+c+')" stroke-width="9"/>':'')+
      '<text x="60" y="78" text-anchor="middle" data-noi18n style="font:700 42px var(--serif);letter-spacing:-1px;fill:'+(o.light?'var(--text)':'#fff')+'">'+num(p)+'</text>'+
      '<text x="60" y="101" text-anchor="middle" style="font:600 11.500px var(--body);fill:'+(o.light?'var(--dim)':'var(--night-mid)')+'">'+(o.label||'out of 100')+'</text></svg>'}
};
})();
