/*
 * Automatic long-term trend log (12/27).
 *
 * The raw readings are deleted after 14 to 90 days. Every hour this turns them
 * into one row per point with the average, low and high, and keeps those for
 * 400 days; every day into one row kept for good. Nobody starts a trend: any
 * reading the app maps, every setpoint and output that can be adjusted, and
 * every point that was ever changed or starred is logged from the time it
 * first reports.
 *
 * Averages are weighted by time, because most points are stored on change.
 * Values are kept as whole numbers x100 to stay small, and hours in a row that
 * did not move share one row (r = how many more hours it covers, up to a week),
 * so thousands of setpoints that rarely change cost almost nothing.
 */
const { db, DB_FILE } = require('./db');
const { okHour } = require('./sensors'); // hours that hold an unplugged sensor's -148 are skipped
const fs = require('fs'), path = require('path');

db.exec(`
CREATE TABLE IF NOT EXISTS trend_keys (id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, done_to INTEGER, pinned INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS trend_hour (k INTEGER NOT NULL, h INTEGER NOT NULL, a INTEGER, lo INTEGER, hi INTEGER, r INTEGER DEFAULT 0, PRIMARY KEY (k, h)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS trend_day (k INTEGER NOT NULL, d TEXT NOT NULL, a INTEGER, lo INTEGER, hi INTEGER, n INTEGER, PRIMARY KEY (k, d)) WITHOUT ROWID;
`);

const HOUR = 3600e3, HOLD = 75 * 60000, KEEP_H = 400 * 24, TZ = process.env.TZ_NAME || 'America/Chicago';
const iso = t => new Date(t).toISOString();
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }), dayCache = new Map();
function dayOf(h) { let d = dayCache.get(h); if (!d) { if (dayCache.size > 20000) dayCache.clear(); d = dayFmt.format(new Date(h * HOUR)); dayCache.set(h, d); } return d; }

const S = {
  keyRow: db.prepare('SELECT * FROM trend_keys WHERE key=?'), addKey: db.prepare('INSERT OR IGNORE INTO trend_keys (key) VALUES (?)'),
  first: db.prepare('SELECT MIN(ts) t FROM plant_readings WHERE key=? AND value IS NOT NULL'),
  rows: db.prepare('SELECT ts, value v FROM plant_readings WHERE key=? AND ts>=? AND ts<? AND value IS NOT NULL ORDER BY ts'),
  before: db.prepare('SELECT ts, value v FROM plant_readings WHERE key=? AND ts<? AND ts>=? AND value IS NOT NULL ORDER BY ts DESC LIMIT 1'),
  putH: db.prepare('INSERT INTO trend_hour (k,h,a,lo,hi,r) VALUES (?,?,?,?,?,?)'),
  cutH: db.prepare('DELETE FROM trend_hour WHERE k=? AND h>=?'),
  setR: db.prepare('UPDATE trend_hour SET r=? WHERE k=? AND h=?'),
  lastH: db.prepare('SELECT * FROM trend_hour WHERE k=? AND h<? ORDER BY h DESC LIMIT 1'),
  done: db.prepare('UPDATE trend_keys SET done_to=? WHERE id=?'),
  hours: db.prepare('SELECT h, a, lo, hi, r FROM trend_hour WHERE k=? AND h>=? AND h<? ORDER BY h'),
  putD: db.prepare('INSERT INTO trend_day (k,d,a,lo,hi,n) VALUES (?,?,?,?,?,?) ON CONFLICT(k,d) DO UPDATE SET a=excluded.a, lo=excluded.lo, hi=excluded.hi, n=excluded.n WHERE excluded.n >= trend_day.n'),
  days: db.prepare('SELECT d, a, lo, hi, n FROM trend_day WHERE k=? AND d>=? ORDER BY d')
};

const RUN = 167;
/* Every hour in [from, to), with shared rows opened back up. */
function hoursOf(k, from, to) {
  const out = [];
  for (const x of S.hours.all(k, from - RUN - 1, to)) for (let h = Math.max(x.h, from); h <= x.h + x.r && h < to; h++) out.push({ h, a: x.a, lo: x.lo, hi: x.hi });
  return out;
}
/* Rewrite everything from this hour on: what was there, with the new hours over it. */
function store(k, from, upto, fresh) {
  const all = new Map(hoursOf(k, from, upto).map(x => [x.h, x])); for (const x of fresh) all.set(x.h, x);
  S.cutH.run(k, from);
  let p = S.lastH.get(k, from); if (p && p.h + p.r >= from) { p.r = from - p.h - 1; S.setR.run(p.r, k, p.h); }
  let isNew = false; const flush = () => { if (p) isNew ? S.putH.run(k, p.h, p.a, p.lo, p.hi, p.r) : S.setR.run(p.r, k, p.h); };
  for (const x of [...all.values()].sort((a, b) => a.h - b.h)) {
    if (p && x.h === p.h + p.r + 1 && p.r < RUN && x.lo === x.hi && x.lo === p.lo && x.hi === p.hi && x.a === p.a) { p.r++; continue; }
    flush(); p = { h: x.h, a: x.a, lo: x.lo, hi: x.hi, r: 0 }; isNew = true;
  }
  flush();
}

