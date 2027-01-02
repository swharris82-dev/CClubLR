/* Clubhouse IQ live video diagnosis.
   The phone's camera and microphone stream straight to Gemini Live over a
   WebSocket. The server only hands out a short single-use pass and the
   instructions for the call (built from the equipment record). The AI talks
   back out loud, with captions, and the call can be saved to history.

   The picture (1/2/2027). Gemini Live takes at most one still a second and is
   happiest near 768 x 768, so sending more only slows the call. What counts is
   spending those pixels on the part the tech is pointing at:
     - the camera runs at 1080p and the AI gets exactly what the window on the
       screen shows, not the strips the phone was cropping off
     - of about four looks a second, the sharpest one goes
     - a weak signal gets a smaller picture instead of a late voice
     - Close-up takes one full size photo, has it read on the server, and hands
       the reading to the call. That is the way to read plates and fault codes. */
(function(){
  const L = { ws:null, stream:null, el:null, ac:null, outAc:null, node:null, src:null, frameT:null, tickT:null,
              pass:null, handle:null, ready:false, ended:true, muted:false, facing:'environment', torch:false,
              lines:[], cur:{tech:null, ai:null}, playAt:0, playing:[], started:0, retries:0, wake:null, apt:null,
              zoom:1, zMax:1, zNative:false, level:0, good:0, plain:false, shots:[], snapping:false, sMax:0, soft:0 };

  const ICON = {
    mic:'<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/></svg>',
    micOff:'<svg viewBox="0 0 24 24"><path d="M15 9.500V6a3 3 0 0 0-5.800-1M9 9v2a3 3 0 0 0 4.700 2.500M5.500 11.500a6.500 6.500 0 0 0 10.300 5.300M18.500 11.500c0 .900-.200 1.800-.500 2.600M12 18v3M4 4l16 16"/></svg>',
    flip:'<svg viewBox="0 0 24 24"><path d="M4 9a8 8 0 0 1 14-3l2 2.500M20 4v4.500h-4.500M20 15a8 8 0 0 1-14 3l-2-2.500M4 20v-4.500h4.500"/></svg>',
    torch:'<svg viewBox="0 0 24 24"><path d="M8 3h8v3l-2 3v11a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V9L8 6zM8 6h8M12 12v2.500"/></svg>',
    shot:'<svg viewBox="0 0 24 24"><path d="M4 8.500V6a2 2 0 0 1 2-2h2.500M15.500 4H18a2 2 0 0 1 2 2v2.500M20 15.500V18a2 2 0 0 1-2 2h-2.500M8.500 20H6a2 2 0 0 1-2-2v-2.500"/><path d="M8 10h8M8 14h5"/></svg>',
    end:'<svg viewBox="0 0 24 24"><path d="M3.500 14.500c5-4.700 12-4.700 17 0l-2.300 2.300-3-1.300v-2.700a9 9 0 0 0-6.400 0v2.700l-3 1.300z"/></svg>'
  };
  const T = s => (window.LANG!=='en' && typeof window.T==='function') ? window.T(s) : s;

  // One tap asks, for gloved hands or a loud room.
  const ASK=['What should I check first?','Read this plate','What does this code mean?','What should I shut off first?'];
  const SNAP={'Read this plate':1,'What does this code mean?':1};   // these need a close-up, not a video frame
  const STEPS=['Camera','Microphone','Assistant'];
  function wave(v){ const w=q('lvWave'); if(!w) return; const c=w.children, m=(c.length-1)/2;
    for(let i=0;i<c.length;i++){ const f=1-Math.abs(i-m)/(m+1); c[i].style.transform='scaleY('+Math.max(.12,Math.min(1,v*f*(.65+Math.random()*.7))).toFixed(2)+')'; } }
  function clock(){ const t=q('lvTm'); if(!t||!L.started) return; const s=Math.floor((Date.now()-L.started)/1000); t.hidden=false; t.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
    if(L.playing.length) wave(.9); else if(L.muted) wave(0); }

  function b64FromBytes(u8){ let s=''; const n=0x8000; for(let i=0;i<u8.length;i+=n) s+=String.fromCharCode.apply(null,u8.subarray(i,i+n)); return btoa(s); }
  function bytesFromB64(b){ const s=atob(b), u=new Uint8Array(s.length); for(let i=0;i<s.length;i++) u[i]=s.charCodeAt(i); return u; }

  /* ---------- screen ---------- */
  function build(){
    const d=document.createElement('div'); d.className='live'; d.id='liveView';
    d.innerHTML=
      '<div class="live-top"><div class="eq" data-noi18n><span id="lvEq"></span><small id="lvSub"></small></div>'+
        '<span class="live-tm" id="lvTm" data-noi18n hidden>0:00</span><span class="live-state" id="lvState"><i></i><span id="lvStateT">Connecting</span></span></div>'+
      '<div class="live-stage" id="lvStage"><video playsinline muted autoplay></video><div class="live-br" aria-hidden="true"></div>'+
        '<div class="live-hint hide" id="lvHint" role="status"></div>'+
        '<div class="live-sig hide" id="lvSig"></div>'+
        '<button class="live-zoom hide" id="lvZoom" aria-label="Zoom" data-noi18n>1x</button>'+
        '<div class="live-shot hide" id="lvShot" aria-live="polite"></div><div class="live-flash" id="lvFlash" aria-hidden="true"></div>'+
        '<div class="live-wait" id="lvWait"></div></div>'+
      '<div class="live-bot">'+
        '<div class="live-caps" id="lvCaps" data-noi18n aria-live="polite"></div>'+
        '<div class="live-wave" id="lvWave" aria-hidden="true">'+'<i></i>'.repeat(21)+'</div>'+
        '<div class="live-ask" id="lvAsk"></div>'+
        '<div class="live-say"><input type="text" id="lvText" placeholder="Type instead of talking" enterkeyhint="send"><button id="lvSend">Send</button></div>'+
        '<div class="live-ctl">'+
          '<button id="lvMic" aria-label="Mute microphone">'+ICON.mic+'</button>'+
          '<button id="lvTorch" class="hide" aria-label="Flashlight">'+ICON.torch+'</button>'+
          '<button id="lvSnap" class="snap" aria-label="Take a close-up photo and read it">'+ICON.shot+'<span>Close-up</span></button>'+
          '<button id="lvFlip" aria-label="Switch camera">'+ICON.flip+'</button>'+
          '<button class="end" id="lvEnd" aria-label="End the call">'+ICON.end+'</button>'+
        '</div>'+
      '</div>';
    document.body.appendChild(d); document.body.style.overflow='hidden';
    L.el=d;
    ASK.forEach(t=>{ const b=document.createElement('button'); b.type='button'; b.textContent=T(t); b.onclick=()=>SNAP[t]?closeUp(T(t)):say(T(t)); d.querySelector('#lvAsk').appendChild(b); });
    d.querySelector('#lvEnd').onclick=()=>endLive(true);
    d.querySelector('#lvMic').onclick=toggleMic;
    d.querySelector('#lvFlip').onclick=flipCamera;
    d.querySelector('#lvSnap').onclick=()=>closeUp('');
    d.querySelector('#lvZoom').onclick=()=>setZoom(L.zoom>=L.zMax?1:L.zoom+1);
    d.querySelector('#lvTorch').onclick=toggleTorch;
    d.querySelector('#lvSend').onclick=sendTyped;
    d.querySelector('#lvText').addEventListener('keydown',e=>{ if(e.key==='Enter') sendTyped(); });
    const u=UNIT;
    d.querySelector('#lvEq').textContent = u ? u.apt : T('Live diagnosis');
    d.querySelector('#lvSub').textContent = u ? [u.building,u.system_type].filter(Boolean).join(', ') : T('No equipment open');
  }
  const q = id => L.el && L.el.querySelector('#'+id);
  function state(text, cls){ const s=q('lvState'); if(!s) return; s.className='live-state'+(cls?' '+cls:''); q('lvStateT').textContent=text; }
  function wait(text,step){ const w=q('lvWait'); if(!w) return; if(!text){ w.classList.add('hide'); return; }
    w.classList.remove('hide'); w.innerHTML='<div class="live-steps">'+STEPS.map((s,i)=>'<div class="'+(i<step?'ok':i===step?'on':'')+'"><i></i>'+esc(T(s))+'</div>').join('')+'</div><div>'+esc(text)+'</div>'; }
  function fail(text){
    stopMedia(false);
    const w=q('lvWait'); if(!w) return;
    w.classList.remove('hide');
    w.innerHTML='<div style="font-size:19px;font-weight:800">'+esc(T('Live video stopped'))+'</div><div class="err" data-noi18n>'+esc(text)+'</div>'+
      '<div class="row" style="max-width:320px;width:100%;margin-top:6px"><button class="btn-2" id="lvClose">Close</button>'+
      (L.lines.length?'<button class="btn" id="lvKeep">Save what we have</button>':'')+'</div>';
    w.querySelector('#lvClose').onclick=()=>endLive(false);
    const k=w.querySelector('#lvKeep'); if(k) k.onclick=()=>endLive(true);
    state(T('Ended'));
  }

  /* ---------- captions ---------- */
  function caption(who, text, done){
    if(!text && !done) return;
    let c=L.cur[who];
    if(!c && text){
      c={who, text:'', el:document.createElement('div')}; c.el.className='cap '+who;
      const box=q('lvCaps'); if(box){ box.appendChild(c.el); while(box.children.length>14) box.removeChild(box.firstChild); }
      L.cur[who]=c; L.lines.push(c);
    }
    if(c && text){ c.text+=text; c.el.textContent=c.text.trim(); const box=q('lvCaps'); if(box) box.scrollTop=box.scrollHeight; }
    if(done) L.cur[who]=null;
  }

  /* ---------- start ---------- */
  window.startLive = async function(){
    if(!L.ended) return;
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.WebSocket){
      alert(T('This browser cannot do live video. Open the app in Chrome or Safari.')); return; }
    if(!navigator.onLine){ alert(T('Live video needs a signal. Use the written diagnosis until you are back online.')); return; }
    Object.assign(L,{ended:false, ready:false, lines:[], cur:{tech:null,ai:null}, handle:null, retries:0, muted:false, torch:false, apt:UNIT?UNIT.apt:null,
      zoom:1, level:0, good:0, plain:false, shots:[], snapping:false, sMax:0, soft:0});
    build(); wait(T('Starting the camera'),0);
    try{
      // Audio contexts have to be created inside the tap that started this.
      const AC=window.AudioContext||window.webkitAudioContext;
      L.ac=new AC(); L.outAc=new AC({sampleRate:24000});
      await openCamera();
    }catch(e){
      const n=e&&e.name;
      fail(n==='NotAllowedError'||n==='SecurityError' ? T('The camera or microphone is blocked. Allow both for this app in your phone settings, then try again.')
         : n==='NotFoundError' ? T('No camera or microphone was found on this device.')
         : T('Could not start the camera.')+' '+(e&&e.message||''));
      return;
    }
    wait(T('Connecting to the diagnostic assistant'),2);
    try{
      L.pass=await getPass();
    }catch(e){ fail(e.message); return; }
    connect();
    try{ if(navigator.wakeLock) L.wake=await navigator.wakeLock.request('screen'); }catch(e){}
  };

  function getPass(){
    const note=(typeof window.dxLiveNote==='function'&&window.dxLiveNote())||($('reportIn')&&$('reportIn').value.trim())||'';
    return api('/live/token',{method:'POST',body:{apt:L.apt, note, plain:L.plain||undefined}});
  }

  async function openCamera(){
    const want={ audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1},
                 video:{facingMode:{ideal:L.facing},width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30,max:30}} };
    const old=L.stream;
    let s;
    if(old){ // switching cameras: keep the microphone, swap the picture
      old.getVideoTracks().forEach(t=>t.stop());
      const v=await navigator.mediaDevices.getUserMedia({video:want.video});
      s=new MediaStream([...old.getAudioTracks(), ...v.getVideoTracks()]);
    } else s=await navigator.mediaDevices.getUserMedia(want);
    L.stream=s;
    const vid=L.el.querySelector('video'); vid.srcObject=s; vid.play().catch(()=>{});
    const vt=s.getVideoTracks()[0];
    const caps=vt&&vt.getCapabilities?vt.getCapabilities():{};
    const tb=q('lvTorch'); if(tb){ tb.classList.toggle('hide',!caps.torch); tb.classList.remove('lit'); L.torch=false; }
    // Real camera zoom where the phone offers it, otherwise a tighter crop of the 1080p picture.
    L.zNative=!!(caps.zoom&&caps.zoom.max>(caps.zoom.min||1)*1.5); L.zMin=L.zNative?(caps.zoom.min||1):1;
    L.zMax=L.zNative?Math.max(2,Math.min(4,Math.floor(caps.zoom.max/L.zMin))):2;
    if(caps.focusMode&&caps.focusMode.includes&&caps.focusMode.includes('continuous')) vt.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});
    const zb=q('lvZoom'); if(zb) zb.classList.remove('hide'); await setZoom(1);
    if(!old) await startMic();
  }

  /* ---------- microphone: 16 kHz, 16-bit, sent about 8 times a second ---------- */
  async function startMic(){
    const ac=L.ac; if(ac.state==='suspended') await ac.resume();
    L.src=ac.createMediaStreamSource(new MediaStream(L.stream.getAudioTracks()));
    const ratio=ac.sampleRate/16000;
    let carry=new Float32Array(0);
    const push=f32=>{
      if(!L.ready||L.muted||!L.ws||L.ws.readyState!==1) { carry=new Float32Array(0); return; }
      const all=new Float32Array(carry.length+f32.length); all.set(carry); all.set(f32,carry.length);
      const n=Math.floor(all.length/ratio); if(n<=0){ carry=all; return; }
      const out=new Int16Array(n); let peak=0;
      for(let i=0;i<n;i++){
        const a=Math.floor(i*ratio), b=Math.min(all.length,Math.floor((i+1)*ratio)); let s=0;
        for(let j=a;j<b;j++) s+=all[j];
        const v=Math.max(-1,Math.min(1,s/Math.max(1,b-a))); out[i]=v<0?v*0x8000:v*0x7FFF; if(Math.abs(v)>peak) peak=Math.abs(v);
      }
      carry=all.slice(Math.floor(n*ratio));
      if(!L.playing.length) wave(Math.min(1,peak*2.6));
      send({realtimeInput:{audio:{data:b64FromBytes(new Uint8Array(out.buffer)),mimeType:'audio/pcm;rate=16000'}}});
    };
    let worklet=false;
    if(ac.audioWorklet){
      try{
        const code='class P extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0;}process(i){const c=i[0]&&i[0][0];if(c){this.b.push(c.slice(0));this.n+=c.length;if(this.n>=2048){const o=new Float32Array(this.n);let k=0;for(const x of this.b){o.set(x,k);k+=x.length;}this.port.postMessage(o,[o.buffer]);this.b=[];this.n=0;}}return true;}}registerProcessor("ciq-mic",P);';
        const url=URL.createObjectURL(new Blob([code],{type:'application/javascript'}));
        await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
        L.node=new AudioWorkletNode(ac,'ciq-mic',{numberOfInputs:1,numberOfOutputs:0});
        L.node.port.onmessage=e=>push(e.data);
        L.src.connect(L.node); worklet=true;
      }catch(e){ worklet=false; }
    }
    if(!worklet){
      L.node=ac.createScriptProcessor(4096,1,1);
      L.node.onaudioprocess=e=>push(new Float32Array(e.inputBuffer.getChannelData(0)));
      const mute=ac.createGain(); mute.gain.value=0;
      L.src.connect(L.node); L.node.connect(mute); mute.connect(ac.destination);
    }
  }

  /* ---------- the picture ---------- */
  const SIZES=[{area:768*768,q:.8},{area:640*640,q:.7},{area:512*512,q:.6}];   // full, then smaller as the signal gets weak
  const STEADY=3000;            // a picture that has not changed is sent every 3 seconds, not every second

  /* The part of the camera picture the window on the screen shows (the video
     fills the window and is cropped to it), and the size to send it at. Never
     blown up past the camera's own pixels. */
  function viewRect(sw,sh,bw,bh,zoom,area){
    const a=Math.max(.5,Math.min(2,(bw||1)/(bh||1)));
    let w=Math.min(sw,sh*a), h=w/a; w/=zoom||1; h/=zoom||1;
    const k=Math.min(1,Math.sqrt(area/(w*h)));
    return { x:(sw-w)/2, y:(sh-h)/2, w, h, ow:Math.max(2,Math.round(w*k/2)*2), oh:Math.max(2,Math.round(h*k/2)*2) };
  }
  /* How sharp: how much neighbouring pixels differ in the middle of the
     picture. Blur from a moving hand flattens it. Also how bright. */
  function sharpness(px,w,h){
    let sum=0,sq=0,n=0,lum=0; const g=new Float32Array(w*h);
    for(let i=0;i<g.length;i++){ g[i]=.3*px[i*4]+.59*px[i*4+1]+.11*px[i*4+2]; lum+=g[i]; }
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const i=y*w+x, v=4*g[i]-g[i-1]-g[i+1]-g[i-w]-g[i+w]; sum+=v; sq+=v*v; n++; }
    return { s:sq/n-(sum/n)*(sum/n), lum:lum/g.length };
  }
  window.LIVE_PIC={viewRect,sharpness,SIZES};

  function canvas(){ const c=document.createElement('canvas'); c.cx=c.getContext('2d',{willReadFrequently:true}); return c; }
  function look(c,area){
    const v=L.el&&L.el.querySelector('video'), b=q('lvStage'); if(!v||!v.videoWidth||!b) return null;
    const r=viewRect(v.videoWidth,v.videoHeight,b.clientWidth,b.clientHeight,L.zNative?1:L.zoom,area);
    if(c.width!==r.ow||c.height!==r.oh){ c.width=r.ow; c.height=r.oh; }
    c.cx.drawImage(v,r.x,r.y,r.w,r.h,0,0,r.ow,r.oh);
    const n=Math.min(224,r.ow,r.oh);
    return sharpness(c.cx.getImageData((r.ow-n)>>1,(r.oh-n)>>1,n,n).data,n,n);
  }
  const jpeg=(c,ql)=>{ const d=c.toDataURL('image/jpeg',ql); return d.slice(d.indexOf(',')+1); };
  const sendFrame=b=>send({realtimeInput:{video:{data:b,mimeType:'image/jpeg'}}});

  function hint(t){ const h=q('lvHint'); if(!h||h.dataset.t===t) return; h.dataset.t=t; h.classList.toggle('hide',!t); h.textContent=t?T(t):''; }
  function signal(){ const e=q('lvSig'); if(!e) return; e.classList.toggle('hide',!L.level); e.textContent=L.level?T('Weak signal. Smaller picture for now.'):''; }

  function startFrames(){
    clearInterval(L.frameT);
    let work=canvas(), keep=canvas(), best=-1, n=0, lastAt=0, lastTh=null; const th=canvas(); th.width=th.height=32;
    L.frameT=setInterval(()=>{
      if(!L.ready||!L.ws||L.ws.readyState!==1||L.snapping) return;
      const m=look(work,SIZES[L.level].area); if(!m) return;
      if(m.s>best){ best=m.s; const t=work; work=keep; keep=t; }
      if(++n<4) return;
      const score=best; n=0; best=-1;
      L.sMax=Math.max(score,L.sMax*.985); L.soft=score<L.sMax*.22?L.soft+1:0;
      hint(m.lum<34?'Too dark to read. Add light.':L.soft>2?'Hold steady':'');
      // The voice shares this connection, so never let pictures pile up in front of it.
      const back=L.ws.bufferedAmount;
      if(back>60000){ L.good=0; if(L.level<SIZES.length-1){ L.level++; signal(); } if(back>200000) return; }
      else if(L.level&&++L.good>=8){ L.good=0; L.level--; signal(); }
      th.cx.drawImage(keep,0,0,32,32); const p=th.cx.getImageData(0,0,32,32).data; let d=255;
      if(lastTh){ d=0; for(let i=1;i<p.length;i+=4) d+=Math.abs(p[i]-lastTh[i]); d/=1024; }
      if(d<2.5&&Date.now()-lastAt<STEADY) return;
      lastTh=p; lastAt=Date.now(); sendFrame(jpeg(keep,SIZES[L.level].q));
    },250);
  }

  async function setZoom(z){
    L.zoom=Math.max(1,Math.min(L.zMax,z));
    const vt=L.stream&&L.stream.getVideoTracks()[0], v=L.el&&L.el.querySelector('video');
    if(L.zNative&&vt){ try{ await vt.applyConstraints({advanced:[{zoom:L.zMin*L.zoom}]}); }catch(e){ L.zNative=false; L.zMax=2; L.zoom=Math.min(2,L.zoom); } }
    if(v) v.style.transform=!L.zNative&&L.zoom>1?'scale('+L.zoom+')':'';
    const b=q('lvZoom'); if(b) b.textContent=L.zoom+'x';
  }

  /* ---------- close-up: one full size photo, read on the server ---------- */
  const nap=ms=>new Promise(r=>setTimeout(r,ms));
  async function closeUp(ask){
    if(!L.ready||L.snapping) return;
    L.snapping=true; stopPlayback(); hint('');
    const b=q('lvSnap'); if(b) b.disabled=true;
    let shot=null;
    try{
      let a=canvas(), k=canvas(), best=-1;
      for(let i=0;i<5;i++){ const m=look(a,2048*2048); if(m&&m.s>best){ best=m.s; const t=a; a=k; k=t; } await nap(70); }
      if(best<0) throw new Error('no picture');
      const f=q('lvFlash'); if(f){ f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
      shot={img:jpeg(k,.9), w:k.width, h:k.height, r:null}; L.shots.push(shot); while(L.shots.length>8) L.shots.shift();
      const s=canvas(), q2=Math.min(1,Math.sqrt(SIZES[0].area/(k.width*k.height)));   // the AI on the call sees it too
      s.width=Math.round(k.width*q2); s.height=Math.round(k.height*q2); s.cx.drawImage(k,0,0,s.width,s.height); sendFrame(jpeg(s,.85));
    }catch(e){ shot=null; }
    L.snapping=false; if(b) b.disabled=false;
    if(!shot) return;
    shotCard(shot,ask);
    try{ shot.r=(await api('/live/still',{method:'POST',body:{image:shot.img,apt:L.apt}})).reading; }
    catch(e){ shot.err=e.message; }
    if(L.ended) return;
    shotCard(shot,ask);
    const r=shot.r, text=r?shotText(r):'';
    if(text){ caption('tech','',true); caption('ai','',true); caption('shot',text,true); L.lines[L.lines.length-1].shot=shot; }
    send({realtimeInput:{text:(text
      ? 'The tech just took a close-up photo. The app read it at full size. This is what is printed or shown, word for word:\n'+text+(r.unclear?'\nNot readable: '+r.unclear:'')+'\nTrust this over the video picture.'
      : 'The tech just took a close-up photo, but the app could not read any text in it. Say what you see in it and ask for another one from a better angle if you need the text.')+
      (ask?'\nThe tech asks: '+ask:'\nSay in one or two short sentences what it tells you about the problem.')}});
  }
  const shotText=r=>[r.title].concat((r.lines||[]).map(l=>l.label?l.label+': '+l.value:l.value)).filter(Boolean).join('\n');
  function shotCard(s,ask){
    const c=q('lvShot'); if(!c) return; c.classList.remove('hide');
    const r=s.r, L2=r?(r.lines||[]):[];
    c.innerHTML='<button class="x" aria-label="Close">×</button><img alt="Close-up photo" src="data:image/jpeg;base64,'+s.img+'"><div class="tx" data-noi18n>'+
      (r?'<b>'+esc(r.title||T('Close-up'))+'</b>'+(L2.length?'<dl>'+L2.slice(0,8).map(l=>'<div><dt>'+esc(l.label||'')+'</dt><dd>'+esc(l.value)+'</dd></div>').join('')+'</dl>':'<p>'+esc(T('No text found. Move in, add light, and try again.'))+'</p>')+(r.unclear?'<p>'+esc(T('Could not read'))+': '+esc(r.unclear)+'</p>':'')
       :s.err?'<b>'+esc(T('Could not read it'))+'</b><p>'+esc(s.err)+'</p>'
       :'<b><span class="spin"></span>'+esc(T('Reading the photo'))+'</b>')+'</div>';
    c.querySelector('.x').onclick=()=>c.classList.add('hide');
    c.querySelector('img').onclick=()=>c.classList.toggle('big');
  }

  /* ---------- connection ---------- */
  function send(o){ try{ if(L.ws&&L.ws.readyState===1) L.ws.send(JSON.stringify(o)); }catch(e){} }

  function connect(){
    const p=L.pass, resume=!!L.handle;
    let ws;
    try{ ws=new WebSocket(p.url+'?access_token='+encodeURIComponent(p.token)); }
    catch(e){ fail(T('Could not open the live connection.')+' '+e.message); return; }
    L.ws=ws; L.ready=false;
    ws.onopen=()=>{
      const setup=JSON.parse(JSON.stringify(p.setup));
      if(resume) setup.sessionResumption={handle:L.handle};
      ws.send(JSON.stringify({setup}));
    };
    ws.onmessage=async ev=>{
      let txt=ev.data;
      if(typeof txt!=='string'){ try{ txt=await (txt.text?txt.text():new Response(txt).text()); }catch(e){ return; } }
      let m; try{ m=JSON.parse(txt); }catch(e){ return; }
      if(ws!==L.ws) return;
      onServer(m, resume);
    };
    ws.onerror=()=>{};
    ws.onclose=ev=>{
      if(ws!==L.ws||L.ended) return;
      L.ready=false;
      const age=(Date.now()-L.started)/60000;
      if(L.handle && L.started && age<(p.minutes||30)-1 && L.retries<4){
        L.retries++; state(T('Reconnecting')); setTimeout(()=>{ if(!L.ended) connect(); },600); return;
      }
      const why=(ev.reason||'').trim();
      // The sharper setting is newer. If Google turns the call down before it starts, try once without it.
      if(!L.started && !L.plain && p.sharp){
        L.plain=true; getPass().then(x=>{ if(!L.ended){ L.pass=x; connect(); } }).catch(e=>{ if(!L.ended) fail(e.message); }); return;
      }
      fail(!L.started
        ? T('The live service did not accept the connection.')+(why?' '+why:'')+' '+T('A manager can run Check AI connection from the More menu.')
        : age>=(p.minutes||30)-1 ? T('This call reached its time limit. Start a new one to keep going.')
        : T('The connection dropped.')+(why?' '+why:''));
    };
  }

  function onServer(m, resumed){
    if(m.setupComplete){
      L.ready=true; L.retries=0; wait(null); state(T('Live'),'on');
      startFrames();
      if(!L.started){
        L.started=Date.now();
        clearInterval(L.tickT); L.tickT=setInterval(clock,250); clock(); const lv=L.el; if(lv) lv.classList.add('up');
        send({realtimeInput:{text: window.LANG==='es'
          ? 'La llamada acaba de empezar. Saluda en una frase corta y pregunta qué está viendo el técnico.'
          : 'The call just started. Greet in one short sentence and ask what the tech is looking at.'+(window.LANG!=='en'?' Speak '+((window.LANG_NAMES||{})[window.LANG]||'')+'.':'')}});
      }
      return;
    }
    if(m.sessionResumptionUpdate){ const u=m.sessionResumptionUpdate; if(u.resumable&&u.newHandle) L.handle=u.newHandle; }
    if(m.goAway && L.handle){ try{ L.ws.close(); }catch(e){} return; }
    const sc=m.serverContent; if(!sc) return;
    if(sc.interrupted){ stopPlayback(); caption('ai','',true); }
    if(sc.inputTranscription&&sc.inputTranscription.text){ caption('ai','',true); caption('tech',sc.inputTranscription.text); }
    if(sc.outputTranscription&&sc.outputTranscription.text){ caption('tech','',true); caption('ai',sc.outputTranscription.text); }
    const parts=(sc.modelTurn&&sc.modelTurn.parts)||[];
    parts.forEach(pt=>{
      const d=pt.inlineData;
      if(d&&d.data&&/^audio\//.test(d.mimeType||'audio/pcm')) play(d.data,d.mimeType);
    });
    if(sc.turnComplete){ caption('ai','',true); caption('tech','',true); }
  }

  /* ---------- the AI's voice ---------- */
  function play(b64, mime){
    const ac=L.outAc; if(!ac) return;
    if(ac.state==='suspended') ac.resume();
    const rate=+((/rate=(\d+)/.exec(mime||'')||[])[1])||24000;
    const u8=bytesFromB64(b64), n=u8.length>>1, dv=new DataView(u8.buffer);
    if(!n) return;
    const buf=ac.createBuffer(1,n,rate), ch=buf.getChannelData(0);
    for(let i=0;i<n;i++) ch[i]=dv.getInt16(i*2,true)/32768;
    const s=ac.createBufferSource(); s.buffer=buf; s.connect(ac.destination);
    const at=Math.max(ac.currentTime+.03,L.playAt); s.start(at); L.playAt=at+buf.duration;
    L.playing.push(s); state(T('Speaking'),'on talk');
    s.onended=()=>{ L.playing=L.playing.filter(x=>x!==s); if(!L.playing.length&&L.ready) state(T('Live'),'on'); };
  }
  function stopPlayback(){ L.playing.forEach(s=>{ try{ s.onended=null; s.stop(); }catch(e){} }); L.playing=[]; L.playAt=0; if(L.ready) state(T('Live'),'on'); }

  /* ---------- controls ---------- */
  function toggleMic(){
    L.muted=!L.muted; const b=q('lvMic'); b.classList.toggle('off',L.muted); b.innerHTML=L.muted?ICON.micOff:ICON.mic;
    if(L.muted){ send({realtimeInput:{audioStreamEnd:true}}); wave(0); }
  }
  async function flipCamera(){
    L.facing=L.facing==='environment'?'user':'environment';
    try{ await openCamera(); }catch(e){ L.facing=L.facing==='environment'?'user':'environment'; try{ await openCamera(); }catch(e2){} }
  }
  async function toggleTorch(){
    const vt=L.stream&&L.stream.getVideoTracks()[0]; if(!vt) return;
    try{ L.torch=!L.torch; await vt.applyConstraints({advanced:[{torch:L.torch}]}); q('lvTorch').classList.toggle('lit',L.torch); }catch(e){ L.torch=false; }
  }
  function sendTyped(){
    const i=q('lvText'), t=i.value.trim(); if(!t||!L.ready) return;
    i.value=''; say(t);
  }
  function say(t){
    if(!L.ready) return; stopPlayback(); caption('ai','',true); caption('tech','',true); caption('tech',t,true);
    send({realtimeInput:{text:t}});
  }

  /* ---------- end ---------- */
  function stopMedia(removeView){
    L.ended=true; L.ready=false;
    clearInterval(L.frameT); clearInterval(L.tickT);
    try{ if(L.ws){ const w=L.ws; L.ws=null; w.close(); } }catch(e){}
    stopPlayback();
    try{ if(L.node){ L.node.disconnect(); if(L.node.port) L.node.port.onmessage=null; } if(L.src) L.src.disconnect(); }catch(e){}
    if(L.stream){ L.stream.getTracks().forEach(t=>t.stop()); L.stream=null; }
    try{ if(L.ac) L.ac.close(); if(L.outAc) L.outAc.close(); }catch(e){}
    L.ac=L.outAc=L.node=L.src=null; L.started=0; L.snapping=false;
    try{ if(L.wake){ L.wake.release(); L.wake=null; } }catch(e){}
    if(removeView&&L.el){ L.el.remove(); L.el=null; document.body.style.overflow=''; }
  }
  function endLive(offerSave){
    L.secs=L.started?Math.round((Date.now()-L.started)/1000):0;
    const lines=L.lines.map(l=>({who:l.who,text:l.text.trim()})).filter(l=>l.text);
    L.keep=L.shots.filter(x=>x.r||x.img);
    stopMedia(true);
    if(offerSave && lines.filter(l=>l.who==='ai').length && lines.map(l=>l.text).join(' ').length>80) liveSummary(lines);
  }
  window.endLive=endLive;
  document.addEventListener('visibilitychange',()=>{ if(document.hidden&&!L.ended&&L.ready){ L.muted||toggleMic(); } });

  /* ---------- after the call: draft a history entry ---------- */
  async function liveSummary(lines){
    const apt=L.apt;
    const convo='<details style="margin-top:14px"><summary class="dim">'+esc(T('What was said'))+'</summary><div data-noi18n style="margin-top:8px;font-size:14px;line-height:1.5">'+
      lines.map(l=>'<div style="margin-bottom:7px;white-space:pre-line"><b style="color:'+(l.who==='ai'?'var(--ice)':l.who==='shot'?'var(--ok)':'var(--brass-ink)')+'">'+(l.who==='ai'?'AI':l.who==='shot'?esc(T('Close-up')):esc(ME.name.split(' ')[0]))+'</b> '+esc(l.text)+'</div>').join('')+'</div></details>';
    const pics=(L.keep||[]).length?'<div class="panel"><div class="eyebrow">Close-ups from the call</div><div class="dim">Pictures are not kept after you leave this screen. What was read from them is saved with the call.</div><div class="live-pics">'+
      L.keep.map(s=>'<figure><img alt="" src="data:image/jpeg;base64,'+s.img+'"><figcaption data-noi18n>'+esc(s.r?shotText(s.r):'')+'</figcaption></figure>').join('')+'</div></div>':'';
    sheet(T('Call summary'), apt||'', '<div class="panel"><span class="spin" style="border-color:var(--edge);border-top-color:var(--ice)"></span>'+esc(T('Writing up the call'))+'</div>'+convo);
    let s=null, err='';
    try{ s=(await api('/live/summary',{method:'POST',body:{transcript:lines,apt}})).summary; }catch(e){ err=e.message; }
    if(!$('sheetBg')) return;
    s=s||{};
    const mm=L.secs?Math.floor(L.secs/60)+':'+String(L.secs%60).padStart(2,'0'):'--';
    const top='<div class="live-sum"><div class="k">'+esc(apt||T('No equipment open'))+'</div><h2 data-noi18n>'+esc(s.reported||T('Live video diagnosis'))+'</h2><div class="sm-ct"><div><b>'+mm+'</b><span>'+esc(T('Call time'))+'</span></div><div><b>'+lines.length+'</b><span>'+esc(T('Messages'))+'</span></div><div><b data-noi18n>'+esc(s.error_code||'--')+'</b><span>'+esc(T('Fault code'))+'</span></div></div></div>';
    const f=(id,label,val,area)=>'<label class="fl">'+label+'</label>'+(area?'<textarea id="'+id+'" data-noi18n>'+esc(val||'')+'</textarea>':'<input type="text" id="'+id+'" data-noi18n value="'+esc(val||'')+'">');
    let h='<div class="panel">';
    if(err) h+='<div class="note n-safe"><b>Could not write the summary</b><span data-noi18n>'+esc(err)+'</span></div>';
    h+=f('lsRep','What was reported',s.reported)+f('lsDx','Cause found',s.diagnosis,true)+
       f('lsWork','What you did',[s.work_performed,s.follow_up?('Follow-up: '+s.follow_up):''].filter(Boolean).join(' '),true)+
       '<div class="row"><div>'+f('lsCode','Fault code',s.error_code)+'</div><div>'+f('lsParts','Parts',s.parts)+'</div></div>'+
       '<div class="row"><div><label class="fl">Vendor cost avoided</label><input type="number" id="lsCost" placeholder="0"></div>'+
       '<div><label class="fl">Hours</label><input type="number" step=".25" id="lsHrs" placeholder="0"></div></div>';
    if(apt) h+='<button class="btn full" style="margin-top:14px" id="lsSave">Save to history</button>';
    else h+='<div class="note n-sys" style="margin-top:14px"><b>No equipment was open</b>Open the equipment and start the call from there to save calls to its history.</div>'+
            '<button class="btn-2 full" id="lsCopy">Copy summary</button>';
    h+='<div class="dim" id="lsMsg" style="margin-top:9px"></div></div>'+pics+convo;
    $('sheetBg').querySelector('.sheet-bd').innerHTML=top+h;
    const val=id=>($(id)&&$(id).value.trim())||'';
    if($('lsSave')) $('lsSave').onclick=async()=>{
      $('lsSave').disabled=true;
      try{
        const d=await api('/unit/'+encodeURIComponent(apt)+'/job',{method:'POST',body:{
          job_date:today(), reported:val('lsRep'), priority:s.priority||'normal', category:'HVAC',
          diagnosis:val('lsDx'), work_performed:val('lsWork'), parts_used:val('lsParts'), error_code:val('lsCode'),
          vendor_cost_avoided:val('lsCost')||0, hours:val('lsHrs')||0, cost_basis:'Live video diagnosis',
          triage_json:{live:true,transcript:lines.slice(-60)} }});
        if(UNIT&&UNIT.apt===apt){ UNIT=d.unit; drawHistory(); drawPlate(); loadBrief(); }
        closeSheet(); toast('Saved to '+apt);
      }catch(e){ $('lsMsg').innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'; $('lsSave').disabled=false; }
    };
    if($('lsCopy')) $('lsCopy').onclick=()=>copyText(['Reported: '+val('lsRep'),'Cause: '+val('lsDx'),'Work: '+val('lsWork'),val('lsCode')?'Code: '+val('lsCode'):'',val('lsParts')?'Parts: '+val('lsParts'):''].filter(Boolean).join('\n'));
  }

  /* ---------- AI connection check (managers) ---------- */
  window.aiCheck = async function(){
    sheet('AI connection','', '<div class="panel"><span class="spin" style="border-color:var(--edge);border-top-color:var(--ice)"></span>Testing each AI service</div>');
    let d;
    try{ d=await api('/ai/status'); }catch(e){ d={error:e.message}; }
    if(!$('sheetBg')) return;
    let h='<div class="panel">';
    if(d.error) h+='<div class="note n-safe"><b>Check failed</b><span data-noi18n>'+esc(d.error)+'</span></div>';
    else{
      h+='<div class="ai-row"><span class="dot '+(d.ready?'ok':'bad')+'"></span><div><div class="t">Written diagnosis, plate reader, briefs</div><div class="m">'+
           (d.ready?'Ready.':'Not working. At least one service below has to pass.')+'</div></div></div>'+
         '<div class="ai-row"><span class="dot '+(d.live?((d.services.find(x=>x.id==='gemini')||{}).ok?'ok':'bad'):'bad')+'"></span><div><div class="t">Live video diagnosis</div><div class="m">'+
           (d.live?'Uses Google Gemini.':'Needs a Google Gemini key. Add GEMINI_API_KEY in the hosting settings.')+'</div></div></div>';
      (d.services||[]).forEach(s=>{
        h+='<div class="ai-row"><span class="dot '+(s.ok?'ok':s.configured?'bad':'')+'"></span><div><div class="t" data-noi18n>'+esc(s.name)+'</div><div class="m" data-noi18n>'+esc(s.message)+'</div></div></div>';
      });
    }
    h+='</div><div class="panel"><div class="eyebrow">Where the keys go</div><div class="mid">Keys are set on the hosting service (Render, Environment), never in the app. GEMINI_API_KEY comes from aistudio.google.com. ANTHROPIC_API_KEY comes from console.anthropic.com. One is enough for written diagnosis. Live video needs the Gemini key.</div></div>';
    $('sheetBg').querySelector('.sheet-bd').innerHTML=h;
  };
  /* ---------- backup and restore (admin) ---------- */
  window.dataSheet = function(){
    sheet('Back up data','', '<div class="panel"><div class="eyebrow">Download a backup</div>'+
      '<div class="mid" style="margin-bottom:12px">Saves every piece of equipment, work order, PM task, part, vendor, and account into one file. Plant trend readings and manual PDFs are left out. Keep a copy somewhere safe.</div>'+
      '<button class="btn full" id="bkGet">Download backup file</button><div class="dim" id="bkMsg" style="margin-top:9px"></div></div>'+
      '<div class="panel"><div class="eyebrow">Nightly backups</div><div class="dim" id="bkList">Loading</div></div>'+
      '<div class="panel"><div class="eyebrow">Restore from a backup</div>'+
      '<div class="mid" style="margin-bottom:12px">Use this to move the app to a new host. It replaces everything on this server with what is in the file, then the app restarts.</div>'+
      '<input type="file" id="bkFile" accept=".db,.sqlite,.gz,application/gzip,application/octet-stream"><button class="btn-2 full" style="margin-top:10px" id="bkPut">Restore this file</button>'+
      '<div class="dim" id="bkMsg2" style="margin-top:9px"></div></div>');
    const bkSave=async(file)=>{
      $('bkMsg').textContent='Preparing the file';
      try{
        const r=await fetch('/api/admin/backups/download'+(file?'?file='+encodeURIComponent(file):''),{headers:{Authorization:'Bearer '+TOKEN}});
        if(!r.ok) throw new Error((await r.json().catch(()=>({}))).error||'Backup failed');
        const a=document.createElement('a'); a.href=URL.createObjectURL(await r.blob());
        a.download=file||('clubhouse-iq-'+today()+'.db.gz'); document.body.appendChild(a); a.click(); a.remove();
        $('bkMsg').textContent='Downloaded.'; bkLoad();
      }catch(e){ $('bkMsg').innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'; }
    };
    const bkLoad=async()=>{
      let d; try{ d=await api('/admin/backups'); }catch(e){ d={backups:[],error:e.message}; }
      const el=$('bkList'); if(!el) return;
      el.innerHTML=(d.error?'<div style="color:var(--rose);margin-bottom:8px" data-noi18n>'+esc(d.error)+'</div>':'')+
        (d.backups.length?d.backups.map(b=>'<button class="btn-2 full" style="margin-top:8px" data-bk="'+esc(b.file)+'" data-noi18n>'+esc(b.file.slice(13,23))+' · '+(b.size/1048576).toFixed(1)+' MB</button>').join(''):'<span>None yet. The first one is made tonight.</span>');
      el.querySelectorAll('[data-bk]').forEach(x=>{ x.onclick=()=>bkSave(x.dataset.bk); });
    };
    $('bkGet').onclick=()=>bkSave(''); bkLoad();
    $('bkPut').onclick=async()=>{
      const f=$('bkFile').files[0]; if(!f){ $('bkMsg2').textContent='Pick the backup file first.'; return; }
      if(!confirm('Replace everything on this server with the backup file? This cannot be undone.')) return;
      $('bkMsg2').textContent='Uploading';
      try{
        const r=await fetch('/api/admin/restore',{method:'POST',headers:{Authorization:'Bearer '+TOKEN,'Content-Type':'application/octet-stream'},body:f});
        const d=await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||'Restore failed');
        $('bkMsg2').textContent='Restored. The app is restarting. Sign in again in about a minute.';
        setTimeout(()=>{ try{ localStorage.removeItem('ciq_token'); }catch(e){} location.reload(); },9000);
      }catch(e){ $('bkMsg2').innerHTML='<span style="color:var(--rose)">'+esc(e.message)+'</span>'; }
    };
  };
})();
