/**
 * Watchdog: tells someone when the HVAC PC, or a sensor, goes quiet.
 *
 * The plant gateway stopped on Sun Dec 6 2026 and the app only showed
 * "last communicated 47 hours ago". This module watches each feed on its own
 * and opens a plant alarm when one stops, so it pages like any other alarm:
 *
 *   wd.gateway  the Clubhouse IQ Gateway task (posts /api/plant/ingest)
 *   wd.scanner  the BAS Scan task (posts /api/plant/bas)
 *   wd.control  the BAS Control task (polls for setpoint commands)
 *   wd.stuck.*  a temperature that has not moved at all for hours while
 *               readings keep arriving (a failed or disconnected sensor)
 *
 * The plant rule "stale" (no data at all) still covers the whole PC being
 * off; the per-feed alarms stay quiet while "stale" is open, so a dead PC
 * sends one alert, not four.
 *
 * A feed that has never reported, or not in the last 14 days, is treated as
 * not installed and never alarms.
 *
 * Every gap is logged in plant_gaps with when it started and ended, and shows
 * on the Plant screen.
 *
 * Settings (all optional, in Render):
 *   WATCHDOG_MIN      minutes of silence before a feed alarms (default 15)
 *   STUCK_HOURS       hours a temperature must sit perfectly still (default 6)
 *   WATCHDOG_OFF=true turns it all off
 *
 * Acknowledge from a phone: alerts carry a link (and an Acknowledge button on
 * ntfy) signed with the server's JWT_SECRET, good for that one alarm only.
 * Pushover emergency alerts call back here when someone taps Acknowledge.
 */
