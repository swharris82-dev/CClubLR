/*
 * Next 12 hours for the temperatures that matter (12/27).
 *
 * Works from the hourly trend log and the National Weather Service forecast.
 * For each point and each step ahead it tries three methods on the newest
 * quarter of the history, which the method has not seen, and keeps the one
 * that missed by the least:
 *   same    it stays where it is now
 *   usual   it does what it did 24 hours before that time
 *   fit     a small regression on the value now, where it is heading, the same
 *           time yesterday, time of day and outside air
 * The band shown is what 8 of 10 test forecasts stayed inside. The tests use
 * measured outside air, so on a day the weather forecast is off it can miss by
 * more. Under 5 days of history there is no forecast.
 *
 * 1/2: each step also keeps how far off the tests were in each direction, so a
 * limit can be given a chance of being passed instead of a yes or no. Every hour
 * the 6-hour forecast is written down and scored against what happened.
 */
const { db } = require('./db');
const tl = require('./trendlog');
const HOUR = 3600e3, STEPS = [1, 2, 3, 6, 9, 12], MIN_H = 120, TRAIN_H = 45 * 24;
const TZ = process.env.TZ_NAME || 'America/Chicago';
const hod = (() => { const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }), c = new Map(); return h => { let v = c.get(h); if (v == null) { if (c.size > 5000) c.clear(); v = +f.format(new Date(h * HOUR)); c.set(h, v); } return v; }; })();

