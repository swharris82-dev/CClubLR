/**
 * Energy use per building.
 *
 * Meters: one per building and utility (electric, gas, water), with the
 * account and meter number from the bill.
 *
 * Two ways in, both CSV files the club already gets:
 *   Bills     a sheet with one row per bill: building or meter, start date,
 *             end date, usage (kWh, therms, CCF or gallons), cost and, for
 *             electric, demand kW. Column names are matched loosely
 *             ("Service From", "Read Date", "kWh Used", "Amount Due" all work).
 *   Intervals Entergy's usage download (15-minute or hourly rows with a date
 *             and kWh), for one meter. Rolled up to daily totals and peaks.
 *
 * What it shows: each meter's bills by month with the heating and cooling
 * degree days of the billing period (plantwx.js), use per day, and the same
 * period last year. With 9 or more bills that have degree days, a simple
 * weather model (use per day = base + a x HDD per day + b x CDD per day) gives
 * the expected use for each bill; a bill more than ENERGY_FLAG_PCT (15%)
 * above expected is flagged. With fewer, the flag compares with the same
 * month last year (30%) and says it is not weather adjusted. From interval
 * data, a day more than 1.5 times the usual for that weekday is flagged.
 *
 * Mounted from server.js:  require('./energy').mount(app, auth)
 */
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS energy_meters (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL,
  building  TEXT DEFAULT '',
  utility   TEXT DEFAULT 'electric',
  units     TEXT DEFAULT 'kWh',
  account   TEXT DEFAULT '',
  meter_no  TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS energy_bills (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  meter_id     INTEGER NOT NULL,
  period_start TEXT NOT NULL,
  period_end   TEXT NOT NULL,
  usage        REAL,
  cost         REAL,
  demand_kw    REAL,
  source       TEXT DEFAULT 'csv',
  created_by   TEXT DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(meter_id, period_end)
);
CREATE TABLE IF NOT EXISTS energy_days (
  meter_id INTEGER NOT NULL,
  day      TEXT NOT NULL,
  usage    REAL,
  peak_kw  REAL,
  readings INTEGER,
  PRIMARY KEY (meter_id, day)
);
`);

const UTIL = { electric: 'kWh', gas: 'therms', water: 'gal' };
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const canEdit = u => ['admin', 'manager'].includes(u.role);
const canSee = u => u && !['staff'].includes(u.role);
const FLAG = () => Math.max(5, parseFloat(process.env.ENERGY_FLAG_PCT || '15'));
const dayMs = 86400000;
const days = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / dayMs);
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * dayMs).toISOString().slice(0, 10);

/* ---------------- CSV ---------------- */
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(x => x));
}
const num = v => { if (v == null) return null; const n = parseFloat(String(v).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1')); return isFinite(n) ? n : null; };
// 2026-01-31, 1/31/2026, 01/31/26, Jan 31 2026
function date(v) {
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  const t = Date.parse(s);
  return isFinite(t) && /[a-z]/i.test(s) ? new Date(t).toISOString().slice(0, 10) : null;
}
// Find the header row and the column for each field.
function columns(rows) {
  const want = {
    building: /^(building|location|site|facility|premise|service address|address)/i,
    meter: /(meter|account|acct)/i,
    start: /(start|from|begin|prior read|previous read)/i,
    end: /(end|to\b|thru|through|read date|bill date|statement date|current read)/i,
    date: /^(date|day|usage date|read date)$/i,
    time: /(start time|time|interval)/i,
    usage: /(usage|kwh|therm|ccf|mcf|gallons|consumption|quantity|used)/i,
    cost: /(cost|amount|charge|total|\$|bill)/i,
    demand: /(demand|kw\b|peak)/i
  };
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const head = rows[h].map(x => x.toLowerCase());
    const col = {};
    for (const [k, re] of Object.entries(want)) {
      const i = head.findIndex((x, j) => re.test(x) && !Object.values(col).includes(j) && !(k === 'usage' && /cost|\$|amount/.test(x)) && !(k === 'cost' && /kwh|usage/.test(x)) && !(k === 'demand' && /kwh/.test(x)) && !((k === 'start' || k === 'end') && /time/.test(x)));
      if (i >= 0) col[k] = i;
    }
    if (col.usage != null && (col.end != null || col.date != null || col.start != null)) return { header: h, col };
  }
  return null;
}

// Interval rows (date + time + kWh) for one meter, rolled up by day.
function importIntervals(meterId, rows, hit) {
  const { header, col } = hit;
  const dayCol = col.date != null ? col.date : (col.start != null ? col.start : col.end);
  const agg = {};
  let n = 0;
  for (const r of rows.slice(header + 1)) {
    const d = date(r[dayCol]); const u = num(r[col.usage]);
    if (!d || u == null) continue;
    const a = agg[d] || (agg[d] = { usage: 0, peak: 0, readings: 0 });
    a.usage += u; a.readings++; n++;
    a.peak = Math.max(a.peak, u);
  }
  // Peak kW from the interval length: a 15-minute kWh reading x 4.
  const up = db.prepare(`INSERT INTO energy_days (meter_id, day, usage, peak_kw, readings) VALUES (?,?,?,?,?)
    ON CONFLICT(meter_id, day) DO UPDATE SET usage=excluded.usage, peak_kw=excluded.peak_kw, readings=excluded.readings`);
  db.transaction(() => {
    for (const [d, a] of Object.entries(agg)) {
      const perHour = a.readings >= 90 ? 4 : a.readings >= 22 ? 1 : null;
      up.run(meterId, d, Math.round(a.usage * 100) / 100, perHour ? Math.round(a.peak * perHour * 10) / 10 : null, a.readings);
    }
  })();
  return { kind: 'intervals', readings: n, days: Object.keys(agg).length };
}

function meterFor(name, building, utility, user) {
  const key = clip(name || building, 80);
  if (!key) return null;
  let m = db.prepare('SELECT * FROM energy_meters WHERE lower(name)=lower(?) OR (meter_no<>\'\' AND meter_no=?) OR (account<>\'\' AND account=?)').get(key, key, key);
  if (!m) {
    const u = UTIL[utility] ? utility : 'electric';
    const id = db.prepare('INSERT INTO energy_meters (name, building, utility, units) VALUES (?,?,?,?)').run(key, clip(building, 80), u, UTIL[u]).lastInsertRowid;
    m = db.prepare('SELECT * FROM energy_meters WHERE id=?').get(id);
  }
  return m;
}

function importBills(rows, hit, opt, user) {
  const { header, col } = hit;
  const up = db.prepare(`INSERT INTO energy_bills (meter_id, period_start, period_end, usage, cost, demand_kw, created_by) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(meter_id, period_end) DO UPDATE SET period_start=excluded.period_start, usage=excluded.usage, cost=excluded.cost, demand_kw=excluded.demand_kw`);
  let n = 0, skipped = 0; const meters = new Set();
  db.transaction(() => {
    let prevEnd = {};
    for (const r of rows.slice(header + 1)) {
      const m = opt.meter_id ? db.prepare('SELECT * FROM energy_meters WHERE id=?').get(opt.meter_id)
        : meterFor(col.meter != null ? r[col.meter] : '', col.building != null ? r[col.building] : '', opt.utility, user);
      let end = date(r[col.end != null ? col.end : col.date]);
      let start = col.start != null ? date(r[col.start]) : null;
      const u = num(r[col.usage]);
      if (!m || !end || u == null) { skipped++; continue; }
      if (!start) start = prevEnd[m.id] && days(prevEnd[m.id], end) <= 40 ? addDays(prevEnd[m.id], 1) : addDays(end, -29);
      if (start > end) [start, end] = [end, start];
      prevEnd[m.id] = end;
      up.run(m.id, start, end, u, col.cost != null ? num(r[col.cost]) : null, col.demand != null ? num(r[col.demand]) : null, user.name || '');
      meters.add(m.id); n++;
    }
  })();
  return { kind: 'bills', bills: n, skipped, meters: meters.size };
}

function importCsv(text, opt, user) {
  const rows = parseCsv(text);
  const hit = columns(rows);
  if (!hit) throw new Error('Could not find the usage and date columns. The file needs a header row with a date and a usage (kWh, therms) column.');
  // Interval data: a time column, or the same date on many rows.
  const dc = hit.col.date != null ? hit.col.date : hit.col.end != null ? hit.col.end : hit.col.start;
  const per = {}; let most = 0;
  rows.slice(hit.header + 1, hit.header + 400).forEach(r => { const d = date(r[dc]); if (d) most = Math.max(most, per[d] = (per[d] || 0) + 1); });
  const isInterval = hit.col.time != null || most > 3;
  if (isInterval) {
    if (!opt.meter_id) throw new Error('This looks like interval data (one row per 15 minutes or hour). Pick the meter it belongs to.');
    return importIntervals(opt.meter_id, rows, hit);
  }
  return importBills(rows, hit, opt, user);
}

/* ---------------- analysis ---------------- */
function ddFor(start, end) {
  try { return require('./plantwx').between(start, end); } catch (e) { return { hdd: 0, cdd: 0, days: 0 }; }
}
// Least squares for y = b0 + b1 x1 + b2 x2. Returns null when it cannot solve.
function fit(pts) {
  const n = pts.length; if (n < 9) return null;
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], T = [0, 0, 0];
  for (const p of pts) { const x = [1, p.h, p.c]; for (let i = 0; i < 3; i++) { T[i] += x[i] * p.y; for (let j = 0; j < 3; j++) S[i][j] += x[i] * x[j]; } }
  // Drop a term with no spread (e.g. no cooling days at all).
  const use = [0, 1, 2].filter(i => i === 0 || S[i][i] > 1e-6);
  const A = use.map(i => use.map(j => S[i][j])), B = use.map(i => T[i]);
  const k = use.length;
  for (let i = 0; i < k; i++) {
    let p = i; for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-9) return null;
    [A[i], A[p]] = [A[p], A[i]]; [B[i], B[p]] = [B[p], B[i]];
    for (let r = 0; r < k; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < k; c++) A[r][c] -= f * A[i][c]; B[r] -= f * B[i]; }
  }
  const b = [0, 0, 0]; use.forEach((u, i) => { b[u] = B[i] / A[i][i]; });
  return b;
}

function meterReport(m) {
  const bills = db.prepare('SELECT * FROM energy_bills WHERE meter_id=? ORDER BY period_end').all(m.id).map(b => {
    const n = Math.max(1, days(b.period_start, b.period_end) + 1);
    const d = ddFor(b.period_start, b.period_end);
    return Object.assign({}, b, { days: n, per_day: Math.round(b.usage / n * 10) / 10, hdd: Math.round(d.hdd), cdd: Math.round(d.cdd), dd_days: d.days });
  });
  const covered = bills.filter(b => b.dd_days >= b.days * 0.8);
  const model = fit(covered.map(b => ({ y: b.per_day, h: b.hdd / b.days, c: b.cdd / b.days })));
  const lim = FLAG();
  for (const b of bills) {
    const ly = bills.find(x => Math.abs(days(x.period_end, b.period_end) - 365) <= 20);
    if (ly) { b.last_year = { usage: ly.usage, per_day: ly.per_day, cost: ly.cost, hdd: ly.hdd, cdd: ly.cdd }; b.vs_last_year = Math.round((b.per_day / ly.per_day - 1) * 100); }
    if (model && b.dd_days >= b.days * 0.8) {
      const exp = model[0] + model[1] * b.hdd / b.days + model[2] * b.cdd / b.days;
      if (exp > 0) { b.expected_per_day = Math.round(exp * 10) / 10; b.vs_expected = Math.round((b.per_day / exp - 1) * 100); }
      if (b.vs_expected > lim) b.flag = `${b.vs_expected}% above what the weather explains`;
    } else if (b.vs_last_year != null && b.vs_last_year > 30) b.flag = `${b.vs_last_year}% more per day than the same period last year (not weather adjusted)`;
  }
  // Interval days: flag a day well above the usual for that weekday.
  const dd = db.prepare('SELECT * FROM energy_days WHERE meter_id=? ORDER BY day DESC LIMIT 120').all(m.id).reverse();
  const byDow = {};
  dd.forEach(d => { const w = new Date(d.day + 'T12:00:00Z').getUTCDay(); (byDow[w] = byDow[w] || []).push(d.usage); });
  const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  dd.forEach(d => { const m2 = med(byDow[new Date(d.day + 'T12:00:00Z').getUTCDay()] || []); if (m2 && (byDow[new Date(d.day + 'T12:00:00Z').getUTCDay()] || []).length >= 3 && d.usage > m2 * 1.5) d.flag = `${Math.round(d.usage / m2 * 100 - 100)}% above a usual ${new Date(d.day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}`; });
  return Object.assign({}, m, {
    bills: bills.slice(-24).reverse(), days: dd.slice(-45).reverse(),
    model: model ? { base_per_day: Math.round(model[0]), per_hdd: Math.round(model[1] * 10) / 10, per_cdd: Math.round(model[2] * 10) / 10, bills: covered.length } : null
  });
}

function mount(app, auth) {
  app.get('/api/energy', auth, (req, res) => {
    if (!canSee(req.user)) return res.status(403).json({ error: 'Not available for department staff' });
    res.json({ meters: db.prepare('SELECT * FROM energy_meters ORDER BY building, name').all().map(meterReport), flag_pct: FLAG() });
  });
  app.post('/api/energy/meters', auth, (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Only a manager can change meters' });
    const b = req.body || {};
    const name = clip(b.name, 80); if (!name) return res.status(400).json({ error: 'Name the meter, like "Clubhouse electric"' });
    const u = UTIL[b.utility] ? b.utility : 'electric';
    const id = b.id ? parseInt(b.id, 10) : null;
    if (id) db.prepare('UPDATE energy_meters SET name=?, building=?, utility=?, units=?, account=?, meter_no=? WHERE id=?')
      .run(name, clip(b.building, 80), u, clip(b.units, 12) || UTIL[u], clip(b.account, 40), clip(b.meter_no, 40), id);
    else db.prepare('INSERT INTO energy_meters (name, building, utility, units, account, meter_no) VALUES (?,?,?,?,?,?)')
      .run(name, clip(b.building, 80), u, clip(b.units, 12) || UTIL[u], clip(b.account, 40), clip(b.meter_no, 40));
    res.json({ ok: true });
  });
  app.delete('/api/energy/meters/:id', auth, (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Only a manager can change meters' });
    const id = parseInt(req.params.id, 10);
    db.prepare('DELETE FROM energy_bills WHERE meter_id=?').run(id);
    db.prepare('DELETE FROM energy_days WHERE meter_id=?').run(id);
    db.prepare('DELETE FROM energy_meters WHERE id=?').run(id);
    res.json({ ok: true });
  });
  app.post('/api/energy/import', auth, (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Only a manager can import energy data' });
    const b = req.body || {};
    if (!b.csv || String(b.csv).length > 11000000) return res.status(400).json({ error: 'Pick a CSV file under 10 MB' });
    try { res.json(importCsv(b.csv, { meter_id: parseInt(b.meter_id, 10) || null, utility: b.utility }, req.user)); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
}

module.exports = { mount, importCsv, parseCsv, columns, meterReport, fit, date };
