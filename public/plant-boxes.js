/* Cold boxes on the Plant screens (12/10).
   The walk-in freezer, the cook line reach-in and the bar cooler, drawn next
   to the water-cooled main kitchen walk-in on the plant map, the full
   drawing, the status strip and the summary rows. Tap any of them for the
   reading, where it came from, the week's log and what to check.

   Readings come from /api/plant (boxes.js): the BAS where a point exists and
   is fresh (the walk-in freezer, WI-FRZ), otherwise the last kitchen
   temperature log. In demo mode a box with no real reading gets a simulated
   one, and the "Walk-in freezer warming" scenario drives the freezer. */

const PLB_DEF=[
  {k:'frz',n:'Walk-in freezer',short:'Freezer',kind:'freezer',limit:0,hi:10,band:[-10,0],sc:[-20,30]},
  {k:'reach',n:'Cook line reach-in',short:'Reach-in',kind:'cooler',limit:41,band:[33,41],sc:[25,55]},
  {k:'bar',n:'Bar cooler',short:'Bar cooler',kind:'cooler',limit:41,band:[33,41],sc:[25,55]}
];
const PLB_CHECKS={
  freezer:['Door shut, strip curtain down, door gasket and door heater free of ice.','Evaporator fans running and the coil clear. A long defrost or a stuck defrost timer reads warm for a while.','Condensing unit running: compressor on, condenser coil clean, fan turning.','Move product to another freezer if it stays above 10°F.'],
  cooler:['Door closing and sealing. Gaskets torn or a door propped open show up as warm readings.','Condenser coil clean and its fan running. Dirty coils are the top cause of a warm reach-in.','Evaporator fan running and the drain not frozen.','Check the probe or thermometer against a second thermometer before chasing a real problem.']
};

/* ---------- view model ---------- */
function plBoxes(sim){
  const srv=(typeof PL!=='undefined'&&PL&&Array.isArray(PL.boxes))?PL.boxes:[];
  return PLB_DEF.map(d=>{
    const b=Object.assign({k:d.k,name:d.n,kind:d.kind,limit:d.limit,temp:null,src:null,at:null,by:'',state:'none',note:'',log:[]},srv.find(x=>x&&x.k===d.k)||{});
    b.short=d.short;b.hi=d.hi!=null?d.hi:b.limit;b.band=d.band;b.sc=d.sc;
    const force=sim&&d.k==='frz'&&typeof PLSCEN!=='undefined'&&PLSCEN==='freezer';
    if(sim&&sim[d.k]!=null&&(b.temp==null||force)){
      b.temp=sim[d.k];b.src='sim';b.at=null;b.by='';
      b.state=b.temp>b.hi?'bad':b.temp>b.limit?'warn':'ok';
      b.note=b.state==='warn'?'Over '+b.limit+'°F. Could be a defrost; check again in 30 minutes.':'';
    }
    return b;
  });
}
/* ok -> '', warn -> 'warn', bad -> 'bad'; a stale log is not a temperature problem */
function plBoxCls(b){return b.state==='bad'?'bad':b.state==='warn'?'warn':''}
function plBoxTime(at){
  if(!at)return null;const s=String(at),d=new Date(s.includes('T')?s:s.replace(' ','T')+'Z');
  if(isNaN(d))return null;
  const now=new Date(),t=d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  if(d.toDateString()===now.toDateString())return t;
  const y=new Date(now);y.setDate(now.getDate()-1);if(d.toDateString()===y.toDateString())return 'yesterday '+t;
  return d.toLocaleDateString([],{weekday:'short',month:'numeric',day:'numeric'})+' '+t;
}
function plBoxSrc(b,long){
  if(b.src==='bas')return long?'BAS, '+plAgo(b.at):'BAS';
  if(b.src==='log'){const t=plBoxTime(b.at);return 'Logged '+(t||'')+(long&&b.by?' by '+b.by:'')}
  if(b.src==='sim')return 'Demo value';
  return long?(b.note||'No reading'):'No reading';
}
/* tight label for the drawing, where each unit is about 70px wide */
function plBoxSrcTiny(b){
  if(b.src==='bas')return 'BAS';if(b.src==='sim')return 'Demo';
  if(b.src==='log'){const s=String(b.at||''),d=new Date(s.includes('T')?s:s.replace(' ','T')+'Z');if(isNaN(d))return 'Log';
    return 'Log '+(d.toDateString()===new Date().toDateString()?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):(d.getMonth()+1)+'/'+d.getDate())}
  return 'No reading';
}
function plBoxDeg(b){return b.temp==null||isNaN(b.temp)?'--':plF(b.temp)+'°F'}
function plBoxLim(b){return b.kind==='freezer'?'Keep '+b.limit+'°F or below':'Keep '+b.limit+'°F or below'}
/* plant alarms that belong to a box (the BAS freezer point) */
function plBoxOfRule(rule){rule=String(rule||'');if(rule==='freezer'||/^ref\.101105-8\./.test(rule))return 'frz';return ''}

