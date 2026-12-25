// Keeps the app on the phone so it opens with no signal. API calls always go to
// the network; the app keeps its own copies of those. The website at / is only
// ever fetched, except inside the Android app, where / is the app.
const V='ciqs-v2', SHELL=['/app','/app.css','/app.js','/i18n.js','/icon.svg','/manifest.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)));self.skipWaiting();});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))));self.clients.claim();});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')||u.pathname.startsWith('/site/'))return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok&&SHELL.includes(u.pathname)){const c=r.clone();caches.open(V).then(x=>x.put(u.pathname,c));}return r;})
    .catch(()=>caches.match(u.pathname).then(r=>r||(e.request.mode==='navigate'?caches.match('/app'):Response.error()))));});