const crypto = require('crypto');
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS watchdog_seen (
  source TEXT PRIMARY KEY,
  last_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plant_gaps (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  source     TEXT NOT NULL,
  label      TEXT DEFAULT '',
  started_at TEXT NOT NULL,
  ended_at   TEXT,
  minutes    INTEGER,
  alarm_id   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_gaps_start ON plant_gaps(started_at);
`);
// plant.js calls this again after it creates plant_alarms (fresh database).
function ensureColumns() {
  const have = db.prepare('PRAGMA table_info(plant_alarms)').all().map(c => c.name);
  if (have.length) {
    if (!have.includes('nag_count')) db.exec('ALTER TABLE plant_alarms ADD COLUMN nag_count INTEGER DEFAULT 0');
    if (!have.includes('last_nag_at')) db.exec('ALTER TABLE plant_alarms ADD COLUMN last_nag_at TEXT');
    if (!have.includes('po_receipt')) db.exec('ALTER TABLE plant_alarms ADD COLUMN po_receipt TEXT');
  }
}
ensureColumns();

const OFF = () => String(process.env.WATCHDOG_OFF || '').toLowerCase() === 'true';
const QUIET_MIN = () => Math.max(5, parseFloat(process.env.WATCHDOG_MIN || '15'));
const STUCK_H = () => Math.max(1, parseFloat(process.env.STUCK_HOURS || '6'));
const INSTALLED_DAYS = 14;
const iso = d => (d || new Date()).toISOString();

const FEEDS = {
  gateway: { label: 'Clubhouse IQ Gateway task', what: 'chiller, tower, boiler and air handler readings',
    fix: 'On the HVAC PC (A8), open Task Scheduler and check that "Clubhouse IQ Gateway" is Running. If it stopped on its own after 3 days, run gateway\\fix_task_limits.bat as administrator.' },
  scanner: { label: 'BAS Scan task', what: 'fan coil, exhaust fan, walk-in and zone readings',
    fix: 'On the HVAC PC (A8), check that "Clubhouse IQ BAS Scan" is Running in Task Scheduler. If it stopped after 3 days, run gateway\\fix_task_limits.bat as administrator.' },
  control: { label: 'BAS Control task', what: 'setpoint and damper changes from the app',
    fix: 'On the HVAC PC (A8), check that "Clubhouse IQ BAS Control" is Running in Task Scheduler. Setpoint changes from the app wait until it is back.' }
};

// Temperatures worth watching for a frozen value. A real chilled water or
// space temperature always wanders a little; one that holds to the tenth of a
// degree for hours is a dead sensor or a point stuck in override.
const STUCK_KEYS = [
  ['lchwt', 'Leaving chilled water'], ['chws', 'CHW supply to building'], ['chwr', 'CHW return'],
  ['ecwt', 'Condenser water to chiller'], ['oa_db', 'Outside air'], ['walkin_temp', 'Walk-in cooler'],
  ['hws', 'Heating hot water supply'], ['hwr', 'Heating hot water return']
];

function seen(source) {
  if (!FEEDS[source]) return;
  db.prepare(`INSERT INTO watchdog_seen (source, last_at) VALUES (?, ?) ON CONFLICT(source) DO UPDATE SET last_at=excluded.last_at`).run(source, iso());
}

function lastSeen() {
  const out = {};
  for (const r of db.prepare('SELECT source, last_at FROM watchdog_seen').all()) out[r.source] = r.last_at;
  // The control task already records each poll in bas_ctl_state.
  try {
    const r = db.prepare(`SELECT v FROM bas_ctl_state WHERE k='gw_last_poll'`).get();
    if (r && r.v && (!out.control || r.v > out.control)) out.control = r.v;
  } catch (e) { /* controls not loaded */ }
  return out;
}

function minsSince(ts) { return ts ? (Date.now() - Date.parse(ts)) / 60000 : null; }
function fmtMin(m) {
  if (m == null) return '?';
  if (m < 90) return Math.round(m) + ' minutes';
  if (m < 48 * 60) return (m / 60).toFixed(m < 600 ? 1 : 0) + ' hours';
  return Math.round(m / 1440) + ' days';
}

/* Hits for plant.evaluate(). x is the plant value bag (x.staleMin set). */
function hits(x) {
  if (OFF()) return [];
  const out = [];
  const quiet = QUIET_MIN();
  const allQuiet = x && x.staleMin != null && x.staleMin > 10; // the plant "stale" rule is open
  const ls = lastSeen();
  for (const [src, f] of Object.entries(FEEDS)) {
    const m = minsSince(ls[src]);
    if (m == null || m > INSTALLED_DAYS * 1440) continue;      // not installed, or retired
    if (m <= quiet || allQuiet) continue;
    out.push({ id: 'wd.' + src, level: 'warn', eq: 'HVAC PC (A8)',
      title: `${f.label} stopped sending`,
      detail: `Nothing from the ${f.label} for ${fmtMin(m)} (last ${new Date(ls[src]).toLocaleString('en-US', { timeZone: process.env.TZ_NAME || 'America/Chicago' })}). The app is not getting ${f.what}. ${f.fix}` });
  }
  if (!allQuiet) out.push(...stuckHits());
  return out;
}

let stuckCache = { at: 0, hits: [] };
function stuckHits() {
  // A few range queries over hours of readings; once every 10 minutes is plenty.
  if (Date.now() - stuckCache.at < 10 * 60000) return stuckCache.hits;
  const hours = STUCK_H();
  const since = iso(new Date(Date.now() - hours * 3600e3));
  const q = db.prepare(`SELECT COUNT(*) n, MIN(value) lo, MAX(value) hi, MIN(ts) first FROM plant_readings WHERE key=? AND ts>=? AND value IS NOT NULL`);
  const older = db.prepare(`SELECT 1 FROM plant_readings WHERE key=? AND ts<? LIMIT 1`);
  const res = [];
  for (const [k, label] of STUCK_KEYS) {
    const r = q.get(k, since);
    // Needs readings across the whole window (not a feed that just started).
    if (!r || r.n < 12 || !older.get(k, since)) continue;
    if (r.hi - r.lo < 0.05) res.push({ id: 'wd.stuck.' + k, level: 'warn', eq: 'Sensor: ' + label,
      title: `${label} reading stuck at ${(+r.lo).toFixed(1)}`,
      detail: `${r.n} readings over ${hours} hours, all exactly ${(+r.lo).toFixed(1)}. A real ${label.toLowerCase()} moves a little. Check the sensor, its wiring, and whether the BAS point is in override.` });
  }
  stuckCache = { at: Date.now(), hits: res };
  return res;
}

/* Called by plant.evaluate when an alarm opens or clears. */
const GAP_RULE = /^(stale|wd\.(gateway|scanner|control))$/;
function onOpened(alarm) {
  if (!GAP_RULE.test(alarm.rule)) return;
  const src = alarm.rule === 'stale' ? 'all' : alarm.rule.slice(3);
  const label = src === 'all' ? 'All plant data (HVAC PC)' : FEEDS[src].label;
  // The gap started when the feed went quiet, not when the alarm opened.
  const ls = lastSeen();
  let start = alarm.started_at;
  if (src !== 'all' && ls[src] && ls[src] < start) start = ls[src];
  if (src === 'all') { const t = db.prepare('SELECT MAX(ts) t FROM plant_latest').get(); if (t && t.t && t.t < start) start = t.t; }
  db.prepare('INSERT INTO plant_gaps (source, label, started_at, alarm_id) VALUES (?,?,?,?)').run(src, label, start, alarm.id);
}
function onCleared(alarm, at) {
  if (!GAP_RULE.test(alarm.rule)) return;
  const g = db.prepare('SELECT * FROM plant_gaps WHERE alarm_id=? AND ended_at IS NULL').get(alarm.id);
  if (!g) return;
  const mins = Math.round((Date.parse(at) - Date.parse(g.started_at)) / 60000);
  db.prepare('UPDATE plant_gaps SET ended_at=?, minutes=? WHERE id=?').run(at, mins, g.id);
}
function gaps(limit) {
  return db.prepare('SELECT * FROM plant_gaps ORDER BY started_at DESC LIMIT ?').all(limit || 20);
}

/* ---------------- acknowledge from a phone ---------------- */
const SECRET = () => process.env.JWT_SECRET || 'change-me-in-production';
function sign(what) { return crypto.createHmac('sha256', SECRET()).update(String(what)).digest('base64url').slice(0, 32); }
function tokenOk(what, t) {
  const want = sign(what), got = String(t || '');
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
const ackToken = id => sign('ack:' + id);
function ackLink(base, id) { return base ? `${base}/ack/${id}?t=${ackToken(id)}` : ''; }
function pushoverCallback(base) { return base ? `${base}/api/public/pushover-ack?t=${sign('pushover')}` : ''; }

async function cancelPushover(receipt) {
  if (!receipt || !process.env.PUSHOVER_TOKEN) return;
  try {
    await fetch(`https://api.pushover.net/1/receipts/${encodeURIComponent(receipt)}/cancel.json`, {
      method: 'POST', body: new URLSearchParams({ token: process.env.PUSHOVER_TOKEN })
    });
  } catch (e) { /* best effort */ }
}