/* ---------- plant map icons (plant-map.js) ---------- */
if(typeof PM_IC!=='undefined'){
  PM_IC.frz=pmSvg(pmGnd(56,50)+
    pmBox(52,16,22,10,10,'#C9D3DF')+'<g transform="translate(63 21)"><g class="pm-spin" id="pmFanF"><path d="M0 0 L0 -3.4 M0 0 L3 1.8 M0 0 L-3 1.8" stroke="#263547" stroke-width="1.6" stroke-linecap="round"/></g></g>'+
    pmBox(10,28,76,54,16,'#DDE8F4')+
    '<rect id="pmFrostF" x="10" y="28" width="76" height="54" fill="#BFE6FF" opacity=".35"/>'+
    '<rect x="18" y="38" width="30" height="44" fill="#F3F8FD" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1"/><rect x="18" y="38" width="30" height="44" fill="url(#pmgFace)"/>'+
    '<rect x="42" y="56" width="3.5" height="11" rx="1.5" fill="'+PM_INK+'"/>'+
    '<g id="pmSnowF" stroke="#3B83C8" stroke-width="2.4" stroke-linecap="round"><path d="M68 42 V66 M56 54 H80 M60 46 L76 62 M76 46 L60 62"/><circle cx="68" cy="54" r="3" fill="#fff" stroke-width="1.6"/></g>');
  PM_IC.reach=pmSvg(pmGnd(56,40)+
    pmBox(26,14,58,68,14,'#C9D3DF')+
    [0,1].map(i=>{const x=30+i*26;return '<rect x="'+x+'" y="22" width="24" height="54" rx="1.5" fill="#E9F3FC" stroke="'+PM_INK+'" stroke-opacity=".55" stroke-width="1.1"/>'+
      '<rect class="pm-glassR pm-lit" x="'+(x+2)+'" y="24" width="20" height="50" fill="#BFE6FF" opacity=".55"/>'+
      [36,50,64].map(y=>'<line x1="'+(x+2)+'" x2="'+(x+22)+'" y1="'+y+'" y2="'+y+'" stroke="#7D8A9B" stroke-width="1.2"/>').join('')+
      '<rect x="'+(x+4)+'" y="29" width="6" height="7" fill="#E8692E" opacity=".7"/><rect x="'+(x+12)+'" y="43" width="8" height="7" fill="#1F7A56" opacity=".6"/><rect x="'+(x+5)+'" y="57" width="7" height="7" fill="#D99A06" opacity=".7"/>'+
      '<rect x="'+(x+(i?3:19))+'" y="44" width="2" height="12" rx="1" fill="'+PM_INK+'"/>'}).join('')+
    '<rect x="28" y="16" width="54" height="4" fill="#7D8A9B"/>');
  PM_IC.bar=pmSvg(pmGnd(56,52)+
    /* bottles on the counter */
    [[18,'#1F7A56'],[27,'#8A5A00'],[36,'#3B83C8'],[70,'#B8322A'],[79,'#1F7A56']].map(([x,c])=>'<rect x="'+x+'" y="34" width="6" height="13" rx="1.5" fill="'+c+'" opacity=".85"/><rect x="'+(x+2)+'" y="28" width="2" height="7" fill="'+c+'" opacity=".85"/>').join('')+
    pmBox(8,47,92,6,10,'#8C7B66')+
    pmBox(10,53,88,30,10,'#3A4656')+
    [0,1,2].map(i=>{const x=14+i*28;return '<rect x="'+x+'" y="57" width="24" height="22" rx="1.5" fill="#22303F" stroke="#9AA6B4" stroke-width="1"/>'+
      '<rect class="pm-glassB pm-lit" x="'+(x+2)+'" y="59" width="20" height="18" fill="#BFE6FF" opacity=".45"/>'+
      [0,1,2,3].map(j=>'<rect x="'+(x+4+j*4.5)+'" y="'+(j%2?66:64)+'" width="3" height="'+(j%2?10:12)+'" rx="1" fill="'+['#1F7A56','#8A5A00','#B8322A','#D99A06'][j]+'" opacity=".8"/>').join('')}).join(''));
}
function plBoxMapHtml(){
  return '<div class="pm-sec pm-g-ref">Walk-ins and coolers</div><div class="pm-refs">'+
    pmNode('walk','Walk-in cooler',1)+PLB_DEF.map(d=>pmNode(d.k,d.n,1)).join('')+'</div>';
}
function plBoxMapRefresh(V){
  (V.boxes||[]).forEach(b=>{
    pmTx('pmC-'+b.k,'Box');pmTx('pmB-'+b.k,plBoxDeg(b));pmCls('pmB-'+b.k,'pm-big',plBoxCls(b));
    pmTx('pmS-'+b.k,(b.kind==='freezer'?'Max 0°F':'Max '+b.limit+'°F')+' · '+plBoxSrc(b));
    pmCls('pmS-'+b.k,'pm-st',b.state==='bad'?'bad':'');
    const n=$('pmN-'+b.k);if(n)n.setAttribute('aria-label',b.name+' '+plBoxDeg(b)+', '+plBoxSrc(b));
  });
  const f=(V.boxes||[]).find(b=>b.k==='frz');
  if(f){const sn=$('pmSnowF');if(sn)sn.setAttribute('stroke',f.state==='bad'?'#B8322A':f.state==='warn'?'#D99A06':'#3B83C8');
    const fr=$('pmFrostF');if(fr)fr.setAttribute('opacity',f.temp!=null&&f.temp<=f.limit?'.35':'0');}
  const g=(cls,b)=>document.querySelectorAll(cls).forEach(e=>e.setAttribute('fill',b&&b.state==='bad'?'#F8D3CC':b&&b.temp!=null?'#BFE6FF':'#DCE3EA'));
  g('.pm-glassR',(V.boxes||[]).find(b=>b.k==='reach'));g('.pm-glassB',(V.boxes||[]).find(b=>b.k==='bar'));
}

