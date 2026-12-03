/* Startup animation: the club flyover fused with the crest reveal.
   - The club's Google Aerial View flyover plays full screen behind everything
     (from /api/public/flyover; Course IQ holds the Google key). Until the video
     can play, or if it can't, a navy blueprint grid stands in.
   - A gold building-systems HUD frames the shot: corner brackets close in, a
     scan line sweeps the screen, then live readings rise in along the bottom
     (outside air, chiller, air handlers running, alarms) when you're signed in.
   - The crest ring draws, the crest lands with a shine, the wordmark types in.
   - It ends by flying forward through the crest into the app.
   Plays once per browser session (tap to skip). Tap the header crest to replay.
   Reduced motion gets a short fade. Data saver skips the video. */
(function(){
  var css=
  '#ciqSplash{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;flex-direction:column;'+
    'background:#081429;color:#fff;overflow:hidden;cursor:pointer;transition:opacity .8s ease,transform .9s cubic-bezier(.6,0,.4,1),filter .8s ease}'+
  '#ciqSplash.out{opacity:0;transform:scale(1.16);filter:blur(8px);pointer-events:none}'+
  /* backdrop: blueprint grid, video, shade */
  '#ciqSplash .sp-bp{position:absolute;inset:-2px;background:radial-gradient(120% 90% at 50% 42%,#21457a 0%,#14294a 46%,#081429 100%)}'+
  '#ciqSplash .sp-grid{position:absolute;inset:0;opacity:0;animation:spFade 1.2s .1s ease forwards;'+
    'background:linear-gradient(rgba(220,194,124,.07) 1px,transparent 1px) 0 0/44px 44px,linear-gradient(90deg,rgba(220,194,124,.07) 1px,transparent 1px) 0 0/44px 44px;'+
    '-webkit-mask:radial-gradient(ellipse at 50% 45%,#000 20%,transparent 75%);mask:radial-gradient(ellipse at 50% 45%,#000 20%,transparent 75%)}'+
  '#ciqSplash video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transform:scale(1.12);transition:opacity 1.4s ease,transform 7s cubic-bezier(.2,.6,.3,1)}'+
  '#ciqSplash video.on{opacity:1;transform:scale(1)}'+
  '#ciqSplash .sp-shade{position:absolute;inset:0;background:radial-gradient(70% 60% at 50% 44%,rgba(8,20,41,.78) 0%,rgba(8,20,41,.35) 55%,rgba(8,20,41,.7) 100%),linear-gradient(180deg,rgba(8,20,41,.55),transparent 30%,transparent 62%,rgba(8,20,41,.9))}'+
  '#ciqSplash .sp-rays{position:absolute;left:50%;top:42%;width:1400px;height:1400px;margin:-700px 0 0 -700px;opacity:0;'+
    'background:repeating-conic-gradient(from 0deg,rgba(220,194,124,.07) 0 4deg,transparent 4deg 15deg);'+
    '-webkit-mask:radial-gradient(circle,#000 0,transparent 62%);mask:radial-gradient(circle,#000 0,transparent 62%);animation:spRays 9s linear infinite,spFade 1.2s .5s ease forwards}'+
  '#ciqSplash.vid .sp-rays{animation:spRays 9s linear infinite,spHalf 1.2s .5s ease forwards}'+
  /* HUD */
  '#ciqSplash .sp-hud{position:absolute;inset:0;pointer-events:none}'+
  '#ciqSplash .sp-br{position:absolute;width:44px;height:44px;border:2px solid #DCC27C;opacity:0;animation:spBr .9s .15s cubic-bezier(.2,.9,.3,1) forwards}'+
  '#ciqSplash .sp-br.tl{top:9%;left:7%;border-right:0;border-bottom:0;--fx:-60px;--fy:-60px}'+
  '#ciqSplash .sp-br.tr{top:9%;right:7%;border-left:0;border-bottom:0;--fx:60px;--fy:-60px}'+
  '#ciqSplash .sp-br.bl{bottom:16%;left:7%;border-right:0;border-top:0;--fx:-60px;--fy:60px}'+
  '#ciqSplash .sp-br.brr{bottom:16%;right:7%;border-left:0;border-top:0;--fx:60px;--fy:60px}'+
  '#ciqSplash .sp-scan{position:absolute;left:0;right:0;height:120px;top:-120px;opacity:.8;'+
    'background:linear-gradient(180deg,transparent,rgba(220,194,124,.10) 70%,rgba(255,226,150,.65) 98%,transparent);animation:spScan 1.6s .3s cubic-bezier(.5,0,.5,1) forwards}'+
  '#ciqSplash .sp-tag{position:absolute;top:calc(9% + 10px);left:calc(7% + 56px);font:700 10.5px Figtree,system-ui,sans-serif;letter-spacing:.32em;color:#DCC27C;text-transform:uppercase;opacity:0;animation:spFade .6s .7s forwards}'+
  '#ciqSplash .sp-tag i{display:inline-block;width:7px;height:7px;border-radius:50%;background:#4ee08f;margin-right:8px;vertical-align:1px;animation:spBlink 1.2s steps(2) infinite}'+
  '#ciqSplash .sp-coord{position:absolute;top:calc(9% + 10px);right:calc(7% + 56px);font:600 10.5px ui-monospace,Menlo,Consolas,monospace;color:#a9bdd6;opacity:0;animation:spFade .6s .9s forwards;text-align:right;line-height:1.5}'+
  /* crest */
  '#ciqSplash .sp-stage{position:relative;width:240px;height:240px;display:flex;align-items:center;justify-content:center}'+
  '#ciqSplash .sp-ring{position:absolute;inset:0;width:100%;height:100%;overflow:visible}'+
  '#ciqSplash .sp-ring circle{fill:none;stroke-linecap:round}'+
  '#ciqSplash .sp-r1{stroke:#DCC27C;stroke-width:1.6;stroke-dasharray:691;stroke-dashoffset:691;animation:spDraw 1.1s .25s cubic-bezier(.6,0,.2,1) forwards}'+
  '#ciqSplash .sp-r2{stroke:#B8963E;stroke-width:1;stroke-dasharray:4 7;transform-origin:120px 120px;opacity:0;animation:spSpin 14s linear infinite,spFade .8s .6s forwards}'+
  '#ciqSplash .sp-ticks line{stroke:#DCC27C;stroke-width:2;stroke-linecap:round;opacity:0;animation:spTick .4s ease forwards}'+
  '#ciqSplash .sp-glow{position:absolute;width:210px;height:210px;border-radius:50%;background:radial-gradient(circle,rgba(220,194,124,.45),rgba(220,194,124,0) 65%);opacity:0;animation:spGlow 2.2s .8s ease-in-out forwards}'+
  '#ciqSplash .sp-crest{position:relative;height:168px;width:auto;aspect-ratio:240/382;opacity:0;transform:translateY(18px) scale(.62);filter:blur(10px) drop-shadow(0 10px 18px rgba(0,0,0,.45));'+
    'animation:spCrest 1.05s .6s cubic-bezier(.2,1.3,.35,1) forwards}'+
  '#ciqSplash .sp-crest img{display:block;width:100%;height:100%}'+
  '#ciqSplash .sp-shine{position:absolute;inset:0;-webkit-mask:url(/crest.png) center/contain no-repeat;mask:url(/crest.png) center/contain no-repeat;'+
    'background:linear-gradient(105deg,transparent 38%,rgba(255,255,255,.85) 50%,transparent 62%) no-repeat;background-size:260% 100%;background-position:130% 0;animation:spShine 1s 1.6s ease-in-out forwards}'+
  '#ciqSplash .sp-word{position:relative;margin-top:24px;font-family:"Libre Caslon Text",Georgia,serif;font-size:40px;letter-spacing:.5px;white-space:nowrap;line-height:1;text-shadow:0 4px 22px rgba(0,0,0,.55)}'+
  '#ciqSplash .sp-word span{display:inline-block;opacity:0;transform:translateY(14px);animation:spUp .55s cubic-bezier(.2,.9,.3,1) forwards}'+
  '#ciqSplash .sp-word em{font-style:italic;color:#DCC27C;font-weight:700}'+
  '#ciqSplash .sp-rule{position:relative;height:1.5px;width:0;margin:16px auto 12px;background:linear-gradient(90deg,transparent,#DCC27C,transparent);animation:spRule .8s 1.9s ease forwards}'+
  '#ciqSplash .sp-sub{position:relative;font-family:Figtree,system-ui,sans-serif;font-size:11.5px;font-weight:700;color:#c9d6e8;text-transform:uppercase;letter-spacing:.7em;opacity:0;animation:spSub .9s 2.05s ease forwards;text-align:center;padding:0 16px;text-shadow:0 2px 10px rgba(0,0,0,.6)}'+
  /* live readings */
  '#ciqSplash .sp-chips{position:absolute;left:0;right:0;bottom:calc(8% + env(safe-area-inset-bottom,0px));display:flex;justify-content:center;flex-wrap:wrap;gap:10px;padding:0 14px}'+
  '#ciqSplash .sp-chip{display:flex;align-items:center;gap:9px;padding:8px 14px 8px 10px;border-radius:14px;background:rgba(8,20,41,.62);border:1px solid rgba(220,194,124,.35);'+
    'backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);opacity:0;transform:translateY(16px);animation:spUp .6s cubic-bezier(.2,.9,.3,1) forwards;font-family:Figtree,system-ui,sans-serif}'+
  '#ciqSplash .sp-chip svg{width:22px;height:22px;flex:none}'+
  '#ciqSplash .sp-chip b{display:block;font-size:16px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums}'+
  '#ciqSplash .sp-chip span{display:block;font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#a9bdd6}'+
  '#ciqSplash .sp-chip.ok b{color:#7CFF8E}#ciqSplash .sp-chip.bad b{color:#ff9d8f}#ciqSplash .sp-chip.gold b{color:#ffd77a}'+
  '#ciqSplash .sp-spin{animation:spSpin 1s linear infinite;transform-origin:12px 12px}'+
  '#ciqSplash .sp-skip{position:absolute;bottom:calc(14px + env(safe-area-inset-bottom,0px));font:600 11.5px Figtree,system-ui,sans-serif;color:#7d93b2;opacity:0;animation:spFade .6s 1.4s forwards}'+
  '#ciqSplash .sp-credit{position:absolute;right:12px;bottom:calc(14px + env(safe-area-inset-bottom,0px));font:600 10px Figtree,system-ui,sans-serif;color:rgba(255,255,255,.55)}'+
  /* exit: fly forward through the crest */
  '#ciqSplash.out .sp-stage{transform:scale(2.4);opacity:0;transition:transform .9s cubic-bezier(.6,0,.4,1),opacity .6s}'+
  '#ciqSplash.out .sp-chips,#ciqSplash.out .sp-word,#ciqSplash.out .sp-sub,#ciqSplash.out .sp-rule{opacity:0!important;transition:opacity .35s}'+
  '@keyframes spDraw{to{stroke-dashoffset:0}}@keyframes spSpin{to{transform:rotate(360deg)}}@keyframes spRays{to{transform:rotate(360deg)}}'+
  '@keyframes spFade{to{opacity:1}}@keyframes spHalf{to{opacity:.45}}@keyframes spTick{from{opacity:0}to{opacity:.85}}@keyframes spBlink{50%{opacity:.2}}'+
  '@keyframes spBr{from{opacity:0;transform:translate(var(--fx),var(--fy))}to{opacity:.9;transform:none}}'+
  '@keyframes spScan{0%{top:-120px}100%{top:100%}}'+
  '@keyframes spGlow{0%{opacity:0;transform:scale(.6)}45%{opacity:1;transform:scale(1.08)}100%{opacity:.55;transform:scale(1)}}'+
  '@keyframes spCrest{60%{filter:blur(0) drop-shadow(0 10px 18px rgba(0,0,0,.45))}to{opacity:1;transform:none;filter:blur(0) drop-shadow(0 10px 18px rgba(0,0,0,.45))}}'+
  '@keyframes spShine{to{background-position:-30% 0}}@keyframes spUp{to{opacity:1;transform:none}}'+
  '@keyframes spRule{to{width:220px}}@keyframes spSub{to{opacity:1;letter-spacing:.28em}}'+
  '@media(max-width:420px){#ciqSplash .sp-word{font-size:34px}#ciqSplash .sp-coord{display:none}#ciqSplash .sp-chip{padding:7px 11px 7px 8px}#ciqSplash .sp-chip b{font-size:14px}}'+
  '@media(prefers-reduced-motion:reduce){#ciqSplash *{animation-duration:.01s!important;animation-delay:0s!important;transition:none!important}}';

  var ICON={
    oa:'<svg viewBox="0 0 24 24" fill="none" stroke="#DCC27C" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v10.5"/><circle cx="12" cy="17" r="3.5"/><path d="M15 6h3M15 9h2"/></svg>',
    ch:'<svg viewBox="0 0 24 24" fill="none" stroke="#9fd3ff" stroke-width="1.8" stroke-linecap="round"><path d="M12 2v20M4 6l16 12M20 6L4 18"/></svg>',
    fan:'<svg viewBox="0 0 24 24"><g class="sp-spin" fill="#9fd3ff">'+[0,120,240].map(function(r){return '<path d="M12 12 L9.5 4 Q12 2 14.5 4Z" transform="rotate('+r+' 12 12)"/>'}).join('')+'</g><circle cx="12" cy="12" r="2" fill="#fff"/></svg>',
    al:'<svg viewBox="0 0 24 24" fill="none" stroke="#ffd77a" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3L2.5 20h19z"/><path d="M12 10v4M12 17v.5"/></svg>',
    ok:'<svg viewBox="0 0 24 24" fill="none" stroke="#7CFF8E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/></svg>'
  };

  function build(){
    var st=document.getElementById('ciqSplashCss');
    if(!st){st=document.createElement('style');st.id='ciqSplashCss';st.textContent=css;document.head.appendChild(st)}
    var ticks='';for(var i=0;i<24;i++){var a=i*15*Math.PI/180,r1=i%2?108:104,r2=116;
      ticks+='<line x1="'+(120+r1*Math.sin(a)).toFixed(1)+'" y1="'+(120-r1*Math.cos(a)).toFixed(1)+'" x2="'+(120+r2*Math.sin(a)).toFixed(1)+'" y2="'+(120-r2*Math.cos(a)).toFixed(1)+'" style="animation-delay:'+(.4+i*.03).toFixed(2)+'s"/>'}
    var word='Clubhouse'.split('').map(function(c,i){return '<span style="animation-delay:'+(1.2+i*.045).toFixed(2)+'s">'+c+'</span>'}).join('')+
      '<span style="animation-delay:1.65s">&nbsp;</span><span style="animation-delay:1.7s"><em>IQ</em></span>';
    var d=document.createElement('div');d.id='ciqSplash';d.setAttribute('role','presentation');d.setAttribute('aria-hidden','true');
    d.innerHTML='<div class="sp-bp"></div><video muted playsinline preload="auto"></video><div class="sp-shade"></div><div class="sp-grid"></div><div class="sp-rays"></div>'+
      '<div class="sp-hud"><div class="sp-scan"></div><i class="sp-br tl"></i><i class="sp-br tr"></i><i class="sp-br bl"></i><i class="sp-br brr"></i>'+
        '<div class="sp-tag"><i></i>Building systems online</div><div class="sp-coord">34.7750° N  92.3215° W<br>4200 Country Club Blvd</div></div>'+
      '<div class="sp-stage"><div class="sp-glow"></div>'+
      '<svg class="sp-ring" viewBox="0 0 240 240"><circle class="sp-r1" cx="120" cy="120" r="110" transform="rotate(-90 120 120)"/><circle class="sp-r2" cx="120" cy="120" r="98"/><g class="sp-ticks">'+ticks+'</g></svg>'+
      '<div class="sp-crest"><img src="/crest.png" alt=""><div class="sp-shine"></div></div></div>'+
      '<div class="sp-word">'+word+'</div><div class="sp-rule"></div><div class="sp-sub">Country Club of Little Rock · Est. 1902</div>'+
      '<div class="sp-chips"></div><div class="sp-skip">Tap to continue</div><div class="sp-credit"></div>';
    return d;
  }

  /* The flyover. Data saver and reduced motion skip it. */
  function flyover(d,reduce){
    var c=navigator.connection||{};
    if(reduce||c.saveData||/(^|-)2g$/.test(c.effectiveType||''))return;
    var o=window.innerHeight>window.innerWidth*1.1?'portrait':'landscape';
    fetch('/api/public/flyover?o='+o).then(function(r){return r.json()}).then(function(j){
      if(!j||!j.url||!d.isConnected)return;
      var v=d.querySelector('video');
      v.addEventListener('playing',function(){v.classList.add('on');d.classList.add('vid');d.querySelector('.sp-credit').textContent=j.credit||'Imagery © Google'},{once:true});
      v.src=j.url;
      // Start a few seconds in, where the camera is already over the clubhouse.
      v.addEventListener('loadedmetadata',function(){try{if(v.duration>12)v.currentTime=3}catch(e){}},{once:true});
      var p=v.play();if(p&&p.catch)p.catch(function(){});
    }).catch(function(){});
  }

  /* Live readings along the bottom when signed in. Falls back to what the
     app watches, so the row is never empty. */
  function chips(d){
    var box=d.querySelector('.sp-chips'),base=2.25;
    function put(list){
      if(!d.isConnected)return;
      box.innerHTML=list.map(function(c,i){return '<div class="sp-chip '+(c.cls||'')+'" style="animation-delay:'+(base+i*.12).toFixed(2)+'s">'+ICON[c.ic]+'<div><b>'+c.v+'</b><span>'+c.l+'</span></div></div>'}).join('');
    }
    var fallback=[{ic:'ch',v:'Plant',l:'Chiller · tower · boilers'},{ic:'fan',v:'Air side',l:'AHUs · fan coils · zones'},{ic:'ok',v:'Life safety',l:'Monthly walk'}];
    var tok=null;try{tok=localStorage.getItem('ciq_token')}catch(e){}
    if(!tok){put(fallback);return}
    var done=false,t=setTimeout(function(){if(!done){done=true;put(fallback)}},1900);
    fetch('/api/plant',{headers:{Authorization:'Bearer '+tok}}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(P){
      if(done)return;done=true;clearTimeout(t);
      if(!P||!P.live){put(fallback);return}
      var v={};(P.points||[]).forEach(function(p){v[p.key]=p.value});
      var run=v.comp_running===1||(v.fla_pct!=null&&v.fla_pct>10);
      var ah=P.ahus||[],on=ah.filter(function(a){var x=a.values||{};return typeof ahuOn==='function'?ahuOn(x):(x.fan_status!=null?x.fan_status>=1:x.fan_cmd>=1)}).length;
      var al=(P.alarms||[]).length,list=[];
      if(v.oa_db!=null)list.push({ic:'oa',v:Math.round(v.oa_db)+'°F',l:'Outside',cls:'gold'});
      list.push({ic:'ch',v:run?'Running':(v.phx_on===1?'Free cooling':'Off'),l:'Chiller',cls:run?'ok':''});
      if(ah.length)list.push({ic:'fan',v:on+' of '+ah.length,l:'Air handlers on',cls:on?'ok':''});
      list.push(al?{ic:'al',v:String(al),l:al===1?'Alarm open':'Alarms open',cls:'bad'}:{ic:'ok',v:'Clear',l:'Plant alarms',cls:'ok'});
      put(list);
    }).catch(function(){if(!done){done=true;clearTimeout(t);put(fallback)}});
  }

  function play(force){
    var seen=false;try{seen=sessionStorage.getItem('ciq_splash')==='1'}catch(e){}
    if(seen&&!force)return;
    try{sessionStorage.setItem('ciq_splash','1')}catch(e){}
    var old=document.getElementById('ciqSplash');if(old)old.remove();
    var d=build(),done=false,reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
    function end(){if(done)return;done=true;d.classList.add('out');setTimeout(function(){var v=d.querySelector('video');if(v){v.pause();v.removeAttribute('src');v.load()}d.remove()},950)}
    d.addEventListener('click',end);
    (document.body||document.documentElement).appendChild(d);
    flyover(d,reduce);chips(d);
    setTimeout(end,reduce?800:4600);
  }
  window.ciqSplash=play;
  play(false);
  document.addEventListener('DOMContentLoaded',function(){
    var b=document.querySelector('header .brand img');
    if(b){b.style.cursor='pointer';b.title='Replay intro';b.addEventListener('click',function(){play(true)})}
  });
})();
