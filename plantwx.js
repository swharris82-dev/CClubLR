/**
 * Weather tied to the plant, and heating and cooling degree days.
 *
 * Plant alarms (they only fire when the BAS reports the point, so a missing
 * point never raises one):
 *   frz.hw     freeze in the next 24 hours and the hot water pump is off
 *   frz.boil   freeze in the next 24 hours and both boilers are off
 *   frz.oa     outside air at or below FREEZE_OA (34°F) and the hot water pump is off
 *   frz.cw     outside air at or below 32°F and the condenser water pump is off
 *              (tower basin and condenser piping)
 * Each must hold 10 minutes. Freeze from the National Weather Service hourly
 * forecast in weather.js.
 *
 *   oa.drift   the BAS outside air sensor disagrees with the nearest NWS station
 *              (NWS_STATION, KLIT) by more than OA_DRIFT_F (3°F) the same way on
 *              3 hourly readings in a row. Economizers, hot water reset and the
 *              free cooling advice all trust this sensor.
 *
 * Advice on the Plant screen (no alarm, no phone alert):
 *   PHX-1 free cooling: the chiller is running and the outside wet bulb is
 *   and stays at or below PHX_WB (45°F) for the next 12 hours, or PHX-1 is on
 *   and the wet bulb climbs above it later today.
 *
 * Degree days (base DD_BASE, 65°F): each local day's high and low outside air
 * from the BAS (oa_db) give HDD = max(0, base - mean) and CDD = max(0, mean - base).
 * Kept forever in degree_days, so months can be compared year to year and the
 * energy page can normalize bills. Days the BAS missed can be filled from the
 * Open-Meteo history service when OPEN_METEO=true (off by default; its free
 * service is for non-commercial use, so check its terms first).
 */
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS degree_days (
  day    TEXT PRIMARY KEY,
  hi     REAL,
  lo     REAL,
  mean   REAL,
  hdd    REAL,
  cdd    REAL,
  hours  INTEGER,
  source TEXT DEFAULT 'bas'
);
`);

const TZ = () => process.env.TZ_NAME || 'America/Chicago';
const BASE = () => parseFloat(process.env.DD_BASE || '65');
const PHX_WB = () => parseFloat(process.env.PHX_WB || '45');
const FREEZE_OA = () => parseFloat(process.env.FREEZE_OA || '34');
const localDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const fmtTime = t => new Date(t).toLocaleString('en-US', { timeZone: TZ(), weekday: 'short', hour: 'numeric' });
const f0 = v => v == null ? '?' : Math.round(v);

function weatherView() { try { return require('./weather').view(); } catch (e) { return { ok: false }; } }

// Wet bulb from dry bulb (°F) and relative humidity (%), Stull 2011. Good to
// about 1°F in the range that matters here.
function wetBulb(tF, rh) {
  if (tF == null || rh == null) return null;
  const T = (tF - 32) * 5 / 9;
  const tw = T * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) + Math.atan(T + rh) - Math.atan(rh - 1.676331)
    + 0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) - 4.686035;
  return Math.round((tw * 9 / 5 + 32) * 10) / 10;
}

function freezeSoon(w) {
  if (!w || !w.ok || !(w.hours || []).length) return null;
  const end = Date.now() + 24 * 3600e3;
  const h = w.hours.filter(x => Date.parse(x.t) < end);
  const cold = h.filter(x => x.temp <= 32);
  if (!cold.length) return null;
  const low = Math.min(...h.map(x => x.temp));
  return { first: cold[0].t, low, hours: cold.length };
}

/* ---------------- outside air sensor check ---------------- */
const OA_DRIFT = () => parseFloat(process.env.OA_DRIFT_F || '3');
const oaHist = [];   // one row per NWS observation: { at, bas, nws, diff }
function oaSample(x) {
  let o = null; try { o = require('./weather').obsView(); } catch (e) { return; }
  if (!o || x.oa_db == null) return;
  if ((x._now || Date.now()) - Date.parse(o.at) > 90 * 60e3) return;   // station reading too old
  if (oaHist.length && oaHist[oaHist.length - 1].at === o.at) return;
  oaHist.push({ at: o.at, bas: Math.round(x.oa_db * 10) / 10, nws: o.temp_f, diff: Math.round((x.oa_db - o.temp_f) * 10) / 10, station: o.station, name: o.name });
  while (oaHist.length > 48) oaHist.shift();
}
function oaDrift() {
  const lim = OA_DRIFT(), last = oaHist.slice(-3);
  if (last.length < 3) return null;
  if (Date.parse(last[2].at) - Date.parse(last[0].at) < 100 * 60e3) return null;   // spread over 2+ hours
  const sign = Math.sign(last[0].diff);
  if (!sign || !last.every(r => Math.abs(r.diff) > lim && Math.sign(r.diff) === sign)) return null;
  const avg = Math.round(last.reduce((a, r) => a + r.diff, 0) / 3 * 10) / 10;
  return { avg, rows: last };
}
function oaCheck() { return { limit: OA_DRIFT(), history: oaHist.slice(-24).reverse(), drift: oaDrift() }; }
function _resetOa() { oaHist.length = 0; }

function hits(x) {
  if (String(process.env.PLANT_WEATHER_OFF || '').toLowerCase() === 'true') return [];
  if (x.staleMin != null && x.staleMin > 15) return [];
  const out = [];
  oaSample(x);
  const dr = oaDrift();
  if (dr) {
    const l = dr.rows[2];
    out.push({ id: 'oa.drift', level: 'warn', eq: 'Outside air sensor', persist: 0,
      title: `Outside air sensor reads ${Math.abs(dr.avg)}°F ${dr.avg > 0 ? 'high' : 'low'}`,
      detail: `BAS ${f0(l.bas)}°F vs ${l.name} ${f0(l.nws)}°F, off by more than ${OA_DRIFT()}°F for 3 hours in a row. Economizers, hot water reset and the free cooling advice all use this reading.` });
  }
  const fz = freezeSoon(weatherView());
  if (fz) {
    const when = `${fz.low}°F low, below freezing from ${fmtTime(fz.first)}`;
    if (x.hw_pump === 0) out.push({ id: 'frz.hw', level: 'warn', eq: 'Heating hot water', persist: 10,
      title: 'Freeze coming and the hot water pump is off', detail: `Forecast: ${when}. Start the hot water pump so coils and fan coils on the loop keep water moving.` });
    if (x.boiler1_on === 0 && x.boiler2_on === 0) out.push({ id: 'frz.boil', level: 'warn', eq: 'Boilers B-1 / B-2', persist: 10,
      title: 'Freeze coming and both boilers are off', detail: `Forecast: ${when}. Enable at least one boiler and check it fires before tonight.` });
  }
  if (x.oa_db != null && x.oa_db <= FREEZE_OA() && x.hw_pump === 0) out.push({ id: 'frz.oa', level: 'critical', eq: 'Heating hot water', persist: 10,
    title: `Outside air ${f0(x.oa_db)}°F and the hot water pump is off`, detail: 'Coils with outside air across them can freeze. Start the hot water pump and check air handler freeze stats.' });
  if (x.oa_db != null && x.oa_db <= 32 && x.cw_pump === 0) out.push({ id: 'frz.cw', level: 'warn', eq: 'Cooling tower', persist: 10,
    title: `Outside air ${f0(x.oa_db)}°F and the condenser water pump is off`, detail: 'Standing water in the tower basin and condenser piping can freeze. Check the basin heater is on, or run the pump or drain the tower.' });
  return out;
}

function advice(x) {
  const w = weatherView(), out = [];
  if (!w.ok) return out;
  const lim = PHX_WB();
  const hrs = (w.hours || []).slice(0, 12).map(h => Object.assign({ wb: wetBulb(h.temp, h.rh) }, h)).filter(h => h.wb != null);
  if (hrs.length >= 6) {
    const maxWb = Math.max(...hrs.map(h => h.wb));
    const nowWb = x.oa_wb != null ? x.oa_wb : hrs[0].wb;
    if (x.comp_running === 1 && x.phx_on !== 1 && nowWb <= lim && maxWb <= lim)
      out.push({ kind: 'phx', title: 'PHX-1 free cooling should work now', detail: `Outside wet bulb ${f0(nowWb)}°F and forecast to stay at or below ${f0(maxWb)}°F for the next 12 hours. Switching from the chiller to PHX-1 saves the compressor run time. Watch chilled water supply after the change.` });
    if (x.phx_on === 1) {
      const over = hrs.find(h => h.wb > lim + 3);
      if (over) out.push({ kind: 'phx', title: 'Plan the change back to the chiller', detail: `Forecast wet bulb ${f0(over.wb)}°F by ${fmtTime(over.t)}, too warm for PHX-1 to hold chilled water. Have the chiller ready before then.` });
    }
  }
  const fz = freezeSoon(w);
  if (fz) out.push({ kind: 'freeze', title: `Freeze in the next 24 hours: ${fz.low}°F`, detail: `Below freezing from ${fmtTime(fz.first)}, ${fz.hours} hour${fz.hours === 1 ? '' : 's'}. The plant alarms above check the hot water pump, boilers and condenser pump.` });
  return out;
}

/* ---------------- degree days ---------------- */
function dd(hi, lo) {
  const mean = (hi + lo) / 2, b = BASE();
  return { mean: Math.round(mean * 10) / 10, hdd: Math.round(Math.max(0, b - mean) * 10) / 10, cdd: Math.round(Math.max(0, mean - b) * 10) / 10 };
}

// Local day boundaries in UTC, for querying readings.
function dayRange(day) {
  // Find the UTC instants where the local date changes, by stepping hours.
  let s = Date.parse(day + 'T00:00:00Z') - 14 * 3600e3;
  while (localDate(new Date(s)) < day) s += 3600e3;
  let e = s + 20 * 3600e3;
  while (localDate(new Date(e)) === day) e += 3600e3;
  return [new Date(s).toISOString(), new Date(e).toISOString()];
}

function fromBas(day) {
  const [s, e] = dayRange(day);
  const r = db.prepare(`SELECT MIN(value) lo, MAX(value) hi, COUNT(DISTINCT substr(ts,1,13)) hours FROM plant_readings WHERE key='oa_db' AND ts>=? AND ts<? AND value IS NOT NULL`).get(s, e);
  if (!r || !r.hours) return null;
  return Object.assign({ day, hi: r.hi, lo: r.lo, hours: r.hours, source: 'bas' }, dd(r.hi, r.lo));
}

const save = db.prepare(`INSERT INTO degree_days (day, hi, lo, mean, hdd, cdd, hours, source) VALUES (@day,@hi,@lo,@mean,@hdd,@cdd,@hours,@source)
  ON CONFLICT(day) DO UPDATE SET hi=excluded.hi, lo=excluded.lo, mean=excluded.mean, hdd=excluded.hdd, cdd=excluded.cdd, hours=excluded.hours, source=excluded.source`);

let lastRoll = 0;
// Called from the 2-minute timer; works at most every 30 minutes. Recomputes
// today (so far) and the last 3 days from BAS readings, keeping a better
// record already saved.
async function rollup(force) {
  if (!force && Date.now() - lastRoll < 30 * 60000) return;
  lastRoll = Date.now();
  for (let i = 0; i <= 3; i++) {
    const day = localDate(new Date(Date.now() - i * 86400e3));
    const b = fromBas(day);
    if (!b) continue;
    const cur = db.prepare('SELECT * FROM degree_days WHERE day=?').get(day);
    if (!cur || cur.source === 'bas' || b.hours >= 20) save.run(b);
  }
  if (String(process.env.OPEN_METEO || '').toLowerCase() === 'true') { try { await backfill(400); } catch (e) { console.log('Degree day backfill: ' + e.message); } }
}

// Fill missing or thin days (fewer than 18 hours of BAS readings) from
// Open-Meteo's history service, once a day at most.
let lastFill = 0;
async function backfill(daysBack) {
  if (Date.now() - lastFill < 20 * 3600e3) return 0;
  lastFill = Date.now();
  const w = weatherView();
  const lat = w.lat || parseFloat(process.env.CLUB_LAT || '34.77'), lon = w.lon || parseFloat(process.env.CLUB_LON || '-92.32');
  const end = localDate(new Date(Date.now() - 2 * 86400e3));
  const start = localDate(new Date(Date.now() - daysBack * 86400e3));
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=${encodeURIComponent(TZ())}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'ClubhouseIQ' } });
  if (!r.ok) throw new Error('Open-Meteo ' + r.status);
  const j = await r.json();
  const d = j.daily || {};
  let n = 0;
  (d.time || []).forEach((day, i) => {
    const hi = d.temperature_2m_max[i], lo = d.temperature_2m_min[i];
    if (hi == null || lo == null) return;
    const cur = db.prepare('SELECT * FROM degree_days WHERE day=?').get(day);
    if (cur && cur.source === 'bas' && cur.hours >= 18) return;
    save.run(Object.assign({ day, hi, lo, hours: 24, source: 'open-meteo' }, dd(hi, lo))); n++;
  });
  return n;
}

function list(days) {
  const since = localDate(new Date(Date.now() - Math.min(800, Math.max(1, days)) * 86400e3));
  return db.prepare('SELECT * FROM degree_days WHERE day>=? ORDER BY day').all(since);
}
// Month totals: { '2026-01': { hdd, cdd, days } }
function months() {
  const out = {};
  for (const r of db.prepare('SELECT * FROM degree_days ORDER BY day').all()) {
    const m = r.day.slice(0, 7);
    const o = out[m] || (out[m] = { month: m, hdd: 0, cdd: 0, days: 0 });
    o.hdd += r.hdd; o.cdd += r.cdd; o.days++;
  }
  return Object.values(out).map(o => Object.assign(o, { hdd: Math.round(o.hdd), cdd: Math.round(o.cdd) }));
}
// Degree days between two dates (inclusive), with how many days were found.
function between(a, b) {
  const r = db.prepare('SELECT SUM(hdd) hdd, SUM(cdd) cdd, COUNT(*) n FROM degree_days WHERE day>=? AND day<=?').get(a, b);
  return { hdd: r.hdd || 0, cdd: r.cdd || 0, days: r.n || 0 };
}

function mount(app, auth) {
  app.get('/api/oa-check', auth, (req, res) => res.json(oaCheck()));
  app.get('/api/degree-days', auth, async (req, res) => {
    try { await rollup(false); } catch (e) { /* keep what we have */ }
    const days = parseInt(req.query.days, 10) || 60;
    res.json({ base: BASE(), days: list(days), months: months(), source_note: String(process.env.OPEN_METEO || '').toLowerCase() === 'true' ? 'BAS outside air, gaps filled from Open-Meteo' : 'BAS outside air' });
  });
}

module.exports = { oaCheck, oaSample, _resetOa, mount, hits, advice, rollup, backfill, wetBulb, dd, list, months, between, freezeSoon };