/* ---------- full drawing (plant-ui.js) ----------
   Lower left corner, under the main walk-in: three small units with a
   readout under each. Tap one for its sheet. */
function plBoxSvg(){
  const ro=(k,x)=>'<rect x="'+(x+2)+'" y="720" width="66" height="22" rx="5" fill="#0b1a33"/><text id="plbT-'+k+'" x="'+(x+35)+'" y="736" text-anchor="middle" font-size="15" font-weight="800" fill="#7fd8a6">--</text>';
  const lab=(k,x,t)=>'<text x="'+(x+35)+'" y="755" text-anchor="middle" font-size="11.5" font-weight="700" fill="#cfdcec">'+t+'</text><text id="plbS-'+k+'" x="'+(x+35)+'" y="767" text-anchor="middle" font-size="9.5" font-weight="600" fill="#7f97b5"></text>';
  const hit=(k,x,n)=>'<rect class="pl-hit" tabindex="0" role="button" aria-label="'+n+'" x="'+(x-2)+'" y="650" width="74" height="120" rx="10" onclick="plBoxSheet(\''+k+'\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();plBoxSheet(\''+k+'\')}"><title>'+n+'</title></rect>';
  const blades='<path d="M0 0 C3 -5 8 -5 9 -1 C6 0 3 1 0 0Z" fill="#9fb4cc"/>';
  return '<g id="plBoxes">'+
   '<text x="10" y="644" font-size="12" font-weight="700" fill="#7f97b5" letter-spacing=".5">KITCHEN AND BAR</text>'+
   '<g filter="url(#plShadow)">'+
   /* walk-in freezer */
    '<rect x="10" y="656" width="66" height="60" rx="4" fill="#dfe8f2" stroke="#8b98a8" stroke-width="2"/>'+
    '<line x1="54" y1="658" x2="54" y2="714" stroke="#c3ccd7"/>'+
    '<rect x="16" y="664" width="28" height="50" rx="2" fill="#d2dce7" stroke="#8b98a8"/><rect x="38" y="684" width="3.5" height="11" rx="1.5" fill="#55657a"/>'+
    '<circle cx="65" cy="674" r="8" fill="#33445c" stroke="#55657a" stroke-width="1.5"/><g transform="translate(65 674)"><g id="plbFanF" class="pl-spin">'+[0,120,240].map(a=>'<g transform="rotate('+a+')">'+blades+'</g>').join('')+'</g><circle r="1.8" fill="#c9d4e1"/></g>'+
    '<g id="plbSnowF" stroke="#7fc4ff" stroke-width="2" stroke-linecap="round"><path d="M65 690 V708 M56 699 H74 M59 693 L71 705 M71 693 L59 705"/></g>'+
    '<rect id="plbFrostF" x="10" y="656" width="66" height="60" rx="4" fill="#bfe6ff" opacity=".22"/>'+
   /* cook line reach-in */
    '<rect x="88" y="652" width="66" height="64" rx="4" fill="url(#plMetal)" stroke="#55657a" stroke-width="2"/>'+
    '<rect x="90" y="654" width="62" height="5" fill="#55657a"/>'+
    [0,1].map(i=>{const x=92+i*30;return '<rect x="'+x+'" y="662" width="28" height="50" rx="2" fill="#2b3b52"/><rect class="plbGlassR" x="'+(x+2)+'" y="664" width="24" height="46" fill="#bfe6ff" opacity=".5"/>'+
      [676,690].map(y=>'<line x1="'+(x+2)+'" x2="'+(x+26)+'" y1="'+y+'" y2="'+y+'" stroke="#55657a" stroke-width="1.5"/>').join('')+
      '<rect x="'+(x+4)+'" y="668" width="7" height="7" fill="#e0663a" opacity=".8"/><rect x="'+(x+14)+'" y="681" width="9" height="8" fill="#2f9a63" opacity=".7"/><rect x="'+(x+6)+'" y="696" width="8" height="10" fill="#e9a23b" opacity=".75"/>'+
      '<rect x="'+(x+(i?3:23))+'" y="680" width="2" height="14" rx="1" fill="#0b1a33"/>'}).join('')+
   /* bar cooler: bottles on the counter, glass doors below */
    [[168,'#2f9a63'],[178,'#a86b1a'],[188,'#3d8fd6'],[212,'#c94a35'],[222,'#2f9a63']].map(([x,c])=>'<rect x="'+x+'" y="678" width="7" height="14" rx="2" fill="'+c+'"/><rect x="'+(x+2.5)+'" y="671" width="2" height="8" fill="'+c+'"/>').join('')+
    '<rect x="162" y="691" width="72" height="5" rx="1.5" fill="#8c7b66"/>'+
    '<rect x="164" y="696" width="68" height="22" rx="3" fill="#2b3b52" stroke="#55657a" stroke-width="1.5"/>'+
    [0,1,2].map(i=>{const x=167+i*22;return '<rect class="plbGlassB" x="'+x+'" y="699" width="19" height="16" rx="1.5" fill="#bfe6ff" opacity=".45"/>'+
      [0,1,2].map(j=>'<rect x="'+(x+3+j*5.5)+'" y="'+(j%2?705:703)+'" width="3.5" height="'+(j%2?9:11)+'" rx="1" fill="'+['#2f9a63','#a86b1a','#c94a35'][j]+'"/>').join('')}).join('')+
   '</g>'+
   ro('frz',8)+ro('reach',86)+ro('bar',164)+
   lab('frz',8,'Walk-in freezer')+lab('reach',86,'Cook line reach-in')+lab('bar',164,'Bar cooler')+
   hit('frz',8,'Walk-in freezer')+hit('reach',86,'Cook line reach-in')+hit('bar',164,'Bar cooler')+
  '</g>';
}
function plBoxSvgUpdate(V){
  if(!$('plBoxes'))return;
  (V.boxes||[]).forEach(b=>{
    const t=$('plbT-'+b.k);if(t){if(typeof plTween==='function'&&b.temp!=null)plTween(t,plF(b.temp)+'°');else t.textContent=b.temp==null?'--':plF(b.temp)+'°';
      t.setAttribute('fill',b.state==='bad'?'#ff8a7a':b.state==='warn'?'#ffc53d':b.temp==null?'#7f97b5':'#7fd8a6')}
    const s=$('plbS-'+b.k);if(s)s.textContent=plBoxSrcTiny(b);
  });
  const B=k=>(V.boxes||[]).find(b=>b.k===k)||{};
  const f=B('frz');
  const fr=$('plbFrostF');if(fr)fr.setAttribute('opacity',f.temp!=null&&f.temp<=f.limit?'.22':'0');
  const sn=$('plbSnowF');if(sn)sn.setAttribute('stroke',f.state==='bad'?'#ff8a7a':f.state==='warn'?'#ffc53d':'#7fc4ff');
  const glass=(cls,b)=>document.querySelectorAll(cls).forEach(e=>{e.setAttribute('fill',b.state==='bad'?'#ffb4aa':'#bfe6ff');e.setAttribute('opacity',b.temp==null?'.2':'.5')});
  glass('.plbGlassR',B('reach'));glass('.plbGlassB',B('bar'));
}

