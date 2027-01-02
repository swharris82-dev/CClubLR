/* Pictures for the Assets screen: one line drawing for each sort of thing the
   club owns, picked from the words in its name, with its type as the fallback.
   asTile(asset) gives the drawing on its tile: navy for machines, grey for
   furnishings and the building itself, so the machines stand out in a long list. */
(function(){
const A={
  ahu:'<rect x="2.5" y="7" width="19" height="11" rx="1.5"/><path d="M9 7v11M15 7v11M4.5 10l2.5 2.5-2.5 2.5"/><circle cx="12" cy="12.5" r="1.9"/><path d="M17.2 10.5h2.3M17.2 12.5h2.3M17.2 14.5h2.3"/>',
  chiller:'<rect x="3" y="5" width="18" height="5" rx="2.5"/><rect x="3" y="12.5" width="18" height="5" rx="2.5"/><path d="M7 10v2.5M17 10v2.5M6 17.5V20M18 17.5V20"/><path d="M12 6.3v2.4M10.9 6.9l2.2 1.2M13.1 6.9l-2.2 1.2"/>',
  tower:'<path d="M5 20 7 9h10l2 11zM7.5 9V6h9v3"/><path d="M9.5 4h5M6.3 13h11.4M5.7 16.5h12.6"/>',
  boiler:'<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M8 4V2.5M16 4V2.5M8 7.5h3"/><circle cx="15.5" cy="7.5" r="1"/><path d="M12 17.5c-2 0-3.2-1.2-3.2-2.9 0-2 1.9-2.7 2.3-4.6 1.8.8 4.1 2.5 4.1 4.6 0 1.7-1.2 2.9-3.2 2.9z"/>',
  heater:'<rect x="6.5" y="3.5" width="11" height="16" rx="3"/><path d="M9 3.5V2M15 3.5V2M9 19.5V21M15 19.5V21"/><path d="M12 8.2c1.5 1.8 2.3 2.9 2.3 4.1a2.3 2.3 0 0 1-4.6 0c0-1.2.8-2.3 2.3-4.1z"/>',
  condenser:'<rect x="3.5" y="4.5" width="17" height="14.5" rx="2"/><circle cx="12" cy="11.7" r="4.7"/><path d="M12 11.7c0-2 .8-3.2 2.2-3.6M12 11.7c1.7 1 2.3 2.3 1.9 3.7M12 11.7c-1.7 1-3.2.8-4.1-.2M6 19v1.5M18 19v1.5"/>',
  split:'<rect x="2.5" y="5" width="19" height="7.5" rx="2"/><path d="M5.5 10h13M7.5 15.5c0 1.5-1 1.5-1 3M12 15.5c0 1.5-1 1.5-1 3M16.5 15.5c0 1.5-1 1.5-1 3"/>',
  fan:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="1.6"/><path d="M12 10.4c-.8-2.5-.2-4.6 1.5-5.1 1.6 1 1.5 3.3-.2 5.1M13.5 12.7c2.5-.6 4.6.4 4.9 2.1-1.6 1.2-3.7.4-4.8-1.7M10.7 13c-1.8 1.9-4 2.3-5.1 1 .3-1.9 2.4-2.7 4.7-1.8"/>',
  pump:'<circle cx="9.5" cy="13" r="5.5"/><circle cx="9.5" cy="13" r="1.7"/><path d="M9.5 7.5H19v4h-4.2M3 20.5h13M6.5 17.6 5.5 20.5M12.5 17.6l1 2.9"/>',
  fridge:'<rect x="6" y="2.5" width="12" height="18" rx="2"/><path d="M6 9.5h12M9 5.5v1.8M9 12.5v3M8 20.5V22M16 20.5V22"/>',
  walkin:'<path d="M3 20.5V5.5L12 3l9 2.5v15z"/><rect x="8" y="8.5" width="8" height="12"/><path d="M13.8 14v1.8M10.8 11.3h2.4M12 10.1v2.4"/>',
  ice:'<path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2 3.8 16.8"/><path d="m9.8 4.5 2.2 2 2.2-2M9.8 19.5l2.2-2 2.2 2M4 10.3l2.8-.8-.7-2.9M20 13.7l-2.8.8.7 2.9M20 10.3l-2.8-.8.7-2.9M4 13.7l2.8.8-.7 2.9"/>',
  oven:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16"/><rect x="7" y="11" width="10" height="6.5" rx="1"/><path d="M7.3 5.5h.1M10.3 5.5h.1M13.6 5.5h.1M16.7 5.5h.1M9.5 13h5"/>',
  range:'<path d="M4 9h16v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19zM4 9V4.5h16V9M7 15h10v5.5M7 15v5.5M7 12h.1M10.3 12h.1M13.7 12h.1M17 12h.1M6.5 7h4M13.5 7h4"/>',
  fryer:'<path d="M5 9h14l-1 10.5H6zM8.5 9 7 3.5M15.5 9 17 3.5M9 13v3.5M12 13v3.5M15 13v3.5"/>',
  dish:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 7.5h16M7 5.3h3M16.8 5.3h.1"/><circle cx="12" cy="14" r="4"/><path d="M12 12a2 2 0 0 1 2 2"/>',
  mixer:'<path d="M5 20.5h13M7 20.5V9M5 9V5.5A1.5 1.5 0 0 1 6.5 4H17a2.5 2.5 0 0 1 0 5zM15 9v3M11 12h8c0 3.5-1.5 5.5-4 5.5s-4-2-4-5.5z"/>',
  hood:'<path d="M9 3h6v5l5.5 5v3h-17v-3L9 8zM8 19v2M12 19v2M16 19v2M3.5 13h17"/>',
  coffee:'<path d="M4.5 9h12v6a4.5 4.5 0 0 1-4.5 4.5H9A4.5 4.5 0 0 1 4.5 15zM16.5 10.5h1.3a2.7 2.7 0 0 1 0 5.4h-1.5M8 3.5c0 1.3-.8 1.3-.8 2.6M12.5 3.5c0 1.3-.8 1.3-.8 2.6"/>',
  kitchen:'<path d="M7 3v7a2 2 0 0 1-4 0V3M5 3v18M17.5 13.5V21M17.5 13.5C15 13.5 14.5 11 14.5 8.5S15.5 3 17.5 3z" transform="translate(1.7)"/>',
  bar:'<path d="M5 4.5h14L12 12.5zM12 12.5V20M8 20.5h8M7.5 7.3h9"/>',
  washer:'<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="13.5" r="4.7"/><path d="M8.3 14c1.3-1 2.5-1 3.7 0s2.4 1 3.7 0M7 6h2.5M16.8 6h.1"/>',
  mower:'<circle cx="6.5" cy="17" r="3"/><circle cx="18" cy="17.5" r="2.5"/><path d="M9.5 17.5h6M8 14.3V11h7l3 4M4.5 14.5V9.5H8M11.5 11V6h3.5M3.5 9.5h3"/>',
  tractor:'<circle cx="7.5" cy="15.5" r="5"/><circle cx="7.5" cy="15.5" r="1.5"/><circle cx="18.5" cy="18" r="2.5"/><path d="M12.5 17H16M9 10.7V4h6l1 7h4.5v5M6 4h10M18 11V7.5"/>',
  sprayer:'<path d="M3 13V7.5A1.5 1.5 0 0 1 4.5 6h8A1.5 1.5 0 0 1 14 7.5V15H3zM14 9.5h4l2.5 3V15H14"/><circle cx="7" cy="17.5" r="2.2"/><circle cx="17" cy="17.5" r="2.2"/><path d="M6 6V4h3v2M6 10h5"/>',
  cart:'<circle cx="6.5" cy="17.5" r="2.3"/><circle cx="17.5" cy="17.5" r="2.3"/><path d="M8.8 17.5h6.4M4.2 17.5H3V13h7.5v2.5M10.5 15.5H15l1.5-3.5h2L21 15v2.5h-1.2M5 13V5M17 12l-1.5-7M3.5 5h14.5"/>',
  truck:'<path d="M2.5 16.5v-10h11v10M13.5 9.5h4l4 4v3h-1.7M15.2 16.5H9.3M4.7 16.5H2.5"/><circle cx="7" cy="17" r="2.3"/><circle cx="17.5" cy="17" r="2.3"/>',
  forklift:'<circle cx="6.5" cy="18" r="2.3"/><circle cx="13" cy="18" r="2.3"/><path d="M4.2 18H3.5v-6H7V5h6l2 8v5.2M8.8 18h1.9M17.5 4v15H22M7 12h7.5"/>',
  tools:'<path d="M14.5 6.5a4 4 0 0 1 5.3-3.3L17 6l1 1 2.8-2.8a4 4 0 0 1-5.3 5.3L7 18a2.1 2.1 0 0 1-3-3z"/><path d="m4.5 4 4.5 4.5M14.5 14l5 5"/>',
  gym:'<path d="M7 8v8M4.5 9.5v5M2.5 11v2M17 8v8M19.5 9.5v5M21.5 11v2M7 12h10"/>',
  cardio:'<path d="M3 19.5h15l2.5-2M17 19.5 19.5 7H15"/><circle cx="10" cy="4.5" r="1.7"/><path d="m8 18 2-4-2.5-2 1.5-4 3 2 2.5-.5M10 14l3 1.5.5 2.5M8.8 8 6 10"/>',
  pool:'<path d="M2.5 17c1.6-1.3 3.1-1.3 4.7 0s3.2 1.3 4.8 0 3.2-1.3 4.8 0 3.1 1.3 4.7 0M2.5 20.5c1.6-1.3 3.1-1.3 4.7 0s3.2 1.3 4.8 0 3.2-1.3 4.8 0 3.1 1.3 4.7 0M8 15V5.5a2 2 0 0 1 4 0M16 15V5.5a2 2 0 0 1 4 0M8 8.5h8M8 12h8"/>',
  screen:'<rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M12 16.5V20M8 20.5h8"/>',
  speaker:'<rect x="6" y="2.5" width="12" height="19" rx="2"/><circle cx="12" cy="14.5" r="3.7"/><circle cx="12" cy="14.5" r=".8"/><circle cx="12" cy="6.8" r="1.5"/>',
  camera:'<path d="M3 8.5 16.5 5l1.8 6.5L4.7 15zM18 8.2l2.7-.7M9.5 14l1 3.5H4M4 15.5v4"/>',
  chair:'<path d="M7 3.5h10l-1 9H8zM6 12.5h12v3H6zM7.5 15.5V21M16.5 15.5V21M7.7 18.5h8.6"/>',
  sofa:'<path d="M5 11V7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5V11M3 12.5a2 2 0 0 1 4 0V14h10v-1.5a2 2 0 0 1 4 0V18H3zM5 18v2M19 18v2M12 5v9"/>',
  table:'<path d="M2.5 8.5h19M5.5 8.5 4 20M18.5 8.5 20 20M5 13.5h14M2.5 8.5v-2h19v2"/>',
  drape:'<path d="M3 3.5h18M5 3.5v17c3-3 5-8 5-17M19 3.5v17c-3-3-5-8-5-17"/>',
  mirror:'<ellipse cx="12" cy="10" rx="6.5" ry="7.5"/><path d="M12 17.5V21M8.5 21h7M9 9.5l3-3.5M10.5 13l4.5-5.5"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  floor:'<path d="M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M16 5v4.7M6 9.7v4.6M13 9.7v4.6M10 14.3V19M17.5 14.3V19"/>',
  ceiling:'<path d="M2.5 5h19l-3.5 10H6zM8.7 5l.9 10M15.3 5l-.9 10M4.3 10h15.4M9 19h6"/>',
  door:'<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3.5 21h17M15 12v1.5M9 6h6v3H9z"/>',
  window:'<rect x="4" y="3.5" width="16" height="16" rx="1"/><path d="M12 3.5v16M4 11.5h16M2.5 21h19"/>',
  roof:'<path d="M2.5 12.5 12 4l9.5 8.5M5.5 10v10.5h13V10M7 14h10M7 17.3h10M17 8.3V4.5h-2.5v1.6"/>',
  light:'<path d="M12 2.5V6M7 13a5 5 0 0 1 10 0zM5 13h14M10 16a2 2 0 0 0 4 0M6 18l-1.3 1.8M18 18l1.3 1.8M12 19.5v2"/>',
  lamp:'<path d="M9 3h6l3 8H6zM12 11v9.5M8 20.5h8"/>',
  lantern:'<path d="M8 7h8l1 11H7zM9 7l3-3.5L15 7M6 18h12v2.5H6zM12 15.5c-1.1 0-1.8-.7-1.8-1.7 0-1.2 1.1-1.6 1.8-3.1.7 1.5 1.8 1.9 1.8 3.1 0 1-.7 1.7-1.8 1.7z"/>',
  generator:'<rect x="2.5" y="7" width="19" height="11" rx="1.5"/><path d="M12.5 8.7 9.5 13h3l-1 3.5 3.5-4.7h-3zM5 18v2.5M19 18v2.5M17.5 7V4h2M5.5 10.5v4M18.5 10.5v4"/>',
  elevator:'<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M6.5 11.5 8 9.5l1.5 2M14.5 12.5l1.5 2 1.5-2"/>',
  fence:'<path d="M5 21V7l2-2.5L9 7v14M15 21V7l2-2.5L19 7v14M2.5 11h19M2.5 16.5h19"/>',
  paving:'<path d="M8.5 3 4 21M15.5 3 20 21M12 4v3M12 10.5v3M12 17v3.5"/>',
  course:'<path d="M9 19V3l8.5 3.8L9 10.5"/><ellipse cx="11.5" cy="19" rx="8.5" ry="2.3"/>',
  court:'<rect x="3" y="4.5" width="18" height="15" rx="1"/><path d="M12 3v18M3 8h18M3 16h18M7.5 8v8M16.5 8v8M7.5 12h9"/>',
  water:'<path d="M12 3c3.7 4.5 5.7 7.3 5.7 10.3a5.7 5.7 0 0 1-11.4 0C6.3 10.3 8.3 7.5 12 3zM9 13.5a3 3 0 0 0 3 3"/>',
  building:'<path d="M4 21V8l8-4.5L20 8v13M2.5 21h19M10 21v-5h4v5M8 11.5h.1M12 11.5h.1M16 11.5h.1"/>',
  project:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.7h6V4M8.5 10l1.3 1.3L12 9M14 10.2h2M8.5 15.5l1.3 1.3L12 14.5M14 15.7h2"/>',
  thing:'<path d="M4 12V5a1 1 0 0 1 1-1h7l8 8-8 8z"/><circle cx="8.5" cy="8.5" r="1.5"/>'
};
/* First match wins, so the exact words sit above the general ones. */
const W=[
  [/walk-?in/,'walkin'],[/ice (machine|maker|bin|&)|hoshizaki|\bice\b|soft serve/,'ice'],[/refrigerator|freezer|kegerator|merchandiser|glass chiller|beer cooler|reach-in|avantco|cooler box/,'fridge'],
  [/cooling tower/,'tower'],[/chiller/,'chiller'],[/booster heater|water heater|storage tank/,'heater'],[/boiler|raypak/,'boiler'],[/condensing|package unit|rooftop|heat pump/,'condenser'],
  [/mini[- ]?split|ductless/,'split'],[/exhaust hood|hood/,'hood'],[/air handl|make ?up air|fan coil|\bahu\b|\bfcu\b|swamp cooler|evaporator/,'ahu'],[/window treatment|drape|curtain|blind/,'drape'],
  [/\bfans?\b/,'fan'],[/pump|vfd|motor/,'pump'],[/dishwasher|glass ?washer/,'dish'],[/laundry|washing|dryer/,'washer'],[/fryer/,'fryer'],[/range|griddle|charbroiler|skillet|grill/,'range'],
  [/oven|warming|steamer|hot line|rotisserie|warmer/,'oven'],[/mixer|slicer|sealer|disposal|dough/,'mixer'],[/coffee|espresso|beverage/,'coffee'],[/margarita|portable bar/,'bar'],
  [/tractor|loader|trencher|material handler/,'tractor'],[/sprayer|spreader|chemical mixing|tank\b/,'sprayer'],[/mower|aerifer|roller|sweeper|sod cutter|bunker rake|blower/,'mower'],
  [/forklift/,'forklift'],[/golf cart|cart,|utility (cart|vehicle)|club car|e-z-go|cushman/,'cart'],[/vehicle|truck|trailer|van\b/,'truck'],
  [/aerobic|treadmill|elliptical|bike/,'cardio'],[/strength|weight|reformer/,'gym'],[/pool table|shuffleboard/,'table'],[/pool|diving|lifeguard|ultraviolet/,'pool'],
  [/camera|security/,'camera'],[/computer|server|\btv\b|television|monitor|projector|, display|\bpos\b/,'screen'],[/audio|speaker|sound/,'speaker'],[/visual|display/,'screen'],
  [/sofa|couch|lounge/,'sofa'],[/table|desk|cabinet|locker/,'table'],[/mirror/,'mirror'],[/clock/,'clock'],[/furniture|chair|stool|bench/,'chair'],
  [/ceiling|acoustical/,'ceiling'],[/flooring|carpet|tile|hardwood/,'floor'],[/lantern|sconce/,'lantern'],[/table lamp|floor lamp/,'lamp'],[/light|chandelier|lamp/,'light'],
  [/window|nana wall/,'window'],[/door|partition/,'door'],[/roof|siding|awning/,'roof'],[/generator|switchgear|panel/,'generator'],[/elevator|\blift\b/,'elevator'],
  [/fence|gate|windscreen/,'fence'],[/asphalt|cart path|concrete|parking/,'paving'],[/greens|tees|bunkers|bridge/,'course'],[/court|bubble|tennis/,'court'],[/water station|fountain|irrigation|satellite/,'water']
];
const K={'HVAC and plant':'ahu','Refrigeration and ice':'fridge','Kitchen and bar':'kitchen','Grounds equipment':'mower','Vehicles and carts':'cart',
  Fitness:'gym',Pool:'pool','Computers and AV':'screen','Furniture and decor':'chair','Floors and ceilings':'floor','Doors, windows and roof':'door',
  Lighting:'light','Building and site':'building','Renovation projects':'project',Other:'thing'};
/* Drawn on grey: what furnishes the place or is the place. */
const Q=/^(chair|sofa|table|drape|mirror|clock|floor|ceiling|door|window|roof|light|lamp|lantern|fence|paving|course|court|building|project|thing)$/;
const svg=p=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+p+'</svg>';
const tile=i=>'<span class="as-ic'+(Q.test(i)?' q':'')+'">'+svg(A[i])+'</span>';
window.asKindTile=k=>tile(K[k]||K.Other);
window.asPick=a=>{
  // Equipment records carry a tag for a name, so their type says what they are.
  const t=String(a.unit_only?a.note:a.name||'').toLowerCase();
  for(const [re,i] of W) if(re.test(t)) return i;
  return K[a.kind]||K.Other;
};
window.asTile=a=>tile(asPick(a));
window.AS_ART=A;
})();