function solve(A, b) { // Gaussian elimination with pivoting
  const n = b.length, M = A.map((r, i) => r.concat(b[i]));
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-9) return null; [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; if (f) for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
function ridge(X, y, lam) {
  const n = X[0].length, A = Array.from({ length: n }, () => Array(n).fill(0)), b = Array(n).fill(0);
  X.forEach((x, k) => { for (let i = 0; i < n; i++) { b[i] += x[i] * y[k]; for (let j = 0; j < n; j++) A[i][j] += x[i] * x[j]; } });
  for (let i = 1; i < n; i++) A[i][i] += lam;
  return solve(A, b);
}
/* Evenly spaced picks from a sorted list, enough to read a chance from. */
const picks = a => a.length <= 61 ? a : Array.from({ length: 61 }, (_, i) => a[Math.round(i * (a.length - 1) / 60)]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const map = rows => new Map(rows.map(r => [Math.round(r[0] / HOUR), r[1]]));

// Fitted as a change from the value now, so it leans toward "stays the same".
function feats(V, O, h, s, oaAt) {
  const now = V.get(h), was = V.get(h - 1), y = V.get(h + s - 24), y0 = V.get(h - 24), o = oaAt(h + s), o0 = O.get(h) != null ? O.get(h) : oaAt(h);
  if (now == null || was == null || y == null || y0 == null || o == null || o0 == null) return null;
  const a = hod(h + s) / 24 * 2 * Math.PI;
  return { now, y, x: [1, now - was, y - now, y - y0, (o - o0) / 10, (o - 60) / 20, Math.sin(a), Math.cos(a)] };
}
function train(V, O) {
  const hs = [...V.keys()].sort((a, b) => a - b), out = {};
  if (hs.length < MIN_H) return null;
  const cut = hs[Math.floor(hs.length * 0.75)];
  for (const s of STEPS) {
    const tr = [], te = [];
    for (const h of hs) { const t = V.get(h + s); if (t == null) continue; const f = feats(V, O, h, s, k => O.get(k)); if (f) (h + s < cut ? tr : h >= cut ? te : []).push([f, t]); }
    if (tr.length < 60 || te.length < 20) return null;
    const lam = tr.length * 0.02, w = ridge(tr.map(r => r[0].x), tr.map(r => r[1] - r[0].now), lam);
    const off = { same: te.map(([f, t]) => t - f.now), usual: te.map(([f, t]) => t - f.y) };
    if (w) off.fit = te.map(([f, t]) => t - f.now - dot(w, f.x));
    const err = Object.fromEntries(Object.entries(off).map(([k, a]) => [k, a.map(Math.abs)]));
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    let m = 'same'; for (const k of Object.keys(err)) if (mean(err[k]) < mean(err[m]) * 0.97) m = k;
    const e = err[m].sort((a, b) => a - b), all = tr.concat(te);
    out[s] = { m, w: m === 'fit' ? ridge(all.map(r => r[0].x), all.map(r => r[1] - r[0].now), lam) || w : null, mae: mean(e), band: e[Math.floor(e.length * 0.8)], half: e[Math.floor(e.length * 0.5)], off: picks(off[m].slice().sort((a, b) => a - b)), same: mean(err.same), tests: te.length };
  }
  return out;
}

/* Points worth forecasting, with the limits that turn a forecast into a warning. */
function targets() {
  const bas = require('./bas'), plant = require('./plant'), T = [];
  T.push({ key: 'chws', tag: 'Plant', name: 'CHW supply to building', kind: 'chw' }, { key: 'hws', tag: 'Plant', name: 'Heating hot water supply', kind: 'hw' });
  for (const e of bas.allEquip()) {
    const n = `${e.name}`;
    if (e.kind === 'ref') T.push({ key: `${e.id}.temp`, eid: e.id, tag: e.tag, name: n, kind: 'box', hi: e.hi });
    else if (e.kind === 'fcu' || e.kind === 'zone') T.push({ key: `${e.id}.space`, eid: e.id, tag: e.tag, name: n, kind: 'room' });
    else if (e.kind === 'dhw') T.push({ key: 'dhw.tank', eid: e.id, tag: e.tag, name: 'DHW tank', kind: 'tank', lo: 115 });
  }
  plant.AHUS.forEach(a => T.push({ key: `ahu.${a.dev}.space`, eid: `ahu.${a.dev}`, tag: a.tag, name: `${a.name} space / return`, kind: 'ahu' }));
  return T;
}

const models = new Map(); let busy = false, trainedAt = 0;
async function retrain() {
  if (busy) return; busy = true;
  try {
    const now = Date.now(), O = map(tl.hourly('oa_db', now - TRAIN_H * HOUR, now)); let t = Date.now();
    for (const x of targets()) {
      const V = map(tl.hourly(x.key, now - TRAIN_H * HOUR, now));
      models.set(x.key, { hours: V.size, steps: V.size >= MIN_H && O.size >= MIN_H ? train(V, O) : null });
      if (Date.now() - t > 40) { await new Promise(r => setTimeout(r, 15)); t = Date.now(); }
    }
    trainedAt = Date.now();
  } catch (e) { console.log('Forecast: ' + e.message); } finally { busy = false; }
}

function outside(now) {
  // NWS hourly forecast, shifted by how far it is from the club's own sensor right now.
  let w = {}; try { w = require('./weather').view(); } catch (e) { /* none */ }
  const r = db.prepare(`SELECT value, ts FROM plant_latest WHERE key='oa_db'`).get(), oa = r && Date.now() - Date.parse(r.ts) < 2 * HOUR ? r.value : null;
  const F = new Map(((w.ok && !w.stale && w.hours) || []).map(h => [Math.round(Date.parse(h.t) / HOUR), h.temp])), f0 = F.get(now), off = oa != null && f0 != null && Math.abs(oa - f0) < 15 ? oa - f0 : 0;
  return { ok: F.size > 6, at: h => F.has(h) ? F.get(h) + off * Math.max(0, 1 - (h - now) / 12) : null };
}
// The last hour or two may not be in the hourly log yet: take them from the readings.
const rawAvg = db.prepare('SELECT AVG(value) a FROM plant_readings WHERE key=? AND ts>=? AND ts<? AND value>-100');
function recent(key, V, h) {
  for (const k of [h - 2, h - 1]) if (V.get(k) == null) { const r = rawAvg.get(key, new Date(k * HOUR).toISOString(), new Date((k + 1) * HOUR).toISOString()); if (r && r.a != null) V.set(k, r.a); }
  return V;
}
/* One point's next 12 hours: { now, points: [[ms, value, band]] }. */
function predict(key, ctx) {
  const M = models.get(key); if (!M) return { state: 'wait' };
  if (!M.steps) return { state: 'learning', hours: M.hours, need: MIN_H };
  const cur = db.prepare('SELECT value, ts FROM plant_latest WHERE key=?').get(key);
  if (!cur || cur.value == null || cur.value < -100 || Date.now() - Date.parse(cur.ts) > 30 * 60000) return { state: 'stale', ts: cur ? cur.ts : null };
  const h = Math.floor(Date.now() / HOUR), O = ctx.O, out = ctx.out, V = recent(key, map(tl.hourly(key, Date.now() - 40 * HOUR, Date.now())), h);
  V.set(h, cur.value);
  const pts = [], offs = [];
  for (const s of STEPS) {
    const m = M.steps[s], y = V.get(h + s - 24); let v = cur.value, band = m.band, off = m.off;
    if (m.m === 'usual' && y != null) v = y;
    else if (m.m === 'fit') { const f = feats(V, O, h, s, k => { const a = out.at(k); return a != null ? a : O.get(k) != null ? O.get(k) : O.get(k - 24); }); if (f) v = f.now + dot(m.w, f.x); else { band = Math.max(band, m.same * 1.5); off = null; } }
    else if (m.m === 'usual') { band = Math.max(band, m.same * 1.5); off = null; }
    const b = Math.round(Math.max(band, 0.2) * 10) / 10;
    pts.push([Date.now() + s * HOUR, Math.round(v * 10) / 10, b, off ? Math.min(b, Math.round(Math.max(m.half, 0.1) * 10) / 10) : null]); offs.push(off);
  }
  const last = M.steps[6];
  return { state: 'ok', now: cur.value, ts: cur.ts, points: pts, method: last.m, miss: Math.round(last.mae * 10) / 10, base: Math.round(last.same * 10) / 10, tests: last.tests, weather: out.ok, offs };
}
function context() { const now = Date.now(); return { O: recent('oa_db', map(tl.hourly('oa_db', now - 40 * HOUR, now)), Math.floor(now / HOUR)), out: outside(Math.floor(now / HOUR)) }; }
function all() {
  const c = context(), bas = require('./bas'), v = {}; db.prepare('SELECT key, value FROM plant_latest').all().forEach(r => { v[r.key] = r.value; });
  return targets().map(t => {
    const p = predict(t.key, c), sp = t.kind === 'room' ? v[`${t.eid}.space_sp`] : null;
    const lo = t.kind === 'room' && v[`${t.eid}.htg_sp`] != null ? v[`${t.eid}.htg_sp`] : sp, hi = t.kind === 'room' && v[`${t.eid}.clg_sp`] != null ? v[`${t.eid}.clg_sp`] : sp;
    const lim = p.state === 'ok' ? limits(t, lo, hi, v) : null, offs = p.offs; delete p.offs;
    const out = !!lim && ((lim.top != null && p.now > lim.top) || (lim.bot != null && p.now < lim.bot));
    return Object.assign({}, t, p, { sp: sp == null ? null : sp, top: lim ? lim.top : null, bot: lim ? lim.bot : null, out, warn: lim && !out ? crossing(p, lim, offs) : null });
  }).filter(t => t.state !== 'wait' && !(t.state === 'learning' && !t.hours));
}
const r1 = x => Math.round(x * 10) / 10;
/* The range a point should stay in right now, or null when it has none. */
function limits(t, lo, hi, v) {
  if (t.kind === 'box' && t.hi != null) return { top: t.hi, bot: null, name: `its ${t.hi}°F limit` };
  if (t.kind === 'tank') return { top: null, bot: t.lo, name: `${t.lo}°F` };
  if (t.kind === 'chw') return v.comp_running === 1 || v.phx_on === 1 ? { top: 54, bot: null, name: '54°F' } : null;
  if (t.kind === 'hw') return v.hw_pump === 1 ? { top: null, bot: 115, name: '115°F' } : null;
  if (t.kind === 'room' && lo != null && hi != null && v[`${t.eid}.occ`] !== 0) return { top: hi + 3, bot: lo - 3, name: `${r1(hi + 3)}°F, 3°F over its setpoint`, low: `${r1(lo - 3)}°F, 3°F under its setpoint` };
  return null;
}
/* When the forecast leaves its range. "likely" when even the near edge of the
   band is past it. "chance" is the share of the past tests whose miss, added to
   this forecast, would land past the limit. Already out is an alarm, not a forecast. */
function crossing(p, { top, bot, name, low }, offs) {
  for (let i = 0; i < p.points.length; i++) {
    const [at, x, b] = p.points[i], up = top != null && x > top, dn = bot != null && x < bot; if (!up && !dn) continue;
    const o = offs && offs[i], n = o ? o.filter(e => up ? x + e > top : x + e < bot).length / o.length : null;
    return { at, value: x, side: up ? 'above' : 'below', limit: up ? top : bot, name: !up && low ? low : name, likely: up ? x - b > top : x + b < bot, chance: n == null ? null : Math.round(n * 100) / 100 };
  }
  return null;
}

/* ---------- was it right? ---------- */
db.exec(`CREATE TABLE IF NOT EXISTS fc_log (h INTEGER NOT NULL, key TEXT NOT NULL, v REAL, band REAL, was REAL, got REAL, PRIMARY KEY (h, key)) WITHOUT ROWID;`);
const LOOK = 6;
/* Once an hour: write down what the next 6 hours should bring, and score the ones that have come due. */
function keepScore() {
  try {
    if (!models.size) return;
    const h = Math.floor(Date.now() / HOUR), c = context(), put = db.prepare('INSERT OR IGNORE INTO fc_log (h, key, v, band, was) VALUES (?,?,?,?,?)'), set = db.prepare('UPDATE fc_log SET got=? WHERE h=? AND key=?');
    db.transaction(() => {
      for (const t of targets()) { const p = predict(t.key, c), x = p.state === 'ok' && p.points[STEPS.indexOf(LOOK)]; if (x) put.run(h + LOOK, t.key, x[1], x[2], p.now); }
      const due = db.prepare('SELECT h, key FROM fc_log WHERE got IS NULL AND h < ? AND h > ?').all(h - 1, h - 72), H = new Map();
      for (const d of due) { if (!H.has(d.key)) H.set(d.key, map(tl.hourly(d.key, (h - 73) * HOUR, Date.now()))); const g = H.get(d.key).get(d.h); if (g != null) set.run(g, d.h, d.key); }
      db.prepare('DELETE FROM fc_log WHERE h < ?').run(h - 30 * 24);
    })();
  } catch (e) { console.log('Forecast score: ' + e.message); }
}
const FAMILY = { room: 'rooms', ahu: 'rooms', box: 'coolers', tank: 'water', chw: 'water', hw: 'water' };
/* How far off the 6-hour forecast runs, next to guessing that nothing changes. */
function record(P) {
  const by = {}, r1 = x => Math.round(x * 100) / 100;
  for (const p of P) if (p.state === 'ok') { const k = FAMILY[p.kind], g = by[k] = by[k] || { key: k, n: 0, miss: 0, base: 0, tests: 0 }; g.n++; g.miss += p.miss; g.base += p.base; g.tests += p.tests; }
  const L = db.prepare('SELECT COUNT(*) n, SUM(ABS(got-v)<=band) hit, AVG(ABS(got-v)) miss, AVG(ABS(got-was)) base, MIN(h) h FROM fc_log WHERE got IS NOT NULL').get();
  return { hours: LOOK, families: Object.values(by).map(g => ({ key: g.key, points: g.n, tests: g.tests, miss: r1(g.miss / g.n), base: r1(g.base / g.n) })), live: L.n >= 50 ? { n: L.n, inside: Math.round(100 * L.hit / L.n), miss: r1(L.miss), base: r1(L.base), since: new Date((L.h - LOOK) * HOUR).toISOString() } : null, live_n: L.n };
}
/* Booked events in the window, for the flags on the screen. */
function booked(until) {
  try {
    const ap = require('./autopilot');
    return require('./round2').upcomingEvents(2).filter(e => e.kind !== 'Closure' && e.start_time).map(e => { const s = ap.span(e); return { id: e.id, title: e.title, start: Date.parse(ap.toUtcIso(s.start)), end: Date.parse(ap.toUtcIso(s.end)) }; }).filter(e => e.end > Date.now() && e.start < until).slice(0, 4);
  } catch (e) { return []; }
}

function mount(app, auth) {
  setTimeout(retrain, 4 * 60000).unref(); setInterval(retrain, 6 * HOUR).unref(); setTimeout(keepScore, 8 * 60000).unref(); setInterval(keepScore, HOUR).unref();
  app.get('/api/plant/forecast', auth, (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    const h = Math.floor(Date.now() / HOUR), c = outside(h), points = all(), sky = [];
    for (let i = 0; i <= 13; i++) { const t = c.at(h + i); if (t != null) sky.push([i ? (h + i) * HOUR : Date.now(), Math.round(t)]); }
    res.json({ now: Date.now(), trained_at: trainedAt ? new Date(trainedAt).toISOString() : null, weather: c.ok, sky: sky.length > 6 ? sky : [], events: booked(Date.now() + 12 * HOUR), record: record(points), points });
  });
}
module.exports = { mount, retrain, predict, all, train, context, limits, crossing, keepScore, record, STEPS, trainedAt: () => trainedAt };
