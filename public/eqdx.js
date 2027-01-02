/* Equipment tab, version 3 look.
   Layers on the existing screens (index.html, pm-ui.js): the same records and
   saves, with a searchable equipment browser, a richer nameplate and an
   organized record. The Diagnose screen is in diagnose.js. */
(function(){
const s=document.createElement('style');
s.textContent=`
/* ---------- equipment browser ---------- */
#lookupPanel{padding:14px}
#lookupPanel .tag-in{font-size:17px}
#dir>summary{font-weight:800;color:var(--ice);margin-top:10px;cursor:pointer;list-style:none;display:flex;align-items:center;gap:8px}
#dir>summary::-webkit-details-marker{display:none}
#dir>summary::before{content:"";width:8px;height:8px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(-45deg);transition:transform .2s;margin:0 4px 0 2px}
#dir[open]>summary::before{transform:rotate(45deg)}
.eqb-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0}
.eqb-stat{background:var(--deep);border:1px solid var(--edge);border-radius:12px;padding:9px 11px;cursor:pointer;transition:border-color .2s,transform .15s}
.eqb-stat:active{transform:scale(.97)}.eqb-stat.on{border-color:var(--ice);background:#E7EEF8}
.eqb-stat b{display:block;font-size:22px;font-weight:800;line-height:1.1}.eqb-stat span{font-size:11.5px;color:var(--dim);font-weight:600}
.eqb-stat.bad b{color:var(--rose)}.eqb-stat.warn b{color:#8A5A00}
.eqb-bar{display:flex;gap:6px;overflow-x:auto;padding:2px 0 8px;scrollbar-width:none}.eqb-bar::-webkit-scrollbar{display:none}
.eqb-pill{flex:none;display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:99px;border:1.5px solid var(--edge);background:var(--panel);font-size:13px;font-weight:700;color:var(--mid);cursor:pointer;white-space:nowrap}
.eqb-pill i{font-style:normal;font-size:11px;font-weight:800;background:var(--raised);padding:1px 7px;border-radius:99px;color:var(--dim)}
.eqb-pill.on{background:var(--ice);border-color:var(--ice);color:#fff}.eqb-pill.on i{background:rgba(255,255,255,.2);color:#fff}
.eqb-pill svg{width:16px;height:16px}
.eqb-tools{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0 6px;font-size:12.5px;color:var(--dim)}
.eqb-tools select{width:auto;margin:0;min-height:34px;font-size:13px;padding:4px 30px 4px 10px}
.eqb-grp{margin:12px 0 6px;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--ice-dim);display:flex;align-items:center;gap:8px}
.eqb-grp::after{content:"";flex:1;height:1px;background:var(--edge)}
.eqb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}
.eqc2{display:flex;gap:10px;align-items:center;background:var(--panel);border:1.5px solid var(--edge);border-radius:14px;padding:10px;cursor:pointer;text-align:left;transition:border-color .2s,box-shadow .2s,transform .15s;animation:ahin .35s both;position:relative;min-width:0}
.eqc2:hover{border-color:var(--edge-lit);box-shadow:var(--shadow)}.eqc2:active{transform:scale(.98)}
.eqc2.flag{border-color:#E9B4AF;background:#FFF8F7}
.eqc2 .ic{width:42px;height:42px;border-radius:12px;flex:none;display:flex;align-items:center;justify-content:center}
.eqc2 .ic svg,.eqp-ic svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.eqc2 .tx{min-width:0;flex:1}.eqc2 .tg{font-weight:800;font-size:15.5px;letter-spacing:-.2px}
.eqc2 .ty{font-size:12px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.eqc2 .mt{display:flex;gap:6px;margin-top:4px;align-items:center;flex-wrap:wrap}
.eqc2 .mt span{font-size:10.5px;font-weight:800;padding:1px 7px;border-radius:99px;background:var(--raised);color:var(--mid)}
.eqc2 .mt .j{background:#FBF1DC;color:#8A5A00}.eqc2 .mt .f{background:#FBEBE9;color:var(--rose)}
.eqc2 .cd{position:absolute;top:9px;right:10px;display:flex;gap:2px}.eqc2 .cd i{width:5px;height:12px;border-radius:2px;background:var(--edge)}
.cat-plant .ic,.cat-plant.eqp-ic{background:#E3EEF9;color:#1d5fa8}.cat-air .ic,.cat-air.eqp-ic{background:#E4F3EC;color:#1F7A56}
.cat-hp .ic,.cat-hp.eqp-ic{background:#EFE8F8;color:#6440a5}.cat-cold .ic,.cat-cold.eqp-ic{background:#E2F4F7;color:#167d8c}
.cat-water .ic,.cat-water.eqp-ic{background:#FBF1DC;color:#9a6a00}.cat-other .ic,.cat-other.eqp-ic{background:var(--raised);color:var(--mid)}
.eqb-new{border-style:dashed;justify-content:center;color:var(--ice);font-weight:800}
.eqb-none{padding:18px;text-align:center;color:var(--dim)}
/* ---------- nameplate ---------- */
.plate{padding:18px}
.eqp-row{display:flex;gap:14px;align-items:center}
.eqp-ic{width:58px;height:58px;border-radius:16px;flex:none;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 16px -8px rgba(0,0,0,.5)}
.eqp-ic svg{width:32px!important;height:32px!important}
.eqp-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.eqp-chips span{font-size:11.5px;font-weight:700;padding:4px 10px;border-radius:99px;background:rgba(255,255,255,.1);color:#dfe8f3}
.eqp-chips .good{background:rgba(78,224,143,.18);color:#bff3d6}.eqp-chips .poor{background:rgba(255,90,71,.22);color:#ffd1cb}
.eqp-acts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px}
.eqp-acts button{background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.14);color:#fff;border-radius:12px;padding:9px 4px;font-size:12.5px;font-weight:700;display:flex;flex-direction:column;align-items:center;gap:4px;cursor:pointer;min-height:58px}
.eqp-acts button:hover{background:rgba(255,255,255,.16)}
.eqp-acts button svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.eqp-acts button.go3d{grid-column:1/-1;flex-direction:row;justify-content:center;gap:9px;min-height:48px;font-size:14px}
.eqp-acts button.golive{background:var(--brass-lit);color:var(--navy-deep);border-color:transparent}
.unit-seg{position:sticky;top:6px;z-index:5;box-shadow:0 4px 14px -10px rgba(20,41,74,.4)}
/* ---------- record ---------- */
.eqsec{background:var(--panel);border:1px solid var(--edge);border-radius:var(--r);box-shadow:var(--shadow);margin-bottom:12px;overflow:hidden}
.eqsec>summary{list-style:none;cursor:pointer;padding:14px 16px;display:flex;align-items:center;gap:10px;font-weight:800}
.eqsec>summary::-webkit-details-marker{display:none}
.eqsec>summary .sm{font-weight:500;font-size:12.5px;color:var(--dim);flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.eqsec>summary::after{content:"";width:8px;height:8px;border-right:2px solid var(--dim);border-bottom:2px solid var(--dim);transform:rotate(45deg);transition:transform .2s;margin-right:4px}
.eqsec[open]>summary::after{transform:rotate(-135deg)}
.eqsec>.panel{box-shadow:none;border:0;border-top:1px solid var(--edge);border-radius:0;margin:0}
.eqsec>.panel>.eyebrow:first-child{display:none}
.eqh{display:flex;align-items:center;gap:8px}
.eqh svg{width:18px;height:18px;fill:none;stroke:var(--ice);stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex:none}
#recordBody .equip{border:1px solid var(--edge);border-left:4px solid var(--brass);border-radius:12px;background:var(--deep);padding:10px 12px;margin-bottom:8px;position:relative}
#recordBody .equip .cn{font-weight:800}
/* ---------- history ---------- */
#historyBody .job{position:relative;padding-left:22px;border-left:2px solid var(--edge);margin-left:6px}
#historyBody .job::before{content:"";position:absolute;left:-7px;top:16px;width:12px;height:12px;border-radius:50%;background:var(--panel);border:3px solid var(--brass)}
@media(max-width:560px){.plate-top{flex-wrap:wrap}.plate-top .status{order:-1;width:100%;display:flex;justify-content:space-between;align-items:center}.eqp-row{flex:1 1 100%}.eqp-ic{width:46px;height:46px}.eqp-ic svg{width:26px!important;height:26px!important}.plate .apt{font-size:30px}}
@media(max-width:700px){.eqb-stats{grid-template-columns:repeat(2,1fr)}.eqp-acts{grid-template-columns:repeat(2,1fr)}.eqb-grid{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.eqb-grid{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){.eqc2{animation:none}}
`;
document.head.appendChild(s);
})();

