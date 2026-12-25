const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const QRCode = require('qrcode');
const { db } = require('./db');
const { EQUIPMENT_TYPES, BUILDING_TEMPLATES, PM_TEMPLATES, TIERS, LIMITS } = require('./catalog');
const billing = require('./billing');
const mail = require('./mail');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.set('trust proxy', 1);
const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production';
const TRIAL_DAYS = +(process.env.TRIAL_DAYS || 30);
const OWNER_EMAILS = String(process.env.OWNER_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
// The full Clubhouse IQ app running in demo mode. Pro and Plant features open
// there so a club can try them before upgrading. Never point this at a club's
// live data.
const SHOWCASE_URL = (process.env.SHOWCASE_URL || '').replace(/\/$/, '');
const SALES_EMAIL = process.env.SALES_EMAIL || '';
const APP_NAME = 'Clubhouse IQ';
if (JWT_SECRET === 'change-me-in-production') {
  if (process.env.RENDER) { console.error('JWT_SECRET is not set. Refusing to start.'); process.exit(1); }
  console.log('\n  JWT_SECRET is not set. Fine on your own computer, never on a real server.\n');
}

// Stripe needs the raw body to check its signature, so its route goes first.
app.post('/api/stripe/webhook', express.raw({ type: '*/*', limit: '1mb' }), billing.webhook);
app.use(express.json({ limit: '8mb' }));

/* ================= helpers ================= */
const ROLES = ['admin', 'manager', 'tech', 'staff', 'viewer'];
const isMgr = u => u.role === 'admin' || u.role === 'manager';
const isShop = u => isMgr(u) || u.role === 'tech';
const clean = (s, n = 500) => String(s == null ? '' : s).trim().slice(0, n);
// Links in email use the server's own address, never the one a request claims.
const baseUrl = req => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
const newCode = (n = 8) => crypto.randomBytes(n).toString('base64url').replace(/[-_]/g, '').slice(0, n).toUpperCase();

function today(tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/Chicago' }).format(new Date()); }
  catch (e) { return new Date().toISOString().slice(0, 10); }
}
function addDays(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

// What a club can do right now: 'full', or 'readonly' when the trial ran out
// or the card failed. Read-only clubs can still see and export everything.
function access(club) {
  if (!club) return 'none';
  if (club.comped) return 'full';
  if (club.status === 'active') return 'full';
  if (club.status === 'trialing' && club.trial_ends && new Date(club.trial_ends) > new Date()) return 'full';
  if (club.status === 'past_due' && club.period_end && new Date(club.period_end).getTime() + 7 * 864e5 > Date.now()) return 'full'; // 7-day grace
  return 'readonly';
}
function clubPublic(c) {
  const daysLeft = c.trial_ends ? Math.max(0, Math.ceil((new Date(c.trial_ends) - Date.now()) / 864e5)) : 0;
  return { id: c.id, name: c.name, city: c.city, tz: c.tz, logo: c.logo, color1: c.color1, color2: c.color2,
    plan: c.plan, status: c.status, trial_ends: c.trial_ends, trial_days_left: daysLeft, comped: !!c.comped,
    billing_interval: c.billing_interval, period_end: c.period_end, dedicated_url: c.dedicated_url,
    req_code: c.req_code, setup_done: !!c.setup_done, demo: !!c.demo, access: access(c), has_billing: !!c.stripe_customer };
}
const pubUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, lang: u.lang, must_change: !!u.must_change,
  owner: OWNER_EMAILS.includes(u.email) });
const sign = u => jwt.sign({ id: u.id, v: u.token_v || 0 }, JWT_SECRET, { expiresIn: '30d' });

/* ================= auth ================= */
// Reads the account and its club fresh on every call, so a role change, a
// turned-off account or a lapsed subscription takes effect right away.
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  let p = null;
  try { p = jwt.verify(h.replace(/^Bearer /, ''), JWT_SECRET); } catch (e) {}
  if (!p) return res.status(401).json({ error: 'Not signed in' });
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(p.id);
  if (!u) return res.status(401).json({ error: 'Account not found, sign in again' });
  if ((p.v || 0) !== u.token_v) return res.status(401).json({ error: 'Your password changed. Sign in again.' });
  if (!u.active) return res.status(401).json({ error: 'This account is turned off. Ask a manager.' });
  const c = db.prepare('SELECT * FROM clubs WHERE id=?').get(u.club_id);
  if (!c) return res.status(401).json({ error: 'Club not found' });
  req.user = u; req.club = c; req.cid = c.id;
  // A sample club is for looking around: no invites, billing or sales requests.
  if (c.demo && req.method !== 'GET' && ['/api/team', '/api/billing', '/api/upgrade', '/api/account', '/api/me/password'].some(f => req.path.startsWith(f)))
    return res.status(403).json({ error: 'Not in the sample club. Start a free trial to do this for real.' });
  // Read-only clubs: block every change except paying, exporting, and leaving.
  const free = ['/api/billing', '/api/export', '/api/account', '/api/me/password', '/api/me/lang', '/api/upgrade'];
  if (req.method !== 'GET' && access(c) !== 'full' && !free.some(f => req.path.startsWith(f))) {
    return res.status(402).json({ error: c.status === 'trialing' ? 'Your 30-day trial has ended. An admin can start the subscription under Billing.' : 'The subscription is not active. An admin can fix it under Billing.', readonly: true });
  }
  next();
}
const need = test => (req, res, next) => test(req.user) ? next() : res.status(403).json({ error: 'Your role cannot do that' });
const owner = (req, res, next) => OWNER_EMAILS.includes(req.user.email) ? next() : res.status(403).json({ error: 'Owner only' });

