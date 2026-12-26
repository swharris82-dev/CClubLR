/*
 * Link to Course IQ, the golf course app. The two stay separate: own code,
 * own data, own server. This signs a one-minute, one-use pass so a person
 * signed in here opens Course IQ without signing in again, and reads a small
 * summary of the course for the Today screen.
 *
 * Nothing to set up. This server makes a signing key the first time it starts
 * and keeps the private half on its data disk. Course IQ reads the public
 * half from /api/public/suite-key, which can check a pass but not make one.
 */
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DB_FILE } = require('./db');
const URL_ = (process.env.COURSE_IQ_URL || 'https://course-iq-sq3q.onrender.com').replace(/\/$/, '');
const DEMO = process.env.DEMO_MODE === 'true';

let priv = null, pub = '';
function keys() {
  if (priv) return true;
  const file = path.join(path.dirname(DB_FILE), '.suite-key.pem');
  try {
    let pem = '';
    try { pem = fs.readFileSync(file, 'utf8'); } catch (e) { /* first run */ }
    if (!pem) {
      pem = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
      fs.writeFileSync(file, pem, { mode: 0o600 });
    }
    const k = crypto.createPrivateKey(pem);
    pub = crypto.createPublicKey(k).export({ type: 'spki', format: 'pem' });
    priv = k;
    return true;
  } catch (e) { console.log('  Course IQ link is off: ' + e.message); return false; }
}
const pass = (aud, extra) => jwt.sign(Object.assign({ jti: crypto.randomUUID() }, extra), priv, { algorithm: 'ES256', issuer: 'clubhouse-iq', audience: aud, expiresIn: 60 });
let cache = { at: 0, data: null };

function mount(app, auth) {
  const on = !DEMO && keys(); // demo accounts are open to anyone, so they never get a pass
  app.get('/api/public/suite-key', (req, res) => on ? res.type('text/plain').send(pub) : res.status(404).end());
  app.get('/api/course/link', auth, (req, res) => {
    if (!['admin', 'manager', 'tech'].includes(req.user.role)) return res.status(403).json({ error: 'Course IQ is for managers and technicians' });
    if (!on) return res.json({ url: URL_ + '/', linked: false, origin: URL_ });
    res.json({ linked: true, origin: URL_, url: `${URL_}/#pass=${pass('course-iq-session', { email: req.user.email, name: req.user.name, role: req.user.role })}` });
  });
  app.get('/api/course/summary', auth, async (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    if (!on) return res.json({ linked: false });
    if (Date.now() - cache.at < 120000 && cache.data) return res.json(cache.data);
    try {
      const r = await fetch(URL_ + '/api/suite/summary', { headers: { Authorization: 'Bearer ' + pass('course-iq-summary') }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      cache = { at: Date.now(), data: Object.assign({ linked: true, ok: true }, await r.json()) };
      res.json(cache.data);
    } catch (e) { res.json({ linked: true, ok: false }); }
  });
}
module.exports = { mount };