/* ---------- icons and categories ---------- */
const EQI={
  boiler:'<path d="M5 21V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v13M3 21h18M9 6V3h6v3"/><path d="M12 17c-2 0-3-1.300-3-2.800 0-1.700 1.500-2.500 2-4.200 1.200 1.100 1.200 2.300 1 3 .8-.3 1.500-.9 1.700-1.800 1 1 1.300 2 1.300 3 0 1.600-1.200 2.800-3 2.800z"/>',
  tower:'<path d="M7 4h10l2 16H5zM6 9h12M5.500 14h13"/><path d="M9 2.500c1 1 2 1 3 0s2-1 3 0"/>',
  pump:'<circle cx="10" cy="14" r="5"/><path d="M10 9V4h6M15 14h6M3 14h2M10 14l3-2"/>',
  hx:'<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 4v16M12 4v16M15 4v16M2 8h3M19 16h3"/>',
  tank:'<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M7 12h10M12 21v1"/>',
  bas:'<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>',
  ahu:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="14" cy="12" r="3.500"/><path d="M14 8.500v7M10.500 12h7M5 9v6M7.500 9v6"/>',
  hp:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="4"/><path d="M9 8v8M5 12h8M16 9h2M16 12h2M16 15h2"/>',
  cold:'<path d="M12 2v20M4.500 6.500l15 11M19.500 6.500l-15 11M9 3.500l3 2.500 3-2.500M9 20.500l3-2.500 3 2.500"/>',
  ice:'<rect x="4" y="4" width="7" height="7" rx="1.500"/><rect x="13" y="6" width="7" height="7" rx="1.500"/><rect x="7" y="13" width="7" height="7" rx="1.500"/>',
  water:'<path d="M12 3c3.500 4.500 6 7.500 6 11a6 6 0 0 1-12 0c0-3.500 2.500-6.500 6-11z"/><path d="M9 15a3 3 0 0 0 3 3"/>',
  pool:'<path d="M2 16c2 0 2 1.500 4 1.500S8 16 10 16s2 1.500 4 1.500S16 16 18 16s2 1.500 4 1.500M2 20c2 0 2 1.500 4 1.500S8 20 10 20s2 1.500 4 1.500S16 20 18 20s2 1.500 4 1.500M8 13V4a2 2 0 0 1 4 0M16 13V4a2 2 0 0 0-4 0M8 8h8"/>',
  rtu:'<path d="M3 10h18v9H3zM3 10l3-5h12l3 5"/><circle cx="8" cy="14.500" r="2.500"/><circle cx="16" cy="14.500" r="2.500"/>',
  dome:'<path d="M2 20a10 10 0 0 1 20 0zM7 20a5 5 0 0 1 10 0"/>',
  other:'<path d="M14.700 6.300a4 4 0 0 0-5.400 5.400L3 18l3 3 6.300-6.300a4 4 0 0 0 5.400-5.400l-2.400 2.400-2.800-.6-.6-2.800z"/>'
};
function eqKind(t,tag){
  t=String(t||'').toLowerCase();tag=String(tag||'').toUpperCase();
  if(/boiler/.test(t))return['boiler','plant'];
  if(/tower|fluid cooler/.test(t))return['tower','plant'];
  if(/chiller/.test(t))return['cold','plant'];
  if(/pump/.test(t)&&!/heat pump/.test(t))return['pump','plant'];
  if(/heat exchanger/.test(t))return['hx','plant'];
  if(/expansion|accessory|treatment/.test(t))return['tank','plant'];
  if(/controls|bas/.test(t))return['bas','plant'];
  if(/heat pump/.test(t))return['hp','hp'];
  if(/rooftop|package/.test(t))return['rtu','air'];
  if(/air handl|split|ahu|doas|make-up|fan/.test(t))return/BUBBLE/.test(tag)?['dome','air']:['ahu','air'];
  if(/walk-in|refriger|freezer|cooler/.test(t))return['cold','cold'];
  if(/ice/.test(t))return['ice','cold'];
  if(/pool/.test(t))return['pool','water'];
  if(/water heater|dhw/.test(t))return['water','water'];
  return['other','other'];
}
const EQCAT={plant:'Central plant',air:'Air handling',hp:'Heat pumps',cold:'Refrigeration',water:'Water and pool',other:'Other'};
const eqSvgI=k=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+(EQI[k]||EQI.other)+'</svg>';
const EQ_ACT={
  dx:'<svg viewBox="0 0 24 24"><path d="M3 12h3.500l2.200-6 4.200 12 2.400-6H21"/></svg>',
  live:'<svg viewBox="0 0 24 24"><rect x="2.500" y="6" width="13" height="12" rx="3"/><path d="M15.500 10.500 21.500 7v10l-6-3.500"/></svg>',
  wo:'<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2.500"/><path d="M9 10.500h6M9 14.500h6M12 1.500v5"/></svg>',
  log:'<svg viewBox="0 0 24 24"><path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/></svg>',
  mic:'<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/></svg>',
  see:'<svg viewBox="0 0 24 24"><path d="M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  plate:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h6M7 12h10M7 15h4"/></svg>',
  hist:'<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.700L3 8M3 3v5h5M12 7v5l3 2"/></svg>',
  plant:'<svg viewBox="0 0 24 24"><path d="M3 20h18M5 20V9l4 3V9l4 3V5h6v15"/></svg>'
};

