/* Clubhouse IQ Starter: the whole front end. Plain JS, no build step.
   Screens are hash routes: #today #work #work/12 #equip #equip/4 #pm #more ... */
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
let TOKEN = store.get('ciqs_token'), ME = null, CLUB = null, CFG = null, IN_APP_BILLING = true;
let LANG = store.get('ciqs_lang') || ((navigator.language || '').startsWith('es') ? 'es' : 'en');
const t = s => (LANG === 'es' && window.ES && ES[s]) || s;
const isMgr = () => ME && (ME.role === 'admin' || ME.role === 'manager');
const isShop = () => ME && (isMgr() || ME.role === 'tech');
const isStaff = () => ME && ME.role === 'staff';
const ANDROID = /ClubhouseIQ-Android/.test(navigator.userAgent);

/* ---------------- talking to the server, with or without signal ----------------
   Reads are kept on the phone and shown again when there is no signal. New work
   orders, updates, notes and equipment status are held and sent later, in order.
   Each new record carries client_ref, so sending twice never makes two. */
let IDB = null, OFFLINE = false, FLUSHING = null, QN = 0;
function idb() {
  return IDB || (IDB = new Promise(res => { try { const r = indexedDB.open('ciqs', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('cache'); r.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } }));
}
async function idbDo(st, mode, fn) {
  const d = await idb(); if (!d) return null;
  return new Promise(res => { try { const tx = d.transaction(st, mode), r = fn(tx.objectStore(st)); tx.oncomplete = () => res(r ? r.result : null); tx.onerror = tx.onabort = () => res(null); } catch (e) { res(null); } });
}
const ck = path => (TOKEN || '').slice(-12) + path;
const cacheGet = path => idbDo('cache', 'readonly', s => s.get(ck(path)));
const cachePut = (path, j) => idbDo('cache', 'readwrite', s => s.put(j, ck(path)));
const canHold = (m, p, b) => (m === 'POST' && /^\/api\/work(\/\d+\/notes)?$/.test(p)) || (m === 'PUT' && /^\/api\/work\/\d+$/.test(p)) || (m === 'PUT' && /^\/api\/assets\/\d+$/.test(p) && Object.keys(b).join() === 'status');
async function send(method, path, body, ms) {
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms); let r;
  try { r = await fetch(path, { method, signal: ac.signal, headers: { 'Content-Type': 'application/json', 'X-Lang': LANG, Authorization: TOKEN ? 'Bearer ' + TOKEN : '' }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (e) { if (e.name === 'AbortError') throw e; }
    if (!j && !r.ok) throw new Error('server'); // the host's own error page, as during a restart
    return { r, j: j || {} };
  } catch (e) { const x = new Error(t('No signal. Try again in a minute.')); x.net = true; throw x; } finally { clearTimeout(timer); }
}
async function api(method, path, body) {
  const get = method === 'GET', hold = !get && ME && canHold(method, path, body || {});
  if (hold && method === 'POST' && !body.client_ref) body.client_ref = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
  if (hold && QN) await flush();
  let x;
  try { if (hold && await waiting()) { const e = new Error(); e.net = true; throw e; } x = await send(method, path, body, get ? 15000 : 45000); }
  catch (e) {
    if (get) { const c = await cacheGet(path); if (c) { setOffline(true); return c; } }
    if (hold && e.net) return holdIt(method, path, body);
    if (e.net) setOffline(true);
    throw e;
  }
  setOffline(false);
  const { r, j } = x;
  if (r.status === 401 && TOKEN) { signOut(); throw new Error(j.error || t('Sign in again')); }
  if (!r.ok) { const e = new Error(t(j.error || 'Something went wrong')); e.upgrade = j.upgrade; e.readonly = j.readonly; throw e; }
  if (get && !path.startsWith('/api/owner')) cachePut(path, j);
  return j;
}
const queued = async () => ((await idbDo('queue', 'readonly', s => s.getAll())) || []).filter(q => ME && q.uid === ME.id);
const waiting = async () => (await queued()).some(q => !q.err);
async function holdIt(method, path, body) {
  const m = /^\/api\/work\/(\d+)(\/notes)?$/.exec(path);
  const c = m ? await cacheGet('/api/work/' + m[1]) : null;
  const label = method === 'POST' && !m ? body.title : m ? (c ? c.wo.title : '#' + m[1]) : t('Equipment status');
  const ok = await idbDo('queue', 'readwrite', s => s.add({ uid: ME.id, method, path, body, label, at: new Date().toISOString() }));
  if (ok == null) throw new Error(t('No signal, and this phone could not hold the change. Try again in a minute.'));
  if (c) { // show the change on this phone right away
    if (m[2]) c.wo.notes.push({ body: body.body, by: ME.name, at: new Date().toISOString(), kind: 'note' });
    else { for (const [k, v] of Object.entries(body)) if (v !== undefined) c.wo[k] = k === 'assigned_to' && v ? +v : v; if (body.status === 'done') c.wo.completed_at = new Date().toISOString(); }
    await cachePut('/api/work/' + m[1], c);
  }
  setOffline(true); await netBar(); return { held: true };
}
function flush() {
  if (FLUSHING) return FLUSHING;
  return FLUSHING = (async () => {
    let n = 0, bad = 0;
    for (const q of (await queued()).filter(q => !q.err)) {
      let x; try { x = await send(q.method, q.path, q.body, 45000); } catch (e) { break; }
      if (x.r.status === 401 || x.r.status === 429) break;
      if (x.r.ok) { await idbDo('queue', 'readwrite', s => s.delete(q.id)); n++; }
      else { q.err = x.j.error || 'Something went wrong'; bad++; await idbDo('queue', 'readwrite', s => s.put(q)); }
    }
    if (n) setOffline(false);
    await netBar();
    if (bad) toast(t('One change could not be sent. Tap the bar at the top.'), 5000); else if (n) toast(n + ' ' + t(n === 1 ? 'saved change sent' : 'saved changes sent'));
    return n;
  })().finally(() => { FLUSHING = null; });
}
async function trySend() { if (!ME || !QN) return; const n = await flush(); if (n && /^#(today|work)(\?|$)/.test(location.hash) && !$('sheets').children.length) render(); }
function setOffline(v) { if (v !== OFFLINE) { OFFLINE = v; netBar(); } }
async function netBar() {
  const q = await queued(), bad = q.filter(x => x.err).length; QN = q.length;
  $('net').innerHTML = q.length ? `<button class="net ${bad ? 'bad' : ''}" onclick="heldSheet()">${bad ? `${bad} ${t(bad === 1 ? 'change needs a look' : 'changes need a look')}` : `${q.length} ${t(q.length === 1 ? 'change waiting to send' : 'changes waiting to send')}`} ›</button>`
    : OFFLINE ? `<div class="net">${t('No signal. Showing what this phone saved.')}</div>` : '';
}
async function heldSheet() {
  const q = await queued();
  sheet(t('Waiting to send'), `<p class="mid" style="margin-top:0">${t('Saved on this phone. They send by themselves when you have signal.')}</p>
    <div class="list">${q.map(x => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${esc(x.label)}</div><div class="s">${fmtD(x.at)}</div>${x.err ? `<div class="err">${esc(t(x.err))}</div>` : ''}</div>${x.err ? `<button class="btn ghost sm" data-rm="${x.id}">${t('Discard')}</button>` : ''}</div>`).join('')}</div>
    <button class="btn full" id="fl">${t('Try again now')}</button>`, (s, close, bg) => {
    s('#fl').onclick = async () => { for (const x of q.filter(x => x.err)) { delete x.err; await idbDo('queue', 'readwrite', st => st.put(x)); } close(); await flush(); render(); };
    bg.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { if (!confirm(t('Discard this change? It was never sent.'))) return; await idbDo('queue', 'readwrite', st => st.delete(+b.dataset.rm)); close(); netBar(); });
  });
}
window.addEventListener('online', trySend); window.addEventListener('offline', () => setOffline(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden) trySend(); });
setInterval(trySend, 30000);
// Keep the lists the new-work form needs, and my open jobs, ready for no signal.
async function warm() {
  if (OFFLINE || isStaff()) return;
  try { const [w] = await Promise.all(['/api/work?status=open', '/api/assets', '/api/buildings', '/api/today', '/api/pm', isMgr() ? '/api/team/assignable' : '/api/config'].map(p => api('GET', p)));
    for (const x of w.work.filter(x => x.assigned_to === ME.id || x.priority === 'emergency').slice(0, 15)) await api('GET', '/api/work/' + x.id); } catch (e) {}
}
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, 0)}-${String(d.getDate()).padStart(2, 0)}`;

function toast(msg, ms = 2600) { const el = $('toast'); el.textContent = msg; el.classList.remove('hide'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hide'), ms); }
function fail(e) { toast(e.message, 4200); if (e.upgrade) setTimeout(() => go('upgrade'), 900); }
const fmtD = d => { if (!d) return ''; const x = new Date(d.length === 10 ? d + 'T12:00:00' : d.replace(' ', 'T') + (d.includes('Z') || d.includes('+') ? '' : 'Z')); return isNaN(x) ? d : x.toLocaleDateString(LANG === 'es' ? 'es' : 'en-US', { month: 'short', day: 'numeric', year: x.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }); };
const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const ago = d => { const days = Math.floor((Date.now() - new Date(d.replace(' ', 'T') + 'Z')) / 864e5); return days <= 0 ? t('today') : days === 1 ? t('yesterday') : days + ' ' + t('days ago'); };
const STATUS = { open: 'Open', in_progress: 'In progress', on_hold: 'On hold', done: 'Done', cancelled: 'Cancelled' };
const PRI = { emergency: 'Emergency', high: 'High', normal: 'Normal', low: 'Low' };
const ROLE = { admin: 'Admin', manager: 'Manager', tech: 'Technician', staff: 'Department staff', viewer: 'View only' };
const pill = (cls, txt) => `<span class="pill ${esc(cls)}">${esc(t(txt))}</span>`;

// Photos are shrunk on the phone before upload.
function readImage(file, max = 1280, type = 'image/jpeg', q = 0.72) {
  return new Promise((res, rej) => {
    if (!file) return res(null);
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL(type, q)); };
    img.onerror = () => rej(new Error(t('That photo could not be read')));
    img.src = url;
  });
}

/* ---------------- theme ---------------- */
function lum(hex) { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
function applyTheme(c1, c2) {
  const r = document.documentElement.style;
  r.setProperty('--c1', c1 || '#17325C'); r.setProperty('--c2', c2 || '#B8963E');
  r.setProperty('--c1-ink', lum(c1 || '#17325C') > .45 ? '#121B2A' : '#fff');
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = c1 || '#17325C';
}
function logoHtml(c, cls = '') { return c && c.logo ? `<img src="${esc(c.logo)}" alt="" class="${cls}">` : `<span class="mono ${cls}">${esc(initials(c ? c.name : 'IQ'))}</span>`; }

/* ---------------- sheets ---------------- */
function sheet(title, html, mount) {
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog"><div class="hd"><h3>${esc(title)}</h3><button class="x" aria-label="${t('Close')}">✕</button></div><div class="bd">${html}</div></div>`;
  bg.querySelector('.x').onclick = () => bg.remove();
  bg.onclick = e => { if (e.target === bg) bg.remove(); };
  $('sheets').appendChild(bg);
  const q = s => bg.querySelector(s);
  if (mount) mount(q, () => bg.remove(), bg);
  return bg;
}
const closeSheets = () => { $('sheets').innerHTML = ''; };
function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.l = btn.textContent; btn.textContent = t('Saving...'); } else if (btn.dataset.l) btn.textContent = btn.dataset.l; }

/* ---------------- boot ---------------- */
async function boot() {
  try { CFG = await api('GET', '/api/config'); } catch (e) { CFG = { tiers: [], types: [], buildingTemplates: [], limits: {} }; }
  const h = location.hash.slice(1);
  if (h.startsWith('reset/')) return showReset(h.slice(6));
  if (!TOKEN) return h === 'demo' ? startDemo() : showAuth(h === 'signup' ? 'up' : 'in');
  if (h === 'demo' || h === 'signup') history.replaceState(null, '', location.pathname);
  try { await loadMe(); } catch (e) { if (e.net && TOKEN) { authBox(`<h3>${t('No signal')}</h3><p class="mid">${t('Open the app once with a connection and it will work without one after that.')}</p><button class="btn full" onclick="boot()">${t('Try again')}</button>`); return; } if (!ME) showAuth(); return; }
  $('authView').classList.add('hide'); $('authView').innerHTML = ''; $('appView').classList.remove('hide');
  if (ME.must_change) mustChangeSheet();
  if (!location.hash) history.replaceState(null, '', isStaff() ? '#work' : (!CLUB.setup_done && isMgr() ? '#setup' : '#today'));
  render(); await netBar(); trySend(); setTimeout(warm, 1500);
}
async function loadMe() {
  const r = await api('GET', '/api/me'); ME = r.user; CLUB = r.club; IN_APP_BILLING = r.billingInApp && !ANDROID;
  if (ME.lang && ME.lang !== LANG) { LANG = ME.lang; store.set('ciqs_lang', LANG); }
  document.documentElement.lang = LANG;
  applyTheme(CLUB.color1, CLUB.color2); chrome();
}
function chrome() {
  $('logo').innerHTML = logoHtml(CLUB); $('clubName').textContent = CLUB.name; $('avBtn').textContent = initials(ME.name);
  $('edition').textContent = CLUB.plan === 'starter' ? 'Starter' : CLUB.plan === 'pro' ? 'Pro' : 'Plant';
  document.title = CLUB.name + ' · Clubhouse IQ';
  let b = '';
  if (CLUB.demo) b = `<div class="banner trial"><span>${t('Sample club. Change anything you like. It is deleted after 24 hours.')}</span><button class="btn sm acc" onclick="leaveDemo()">${t('Start free trial')}</button></div>`;
  else if (CLUB.dedicated_url) b = `<div class="banner moved"><span>${t('Your club has moved up to the full Clubhouse IQ.')}</span><a class="btn sm" href="${esc(CLUB.dedicated_url)}">${t('Open it')}</a></div>`;
  else if (CLUB.access !== 'full') b = `<div class="banner ro"><span>${CLUB.status === 'trialing' ? t('Your free trial has ended. Everything is saved and you can still view and export it.') : t('The subscription needs attention. You can still view and export everything.')}</span>${ME.role === 'admin' ? `<button class="btn sm" onclick="go('billing')">${t(IN_APP_BILLING ? 'Subscribe' : 'Details')}</button>` : ''}</div>`;
  else if (CLUB.status === 'trialing' && !CLUB.comped && CLUB.trial_days_left <= 10 && ME.role === 'admin') b = `<div class="banner trial"><span>${CLUB.trial_days_left} ${t('days left in your free trial.')}</span><button class="btn sm acc" onclick="go('billing')">${t(IN_APP_BILLING ? 'Subscribe' : 'Details')}</button></div>`;
  $('banner').innerHTML = b;
  const I = {
    today: '<path d="M3.5 11 12 4l8.5 7M5.5 9.5V20h13V9.5M10 20v-5.5h4V20"/>',
    work: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4.5V3.6c0-.6.5-1.1 1.1-1.1h3.8c.6 0 1.1.5 1.1 1.1v.9M9 10.5h6M9 14.5h6M9 18h3.5"/>',
    equip: '<circle cx="12" cy="13" r="8"/><path d="M12 13l3.6-3.6M12 5v1.6M5.6 13H4M20 13h-1.6M9.5 2.5h5"/>',
    pm: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8.5 14.5l2 2 4-4"/>',
    request: '<path d="M12 5v14M5 12h14"/>',
    more: '<circle cx="5.5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18.5" cy="12" r="1.5"/>'
  };
  const items = isStaff() ? [['work', 'My requests'], ['request', 'New request'], ['more', 'More']]
    : [['today', 'Today'], ['work', 'Work'], ['equip', 'Equipment'], ['pm', 'PM'], ['more', 'More']];
  $('bar').innerHTML = items.map(([k, l]) => `<a href="#${k === 'request' ? 'work/new' : k}" data-k="${k}"><svg viewBox="0 0 24 24">${I[k]}</svg>${t(l)}${k === 'work' ? '<span class="bdg hide" id="woBdg"></span>' : ''}</a>`).join('');
}
function showAuth(mode = 'in') {
  applyTheme(); $('appView').classList.add('hide'); const v = $('authView'); v.classList.remove('hide');
  v.innerHTML = `<div class="auth"><div class="box">
    <div class="mark"><span class="mono">IQ</span><div><b>Clubhouse <em>IQ</em></b><div class="dim sm">${t('Maintenance for golf and country clubs')}</div></div></div>
    <div class="tabs"><button data-m="in" class="${mode === 'in' ? 'on' : ''}">${t('Sign in')}</button><button data-m="up" class="${mode === 'up' ? 'on' : ''}">${t('Start free trial')}</button></div>
    <form id="af">${mode === 'up' ? `
      <label class="f"><span>${t('Club name')}</span><input type="text" name="club" required autocomplete="organization" placeholder="${t('Pine Hills Country Club')}"></label>
      <label class="f"><span>${t('City and state')}</span><input type="text" name="city" placeholder="Austin, TX"></label>
      <label class="f"><span>${t('Your name')}</span><input type="text" name="name" required autocomplete="name"></label>` : ''}
      <label class="f"><span>${t('Email')}</span><input type="email" name="email" required autocomplete="email"></label>
      <label class="f"><span>${t('Password')}</span><input type="password" name="password" required minlength="${mode === 'up' ? 8 : 1}" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"></label>
      ${mode === 'in' ? `<a href="#" id="fgt" class="sm">${t('Forgot password?')}</a>` : ''}
      <div class="err" id="aerr"></div>
      <button class="btn full" type="submit">${mode === 'up' ? t('Start my') + ' ' + (CFG.trialDays || 30) + t('-day trial') : t('Sign in')}</button>
      ${mode === 'up' ? `<p class="dim xs" style="margin:10px 0 0">${t('No card needed to start. By signing up you agree to the')} <a href="/terms">${t('terms')}</a> ${t('and')} <a href="/privacy">${t('privacy policy')}</a>.</p>` : ''}
    </form>
    <button class="btn alt full" id="demoBtn" style="margin-top:10px">${t('Look around a sample club')}</button></div>
    <div class="foot"><a href="#" id="langBtn">${LANG === 'es' ? 'English' : 'Español'}</a> · <a href="/privacy">${t('Privacy')}</a> · <a href="/support">${t('Help')}</a></div></div>`;
  v.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showAuth(b.dataset.m));
  $('demoBtn').onclick = e => startDemo(e.target);
  if ($('fgt')) $('fgt').onclick = e => { e.preventDefault(); showForgot($('af').email.value); };
  $('langBtn').onclick = e => { e.preventDefault(); LANG = LANG === 'es' ? 'en' : 'es'; store.set('ciqs_lang', LANG); showAuth(mode); };
  $('af').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; $('aerr').textContent = '';
    try {
      if (mode === 'up') { f.lang = LANG; try { f.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (x) {} }
      const r = await api('POST', mode === 'up' ? '/api/signup' : '/api/login', f);
      TOKEN = r.token; store.set('ciqs_token', TOKEN); location.hash = ''; boot();
    } catch (x) { $('aerr').textContent = x.message; btn.disabled = false; }
  };
}
function signOut() { TOKEN = null; ME = null; store.set('ciqs_token', null); idbDo('cache', 'readwrite', s => s.clear()); QN = 0; $('net').innerHTML = ''; closeSheets(); history.replaceState(null, '', '/app'); showAuth(); }
async function startDemo(btn) {
  if (btn) btn.disabled = true;
  try { const r = await api('POST', '/api/demo', { lang: LANG }); TOKEN = r.token; store.set('ciqs_token', TOKEN); location.hash = ''; boot(); }
  catch (e) { if (btn) { btn.disabled = false; toast(e.message, 4200); } else { showAuth('up'); $('aerr').textContent = e.message; } }
}
const leaveDemo = () => { signOut(); showAuth('up'); };
const authBox = html => { applyTheme(); $('appView').classList.add('hide'); const v = $('authView'); v.classList.remove('hide');
  v.innerHTML = `<div class="auth"><div class="box"><div class="mark"><span class="mono">IQ</span><div><b>Clubhouse <em>IQ</em></b><div class="dim sm">${t('Maintenance for golf and country clubs')}</div></div></div>${html}</div></div>`; };
function showForgot(email = '') {
  authBox(`<h3 style="margin:0 0 6px">${t('Reset your password')}</h3><div id="fb">${CFG.mail === false ? `<p class="mid">${t('Ask an admin at your club. They can give you a temporary password under More, then Team.')}</p>${CFG.support ? `<p class="mid">${t('If you are the only admin, email')} <a href="mailto:${esc(CFG.support)}">${esc(CFG.support)}</a>.</p>` : ''}` : `<form id="ff"><p class="mid" style="margin-top:0">${t("We'll email you a link to pick a new one.")}</p>
    <label class="f"><span>${t('Email')}</span><input type="email" name="email" required autocomplete="email" value="${esc(email)}"></label><div class="err" id="aerr"></div><button class="btn full">${t('Email me a link')}</button></form>`}</div>
    <button class="btn ghost full" style="margin-top:8px" onclick="showAuth()">${t('Back to sign in')}</button>`);
  if ($('ff')) $('ff').onsubmit = async e => { e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
    try { await api('POST', '/api/forgot', Object.fromEntries(new FormData(e.target))); $('fb').innerHTML = `<p class="mid">${t('If that email has an account, a link is on its way. It works for one hour.')}</p>`; } catch (x) { $('aerr').textContent = x.message; b.disabled = false; } };
}
function showReset(token) {
  authBox(`<form id="rf"><h3 style="margin:0 0 10px">${t('Pick your password')}</h3><label class="f"><span>${t('New password')}</span><input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
    <div class="err" id="aerr"></div><button class="btn full">${t('Save password')}</button></form><button class="btn ghost full" style="margin-top:8px" onclick="showForgot()">${t('Get a new link')}</button>`);
  $('rf').onsubmit = async e => { e.preventDefault(); try { const r = await api('POST', '/api/reset', { token, password: new FormData(e.target).get('password') }); TOKEN = r.token; store.set('ciqs_token', TOKEN); location.hash = ''; boot(); } catch (x) { $('aerr').textContent = x.message; } };
}

function mustChangeSheet() {
  sheet(t('Pick your password'), `<p class="mid">${t('You signed in with a temporary password. Pick your own to keep going.')}</p>
    <label class="f"><span>${t('New password')}</span><input type="password" id="np" minlength="8" autocomplete="new-password"></label><div class="err" id="perr"></div>
    <button class="btn full" id="pgo">${t('Save password')}</button>`, (q, close, bg) => {
    bg.onclick = null; q('.x').classList.add('hide');
    q('#pgo').onclick = async () => { try { const r = await api('POST', '/api/me/password', { next: q('#np').value }); TOKEN = r.token; store.set('ciqs_token', TOKEN); ME.must_change = false; close(); toast(t('Password saved')); } catch (e) { q('#perr').textContent = e.message; } };
  });
}

/* ---------------- router ---------------- */
function go(r) { location.hash = r; }
window.addEventListener('hashchange', () => { if (ME) render(); else if (/^#(reset\/|demo$)/.test(location.hash)) boot(); });
async function render() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, id] = path.split('/');
  const qs = new URLSearchParams(query || '');
  document.querySelectorAll('nav.bar a').forEach(a => a.classList.toggle('on', a.dataset.k === name || (name === 'work' && id === 'new' && a.dataset.k === 'request' && isStaff())));
  closeSheets(); window.scrollTo(0, 0);
  const v = $('view');
  const screens = { today: Today, work: id ? (id === 'new' ? WorkNew : WorkOne) : Work, equip: id ? EquipOne : Equip, pm: Pm, more: More, team: Team, buildings: Buildings,
    request: RequestPage, settings: Settings, billing: Billing, upgrade: Upgrade, export: Export, account: Account, owner: Owner, setup: Setup, import: Import };
  const fn = screens[name] || (isStaff() ? Work : Today);
  try { await fn(v, id, qs); } catch (e) { v.innerHTML = `<div class="card"><b>${t('Could not load this screen')}</b><div class="dim">${esc(e.message)}</div><button class="btn sm" style="margin-top:10px" onclick="render()">${t('Try again')}</button></div>`; }
  api('GET', '/api/work').then(r => { const n = r.work.filter(w => w.status === 'open' && (w.source === 'request' || w.assigned_to === ME.id)).length; const b = $('woBdg'); if (b) { b.textContent = n; b.classList.toggle('hide', !n || isStaff()); } }).catch(() => {});
}

/* ---------------- Today ---------------- */
async function Today(v) {
  const d = await api('GET', '/api/today');
  const h = new Date().getHours(), greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  v.innerHTML = `<h1>${t(greet)}, ${esc(ME.name.split(' ')[0])}</h1>
    <div class="grid3">
      ${stat(d.open, 'Open work orders', "go('work')")}
      ${stat(d.emergency, 'Urgent or high', "go('work')", d.emergency ? 'bad' : '')}
      ${stat(d.requests, 'New staff requests', "go('work')", d.requests ? 'warn' : '')}
      ${stat(d.pm_overdue, 'PM overdue', "go('pm')", d.pm_overdue ? 'bad' : '')}
      ${stat(d.pm_week, 'PM due this week', "go('pm')")}
      ${stat(d.done_30, 'Finished, last 30 days', "go('work?s=done')")}
    </div>
    ${d.down.length ? `<h2>${t('Equipment down')}</h2><div class="list">${d.down.map(a => `<div class="item" onclick="go('equip/${a.id}')"><span class="dot down"></span><span class="tag">${esc(a.tag)}</span><div class="grow t">${esc(a.name || '')}</div></div>`).join('')}</div>` : ''}
    <h2>${t('Needs attention')}</h2>
    <div class="list">${d.urgent.length ? d.urgent.map(woItem).join('') : `<div class="empty">${t('Nothing open. Nice work.')}</div>`}</div>
    <div class="row wrap" style="gap:8px;margin:4px 0 16px">
      <button class="btn" onclick="go('work/new')">${t('New work order')}</button>
      ${isShop() ? `<button class="btn alt" onclick="assetForm()">${t('Add equipment')}</button>` : ''}
      ${isMgr() ? `<button class="btn alt" onclick="go('request')">${t('Staff request page')}</button>` : ''}
    </div>
    <div class="card between" style="cursor:pointer" onclick="go('upgrade')">
      <div><b>${t('Catch it before anyone feels it')}</b><div class="dim sm">${t('Plant connects your building automation system, so a boiler or chiller alarm reaches your phone and becomes a work order in one tap. Pro adds AI diagnosis and life safety.')}</div></div><span class="pill pro">${t('Upgrade')}</span>
    </div>
    <div class="dim xs" style="text-align:center;margin-top:8px">${d.assets} ${t('assets')} · ${d.buildings} ${t('buildings')} · ${d.users} ${t('people')} · ${Math.round(d.hours_30 * 10) / 10} ${t('hours logged in 30 days')}</div>`;
}
const stat = (n, l, on, cls = '') => `<div class="stat ${cls}" onclick="${on}"><div class="n">${n}</div><div class="l">${t(l)}</div></div>`;
function woItem(w) {
  return `<div class="item" onclick="go('work/${w.id}')">
    <div class="grow"><div class="t two">${esc(w.title)}</div>
    <div class="s">${[w.asset_tag, w.building, w.location, w.requested_by && w.source === 'request' ? t('from') + ' ' + w.requested_by : '', w.assignee ? '→ ' + w.assignee : ''].filter(Boolean).map(esc).join(' · ')}</div>
    <div class="row wrap" style="gap:5px;margin-top:6px">${w.priority !== 'normal' ? pill(w.priority, PRI[w.priority]) : ''}${pill(w.status, STATUS[w.status])}${w.source === 'pm' ? pill('', 'PM') : w.source === 'request' ? pill('', 'Request') : ''}</div></div><span class="dim">›</span></div>`;
}

/* ---------------- Work ---------------- */
async function Work(v, id, qs) {
  const s = qs.get('s') || 'open';
  const r = await api('GET', '/api/work?status=' + (s === 'mine' ? 'open' : s));
  let list = r.work; if (s === 'mine') list = list.filter(w => w.assigned_to === ME.id);
  const chips = isStaff() ? [['open', 'Open'], ['done', 'Finished']] : [['open', 'Open'], ['mine', 'Mine'], ['done', 'Finished'], ['all', 'All']];
  v.innerHTML = `<h1>${t(isStaff() ? 'My requests' : 'Work orders')}</h1>
    <div class="chips">${chips.map(([k, l]) => `<span class="chip ${s === k ? 'on' : ''}" onclick="go('work?s=${k}')">${t(l)}</span>`).join('')}</div>
    <div class="list">${list.length ? list.map(woItem).join('') : `<div class="empty">${t('No work orders here.')}</div>`}</div>
    ${ME.role !== 'viewer' ? `<button class="fab" onclick="go('work/new')" aria-label="${t('New work order')}">+</button>` : ''}`;
}
async function WorkNew(v, id, qs) {
  const [b, a, tm] = await Promise.all([api('GET', '/api/buildings'), isStaff() ? { assets: [] } : api('GET', '/api/assets'), isMgr() ? api('GET', '/api/team/assignable') : { team: [] }]);
  const pre = qs.get('asset');
  v.innerHTML = `<h1>${t(isStaff() ? 'New request' : 'New work order')}</h1><form class="card" id="wf">
    <label class="f"><span>${t("What's wrong?")}</span><input type="text" name="title" required maxlength="160" placeholder="${t('Ice machine not making ice')}"></label>
    <label class="f"><span>${t('Details')}</span><textarea name="description" placeholder="${t('What you saw, when it started')}"></textarea></label>
    ${a.assets.length ? `<label class="f"><span>${t('Equipment (optional)')}</span><select name="asset_id"><option value="">${t('Not a specific unit')}</option>${a.assets.map(x => `<option value="${x.id}" ${String(x.id) === pre ? 'selected' : ''}>${esc(x.tag + (x.name ? ' · ' + x.name : '') + (x.building ? ' · ' + x.building : ''))}</option>`).join('')}</select></label>` : ''}
    <div class="grid2"><label class="f"><span>${t('Building')}</span><select name="building_id"><option value="">${t('Pick one')}</option>${b.buildings.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
    <label class="f"><span>${t('Where in it')}</span><input type="text" name="location" placeholder="${t("Men's locker room")}"></label></div>
    <div class="grid2"><label class="f"><span>${t('Priority')}</span><select name="priority">${Object.keys(PRI).map(k => `<option value="${k}" ${k === 'normal' ? 'selected' : ''}>${t(PRI[k])}</option>`).join('')}</select></label>
    ${isMgr() ? `<label class="f"><span>${t('Assign to')}</span><select name="assigned_to"><option value="">${t('Nobody yet')}</option>${tm.team.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>` : '<div></div>'}</div>
    <label class="f"><span>${t('Photo')}</span><div class="photo-in"><img id="pv" class="hide"><input type="file" accept="image/*" capture="environment" id="ph"></div></label>
    <div class="err" id="werr"></div><button class="btn full" type="submit">${t(isStaff() ? 'Send request' : 'Create work order')}</button></form>`;
  let photo = null;
  $('ph').onchange = async e => { try { photo = await readImage(e.target.files[0]); $('pv').src = photo; $('pv').classList.remove('hide'); } catch (x) { fail(x); } };
  $('wf').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); f.photo = photo; const btn = e.target.querySelector('button[type=submit]'); busy(btn, true);
    try { const r = await api('POST', '/api/work', f); toast(t(r.held ? 'Saved on this phone. It sends when you have signal.' : 'Saved')); go(r.held ? 'work' : 'work/' + r.wo.id); } catch (x) { $('werr').textContent = x.message; busy(btn, false); }
  };
}
async function WorkOne(v, id) {
  const { wo: w } = await api('GET', '/api/work/' + id);
  const tm = isMgr() ? await api('GET', '/api/team/assignable') : { team: [] };
  const checklist = (w.source === 'pm' ? w.description : '').split('\n').filter(Boolean);
  const open = !['done', 'cancelled'].includes(w.status);
  v.innerHTML = `<div class="between"><button class="btn ghost" onclick="history.back()">← ${t('Back')}</button><span class="dim sm">#${w.id} · ${t('code')} ${esc(w.track_code || '')}</span></div>
    <h1>${esc(w.title)}</h1>
    <div class="row wrap" style="gap:6px;margin:-6px 0 12px">${pill(w.status, STATUS[w.status])}${w.priority !== 'normal' ? pill(w.priority, PRI[w.priority]) : ''}${w.source === 'pm' ? pill('', 'PM') : w.source === 'request' ? pill('', 'Request') : ''}</div>
    <div class="card">
      ${w.asset_tag ? `<div class="between" style="margin-bottom:6px"><span><span class="tag">${esc(w.asset_tag)}</span> ${esc(w.asset_name || '')}</span><a href="#equip/${w.asset_id}" class="sm">${t('Equipment record')}</a></div>` : ''}
      <div class="mid sm">${[w.building, w.location].filter(Boolean).map(esc).join(' · ') || t('No location given')}</div>
      <div class="dim sm">${t('Opened')} ${fmtD(w.created_at)}${w.requested_by ? ' ' + t('by') + ' ' + esc(w.requested_by) : ''}${w.requester_contact ? ' · ' + esc(w.requester_contact) : ''}${w.due_date ? ' · ' + t('due') + ' ' + fmtD(w.due_date) : ''}</div>
      ${w.description && !checklist.length ? `<p style="white-space:pre-wrap;margin:10px 0 0">${esc(w.description)}</p>` : ''}
      ${w.photo ? `<img class="shot" style="margin-top:10px" src="${esc(w.photo)}" alt="">` : ''}
    </div>
    ${checklist.length ? `<h2>${t('Checklist')}</h2><div class="card"><ul class="cl">${checklist.map((c, i) => `<li><input type="checkbox" id="c${i}" ${open ? '' : 'checked disabled'}><label for="c${i}">${esc(c)}</label></li>`).join('')}</ul></div>` : ''}
    ${isShop() && open ? `<h2>${t('Work it')}</h2><div class="card">
      ${isMgr() ? `<label class="f"><span>${t('Assigned to')}</span><select id="asg"><option value="">${t('Nobody yet')}</option>${tm.team.map(u => `<option value="${u.id}" ${u.id === w.assigned_to ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : `<div class="mid sm" style="margin-bottom:10px">${t('Assigned to')}: <b>${esc(w.assignee || t('Nobody yet'))}</b></div>`}
      <div class="row wrap" style="gap:8px">
        ${w.status !== 'in_progress' ? `<button class="btn alt sm" data-st="in_progress">${t('Start')}</button>` : ''}
        ${w.status !== 'on_hold' ? `<button class="btn alt sm" data-st="on_hold">${t('On hold')}</button>` : ''}
        ${!w.assigned_to && !isMgr() ? `<button class="btn alt sm" id="take">${t('Take it')}</button>` : ''}
        <button class="btn sm acc" id="finish">${t('Finish')}</button>
        <button class="btn ghost sm right" data-st="cancelled">${t('Cancel it')}</button>
      </div></div>` : ''}
    ${!open ? `<h2>${t('Finished')}</h2><div class="card"><div class="dim sm">${fmtD(w.completed_at)}${w.hours ? ' · ' + w.hours + ' ' + t('hours') : ''}${w.signed_by ? ' · ' + t('signed') + ' ' + esc(w.signed_by) : ''}</div>
      ${w.resolution ? `<p style="white-space:pre-wrap;margin:8px 0 0">${esc(w.resolution)}</p>` : ''}${w.after_photo ? `<img class="shot" style="margin-top:10px" src="${esc(w.after_photo)}" alt="">` : ''}
      ${isShop() ? `<button class="btn alt sm" style="margin-top:10px" data-st="open">${t('Reopen')}</button>` : ''}</div>` : ''}
    <h2>${t('Notes')}</h2><div class="list">${w.notes.length ? w.notes.map(n => `<div class="item" style="cursor:default"><div class="grow"><div style="white-space:pre-wrap">${n.kind === 'status' ? '<i class="mid">' + t('Status') + ': ' + esc(t(STATUS[n.body] || n.body)) + '</i>' : esc(n.body)}</div><div class="s">${esc(n.by)} · ${fmtD(n.at)}</div></div></div>`).join('') : `<div class="empty">${t('No notes yet')}</div>`}</div>
    ${ME.role !== 'viewer' ? `<div class="row"><input type="text" id="nt" placeholder="${t('Add a note')}" class="grow"><button class="btn" id="ntb">${t('Add')}</button></div>` : ''}`;
  const upd = async body => { try { const r = await api('PUT', '/api/work/' + w.id, body); toast(t(r.held ? 'Saved on this phone. It sends when you have signal.' : 'Saved')); render(); } catch (e) { fail(e); } };
  v.querySelectorAll('[data-st]').forEach(b => b.onclick = () => upd({ status: b.dataset.st }));
  if ($('asg')) $('asg').onchange = e => upd({ assigned_to: e.target.value });
  if ($('take')) $('take').onclick = () => upd({ assigned_to: ME.id, status: 'in_progress' });
  if ($('ntb')) $('ntb').onclick = async () => { const b = $('nt').value.trim(); if (!b) return; try { await api('POST', `/api/work/${w.id}/notes`, { body: b }); render(); } catch (e) { fail(e); } };
  if ($('finish')) $('finish').onclick = () => sheet(t('Finish work order'), `
    <label class="f"><span>${t('What did you do?')}</span><textarea id="res" placeholder="${t('Replaced contactor, tested, running')}"></textarea></label>
    <div class="grid2"><label class="f"><span>${t('Hours')}</span><input type="number" id="hrs" step="0.25" min="0" inputmode="decimal"></label>
    <label class="f"><span>${t('Signed off by')}</span><input type="text" id="sig" value="${esc(ME.name)}"></label></div>
    <label class="f"><span>${t('After photo')}</span><div class="photo-in"><img id="apv" class="hide"><input type="file" accept="image/*" capture="environment" id="aph"></div></label>
    ${w.asset_id ? `<label class="check"><input type="checkbox" id="okst" checked> ${t('Equipment is running normally')}</label>` : ''}
    <div class="err" id="ferr"></div><button class="btn full acc" id="fgo">${t('Mark done')}</button>`, (q, close) => {
    let ap = null;
    q('#aph').onchange = async e => { ap = await readImage(e.target.files[0]); q('#apv').src = ap; q('#apv').classList.remove('hide'); };
    q('#fgo').onclick = async () => {
      try {
        await api('PUT', '/api/work/' + w.id, { status: 'done', resolution: q('#res').value, hours: q('#hrs').value, signed_by: q('#sig').value, after_photo: ap || undefined });
        if (w.asset_id && q('#okst') && q('#okst').checked) await api('PUT', '/api/assets/' + w.asset_id, { status: 'ok' }).catch(() => {});
        close(); toast(t('Done')); render();
      } catch (e) { q('#ferr').textContent = e.message; }
    };
  });
}

/* ---------------- Equipment ---------------- */
async function Equip(v, id, qs) {
  const [a, b] = await Promise.all([api('GET', '/api/assets'), api('GET', '/api/buildings')]);
  const bf = qs.get('b') || '';
  v.innerHTML = `<h1>${t('Equipment')}</h1>
    <input type="text" id="q" placeholder="${t('Search tag, name, make or model')}" style="margin-bottom:10px">
    <div class="chips"><span class="chip ${!bf ? 'on' : ''}" onclick="go('equip')">${t('All')}</span>${b.buildings.map(x => `<span class="chip ${bf == x.id ? 'on' : ''}" onclick="go('equip?b=${x.id}')">${esc(x.name)} <span class="dim">${x.assets}</span></span>`).join('')}</div>
    <div id="eqList"></div>
    <div class="dim xs" style="text-align:center">${a.assets.length} / ${CFG.limits.assets || 250} ${t('assets on Starter')}</div>
    ${isShop() ? `<button class="fab" onclick="assetForm()" aria-label="${t('Add equipment')}">+</button>` : ''}`;
  const draw = () => {
    const q = $('q').value.toLowerCase();
    const rows = a.assets.filter(x => (!bf || String(x.building_id) === bf) && (!q || [x.tag, x.name, x.manufacturer, x.model, x.type, x.location].join(' ').toLowerCase().includes(q)));
    const groups = {}; rows.forEach(x => (groups[x.building || t('No building')] = groups[x.building || t('No building')] || []).push(x));
    $('eqList').innerHTML = rows.length ? Object.entries(groups).map(([g, xs]) => `<h2>${esc(g)}</h2><div class="list">${xs.map(x => `<div class="item" onclick="go('equip/${x.id}')">
      <span class="dot ${esc(x.status)}"></span><span class="tag">${esc(x.tag)}</span><div class="grow"><div class="t">${esc(x.name || t(x.type))}</div><div class="s">${esc([x.name ? t(x.type) : '', x.manufacturer, x.model, x.location].filter(Boolean).join(' · ') || t('Make and model not filled in'))}</div></div>
      ${x.open ? `<span class="pill open">${x.open} ${t('open')}</span>` : ''}</div>`).join('')}</div>`).join('')
      : `<div class="card empty">${a.assets.length ? t('Nothing matches.') : t('No equipment yet. Tap + to add your first unit, or run setup from More.')}${isMgr() && !a.assets.length ? `<br><button class="btn alt sm" style="margin-top:12px" onclick="go('import')">${t('Import a list')}</button>` : ''}</div>`;
  };
  $('q').oninput = draw; draw();
}
async function EquipOne(v, id) {
  const { asset: a } = await api('GET', '/api/assets/' + id);
  const done = a.work.filter(w => w.status === 'done'), open = a.work.filter(w => !['done', 'cancelled'].includes(w.status));
  const age = a.install_date ? Math.floor((Date.now() - new Date(a.install_date)) / 3.156e10) : null;
  v.innerHTML = `<div class="between"><button class="btn ghost" onclick="history.back()">← ${t('Back')}</button>${isShop() ? `<button class="btn alt sm" id="edit">${t('Edit')}</button>` : ''}</div>
    <div class="card" style="border-left:5px solid var(--c2)">
      <div class="between"><span class="tag" style="font-size:15px">${esc(a.tag)}</span>
      ${isShop() ? `<select id="st" style="width:auto;padding:6px 10px;font-size:14px">${['ok', 'attention', 'down'].map(s => `<option value="${s}" ${a.status === s ? 'selected' : ''}>${t({ ok: 'Running', attention: 'Needs attention', down: 'Down' }[s])}</option>`).join('')}</select>` : `<span class="dot ${a.status}"></span>`}</div>
      <h1 style="margin:8px 0 2px">${esc(a.name || t(a.type))}</h1>${a.name ? `<div class="mid">${esc(t(a.type))}</div>` : ''}
      <div class="grid2 sm" style="margin-top:12px">
        ${[['Building', a.building], ['Location', a.location], ['Make', a.manufacturer], ['Model', a.model], ['Serial', a.serial], ['Installed', a.install_date ? fmtD(a.install_date) + (age != null ? ` (${age} ${t('yrs')})` : '') : '']].map(([l, val]) => `<div><div class="dim xs">${t(l)}</div><b>${esc(val || '—')}</b></div>`).join('')}
      </div>
      ${a.notes ? `<p class="sm" style="white-space:pre-wrap;margin:12px 0 0">${esc(a.notes)}</p>` : ''}
    </div>
    <div class="row wrap" style="gap:8px;margin-bottom:6px">
      ${ME.role !== 'viewer' ? `<button class="btn" onclick="go('work/new?asset=${a.id}')">${t('New work order')}</button>` : ''}
      <button class="btn alt" onclick="go('upgrade')"><span class="lock">${lockSvg}</span> ${t('AI diagnosis')}</button>
      <button class="btn alt" onclick="go('upgrade')"><span class="lock">${lockSvg}</span> ${t('Scan data plate')}</button>
    </div>
    <h2>${t('Open work')}</h2><div class="list">${open.length ? open.map(woItem).join('') : `<div class="empty">${t('None')}</div>`}</div>
    <h2>${t('Preventive maintenance')}</h2><div class="list">${a.pms.length ? a.pms.map(pmItem).join('') : `<div class="empty">${t('No PM on this unit.')}${isShop() && a.has_template ? ` <a href="#" id="stdpm">${t('Add the standard PM')}</a>` : ''}</div>`}</div>
    <h2>${t('Service history')}</h2><div class="list">${done.length ? done.map(w => `<div class="item" onclick="go('work/${w.id}')"><div class="grow"><div class="t">${esc(w.title)}</div><div class="s">${fmtD(w.completed_at)}${w.resolution ? ' · ' + esc(w.resolution) : ''}</div></div></div>`).join('') : `<div class="empty">${t('Nothing logged yet')}</div>`}</div>
    ${isMgr() ? `<button class="btn ghost sm" id="del" style="color:var(--bad)">${t('Delete this equipment')}</button>` : ''}`;
  if ($('st')) $('st').onchange = async e => { try { await api('PUT', '/api/assets/' + a.id, { status: e.target.value }); toast(t('Saved')); } catch (x) { fail(x); } };
  if ($('edit')) $('edit').onclick = () => assetForm(a);
  if ($('stdpm')) $('stdpm').onclick = async e => { e.preventDefault(); try { const r = await api('POST', `/api/assets/${a.id}/standard-pm`); toast(r.added + ' ' + t('PM tasks added')); render(); } catch (x) { fail(x); } };
  if ($('del')) $('del').onclick = async () => { if (!confirm(t('Delete this equipment and its PM? Work orders stay.'))) return; try { await api('DELETE', '/api/assets/' + a.id); go('equip'); } catch (x) { fail(x); } };
}
const lockSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
async function assetForm(a) {
  const b = await api('GET', '/api/buildings'); a = a || {};
  sheet(a.id ? t('Edit equipment') : t('Add equipment'), `<form id="af2">
    <label class="f"><span>${t('Type')}</span><select name="type">${CFG.types.map(x => `<option ${x === (a.type || '') ? 'selected' : ''} value="${esc(x)}">${esc(t(x))}</option>`).join('')}</select></label>
    <div class="grid2"><label class="f"><span>${t('Tag')}</span><input type="text" name="tag" value="${esc(a.tag || '')}" placeholder="${t('Automatic')}"></label>
    <label class="f"><span>${t('Name')}</span><input type="text" name="name" value="${esc(a.name || '')}" placeholder="${t('Ballroom air handler')}"></label></div>
    <div class="grid2"><label class="f"><span>${t('Building')}</span><select name="building_id"><option value="">—</option>${b.buildings.map(x => `<option value="${x.id}" ${x.id === a.building_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="f"><span>${t('Location')}</span><input type="text" name="location" value="${esc(a.location || '')}" placeholder="${t('Attic, east side')}"></label></div>
    <div class="grid2"><label class="f"><span>${t('Make')}</span><input type="text" name="manufacturer" value="${esc(a.manufacturer || '')}"></label>
    <label class="f"><span>${t('Model')}</span><input type="text" name="model" value="${esc(a.model || '')}"></label></div>
    <div class="grid2"><label class="f"><span>${t('Serial')}</span><input type="text" name="serial" value="${esc(a.serial || '')}"></label>
    <label class="f"><span>${t('Installed')}</span><input type="date" name="install_date" value="${esc(a.install_date || '')}"></label></div>
    <label class="f"><span>${t('Notes')}</span><textarea name="notes" placeholder="${t('Filter size, belt number, who services it')}">${esc(a.notes || '')}</textarea></label>
    ${a.id ? '' : `<label class="check on" style="margin-bottom:12px"><input type="checkbox" name="pm" checked> ${t('Add the standard PM for this type')}</label>`}
    <div class="err" id="eerr"></div><button class="btn full" type="submit">${t('Save')}</button></form>`, (q, close) => {
    q('#af2').onsubmit = async e => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); f.pm = !!f.pm;
      try { const r = a.id ? await api('PUT', '/api/assets/' + a.id, f) : await api('POST', '/api/assets', f); close(); toast(t('Saved')); a.id ? render() : go('equip/' + r.asset.id); }
      catch (x) { q('#eerr').textContent = x.message; if (x.upgrade) setTimeout(() => { close(); go('upgrade'); }, 1500); }
    };
  });
}

/* ---------------- PM ---------------- */
function pmItem(p) {
  const td = localDay(), late = p.next_due < td;
  return `<div class="item" onclick="pmForm(${p.id})"><div class="grow"><div class="t">${esc(p.title)}</div>
    <div class="s">${[p.asset_tag, p.building, t('every') + ' ' + p.freq_days + ' ' + t('days'), p.last_done ? t('last') + ' ' + fmtD(p.last_done) : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
    ${p.open_wo ? `<a class="pill open" href="#work/${p.open_wo}" onclick="event.stopPropagation()">${t('Work order open')}</a>` : ''}
    <span class="pill ${late ? 'high' : ''}">${fmtD(p.next_due)}</span></div>`;
}
let PM_CACHE = [];
async function Pm(v) {
  const r = await api('GET', '/api/pm'); PM_CACHE = r.pm;
  const in30 = localDay(new Date(Date.now() + 30 * 864e5));
  const grp = [['Overdue', r.pm.filter(p => p.next_due < r.today)], ['Next 30 days', r.pm.filter(p => p.next_due >= r.today && p.next_due <= in30)], ['Later', r.pm.filter(p => p.next_due > in30)]];
  v.innerHTML = `<h1>${t('Preventive maintenance')}</h1>
    <p class="dim sm" style="margin-top:-8px">${t('A work order opens by itself when each task comes due. Closing it sets the next date.')}</p>
    ${r.pm.length ? grp.filter(g => g[1].length).map(([l, xs]) => `<h2>${t(l)} <span class="dim">${xs.length}</span></h2><div class="list">${xs.map(pmItem).join('')}</div>`).join('') : `<div class="card empty">${t('No PM yet. Add equipment with the standard PM, or tap + to add a task.')}</div>`}
    <div class="card between" style="cursor:pointer;margin-top:14px" onclick="go('upgrade')"><div><b>${t('PM with readings and rounds')}</b><div class="dim sm">${t('Pro adds normal ranges that open repairs by themselves, walking rounds, QR tags and parts kits.')}</div></div><span class="pill pro">Pro</span></div>
    ${isShop() ? `<button class="fab" onclick="pmForm()" aria-label="${t('Add PM')}">+</button>` : ''}`;
}
async function pmForm(id) {
  const p = id ? PM_CACHE.find(x => x.id === id) || {} : {};
  const a = id ? { assets: [] } : await api('GET', '/api/assets');
  const ro = !isShop();
  sheet(id ? p.title : t('Add PM task'), `<form id="pf">
    ${id ? (p.asset_tag ? `<p class="mid" style="margin-top:0"><span class="tag">${esc(p.asset_tag)}</span> ${esc(p.asset_name || '')}</p>` : '') : `<label class="f"><span>${t('Equipment')}</span><select name="asset_id"><option value="">${t('Not a specific unit')}</option>${a.assets.map(x => `<option value="${x.id}">${esc(x.tag + (x.name ? ' · ' + x.name : ''))}</option>`).join('')}</select></label>`}
    <label class="f"><span>${t('Task')}</span><input type="text" name="title" required value="${esc(p.title || '')}" ${ro ? 'disabled' : ''}></label>
    <label class="f"><span>${t('Checklist, one step per line')}</span><textarea name="checklist" ${ro ? 'disabled' : ''}>${esc(p.checklist || '')}</textarea></label>
    <div class="grid3"><label class="f"><span>${t('Every (days)')}</span><input type="number" name="freq_days" min="1" value="${p.freq_days || 30}" ${ro ? 'disabled' : ''}></label>
    <label class="f"><span>${t('Next due')}</span><input type="date" name="next_due" value="${esc(p.next_due || '')}" ${ro ? 'disabled' : ''}></label>
    <label class="f"><span>${t('Open early (days)')}</span><input type="number" name="lead_days" min="0" value="${p.lead_days ?? 7}" ${ro ? 'disabled' : ''}></label></div>
    <div class="err" id="perr"></div>
    ${ro ? '' : `<button class="btn full" type="submit">${t('Save')}</button>${id ? `<button class="btn ghost full" type="button" id="pdel" style="color:var(--bad);margin-top:6px">${t('Stop this PM')}</button>` : ''}`}</form>`, (q, close) => {
    q('#pf').onsubmit = async e => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); f.active = true;
      try { id ? await api('PUT', '/api/pm/' + id, f) : await api('POST', '/api/pm', f); close(); toast(t('Saved')); render(); } catch (x) { q('#perr').textContent = x.message; }
    };
    if (q('#pdel')) q('#pdel').onclick = async () => { if (!confirm(t('Stop this PM task?'))) return; await api('DELETE', '/api/pm/' + id); close(); render(); };
  });
}

/* ---------------- More ---------------- */
function More(v) {
  const tile = (href, title, sub, show = true) => show ? `<a href="${href}"><b>${t(title)}</b><span>${t(sub)}</span></a>` : '';
  const locked = (title, tier, sub) => `<a href="#upgrade" class="locked"><b>${t(title)} <span class="pill ${tier}">${tier === 'pro' ? 'Pro' : 'Plant'}</span></b><span>${t(sub)}</span></a>`;
  v.innerHTML = `<div class="card row"><span class="av" style="cursor:default">${esc(initials(ME.name))}</span><div class="grow"><b>${esc(ME.name)}</b><div class="dim sm">${esc(ME.email)} · ${t(ROLE[ME.role])}</div></div></div>
    <h2>${t('Club')}</h2><div class="menu">
      ${tile('#team', 'Team', 'People and roles', isMgr())}
      ${tile('#buildings', 'Buildings', 'Add, rename, remove', isMgr())}
      ${tile('#request', 'Request page and signs', 'QR signs for staff', isMgr())}
      ${tile('#settings', 'Club look', 'Name, logo, colors', isMgr())}
      ${tile('#setup', 'Setup guide', 'Buildings and equipment in minutes', isMgr())}
      ${tile('#import', 'Import a list', 'Bring in equipment from a spreadsheet', isMgr())}
      ${tile('#billing', 'Billing', 'Trial and subscription', ME.role === 'admin')}
      ${tile('#export', 'Export', 'Spreadsheets and backup', isMgr())}
    </div>
    ${isStaff() ? '' : `<h2>${t('More with Pro and Plant')}</h2><div class="menu">
      ${locked('AI diagnosis', 'pro', 'Troubleshoot with your history')}
      ${locked('Life safety', 'pro', 'Extinguishers, exit lights, AEDs')}
      ${locked('Kitchen logs', 'pro', 'Temps and inspector binder')}
      ${locked('Capital plan', 'pro', '10-year replacement budget')}
      ${locked('Central plant', 'plant', 'Live BAS readings and alarms')}
      ${locked('3D property map', 'plant', 'Every building, live status')}
    </div>`}
    <h2>${t('You')}</h2><div class="menu">
      ${tile('#account', 'My account', 'Password, delete account')}
      <a href="#" id="langT"><b>${LANG === 'es' ? 'English' : 'Español'}</b><span>${t('Switch language')}</span></a>
      ${tile('#owner', 'Owner console', 'All clubs and upgrade requests', ME.owner)}
      <a href="/support" target="_blank"><b>${t('Help')}</b><span>${t('Support and contact')}</span></a>
      <a href="#" id="so"><b>${t('Sign out')}</b><span>${esc(CLUB.name)}</span></a>
    </div>`;
  $('so').onclick = e => { e.preventDefault(); if (QN && !confirm(t('Some changes have not been sent yet. They stay on this phone until you sign in here again. Sign out?'))) return; signOut(); };
  $('langT').onclick = async e => { e.preventDefault(); LANG = LANG === 'es' ? 'en' : 'es'; store.set('ciqs_lang', LANG); ME.lang = LANG; api('POST', '/api/me/lang', { lang: LANG }).catch(() => {}); chrome(); render(); };
}

/* ---------------- Team ---------------- */
async function Team(v) {
  const r = await api('GET', '/api/team');
  v.innerHTML = `<button class="btn ghost" onclick="go('more')">← ${t('More')}</button><h1>${t('Team')}</h1>
    <div class="list">${r.team.map(u => `<div class="item" data-u="${u.id}"><span class="av" style="width:34px;height:34px;font-size:12px;cursor:pointer;${u.active ? '' : 'opacity:.4'}">${esc(initials(u.name))}</span>
      <div class="grow"><div class="t">${esc(u.name)}${u.active ? '' : ' <span class="dim">(' + t('off') + ')</span>'}</div><div class="s">${esc(u.email)} · ${u.last_login ? t('last in') + ' ' + ago(u.last_login) : t('never signed in')}</div></div>${pill('', ROLE[u.role])}</div>`).join('')}</div>
    <div class="dim xs" style="text-align:center">${r.team.length} / ${CFG.limits.users || 10} ${t('users on Starter')}</div>
    <button class="fab" id="addU" aria-label="${t('Add person')}">+</button>`;
  const roles = Object.keys(ROLE).filter(k => k !== 'admin' || ME.role === 'admin');
  $('addU').onclick = () => sheet(t('Add person'), `<form id="uf"><label class="f"><span>${t('Name')}</span><input type="text" name="name" required></label>
    <label class="f"><span>${t('Email')}</span><input type="email" name="email" required></label>
    <div class="grid2"><label class="f"><span>${t('Role')}</span><select name="role">${roles.map(k => `<option value="${k}" ${k === 'tech' ? 'selected' : ''}>${t(ROLE[k])}</option>`).join('')}</select></label>
    <label class="f"><span>${t('Language')}</span><select name="lang"><option value="en">English</option><option value="es">Español</option></select></label></div>
    <p class="dim sm">${t('Technicians work orders and PM. Department staff (kitchen, golf, tennis, pool) send requests and see their own. View only sees everything and changes nothing.')}</p>
    <div class="err" id="uerr"></div><button class="btn full">${t('Add')}</button></form>`, (q, close) => {
    q('#uf').onsubmit = async e => {
      e.preventDefault();
      try { const res = await api('POST', '/api/team', Object.fromEntries(new FormData(e.target))); close(); tempSheet(res.temp, res.emailed); render(); }
      catch (x) { q('#uerr').textContent = x.message; }
    };
  });
  v.querySelectorAll('[data-u]').forEach(el => el.onclick = () => {
    const u = r.team.find(x => x.id === +el.dataset.u);
    sheet(u.name, `<label class="f"><span>${t('Name')}</span><input type="text" id="un" value="${esc(u.name)}"></label>
      <label class="f"><span>${t('Role')}</span><select id="ur">${Object.keys(ROLE).map(k => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${t(ROLE[k])}</option>`).join('')}</select></label>
      <label class="check ${u.active ? 'on' : ''}" style="margin-bottom:12px"><input type="checkbox" id="ua" ${u.active ? 'checked' : ''}> ${t('Account is on')}</label>
      <div class="err" id="uerr"></div><button class="btn full" id="us">${t('Save')}</button>
      <div class="row" style="margin-top:8px"><button class="btn alt sm grow" id="urs">${t('Reset password')}</button><button class="btn ghost sm grow" id="urm" style="color:var(--bad)">${t('Remove from team')}</button></div>`, (q, close) => {
      const put = async extra => api('PUT', '/api/team/' + u.id, Object.assign({ name: q('#un').value, role: q('#ur').value, active: q('#ua').checked }, extra));
      q('#us').onclick = async () => { try { await put(); close(); render(); } catch (x) { q('#uerr').textContent = x.message; } };
      q('#urs').onclick = async () => { try { const res = await put({ reset: true }); close(); tempSheet(res.temp, false); } catch (x) { q('#uerr').textContent = x.message; } };
      q('#urm').onclick = async () => { if (!confirm(t('Remove this person? Their open work goes back to unassigned.'))) return; try { await api('DELETE', '/api/team/' + u.id); close(); render(); } catch (x) { q('#uerr').textContent = x.message; } };
    });
  });
}
function tempSheet(temp, emailed) {
  sheet(t('Temporary password'), `<p>${emailed ? t('We emailed them a sign-in link. Here is the temporary password too, in case:') : t('Give them this temporary password. They pick their own when they sign in:')}</p>
    <div class="card" style="font-size:24px;font-weight:800;text-align:center;letter-spacing:1px" data-noi18n>${esc(temp)}</div>
    <p class="dim sm">${t('Sign-in address')}: <b>${esc(location.origin)}/app</b></p>`);
}

/* ---------------- Buildings ---------------- */
async function Buildings(v) {
  const r = await api('GET', '/api/buildings');
  v.innerHTML = `<button class="btn ghost" onclick="go('more')">← ${t('More')}</button><h1>${t('Buildings')}</h1>
    <div class="list">${r.buildings.length ? r.buildings.map(b => `<div class="item" data-b="${b.id}"><div class="grow"><div class="t">${esc(b.name)}</div><div class="s">${b.assets} ${t('assets')} · ${b.open} ${t('open work orders')}</div></div><span class="dim">›</span></div>`).join('') : `<div class="empty">${t('No buildings yet')}</div>`}</div>
    <div class="row"><input type="text" id="nb" placeholder="${t('New building name')}" class="grow"><button class="btn" id="ab">${t('Add')}</button></div>`;
  $('ab').onclick = async () => { const n = $('nb').value.trim(); if (!n) return; try { await api('POST', '/api/buildings', { name: n }); render(); } catch (e) { fail(e); } };
  v.querySelectorAll('[data-b]').forEach(el => el.onclick = () => {
    const b = r.buildings.find(x => x.id === +el.dataset.b);
    sheet(b.name, `<label class="f"><span>${t('Name')}</span><input type="text" id="bn" value="${esc(b.name)}"></label><div class="err" id="berr"></div>
      <button class="btn full" id="bs">${t('Save')}</button><button class="btn ghost full" id="bd" style="color:var(--bad);margin-top:6px">${t('Delete building')}</button>`, (q, close) => {
      q('#bs').onclick = async () => { try { await api('PUT', '/api/buildings/' + b.id, { name: q('#bn').value }); close(); render(); } catch (x) { q('#berr').textContent = x.message; } };
      q('#bd').onclick = async () => { if (!confirm(t('Delete this building? Its equipment stays, with no building.'))) return; await api('DELETE', '/api/buildings/' + b.id); close(); render(); };
    });
  });
}

/* ---------------- Request page and signs ---------------- */
async function RequestPage(v) {
  const url = location.origin + '/r/' + CLUB.req_code;
  const b = await api('GET', '/api/buildings');
  v.innerHTML = `<button class="btn ghost noprint" onclick="go('more')">← ${t('More')}</button><h1 class="noprint">${t('Staff request page')}</h1>
    <div class="card noprint"><p style="margin-top:0">${t('Kitchen, golf, tennis and pool staff report problems here with no login. Each request lands in Work with a tracking code.')}</p>
      <div class="row wrap"><input type="text" readonly value="${esc(url)}" id="ru" class="grow" style="min-width:200px"><button class="btn alt" id="cp">${t('Copy')}</button><a class="btn alt" href="${esc(url)}" target="_blank">${t('Open')}</a></div>
      <div class="row wrap" style="margin-top:12px;gap:8px"><button class="btn" id="pr1">${t('Print one sign')}</button>${b.buildings.length ? `<button class="btn alt" id="prb">${t('Print a sign for each building')}</button>` : ''}</div></div>
    <div id="signs"></div>`;
  $('cp').onclick = () => { $('ru').select(); try { navigator.clipboard.writeText(url); } catch (e) { document.execCommand('copy'); } toast(t('Copied')); };
  const sign = name => `<div style="page-break-after:always;text-align:center;padding:40px 20px;border:3px solid var(--c1);border-radius:22px;margin:0 auto 24px;max-width:560px;background:#fff">
      <div style="display:flex;justify-content:center;margin-bottom:10px">${CLUB.logo ? `<img src="${esc(CLUB.logo)}" style="height:90px">` : ''}</div>
      <div style="font-size:30px;font-weight:800;color:var(--c1)">${esc(CLUB.name)}</div>${name ? `<div style="font-size:20px;color:var(--mid);font-weight:700">${esc(name)}</div>` : ''}
      <div style="font-size:34px;font-weight:800;margin:22px 0 4px">${t('Something broken?')}</div><div style="font-size:20px;color:var(--mid)">${t('Scan to tell maintenance')}</div>
      <img src="/api/qr?text=${encodeURIComponent(url)}" style="width:290px;height:290px;margin:20px auto">
      <div style="font-size:15px;color:var(--dim)">${esc(url)}</div><div style="font-size:17px;margin-top:10px;font-weight:600">¿Algo descompuesto? Escanee para avisar a mantenimiento.</div></div>`;
  const pr = names => { $('signs').innerHTML = names.map(sign).join(''); 
    if (!ANDROID) return setTimeout(() => window.print(), 400);
    // The Android app prints from its own report window.
    const w = window.open('', '_blank'); if (!w) return;
    w.document.write(`<!DOCTYPE html><html><head><base href="${location.origin}/"><meta name="viewport" content="width=device-width"><title>${esc(CLUB.name)}</title><link rel="stylesheet" href="/app.css"><style>:root{--c1:${esc(CLUB.color1)};--c2:${esc(CLUB.color2)}}body{background:#fff;padding:12px}</style></head><body>${names.map(sign).join('')}</body></html>`); w.document.close(); $('signs').innerHTML = ''; };
  $('pr1').onclick = () => pr(['']);
  if ($('prb')) $('prb').onclick = () => pr(b.buildings.map(x => x.name));
}

/* ---------------- Club look ---------------- */
const PALETTES = [['Navy and brass', '#17325C', '#B8963E'], ['Forest and gold', '#0B4D2C', '#C9A227'], ['Burgundy and cream', '#6B1D2A', '#C8A96A'], ['Black and silver', '#1B1D21', '#8C96A3'],
  ['Hunter and white', '#1E4D3A', '#7FA88F'], ['Royal and red', '#1D3E8C', '#C3333A'], ['Charcoal and teal', '#2A2F36', '#1F8A86'], ['Maroon and gray', '#5C1E2E', '#9AA1A9']];
function lookForm(q, state) {
  const draw = () => {
    q('#sw').innerHTML = PALETTES.map(([n, a, b]) => `<div class="sw ${state.color1 === a && state.color2 === b ? 'on' : ''}" data-a="${a}" data-b="${b}"><div class="pair"><span style="background:${a}"></span><span style="background:${b}"></span></div>${t(n)}</div>`).join('');
    q('#sw').querySelectorAll('.sw').forEach(s => s.onclick = () => { state.color1 = s.dataset.a; state.color2 = s.dataset.b; q('#c1').value = state.color1; q('#c2').value = state.color2; applyTheme(state.color1, state.color2); draw(); });
    q('#lg').innerHTML = state.logo ? `<img src="${esc(state.logo)}" style="height:72px;border-radius:10px;border:1px solid var(--edge);background:#fff;padding:4px">` : `<span class="mono" style="width:72px;height:72px;border-radius:14px;background:var(--c1);font-size:22px">${esc(initials(CLUB.name))}</span>`;
  };
  q('#c1').value = state.color1; q('#c2').value = state.color2;
  q('#c1').oninput = e => { state.color1 = e.target.value; applyTheme(state.color1, state.color2); draw(); };
  q('#c2').oninput = e => { state.color2 = e.target.value; applyTheme(state.color1, state.color2); draw(); };
  q('#lf').onchange = async e => { try { state.logo = await readImage(e.target.files[0], 320, 'image/png'); if (state.logo.length > 390000) state.logo = await readImage(e.target.files[0], 240, 'image/webp', .85); draw(); } catch (x) { fail(x); } };
  q('#lr').onclick = e => { e.preventDefault(); state.logo = ''; draw(); };
  draw();
}
const lookHtml = () => `<label class="f"><span>${t('Club logo or crest')}</span><div class="row"><span id="lg"></span><div class="grow"><input type="file" accept="image/png,image/jpeg,image/webp" id="lf"><a href="#" id="lr" class="sm">${t('Remove')}</a></div></div></label>
  <label class="f"><span>${t('Club colors')}</span><div class="swatches" id="sw"></div></label>
  <div class="grid2"><label class="f"><span>${t('Main color')}</span><input type="color" id="c1" style="width:100%;height:44px;border:none;background:none"></label><label class="f"><span>${t('Accent color')}</span><input type="color" id="c2" style="width:100%;height:44px;border:none;background:none"></label></div>`;
function Settings(v) {
  const st = { color1: CLUB.color1, color2: CLUB.color2, logo: CLUB.logo };
  v.innerHTML = `<button class="btn ghost" onclick="go('more')">← ${t('More')}</button><h1>${t('Club look')}</h1><div class="card">
    <label class="f"><span>${t('Club name')}</span><input type="text" id="cn" value="${esc(CLUB.name)}"></label>
    <label class="f"><span>${t('City and state')}</span><input type="text" id="cc" value="${esc(CLUB.city)}"></label>
    ${lookHtml()}<div class="err" id="serr"></div><button class="btn full" id="ss">${t('Save')}</button></div>`;
  const q = s => v.querySelector(s); lookForm(q, st);
  $('ss').onclick = async () => { try { const r = await api('PUT', '/api/club', { name: $('cn').value, city: $('cc').value, color1: st.color1, color2: st.color2, logo: st.logo }); CLUB = r.club; chrome(); toast(t('Saved')); } catch (x) { $('serr').textContent = x.message; } };
}

/* ---------------- Setup guide ---------------- */
let SETUP = { step: 0 };
async function Setup(v) {
  if (!isMgr()) return go('today');
  const steps = ['Your look', 'Buildings', 'Equipment', 'Ready'];
  const s = SETUP.step;
  const head = `<div class="steps">${steps.map((x, i) => `<i class="${i <= s ? 'on' : ''}"></i>`).join('')}</div><div class="dim sm">${t('Step')} ${s + 1} ${t('of')} 4 · ${t(steps[s])}</div>`;
  const nav = (back, next, nextLbl = 'Next') => `<div class="row" style="margin-top:14px">${back ? `<button class="btn alt" id="bk">${t('Back')}</button>` : ''}<button class="btn grow" id="nx">${t(nextLbl)}</button></div>
    <div style="text-align:center;margin-top:10px"><a href="#" id="skip" class="sm dim">${t('Skip setup for now')}</a></div>`;
  const wire = (onNext) => {
    if ($('bk')) $('bk').onclick = () => { SETUP.step--; render(); };
    $('nx').onclick = async () => { const b = $('nx'); busy(b, true); try { if (onNext) await onNext(); SETUP.step++; render(); } catch (x) { fail(x); busy(b, false); } };
    $('skip').onclick = async e => { e.preventDefault(); await api('PUT', '/api/club', { setup_done: true }); CLUB.setup_done = true; go('today'); };
  };
  if (s === 0) {
    const st = { color1: CLUB.color1, color2: CLUB.color2, logo: CLUB.logo };
    v.innerHTML = `<h1>${t('Welcome to Clubhouse IQ')}</h1>${head}<div class="card" style="margin-top:12px"><p style="margin-top:0">${t('Make it yours. Your logo and colors go on every screen, the request page and the QR signs.')}</p>${lookHtml()}</div>${nav(false)}`;
    lookForm(sel => v.querySelector(sel), st);
    wire(async () => { const r = await api('PUT', '/api/club', { color1: st.color1, color2: st.color2, logo: st.logo }); CLUB = r.club; chrome(); });
  } else if (s === 1) {
    const have = (await api('GET', '/api/buildings')).buildings.map(b => b.name);
    const pick = new Set(have.length ? have : ['Clubhouse', 'Golf Shop', 'Cart Barn', 'Maintenance Shop', 'Pool House']);
    v.innerHTML = `<h1>${t('Your buildings')}</h1>${head}<div class="card" style="margin-top:12px"><p style="margin-top:0">${t('Check the ones you have. Add any others below. You can rename them later.')}</p>
      <div class="grid2" id="bl"></div><div class="row" style="margin-top:12px"><input type="text" id="ob" placeholder="${t('Another building')}" class="grow"><button class="btn alt" id="oba">${t('Add')}</button></div></div>${nav(true)}`;
    const all = [...new Set([...CFG.buildingTemplates, ...have])];
    const draw = () => { $('bl').innerHTML = all.map(n => `<label class="check ${pick.has(n) ? 'on' : ''}"><input type="checkbox" value="${esc(n)}" ${pick.has(n) ? 'checked' : ''} ${have.includes(n) ? 'disabled' : ''}>${esc(t(n))}</label>`).join('');
      $('bl').querySelectorAll('input').forEach(i => i.onchange = () => { i.checked ? pick.add(i.value) : pick.delete(i.value); draw(); }); };
    $('oba').onclick = () => { const n = $('ob').value.trim(); if (n) { all.push(n); pick.add(n); $('ob').value = ''; draw(); } };
    draw();
    wire(async () => { const names = [...pick].filter(n => !have.includes(n)).map(n => t(n)); if (names.length) await api('POST', '/api/buildings', { names }); });
  } else if (s === 2) {
    const b = (await api('GET', '/api/buildings')).buildings;
    const common = ['Air handling unit (AHU)', 'Rooftop / package unit', 'Split system / air handler', 'Ductless mini-split', 'Water heater', 'Exhaust fan', 'Walk-in cooler / freezer', 'Ice machine', 'Boiler (loop heat)', 'Chiller', 'Pool equipment', 'Generator'];
    SETUP.counts = SETUP.counts || {};
    v.innerHTML = `<h1>${t('Equipment')}</h1>${head}<div class="card" style="margin-top:12px"><p style="margin-top:0">${t('Rough counts are fine. Each unit gets a tag (AHU-1, AHU-2...). Fill in make, model and serial later from the nameplate.')}</p>
      <label class="f"><span>${t('Building')}</span><select id="sb">${b.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label><div id="ct"></div>
      <label class="check on" style="margin-top:12px"><input type="checkbox" id="spm" checked> ${t('Set up standard preventive maintenance for all of it')}</label>
      <p class="sm" style="margin-bottom:0">${t('Already have a list?')} <a href="#import">${t('Import it from a spreadsheet')}</a></p></div>${nav(true, true, 'Create equipment')}`;
    const key = () => $('sb').value;
    const draw = () => { const c = SETUP.counts[key()] = SETUP.counts[key()] || {};
      $('ct').innerHTML = `<div class="list">${common.map(ty => `<div class="item" style="cursor:default"><div class="grow t">${esc(t(ty))}</div><div class="counter"><button data-d="-1" data-t="${esc(ty)}">−</button><b>${c[ty] || 0}</b><button data-d="1" data-t="${esc(ty)}">+</button></div></div>`).join('')}</div>`;
      $('ct').querySelectorAll('button').forEach(x => x.onclick = () => { c[x.dataset.t] = Math.max(0, Math.min(50, (c[x.dataset.t] || 0) + +x.dataset.d)); draw(); }); };
    if (b.length) { $('sb').onchange = draw; draw(); } else $('ct').innerHTML = `<div class="dim">${t('Add a building first.')}</div>`;
    wire(async () => {
      const items = []; Object.entries(SETUP.counts).forEach(([bid, c]) => Object.entries(c).forEach(([type, count]) => count && items.push({ building: +bid, type, count })));
      if (items.length) { const r = await api('POST', '/api/setup/quick', { items, pm: $('spm').checked }); SETUP.made = r; SETUP.counts = {}; }
    });
  } else {
    const r = await api('PUT', '/api/club', { setup_done: true }); CLUB = r.club;
    v.innerHTML = `<h1>${t("You're set up")}</h1>${head}<div class="card" style="margin-top:12px">
      ${SETUP.made ? `<p style="margin-top:0"><b>${SETUP.made.made}</b> ${t('pieces of equipment and')} <b>${SETUP.made.pms}</b> ${t('PM tasks created.')}</p>` : ''}
      <p>${t('Next:')}</p><div class="list">
        <div class="item" onclick="go('team')"><div class="grow"><div class="t">${t('Add your team')}</div><div class="s">${t('Techs, managers and department staff')}</div></div>›</div>
        <div class="item" onclick="go('request')"><div class="grow"><div class="t">${t('Print the request signs')}</div><div class="s">${t('Staff scan and report, no login')}</div></div>›</div>
        <div class="item" onclick="go('equip')"><div class="grow"><div class="t">${t('Fill in nameplates')}</div><div class="s">${t('Make, model, serial, install date')}</div></div>›</div>
      </div><button class="btn full" onclick="go('today')">${t('Go to Today')}</button></div>`;
    SETUP = { step: 0 };
  }
}

/* ---------------- Import a list ---------------- */
function Import(v) {
  if (!isMgr()) return go('equip');
  v.innerHTML = `<button class="btn ghost" onclick="history.back()">← ${t('Back')}</button><h1>${t('Import your equipment list')}</h1>
    <div class="card"><p style="margin-top:0">${t('Copy the rows from Excel or Google Sheets and paste them here, with the column names on top. Or pick a CSV file.')}</p>
      <label class="f"><span>${t('Your list')}</span><textarea id="csv" style="min-height:150px;font-size:14px;white-space:pre;overflow:auto" placeholder="Tag, Name, Type, Building, Make, Model, Serial, Installed"></textarea></label>
      <input type="file" id="cf" accept=".csv,.tsv,.txt,text/csv,text/plain">
      <p class="dim sm">${t('Columns it knows: tag, name, type, building, location, make, model, serial, installed, notes. Only a tag or a name is required.')}</p>
      <div class="err" id="ierr"></div><button class="btn full" id="chk">${t('Check the list')}</button></div><div id="pre"></div>`;
  $('cf').onchange = async e => { const f = e.target.files[0]; if (f) { if (/\.xlsx?$/i.test(f.name)) { $('ierr').textContent = t('Save it as CSV first, or paste the rows.'); return; } $('csv').value = await f.text(); $('chk').click(); } };
  $('csv').oninput = () => { $('pre').innerHTML = ''; };
  $('chk').onclick = async () => {
    $('ierr').textContent = ''; $('pre').innerHTML = '';
    try {
      const csv = $('csv').value, r = await api('POST', '/api/assets/import', { csv });
      $('pre').innerHTML = `<h2>${r.count} ${t('units ready to add')}</h2><div class="list">${r.sample.map(s => `<div class="item" style="cursor:default"><span class="tag">${esc(s.tag || t('Auto'))}</span><div class="grow"><div class="t">${esc(s.name || t(s.type))}</div><div class="s">${esc([t(s.type), s.building].filter(Boolean).join(' · '))}</div></div></div>`).join('')}${r.count > 5 ? `<div class="item dim" style="cursor:default">+ ${r.count - 5} ${t('more')}</div>` : ''}</div>
        <div class="card sm mid">${r.new_buildings.length ? `<div>${t('New buildings')}: <b>${r.new_buildings.map(esc).join(', ')}</b></div>` : ''}${r.duplicates.length ? `<div>${t('Skipped, tag already used')}: <b>${r.duplicates.map(esc).join(', ')}</b></div>` : ''}${r.ignored.length ? `<div>${t('Columns left out')}: <b>${r.ignored.map(esc).join(', ')}</b></div>` : ''}
        <label class="check on" style="margin:10px 0"><input type="checkbox" id="ipm" checked> ${t('Set up standard preventive maintenance for all of it')}</label>
        <button class="btn full acc" id="igo" ${r.count ? '' : 'disabled'}>${t('Add them')}</button></div>`;
      $('igo').onclick = async () => { busy($('igo'), true); try { const x = await api('POST', '/api/assets/import', { csv, go: true, pm: $('ipm').checked }); toast(x.added + ' ' + t('units added')); go('equip'); } catch (e) { fail(e); busy($('igo'), false); } };
    } catch (e) { $('ierr').textContent = e.message; if (e.upgrade) fail(e); }
  };
}

/* ---------------- Billing ---------------- */
async function Billing(v, id, qs) {
  if (ME.role !== 'admin') return go('more');
  const b = await api('GET', '/api/billing');
  if (qs.get('ok')) { toast(t('Thank you. Your subscription is starting.'), 4000); setTimeout(async () => { await loadMe(); }, 2500); }
  const status = CLUB.comped ? t('Complimentary') : CLUB.status === 'active' ? t('Active') : CLUB.status === 'trialing' ? (CLUB.access === 'full' ? CLUB.trial_days_left + ' ' + t('days left in free trial') : t('Trial ended')) : CLUB.status === 'past_due' ? t('Payment failed') : t('Not active');
  const web = IN_APP_BILLING && b.inApp;
  v.innerHTML = `<button class="btn ghost" onclick="go('more')">← ${t('More')}</button><h1>${t('Billing')}</h1>
    <div class="card"><div class="between"><div><div class="dim sm">${t('Plan')}</div><b style="font-size:20px">Starter</b></div><span class="pill ${CLUB.access === 'full' ? 'done' : 'high'}">${esc(status)}</span></div>
    ${CLUB.period_end && CLUB.status === 'active' ? `<div class="dim sm" style="margin-top:6px">${t('Renews')} ${fmtD(CLUB.period_end)} · ${t(b.interval === 'year' ? 'Yearly' : 'Monthly')}</div>` : ''}</div>
    ${!web ? `<div class="card"><p style="margin:0">${t("Your club's subscription is managed on the Clubhouse IQ website. Sign in there as the admin to start or change it.")}</p></div>` :
      !b.ready ? `<div class="card dim">${t('Billing is not turned on for this server yet.')}</div>` :
      CLUB.status === 'active' || b.has_customer && CLUB.status !== 'trialing' ? `<button class="btn full" id="portal">${t('Manage subscription, card and invoices')}</button>` :
      `<div class="card"><p style="margin-top:0">${t('Subscribe now and keep the rest of your trial free. Cancel any time.')}</p>
        <div class="grid2"><button class="btn" id="m">${t('Monthly')}${b.price_label.month ? ' · ' + esc(b.price_label.month) : ''}</button>${b.annual ? `<button class="btn acc" id="y">${t('Yearly')}${b.price_label.year ? ' · ' + esc(b.price_label.year) : ''}</button>` : ''}</div></div>
        ${b.has_customer ? `<button class="btn ghost full" id="portal">${t('Invoices and card')}</button>` : ''}`}
    <div class="card between" style="cursor:pointer" onclick="go('upgrade')"><div><b>${t('Moving up to Pro or Plant?')}</b><div class="dim sm">${t('Those are set up with you. Send a request and we will reach out.')}</div></div><span class="pill pro">${t('Upgrade')}</span></div>`;
  const goTo = async (p, body) => { try { const r = await api('POST', p, body); location.href = r.url; } catch (e) { fail(e); } };
  if ($('m')) $('m').onclick = () => goTo('/api/billing/checkout', { interval: 'month' });
  if ($('y')) $('y').onclick = () => goTo('/api/billing/checkout', { interval: 'year' });
  if ($('portal')) $('portal').onclick = () => goTo('/api/billing/portal');
}

/* ---------------- Upgrade showcase ---------------- */
function Upgrade(v) {
  const tiers = CFG.tiers || [], show = CFG.showcase;
  const cur = CLUB.plan || 'starter';
  v.innerHTML = `<button class="btn ghost" onclick="history.back()">← ${t('Back')}</button><h1>${t('Grow into the full Clubhouse IQ')}</h1>
    <p class="mid" style="margin-top:-6px">${t('Pro and Plant are the full app, built and run every day at a private club with a central plant, older buildings and a golf operation.')} ${show ? t('Tap "See it" on any feature to try it in the live showcase.') : ''}</p>
    <div class="tiers">${tiers.map(ti => `<div class="tier ${ti.key === cur ? 'cur' : ti.key === 'pro' ? 'hi' : ''}">
      <div class="between"><h3>${esc(ti.name)}</h3>${ti.key === cur ? pill('done', 'Your plan') : ti.key !== 'starter' ? pill(ti.key, ti.key === 'pro' ? 'Pro' : 'Plant') : ''}</div>
      <div class="tl">${esc(t(ti.tagline))}</div>
      ${IN_APP_BILLING && ti.price ? `<div style="margin:-6px 0 10px"><b style="font-size:20px">${esc(t(ti.price))}</b> <span class="dim xs">${esc(t(ti.priceYear))}</span></div>` : ''}
      ${ti.story ? `<div class="sm" style="background:var(--soft);border-left:3px solid var(--c2);padding:9px 11px;border-radius:8px;margin-bottom:10px">${esc(t(ti.story))}</div>` : ''}
      ${ti.key !== 'starter' ? `<div class="dim xs" style="margin:-6px 0 8px">${t(ti.key === 'pro' ? 'Everything in Starter, plus:' : 'Everything in Pro, plus:')}</div>` : ''}
      <ul>${ti.features.map(f => { const x = typeof f === 'string' ? { t: f } : f; return `<li><span class="ck">✓</span><span>${esc(t(x.t))}</span>${show && x.demo ? `<a href="${esc(show)}/#${esc(x.demo)}" target="_blank" rel="noopener">${t('See it')} ›</a>` : ''}</li>`; }).join('')}</ul>
      ${ti.key === 'starter' ? '' : `<button class="btn full ${ti.key === 'pro' ? 'acc' : ''}" data-tier="${ti.key}">${ti.key === 'plant' ? t('Book a consultation') : t('Talk to us about') + ' ' + esc(ti.name)}</button>`}
      ${show && ti.key !== 'starter' ? `<a class="btn ghost full sm" style="margin-top:4px" href="${esc(show)}/#${ti.key === 'plant' ? 'plant' : 'today'}" target="_blank" rel="noopener">${t('Open the live showcase')}</a>` : ''}
    </div>`).join('')}</div>
    <div class="card" style="margin-top:14px"><b>${t('How moving up works')}</b><ol class="sm mid" style="margin:8px 0 0;padding-left:20px">
      <li>${t('Send a request. We set up your club on the full app.')}</li><li>${t('Everything you entered here comes with you: buildings, equipment, work orders, PM, history and logins.')}</li>
      <li>${t('For Plant, we survey your building automation system and install the gateway on site.')}</li></ol></div>`;
  v.querySelectorAll('[data-tier]').forEach(b => b.onclick = () => sheet(b.dataset.tier === 'plant' ? t('Book a consultation') : t('Talk to us about') + ' Pro', `
    <p class="mid" style="margin-top:0">${t('We will reach out to')} <b>${esc(ME.email)}</b>.</p>
    <label class="f"><span>${t('Phone (optional)')}</span><input type="tel" id="uph"></label>
    <label class="f"><span>${t('Anything we should know?')}</span><textarea id="unt" placeholder="${t(b.dataset.tier === 'plant' ? 'BAS brand, chiller and boiler, how many buildings' : 'What you want to do that Starter can\'t')}"></textarea></label>
    <div class="err" id="uerr"></div><button class="btn full acc" id="ugo">${t('Send request')}</button>`, (q, close) => {
    q('#ugo').onclick = async () => { try { await api('POST', '/api/upgrade', { tier: b.dataset.tier, phone: q('#uph').value, note: q('#unt').value }); close(); toast(t('Request sent. We will be in touch.'), 4000); } catch (e) { q('#uerr').textContent = e.message; } };
  }));
}

/* ---------------- Export ---------------- */
function Export(v) {
  if (ANDROID) { v.innerHTML = `<button class="btn ghost" onclick="go('more')">← ${t('More')}</button><h1>${t('Export')}</h1><div class="card"><p style="margin:0">${t('Spreadsheets and backups download on a computer. Sign in there at')} <b>${esc(location.host)}</b></p></div>`; return; }
  const dl = async (p, name) => { try { const r = await fetch(p, { headers: { Authorization: 'Bearer ' + TOKEN } }); if (!r.ok) throw new Error((await r.json()).error); const b = await r.blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = (r.headers.get('content-disposition') || '').split('filename=')[1]?.replace(/"/g, '') || name; a.click(); } catch (e) { fail(e); } };
  v.innerHTML = `<button class="btn ghost" onclick="go('more')">← ${t('More')}</button><h1>${t('Export')}</h1>
    <div class="card"><b>${t('Spreadsheets')}</b><div class="dim sm">${t('Open in Excel or Google Sheets.')}</div><div class="row wrap" style="gap:8px;margin-top:10px">
      <button class="btn alt sm" data-x="assets">${t('Equipment')}</button><button class="btn alt sm" data-x="work">${t('Work orders')}</button><button class="btn alt sm" data-x="pm">${t('PM schedule')}</button></div></div>
    ${ME.role === 'admin' ? `<div class="card"><b>${t('Full backup')}</b><div class="dim sm">${t('One file with everything, in the format the full Clubhouse IQ (Pro and Plant) reads. Keep a copy, or send it when you move up.')}</div>
      <button class="btn sm" style="margin-top:10px" id="xp">${t('Download backup')}</button></div>` : ''}`;
  v.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dl('/api/export/csv/' + b.dataset.x, b.dataset.x + '.csv'));
  if ($('xp')) $('xp').onclick = () => dl('/api/export/pro', 'clubhouse-iq-backup.db');
}

/* ---------------- Account ---------------- */
function Account(v) {
  v.innerHTML = `<button class="btn ghost" onclick="go('more')">← ${t('More')}</button><h1>${t('My account')}</h1>
    <div class="card"><b>${t('Change password')}</b>
      <label class="f" style="margin-top:10px"><span>${t('Current password')}</span><input type="password" id="op" autocomplete="current-password"></label>
      <label class="f"><span>${t('New password')}</span><input type="password" id="np2" minlength="8" autocomplete="new-password"></label>
      <div class="err" id="aerr2"></div><button class="btn" id="cpw">${t('Save password')}</button></div>
    <div class="card"><b style="color:var(--bad)">${t('Delete')}</b><p class="dim sm">${t('Deleting your account removes your sign-in. Work you logged stays with the club under your name.')}${ME.role === 'admin' ? ' ' + t('As an admin you can also delete the whole club and all of its data. That cannot be undone.') : ''}</p>
      <label class="f"><span>${t('Your password, to confirm')}</span><input type="password" id="dp" autocomplete="current-password"></label><div class="err" id="derr"></div>
      <div class="row wrap" style="gap:8px"><button class="btn alt" id="da" style="color:var(--bad)">${t('Delete my account')}</button>${ME.role === 'admin' ? `<button class="btn bad" id="dc">${t('Delete the club and all data')}</button>` : ''}</div></div>`;
  $('cpw').onclick = async () => { try { const r = await api('POST', '/api/me/password', { current: $('op').value, next: $('np2').value }); TOKEN = r.token; store.set('ciqs_token', TOKEN); toast(t('Password saved')); $('op').value = $('np2').value = ''; } catch (e) { $('aerr2').textContent = e.message; } };
  const del = async club => { if (!confirm(t(club ? 'Delete the whole club and every record? This cannot be undone.' : 'Delete your account?'))) return;
    try { await api('POST', '/api/account/delete', { password: $('dp').value, club }); toast(t('Deleted')); setTimeout(signOut, 900); } catch (e) { $('derr').textContent = e.message; } };
  $('da').onclick = () => del(false); if ($('dc')) $('dc').onclick = () => del(true);
}

/* ---------------- Owner console ---------------- */
async function Owner(v) {
  if (!ME.owner) return go('more');
  const [r, L] = await Promise.all([api('GET', '/api/owner/clubs'), api('GET', '/api/owner/leads')]);
  const st = c => c.comped ? 'Comped' : c.status === 'trialing' ? (new Date(c.trial_ends) > new Date() ? 'Trial to ' + fmtD(c.trial_ends) : 'Trial ended') : c.status;
  v.innerHTML = `<button class="btn ghost" onclick="go('more')">← More</button><h1>Owner console</h1>
    <div class="grid3">${stat(r.clubs.length, 'Clubs', '')}${stat(r.clubs.filter(c => c.status === 'active').length, 'Paying', '')}${stat(r.requests.filter(x => x.status === 'new').length, 'New upgrade requests', '', 'warn')}</div>
    <h2>Website inquiries</h2><div class="list">${L.leads.length ? L.leads.map(x => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${esc(x.club)}</div>
      <div class="s">${esc(x.name)} · <a href="mailto:${esc(x.email)}">${esc(x.email)}</a>${x.phone ? ' · ' + esc(x.phone) : ''}${x.plan ? ' · ' + esc(x.plan) : ''} · ${fmtD(x.created_at)}</div>${x.note ? `<div class="sm mid" style="white-space:pre-wrap">${esc(x.note)}</div>` : ''}</div>
      ${x.status === 'new' ? `<button class="btn sm alt" data-ld="${x.id}">Mark handled</button>` : pill('done', 'Handled')}</div>`).join('') : '<div class="empty">None yet</div>'}</div>
    <h2>Upgrade requests</h2><div class="list">${r.requests.length ? r.requests.map(x => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${esc(x.club_name)} → ${x.tier === 'pro' ? 'Pro' : 'Plant'}</div>
      <div class="s">${esc(x.name)} · <a href="mailto:${esc(x.email)}">${esc(x.email)}</a>${x.phone ? ' · ' + esc(x.phone) : ''} · ${fmtD(x.created_at)}</div>${x.note ? `<div class="sm mid" style="white-space:pre-wrap">${esc(x.note)}</div>` : ''}</div>
      ${x.status === 'new' ? `<button class="btn sm alt" data-rq="${x.id}">Mark handled</button>` : pill('done', 'Handled')}</div>`).join('') : '<div class="empty">None yet</div>'}</div>
    <h2>Clubs</h2><div class="list">${r.clubs.map(c => `<div class="item" data-c="${c.id}"><div class="grow"><div class="t">${esc(c.name)} <span class="dim">${esc(c.city || '')}</span></div>
      <div class="s">${esc(st(c))} · ${c.plan} · ${c.users} users · ${c.assets} assets · ${c.work} WOs · seen ${c.last_seen ? ago(c.last_seen) : 'never'}</div></div>›</div>`).join('')}</div>`;
  v.querySelectorAll('[data-ld]').forEach(b => b.onclick = async () => { await api('PUT', '/api/owner/leads/' + b.dataset.ld); render(); });
  v.querySelectorAll('[data-rq]').forEach(b => b.onclick = async () => { await api('PUT', '/api/owner/requests/' + b.dataset.rq, { status: 'done' }); render(); });
  v.querySelectorAll('[data-c]').forEach(el => el.onclick = () => { const c = r.clubs.find(x => x.id === +el.dataset.c);
    sheet(c.name, `<div class="grid2"><button class="btn alt" data-ext="14">+14 trial days</button><button class="btn alt" data-ext="30">+30 trial days</button></div>
      <label class="check ${c.comped ? 'on' : ''}" style="margin:12px 0"><input type="checkbox" id="cmp" ${c.comped ? 'checked' : ''}> Complimentary (no billing)</label>
      <label class="f"><span>Plan</span><select id="pl">${['starter', 'pro', 'plant'].map(p => `<option ${p === c.plan ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label class="f"><span>Moved to (full app address, shows a banner)</span><input type="text" id="du" value="${esc(c.dedicated_url || '')}" placeholder="https://club-name.onrender.com"></label>
      <button class="btn full" id="osv">Save</button>`, (q, close) => {
      const put = b => api('PUT', '/api/owner/clubs/' + c.id, b).then(() => { close(); render(); }).catch(fail);
      q('#osv').onclick = () => put({ comped: q('#cmp').checked, plan: q('#pl').value, dedicated_url: q('#du').value });
      bgAll(q, '[data-ext]', b => put({ extend_days: +b.dataset.ext }));
    }); });
}
function bgAll(q, s, fn) { q(s) && q(s).parentNode.querySelectorAll(s).forEach(b => b.onclick = () => fn(b)); }

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
