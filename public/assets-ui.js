/* Assets: one list of everything the club keeps track of, joined to the
   equipment records. Find it, see where it is and what is open on it, move it,
   mark it seen on a walk, print a label, and load an UpKeep export.
   Server side lives in assets.js, the drawings in asset-art.js. Loaded before
   nav2.js so the screen shows up in the menu, the search and on Today. */
let AS=null, ASF={q:'',b:'',k:'',v:'all',g:'room'}, ASO=null, ASL=null, AS_L=[], AS_N=0, AS_IO=null;
window.NW_ASSET=null;

(function asSetup(){
  const s=document.createElement('style');
  s.textContent=`
.as-ic{flex:none;width:44px;height:44px;border-radius:12px;background:var(--navy-tint);color:var(--ice);display:flex;align-items:center;justify-content:center}.as-ic.q{background:var(--none-bg);color:var(--none)}
.as-ic svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}

.as-top{background:linear-gradient(165deg,var(--night-3),var(--night-2) 70%);color:var(--night-text);border-radius:20px;box-shadow:var(--e2);padding:20px 18px 18px;margin-bottom:14px}
.as-top h2{font-family:var(--serif);font-size:27px;line-height:1.15;margin:0;letter-spacing:-.3px;text-wrap:balance}
.as-top p{margin:5px 0 0;color:var(--night-mid);font-size:14.5px}
.as-walk{margin-top:16px}.as-walk .l{display:flex;justify-content:space-between;gap:12px;font-size:13.5px;color:var(--night-mid)}.as-walk .l b{color:#fff}
.as-walk .b{height:8px;border-radius:4px;background:rgba(255,255,255,.14);margin-top:7px;overflow:hidden}.as-walk .b i{display:block;height:100%;border-radius:4px;background:var(--brass-lit)}
.as-now{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:16px}
.as-now button{background:rgba(255,255,255,.08);color:#fff;border-radius:12px;padding:11px 12px;text-align:left;font-weight:500;min-height:44px}
.as-now button:hover{background:rgba(255,255,255,.14)}.as-now button.on{background:#fff;color:var(--navy-deep)}
.as-now b{display:block;font-size:25px;line-height:1.1;font-weight:800;font-variant-numeric:tabular-nums}.as-now span{font-size:12.5px;line-height:1.25;display:block;color:var(--night-mid)}.as-now .on span{color:var(--mid)}
.as-do{display:flex;gap:8px;margin-top:14px}.as-do button{flex:1 1 0;min-height:46px;padding:0 16px}
.as-do .p{background:var(--brass-lit);color:var(--navy-deep)}.as-do .q{background:rgba(255,255,255,.1);color:#fff}

.as-sec{font-size:13px;font-weight:700;color:var(--mid);margin:0 2px 8px}
.as-kinds{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;margin:0 -14px 14px;padding:0 14px 2px}.as-kinds::-webkit-scrollbar{display:none}
.as-b{flex:0 0 96px;background:var(--panel);border:1px solid transparent;box-shadow:var(--e1);border-radius:14px;padding:11px 8px 10px;color:var(--text);font-size:12.5px;font-weight:600;line-height:1.2;display:flex;flex-direction:column;align-items:center;gap:7px;text-align:center}
.as-b .as-ic{width:40px;height:40px;border-radius:11px}.as-b .as-ic svg{width:24px;height:24px}
.as-b em{font-style:normal;font-weight:700;color:var(--dim);font-size:12.5px;margin-top:auto}.as-b .n{min-width:0;max-width:100%}
.as-b:hover{border-color:var(--edge-lit)}.as-b.on{background:var(--ice);border-color:var(--ice);color:#fff}.as-b.on em{color:var(--brass-lit)}
.as-blds{display:none}

.as-bar{position:sticky;top:calc(58px + env(safe-area-inset-top,0px));z-index:20;background:var(--void);margin:0 -14px 10px;padding:8px 14px}
.as-q{display:flex;align-items:center;gap:10px;background:var(--panel);border:1.5px solid var(--edge-lit);border-radius:14px;padding:0 6px 0 14px}
.as-q:focus-within{border-color:var(--ice);box-shadow:0 0 0 4px rgba(63,127,196,.18)}
.as-q>svg{flex:none;width:20px;height:20px;fill:none;stroke:var(--ice-dim);stroke-width:2;stroke-linecap:round}
.as-q input,.as-q input:focus{flex:1;min-width:0;border:0;background:none;box-shadow:none;padding:13px 0}.as-q input::-webkit-search-cancel-button{display:none}
.as-q button{flex:none;width:44px;height:44px;padding:0;background:none;color:var(--ice);display:flex;align-items:center;justify-content:center;border-radius:10px}.as-q button:hover{background:var(--raised)}
.as-q button svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.as-pick{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:6px}.as-pick select{font-size:15px;padding:12px 32px 12px 13px;text-overflow:ellipsis}
.as-cnt{display:flex;align-items:center;gap:6px 14px;flex-wrap:wrap;min-height:44px;margin:0 2px;font-size:14px;color:var(--mid)}.as-cnt span{flex:1 1 auto}.as-cnt b{color:var(--text)}
.as-cnt button{background:none;color:var(--ice);padding:10px 0;font-size:14px;text-decoration:underline;text-underline-offset:3px}
.as-cnt select{width:auto;border-color:transparent;background-color:transparent;box-shadow:none;color:var(--ice);font-size:14px;font-weight:600;padding:10px 30px 10px 8px}
@media(max-width:979px){.as-find .as-top,.as-find .as-rail{display:none}}

.as-g{display:flex;align-items:baseline;gap:8px;margin:20px 2px 8px}.as-g:first-child{margin-top:4px}
.as-g h3{flex:1;font-family:var(--serif);font-size:18px;font-weight:700;letter-spacing:-.1px;line-height:1.25;min-width:0;overflow-wrap:anywhere}.as-g small{font:500 13px var(--body);letter-spacing:0;color:var(--dim);margin-left:6px}.as-g .c{margin-left:auto;font-size:13px;font-weight:700;color:var(--dim);flex:none}
.as-g .btn-2{margin-left:auto;flex:none;align-self:center;padding:9px 14px;font-size:14px;min-height:40px}
.as-r{display:grid;grid-template-columns:44px minmax(0,1fr) 16px;align-items:center;gap:0 12px;width:100%;text-align:left;background:var(--panel);border:0;border-bottom:1px solid var(--edge);border-radius:0;padding:11px 12px;min-height:66px;cursor:pointer;color:var(--text);font-weight:500}
.as-r.f{border-top-left-radius:14px;border-top-right-radius:14px}.as-r.e{border-bottom:0;border-bottom-left-radius:14px;border-bottom-right-radius:14px;box-shadow:var(--e1)}
.as-r:hover{background:var(--deep)}.as-r:active{transform:none}
.as-r .as-ic{grid-column:1;grid-row:1/span 2}.as-n{min-width:0;grid-column:2}.as-n b{display:block;font-size:15.5px;font-weight:700;line-height:1.3;overflow-wrap:anywhere}.as-n small{display:block;font-size:13px;color:var(--dim);line-height:1.35;margin-top:1px}
.as-n mark{background:var(--brass-bg);color:inherit;box-shadow:inset 0 -2px 0 var(--brass-lit);border-radius:3px;padding:0 1px}
.as-t{grid-column:2;grid-row:2;display:flex;flex-wrap:wrap;align-items:center;align-content:center;gap:5px;margin-top:7px}.as-t:empty{display:none}
.as-go{grid-column:3;grid-row:1/span 2;flex:none;width:9px;height:9px;border:solid var(--edge-lit);border-width:2px 2px 0 0;transform:rotate(45deg);margin:0 2px}
.as-where,.as-when{display:none}
.as-end{text-align:center;color:var(--dim);font-size:13.5px;padding:18px 0 4px}

.as-hd{display:flex;gap:14px;align-items:flex-start;padding:18px 62px 18px 18px!important}
.as-hd .as-ic{width:62px;height:62px;border-radius:16px;background:rgba(255,255,255,.1);color:var(--brass-lit)}.as-hd .as-ic svg{width:38px;height:38px;stroke-width:1.4}
.as-hd .tt{font-family:var(--serif)!important;font-weight:700!important;font-size:22px!important;overflow-wrap:anywhere}.as-hd .wh{color:var(--night-mid);font-size:14px;margin-top:5px}
.as-pn{display:flex;align-items:center;gap:8px;justify-content:space-between;margin-bottom:12px}.as-pn button{background:var(--panel);border:1px solid var(--edge);color:var(--ice);padding:0 14px;min-height:42px;font-size:14px}.as-pn button:disabled{opacity:.4}.as-pn span{font-size:13.5px;color:var(--dim)}
.as-act{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:12px}
.as-act button{background:var(--panel);border:1px solid transparent;box-shadow:var(--e1);border-radius:14px;color:var(--ice);font-size:12.5px;line-height:1.2;font-weight:600;padding:12px 4px 10px;display:flex;flex-direction:column;align-items:center;gap:7px}
.as-act button:hover{border-color:var(--ice-dim)}.as-act .p{background:var(--ice);border-color:var(--ice);color:#fff}.as-act svg{width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.as-act .p svg{stroke:var(--brass-lit)}
.as-fx{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--edge);border:1px solid var(--edge);border-radius:14px;overflow:hidden;margin-bottom:12px}
.as-fx>div{background:var(--panel);padding:12px 14px;min-width:0}.as-fx small{display:block;font-size:12.5px;font-weight:600;color:var(--dim);margin-bottom:4px}.as-fx b{font-size:15.5px;line-height:1.3}.as-fx span{display:block;font-size:13px;color:var(--dim)}.as-fx .st,.as-fx .st span{display:inline-flex;color:inherit}.as-fx .st{color:var(--none)}.as-fx .st span{font-size:13px}.as-fx .st.ok{color:var(--ok)}.as-fx .st.late{color:var(--late)}.as-fx .st.failed{color:#fff}
.as-cm{display:flex;gap:3px;margin:3px 0 5px}.as-cm i{flex:1;max-width:30px;height:8px;border-radius:2px;background:var(--raised)}.as-cm.c5 i.y,.as-cm.c4 i.y{background:var(--ok-line)}.as-cm.c3 i.y{background:var(--soon-line)}.as-cm.c2 i.y,.as-cm.c1 i.y{background:var(--late-line)}
.as-dl{margin:0}.as-dl div{display:flex;gap:14px;padding:9px 0;border-bottom:1px solid var(--edge)}.as-dl div:last-child{border:0}.as-dl dt{flex:0 0 112px;font-size:13.5px;font-weight:600;color:var(--dim);padding-top:1px}.as-dl dd{margin:0;min-width:0;overflow-wrap:anywhere}
.as-miss{display:flex;align-items:center;gap:12px;background:var(--deep);border-radius:12px;padding:11px 12px 11px 14px;margin-top:10px;font-size:14px;color:var(--mid)}.as-miss span{flex:1}.as-miss .btn-2{flex:none;padding:9px 14px;font-size:14px}
.as-say{display:flex;align-items:center;gap:12px;background:var(--info-bg);color:var(--info);border-radius:14px;padding:12px 12px 12px 14px;margin-bottom:12px;font-size:14px;line-height:1.4}.as-say span{flex:1;min-width:0}.as-say b{display:block;font-size:15px}.as-say .btn-2{flex:none;background:var(--panel);padding:10px 14px}
.as-lbl{display:flex;align-items:center;gap:16px}.as-lbl img{width:92px;height:92px;flex:none;border:1px solid var(--edge);border-radius:10px;padding:5px;background:#fff}.as-lbl b{display:block;font-size:19px;letter-spacing:.3px}.as-lbl .g{flex:1;min-width:0}.as-lbl .btn-2{margin-top:9px}
.as-eq{display:flex;align-items:center;gap:12px}.as-eq .g{flex:1;min-width:0}.as-eq b{font-size:16px}.as-eq .btn-2{flex:none}

.as-cmp{overflow-x:auto;margin:0 -16px;padding:0 16px}.as-cmp table{border-collapse:separate;border-spacing:0;font-size:14px;width:100%}
.as-cmp th,.as-cmp td{padding:10px 12px;border-bottom:1px solid var(--edge);text-align:left;vertical-align:top;min-width:128px}.as-cmp tr>:first-child{position:sticky;left:0;background:var(--panel);min-width:98px;padding-left:0;font-size:13px;font-weight:600;color:var(--dim)}
.as-cmp thead th{font-size:15px;font-weight:700;color:var(--text)}.as-cmp td.no{color:var(--dim)}.as-cmp tr.df td:not(:first-child){background:var(--info-bg);font-weight:600}.as-cmp tr:last-child>*{border-bottom:0}.as-cmp button{padding:9px 14px;font-size:14px}
.as-opt{display:flex;align-items:center;gap:14px;width:100%;text-align:left;background:var(--panel);border:1px solid transparent;box-shadow:var(--e1);border-radius:14px;padding:14px;margin-bottom:8px;color:var(--text);font-weight:500}.as-opt:hover{border-color:var(--ice-dim)}.as-opt b{display:block;font-size:15.5px}.as-opt small{display:block;color:var(--dim);font-size:13.5px;line-height:1.35}

.as-cand{display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--edge)}.as-cand .g{flex:1;min-width:0}.as-cand .btn-2{flex:0 0 auto}
.as-num{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:15px}.as-num b{text-align:right;font-variant-numeric:tabular-nums}
.as-det summary{cursor:pointer;font-weight:600;padding:8px 0}.as-det li{margin:4px 0;font-size:14px}.as-det ul{margin:0 0 8px;padding-left:18px}
.as-hit{display:block;width:100%;text-align:left;background:none;border-top:1px solid var(--edge);border-radius:0;padding:9px 2px;font-weight:500;color:var(--text)}.as-hit small{display:block;color:var(--dim)}
#asApt::placeholder{text-transform:none}
#sheetBg.still,#sheetBg.still .sheet{animation:none}
@media(min-width:640px){.as-fx{grid-template-columns:repeat(4,minmax(0,1fr))}.as-now{max-width:560px}}
@media(min-width:980px){
.as-top{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:0 40px;align-items:center;padding:26px 30px}.as-top h2{font-size:34px}.as-now{margin:0;max-width:none;grid-column:2;grid-row:1}.as-walk{grid-column:1;grid-row:2;margin-top:20px}.as-do{grid-column:2;grid-row:2;justify-content:flex-end;margin-top:20px}.as-do button{flex:0 1 auto;padding:0 20px}
.as-lay{display:grid;grid-template-columns:244px minmax(0,1fr);gap:22px;align-items:start}
.as-rail{position:sticky;top:142px;max-height:calc(100vh - 160px);overflow-y:auto;scrollbar-width:thin;padding-bottom:10px}
.as-kinds{flex-direction:column;gap:2px;margin:0 0 18px;padding:0;overflow:visible}.as-blds{display:flex;flex-direction:column;gap:2px}
.as-b{flex:none;flex-direction:row;text-align:left;box-shadow:none;background:none;border-radius:11px;padding:6px 10px 6px 6px;font-size:14px;gap:10px;min-height:42px}.as-b .n{flex:1}.as-b em{margin:0}.as-b .as-ic{width:32px;height:32px;border-radius:9px}.as-b .as-ic svg{width:20px;height:20px}
.as-blds .as-b{padding-left:12px}.as-b:hover{background:var(--panel)}.as-b.on:hover{background:var(--ice)}
.as-bar{margin:0 0 10px;padding:8px 0}.as-tool{display:flex;align-items:center;gap:18px;margin-bottom:4px}.as-tool .as-cnt{flex:1}.as-pick{flex:0 0 250px;grid-template-columns:250px;margin:0}.as-pick .bl{display:none}.as-pick select{background-color:var(--panel)}
.as-r{display:flex;padding:10px 16px;gap:16px;min-height:64px}.as-n{flex:1 1 42%}.as-where{display:block;flex:0 1 24%;font-size:14px;color:var(--mid);min-width:0;line-height:1.35}.as-where small{display:block;color:var(--dim);font-size:13px}.as-n small .pl{display:none}
.as-t{flex:0 1 26%;margin:0;justify-content:flex-end}.as-t:empty{display:flex}.as-when{display:block;flex:0 0 104px;text-align:right;font-size:13px;color:var(--dim)}
#sheetBg.as-side{justify-content:flex-end;align-items:stretch}#sheetBg.as-side .sheet{width:min(640px,46vw);min-width:540px;max-height:none;border-radius:0}#sheetBg.as-side .sheet-hd{border-radius:0}#sheetBg.as-side .sheet-bd{padding:16px 20px 0}
}
@media(prefers-reduced-motion:no-preference){.as-walk .b i{transition:width .5s ease}}
`;
  document.head.appendChild(s);
  ALLTABS.push('assets'); TITLES.assets='Assets';
  ['admin','manager','tech','viewer'].forEach(r=>{ if(ROLE_TABS[r]&&!ROLE_TABS[r].includes('assets')) ROLE_TABS[r].push('assets'); });
  const pane=document.createElement('div'); pane.id='tab-assets'; pane.className='hide'; pane.innerHTML='<div id="asBody"></div>';
  $('tab-work').parentNode.insertBefore(pane,$('tab-work'));
  showTab=(orig=>function(name){ orig.apply(this,arguments); if(TAB==='assets') loadAssets(); })(showTab);
  // Labels printed from here carry AST-<number>.
  scanOpen=(orig=>function(tag){ const m=/^AST-(\d+)$/i.exec(String(tag||'').trim()); return m?openAsset(+m[1]):orig.apply(this,arguments); })(scanOpen);
  newWoForm=(orig=>function(){ window.NW_ASSET=null; return orig.apply(this,arguments); })(newWoForm);
  // The asset page sits at the side on a wide screen. Any other sheet goes back to the middle.
  sheet=(orig=>function(){ const bg=orig.apply(this,arguments); bg.classList.remove('as-side','still'); return bg; })(sheet);
  document.addEventListener('keydown',e=>{
    const bg=$('sheetBg'), f=document.activeElement; if(!bg||!bg.querySelector('.as-hd')||f&&bg.contains(f)&&/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return;
    if(e.key==='Escape') closeSheet(); else if(e.key==='ArrowLeft') asStep(-1); else if(e.key==='ArrowRight') asStep(1);
  });
  drawWoSheet=(orig=>function(){ const r=orig.apply(this,arguments); try{ asWoPanel(); }catch(e){} return r; })(drawWoSheet);
})();

const asState=(k,t)=>LK.status({in_service:'ok',needs_repair:'late',out_of_service:'failed'}[k]||(AS_ST[k]?'none':k),t||AS_ST[k]);
const asWhere=a=>[a.place,a.building].filter(Boolean).join(' · ');
const asSvg=p=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+p+'</svg>';
const AS_I={find:asSvg('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),x:asSvg('<path d="M6 6l12 12M18 6 6 18"/>'),
  scan:asSvg('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 13v3"/>'),
  work:asSvg('<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3h6v1.5M12 9v7M8.5 12.5h7"/>'),eye:asSvg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><path d="m9 12.2 2.2 2.2 4-4.4"/>'),
  move:asSvg('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><path d="M9.5 10h5M12.5 8l2 2-2 2"/>'),edit:asSvg('<path d="m4 20 1-4.5L16 4.5 19.5 8l-11 11zM13.5 7 17 10.5"/>'),
  label:asSvg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M6.5 8.5h4v4h-4zM13.5 9h4.5M13.5 12h4.5M6.5 15.7h11.5"/>'),down:asSvg('<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4.5 20h15"/>'),up:asSvg('<path d="M12 16V5M7.5 9.5 12 5l4.5 4.5M4.5 20h15"/>')};
/* "today", "3 days ago", then the date. Words keep the walk list easy to scan. */
function asAgo(ts){
  if(!ts) return ''; const t=new Date(String(ts).replace(' ','T')+(/Z$/.test(ts)?'':'Z')), day=d=>Math.floor((d-d.getTimezoneOffset()*6e4)/864e5), n=day(new Date())-day(t);
  return n<=0?'Today':n===1?'Yesterday':n<7?n+' days ago':fmtDate(new Date(t-t.getTimezoneOffset()*6e4).toISOString())+(t.getFullYear()!==new Date().getFullYear()?', '+t.getFullYear():'');
}
const AS_ST={in_service:'In service',needs_repair:'Needs repair',out_of_service:'Out of service',storage:'In storage',retired:'Retired'};

async function loadAssets(){
  const b=$('asBody');
  if(!AS) b.innerHTML='<div class="panel"><span class="spin"></span><span class="dim">Loading assets</span></div>';
  try{ asTake(await api('/assets')); drawAssets(); }
  catch(e){ b.innerHTML='<div class="panel"><div class="note n-safe"><b>Failed</b>'+esc(e.message)+'</div><button class="btn-2 full" style="margin-top:10px" onclick="loadAssets()">Try again</button></div>'; }
}
/* Works out once, when the list arrives, what every keystroke would otherwise
   work out again: the words to search and which entries repeat each other. */
const asNorm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function asTake(d){
  const twin={};
  d.assets.forEach(a=>{
    a._t=[a.name,a.kind,a.make,a.model,a.serial,a.note,a.place,a.building,a.apt,a.holder,a.id?'ast-'+a.id:''].join(' ').toLowerCase();
    a._b=a.building||'No building';
    a._d=a.id&&a.status!=='retired'?asNorm(a.name)+'|'+asNorm(a.place)+'|'+asNorm(a.building):'';
    if(a._d) (twin[a._d]=twin[a._d]||[]).push(a);
  });
  d.assets.forEach(a=>{ a._n=a._d?twin[a._d].length:0; });
  d.twins=twin; AS=d;
}
const AS_VIEWS={all:['All',a=>a.status!=='retired'],open:['Open work',a=>a.open>0],check:['To check',a=>(a.check||a.flags)&&a.status!=='retired'],twin:['Look repeated',a=>a._n>1],down:['Repair or out',a=>['needs_repair','out_of_service'].includes(a.status)],
  unseen:['Not seen yet',a=>!a.unit_only&&!a.seen_at&&a.line==='item'&&a.status!=='retired'],equip:['Equipment',a=>!!a.apt],project:['Project lines',a=>a.line==='project'&&a.status!=='retired'],away:['Storage and retired',a=>['storage','retired'].includes(a.status)]};
const asWords=()=>ASF.q.toLowerCase().split(/\s+/).filter(Boolean);
/* Filters are skipped by name so each list of choices can count what it would show. */
function asMatch(a,skip,words){
  return (skip==='b'||!ASF.b||a._b===ASF.b)&&(skip==='k'||!ASF.k||a.kind===ASF.k)&&(skip==='v'||AS_VIEWS[ASF.v][1](a))&&words.every(w=>a._t.includes(w));
}
const asPut1=(o,k)=>{ o[k]=(o[k]||0)+1; return o; };

function drawAssets(){
  const L=AS.assets, mine=L.filter(AS_VIEWS.all[1]), walk=mine.filter(a=>a.id&&a.line==='item'), seen=walk.filter(a=>a.seen_at).length, tied=mine.filter(a=>a.apt).length;
  const blds=new Set(mine.map(a=>a.building).filter(Boolean)).size, n=k=>L.filter(AS_VIEWS[k][1]).length, sets=Object.values(AS.twins).filter(t=>t.length>1).length;
  const now=(k,v,l)=>'<button data-v="'+k+'" onclick="asView(\''+k+'\')"><b>'+v+'</b><span>'+l+'</span></button>';
  $('asBody').innerHTML='<div class="as-bar"><div class="as-q">'+AS_I.find+'<input id="asQ" type="search" enterkeyhint="search" autocomplete="off" aria-label="Find an asset" placeholder="Name, make, model, serial, room or tag" value="'+esc(ASF.q)+'"><button id="asX" class="'+(ASF.q?'':'hide')+'" aria-label="Clear search">'+AS_I.x+'</button>'+(canWork()?'<button onclick="scanTag()" aria-label="Scan a tag">'+AS_I.scan+'</button>':'')+'</div></div>'+
    '<div class="as-top"><div><h2>'+mine.length+' assets on file</h2><p>'+(blds===1?'In 1 building':'In '+blds+' buildings')+(tied?' · '+tied+' tied to equipment':'')+'</p></div>'+
      '<div class="as-now" id="asNow">'+now('open',n('open'),'With open work')+now('check',n('check'),'To check')+now('twin',sets,'Sets that look repeated')+'</div>'+
      (walk.length?'<div class="as-walk"><div class="l"><span>Seen on a walk</span><span><b>'+seen+'</b> of '+walk.length+'</span></div><div class="b"><i style="width:'+(seen?Math.max(1,100*seen/walk.length):0)+'%"></i></div></div>':'')+
      '<div class="as-do">'+(canWork()?'<button class="p" onclick="asForm()">Add asset</button>':'')+'<button class="q" onclick="asMore()">Labels and lists</button></div></div>'+
    '<div class="as-lay"><div class="as-rail"><div class="as-kinds" id="asKinds"></div><div class="as-blds" id="asBlds"></div></div><div>'+
      '<div class="as-tool"><div class="as-pick"><select id="asB" class="bl" aria-label="Building"></select><select id="asV" aria-label="Show"></select></div>'+
      '<div class="as-cnt"><span id="asCnt" aria-live="polite"></span><button id="asC" class="hide" onclick="asClear()">Clear filters</button><select id="asG" aria-label="Group the list">'+
      [['room','Grouped by room'],['kind','Grouped by type'],['az','A to Z']].map(o=>'<option value="'+o[0]+'"'+(ASF.g===o[0]?' selected':'')+'>'+o[1]+'</option>').join('')+'</select></div></div><div id="asList"></div></div></div>';
  let wait; const q=$('asQ');
  q.oninput=()=>{ ASF.q=q.value; $('asX').classList.toggle('hide',!q.value); clearTimeout(wait); wait=setTimeout(asDraw,90); };
  $('asX').onclick=()=>{ q.value=ASF.q=''; $('asX').classList.add('hide'); asDraw(); q.focus(); };
  $('asB').onchange=e=>{ ASF.b=e.target.value; asDraw(); };
  $('asV').onchange=e=>{ ASF.v=e.target.value; asDraw(); };
  $('asG').onchange=e=>{ ASF.g=e.target.value; asDraw(); };
  $('asList').onclick=e=>{ const c=e.target.closest('[data-cmp]'), r=e.target.closest('[data-i]'); if(c) asCompare(AS_L[+c.dataset.cmp]._d); else if(r) asRow(AS_L[+r.dataset.i]); };
  [['asKinds','k'],['asBlds','b']].forEach(x=>{ $(x[0]).onclick=e=>{ const b=e.target.closest('[data-x]'); if(!b) return; const v=b.dataset.x; ASF[x[1]]=ASF[x[1]]===v?'':v; asDraw(); asTop(); }; });
  asDraw();
}
function asRow(a){ if(a.id) return openAsset(a.id); if(!canWork()) return toast(a.apt+' is an equipment record'); openRecord(a.apt); }
/* After a filter is picked low on the page, bring the start of the list back. */
function asTop(){ const e=$('asCnt'); if(e&&e.getBoundingClientRect().top<60) window.scrollTo({top:Math.max(0,window.scrollY+e.getBoundingClientRect().top-140)}); }
function asView(v){ ASF.v=ASF.v===v?'all':v; asDraw(); const e=$('asCnt'); if(e&&e.getBoundingClientRect().top>innerHeight-120&&e.scrollIntoView) e.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'center'}); else asTop(); }
function asClear(){ ASF.q=ASF.b=ASF.k=''; ASF.v='all'; if($('asQ')) $('asQ').value=''; if($('asX')) $('asX').classList.add('hide'); asDraw(); }

/* How the list is split up. Repeated entries always sit in their own sets. */
function asGroup(a){
  if(ASF.v==='twin') return [a._d,a.name,asWhere(a)||'No location'];
  if(ASF.g==='kind') return [a.kind,a.kind,''];
  if(ASF.g==='az'){ const c=(a.name[0]||'#').toUpperCase(); return [/[A-Z]/.test(c)?c:'#',/[A-Z]/.test(c)?c:'Numbers','']; }
  return a.place||a.building?[a._b+'|'+a.place.toLowerCase(),a.place||a.building,a.place?a.building||'No building':'No room given']:['~','No location',''];
}
function asDraw(){
  if(!$('asList')) return;
  const words=asWords(), by={k:{},b:{},v:{}}; let nk=0, nb=0;
  AS.assets.forEach(a=>{
    if(!words.every(w=>a._t.includes(w))) return;
    if(asMatch(a,'k',[])){ nk++; asPut1(by.k,a.kind); } if(asMatch(a,'b',[])){ nb++; asPut1(by.b,a._b); }
    if(asMatch(a,'v',[])) for(const v in AS_VIEWS) if(AS_VIEWS[v][1](a)) asPut1(by.v,v);
  });
  const kinds=AS.kinds.filter(k=>by.k[k]||k===ASF.k).sort((x,y)=>x==='Other'?1:y==='Other'?-1:(by.k[y]||0)-(by.k[x]||0)), blds=Object.keys(by.b).concat(ASF.b&&!by.b[ASF.b]?[ASF.b]:[]).sort((x,y)=>x==='No building'?1:y==='No building'?-1:x.localeCompare(y));
  const chip=(x,cur,ic,l,n)=>'<button class="as-b'+(cur?' on':'')+'" aria-pressed="'+!!cur+'" data-x="'+esc(x)+'">'+ic+'<span class="n">'+esc(l)+'</span><em>'+(n||0)+'</em></button>';
  const sc=$('asKinds').scrollLeft;
  $('asKinds').innerHTML=chip('',!ASF.k,asKindTile(''),'All types',nk)+kinds.map(k=>chip(k,ASF.k===k,asKindTile(k),k,by.k[k])).join(''); $('asKinds').scrollLeft=sc;
  $('asBlds').innerHTML=chip('',!ASF.b,'','All buildings',nb)+blds.map(b=>chip(b,ASF.b===b,'',b,by.b[b])).join('');
  $('asB').innerHTML='<option value="">All buildings</option>'+blds.map(b=>'<option value="'+esc(b)+'"'+(b===ASF.b?' selected':'')+'>'+esc(b)+' ('+(by.b[b]||0)+')</option>').join('');
  $('asV').innerHTML=Object.keys(AS_VIEWS).map(k=>{ const n=by.v[k]||0; return n||k==='all'||k===ASF.v?'<option value="'+k+'"'+(ASF.v===k?' selected':'')+'>'+(k==='all'?'Everything':AS_VIEWS[k][0])+' ('+n+')</option>':''; }).join('');
  $('asBody').classList.toggle('as-find',!!ASF.q); $('asG').classList.toggle('hide',ASF.v==='twin');
  $('asNow').querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.v===ASF.v));
  const G=new Map(); AS.assets.forEach(a=>{ if(!asMatch(a,'',words)) return; const g=asGroup(a); let x=G.get(g[0]); if(!x) G.set(g[0],x={g,L:[]}); x.L.push(a); });
  const rk=x=>x.g[0]==='~'?2:x.L[0]._b==='No building'?1:0;
  const all=[...G.values()].sort((x,y)=>ASF.v==='twin'?y.L.length-x.L.length||x.g[1].localeCompare(y.g[1]):ASF.g==='kind'?AS.kinds.indexOf(x.g[0])-AS.kinds.indexOf(y.g[0]):ASF.g==='az'?x.g[0].localeCompare(y.g[0]):rk(x)-rk(y)||x.L[0]._b.localeCompare(y.L[0]._b)||x.g[1].localeCompare(y.g[1],undefined,{numeric:true}));
  AS_L=[]; all.forEach(x=>x.L.forEach((a,i)=>{ a._g=i?null:x; a._e=i===x.L.length-1; AS_L.push(a); })); AS_N=0;
  const on=ASF.q||ASF.b||ASF.k||ASF.v!=='all', T=AS_L.length;
  $('asCnt').innerHTML='<b>'+T+'</b> '+(ASF.v==='twin'?'entries in '+all.length+(all.length===1?' set':' sets')+' with the same name and room':(T===1?'asset':'assets')+(on?' match':'')); $('asC').classList.toggle('hide',!on);
  const box=$('asList'); box.innerHTML='';
  if(!T){ box.innerHTML='<div class="empty"><div class="big">Nothing here</div>'+(AS.assets.length?'Try a different word or filter.':'Add an asset, or load an UpKeep list.')+'</div>'; return; }
  asFill(60);
}
function asHi(t,words){
  let h=esc(t); if(!words.length) return h;
  const re=new RegExp('('+words.map(w=>esc(w).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')','gi');
  return h.split(/(&[a-z#0-9]+;)/i).map((p,i)=>i%2?p:p.replace(re,'<mark>$1</mark>')).join('');
}
function asRowHtml(a,i,words){
  const room=ASF.g==='room'&&ASF.v!=='twin', low=a.name.toLowerCase(), more=[a.make,a.model].filter(x=>x&&!low.includes(x.toLowerCase())), g=a._g;
  const line=[a.unit_only?esc(a.note):'',more.length?'<span data-noi18n>'+asHi(more.join(' '),words)+'</span>':'',a.serial?'<span data-noi18n>'+asHi(a.serial,words)+'</span>':'',ASF.v==='twin'?'<span data-noi18n>AST-'+a.id+'</span>':''].filter(Boolean).join(' · ');
  const place=room||ASF.v==='twin'?'':'<span class="pl" data-noi18n>'+(line?' · ':'')+asHi(asWhere(a)||'No location',words)+'</span>';
  const tag=(t,c,raw)=>'<span class="tag'+(c?' '+c:'')+'" style="text-transform:none"'+(raw?' data-noi18n':'')+'>'+t+'</span>';
  const pills=(a.status&&a.status!=='in_service'?asState(a.status):'')+(a.open?tag(a.open+' open','s-open'):'')+(a.check?asState('info','Check match'):'')+(a.flags?asState('info','Check details'):'')+
    (a._n>1&&ASF.v!=='twin'?asState('info','Listed '+a._n+' times'):'')+(a.apt&&!a.unit_only?tag(esc(a.apt),'eq',1):'')+(a.holder?tag('With <span data-noi18n>'+esc(a.holder)+'</span>'):'')+(a.line==='project'?tag('Project line'):'');
  return (g?'<div class="as-g"><h3 data-noi18n>'+esc(g.g[1])+(g.g[2]?' <small>'+esc(g.g[2])+'</small>':'')+'</h3>'+(ASF.v==='twin'&&g.L.length>1?'<button class="btn-2" data-cmp="'+i+'">Compare '+g.L.length+'</button>':'<span class="c">'+g.L.length+'</span>')+'</div>':'')+
    '<button type="button" class="as-r'+(g?' f':'')+(a._e?' e':'')+'" data-i="'+i+'">'+asTile(a)+'<span class="as-n"><b data-noi18n>'+asHi(a.name,words)+'</b>'+(line||place?'<small>'+line+place+'</small>':'')+'</span>'+
    (room||ASF.v==='twin'?'':'<span class="as-where" data-noi18n>'+esc(a.place||a.building||'No location')+(a.place&&a.building?'<small>'+esc(a.building)+'</small>':'')+'</span>')+
    '<span class="as-t">'+pills+'</span><span class="as-when">'+(a.seen_at?'Seen '+asAgo(a.seen_at).replace(/^[TY]/,c=>c.toLowerCase()):'')+'</span><i class="as-go"></i></button>';
}
/* Draws the list a screenful at a time and adds more as you scroll. */
function asFill(n){
  const box=$('asList'), words=asWords(), to=Math.min(AS_L.length,AS_N+n); let h='';
  for(let i=AS_N;i<to;i++) h+=asRowHtml(AS_L[i],i,words);
  const old=$('asEnd'); if(old) old.remove(); if(AS_IO){ AS_IO.disconnect(); AS_IO=null; }
  AS_N=to;
  box.insertAdjacentHTML('beforeend',h+(to<AS_L.length?'<button class="btn-2 full" id="asEnd" style="margin-top:12px" onclick="asFill(120)">Show more ('+(AS_L.length-to)+')</button>':AS_L.length>20?'<div class="as-end" id="asEnd">That is all of them.</div>':''));
  if(to<AS_L.length&&window.IntersectionObserver){ AS_IO=new IntersectionObserver(E=>{ if(E.some(x=>x.isIntersecting)) asFill(120); },{rootMargin:'900px'}); AS_IO.observe($('asEnd')); }
}
function asMore(){
  const n=AS_L.filter(a=>a.id).length, o=(i,t,s,f)=>'<button class="as-opt" onclick="'+f+'"><span class="as-ic">'+AS_I[i]+'</span><span><b>'+t+'</b><small>'+s+'</small></span></button>';
  sheet('Labels and lists','Assets',(canWork()?o('label','Print labels','QR labels for the '+n+' in the list right now. Filter first to print fewer.','closeSheet();asLabels()'):'')+
    o('down','Download list','Every asset in one file that opens in Excel.','asCsv(this)')+(isMgr()?o('up','Load UpKeep list','Bring in a new export. You see what changes before anything is saved.','asLoadSheet()'):''));
}

/* ---------------- entries that look repeated ---------------- */
async function asCompare(key){
  const T=(AS.twins[key]||[]).slice(0,12); if(T.length<2) return toast('Nothing to compare');
  const bg=sheet(T[0].name,'Listed '+T.length+' times','<div class="panel"><span class="spin"></span><span class="dim">Loading assets</span></div>'); bg.classList.add('as-side');
  let L; try{ L=(await Promise.all(T.map(a=>api('/assets/'+a.id)))).map(r=>r.asset); }catch(e){ const b=bg.querySelector('.sheet-bd'); if(b) b.innerHTML='<div class="note n-safe"><b>Failed</b>'+esc(e.message)+'</div>'; return; }
  if(!document.body.contains(bg)) return;
  const open=a=>a.workorders.filter(w=>!['done','cancelled'].includes(w.status)).length;
  const R=[['UpKeep ID',a=>a.upkeep_id,1],['Make',a=>a.make],['Model',a=>a.model],['Serial',a=>a.serial],['Equipment tag',a=>a.unit?a.unit.apt:''],['Status',a=>AS_ST[a.status]],['Condition',a=>a.condition?AS_COND[a.condition]:''],['Bought',a=>a.purchase_date],['Open work',a=>open(a)||'',1],['Last seen',a=>asAgo(a.seen_at),1],['Notes',a=>[a.description,a.notes].filter(Boolean).join('. ')]];
  const rows=R.map(r=>({k:r[0],v:L.map(r[1]),id:r[2]})).map(r=>(r.any=r.v.some(Boolean),r.diff=!r.id&&r.any&&new Set(r.v.map(v=>String(v||''))).size>1,r)), d=rows.filter(r=>r.diff).map(r=>r.k.toLowerCase());
  const b=bg.querySelector('.sheet-bd'); if(!b) return;
  b.innerHTML='<div class="as-say"><span><b>'+(d.length?'These differ':'Nothing tells these apart yet')+'</b>'+(d.length?'The shaded lines are not the same on every entry.':'If you own '+L.length+' of them, add each serial number so they can be told apart. If you own fewer, the extra entries can go.')+'</span></div>'+
    '<div class="panel"><div class="dim" style="font-size:14px;margin-bottom:8px"><span data-noi18n>'+esc(asWhere(L[0])||'No location')+'</span><br>Looking changes nothing.</div><div class="as-cmp"><table><thead><tr><th></th>'+L.map(a=>'<th data-noi18n>AST-'+a.id+'</th>').join('')+'</tr></thead><tbody>'+
    rows.filter(r=>r.any).map(r=>'<tr class="'+(r.diff?'df':'')+'"><td>'+r.k+'</td>'+r.v.map(v=>v?'<td>'+esc(v)+'</td>':'<td class="no">Blank</td>').join('')+'</tr>').join('')+
    '<tr><td></td>'+L.map(a=>'<td><button class="btn-2" onclick="openAsset('+a.id+')">Open</button></td>').join('')+'</tr></tbody></table></div></div>';
}

/* ---------------- one asset ---------------- */
const AS_COND=['','Failing','Poor','Fair','Good','Excellent'];
async function openAsset(id){
  try{ const was=ASO&&ASO.id===id&&$('asPage'); ASO=(await api('/assets/'+id)).asset; asSheet(was); }catch(e){ alert(e.message); }
}
function asDone(r,msg){ ASO=r.asset; asSheet(1); if(msg) toast(msg); if(AS&&TAB==='assets') api('/assets').then(d=>{ const y=window.scrollY, n=AS_N; asTake(d); if($('asList')){ drawAssets(); if(n>AS_N) asFill(n-AS_N); window.scrollTo(0,y); } }).catch(()=>{}); }
const asPost=(p,body,msg)=>api('/assets/'+ASO.id+p,{method:'POST',body:body||{}}).then(r=>asDone(r,msg)).catch(e=>alert(e.message));
const asPut=(body,msg)=>api('/assets/'+ASO.id,{method:'PUT',body}).then(r=>asDone(r,msg));
/* Previous and next follow the list as it is filtered right now. */
function asStep(n){ const L=AS_L.filter(a=>a.id), i=L.findIndex(a=>a.id===ASO.id), t=i<0?null:L[i+n]; if(t) openAsset(t.id); }
function asSheet(keep){
  const a=ASO, w=canWork(), old=$('asPage')&&document.querySelector('#sheetBg .sheet'), y=keep&&old?old.scrollTop:0;
  const still=!!old||keep;
  const dl=(k,v,t)=>v?'<div><dt>'+k+'</dt><dd'+(t?'':' data-noi18n')+'>'+esc(v)+'</dd></div>':'', bought=[a.purchase_date?fmtDate(a.purchase_date)+', '+a.purchase_date.slice(0,4):'',a.purchase_price!=null?money(a.purchase_price):''].filter(Boolean).join(' for ');
  const L=TAB==='assets'?AS_L.filter(x=>x.id):[], at=L.findIndex(x=>x.id===a.id), open=a.workorders.filter(o=>!['done','cancelled'].includes(o.status)).length;
  const me=AS&&AS.assets.find(x=>x.id===a.id), twins=me&&me._n>1?me._n:0, miss=[['make','Make'],['model','Model'],['serial','Serial']].filter(f=>!a[f[0]]).map(f=>f[1].toLowerCase());
  let h='<div id="asPage">';
  if(at>=0&&L.length>1) h+='<div class="as-pn"><button onclick="asStep(-1)"'+(at?'':' disabled')+'>Previous</button><span>'+(at+1)+' of '+L.length+'</span><button onclick="asStep(1)"'+(at<L.length-1?'':' disabled')+'>Next</button></div>';
  if(a.match_state==='check') h+='<div class="panel"><div class="eyebrow">Is this one of these?</div><div class="dim" style="font-size:13.5px;margin-bottom:6px">The list and the equipment records look alike, but not enough to be sure. Pick the one it is, and its history and PM stay in one place.</div>'+
    a.matches.map(m=>'<div class="as-cand"><div class="g"><b data-noi18n>'+esc(m.apt)+'</b><div class="dim" style="font-size:13px">'+esc([m.type,m.building,m.serves?'serves '+m.serves:'',m.why].filter(Boolean).join(' · '))+'</div></div>'+(w?'<button class="btn-2" data-apt="'+esc(m.apt)+'" onclick="asLink(this.dataset.apt)">This one</button>':'')+'</div>').join('')+
    (a.matches_more?'<div class="dim" style="font-size:13px;padding:8px 0">'+a.matches_more+' more look alike. Type the tag under Details if it is one of those.</div>':'')+
    (w?'<button class="btn-2 full" style="margin-top:8px" onclick="asLink(\'\')">None of these</button>':'')+'</div>';
  if(a.flags.length) h+='<div class="as-say"><span><b>Check this</b>'+esc(a.flags.join('. '))+'.</span></div>';
  if(twins) h+='<div class="as-say"><span><b>Listed '+twins+' times</b>The same name and room are on more than one entry.</span><button class="btn-2" onclick="asCompare(AS.assets.find(x=>x.id===ASO.id)._d)">Compare</button></div>';
  if(w) h+='<div class="as-act"><button class="p" onclick="asNewWo()">'+AS_I.work+'New work order</button><button onclick="asPost(\'/seen\',{},\'Marked seen\')">'+AS_I.eye+'Seen here today</button><button onclick="asMove()">'+AS_I.move+'Move or hand out</button><button onclick="asForm(1)">'+AS_I.edit+'Edit</button></div>';
  h+='<div class="as-fx"><div><small>Status</small>'+asState(a.status)+'</div>'+
    '<div><small>Open work</small><b>'+(open||'None')+'</b></div>'+
    '<div><small>Condition</small>'+(a.condition?'<div class="as-cm c'+a.condition+'">'+[1,2,3,4,5].map(i=>'<i class="'+(i<=a.condition?'y':'')+'"></i>').join('')+'</div><b>'+AS_COND[a.condition]+'</b>':'<b class="dim">Not rated</b>')+'</div>'+
    '<div><small>Last seen</small>'+(a.seen_at?'<b>'+asAgo(a.seen_at)+'</b>'+(a.seen_by?'<span data-noi18n>'+esc(a.seen_by)+'</span>':''):'<b class="dim">Not yet</b>')+'</div></div>';
  h+='<div class="panel"><div class="eyebrow">Details</div><dl class="as-dl">'+dl('Where',asWhere(a)||'No location')+dl('With',a.holder)+dl('Make',a.make)+dl('Model',a.model)+dl('Serial',a.serial)+dl('Description',a.description)+
    dl('Bought',bought)+dl('Warranty ends',a.warranty_until?fmtDate(a.warranty_until)+', '+a.warranty_until.slice(0,4)+(a.warranty_until<today()?' (ended)':''):'',1)+dl('To replace',a.replace_cost!=null?money(a.replace_cost):'')+
    dl('UpKeep ID',a.upkeep_id)+dl('UpKeep name',a.uk_name)+'</dl>'+
    (a.uk_extra?'<div class="dim" style="margin-top:8px;white-space:pre-wrap" data-noi18n>'+esc(a.uk_extra)+'</div>':'')+
    (a.notes?'<div style="margin-top:10px;white-space:pre-wrap" data-noi18n>'+esc(a.notes)+'</div>':'')+
    (w&&miss.length&&a.line!=='project'?'<div class="as-miss"><span>Not filled in: '+miss.join(', ')+'</span><button class="btn-2" onclick="asForm(1)">Add</button></div>':'')+
    (w?'<div class="row"><div><label class="fl">Status</label><select onchange="asPut({status:this.value},\'Saved\').catch(e=>alert(e.message))">'+Object.keys(AS_ST).map(k=>'<option value="'+k+'"'+(k===a.status?' selected':'')+'>'+AS_ST[k]+'</option>').join('')+'</select></div>'+
      '<div><label class="fl">Equipment tag</label><input list="tagList" id="asApt" value="'+esc(a.unit?a.unit.apt:'')+'" placeholder="None" style="text-transform:uppercase" onchange="asLink(this.value.trim())"></div></div>'+tagList():'')+'</div>';
  if(a.unit) h+='<div class="panel"><div class="eyebrow">Equipment record</div><div class="as-eq"><div class="g"><b data-noi18n>'+esc(a.unit.apt)+'</b><div class="mid" style="font-size:14px">'+esc([a.unit.system_type,a.unit.jobs+' in service history'+(a.unit.last_job?', last '+fmtDate(a.unit.last_job):''),a.unit.next_pm?'next PM '+a.unit.next_pm.title+' '+fmtDate(a.unit.next_pm.next_due):'no PM set'].filter(Boolean).join(' · '))+'</div></div>'+(w?'<button class="btn-2" data-es="Abrir" onclick="openRecord(ASO.unit.apt)">Open</button>':'')+'</div>'+
    (a.match_why?'<div class="dim" style="font-size:13px;margin-top:6px">Matched on load: '+esc(a.match_why)+'.</div>':'')+
    (a.unit.others.length?'<div class="dim" style="font-size:13px;margin-top:4px">Also part of it: '+a.unit.others.map(o=>'<a href="#" onclick="openAsset('+o.id+');return false" data-noi18n>'+esc(o.name)+'</a>').join(', ')+'</div>':'')+'</div>';
  h+='<div class="panel"><div class="eyebrow">Work orders</div>'+(a.workorders.map(o=>'<div class="att" onclick="openWo('+o.id+')"><div style="flex:1;min-width:0"><div class="t">'+esc(o.title)+'</div><div class="m">#'+o.id+(o.upkeep_no?' · UpKeep #'+esc(o.upkeep_no):'')+' · '+esc(o.completed_at?'closed '+fmtDate(o.completed_at):'opened '+fmtDate(o.created_at))+'</div></div>'+stTag(o.status)+'</div>').join('')||'<div class="dim">None yet.</div>')+'</div>';
  h+='<div class="panel"><div class="eyebrow">Activity</div><div class="tl">'+(a.log.map(n=>'<div class="it '+esc(n.kind)+'"><div>'+esc(n.body)+'</div><div class="w">'+esc(n.by||'')+' · '+esc(fmtWhen(n.at))+'</div></div>').join('')||'<div class="dim">Nothing yet.</div>')+'</div>'+
    (w?'<div class="row" style="margin-top:8px"><input id="asNote" placeholder="Add a note"><button class="btn" style="flex:0 0 auto" onclick="const v=val(\'asNote\');if(v)asPost(\'/note\',{body:v})">Add</button></div>':'')+'</div>';
  h+='<div class="panel"><div class="eyebrow">Label</div><div class="as-lbl"><img src="/api/public/tag-qr.svg?t=AST-'+a.id+'" alt="" loading="lazy" onerror="this.remove()"><div class="g"><b data-noi18n>AST-'+a.id+'</b><div class="dim" style="font-size:13.5px">Scan it to open this page.</div>'+(w?'<button class="btn-2" onclick="asLabels([ASO])">Print its label</button>':'')+'</div></div></div></div>';
  const bg=sheet(a.name,a.kind+(a.line==='project'?' · project line':''),h), hd=bg.querySelector('.sheet-hd'), g=document.createElement('div');
  bg.classList.add('as-side'); if(still) bg.classList.add('still');
  g.style.minWidth=0; g.append(...hd.querySelectorAll('.no,.tt')); g.insertAdjacentHTML('beforeend','<div class="wh" data-noi18n>'+esc(asWhere(a)||'No location')+'</div>'); g.querySelector('.tt').setAttribute('data-noi18n','');
  hd.classList.add('as-hd'); hd.prepend(g); hd.insertAdjacentHTML('afterbegin',asTile(a)); hd.querySelector('.x').setAttribute('aria-label','Close');
  if(y) bg.querySelector('.sheet').scrollTop=y;
}
function asLink(apt){ return asPost('/link',{apt},apt?'Tied to '+apt.toUpperCase():'Kept separate'); }
function asNewWo(){
  const a=ASO; closeSheet(); newWoForm(a.unit?a.unit.apt:''); window.NW_ASSET=a.id;
  if(!$('nwB')) return;
  $('nwB').value=a.building||$('nwB').value; $('nwL').value=a.place||'';
  $('nwL').insertAdjacentHTML('afterend','<div class="dim" style="margin-top:6px;font-size:13px">For asset <b data-noi18n>'+esc(a.name)+'</b></div>');
}
function asMove(){
  const a=ASO, places=AS?[...new Set(AS.assets.filter(x=>!x.unit_only).map(x=>x.place).filter(Boolean))].sort():[];
  sheet('Move or hand out',a.name,'<div class="panel">'+F('Room or area',inp('amP',a.place,'Main kitchen','text',' list="asPl"'))+'<datalist id="asPl">'+places.map(p=>'<option value="'+esc(p)+'">').join('')+'</datalist>'+
    F('Building',inp('amB',a.building,'Clubhouse','text',' list="woBldgList"'))+bldgList()+F('With (person or department, blank when it is back)',inp('amH',a.holder,'Banquets'))+
    '<button class="btn full" style="margin-top:12px" onclick="asPut({place:val(\'amP\'),building:val(\'amB\'),holder:val(\'amH\')},\'Saved\').catch(e=>showErr(\'amMsg\',e))">Save</button>'+errBox('amMsg')+'<button class="btn-2 full" style="margin-top:8px" onclick="asSheet()">Back</button></div>');
}
function asForm(edit){
  const a=edit?ASO:{building:'',place:'',kind:'',line:'item'}, kinds=AS?AS.kinds:['Other'];
  sheet(edit?'Edit asset':'Add asset',edit?a.name:'','<div class="panel">'+F('Name',inp('afN',a.name,'Refrigerator, Avantco reach-in','text',' maxlength="160"'))+
    row2(F('Type',sel('afK',(edit?[]:[['','Work it out from the name']]).concat(edit&&!kinds.includes(a.kind)?[a.kind]:[]).concat(kinds),a.kind)),F('Entry',sel('afL',[['item','Item'],['project','Project line']],a.line)))+
    row2(F('Building',inp('afB',a.building,'Clubhouse','text',' list="woBldgList"')),F('Room or area',inp('afP',a.place,'Main kitchen')))+bldgList()+
    row2(F('Make',inp('afM',a.make)),F('Model',inp('afMo',a.model)))+row2(F('Serial',inp('afS',a.serial)),F('Condition',sel('afC',[['','Not rated'],[5,'5 · Excellent'],[4,'4 · Good'],[3,'3 · Fair'],[2,'2 · Poor'],[1,'1 · Failing']],a.condition)))+
    row2(F('Bought',inp('afD',a.purchase_date,'','date')),F('Price paid',inp('afC1',a.purchase_price,'$','number')))+row2(F('Warranty ends',inp('afW',a.warranty_until,'','date')),F('Cost to replace',inp('afR',a.replace_cost,'$','number')))+
    F('Description',inp('afDe',a.description))+F('Notes','<textarea id="afNo">'+esc(a.notes||'')+'</textarea>')+
    '<button class="btn full" style="margin-top:12px" onclick="asSave('+(edit?1:0)+')">Save</button>'+errBox('afMsg')+(edit?'<button class="btn-2 full" style="margin-top:8px" onclick="asSheet()">Back</button>':'')+'</div>');
}
async function asSave(edit){
  const b={name:val('afN'),line:val('afL'),building:val('afB'),place:val('afP'),make:val('afM'),model:val('afMo'),serial:val('afS'),condition:val('afC'),purchase_date:val('afD'),purchase_price:val('afC1'),warranty_until:val('afW'),replace_cost:val('afR'),description:val('afDe'),notes:val('afNo')};
  if(val('afK')) b.kind=val('afK');
  try{ if(edit) await asPut(b,'Saved'); else{ asDone(await api('/assets',{method:'POST',body:b}),'Added'); } }catch(e){ showErr('afMsg',e); }
}

/* ---------------- on a work order ---------------- */
function asWoPanel(){
  const w=WO, bd=document.querySelector('#sheetBg .sheet-bd'); if(!w||!bd||isStaff()) return;
  const open=!['done','cancelled'].includes(w.status), edit=open&&canWork();
  if(!w.asset_id&&!edit&&!w.upkeep_no) return;
  const d=document.createElement('div'); d.className='panel'; d.id='asWo';
  d.innerHTML='<div class="eyebrow">Asset</div>'+(w.asset_id?'<div class="att" onclick="openAsset('+w.asset_id+')"><div style="flex:1;min-width:0"><div class="t" data-noi18n>'+esc(w.asset_name||'')+'</div><div class="m">'+esc(w.asset_place||'')+'</div></div><span class="tag">Open</span></div>':'')+
    (edit?'<input id="asWoQ" type="search" style="margin-top:8px" placeholder="'+(w.asset_id?'Change it: type a name or room':'Link one: type a name or room')+'"><div id="asWoR"></div>'+(w.asset_id?'<button class="btn-2" style="margin-top:8px" onclick="woSet({asset_id:0})">Unlink</button>':''):'')+
    (w.upkeep_no?'<div class="dim" style="font-size:13px;margin-top:8px">UpKeep work order #'+esc(w.upkeep_no)+(w.requested_by&&w.source!=='request'?' · requested by '+esc(w.requested_by):'')+'</div>':'');
  const at=$('woPhotos'); if(at) bd.insertBefore(d,at); else bd.appendChild(d);
  const q=$('asWoQ'); if(!q) return;
  q.oninput=async()=>{
    if(!AS) try{ AS=await api('/assets'); }catch(e){ return; }
    const words=q.value.toLowerCase().split(/\s+/).filter(Boolean); if(!$('asWoR')) return;
    $('asWoR').innerHTML=!words.length?'':(AS.assets.filter(a=>a.id&&a.status!=='retired'&&words.every(x=>(a.name+' '+a.place+' '+a.building+' '+a.model+' '+a.serial).toLowerCase().includes(x))).slice(0,8)
      .map(a=>'<button class="as-hit" onclick="woSet({asset_id:'+a.id+'})"><span data-noi18n>'+esc(a.name)+'</span><small>'+esc(asWhere(a)||'No location')+' · AST-'+a.id+'</small></button>').join('')||'<div class="dim" style="padding:8px 0">Nothing matches.</div>');
  };
}

/* ---------------- labels and download ---------------- */
function asLabels(list){
  const L=(list||AS_L.filter(a=>a.id)).slice(0,300); if(!L.length) return toast('Nothing to print');
  if(!list&&L.length>60&&!confirm('Print '+L.length+' labels? Pick a building or type first to print fewer.')) return;
  const o=location.origin, w=window.open('','_blank');
  const html='<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Asset labels</title><style>body{margin:0;font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1A2436}.g{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;padding:14px;max-width:820px;margin:0 auto}'+
    '.c{display:flex;gap:8px;border:1.5px solid #1F3A63;border-radius:6px;padding:7px;break-inside:avoid}.c img{width:72px;height:72px;flex:0 0 72px}.n{font-size:11.500px;font-weight:700;line-height:1.25}.p{font-size:10px;color:#4A5466;margin-top:2px}.i{font-family:Menlo,Consolas,monospace;font-size:12px;font-weight:700;color:#1F3A63;margin-top:3px}'+
    '.bar{position:sticky;top:0;background:#1F3A63;padding:10px;text-align:center}.bar button{background:#D8BE7C;border:0;color:#1F3A63;font-weight:bold;padding:9px 18px;border-radius:3px;font-size:14px}@media(max-width:560px){.g{grid-template-columns:1fr}}@media print{.bar{display:none}}</style></head><body><div class="bar"><button onclick="window.print()">Print or save PDF</button></div><div class="g">'+
    L.map(a=>'<div class="c"><img src="'+o+'/api/public/tag-qr.svg?t=AST-'+a.id+'" alt=""><div><div class="n">'+esc(a.name)+'</div><div class="p">'+esc(asWhere(a))+'</div><div class="i">AST-'+a.id+'</div></div></div>').join('')+'</div></body></html>';
  if(w){ w.document.open(); w.document.write(html); w.document.close(); }
  else sheet('Asset labels','','<iframe style="width:100%;height:75vh;border:1px solid var(--edge);background:#fff" srcdoc="'+esc(html).replace(/"/g,'&quot;')+'"></iframe>');
}
async function asCsv(b){
  b.disabled=true;
  try{ const r=await fetch('/api/assets/export.csv',{headers:TOKEN?{Authorization:'Bearer '+TOKEN}:{}}); if(!r.ok) throw new Error('The download did not work');
    const a=document.createElement('a'); a.href=URL.createObjectURL(await r.blob()); a.download='club-assets-'+today()+'.csv'; document.body.appendChild(a); a.click(); a.remove(); }
  catch(e){ alert(e.message); } b.disabled=false;
}

/* ---------------- loading an UpKeep export ---------------- */
async function asLoadSheet(){
  ASL=null;
  sheet('Load UpKeep list','Assets','<div class="panel"><div class="mid" style="font-size:14.5px;margin-bottom:10px">Pick the asset file, the work order file, or both together. You see what will happen before anything is saved.</div>'+
    '<input type="file" id="asFile" multiple accept=".csv,text/csv,text/comma-separated-values,application/vnd.ms-excel" onchange="asRead(this)">'+errBox('asMsg')+'</div><div id="asPrev"></div><div id="asHist"></div>');
  try{ const d=await api('/assets/imports'); if($('asHist')&&d.imports.length){ const first=d.imports.find(i=>!i.undone_at);
    $('asHist').innerHTML='<div class="panel"><div class="eyebrow">Earlier loads</div>'+d.imports.map(i=>'<div class="as-cand"><div class="g"><b>'+esc(fmtWhen(i.at))+'</b><div class="dim" style="font-size:13px">'+esc([i.by,i.counts.assets?i.counts.assets.add+' assets added':'',i.counts.wos?i.counts.wos.add+' work orders added':'',i.undone_at?'undone '+fmtWhen(i.undone_at):''].filter(Boolean).join(' · '))+'</div></div>'+
      (first&&first.id===i.id?'<button class="btn-2" onclick="asUndo('+i.id+')">Undo</button>':'')+'</div>').join('')+'</div>'; } }catch(e){}
}
async function asRead(el){
  const fs=[...el.files]; if(!fs.length) return;
  $('asMsg').innerHTML='<span class="spin"></span>Reading'; $('asPrev').innerHTML='';
  try{ ASL={files:await Promise.all(fs.map(async f=>({name:f.name,text:await f.text()})))}; await asPreview(); $('asMsg').textContent=''; }
  catch(e){ showErr('asMsg',e); }
}
async function asPreview(){ ASL.s=await api('/assets/import/preview',{method:'POST',body:{files:ASL.files}}); if($('asPrev')) $('asPrev').innerHTML=asSum(ASL.s,0); }
function asSum(s,done){
  const row=(n,l)=>n?'<b>'+n+'</b><span>'+l+'</span>':'', det=(t,L,f)=>L.length?'<details class="as-det"><summary>'+t+' ('+L.length+')</summary><ul data-noi18n>'+L.map(x=>'<li>'+f(x)+'</li>').join('')+'</ul></details>':'';
  const A=s.assets, W=s.wos, at=x=>esc(x.name)+(x.place?' <span class="dim">'+esc(x.place)+'</span>':'');
  let h='';
  if(A) h+='<div class="panel"><div class="eyebrow">'+A.total+' assets in the file</div><div class="as-num">'+row(A.add,done?'added':'to add')+row(A.attach,'already here, matched')+row(A.update,done?'updated':'to update')+row(A.same,'no change')+row(A.skipped.length,'skipped')+'</div>'+
    '<div style="margin-top:8px">'+det('Tied to equipment you already have',A.linked,x=>at(x)+' is <b>'+esc(x.apt)+'</b> ('+esc(x.why)+')')+
    det('Might be equipment you already have. Yours to settle',A.check,x=>at(x)+' may be '+esc(x.units.join(', '))+(x.more?' or '+x.more+' more':''))+
    det('Worth a look',A.flags,x=>at(x)+': '+esc(x.flags.join('. ')))+det('Skipped',A.skipped,x=>'Line '+x.line+', '+esc(x.name)+': '+esc(x.why))+
    det('Edited here, so your version stays',A.kept,x=>esc(x.name)+': '+esc(x.fields.join(', ')))+det('Here from an earlier list, not in this file',A.gone,x=>esc(x.name))+'</div></div>';
  if(W) h+='<div class="panel"><div class="eyebrow">'+W.total+' work orders in the file</div><div class="as-num">'+row(W.add,done?'added':'to add')+row(W.attach,'already here, matched')+row(W.update,done?'updated':'to update')+row(W.same,'no change')+row(W.skipped.length,'skipped')+'</div>'+
    '<div style="margin-top:8px">'+det('Already in the app',W.attached,x=>'#'+esc(x.no)+' '+esc(x.title)+' is #'+x.id)+det('Might already be in the app. Added and marked',W.check,x=>'#'+esc(x.no)+' '+esc(x.title)+': '+esc(x.near.map(n=>'#'+n.id+' '+n.title).concat(x.why?[x.why]:[]).join('; ')))+
    det('Location worked out from the wording',W.placed,x=>'#'+esc(x.no)+' '+esc(x.title)+': '+esc(x.note))+det('No building',W.no_place,x=>'#'+esc(x.no)+' '+esc(x.title))+det('Skipped',W.skipped,x=>'Line '+x.line+', '+esc(x.name)+': '+esc(x.why))+
    det('Edited here, so your version stays',W.kept,x=>'#'+x.id+': '+esc(x.fields.join(', ')))+det('Open here, not in this file. They may be finished in UpKeep',W.gone,x=>'#'+x.id+' '+esc(x.name))+'</div></div>';
  if(!done) h+='<div class="panel"><div class="dim" style="font-size:13.5px;margin-bottom:10px">A backup is made first. You can undo this load from this screen.</div><button class="btn full" id="asGo" onclick="asApply()">Load '+[A?A.add+A.update+A.attach+' assets':'',W?W.add+W.update+W.attach+' work orders':''].filter(Boolean).join(' and ')+'</button>'+errBox('asGoMsg')+'</div>';
  return h;
}
async function asApply(){
  const b=$('asGo'); b.disabled=true; $('asGoMsg').innerHTML='<span class="spin"></span>Backing up, then loading. This can take a minute.';
  try{ const r=await api('/assets/import',{method:'POST',body:{files:ASL.files,sig:ASL.s.sig}});
    AS=null; if(TAB==='assets') loadAssets(); refreshAlerts();
    sheet('Loaded','UpKeep list','<div class="note" style="margin-bottom:12px"><b>Done</b>Backup kept as '+esc(r.backup||'none in demo')+'.</div>'+asSum(r.summary,1)+'<div class="acts"><button class="btn" onclick="closeSheet();goScreen(\'assets\')">See the assets</button><button class="btn-2" onclick="asUndo('+r.id+')">Undo this load</button></div>');
  }catch(e){ if(/Something changed/.test(e.message)) try{ await asPreview(); }catch(x){} if($('asGoMsg')) showErr('asGoMsg',e); if($('asGo')) $('asGo').disabled=false; }
}
async function asUndo(id){
  if(!confirm('Undo this load? What it added is taken out again. Anything somebody has worked on since is kept.')) return;
  try{ const r=await api('/assets/imports/'+id+'/undo',{method:'POST',body:{}}); AS=null; if(TAB==='assets') loadAssets(); asLoadSheet();
    toast('Undone. Kept '+(r.assets_kept+r.wos_kept)+' changed since.'); }catch(e){ alert(e.message); }
}