/* ---------- equipment browser ---------- */
let EQB={all:[],bldg:'all',cat:'all',quick:'',sort:'tag'};
try{const v=JSON.parse(localStorage.getItem('ciq_eqb')||'{}');Object.assign(EQB,{bldg:v.bldg||'all',cat:v.cat||'all',sort:v.sort||'tag'})}catch(e){}
function eqbSave(){try{localStorage.setItem('ciq_eqb',JSON.stringify({bldg:EQB.bldg,cat:EQB.cat,sort:EQB.sort}))}catch(e){}}
loadChips=async function(){
  try{
    const d=await api('/units');EQB.all=d.units||[];
    const groups={};EQB.all.forEach(u=>{const k=u.building||'Unassigned';(groups[k]=groups[k]||[]).push(u)});
    BUILDINGS=Object.keys(groups).filter(k=>k!=='Unassigned');
    eqbDraw();
  }catch(e){}
};
const eqbFlag=u=>u.switch_present==='no'||u.switch_functioning==='no';
const eqbPoor=u=>u.condition!=null&&u.condition<=2;
function eqbList(){
  const q=($('aptIn').value||'').trim().toLowerCase();
  let L=EQB.all.filter(u=>(EQB.bldg==='all'||(u.building||'Unassigned')===EQB.bldg)&&(EQB.cat==='all'||eqKind(u.system_type,u.apt)[1]===EQB.cat));
  if(EQB.quick==='flag')L=L.filter(eqbFlag);if(EQB.quick==='busy')L=L.filter(u=>u.job_count>0);if(EQB.quick==='poor')L=L.filter(eqbPoor);
  if(q)L=L.filter(u=>[u.apt,u.system_type,u.building,u.manufacturer,u.notes].join(' ').toLowerCase().includes(q));
  const S={tag:(a,b)=>a.apt.localeCompare(b.apt,undefined,{numeric:true}),jobs:(a,b)=>(b.job_count||0)-(a.job_count||0),age:(a,b)=>(a.install_year||9999)-(b.install_year||9999),cond:(a,b)=>(a.condition||3)-(b.condition||3)};
  return L.sort(S[EQB.sort]||S.tag);
}
function eqbDraw(){
  const box=$('chips');if(!box)return;
  const A=EQB.all,n=A.length,fl=A.filter(eqbFlag).length,busy=A.filter(u=>u.job_count>0).length,poor=A.filter(eqbPoor).length;
  $('dirSum').textContent='Browse all equipment ('+n+')';
  const bl={};A.forEach(u=>{const k=u.building||'Unassigned';bl[k]=(bl[k]||0)+1});
  const cl={};A.forEach(u=>{const c=eqKind(u.system_type,u.apt)[1];cl[c]=(cl[c]||0)+1});
  const st=(k,v,l,c)=>'<div class="eqb-stat '+(c||'')+(EQB.quick===k?' on':'')+'" onclick="EQB.quick=EQB.quick===\''+k+'\'?\'\':\''+k+'\';eqbDraw()"><b>'+v+'</b><span>'+l+'</span></div>';
  let h='<div class="eqb-stats">'+st('',n,'All equipment')+st('flag',fl,'Safety device issue',fl?'bad':'')+st('busy',busy,'With service history',busy?'warn':'')+st('poor',poor,'Poor condition',poor?'bad':'')+'</div>';
  const pill=(on,click,label,count,icon)=>'<div class="eqb-pill'+(on?' on':'')+'" onclick="'+click+'">'+(icon||'')+esc(label)+(count!=null?' <i>'+count+'</i>':'')+'</div>';
  h+='<div class="eqb-bar">'+pill(EQB.cat==='all',"EQB.cat='all';eqbSave();eqbDraw()",'All types',n)+
    Object.keys(EQCAT).filter(c=>cl[c]).map(c=>pill(EQB.cat===c,"EQB.cat='"+c+"';eqbSave();eqbDraw()",EQCAT[c],cl[c],eqSvgI({plant:'boiler',air:'ahu',hp:'hp',cold:'cold',water:'pool',other:'other'}[c]).replace('<svg ','<svg style="fill:none;stroke:currentColor;stroke-width:1.9" '))).join('')+'</div>';
  h+='<div class="eqb-bar">'+pill(EQB.bldg==='all',"EQB.bldg='all';eqbSave();eqbDraw()",'All buildings',n)+
    Object.keys(bl).sort().map(b=>pill(EQB.bldg===b,"EQB.bldg='"+b.replace(/'/g,"\\'")+"';eqbSave();eqbDraw()",b,bl[b])).join('')+'</div>';
  const L=eqbList();
  h+='<div class="eqb-tools"><span>'+L.length+' shown · type a new tag above and press Open to add one</span><select aria-label="Sort" onchange="EQB.sort=this.value;eqbSave();eqbDraw()">'+
    [['tag','Sort by tag'],['jobs','Most service'],['age','Oldest first'],['cond','Worst condition']].map(([v,l])=>'<option value="'+v+'"'+(EQB.sort===v?' selected':'')+'>'+l+'</option>').join('')+'</select></div>';
  if(!L.length){
    const q=($('aptIn').value||'').trim().toUpperCase();
    h+='<div class="eqb-none">No equipment matches.'+(q?'<div class="eqb-grid" style="margin-top:10px"><div class="eqc2 eqb-new" onclick="openUnit()">+ Add '+esc(q)+' as new equipment</div></div>':'')+'</div>';
  }else{
    const byB={};L.forEach(u=>{const k=u.building||'Unassigned';(byB[k]=byB[k]||[]).push(u)});
    const keys=EQB.sort==='tag'?Object.keys(byB).sort():Object.keys(byB);
    let i=0;
    (EQB.sort==='tag'?keys:['_']).forEach(k=>{
      const list=k==='_'?L:byB[k];
      if(k!=='_')h+='<div class="eqb-grp">'+esc(k)+' · '+list.length+'</div>';
      h+='<div class="eqb-grid">'+list.map(u=>eqbCard(u,i++)).join('')+'</div>';
    });
  }
  box.innerHTML=h;
}
function eqbCard(u,i){
  const [ic,cat]=eqKind(u.system_type,u.apt),fl=eqbFlag(u),c=u.condition||0;
  const cc=c>=4?'#1F7A56':c===3?'#D99A06':'#B8322A';
  const age=u.install_year?(new Date().getFullYear()-u.install_year):null;
  return '<div class="eqc2 cat-'+cat+(fl?' flag':'')+'" style="animation-delay:'+Math.min(i*18,400)+'ms" onclick="$(\'aptIn\').value=\''+esc(u.apt).replace(/'/g,"\\'")+'\';openUnit();window.scrollTo({top:0,behavior:\'smooth\'})" title="'+esc(u.system_type||'')+'">'+
    '<div class="ic">'+eqSvgI(ic)+'</div><div class="tx"><div class="tg" data-noi18n>'+esc(u.apt)+'</div><div class="ty">'+esc(u.system_type||'')+'</div>'+
    '<div class="mt">'+(u.job_count?'<span class="j">'+u.job_count+' job'+(u.job_count>1?'s':'')+'</span>':'')+(fl?'<span class="f">Safety</span>':'')+(age!=null?'<span>'+age+' yr</span>':'')+'</div></div>'+
    (c?'<div class="cd" title="Condition '+c+' of 5">'+[1,2,3,4,5].map(n=>'<i style="background:'+(n<=c?cc:'')+'"></i>').join('')+'</div>':'')+'</div>';
}
(function(){
  const inp=$('aptIn');if(!inp)return;
  inp.placeholder='Search or type a tag, like BLR-1';
  inp.addEventListener('input',()=>{if(!$('dir').open)$('dir').open=true;eqbDraw()});
})();

/* recent equipment for the Diagnose screen */
function eqRecent(){try{return JSON.parse(localStorage.getItem('ciq_recent')||'[]')}catch(e){return[]}}
openUnit=(orig=>async function(){
  await orig.apply(this,arguments);
  if(UNIT){const r=eqRecent().filter(x=>x!==UNIT.apt);r.unshift(UNIT.apt);try{localStorage.setItem('ciq_recent',JSON.stringify(r.slice(0,6)))}catch(e){}}
})(openUnit);

/* ---------- nameplate ---------- */
drawPlate=(orig=>function(){
  orig.apply(this,arguments);
  if(!UNIT)return;
  const pl=$('plate');pl.querySelectorAll('.eqx').forEach(x=>x.remove());
  const [ic,cat]=eqKind(UNIT.system_type,UNIT.apt);
  const top=pl.querySelector('.plate-top>div');
  if(top&&!top.parentNode.querySelector('.eqp-ic')){
    const wrap=document.createElement('div');wrap.className='eqp-row';
    const ico=document.createElement('div');ico.className='eqp-ic cat-'+cat;ico.innerHTML=eqSvgI(ic);
    top.parentNode.insertBefore(wrap,top);wrap.appendChild(ico);wrap.appendChild(top);
  }else if(top){const ico=pl.querySelector('.eqp-ic');ico.className='eqp-ic cat-'+cat;ico.innerHTML=eqSvgI(ic)}
  const c=UNIT.condition,yr=UNIT.install_year,age=yr?new Date().getFullYear()-yr:null,ch=[];
  if(UNIT.manufacturer&&!/unknown/i.test(UNIT.manufacturer))ch.push(['',UNIT.manufacturer]);
  if(yr)ch.push(['','Installed '+yr+' · '+age+' yr']);
  if(c)ch.push([c>=4?'good':c<=2?'poor':'','Condition '+['','failing','poor','fair','good','excellent'][c]]);
  if((UNIT.jobs||[]).length)ch.push(['',UNIT.jobs.length+' job'+(UNIT.jobs.length>1?'s':'')+' logged']);
  if((UNIT.equipment||[]).length)ch.push(['',UNIT.equipment.length+' component'+(UNIT.equipment.length>1?'s':'')]);
  const chips=document.createElement('div');chips.className='eqp-chips eqx';chips.innerHTML=ch.map(([k,t])=>'<span class="'+k+'">'+esc(t)+'</span>').join('');
  const acts=document.createElement('div');acts.className='eqp-acts eqx';
  acts.innerHTML='<button onclick="showTab(\'diagnose\');window.scrollTo(0,0)">'+EQ_ACT.dx+'Diagnose</button>'+
    '<button class="golive" onclick="startLive()">'+EQ_ACT.live+'Live video</button>'+
    '<button onclick="newWoForm(UNIT.apt)">'+EQ_ACT.wo+'Work order</button>'+
    '<button onclick="showTab(\'history\');window.scrollTo(0,0)">'+EQ_ACT.log+'Log a job</button>'+
    (window.unit3d&&unit3d(UNIT.apt)&&(ROLE_TABS[ME.role]||[]).includes('plant')?'<button class="go3d" onclick="goUnit3d(UNIT.apt)">'+navIcons.cube+'See it in 3D</button>':'');
  const wo=$('pWo');pl.insertBefore(chips,wo);pl.appendChild(acts);
})(drawPlate);

/* ---------- record: work first, details folded ---------- */
const EQH={work:EQ_ACT.wo,reg:EQ_ACT.plate,rd:EQ_ACT.log,loc:'<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.200-7-11.500a7 7 0 0 1 14 0C19 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/></svg>',
  water:'<svg viewBox="0 0 24 24"><path d="M12 3c3.500 4.500 6 7.500 6 11a6 6 0 0 1-12 0c0-3.500 2.500-6.500 6-11z"/></svg>',notes:'<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/></svg>'};
window.drawRecord=(orig=>function(){
  orig.apply(this,arguments);
  const rb=$('recordBody');if(!UNIT||!rb)return;
  const panelOf=sel=>{const e=rb.querySelector(sel);return e?e.closest('.panel'):null};
  const P={loc:panelOf('#rBldg'),water:panelOf('#rDrain'),notes:panelOf('#rNotes'),work:panelOf('[onclick^="newPmForm"]'),rd:$('rdPanel'),reg:panelOf('#ePhoto')};
  const icon=(p,k)=>{const eb=p&&p.querySelector('.eyebrow');if(eb&&!eb.classList.contains('eqh')){eb.classList.add('eqh');eb.insertAdjacentHTML('afterbegin',EQH[k])}};
  ['work','reg','rd','notes'].forEach(k=>icon(P[k],k));
  const fold=(p,k,title,summary)=>{
    if(!p)return null;const d=document.createElement('details');d.className='eqsec';
    d.innerHTML='<summary><span class="eqh">'+EQH[k]+esc(title)+'</span><span class="sm">'+esc(summary)+'</span></summary>';d.appendChild(p);return d;
  };
  const meta=UNIT.system_meta||{};
  const locSum=[UNIT.building,UNIT.system_type,UNIT.manufacturer&&!/unknown/i.test(UNIT.manufacturer)?UNIT.manufacturer:''].filter(Boolean).join(' · ');
  const sw=UNIT.switch_present==='no'?'safety device missing':UNIT.switch_functioning==='no'?'safety device failed':UNIT.switch_functioning==='yes'?'safety device OK':'safety device not checked';
  const order=[P.work,P.reg,P.rd,fold(P.loc,'loc','Location, type and details',locSum),fold(P.water,'water',(P.water&&P.water.querySelector('.eyebrow')||{}).textContent||'Water and safety',sw),P.notes].filter(Boolean);
  order.forEach(n=>rb.appendChild(n));
  if(UNIT.switch_present==='no'||UNIT.switch_functioning==='no'){const d=rb.querySelectorAll('.eqsec')[1];if(d)d.open=true}
})(window.drawRecord);

showTab=(orig=>function(name){
  const was=TAB;orig.apply(this,arguments);
  if(name==='record'&&!UNIT&&was!=='record')$('dir').open=true;
})(showTab);
$('openBtn').onclick=()=>openUnit();
try{if(TOKEN)loadChips()}catch(e){}
