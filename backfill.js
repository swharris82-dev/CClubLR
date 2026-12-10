/* Fill gaps in the kitchen temperature log from BAS trend history (12/10).
 *
 * Only boxes that have a BAS trend fill in:
 *   Walk-in cooler   <- walkin_temp        (plant point, trends kept 90 days)
 *   Walk-in freezer  <- ref.101105-8.temp  (WI-FRZ, BAS points kept 21 days)
 * The cook line reach-in and the bar cooler have no BAS point.
 *
 * For every past day and shift (AM before noon, PM after) that has no log
 * entry at all, it takes the trend reading closest to 9:00 AM or 3:00 PM club
 * time, within 90 minutes. Hand logs are never changed or doubled up.
 *
 * Each added entry is marked: by = 'BAS trend' and note = NOTE, so the log,
 * the inspector binder and the check score can tell it apart from a hand
 * check. No work order is opened for an out-of-range trend reading. Undo
 * removes exactly those rows.
 *
 * GET  /api/kitchen/backfill        preview (what would be added), managers
 * POST /api/kitchen/backfill        add them, managers
 * POST /api/kitchen/backfill/undo   remove every added entry, managers
 * On start, the server logs a one-line preview so it can be checked from the
 * host's logs without opening the app.
 */
const { db } = require('./db');

const TZ = process.env.TZ_NAME || 'America/Chicago';
const BY = 'BAS trend';
const NOTE = 'Filled in from BAS trend history, not a hand check';
const SLOT_MIN = { am: 9 * 60, pm: 15 * 60 };
const WINDOW_MIN = 90;

const SOURCES = [
  { box: 'Walk-in cooler', key: 'walkin_temp', keepDays: 90,
    find: ps => ps.find(p => p.kind === 'cooler' && /walk/i.test(p.name)) },
  { box: 'Walk-in freezer', key: 'ref.101105-8.temp', keepDays: 21,
    find: ps => ps.find(p => p.kind === 'freezer' && /walk/i.test(p.name)) || ps.find(p => p.kind === 'freezer') }
];

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function ms(t) { const s = String(t); return Date.parse(s.includes('T') ? s : s.replace(' ', 'T') + 'Z'); }
function local(t) {
  const f = fmt.formatToParts(new Date(ms(t))), g = k => (f.find(x => x.type === k) || {}).value;
  const h = parseInt(g('hour'), 10), m = parseInt(g('minute'), 10);
  return { date: `${g('year')}-${g('month')}-${g('day')}`, min: h * 60 + m, slot: h < 12 ? 'am' : 'pm' };
}
const sqlTs = t => new Date(ms(t)).toISOString().slice(0, 19).replace('T', ' ');
const okFor = (p, r) => !((p.max_f != null && r > p.max_f) || (p.min_f != null && r < p.min_f));

function isBackfill(l) { return !!l && l.by === BY && l.note === NOTE; }