/* Which points get logged. Mapped readings always; raw points when they can be
   adjusted, were changed, or someone starred them. */
function wanted() {
  const keep = new Set(db.prepare('SELECT key FROM trend_keys WHERE pinned=1').all().map(r => r.key)), pts = require('./points'), bas = require('./bas');
  const opened = {}; db.prepare('SELECT * FROM bas_point_ctl').all().forEach(r => { opened[r.dev + ':' + r.obj] = r; });
  for (const p of db.prepare(`SELECT dev, obj, name, value, units FROM bas_points WHERE obj NOT LIKE '_I %'`).all())
    if (pts.classify(p, opened[p.dev + ':' + p.obj]).state === 'open') keep.add(bas.ptKeyFor(p.dev, p.obj));
  for (const c of db.prepare('SELECT DISTINCT device, object FROM bas_commands').all()) keep.add(bas.ptKeyFor(c.device, c.object));
  return db.prepare(`SELECT key FROM plant_latest WHERE value IS NOT NULL`).all().map(r => r.key).filter(k => !k.startsWith('pt.') || keep.has(k));
}

function rollKey(key, upto) {
  S.addKey.run(key);
  const k = S.keyRow.get(key); let from = k.done_to;
  if (from == null) { const f = S.first.get(key).t; if (!f) return 0; from = Math.floor(Date.parse(f) / HOUR); }
  if (from >= upto) return 0;
  const t0 = from * HOUR, t1 = upto * HOUR, rows = S.rows.all(key, iso(t0), iso(t1)), b = S.before.get(key, iso(t0), iso(t0 - HOLD));
  if (b) rows.unshift(b);
  const H = new Map();
  const cell = h => { let c = H.get(h); if (!c) H.set(h, c = { s: 0, w: 0, lo: Infinity, hi: -Infinity }); return c; };
  for (let i = 0; i < rows.length; i++) {
    const v = rows[i].v; if (!Number.isFinite(v) || Math.abs(v) > 1e9) continue;
    let a = Math.max(Date.parse(rows[i].ts), t0); const end = Math.min(i + 1 < rows.length ? Date.parse(rows[i + 1].ts) : t1, Date.parse(rows[i].ts) + HOLD, t1);
    if (end <= a) { if (a < t1 && Date.parse(rows[i].ts) >= t0) { const c = cell(Math.floor(a / HOUR)); c.lo = Math.min(c.lo, v); c.hi = Math.max(c.hi, v); if (!c.w) { c.s = v; c.w = 1; } } continue; }
    while (a < end) { const h = Math.floor(a / HOUR), e = Math.min(end, (h + 1) * HOUR), c = cell(h); c.s += v * (e - a); c.w += e - a; c.lo = Math.min(c.lo, v); c.hi = Math.max(c.hi, v); a = e; }
  }
  const days = new Set(), fresh = [];
  for (const [h, c] of H) if (c.w) { fresh.push({ h, a: Math.round(c.s / c.w * 100), lo: Math.round(c.lo * 100), hi: Math.round(c.hi * 100) }); days.add(dayOf(h)); }
  db.transaction(() => {
    if (fresh.length) store(k.id, from, upto, fresh);
    S.done.run(upto, k.id);
    if (days.size) {
      const D = {}; for (const r of hoursOf(k.id, from - 26, upto)) { const d = dayOf(r.h); if (!days.has(d)) continue; const c = D[d] = D[d] || { s: 0, n: 0, lo: Infinity, hi: -Infinity }; c.s += r.a; c.n++; c.lo = Math.min(c.lo, r.lo); c.hi = Math.max(c.hi, r.hi); }
      for (const [d, c] of Object.entries(D)) S.putD.run(k.id, d, Math.round(c.s / c.n), c.lo, c.hi, c.n);
    }
  })();
  return H.size;
}