// Mark an alarm acknowledged (from the app, a phone link, or Pushover).
function ack(id, by) {
  const a = db.prepare('SELECT * FROM plant_alarms WHERE id=?').get(id);
  if (!a) return null;
  if (!a.acked_at) db.prepare('UPDATE plant_alarms SET acked_by=?, acked_at=? WHERE id=?').run(String(by || '').slice(0, 80), iso(), a.id);
  if (a.po_receipt) cancelPushover(a.po_receipt);
  return db.prepare('SELECT * FROM plant_alarms WHERE id=?').get(id);
}

const escH = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escH(title)}</title><style>body{font-family:Arial,Helvetica,sans-serif;background:#FBF9F4;color:#1A2436;margin:0}
.b{background:#1F3A63;color:#F3EFE5;padding:14px 18px;font-family:Georgia,serif;font-size:20px;border-bottom:3px solid #B79B5B}
.c{padding:18px;max-width:520px}button{background:#1F3A63;color:#fff;border:0;border-radius:6px;padding:14px 18px;font-size:17px;width:100%}
.d{color:#4A5466}</style></head><body><div class="b">Clubhouse IQ</div><div class="c">${body}</div></body></html>`;
}

function mount(app) {
  // Ack page. GET only shows the alarm; the button POSTs, so a link preview
  // in a text app can't acknowledge by opening the link.
  app.get('/ack/:id', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = parseInt(req.params.id, 10);
    if (!tokenOk('ack:' + id, req.query.t)) return res.status(403).send(page('Link not valid', '<p>This acknowledge link is not valid. Open the app instead.</p>'));
    const a = db.prepare('SELECT * FROM plant_alarms WHERE id=?').get(id);
    if (!a) return res.status(404).send(page('Not found', '<p>That alarm is no longer on file.</p>'));
    const state = a.cleared_at ? '<p class="d">This alarm has already cleared.</p>' : a.acked_at ? `<p class="d">Acknowledged by ${escH(a.acked_by)} at ${escH(new Date(a.acked_at).toLocaleString('en-US', { timeZone: process.env.TZ_NAME || 'America/Chicago' }))}.</p>` : '';
    res.send(page('Acknowledge alarm', `<h2 style="font-family:Georgia,serif">${escH(a.title)}</h2><p>${escH(a.detail)}</p>${state}` +
      (a.acked_at ? '' : `<form method="post" action="/api/public/alarm-ack/${id}?t=${encodeURIComponent(req.query.t)}"><label class="d" style="display:block;margin-bottom:6px">Your name</label>
      <input name="by" maxlength="60" style="width:100%;padding:12px;font-size:16px;margin-bottom:12px;box-sizing:border-box" placeholder="Stephen">
      <button type="submit">Acknowledge, I'm on it</button></form><p class="d" style="font-size:13px">This stops the repeat alerts for this alarm.</p>`)));
  });
  // From the ack page form, or the ntfy Acknowledge button (POST, no body).
  app.post('/api/public/alarm-ack/:id', require('express').urlencoded({ extended: false, limit: '4kb' }), (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!tokenOk('ack:' + id, req.query.t)) return res.status(403).json({ error: 'Link not valid' });
    const by = String((req.body && req.body.by) || '').trim().slice(0, 60) || 'Phone alert';
    const a = ack(id, by);
    if (!a) return res.status(404).json({ error: 'Alarm not found' });
    if ((req.get('content-type') || '').includes('form')) return res.send(page('Acknowledged', `<h2 style="font-family:Georgia,serif">Acknowledged</h2><p>${escH(a.title)}</p><p class="d">Repeat alerts for this alarm have stopped.</p>`));
    res.json({ ok: true });
  });
  // Pushover emergency-priority callback (receipt acknowledged on a phone).
  app.post('/api/public/pushover-ack', require('express').urlencoded({ extended: false, limit: '8kb' }), (req, res) => {
    if (!tokenOk('pushover', req.query.t)) return res.status(403).end();
    const b = req.body || {};
    if (String(b.acknowledged) !== '1' || !b.receipt) return res.json({ ok: true });
    const a = db.prepare('SELECT id FROM plant_alarms WHERE po_receipt=?').get(String(b.receipt));
    if (a) ack(a.id, 'Pushover' + (b.acknowledged_by_device ? ' (' + String(b.acknowledged_by_device).slice(0, 40) + ')' : ''));
    res.json({ ok: true });
  });
}

module.exports = {
  ensureColumns,
  resetCache: () => { stuckCache = { at: 0, hits: [] }; }, mount, seen, hits, onOpened, onCleared, gaps, ack, ackLink, ackToken, pushoverCallback, cancelPushover, lastSeen, FEEDS, tokenOk };