/* ---------- status strip pill and summary rows ---------- */
function plBoxPill(V){
  const all=[{name:'Walk-in cooler',short:'Walk-in',temp:V.walk,state:V.walk==null?'none':V.walk>41?'bad':'ok'}].concat(V.boxes||[]);
  const bad=all.filter(b=>b.state==='bad'),warn=all.filter(b=>b.state==='warn'),have=all.filter(b=>b.temp!=null);
  if(bad.length)return {v:bad.length>1?bad.length+' too warm':bad[0].short+' '+plF(bad[0].temp)+'°',cls:'bad'};
  if(warn.length)return {v:warn[0].short+' '+plF(warn[0].temp)+'°',cls:'warn'};
  if(!have.length)return {v:'--',cls:''};
  return {v:have.length===all.length?'All '+all.length+' OK':have.length+' of '+all.length+' OK',cls:'run'};
}
function plBoxSumRows(V){
  const hist=b=>{
    if(b.src==='sim'&&typeof PLHIST!=='undefined')return PLHIST.slice(-240).map(r=>r['box_'+b.k]).filter(v=>v!=null&&!isNaN(v));
    if(b.src==='bas'&&typeof PLS_HIST!=='undefined'){const s=PLS_HIST.series['ref.101105-8.temp'];return s?s.map(p=>p[1]):null}
    return (b.log||[]).map(p=>p[1]);
  };
  return (V.boxes||[]).map(b=>({l:b.name,sub:plBoxSrc(b),v:b.temp,u:'°F',sp:null,band:b.band,sc:b.sc,k:'box:'+b.k,s:plBoxCls(b),hist:hist(b)}));
}

