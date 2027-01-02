/* Trend charts (1/2). One drawing for every trend in the app: plant, air
   handlers, fan coils, zones, exhaust fans, walk-ins, boilers, the Commons
   Raypak and any single BAS point. Follows the chart rules in the shared look:
   --c1 to --c5, 2 px lines, light grid, setpoints dashed, normal range as a
   soft band. Each unit of measure gets its own strip with its own scale, all
   over one time axis, so nothing is squeezed to share a scale.

   TR.draw(svg,o)
     lines  [{k,n,pts,u,c,target,bin,step,calc,dim}]
              pts [[time,value]], u unit ('°F','%','gpm'...), c 1 to 5,
              target: a setpoint, bin: on/off, step: hold each value,
              calc: worked out, not measured
     prev   {pts,n}   the period before, for the first line
     band   [lo,hi]   normal range on the first strip
     limit  {v,n}     a line not to cross on the first strip
     legend           element for the readings above the chart
     empty            what to say with no readings
     title            names the chart when it is opened full screen          */
const TR=(()=>{
  const css=document.createElement('style');css.textContent=
  '.trl{display:flex;flex-wrap:wrap;align-items:stretch;gap:6px 8px;margin:4px 0 8px}'+
  '.trc{display:grid;grid-template-columns:auto auto;justify-content:start;align-items:baseline;column-gap:8px;padding:7px 12px 8px;border-radius:12px;background:var(--panel-2,#f5f7fa);border:1px solid var(--edge);min-width:0;text-align:left;font:inherit;color:inherit}'+
  '.trc .n{grid-column:1/-1;display:flex;align-items:center;gap:7px;font-size:13px;font-weight:600;color:var(--mid);min-width:0}.trc .n svg{flex:none;width:18px;height:8px}'+
  '.trc b{font-size:20px;font-weight:700;letter-spacing:-.01em;color:var(--text);font-variant-numeric:tabular-nums;line-height:1.25;white-space:nowrap}'+
  '.trc small{font-size:12.5px;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap}'+
  '.trc.sp{align-content:center;background:none;padding:5px 10px}.trc.sp b{font-size:15px}.trc.off{opacity:.45}button.trc{cursor:pointer}button.trc:hover{border-color:var(--mid)}'+
  '.trx{margin-left:auto;align-self:center;width:44px;height:44px;border:0;border-radius:12px;background:none;color:var(--mid);cursor:pointer;display:grid;place-items:center}.trx:hover{background:var(--panel-2,#f5f7fa)}.trx svg{width:20px;height:20px}'+
  '.tr{display:block;touch-action:pan-y;outline:none;-webkit-tap-highlight-color:transparent;font-family:Figtree,system-ui,sans-serif}.tr:focus-visible{box-shadow:0 0 0 2px var(--c1);border-radius:8px}'+
  '.tr text{font-size:12px;fill:var(--dim);font-variant-numeric:tabular-nums}.tr .nm{font-weight:600}.tr .xh{pointer-events:none}'+
  '.trt{position:absolute;top:6px;left:0;pointer-events:none;background:var(--night,#0A1730);color:var(--night-text,#f0f4fa);font-size:13px;line-height:1.5;padding:8px 12px 9px;border-radius:12px;box-shadow:0 10px 28px rgba(10,23,48,.28);white-space:nowrap;display:none;z-index:3;max-width:calc(100% - 8px)}'+
  ''+
  '.trt{--c1:#5B9BE0;--c2:#D97A45;--c3:#2FA58B;--c4:#B07CC6;--c5:#B98F2E;--c-past:#6E83A3;--c-target:#DCE6F4;--tr-bg:#12264a}.trt .t{font-weight:600;color:var(--night-mid,#b4c4da);margin-bottom:2px}.trt .r{display:flex;align-items:center;gap:8px}.trt .r span{flex:1;overflow:hidden;text-overflow:ellipsis}.trt .r b{font-variant-numeric:tabular-nums}.trt i{flex:none;width:12px;height:3px;border-radius:2px}'+
  '.trfull{position:fixed;inset:0;z-index:9999;background:radial-gradient(120% 90% at 50% 0,var(--night-3,#1A3560),var(--night,#0A1730) 70%);color:var(--night-text,#f0f4fa);display:flex;flex-direction:column;padding:calc(14px + env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) calc(14px + env(safe-area-inset-bottom)) max(18px,env(safe-area-inset-left));'+
    '--text:var(--night-text,#f0f4fa);--mid:var(--night-mid,#b4c4da);--dim:var(--night-mid,#b4c4da);--edge:rgba(180,200,230,.2);--panel:rgba(255,255,255,.06);--panel-2:rgba(255,255,255,.06);--c1:#5B9BE0;--c2:#D97A45;--c3:#2FA58B;--c4:#B07CC6;--c5:#B98F2E;--c-past:#6E83A3;--c-grid:rgba(180,200,230,.13);--c-target:#DCE6F4;--ok-bg:rgba(95,211,160,.12);--late:var(--night-late,#FF8B80);--tr-bg:#12264a}'+
  '.trfull .h{display:flex;align-items:center;gap:12px;margin-bottom:4px}.trfull h2{flex:1;margin:0;font:400 26px/1.2 "Libre Caslon Text",Georgia,serif;color:inherit;min-width:0}.trfull .h button{min-height:44px;padding:0 18px;border-radius:12px;border:1px solid var(--edge);background:var(--panel);color:inherit;font:600 15px Figtree,system-ui,sans-serif;cursor:pointer}'+
  '.trfull .plchart{flex:1;height:auto;min-height:0}.trfull .trc b{font-size:24px}.trfull .trx{display:none}.trfull .plrange button{background:transparent;color:var(--mid)}.trfull .plrange button.on{background:var(--c1);color:#0A1730}'+
  '@media(max-width:640px){.trl{display:grid;grid-template-columns:1fr 1fr}.trc{display:block;padding:6px 10px 7px}.trc b{font-size:18px}.trc small{display:block;white-space:normal;line-height:1.3}.trc.pv{grid-column:1/-1;margin-right:52px;min-height:44px;box-sizing:border-box;display:grid}.trc.pv+.trx{grid-column:2;margin-top:-50px}.trc .av{display:none}.trc .n{font-size:12.5px}.trx{justify-self:end}.trt{top:auto;bottom:calc(100% + 2px)}.trfull h2{font-size:21px}.trfull{padding-left:12px;padding-right:12px}}';
  document.head.appendChild(css);
  const NS='http://www.w3.org/2000/svg', E=s=>typeof esc==='function'?esc(s):String(s==null?'':s);
  let REAL=false; // a chart of logged readings keeps real dates even while the plant is simulated
  const demo=()=>!REAL&&typeof PLMODE!=='undefined'&&PLMODE==='demo', MIN=()=>demo()?1:60000;
  const col=l=>l.target?'var(--c-target)':l.dim?'color-mix(in srgb,var(--c'+l.c+') 52%,var(--tr-bg,#fff))':'var(--c'+l.c+')';
  const dig=(v,u,span)=>u==='%'||u==='gpm'||u==='rpm'?0:Math.abs(v)>=1000?0:span!=null&&span<2?2:1;
  const val=(v,u,d)=>v==null||isNaN(v)?'--':(d==null?(+v).toFixed(dig(v,u)):(+v).toFixed(d)).replace(/^-(0(\.0+)?)$/,'$1')+(u==='°F'?'°':u==='%'?'%':u?' '+u:'');
  /* round tick values: about n of them */
  function ticks(lo,hi,n){let a,s;for(let k=n;k<n+5;k++){const r=(hi-lo)/k,p=Math.pow(10,Math.floor(Math.log10(r||1))),f=r/p;s=(f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*p;a=[];for(let v=Math.ceil(lo/s-1e-6)*s;v<=hi+s*1e-6;v+=s)a.push(+v.toFixed(6));if(a.length>2)break}return{a,s}}
  /* times on the clock: whole hours, or midnights on the longer ranges */
  function times(x0,x1,n){
    const M=MIN(),span=(x1-x0)/M,st=[5,10,15,30,60,120,180,240,360,720,1440,2880,4320,10080,20160,43200,86400,129600].find(s=>span/s<=n)||Math.ceil(span/n/1440)*1440,a=[];
    if(demo()){const b=Math.floor(x0/1440)*1440;for(let v=b;v<=x1;v+=st)if(v>=x0)a.push(v);return{a,st}}
    const d=new Date(x0);d.setHours(0,0,0,0);
    for(let i=0;i<400&&+d<=x1;i++){if(+d>=x0)a.push(+d);if(st>=1440)d.setDate(d.getDate()+st/1440);else d.setMinutes(d.getMinutes()+st)}
    return{a,st};
  }
  const tlab=(v,st)=>{if(typeof plTLab!=='function')return String(v);
    if(st<1440){let s;if(demo())s=plClock(v);else s=new Date(v).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});return s.replace(/:00(?=\s?[AP]M)/i,'')}
    if(demo()){const last=PLSIM?PLSIM.t:v;v=Date.now()+(Math.floor(v/1440)-Math.floor(last/1440))*864e5}
    return new Date(v).toLocaleDateString([],st<=1440&&(REAL||PLRANGE<=168)?{weekday:'short',day:'numeric'}:st>=43200?{month:'short'}:{month:'short',day:'numeric'})};
  const flab=v=>REAL?new Date(v).toLocaleString([],{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):typeof plTLab==='function'?plTLab(demo()?Math.round(v):v,1):String(v);
  /* thousands of readings: keep each pixel's lowest and highest, so a spike never disappears */
  function thin(p,W){if(p.length<W*1.6)return p;const n=Math.ceil(W*.7),x0=p[0][0],k=n/((p[p.length-1][0]-x0)||1),out=[];let b=-1,lo,hi;const put=()=>{if(b<0)return;if(lo===hi)out.push(lo);else if(lo[0]<hi[0])out.push(lo,hi);else out.push(hi,lo)};
    p.forEach(q=>{const c=Math.floor((q[0]-x0)*k);if(c!==b){put();b=c;lo=hi=q}else{if(q[1]<lo[1])lo=q;if(q[1]>hi[1])hi=q}});put();return out}
  function split(p,gap){const a=[];let s=[];p.forEach((q,i)=>{if(i&&q[0]-p[i-1][0]>gap){a.push(s);s=[]}s.push(q)});if(s.length)a.push(s);return a}
  const near=(p,x,step)=>{if(!p.length)return null;let a=0,b=p.length-1;while(b-a>1){const m=(a+b)>>1;if(p[m][0]<=x)a=m;else b=m}if(step)return p[b][0]<=x?p[b]:p[a];return Math.abs(p[a][0]-x)<=Math.abs(p[b][0]-x)?p[a]:p[b]};
  const key=l=>'<svg viewBox="0 0 18 8" aria-hidden="true"><path d="M1 4H17" stroke="'+col(l)+'" stroke-width="'+(l.target?2:3)+'" stroke-linecap="round"'+(l.target||l.calc?' stroke-dasharray="'+(l.target?'4 4':'1 4.5')+'"':'')+'/></svg>';
  const XI='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';

  const pn=o=>(o.lines.length>1?o.lines[0].n+', ':'')+(o.lines.length>1?o.prev.n.toLowerCase():o.prev.n);
  /* the readings above the chart: what it is now, its low, high and average */
  function legend(el,o,end){
    if(!el)return;const M=MIN(),full=el.closest('.trfull'),few=o.lines.length<=6;if(o.lines[0]&&o.lines[0].bin)o.prev=null;
    const h=o.lines.map(l=>{const p=l.pts||[],e=p[p.length-1],tg=l.tap?'button type="button"':'div',cl='trc'+(l.target?' sp':'')+(l.hidden||!p.length?' off':'');
      let b='--',s='';
      if(e){const old=end-e[0]>45*M;
        if(l.bin){const on=p.reduce((a,q,i)=>a+(i&&p[i-1][1]>=.5?Math.min(q[0]-p[i-1][0],60*M):0),0),tot=p.reduce((a,q,i)=>a+(i?Math.min(q[0]-p[i-1][0],60*M):0),0);b=e[1]>=.5?'On':'Off';s=tot?'on '+Math.round(100*on/tot)+'% of the time':''}
        else{b=val(e[1],l.u);if(!l.target){let lo=1e9,hi=-1e9,a=0;p.forEach(q=>{if(q[1]<lo)lo=q[1];if(q[1]>hi)hi=q[1];a+=q[1]});const u=l.u==='°F'||l.u==='%'?l.u:'';s=val(lo,u)===val(hi,u)?'steady':val(lo,u)+' to '+val(hi,u)+'|, average '+val(a/p.length,u)}}
        if(old)s='at '+flab(e[0])+(s?'. '+s:'')}
      else s='no readings';
      return '<'+tg+' class="'+cl+'"'+(l.tap?' onclick="'+E(l.tap)+'" aria-pressed="'+!l.hidden+'"':'')+(l.title?' title="'+E(l.title)+'"':'')+'>'+(o.bare&&!full?'':'<span class="n">'+key(l)+'<span>'+E(l.n)+'</span></span>')+'<b>'+b+'</b>'+(s&&!l.target&&(few||!p.length)?'<small>'+E(s).replace(/\|(.*)$/,'<span class="av">$1</span>')+'</small>':'')+'</'+tg+'>'}).join('')+
      (o.prev&&o.prev.pts.length>1?'<div class="trc sp pv"><span class="n"><svg viewBox="0 0 18 8" aria-hidden="true"><path d="M1 4H17" stroke="var(--c-past)" stroke-width="2.5" stroke-dasharray="5 3"/></svg><span>'+E(pn(o))+'</span></span></div>':'')+
      (full||o.noexpand?'':'<button type="button" class="trx" aria-label="Open this chart full screen" title="Full screen">'+XI+'</button>');
    el.classList.add('trl');el.classList.remove('pllegend');
    if(el._h!==h){el._h=h;el.innerHTML=h;const x=el.querySelector('.trx');if(x)x.onclick=()=>open(el)}
  }
  function draw(svg,o){
    if(!svg)return;REAL=!!o.real;svg.classList.add('tr');
    o.lines.forEach((l,i)=>{l.c=l.c||(i%5)+1;l.u=l.u==null?'°F':l.u;l.pts=(l.pts||[]).filter(p=>p[1]!=null&&!isNaN(p[1]))});
    if(!o.lines.some(l=>!l.target&&!l.bin)&&!o.lines.some(l=>l.bin))o.lines.forEach(l=>l.target=false);
    const box=svg.parentElement,show=o.lines.filter(l=>!l.hidden&&l.pts.length>1),all=show.flatMap(l=>[l.pts[0][0],l.pts[l.pts.length-1][0]]);
    const end=demo()?Math.max(0,...o.lines.map(l=>l.pts.length?l.pts[l.pts.length-1][0]:0)):Date.now();
    svg._o=o;if(o.legend){legend(o.legend,o,end);o.legend._svg=svg}
    const W=svg.clientWidth||600,H=svg.clientHeight||220;svg.setAttribute('viewBox','0 0 '+W+' '+H);
    let tip=box.querySelector(':scope>.trt');if(!tip){tip=document.createElement('div');tip.className='trt';box.appendChild(tip)}
    if(!all.length){svg._k='';svg._s=null;tip.style.display='none';svg.innerHTML='<text x="14" y="34" style="font-size:14px">'+E(o.empty||'No readings in this window yet.')+'</text>';return}
    const M=MIN(),x0=Math.min(...all),x1=Math.max(...all),prev=o.prev?o.prev.pts.filter(p=>p[0]>=x0&&p[0]<=x1).map(p=>show[0].u==='%'?[p[0],Math.max(0,Math.min(100,p[1]))]:p):[];
    // strips: one per unit, on/off strips short and last
    const G=[];show.forEach(l=>{const id=l.bin?'bin':l.u;let g=G.find(z=>z.id===id);if(!g)G.push(g={id,bin:!!l.bin,u:l.u,L:[]});g.L.push(l)});G.sort((a,b)=>a.bin-b.bin);
    const T=8,B=24,GAP=18,rest0=G.some(g=>!g.bin),nb=G.filter(g=>g.bin).length,bh=nb?Math.max(28,Math.min(44,(H-T-B)*(rest0?.16:1)))*Math.max(1,G.find(g=>g.bin).L.length*.8):0,rest=G.length-nb,ih=H-T-B-GAP*(G.length-1)-bh;let y=T;
    let wl=0;
    G.forEach((g,gi)=>{g.h=g.bin?bh:ih/rest;g.y=g.bin&&!rest?T+(H-T-B-bh)/2:y;y+=g.h+GAP;if(g.bin){g.lo=0;g.hi=1;wl=Math.max(wl,24);return}
      let lo=1e9,hi=-1e9;g.L.forEach(l=>l.pts.forEach(p=>{if(p[1]<lo)lo=p[1];if(p[1]>hi)hi=p[1]}));if(!gi){prev.forEach(p=>{if(p[1]<lo)lo=p[1];if(p[1]>hi)hi=p[1]});if(o.limit){lo=Math.min(lo,o.limit.v-2);hi=Math.max(hi,o.limit.v+2)}}
      const mr=g.u==='°F'?3:g.u==='%'?30:Math.max(.5,Math.abs(hi)*.04);if(hi-lo<mr){const m=(hi+lo)/2;lo=m-mr/2;hi=m+mr/2}
      if(g.u==='%'&&lo>=-1&&hi<=101&&(hi-lo>35||o.pct)){lo=0;hi=100}else{const p=(hi-lo)*.1;lo=lo>=0&&lo-p<0?0:lo-p;hi+=p}
      g.lo=lo;g.hi=hi;const tk=ticks(lo,hi,Math.max(2,Math.min(5,Math.round(g.h/44))));g.t=tk.a;g.d=tk.s<.1?2:tk.s<1?1:tk.s%1?1:0;wl=Math.max(wl,...g.t.map(v=>(v.toFixed(g.d)+(g.u==='°F'?'°':g.u==='%'?'%':'')).length*6.7))});
    const L=Math.ceil(wl)+10,R=12,X=v=>L+(W-L-R)*(v-x0)/((x1-x0)||1),fx=n=>n.toFixed(1);
    G.forEach(g=>g.Y=v=>g.y+g.h*(1-(v-g.lo)/((g.hi-g.lo)||1)));
    const k=show.map(l=>l.k).join()+'|'+Math.round((x1-x0)/M/30)+'|'+W+(demo()?'d':'l'),fresh=k!==svg._k&&!svg._s;svg._k=k;
    const tx=times(x0,x1,Math.max(2,Math.floor((W-L-R)/(W<520?78:104)))),yb=H-B,uid=svg.id||(svg.id='tr'+Math.random().toString(36).slice(2,8));
    let s='<defs>';show.forEach((l,i)=>{if(!l.target)s+='<linearGradient id="'+uid+'g'+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:'+col(l)+'" stop-opacity=".26"/><stop offset="1" style="stop-color:'+col(l)+'" stop-opacity="0"/></linearGradient>'});s+='</defs>';
    tx.a.forEach(v=>{const x=X(v),mid=tx.st>=1440||(demo()?v%1440===0:new Date(v).getHours()===0&&new Date(v).getMinutes()===0);s+='<line x1="'+fx(x)+'" x2="'+fx(x)+'" y1="'+T+'" y2="'+yb+'" stroke="var(--c-grid)"'+(mid?'':' stroke-dasharray="2 5"')+'/>';
      const t=tlab(v,tx.st),w=t.length*3.3;if(x-w>L-12||x-L<1)s+='<text x="'+fx(Math.max(L,Math.min(W-w-2,Math.max(w+2,x))))+'" y="'+(H-6)+'" text-anchor="middle">'+E(t)+'</text>'});
    G.forEach((g,gi)=>{const Y=g.Y;
      if(!gi&&o.band&&!g.bin){const a=Math.max(g.lo,o.band[0]),b=Math.min(g.hi,o.band[1]);if(b>a)s+='<rect x="'+L+'" width="'+(W-L-R)+'" y="'+fx(Y(b))+'" height="'+fx(Y(a)-Y(b))+'" rx="4" fill="var(--ok-bg)"/>'}
      if(g.bin){const n=g.L.length,lh=g.h/n;g.L.forEach((l,i)=>{const t=g.y+i*lh+2,h=Math.max(10,lh-6);l._y=t+h/2;
          s+='<rect x="'+L+'" y="'+fx(t)+'" width="'+(W-L-R)+'" height="'+fx(h)+'" rx="5" fill="var(--c-grid)" opacity=".7"/><text class="nm" x="'+(L-6)+'" y="'+fx(t+h/2+4)+'" text-anchor="end">On</text>';
          const gap=l.gap||o.gap||65*M;let a=null;l.pts.forEach((p,j)=>{const q=l.pts[j+1],on=p[1]>=.5,brk=!q||q[0]-p[0]>gap;if(on&&a==null)a=p[0];if(a!=null&&(!on||brk)){const e=on?p[0]:p[0];s+='<rect x="'+fx(X(a))+'" y="'+fx(t)+'" width="'+fx(Math.max(1.5,X(e)-X(a)))+'" height="'+fx(h)+'" rx="5" fill="'+col(l)+'" opacity=".82"/>';a=null}})});return}
      g.t.forEach(v=>{s+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+fx(Y(v))+'" y2="'+fx(Y(v))+'" stroke="var(--c-grid)"/><text x="'+(L-7)+'" y="'+fx(Y(v)+4)+'" text-anchor="end">'+v.toFixed(g.d)+(g.u==='°F'?'°':g.u==='%'?'%':'')+'</text>'});
      if(g.u&&g.u!=='°F'&&g.u!=='%')s+='<text class="nm" x="'+(L+6)+'" y="'+fx(g.y+11)+'">'+E(g.u)+'</text>';
      if(!gi&&prev.length>1)s+=split(thin(prev,W),o.gap||65*M).map(q=>q.length>1?'<polyline fill="none" stroke="var(--c-past)" stroke-width="2" stroke-dasharray="6 4" points="'+q.map(p=>fx(X(p[0]))+','+fx(Y(p[1]))).join(' ')+'"/>':'').join('');
      if(!gi&&o.limit)s+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+fx(Y(o.limit.v))+'" y2="'+fx(Y(o.limit.v))+'" stroke="var(--late)" stroke-width="1.5" stroke-dasharray="3 4"/><text class="nm" x="'+(W-R)+'" y="'+fx(Y(o.limit.v)-6)+'" text-anchor="end" style="fill:var(--late)">'+E(o.limit.n)+'</text>';
      const meas=g.L.filter(l=>!l.target).length;
      g.L.slice().sort((a,b)=>(a.target?1:0)-(b.target?1:0)).forEach(l=>{const i=show.indexOf(l),c=col(l),gap=l.gap||o.gap||65*M;
        split(thin(l.pts,W),gap).forEach(q=>{
          if(q.length<2){s+='<circle r="2.5" fill="'+c+'" cx="'+fx(X(q[0][0]))+'" cy="'+fx(Y(q[0][1]))+'"/>';return}
          const P=[];q.forEach((p,j)=>{if((l.step||l.target)&&j)P.push(fx(X(p[0]))+','+fx(Y(q[j-1][1])));P.push(fx(X(p[0]))+','+fx(Y(p[1])))});const pp=P.join(' ');
          if(!l.target&&(meas===1||l===g.L[0]&&meas<=3))s+='<polygon class="'+(fresh?'area':'')+'" points="'+fx(X(q[0][0]))+','+fx(g.y+g.h)+' '+pp+' '+fx(X(q[q.length-1][0]))+','+fx(g.y+g.h)+'" fill="url(#'+uid+'g'+i+')"/>';
          s+='<polyline fill="none" stroke="'+c+'" stroke-width="'+(l.target?1.6:2)+'" stroke-linejoin="round" stroke-linecap="round" points="'+pp+'"'+(l.target?' stroke-dasharray="5 5"':l.calc?' stroke-dasharray="1 5"':fresh?' class="draw" pathLength="1"':'')+'/>'});
        if(!l.target){const e=l.pts[l.pts.length-1];s+='<circle cx="'+fx(X(e[0]))+'" cy="'+fx(Y(e[1]))+'" r="4" fill="'+c+'" stroke="var(--tr-bg,#fff)" stroke-width="2"/>'}})});
    s+='<g class="xh" style="display:none"><line y1="'+T+'" y2="'+yb+'" stroke="var(--mid)" stroke-width="1"/>'+show.map(l=>'<circle r="4.5" fill="'+col(l)+'" stroke="var(--tr-bg,#fff)" stroke-width="2"/>').join('')+'</g>';
    svg.innerHTML=s;svg.setAttribute('role','img');svg.setAttribute('tabindex','0');
    svg.setAttribute('aria-label',show.map(l=>{const v=l.pts.map(p=>p[1]);return l.bin?l.n+' now '+(v[v.length-1]>=.5?'on':'off'):l.n+' now '+val(v[v.length-1],l.u)+', low '+val(v.reduce((a,b)=>Math.min(a,b)),l.u)+', high '+val(v.reduce((a,b)=>Math.max(a,b)),l.u)}).join('. ')+'. Arrow keys read each time.');
    svg._s={show,G,X,L,R,W,x0,x1,prev,o,tip,M};
    if(!svg._w){svg._w=1;const at=e=>e.clientX-svg.getBoundingClientRect().left;
      svg.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'||svg._t)read(svg,at(e))});svg.addEventListener('pointerdown',e=>{svg._t=1;clearTimeout(svg._h);read(svg,at(e))});
      const off=()=>{svg._t=0;svg._h=setTimeout(()=>read(svg,null),1800)};svg.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')off();else svg._t=0});svg.addEventListener('pointercancel',off);svg.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')read(svg,null)});svg.addEventListener('blur',()=>read(svg,null));
      svg.addEventListener('keydown',e=>{const S=svg._s;if(!S)return;const d=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;if(!d)return;e.preventDefault();e.stopPropagation();const b=svg._x==null?(d<0?S.W-S.R:S.L):svg._x;read(svg,Math.max(S.L,Math.min(S.W-S.R,b+d*Math.max(4,(S.W-S.L)/60))))});
      if(window.ResizeObserver){let w=W;new ResizeObserver(()=>{const n=svg.clientWidth;if(n&&Math.abs(n-w)>2&&svg._o){w=n;draw(svg,svg._o)}}).observe(svg)}}
    if(svg._x!=null)read(svg,svg._x);
  }
  /* the value and time under the finger, mouse or arrow keys */
  function read(svg,px){
    const S=svg._s,g=svg.querySelector('.xh');svg._x=px;if(!S||!g)return;REAL=!!S.o.real;if(px==null){g.style.display='none';S.tip.style.display='none';return}
    const xv=S.x0+(S.x1-S.x0)*Math.max(0,Math.min(1,(px-S.L)/((S.W-S.L-S.R)||1))),main=S.show.find(l=>!l.target&&!l.bin)||S.show[0],a=near(main.pts,xv,main.step);if(!a)return;
    const t=main.step?xv:a[0],x=S.X(t),ds=g.querySelectorAll('circle'),ln=g.querySelector('line');g.style.display='';ln.setAttribute('x1',x);ln.setAttribute('x2',x);
    let h='<div class="t">'+E(flab(t))+'</div>';
    S.show.forEach((l,i)=>{const q=near(l.pts,t,l.step||l.target||l.bin),far=!q||Math.abs(q[0]-t)>75*S.M,G=S.G.find(z=>z.L.includes(l));
      if(far){ds[i].style.display='none';h+='<div class="r"><i style="background:'+col(l)+'"></i><span>'+E(l.n)+'</span><b>--</b></div>';return}
      ds[i].style.display='';ds[i].setAttribute('cx',x);ds[i].setAttribute('cy',l.bin?l._y:G.Y(q[1]));h+='<div class="r"><i style="background:'+col(l)+'"></i><span>'+E(l.n)+'</span><b>'+(l.bin?q[1]>=.5?'On':'Off':val(q[1],l.u))+'</b></div>'});
    const p=S.prev.length>1?near(S.prev,t):null;if(p&&Math.abs(p[0]-t)<75*S.M)h+='<div class="r"><i style="background:var(--c-past)"></i><span>'+E(pn(S.o))+'</span><b>'+val(p[1],main.u)+'</b></div>';
    S.tip.innerHTML=h;S.tip.style.display='block';const w=S.tip.offsetWidth;S.tip.style.left=(x+14+w<S.W?x+14:Math.max(4,x-14-w))+'px';
  }
  /* full screen, for a meeting or a small phone */
  function open(leg){
    const src=leg._svg,o=src&&src._o;if(!o)return;const d=document.createElement('div');d.className='trfull';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-label',o.title||'Trend');
    d.innerHTML='<div class="h"><h2></h2><button type="button">Close</button></div>'+(src.closest('.panel')&&src.closest('.panel').querySelector('.plrange')?'<div class="rg"></div>':'')+'<div class="lg"></div><div class="plchart"><svg></svg></div>';
    d.querySelector('h2').textContent=o.title||'Trend';document.body.appendChild(d);const was=document.activeElement,svg=d.querySelector('svg'),lg=d.querySelector('.lg');
    const rg=d.querySelector('.rg');let seen=null;
    if(rg){const p=src.closest('.panel').querySelector('.plrange');rg.appendChild(p.cloneNode(true))}
    const re=()=>{if(!src.isConnected){shut();return}if(src._o===seen)return;seen=src._o;draw(svg,Object.assign({},seen,{legend:lg,lines:seen.lines.map(l=>Object.assign({},l,{tap:null}))}))};
    const iv=setInterval(re,300),esc2=e=>{if(e.key==='Escape'){e.stopPropagation();shut()}};function shut(){clearInterval(iv);document.removeEventListener('keydown',esc2,true);d.remove();if(was&&was.focus)was.focus()}
    d.querySelector('.h button').onclick=shut;document.addEventListener('keydown',esc2,true);re();d.querySelector('.h button').focus();
  }
  return{draw,val};
})();
/* lines for TR from the older lists: [[key,name,{c,u,target,bin}]] and the rows plTrendData gives */
function trLines(S,series){return S.map(([k,n,x])=>Object.assign({k,n,pts:series[k]||[]},x||{}))}
function trPrev(TD){return TD.prev&&TD.prev.length>1?{pts:TD.prev,n:TD.prevName}:null}
/* the BAS's own units, as the charts write them */
function trUnit(u){u=String(u||'').trim();return /deg.*f|°\s*f|fahr/i.test(u)?'°F':/%|percent/i.test(u)?'%':/no.?units|binary|^-$/i.test(u)?'':u}