// Small in-memory limiter for the public endpoints and sign-in.
const hits = new Map();
function limit(max, windowMs) {
  return (req, res, next) => {
    const k = req.path.split('/').slice(0, 4).join('/') + '|' + req.ip;
    const now = Date.now(); const a = (hits.get(k) || []).filter(t => now - t < windowMs);
    if (a.length >= max) return res.status(429).json({ error: 'Too many tries. Wait a few minutes.' });
    a.push(now); hits.set(k, a); next();
  };
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some(t => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();

app.get('/api/config', (req, res) => res.json({
  app: APP_NAME, edition: 'Starter', mail: mail.ready(), support: process.env.SUPPORT_EMAIL || SALES_EMAIL, company: process.env.COMPANY_NAME || 'Harris Services LLC', state: process.env.COMPANY_STATE || 'Arkansas', trialDays: TRIAL_DAYS, showcase: SHOWCASE_URL, billing: billing.ready(),
  tiers: TIERS, limits: LIMITS, types: EQUIPMENT_TYPES.map(t => t.name), buildingTemplates: BUILDING_TEMPLATES
}));

app.post('/api/signup', limit(8, 3600e3), (req, res) => {
  const b = req.body || {};
  const club = clean(b.club, 120), name = clean(b.name, 120), email = clean(b.email, 200).toLowerCase(), pw = String(b.password || '');
  if (!club || !name || !email || !pw) return res.status(400).json({ error: 'Club name, your name, email and password are required' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'That email does not look right' });
  if (pw.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return res.status(400).json({ error: 'That email already has an account. Sign in instead.' });
  const trialEnds = new Date(Date.now() + TRIAL_DAYS * 864e5).toISOString();
  let code; do { code = newCode(6); } while (db.prepare('SELECT 1 FROM clubs WHERE req_code=?').get(code));
  const tz = clean(b.tz, 60) || 'America/Chicago';
  const tx = db.transaction(() => {
    const c = db.prepare('INSERT INTO clubs (name, city, tz, trial_ends, req_code) VALUES (?,?,?,?,?)').run(club, clean(b.city, 120), tz, trialEnds, code);
    const u = db.prepare(`INSERT INTO users (club_id,email,name,password_hash,role,lang,last_login) VALUES (?,?,?,?,'admin',?,datetime('now'))`)
      .run(c.lastInsertRowid, email, name, bcrypt.hashSync(pw, 10), b.lang === 'es' ? 'es' : 'en');
    return u.lastInsertRowid;
  });
  const uid = tx();
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(uid);
  mail.send(SALES_EMAIL, `New Starter trial: ${club}`, `${name} <${email}> started a ${TRIAL_DAYS}-day trial for ${club}${b.city ? ', ' + b.city : ''}.`);
  res.json({ token: sign(u), user: pubUser(u) });
});

app.post('/api/login', limit(20, 900e3), (req, res) => {
  const email = clean((req.body || {}).email, 200).toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!u || !bcrypt.compareSync(String((req.body || {}).password || ''), u.password_hash)) return res.status(401).json({ error: 'Wrong email or password' });
  if (!u.active) return res.status(403).json({ error: 'This account is turned off. Ask a manager.' });
  db.prepare(`UPDATE users SET last_login=datetime('now') WHERE id=?`).run(u.id);
  res.json({ token: sign(u), user: pubUser(u) });
});

app.get('/api/me', auth, (req, res) => {
  openDuePm(req.club);
  res.json({ user: pubUser(req.user), club: clubPublic(req.club), billingInApp: !isAppShell(req) });
});
app.post('/api/me/password', auth, (req, res) => {
  const { current, next } = req.body || {};
  if (!req.user.must_change && !bcrypt.compareSync(String(current || ''), req.user.password_hash)) return res.status(400).json({ error: 'Current password is wrong' });
  if (String(next || '').length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  db.prepare('UPDATE users SET password_hash=?, must_change=0, token_v=token_v+1 WHERE id=?').run(bcrypt.hashSync(next, 10), req.user.id);
  res.json({ ok: true, token: sign(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
});
app.post('/api/me/lang', auth, (req, res) => {
  db.prepare('UPDATE users SET lang=? WHERE id=?').run(req.body && req.body.lang === 'es' ? 'es' : 'en', req.user.id);
  res.json({ ok: true });
});

// Android shell: the app sends this header. Billing never shows inside it
// (Google Play rules), only on the website.
function isAppShell(req) { return /ClubhouseIQ-Android/.test(req.get('user-agent') || '') || req.get('x-app-shell') === 'android'; }

/* ================= club settings and setup ================= */
app.put('/api/club', auth, need(isMgr), (req, res) => {
  const b = req.body || {}, c = req.club;
  const hex = v => /^#[0-9a-fA-F]{6}$/.test(v || '') ? v : null;
  let logo = c.logo;
  if (b.logo !== undefined) {
    if (b.logo === '') logo = '';
    else if (/^data:image\/(png|jpeg|webp);base64,/.test(b.logo) && b.logo.length < 400000) logo = b.logo;
    else return res.status(400).json({ error: 'Logo must be a PNG, JPG or WebP under 300 KB' });
  }
  db.prepare('UPDATE clubs SET name=?, city=?, tz=?, logo=?, color1=?, color2=?, setup_done=? WHERE id=?').run(
    clean(b.name, 120) || c.name, b.city !== undefined ? clean(b.city, 120) : c.city, clean(b.tz, 60) || c.tz, logo,
    hex(b.color1) || c.color1, hex(b.color2) || c.color2, b.setup_done ? 1 : c.setup_done, c.id);
  res.json({ club: clubPublic(db.prepare('SELECT * FROM clubs WHERE id=?').get(c.id)) });
});

// Setup wizard, step "equipment": { items:[{building, type, count}] } makes
// tagged assets (AHU-1, AHU-2...), and pm:true turns on the standard PM.
app.post('/api/setup/quick', auth, need(isMgr), (req, res) => {
  const cid = req.cid, items = Array.isArray((req.body || {}).items) ? req.body.items.slice(0, 100) : [];
  const want = items.reduce((n, i) => n + Math.max(0, Math.min(50, +i.count || 0)), 0);
  const have = db.prepare('SELECT COUNT(*) c FROM assets WHERE club_id=?').get(cid).c;
  if (have + want > LIMITS.assets) return res.status(400).json({ error: `Starter holds ${LIMITS.assets} assets. Upgrade to Pro for more.`, upgrade: 'pro' });
  let made = 0, pms = 0;
  const tx = db.transaction(() => {
    for (const i of items) {
      const type = EQUIPMENT_TYPES.find(t => t.name === i.type); if (!type) continue;
      const bld = i.building ? db.prepare('SELECT id FROM buildings WHERE club_id=? AND id=?').get(cid, +i.building) : null;
      for (let k = 0; k < Math.min(50, +i.count || 0); k++) {
        const a = createAsset(cid, { type: type.name, building_id: bld ? bld.id : null }, req.user.name);
        made++;
        if (req.body.pm) pms += addStandardPm(cid, a.id);
      }
    }
  });
  tx();
  res.json({ made, pms });
});

/* ================= buildings ================= */
app.get('/api/buildings', auth, (req, res) => {
  res.json({ buildings: db.prepare(`SELECT b.*,
    (SELECT COUNT(*) FROM assets a WHERE a.building_id=b.id) assets,
    (SELECT COUNT(*) FROM work_orders w WHERE w.building_id=b.id AND w.status NOT IN ('done','cancelled')) open
    FROM buildings b WHERE club_id=? ORDER BY sort, name`).all(req.cid) });
});
app.post('/api/buildings', auth, need(isMgr), (req, res) => {
  const names = (Array.isArray(req.body.names) ? req.body.names : [req.body.name]).map(n => clean(n, 80)).filter(Boolean);
  const have = db.prepare('SELECT COUNT(*) c FROM buildings WHERE club_id=?').get(req.cid).c;
  if (have + names.length > LIMITS.buildings) return res.status(400).json({ error: `Starter holds ${LIMITS.buildings} buildings.`, upgrade: 'pro' });
  const ins = db.prepare('INSERT OR IGNORE INTO buildings (club_id, name, sort) VALUES (?,?,?)');
  names.forEach((n, i) => ins.run(req.cid, n, have + i));
  res.json({ ok: true });
});
app.put('/api/buildings/:id', auth, need(isMgr), (req, res) => {
  const n = clean(req.body.name, 80); if (!n) return res.status(400).json({ error: 'Name required' });
  try { db.prepare('UPDATE buildings SET name=? WHERE id=? AND club_id=?').run(n, +req.params.id, req.cid); }
  catch (e) { return res.status(400).json({ error: 'Another building already has that name' }); }
  res.json({ ok: true });
});
app.delete('/api/buildings/:id', auth, need(isMgr), (req, res) => {
  db.prepare('DELETE FROM buildings WHERE id=? AND club_id=?').run(+req.params.id, req.cid);
  res.json({ ok: true });
});

/* ================= equipment ================= */
function nextTag(cid, type) {
  const pre = (EQUIPMENT_TYPES.find(t => t.name === type) || { prefix: 'EQ' }).prefix;
  const rows = db.prepare('SELECT tag FROM assets WHERE club_id=? AND tag LIKE ?').all(cid, pre + '-%');
  let n = 0; rows.forEach(r => { const m = new RegExp('^' + pre + '-(\\d+)$').exec(r.tag); if (m) n = Math.max(n, +m[1]); });
  return `${pre}-${n + 1}`;
}
function createAsset(cid, b, by) {
  const type = EQUIPMENT_TYPES.some(t => t.name === b.type) ? b.type : 'Other';
  const tag = clean(b.tag, 30).toUpperCase() || nextTag(cid, type);
  const info = db.prepare(`INSERT INTO assets (club_id, building_id, tag, name, type, manufacturer, model, serial, install_date, location, notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(cid, b.building_id || null, tag, clean(b.name, 120), type, clean(b.manufacturer, 80),
    clean(b.model, 80), clean(b.serial, 80), clean(b.install_date, 10), clean(b.location, 160), clean(b.notes, 4000));
  return db.prepare('SELECT * FROM assets WHERE id=?').get(info.lastInsertRowid);
}
function addStandardPm(cid, assetId) {
  const a = db.prepare('SELECT * FROM assets WHERE id=? AND club_id=?').get(assetId, cid); if (!a) return 0;
  const club = db.prepare('SELECT tz FROM clubs WHERE id=?').get(cid);
  const tpl = PM_TEMPLATES[a.type] || []; let n = 0;
  for (const [title, freq, list] of tpl) {
    if (db.prepare('SELECT 1 FROM pm_tasks WHERE club_id=? AND asset_id=? AND title=?').get(cid, a.id, title)) continue;
    // Spread first due dates over the first cycle so they don't all land on one day.
    const first = addDays(today(club.tz), 7 + Math.floor(Math.random() * Math.min(freq, 60)));
    db.prepare(`INSERT INTO pm_tasks (club_id, asset_id, building_id, title, checklist, freq_days, lead_days, next_due) VALUES (?,?,?,?,?,?,?,?)`)
      .run(cid, a.id, a.building_id, title, list, freq, Math.min(7, Math.max(1, Math.round(freq / 10))), first);
    n++;
  }
  return n;
}

app.get('/api/assets', auth, (req, res) => {
  res.json({ assets: db.prepare(`SELECT a.id, a.tag, a.name, a.type, a.building_id, a.location, a.manufacturer, a.model, a.status, b.name building,
    (SELECT COUNT(*) FROM work_orders w WHERE w.asset_id=a.id AND w.status NOT IN ('done','cancelled')) open
    FROM assets a LEFT JOIN buildings b ON b.id=a.building_id WHERE a.club_id=? ORDER BY b.sort, b.name, a.tag`).all(req.cid) });
});
app.get('/api/assets/:id', auth, (req, res) => {
  const a = db.prepare('SELECT a.*, b.name building FROM assets a LEFT JOIN buildings b ON b.id=a.building_id WHERE a.id=? AND a.club_id=?').get(+req.params.id, req.cid);
  if (!a) return res.status(404).json({ error: 'Not found' });
  a.work = db.prepare(`SELECT id, title, status, priority, created_at, completed_at, resolution FROM work_orders WHERE asset_id=? AND club_id=? ORDER BY id DESC LIMIT 100`).all(a.id, req.cid);
  a.pms = db.prepare('SELECT * FROM pm_tasks WHERE asset_id=? AND club_id=? AND active=1 ORDER BY next_due').all(a.id, req.cid);
  a.has_template = !!PM_TEMPLATES[a.type];
  res.json({ asset: a });
});
app.post('/api/assets', auth, need(isShop), (req, res) => {
  if (db.prepare('SELECT COUNT(*) c FROM assets WHERE club_id=?').get(req.cid).c >= LIMITS.assets)
    return res.status(400).json({ error: `Starter holds ${LIMITS.assets} assets. Upgrade to Pro for unlimited.`, upgrade: 'pro' });
  const b = req.body || {};
  if (b.building_id && !db.prepare('SELECT 1 FROM buildings WHERE id=? AND club_id=?').get(+b.building_id, req.cid)) return res.status(400).json({ error: 'Pick a building' });
  try {
    const a = createAsset(req.cid, b, req.user.name);
    if (b.pm) addStandardPm(req.cid, a.id);
    res.json({ asset: a });
  } catch (e) { res.status(400).json({ error: /UNIQUE/.test(e.message) ? 'That tag is already used' : e.message }); }
});
app.put('/api/assets/:id', auth, need(isShop), (req, res) => {
  const a = db.prepare('SELECT * FROM assets WHERE id=? AND club_id=?').get(+req.params.id, req.cid);
  if (!a) return res.status(404).json({ error: 'Not found' });
  const b = Object.assign({}, a, req.body || {});
  if (b.building_id && !db.prepare('SELECT 1 FROM buildings WHERE id=? AND club_id=?').get(+b.building_id, req.cid)) return res.status(400).json({ error: 'Pick a building' });
  try {
    db.prepare(`UPDATE assets SET tag=?, name=?, type=?, building_id=?, manufacturer=?, model=?, serial=?, install_date=?, location=?, notes=?, status=?, updated_at=datetime('now') WHERE id=? AND club_id=?`)
      .run(clean(b.tag, 30).toUpperCase() || a.tag, clean(b.name, 120), EQUIPMENT_TYPES.some(t => t.name === b.type) ? b.type : 'Other', b.building_id || null,
        clean(b.manufacturer, 80), clean(b.model, 80), clean(b.serial, 80), clean(b.install_date, 10), clean(b.location, 160), clean(b.notes, 4000),
        ['ok', 'attention', 'down'].includes(b.status) ? b.status : 'ok', a.id, req.cid);
  } catch (e) { return res.status(400).json({ error: /UNIQUE/.test(e.message) ? 'That tag is already used' : e.message }); }
  res.json({ ok: true });
});
app.delete('/api/assets/:id', auth, need(isMgr), (req, res) => {
  db.prepare('DELETE FROM assets WHERE id=? AND club_id=?').run(+req.params.id, req.cid);
  res.json({ ok: true });
});
app.post('/api/assets/:id/standard-pm', auth, need(isShop), (req, res) => res.json({ added: addStandardPm(req.cid, +req.params.id) }));

/* ================= work orders ================= */
function trackCode() { let c; do { c = newCode(6); } while (db.prepare('SELECT 1 FROM work_orders WHERE track_code=?').get(c)); return c; }
const photoOk = p => !p || (/^data:image\/(png|jpeg|webp);base64,/.test(p) && p.length < 2500000);
function woRow(cid, id) {
  return db.prepare(`SELECT w.*, a.tag asset_tag, a.name asset_name, b.name building, u.name assignee FROM work_orders w
    LEFT JOIN assets a ON a.id=w.asset_id LEFT JOIN buildings b ON b.id=w.building_id LEFT JOIN users u ON u.id=w.assigned_to
    WHERE w.id=? AND w.club_id=?`).get(id, cid);
}

app.get('/api/work', auth, (req, res) => {
  const st = req.query.status || 'open';
  const where = st === 'done' ? `w.status IN ('done','cancelled')` : st === 'all' ? '1=1' : `w.status NOT IN ('done','cancelled')`;
  const mine = req.user.role === 'staff' ? ` AND w.created_by=${+req.user.id}` : '';
  const rows = db.prepare(`SELECT w.id, w.title, w.status, w.priority, w.source, w.location, w.created_at, w.completed_at, w.due_date, w.assigned_to,
      w.requested_by, a.tag asset_tag, b.name building, u.name assignee, (w.photo IS NOT NULL) has_photo
    FROM work_orders w LEFT JOIN assets a ON a.id=w.asset_id LEFT JOIN buildings b ON b.id=w.building_id LEFT JOIN users u ON u.id=w.assigned_to
    WHERE w.club_id=? AND ${where}${mine}
    ORDER BY CASE w.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, w.id DESC LIMIT 500`).all(req.cid);
  res.json({ work: rows });
});
app.get('/api/work/:id', auth, (req, res) => {
  const w = woRow(req.cid, +req.params.id);
  if (!w || (req.user.role === 'staff' && String(w.created_by) !== String(req.user.id))) return res.status(404).json({ error: 'Not found' });
  w.notes = db.prepare('SELECT * FROM wo_notes WHERE wo_id=? AND club_id=? ORDER BY id').all(w.id, req.cid);
  if (w.pm_id) w.pm = db.prepare('SELECT title, checklist, freq_days FROM pm_tasks WHERE id=? AND club_id=?').get(w.pm_id, req.cid);
  res.json({ wo: w });
});
app.post('/api/work', auth, need(u => u.role !== 'viewer'), (req, res) => {
  const b = req.body || {};
  if (!clean(b.title)) return res.status(400).json({ error: 'Say what the problem is' });
  if (!photoOk(b.photo)) return res.status(400).json({ error: 'Photo is too large' });
  const ref = clean(b.client_ref, 60) || null;
  const was = ref && db.prepare('SELECT id FROM work_orders WHERE club_id=? AND client_ref=?').get(req.cid, ref);
  if (was) return res.json({ wo: woRow(req.cid, was.id) });
  let asset = b.asset_id ? db.prepare('SELECT * FROM assets WHERE id=? AND club_id=?').get(+b.asset_id, req.cid) : null;
  const bld = b.building_id ? db.prepare('SELECT id FROM buildings WHERE id=? AND club_id=?').get(+b.building_id, req.cid) : null;
  const assignee = b.assigned_to && isMgr(req.user) ? db.prepare('SELECT id FROM users WHERE id=? AND club_id=?').get(+b.assigned_to, req.cid) : null;
  const info = db.prepare(`INSERT INTO work_orders (club_id, asset_id, building_id, location, title, description, category, priority, source,
      requested_by, assigned_to, photo, track_code, due_date, created_by, client_ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(req.cid, asset ? asset.id : null, asset ? asset.building_id : bld ? bld.id : null, clean(b.location, 160), clean(b.title, 160),
      clean(b.description, 4000), clean(b.category, 40) || 'General', ['emergency', 'high', 'normal', 'low'].includes(b.priority) ? b.priority : 'normal',
      req.user.role === 'staff' ? 'request' : 'tech', req.user.name, assignee ? assignee.id : (req.user.role === 'tech' ? req.user.id : null),
      b.photo || null, trackCode(), clean(b.due_date, 10) || null, String(req.user.id), ref);
  if (b.priority === 'emergency') notifyEmergency(req.club, info.lastInsertRowid);
  res.json({ wo: woRow(req.cid, info.lastInsertRowid) });
});
app.put('/api/work/:id', auth, need(isShop), (req, res) => {
  const w = db.prepare('SELECT * FROM work_orders WHERE id=? AND club_id=?').get(+req.params.id, req.cid);
  if (!w) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  if (!photoOk(b.after_photo) || !photoOk(b.photo)) return res.status(400).json({ error: 'Photo is too large' });
  const status = ['open', 'in_progress', 'on_hold', 'done', 'cancelled'].includes(b.status) ? b.status : w.status;
  const asg = b.assigned_to === '' || b.assigned_to === null ? null : b.assigned_to !== undefined ?
    (db.prepare('SELECT id FROM users WHERE id=? AND club_id=?').get(+b.assigned_to, req.cid) || { id: w.assigned_to }).id : w.assigned_to;
  const closing = status === 'done' && w.status !== 'done';
  db.prepare(`UPDATE work_orders SET title=?, description=?, priority=?, status=?, assigned_to=?, location=?, resolution=?, hours=?, signed_by=?,
      after_photo=?, photo=?, due_date=?, updated_at=datetime('now'), completed_at=? WHERE id=? AND club_id=?`)
    .run(clean(b.title ?? w.title, 160) || w.title, clean(b.description ?? w.description, 4000),
      ['emergency', 'high', 'normal', 'low'].includes(b.priority) ? b.priority : w.priority, status, asg, clean(b.location ?? w.location, 160),
      clean(b.resolution ?? w.resolution, 4000), Math.max(0, Math.min(999, +(b.hours ?? w.hours) || 0)), clean(b.signed_by ?? w.signed_by, 120),
      b.after_photo !== undefined ? (b.after_photo || null) : w.after_photo, b.photo !== undefined ? (b.photo || null) : w.photo,
      b.due_date !== undefined ? (clean(b.due_date, 10) || null) : w.due_date,
      status === 'done' ? (w.completed_at || new Date().toISOString()) : null, w.id, req.cid);
  if (status !== w.status) db.prepare('INSERT INTO wo_notes (club_id, wo_id, kind, body, by) VALUES (?,?,?,?,?)').run(req.cid, w.id, 'status', status, req.user.name);
  // Closing a PM work order rolls the PM forward from today.
  if (closing && w.pm_id) {
    const pm = db.prepare('SELECT * FROM pm_tasks WHERE id=? AND club_id=?').get(w.pm_id, req.cid);
    if (pm) { const t = today(req.club.tz); db.prepare('UPDATE pm_tasks SET last_done=?, next_due=? WHERE id=?').run(t, addDays(t, pm.freq_days), pm.id); }
  }
  res.json({ wo: woRow(req.cid, w.id) });
});
app.post('/api/work/:id/notes', auth, need(u => u.role !== 'viewer'), (req, res) => {
  const w = db.prepare('SELECT id, created_by FROM work_orders WHERE id=? AND club_id=?').get(+req.params.id, req.cid);
  if (!w || (req.user.role === 'staff' && w.created_by !== String(req.user.id))) return res.status(404).json({ error: 'Not found' });
  const body = clean(req.body.body, 2000); if (!body) return res.status(400).json({ error: 'Empty note' });
  db.prepare('INSERT OR IGNORE INTO wo_notes (club_id, wo_id, body, by, client_ref) VALUES (?,?,?,?,?)').run(req.cid, w.id, body, req.user.name, clean(req.body.client_ref, 60) || null);
  res.json({ ok: true });
});

/* ================= preventive maintenance ================= */
// Opens a work order for any PM inside its lead window that doesn't already
// have one open. Runs when anyone at the club opens the app, and every hour.
function openDuePm(club) {
  const t = today(club.tz);
  const due = db.prepare(`SELECT p.* FROM pm_tasks p WHERE p.club_id=? AND p.active=1 AND date(p.next_due, '-' || p.lead_days || ' days') <= date(?)
    AND NOT EXISTS (SELECT 1 FROM work_orders w WHERE w.pm_id=p.id AND w.status NOT IN ('done','cancelled'))`).all(club.id, t);
  for (const p of due) {
    db.prepare(`INSERT INTO work_orders (club_id, asset_id, building_id, title, description, category, priority, source, pm_id, track_code, due_date, created_by)
      VALUES (?,?,?,?,?,'PM','normal','pm',?,?,?,'PM schedule')`).run(club.id, p.asset_id, p.building_id, p.title, p.checklist, p.id, trackCode(), p.next_due);
  }
  return due.length;
}
setInterval(() => {
  db.prepare('SELECT * FROM clubs').all().filter(c => access(c) === 'full').forEach(c => { try { openDuePm(c); } catch (e) {} });
}, 3600e3).unref();

app.get('/api/pm', auth, (req, res) => {
  res.json({ pm: db.prepare(`SELECT p.*, a.tag asset_tag, a.name asset_name, b.name building,
      (SELECT id FROM work_orders w WHERE w.pm_id=p.id AND w.status NOT IN ('done','cancelled')) open_wo
    FROM pm_tasks p LEFT JOIN assets a ON a.id=p.asset_id LEFT JOIN buildings b ON b.id=p.building_id
    WHERE p.club_id=? AND p.active=1 ORDER BY p.next_due`).all(req.cid), today: today(req.club.tz) });
});
app.post('/api/pm', auth, need(isShop), (req, res) => {
  const b = req.body || {};
  if (!clean(b.title)) return res.status(400).json({ error: 'Title required' });
  const a = b.asset_id ? db.prepare('SELECT * FROM assets WHERE id=? AND club_id=?').get(+b.asset_id, req.cid) : null;
  const freq = Math.max(1, Math.min(1095, +b.freq_days || 30));
  db.prepare(`INSERT INTO pm_tasks (club_id, asset_id, building_id, title, checklist, freq_days, lead_days, next_due) VALUES (?,?,?,?,?,?,?,?)`)
    .run(req.cid, a ? a.id : null, a ? a.building_id : (+b.building_id || null), clean(b.title, 160), clean(b.checklist, 4000), freq,
      Math.max(0, Math.min(60, +b.lead_days || 7)), /^\d{4}-\d\d-\d\d$/.test(b.next_due || '') ? b.next_due : addDays(today(req.club.tz), freq));
  openDuePm(req.club);
  res.json({ ok: true });
});
app.put('/api/pm/:id', auth, need(isShop), (req, res) => {
  const p = db.prepare('SELECT * FROM pm_tasks WHERE id=? AND club_id=?').get(+req.params.id, req.cid);
  if (!p) return res.status(404).json({ error: 'Not found' });
  const b = Object.assign({}, p, req.body || {});
  db.prepare('UPDATE pm_tasks SET title=?, checklist=?, freq_days=?, lead_days=?, next_due=?, active=? WHERE id=?')
    .run(clean(b.title, 160) || p.title, clean(b.checklist, 4000), Math.max(1, Math.min(1095, +b.freq_days || p.freq_days)),
      Math.max(0, Math.min(60, +b.lead_days)), /^\d{4}-\d\d-\d\d$/.test(b.next_due || '') ? b.next_due : p.next_due, b.active ? 1 : 0, p.id);
  res.json({ ok: true });
});
app.delete('/api/pm/:id', auth, need(isShop), (req, res) => {
  db.prepare('UPDATE pm_tasks SET active=0 WHERE id=? AND club_id=?').run(+req.params.id, req.cid);
  res.json({ ok: true });
});

/* ================= today / dashboard ================= */
app.get('/api/today', auth, (req, res) => {
  const cid = req.cid, t = today(req.club.tz), q = (s, ...a) => db.prepare(s).get(cid, ...a).c;
  res.json({
    today: t,
    open: q(`SELECT COUNT(*) c FROM work_orders WHERE club_id=? AND status NOT IN ('done','cancelled')`),
    emergency: q(`SELECT COUNT(*) c FROM work_orders WHERE club_id=? AND status NOT IN ('done','cancelled') AND priority IN ('emergency','high')`),
    requests: q(`SELECT COUNT(*) c FROM work_orders WHERE club_id=? AND status='open' AND source='request'`),
    mine: db.prepare(`SELECT COUNT(*) c FROM work_orders WHERE club_id=? AND assigned_to=? AND status NOT IN ('done','cancelled')`).get(cid, req.user.id).c,
    pm_overdue: q(`SELECT COUNT(*) c FROM pm_tasks WHERE club_id=? AND active=1 AND next_due < ?`, t),
    pm_week: q(`SELECT COUNT(*) c FROM pm_tasks WHERE club_id=? AND active=1 AND next_due BETWEEN ? AND ?`, t, addDays(t, 7)),
    done_30: q(`SELECT COUNT(*) c FROM work_orders WHERE club_id=? AND status='done' AND completed_at >= ?`, addDays(t, -30)),
    hours_30: db.prepare(`SELECT COALESCE(SUM(hours),0) c FROM work_orders WHERE club_id=? AND status='done' AND completed_at >= ?`).get(cid, addDays(t, -30)).c,
    pm_done_30: q(`SELECT COUNT(*) c FROM work_orders WHERE club_id=? AND status='done' AND source='pm' AND completed_at >= ?`, addDays(t, -30)),
    assets: q(`SELECT COUNT(*) c FROM assets WHERE club_id=?`),
    buildings: q(`SELECT COUNT(*) c FROM buildings WHERE club_id=?`),
    users: q(`SELECT COUNT(*) c FROM users WHERE club_id=?`),
    down: db.prepare(`SELECT id, tag, name FROM assets WHERE club_id=? AND status='down' ORDER BY tag`).all(cid),
    urgent: db.prepare(`SELECT w.id, w.title, w.priority, w.status, b.name building, a.tag asset_tag FROM work_orders w LEFT JOIN buildings b ON b.id=w.building_id
      LEFT JOIN assets a ON a.id=w.asset_id WHERE w.club_id=? AND w.status NOT IN ('done','cancelled') ORDER BY CASE w.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, w.id DESC LIMIT 6`).all(cid)
  });
});

/* ================= team ================= */
app.get('/api/team', auth, need(isMgr), (req, res) => {
  res.json({ team: db.prepare('SELECT id, email, name, role, active, last_login, lang FROM users WHERE club_id=? ORDER BY active DESC, name').all(req.cid) });
});
app.get('/api/team/assignable', auth, (req, res) => {
  res.json({ team: db.prepare(`SELECT id, name FROM users WHERE club_id=? AND active=1 AND role IN ('admin','manager','tech') ORDER BY name`).all(req.cid) });
});
app.post('/api/team', auth, need(isMgr), (req, res) => {
  const b = req.body || {}, email = clean(b.email, 200).toLowerCase(), name = clean(b.name, 120);
  if (!email || !name) return res.status(400).json({ error: 'Name and email required' });
  if (db.prepare('SELECT COUNT(*) c FROM users WHERE club_id=?').get(req.cid).c >= LIMITS.users) return res.status(400).json({ error: `Starter allows ${LIMITS.users} users. Upgrade to Pro for unlimited.`, upgrade: 'pro' });
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return res.status(400).json({ error: 'That email already has an account' });
  const role = ROLES.includes(b.role) ? b.role : 'tech';
  if (role === 'admin' && req.user.role !== 'admin') return res.status(403).json({ error: 'Only an admin can add an admin' });
  const temp = newCode(4).toLowerCase() + '-' + newCode(4).toLowerCase();
  db.prepare('INSERT INTO users (club_id, email, name, password_hash, role, lang, must_change) VALUES (?,?,?,?,?,?,1)')
    .run(req.cid, email, name, bcrypt.hashSync(temp, 10), role, b.lang === 'es' ? 'es' : 'en');
  mail.send(email, `You're on the ${req.club.name} maintenance team`,
    `${req.user.name} added you to ${APP_NAME} for ${req.club.name}.\n\nSign in at ${baseUrl(req)}/app\nEmail: ${email}\nTemporary password: ${temp}\n\nYou'll pick your own password the first time you sign in.`);
  res.json({ ok: true, temp, emailed: mail.ready() });
});
app.put('/api/team/:id', auth, need(isMgr), (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=? AND club_id=?').get(+req.params.id, req.cid);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {}, role = ROLES.includes(b.role) ? b.role : u.role;
  if ((role === 'admin' || u.role === 'admin') && req.user.role !== 'admin' && role !== u.role) return res.status(403).json({ error: 'Only an admin can change an admin' });
  if (u.id === req.user.id && (role !== u.role || b.active === false)) return res.status(400).json({ error: "You can't change your own role or turn yourself off" });
  let temp = null;
  if (b.reset) { temp = newCode(4).toLowerCase() + '-' + newCode(4).toLowerCase(); db.prepare('UPDATE users SET password_hash=?, must_change=1, token_v=token_v+1 WHERE id=?').run(bcrypt.hashSync(temp, 10), u.id); }
  db.prepare('UPDATE users SET name=?, role=?, active=? WHERE id=?').run(clean(b.name, 120) || u.name, role, b.active === false ? 0 : 1, u.id);
  res.json({ ok: true, temp });
});
app.delete('/api/team/:id', auth, need(isMgr), (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=? AND club_id=?').get(+req.params.id, req.cid);
  if (!u) return res.status(404).json({ error: 'Not found' });
  if (u.id === req.user.id) return res.status(400).json({ error: "You can't remove yourself here. Use Delete my account." });
  if (u.role === 'admin' && req.user.role !== 'admin') return res.status(403).json({ error: 'Only an admin can remove an admin' });
  db.prepare('UPDATE work_orders SET assigned_to=NULL WHERE assigned_to=? AND club_id=?').run(u.id, req.cid);
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  res.json({ ok: true });
});

/* ================= account deletion (required by the app stores) ================= */
app.post('/api/account/delete', auth, (req, res) => {
  const u = req.user;
  if (!bcrypt.compareSync(String((req.body || {}).password || ''), u.password_hash)) return res.status(400).json({ error: 'Password is wrong' });
  const admins = db.prepare(`SELECT COUNT(*) c FROM users WHERE club_id=? AND role='admin' AND active=1`).get(u.club_id).c;
  if (req.body.club) {
    if (u.role !== 'admin') return res.status(403).json({ error: 'Only an admin can delete the club' });
    if (req.club.stripe_sub && req.club.status === 'active') billing.cancel(req.club).catch(() => {});
    db.prepare('DELETE FROM clubs WHERE id=?').run(u.club_id);
    return res.json({ ok: true, deleted: 'club' });
  }
  if (u.role === 'admin' && admins <= 1 && db.prepare('SELECT COUNT(*) c FROM users WHERE club_id=?').get(u.club_id).c > 1)
    return res.status(400).json({ error: 'You are the only admin. Make someone else an admin first, or delete the whole club.' });
  if (db.prepare('SELECT COUNT(*) c FROM users WHERE club_id=?').get(u.club_id).c === 1) { db.prepare('DELETE FROM clubs WHERE id=?').run(u.club_id); return res.json({ ok: true, deleted: 'club' }); }
  db.prepare('UPDATE work_orders SET assigned_to=NULL WHERE assigned_to=?').run(u.id);
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  res.json({ ok: true, deleted: 'account' });
});

/* ================= staff request page (public, no login) ================= */
const pubClub = code => db.prepare('SELECT * FROM clubs WHERE req_code=?').get(String(code || '').toUpperCase());
app.get('/api/public/club/:code', limit(120, 900e3), (req, res) => {
  const c = pubClub(req.params.code);
  if (!c) return res.status(404).json({ error: 'This request link is not valid' });
  res.json({ name: c.name, logo: c.logo, color1: c.color1, color2: c.color2, open: access(c) === 'full',
    buildings: db.prepare('SELECT id, name FROM buildings WHERE club_id=? ORDER BY sort, name').all(c.id) });
});
app.post('/api/public/request/:code', limit(15, 900e3), (req, res) => {
  const c = pubClub(req.params.code);
  if (!c) return res.status(404).json({ error: 'This request link is not valid' });
  if (access(c) !== 'full') return res.status(403).json({ error: 'Requests are paused for this club. Tell a manager.' });
  const b = req.body || {};
  if (b.website) return res.json({ track: 'OK' }); // honeypot
  if (!clean(b.title) || !clean(b.name)) return res.status(400).json({ error: 'Your name and the problem are required' });
  if (!photoOk(b.photo)) return res.status(400).json({ error: 'Photo is too large' });
  const bld = b.building_id ? db.prepare('SELECT id FROM buildings WHERE id=? AND club_id=?').get(+b.building_id, c.id) : null;
  const code = trackCode();
  const info = db.prepare(`INSERT INTO work_orders (club_id, building_id, location, title, description, priority, source, requested_by, requester_contact, photo, track_code, created_by)
    VALUES (?,?,?,?,?,?,'request',?,?,?,?,'request page')`).run(c.id, bld ? bld.id : null, clean(b.location, 160), clean(b.title, 160), clean(b.description, 2000),
    b.urgent ? 'high' : 'normal', clean(b.name, 120), clean(b.contact, 120), b.photo || null, code);
  if (b.urgent) notifyEmergency(c, info.lastInsertRowid);
  res.json({ track: code });
});
app.get('/api/public/track/:code/:track', limit(60, 900e3), (req, res) => {
  const c = pubClub(req.params.code); if (!c) return res.status(404).json({ error: 'Not found' });
  const w = db.prepare(`SELECT title, status, created_at, completed_at, resolution FROM work_orders WHERE club_id=? AND track_code=?`).get(c.id, String(req.params.track).toUpperCase());
  if (!w) return res.status(404).json({ error: 'No request with that code' });
  res.json(w);
});
app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 300);
  if (!/^https?:\/\//.test(text)) return res.status(400).end();
  res.type('image/svg+xml').send(await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
});

function notifyEmergency(club, woId) {
  if (club.demo) return;
  const to = db.prepare(`SELECT email FROM users WHERE club_id=? AND active=1 AND role IN ('admin','manager')`).all(club.id).map(r => r.email);
  const w = db.prepare('SELECT title, location FROM work_orders WHERE id=?').get(woId);
  if (to.length && w) mail.send(to.join(','), `Urgent: ${w.title}`, `${club.name}\n\n${w.title}${w.location ? '\n' + w.location : ''}\n\nOpen ${APP_NAME} to assign it.`);
}

/* ================= upgrades ================= */
app.post('/api/upgrade', auth, (req, res) => {
  const b = req.body || {};
  const tier = ['pro', 'plant'].includes(b.tier) ? b.tier : 'pro';
  db.prepare('INSERT INTO upgrade_requests (club_id, club_name, tier, name, email, phone, note) VALUES (?,?,?,?,?,?,?)')
    .run(req.cid, req.club.name, tier, req.user.name, req.user.email, clean(b.phone, 40), clean(b.note, 2000));
  const n = db.prepare('SELECT COUNT(*) c FROM assets WHERE club_id=?').get(req.cid).c;
  mail.send(SALES_EMAIL, `Upgrade request: ${req.club.name} wants ${tier === 'pro' ? 'Pro' : 'Plant'}`,
    `${req.user.name} <${req.user.email}>${b.phone ? ', ' + b.phone : ''}\nClub: ${req.club.name}${req.club.city ? ', ' + req.club.city : ''}\nAssets on file: ${n}\n\n${clean(b.note, 2000)}`);
  res.json({ ok: true });
});

/* ================= export ================= */
const exporter = require('./export');
app.get('/api/export/pro', auth, need(u => u.role === 'admin'), (req, res) => {
  const file = exporter.toProDb(req.cid);
  res.download(file, `clubhouse-iq-${req.club.name.replace(/[^\w]+/g, '-').toLowerCase()}-${today(req.club.tz)}.db`, () => { try { require('fs').unlinkSync(file); } catch (e) {} });
});
app.get('/api/export/csv/:what', auth, need(isMgr), (req, res) => {
  const csv = exporter.csv(req.cid, req.params.what);
  if (!csv) return res.status(404).end();
  res.type('text/csv').attachment(`${req.params.what}-${today(req.club.tz)}.csv`).send(csv);
});

/* ================= billing ================= */
billing.mount(app, auth, need(u => u.role === 'admin'), { access, isAppShell });

/* ================= owner console (you) ================= */
app.get('/api/owner/clubs', auth, owner, (req, res) => {
  res.json({
    clubs: db.prepare(`SELECT c.id, c.name, c.city, c.plan, c.status, c.trial_ends, c.comped, c.billing_interval, c.dedicated_url, c.created_at,
      (SELECT COUNT(*) FROM users u WHERE u.club_id=c.id) users, (SELECT COUNT(*) FROM assets a WHERE a.club_id=c.id) assets,
      (SELECT COUNT(*) FROM work_orders w WHERE w.club_id=c.id) work, (SELECT MAX(last_login) FROM users u WHERE u.club_id=c.id) last_seen
      FROM clubs c WHERE c.demo=0 ORDER BY c.id DESC`).all(),
    requests: db.prepare('SELECT * FROM upgrade_requests ORDER BY id DESC LIMIT 200').all()
  });
});
app.put('/api/owner/clubs/:id', auth, owner, (req, res) => {
  const c = db.prepare('SELECT * FROM clubs WHERE id=?').get(+req.params.id); if (!c) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  const trial = b.extend_days ? new Date(Math.max(Date.now(), new Date(c.trial_ends || 0).getTime()) + (+b.extend_days) * 864e5).toISOString() : c.trial_ends;
  db.prepare('UPDATE clubs SET plan=?, comped=?, dedicated_url=?, trial_ends=?, status=? WHERE id=?').run(
    ['starter', 'pro', 'plant'].includes(b.plan) ? b.plan : c.plan, b.comped !== undefined ? (b.comped ? 1 : 0) : c.comped,
    b.dedicated_url !== undefined ? clean(b.dedicated_url, 200) : c.dedicated_url, trial,
    b.extend_days && c.status !== 'active' ? 'trialing' : c.status, c.id);
  res.json({ ok: true });
});
app.put('/api/owner/requests/:id', auth, owner, (req, res) => {
  db.prepare('UPDATE upgrade_requests SET status=? WHERE id=?').run(clean(req.body.status, 20) || 'done', +req.params.id);
  res.json({ ok: true });
});

/* ================= sample club, password reset, contact form, import ================= */
const extras = require('./extras');
extras.mount(app, { auth, need, isMgr, limit, clean, sign, pubUser, baseUrl, owner, SALES_EMAIL, createAsset, addStandardPm, trackCode, newCode });

/* ================= pages ================= */
const pub = path.join(__dirname, 'public');
// The website is at / and the app is at /app. The Android app gets the app at
// both, so it never shows prices.
const site = require('fs').readFileSync(path.join(pub, 'site.html'), 'utf8');
app.get('/', (req, res) => {
  res.set({ 'Cache-Control': 'no-cache', Vary: 'User-Agent' });
  if (isAppShell(req)) return res.sendFile(path.join(pub, 'index.html'));
  res.type('html').send(site.replaceAll('{{BASE}}', baseUrl(req)).replaceAll('{{SHOWCASE}}', SHOWCASE_URL || '/app#demo'));
});
app.get('/site.html', (req, res) => res.redirect(301, '/'));
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /app\nDisallow: /api/\nDisallow: /r/\nSitemap: ${baseUrl(req)}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/support', '/privacy', '/terms'].map(p => `<url><loc>${baseUrl(req)}${p}</loc></url>`).join('')}</urlset>`));
app.use(express.static(pub, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (/sw\.js$|index\.html$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); } }));
app.get('/r/:code', (req, res) => res.sendFile(path.join(pub, 'request.html')));
['privacy', 'terms', 'delete-account', 'support'].forEach(p => app.get('/' + p, (req, res) => res.sendFile(path.join(pub, 'legal.html'))));
app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.set('Cache-Control', 'no-cache') && res.sendFile(path.join(pub, 'index.html')));

const PORT = process.env.PORT || 3000;
if (require.main === module) app.listen(PORT, () => console.log(`  ${APP_NAME} Starter on http://localhost:${PORT}`));
module.exports = { app, access, openDuePm };