/* Older records arrived from a controller's own log: work those hours again. */
function redo(logs, keysFor) {
  const up = db.prepare('UPDATE trend_keys SET done_to=? WHERE key=? AND done_to>?');
  for (const L of logs) {
    const recs = (L.records || []).filter(Array.isArray); if (!recs.length) continue;
    const t = Math.min(...recs.map(r => Date.parse(r[0])).filter(Number.isFinite)); if (!Number.isFinite(t)) continue;
    const h = Math.floor(Math.max(t, Date.now() - 90 * 24 * HOUR) / HOUR);
    for (const k of keysFor[(L.src_dev || L.dev) + ':' + L.src_obj] || []) up.run(h, k, h);
  }
}

let running = false, last = { at: null, keys: 0, rows: 0, error: '' };
/* A few points at a time, so the app stays quick while the first fill runs. */
async function run() {
  if (running) return; running = true;
  try {
    const upto = Math.floor((Date.now() - 10 * 60000) / HOUR), keys = wanted(); let rows = 0, t = Date.now();
    for (const k of keys) { rows += rollKey(k, upto); if (Date.now() - t > 40) { await new Promise(r => setTimeout(r, 20)); t = Date.now(); } }
    // Disk low: keep half a year of hours instead of 13 months. Days are never dropped.
    const fr = free(), keepH = fr != null && fr < 200 * 1048576 ? 180 * 24 : KEEP_H;
    db.prepare('DELETE FROM trend_hour WHERE h < ?').run(upto - keepH);
    last = { at: iso(Date.now()), keys: keys.length, rows, error: '' };
  } catch (e) { last.error = e.message; console.log('Trend log: ' + e.message); } finally { running = false; }
}
function free() { try { const s = fs.statfsSync(path.dirname(DB_FILE)); return s.bavail * s.bsize; } catch (e) { return null; } }

/* Hourly averages for one point: [[ms, avg, lo, hi]]. */
function hourly(key, since, until) {
  const k = S.keyRow.get(key); if (!k) return [];
  return hoursOf(k.id, Math.floor(since / HOUR), Math.ceil(until / HOUR)).filter(r => okHour(key, r.lo / 100)).map(r => [r.h * HOUR, r.a / 100, r.lo / 100, r.hi / 100]);
}
function daily(key, days) { const k = S.keyRow.get(key); return k ? S.days.all(k.id, dayFmt.format(new Date(Date.now() - days * 864e5))).filter(r => okHour(key, r.lo / 100)).map(r => ({ d: r.d, a: r.a / 100, lo: r.lo / 100, hi: r.hi / 100, n: r.n })) : []; }

/* History before the oldest raw reading, averaged into the chart's buckets.
   rows: what the raw query gave ({ b: seconds, v }). */
function older(key, since, until, bucket, rows) {
  const s = Date.parse(since), stop = rows.length ? rows[0].b * 1000 : Date.parse(until);
  if (stop - s < 2 * HOUR) return rows;
  const B = new Map();
  for (const [t, a] of hourly(key, s, stop)) { const b = Math.floor(t / 1000 / bucket) * bucket; if (t < s || b * 1000 >= stop) continue; const c = B.get(b) || [0, 0]; c[0] += a; c[1]++; B.set(b, c); }
  return [...B].map(([b, c]) => ({ b, v: c[0] / c[1] })).concat(rows);
}

/* Changes made to the point behind each key, for the marks on the chart. */
function changes(keys, since, until) {
  const out = [];
  for (const key of keys) {
    const r = refOf(key); if (!r) continue;
    for (const c of db.prepare(`SELECT id, action, value, prev, reason, requested_by, done_at FROM bas_commands WHERE device=? AND object=? AND status='done' AND done_at>=? AND done_at<=? ORDER BY id DESC LIMIT 60`).all(r.dev, r.obj, since, until))
      out.push({ key, t: Date.parse(c.done_at), action: c.action, value: c.value, prev: c.prev, by: c.requested_by, reason: c.reason });
  }
  return out;
}
function refOf(key) {
  const m = key.match(/^(?:pt|rpk)\.(\d+)\.([A-Z]+)_(\d+)$/); if (m) return { dev: +m[1], obj: `${m[2]} ${m[3]}` };
  const bas = require('./bas'), a = key.match(/^ahu\.(\d+)\.(\w+)$/);
  if (a) { const dev = +a[1], o = (bas.overridesAll()['ahu.' + dev] || {})[a[2]]; if (o) return { dev, obj: o.obj }; const obj = bas.mapAhu(dev, bas.pointsByDev([dev])[dev] || [])[a[2]]; return obj ? { dev, obj } : null; }
  const e = bas.allEquip().find(x => key.startsWith(x.id + '.')); if (!e) return null;
  return bas.mapEquip(e, bas.pointsByDev(), bas.overridesAll())[key.slice(e.id.length + 1)] || null;
}