/* Work out what would be added. Nothing is written. */
function plan() {
  const ps = db.prepare('SELECT * FROM temp_points WHERE active=1 ORDER BY sort, id').all();
  const todayLocal = local(new Date().toISOString()).date;
  const boxes = [];
  for (const s of SOURCES) {
    const p = s.find(ps);
    const out = { box: s.box, key: s.key, keep_days: s.keepDays, point_id: p ? p.id : null, point_name: p ? p.name : null,
      trend_first: null, trend_last: null, trend_n: 0, days: 0, add: [], skipped_logged: 0, skipped_gap: 0, out_of_range: 0 };
    boxes.push(out);
    if (!p) continue;
    const rows = db.prepare('SELECT ts, value FROM plant_readings WHERE key=? AND value IS NOT NULL ORDER BY ts').all(s.key);
    out.trend_n = rows.length;
    if (!rows.length) continue;
    out.trend_first = rows[0].ts; out.trend_last = rows[rows.length - 1].ts;
    const logged = new Set(db.prepare('SELECT at FROM temp_logs WHERE point_id=?').all(p.id).map(l => { const x = local(l.at); return x.date + '|' + x.slot; }));
    const best = {};
    for (const r of rows) {
      const x = local(r.ts);
      if (x.date >= todayLocal) continue; // only finished days
      const k = x.date + '|' + x.slot, d = Math.abs(x.min - SLOT_MIN[x.slot]);
      if (d > WINDOW_MIN) { if (!best[k]) best[k] = null; continue; }
      if (!best[k] || d < best[k].d) best[k] = { d, r, x };
    }
    const dates = new Set();
    for (const [k, b] of Object.entries(best).sort()) {
      if (p.checks < 2 && k.endsWith('|pm')) continue;
      if (logged.has(k)) { out.skipped_logged++; continue; }
      if (!b) { out.skipped_gap++; continue; }
      const reading = Math.round(b.r.value * 10) / 10, ok = okFor(p, reading);
      if (!ok) out.out_of_range++;
      dates.add(b.x.date);
      out.add.push({ point_id: p.id, date: b.x.date, slot: b.x.slot, at: sqlTs(b.r.ts), reading, ok });
    }
    out.days = dates.size;
    out.first_date = out.add.length ? out.add[0].date : null;
    out.last_date = out.add.length ? out.add[out.add.length - 1].date : null;
  }
  const existing = db.prepare('SELECT COUNT(*) n FROM temp_logs WHERE by=? AND note=?').get(BY, NOTE).n;
  return { by: BY, note: NOTE, total: boxes.reduce((n, b) => n + b.add.length, 0), already_added: existing,
    no_trend: ps.filter(p => p.kind !== 'hot' && !boxes.some(b => b.point_id === p.id)).map(p => p.name), boxes };
}

function apply() {
  const pl = plan();
  const ins = db.prepare('INSERT INTO temp_logs (point_id, reading, ok, note, action, by, at) VALUES (?,?,?,?,?,?,?)');
  db.transaction(() => { for (const b of pl.boxes) for (const a of b.add) ins.run(a.point_id, a.reading, a.ok ? 1 : 0, NOTE, '', BY, a.at); })();
  return pl;
}
function undo() { return db.prepare('DELETE FROM temp_logs WHERE by=? AND note=?').run(BY, NOTE).changes; }

function summary(pl) {
  return pl.boxes.map(b => !b.point_id ? `${b.box}: not on the log` : !b.trend_n ? `${b.box}: no trend history` :
    `${b.box}: ${b.add.length} to add over ${b.days} days (${b.first_date || '-'} to ${b.last_date || '-'}), trend ${String(b.trend_first).slice(0, 10)} to ${String(b.trend_last).slice(0, 10)}, ${b.out_of_range} out of range, ${b.skipped_logged} shifts already hand-logged, ${b.skipped_gap} shifts with no reading near the check time`).join('; ') +
    `; already added before: ${pl.already_added}`;
}

function mount(app, auth) {
  const mgr = req => req.user && (req.user.role === 'admin' || req.user.role === 'manager');
  const strip = pl => Object.assign({}, pl, { boxes: pl.boxes.map(b => Object.assign({}, b, { add: undefined, adds: b.add.length,
    by_date: b.add.reduce((o, a) => { (o[a.date] = o[a.date] || []).push({ slot: a.slot, reading: a.reading, ok: a.ok }); return o; }, {}) })) });
  app.get('/api/kitchen/backfill', auth, (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'Managers only' });
    res.json(strip(plan()));
  });
  app.post('/api/kitchen/backfill', auth, (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'Managers only' });
    const pl = apply();
    console.log(`[backfill] ${req.user.email || req.user.id} added ${pl.total} temp log entries from BAS trends`);
    res.json({ added: pl.total, plan: strip(pl) });
  });
  app.post('/api/kitchen/backfill/undo', auth, (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'Managers only' });
    const n = undo();
    console.log(`[backfill] ${req.user.email || req.user.id} removed ${n} trend-filled temp log entries`);
    res.json({ removed: n });
  });
  setTimeout(() => { try { console.log('[backfill preview] ' + summary(plan())); } catch (e) { console.log('[backfill preview] failed: ' + e.message); } }, 5000);
}

module.exports = { mount, plan, apply, undo, summary, isBackfill, BY, NOTE };