/* ---------- sheets ---------- */
function plBoxListSheet(){
  const V=plView();
  const row=(n,deg,sub,cls,go)=>'<div class="psrow'+(cls?' '+cls:'')+'" style="grid-template-columns:minmax(0,1fr) auto" onclick="'+go+'"><span class="pl">'+esc(n)+'<br><small class="dim" style="font-weight:600">'+esc(sub)+'</small></span><span class="pv">'+esc(deg)+'</span></div>';
  sheet('Walk-ins and coolers','Central plant'+(PLMODE==='demo'?' · demo':''),'<div class="panel">'+
    row('Walk-in cooler',V.walk==null?'--':plF(V.walk)+'°F','Water-cooled · plant BAS',V.walk>41?'bad':'',"closeSheet();plxOpen('walk')")+
    (V.boxes||[]).map(b=>row(b.name,plBoxDeg(b),plBoxSrc(b,true),plBoxCls(b),"plBoxSheet('"+b.k+"')")).join('')+
    '</div><div class="acts" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn-2" onclick="closeSheet();showTab(\'kitchen\')">Kitchen temperature log</button></div>');
}
let PLB_SEL=null;
function plBoxSheet(k){
  if(k==='all')return plBoxListSheet();
  const d=PLB_DEF.find(x=>x.k===k);if(!d)return;
  PLB_SEL=k;
  sheet(d.n,'Kitchen and bar'+(PLMODE==='demo'?' · demo':''),'<div class="plinsp"><div class="hero"><span class="st" id="plbSt">--</span><span class="dim" style="font-size:13px" id="plbWhen"></span></div>'+
    '<div id="plbNote"></div><div class="pltiles" id="plbTiles"></div>'+
    '<div class="panel" style="margin-top:12px"><div class="eyebrow" id="plbChartT">Readings</div><div class="plchart" style="height:150px"><svg id="plbChart"></svg></div></div>'+
    '<div class="panel"><div class="eyebrow">What to look at</div><ul style="margin:4px 0 0;padding-left:20px;font-size:14px">'+PLB_CHECKS[d.kind].map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>'+
    '<div class="acts"><button class="btn" onclick="closeSheet();showTab(\'kitchen\')">Kitchen temperature log</button>'+
    (k==='frz'?'<button class="btn-2" onclick="closeSheet();if(typeof plxExitWall===\'function\')plxExitWall();PLVIEW=\'refs\';plBuilt=\'\';drawPlant()">Walk-ins on the BAS</button>':'')+
    '</div></div>');
  plBoxSheetRefresh(true);
}
async function plBoxSheetRefresh(first){
  if(!PLB_SEL||!$('plbTiles')){PLB_SEL=null;return}
  const V=plView(),b=(V.boxes||[]).find(x=>x.k===PLB_SEL);if(!b)return;
  const st={ok:['run','IN RANGE'],warn:['warn','OVER '+b.limit+'°F'],bad:['bad','TOO WARM'],old:['','NO RECENT LOG'],none:['','NO READING']}[b.state]||['','--'];
  const e=$('plbSt');e.className='st '+st[0];e.textContent=st[1];
  $('plbWhen').textContent=plBoxSrc(b,true);
  $('plbNote').innerHTML=b.note&&b.state!=='none'?'<div class="plalm '+(b.state==='bad'?'':'pl-warn')+'"><p style="margin:0">'+esc(b.note)+'</p></div>':'';
  const src=b.src==='bas'?'BAS':b.src==='log'?'Temp log':b.src==='sim'?'Demo':'None';
  $('plbTiles').innerHTML=plTile('Box temperature',b.temp==null?'?':plF(b.temp),'°F',plBoxCls(b))+plTile('Limit',String(b.limit),'°F or below')+plTile('Reading from',src,'')+
    (b.src==='log'?plTile('Logged by',esc(b.by||'?'),''):'');
  if(!first&&b.src!=='sim')return; /* the log chart only changes when a new reading lands */
  let pts=[],title='Readings';
  if(b.src==='sim'){pts=PLHIST.slice(-240).map(r=>[r.t*60000,r['box_'+b.k]]);title='Demo, last 4 hours'}
  else if(b.src==='bas'){title='BAS, last 24 hours';try{const r=await api('/plant/trend?hours=24&keys=ref.101105-8.temp');pts=(r.series||{})['ref.101105-8.temp']||[]}catch(e){}}
  else{pts=b.log||[];title='Temperature log, last 7 days'}
  if(!$('plbChart'))return;
  $('plbChartT').textContent=title;plBoxChart($('plbChart'),pts.filter(p=>p[1]!=null&&!isNaN(p[1])),b);
}
function plBoxChart(svg,pts,b){
  if(pts.length<1){svg.innerHTML='<text x="12" y="30" fill="var(--dim)" font-size="13">No readings yet.</text>';return}
  const W=svg.clientWidth||480,H=svg.clientHeight||150,P=10,xs=pts.map(p=>p[0]),vs=pts.map(p=>p[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs);let lo=Math.min(...vs,b.limit-6),hi=Math.max(...vs,b.limit+4);
  const X=v=>P+(W-2*P)*(x1>x0?(v-x0)/(x1-x0):.5),Y=v=>P+(H-2*P)*(1-(v-lo)/(hi-lo));
  const col=plBoxCls(b)==='bad'?'var(--rose)':'#3d8fd6';
  let o='<line x1="'+P+'" x2="'+(W-P)+'" y1="'+Y(b.limit)+'" y2="'+Y(b.limit)+'" stroke="var(--rose)" stroke-dasharray="5 4"/><text x="'+(W-P)+'" y="'+(Y(b.limit)-5)+'" text-anchor="end" font-size="11" fill="var(--rose)">'+b.limit+'°F limit</text>';
  if(pts.length>1)o+='<polyline fill="none" stroke="'+col+'" stroke-width="2.2" stroke-linejoin="round" points="'+pts.map(p=>X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join(' ')+'"/>';
  pts.forEach((p,i)=>{if(b.src==='log'||i===pts.length-1)o+='<circle cx="'+X(p[0]).toFixed(1)+'" cy="'+Y(p[1]).toFixed(1)+'" r="'+(i===pts.length-1?4:2.6)+'" fill="'+(p[1]>b.limit?'var(--rose)':col)+'" stroke="#fff" stroke-width="1.2"/>'});
  svg.innerHTML=o;
}

/* keep an open sheet current as the plant refreshes */
(function(){
  if(typeof plRefresh!=='function')return;
  const _ref=plRefresh;
  plRefresh=function(){_ref();if(PLB_SEL)plBoxSheetRefresh(false)};
})();