/* Names for every logged point, for the picker. */
function catalog() {
  const plant = require('./plant'), bas = require('./bas'), names = require('./points').devNames(), out = [];
  const have = {}; db.prepare('SELECT id, key, pinned FROM trend_keys WHERE done_to IS NOT NULL').all().forEach(k => { have[k.key] = k; });
  const add = (key, group, name, units) => { if (have[key]) { out.push({ key, group, name, units: units || '', pinned: !!have[key].pinned }); delete have[key]; } };
  plant.POINTS.forEach(p => add(p.key, 'Central plant', p.label, p.units));
  plant.AHUS.forEach(a => plant.AHU_PTS.forEach(p => add(`ahu.${a.dev}.${p.key}`, `${a.tag} ${a.name}`, p.label, p.units)));
  bas.allEquip().forEach(e => (bas.ROLES[e.kind] || bas.ROLES.other).forEach(([r, l, u]) => add(`${e.id}.${r}`, `${e.tag} ${e.name}`, l, u)));
  const pn = {}; db.prepare('SELECT dev, obj, name, units FROM bas_points').all().forEach(p => { pn[bas.ptKeyFor(p.dev, p.obj)] = p; });
  Object.keys(have).forEach(k => { const p = pn[k]; if (p) add(k, names[p.dev] || `Device ${p.dev}`, p.name || p.obj, p.units); });
  return out;
}

function mount(app, auth) {
  setTimeout(run, 90000).unref(); setInterval(run, 15 * 60000).unref();
  const see = (req, res) => req.user.role === 'staff' ? (res.status(403).json({ error: 'Not available for department staff' }), false) : true;
  app.get('/api/plant/trendlog', auth, (req, res) => {
    if (!see(req, res)) return;
    const oldest = db.prepare('SELECT MIN(d) d FROM trend_day').get().d, fr = free();
    res.json({ points: catalog(), oldest, last, free_mb: fr == null ? null : Math.round(fr / 1048576), low: fr != null && fr < 300 * 1048576 });
  });
  app.post('/api/plant/trendlog/pin', auth, (req, res) => {
    if (!['admin', 'manager', 'tech'].includes(req.user.role)) return res.status(403).json({ error: 'Your role can view trends but not change them' });
    const key = String((req.body || {}).key || ''); if (!require('./bas').validKey(key)) return res.status(400).json({ error: 'Unknown point' });
    S.addKey.run(key); db.prepare('UPDATE trend_keys SET pinned=1 WHERE key=?').run(key); try { rollKey(key, Math.floor((Date.now() - 10 * 60000) / HOUR)); } catch (e) { /* next run */ }
    res.json({ ok: true });
  });
  // Download: one row per hour (or day past 90 days), one column per point.
  app.get('/api/plant/trendlog.csv', auth, (req, res) => {
    if (!see(req, res)) return;
    const keys = String(req.query.keys || '').split(',').filter(Boolean).slice(0, 12), days = Math.min(3650, Math.max(1, parseInt(req.query.days, 10) || 30));
    const names = Object.fromEntries(catalog().map(p => [p.key, `${p.group} ${p.name}${p.units ? ' (' + p.units + ')' : ''}`])), by = new Map();
    const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' });
    keys.forEach((k, i) => (days > 90 ? daily(k, days).map(r => [r.d, r.a, r.lo, r.hi]) : hourly(k, Date.now() - days * 864e5, Date.now()))
      .forEach(([t, a, lo, hi]) => { let r = by.get(t); if (!r) by.set(t, r = []); r[i] = [a, lo, hi]; }));
    // A leading = + - or @ in a name would run as a formula in a spreadsheet.
    const cell = s => { s = String(s); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const out = [['Time', ...keys.flatMap(k => ['average', 'low', 'high'].map(x => cell(`${names[k] || k} ${x}`)))].join(',')];
    [...by.keys()].sort((a, b) => a < b ? -1 : 1).forEach(t => out.push([typeof t === 'number' ? fmt.format(new Date(t)) : t, ...keys.flatMap((_, i) => by.get(t)[i] || ['', '', ''])].join(',')));
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="trend-log.csv"').send(out.join('\n') + '\n');
  });
}

module.exports = { mount, run, rollKey, redo, hourly, daily, older, changes, refOf, catalog, wanted, free };
