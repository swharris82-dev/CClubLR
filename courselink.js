/*
 * Link to Course IQ, the golf course app. The two stay separate: own code,
 * own data, own server. This signs a one-use pass so a person signed in here
 * opens Course IQ without signing in again, and reads a small summary of the
 * course for the Today screen. Needs SUITE_SECRET (24+ characters, the same
 * value on both services). Without it the Course screen opens Course IQ with
 * its own sign-in.
 */
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const URL_ = (process.env.COURSE_IQ_URL || 'https://course-iq-sq3q.onrender.com').replace(/\/$/, '');
const secret = () => { const s = process.env.SUITE_SECRET || ''; return s.length >= 24 ? s : ''; };
const pass = (aud, extra) => jwt.sign(Object.assign({ jti: crypto.randomUUID() }, extra), secret(), { algorithm: 'HS256', issuer: 'clubhouse-iq', audience: aud, expiresIn: 60 });
let cache = { at: 0, data: null };

function mount(app, auth) {
  app.get('/api/course/link', auth, (req, res) => {
    if (!['admin', 'manager', 'tech'].includes(req.user.role)) return res.status(403).json({ error: 'Course IQ is for managers and technicians' });
    if (!secret()) return res.json({ url: URL_ + '/', linked: false, origin: URL_ });
    res.json({ linked: true, origin: URL_, url: `${URL_}/#pass=${pass('course-iq-session', { email: req.user.email, name: req.user.name, role: req.user.role })}` });
  });
  app.get('/api/course/summary', auth, async (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    if (!secret()) return res.json({ linked: false });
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
