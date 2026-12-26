/**
 * Sign-in protection and safe browser headers.
 *
 * - Slows password guessing: 8 wrong tries for one account from one address,
 *   40 for one account from anywhere, or 40 from one address, in 15 minutes.
 * - Each account has a session number inside its token. Changing or resetting
 *   a password raises it, which signs that account out everywhere else.
 * - auth_log keeps sign-ins, failures and account changes for a year. The
 *   alert list tells admins when an account is being guessed at.
 */
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS auth_log (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  at    TEXT NOT NULL DEFAULT (datetime('now')),
  event TEXT NOT NULL,
  email TEXT DEFAULT '',
  by    TEXT DEFAULT '',
  ip    TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_auth_log_at ON auth_log(at);
`);
if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'session_no')) {
  db.exec('ALTER TABLE users ADD COLUMN session_no INTEGER NOT NULL DEFAULT 0');
}

// Render sits behind Cloudflare, which sets this header itself on every
// request. X-Forwarded-For can be made up by the caller, so it is not used.
const ipOf = req => String((process.env.RENDER && req.get('cf-connecting-ip')) || req.ip || '').slice(0, 60);

const WINDOW = 15 * 60000;
const hits = new Map();
const count = k => (hits.get(k) || []).filter(t => Date.now() - t < WINDOW).length;
const add = k => hits.set(k, (hits.get(k) || []).filter(t => Date.now() - t < WINDOW).concat(Date.now()));
setInterval(() => { for (const k of hits.keys()) if (!count(k)) hits.delete(k); }, WINDOW).unref();

function log(event, email, req, by) {
  try { db.prepare('INSERT INTO auth_log (event, email, by, ip) VALUES (?,?,?,?)').run(event, String(email || '').slice(0, 120), by || '', req ? ipOf(req) : ''); }
  catch (e) { /* never block a sign-in over the log */ }
}
const keys = (req, email) => [[`p:${email}|${ipOf(req)}`, 8], [`e:${email}`, 40], [`i:${ipOf(req)}`, 40]];
const locked = (req, email) => keys(req, email).some(([k, n]) => count(k) >= n);
function failed(req, email) {
  keys(req, email).forEach(([k]) => add(k));
  log(locked(req, email) ? 'locked' : 'failed', email, req);
}
const passed = (req, email) => { hits.delete(`p:${email}|${ipOf(req)}`); log('signed in', email, req); };
// Simple cap for other open forms. True when over the limit.
function over(req, name, max) { const k = `${name}:${ipOf(req)}`; if (count(k) >= max) return true; add(k); return false; }

const endSessions = id => db.prepare('UPDATE users SET session_no = session_no + 1 WHERE id=?').run(id);

function headers(app) {
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'"
    });
    if (process.env.RENDER) res.set('Strict-Transport-Security', 'max-age=31536000');
    if (req.path.startsWith('/api/') && !req.path.startsWith('/api/public/')) res.set('Cache-Control', 'no-store');
    next();
  });
}

function alerts(user) {
  if (!user || user.role !== 'admin') return [];
  const r = db.prepare(`SELECT email, COUNT(*) n FROM auth_log WHERE event='locked' AND at >= datetime('now','-1 day') GROUP BY email ORDER BY n DESC LIMIT 3`).all();
  return r.length ? [{ level: 'warn', kind: 'security', title: 'Repeated wrong passwords', detail: r.map(x => x.email).join(', ') + ' in the last day', go: null }] : [];
}

function mount(app, auth) {
  app.get('/api/admin/auth-log', auth, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
    res.json({ log: db.prepare('SELECT at, event, email, by, ip FROM auth_log ORDER BY id DESC LIMIT 200').all() });
  });
  const tidy = () => { try { db.prepare(`DELETE FROM auth_log WHERE at < datetime('now','-365 days')`).run(); } catch (e) { /* later */ } };
  tidy(); setInterval(tidy, 86400000).unref();
}

module.exports = { headers, mount, alerts, ipOf, locked, failed, passed, over, log, endSessions };
