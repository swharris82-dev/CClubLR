/**
 * Central plant monitor: York YK chiller, cooling tower and VFD, PHX-1,
 * building chilled water loop, the water-cooled walk-in, and the main
 * air handlers the plant serves (AHU-1 to AHU-11 and the Commons DOAS).
 *
 * Readings come in from the read-only BACnet gateway on the plant network.
 * The gateway POSTs to /api/plant/ingest with the X-Plant-Key header
 * (env PLANT_INGEST_KEY). Nothing in the app ever writes to the BAS.
 *
 * Every batch is checked against the alarm rules below. Alarms open and
 * clear on their own, show on the dashboard alert list, and can be turned
 * into a work order from the Plant screen.
 *
 * When no gateway is connected yet, the Plant screen runs a demo simulation
 * in the browser (public/plant-ui.js). Demo data never reaches this table.
 *
 * Mounted from server.js:  require('./plant').mount(app, auth)
 */
const crypto = require('crypto');
const { db } = require('./db');

/* ---------------- points ---------------- */
// key, label, BACnet device, object, units
const POINTS = [
  ['lchwt', 'Leaving chilled water', 5001, 'AV 5', '°F'],
  ['echwt', 'Entering chilled water', 5001, 'AV 6', '°F'],
  ['ecwt', 'Condenser water to chiller', 5001, 'AV 10', '°F'],
  ['lcwt', 'Condenser water from chiller', 5001, 'AV 11', '°F'],
  ['evap_psi', 'Evaporator pressure', 5001, 'AV 7', 'psig'],
  ['cond_psi', 'Condenser pressure', 5001, 'AV 8', 'psig'],
  ['fla_pct', 'Motor current', 5001, 'AV 12', '% FLA'],
  ['chw_sp', 'Leaving CHW active setpoint', 5001, 'AV 19', '°F'],
  ['starts', 'Number of starts', 5001, 'AV 27', ''],
  ['comp_running', 'Compressor running', 5001, 'BV 5', ''],
  ['fault_text', 'Panel fault message', 5001, 'AV 402/403', ''],
  ['tower_hz', 'Tower VFD output', 505002, 'AV 1', 'Hz'],
  ['tower_signal', 'BAS signal to tower fan', 120, '', '%'],
  ['chws', 'CHW supply to building', 120, '', '°F'],
  ['chwr', 'CHW return from building', 120, '', '°F'],
  ['chw_gpm', 'CHW flow', 120, '', 'gpm'],
  ['oa_db', 'Outside air', 120, '', '°F'],
  ['oa_wb', 'Outside wet bulb', 120, '', '°F'],
  ['cw_pump', 'Condenser water pump', 120, '', ''],
  ['chw_pump', 'Building CHW pump', 120, '', ''],
  ['phx_on', 'PHX-1 free cooling', 120, '', ''],
  ['phx_chw_in', 'PHX-1 CHW in', 120, '', '°F'],
  ['phx_chw_out', 'PHX-1 CHW out', 120, '', '°F'],
  ['walkin_temp', 'Walk-in cooler', 120, '', '°F'],
  ['hws', 'Heating hot water supply', 120, 'HW plant map', '°F'],
  ['hwr', 'Heating hot water return', 120, 'HW plant map', '°F'],
  ['hw_gpm', 'Heating hot water flow', 120, '', 'gpm'],
  ['hw_pump', 'Hot water pump', 120, 'HW plant map', ''],
  ['boiler1_on', 'Boiler 3 status', 120, 'HW plant map', ''],
  ['boiler2_on', 'Boiler 4 status', 120, 'HW plant map', ''],
  ['boiler1_fire', 'Boiler 3 firing rate', 120, 'HW plant map', '%'],
  ['boiler2_fire', 'Boiler 4 firing rate', 120, 'HW plant map', '%'],
  ['boiler1_err', 'Boiler 3 alarm', 120, 'HW plant map', ''],
  ['boiler2_err', 'Boiler 4 alarm', 120, 'HW plant map', '']
].map(([key, label, device, object, units]) => ({ key, label, device, object, units }));
const KEYS = new Set(POINTS.map(p => p.key));
const STALE_MIN = 10;

/* ---------------- main air handlers ----------------
   BAS device numbers from the Compass AHU pages (AZ60 controllers).
   mz = multizone with a hot deck and a cold deck. The gateway sends
   points as  ahu.<device>.<point>, e.g. ahu.101102.cd  */
const AHUS = [
  { dev: 101101, tag: 'AHU-1', name: 'Ballroom', building: 'Clubhouse', mz: false },
  { dev: 101102, tag: 'AHU-2', name: 'Upper administration', building: 'Clubhouse', mz: true },
  { dev: 101103, tag: 'AHU-3', name: 'Adams, Washington, Jefferson', building: 'Clubhouse', mz: true },
  { dev: 101104, tag: 'AHU-4', name: 'Garden Room, Centennial Bar, Presidents Lounge', building: 'Clubhouse', mz: true },
  { dev: 101105, tag: 'AHU-5', name: 'Locker rooms, grills, veg prep', building: 'Clubhouse', mz: true },
  { dev: 101106, tag: 'AHU-6', name: 'Pro Shop', building: 'Golf Shop', mz: false },
  { dev: 101107, tag: 'AHU-7', name: 'Kitchen', building: 'Clubhouse', mz: false },
  { dev: 101109, tag: 'AHU-9', name: 'Garden Room', building: 'Clubhouse', mz: false },
  { dev: 101110, tag: 'AHU-10', name: "Men's Bar, Mixed Grill", building: 'Clubhouse', mz: false },
  { dev: 101111, tag: 'AHU-11', name: 'Terrace Room', building: 'Clubhouse', mz: false },
  { dev: 201101, tag: 'DOAS-1', name: 'Commons dedicated outside air', building: 'Fitness Center', mz: false }
];
// point, label, units. cd/cd_sp double as supply air on single-path units.
const AHU_PTS = [
  ['occ', 'Occupied', ''], ['fan_cmd', 'Supply fan command', ''], ['fan_status', 'Supply fan status', ''], ['fan_fail', 'Supply fan failure (BAS)', ''],
  ['mat', 'Mixed air', '°F'], ['cd', 'Cold deck / supply air', '°F'], ['cd_sp', 'Cold deck / supply setpoint', '°F'],
  ['hd', 'Hot deck', '°F'], ['hd_sp', 'Hot deck setpoint', '°F'], ['chw_vlv', 'CHW valve', '%'], ['hw_vlv', 'HW valve', '%'],
  ['oa_dmp', 'OA damper', '%'], ['oa_min', 'OA damper minimum', '%'], ['chw_req', 'Chilled water request', ''], ['space', 'Space / return air', '°F'],
  ['sf_hours', 'Supply fan runtime', 'hr'], ['filter_dp', 'Filter pressure drop', 'in. wc'],
  ['hw_req', 'Hot water request', ''], ['oat', 'Outside air (unit)', '°F'], ['clg_sig', 'Highest cooling signal', '%'], ['htg_sig', 'Highest heating signal', '%']
].map(([key, label, units]) => ({ key, label, units }));
const AHU_KEYS = new Set();
AHUS.forEach(a => AHU_PTS.forEach(p => AHU_KEYS.add(`ahu.${a.dev}.${p.key}`)));
const bas = require('./bas');
const fanproof = require('./fanproof');
const sensors = require('./sensors');
const watchdog = require('./watchdog');
const validKey = k => KEYS.has(k) || AHU_KEYS.has(k) || bas.validKey(k);

// Same rules run in the browser demo (public/plant-ui.js plAhuRules).
function ahuHits(a, x, plant) {
  const out = [], on = x.fan_status != null ? x.fan_status >= 1 : x.fan_cmd != null && x.fan_cmd >= 1, sp = x.cd_sp, dk = a.mz ? 'cold deck' : 'supply air';
  out.push(...fanproof.hits(x, a.tag, a.name, 'ahu'));
  /* Heating and cooling together (1/2/2027). A multizone unit keeps a hot deck
     and a cold deck on purpose, so both valves open is how it works, and this
     alarm used to open and clear on those units all day. Now:
       one air path   both valves 40%+ for 15 minutes. Once it is counting or open,
                      it holds until one valve drops under 30%, so a valve moving
                      around 40% is one alarm.
       hot/cold deck  only both valves pinned at 95%+ for an hour, which is what a
                      forgotten override looks like. */
  const twoDeck = a.mz || x.hd != null, at = twoDeck ? 95 : 40, keep = twoDeck ? 90 : 30;
  if (on && x.chw_vlv >= keep && x.hw_vlv >= keep)
    out.push({ r: 'fight', level: 'warn', persist: twoDeck ? 60 : 15, soft: !(x.chw_vlv >= at && x.hw_vlv >= at), title: twoDeck ? `${a.tag} both valves wide open` : `${a.tag} heating and cooling at the same time`,
      detail: `CHW valve ${Math.round(x.chw_vlv)}%, HW valve ${Math.round(x.hw_vlv)}%. ` + (twoDeck ? 'This unit runs a hot deck and a cold deck, so both valves open is normal, but not both wide open for an hour. Look for an override on one of the valve outputs.' : 'Look for an override on one of the valve outputs. It can be normal for a while if the unit is dehumidifying.') });
  if (on && x.chw_vlv >= 95 && x.cd != null && sp != null && x.cd - sp > 8)
    out.push({ r: 'nocool', level: 'warn', persist: 10, title: `${a.tag} not making its ${dk} temperature`, detail: `${dk[0].toUpperCase() + dk.slice(1)} ${f1(x.cd)}°F against ${f1(sp)}°F with the CHW valve wide open. Plant CHW supply ${f1(plant.chws)}°F.` });
  if (on && a.mz && x.hd != null && x.hd_sp != null && x.hd - x.hd_sp > 10)
    out.push({ r: 'hothd', level: 'warn', persist: 10, title: `${a.tag} hot deck ${Math.round(x.hd - x.hd_sp)}°F over setpoint`, detail: `Hot deck ${f1(x.hd)}°F, setpoint ${f1(x.hd_sp)}°F, HW valve ${x.hw_vlv == null ? '?' : Math.round(x.hw_vlv) + '%'}.` });
  if (on && x.occ === 1 && x.oa_dmp != null && x.oa_dmp < 1)
    out.push({ r: 'nooa', level: 'warn', persist: 10, title: `${a.tag} outside air damper closed while occupied`, detail: `OA damper ${Math.round(x.oa_dmp)}%. No fresh air to ${a.name}.` });
  return out.map(h => Object.assign(h, { id: `ahu.${a.dev}.${h.r}`, eq: a.tag }));
}
function ahuValues(v, a) {
  const x = {}; let ts = '';
  AHU_PTS.forEach(p => { const r = v[`ahu.${a.dev}.${p.key}`]; x[p.key] = r ? num(r.value) : null; if (r && r.ts > ts) ts = r.ts; });
  fanproof.dropOld(x, k => (v[`ahu.${a.dev}.${k}`] || {}).ts, ts);
  const bad = sensors.clean(`ahu.${a.dev}`, x, v);
  return { x, ts, bad };
}

db.exec(`
CREATE TABLE IF NOT EXISTS plant_readings (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  ts     TEXT NOT NULL,
  key    TEXT NOT NULL,
  value  REAL,
  text   TEXT
);
CREATE INDEX IF NOT EXISTS idx_pr_key_ts ON plant_readings(key, ts);

CREATE TABLE IF NOT EXISTS plant_alarms (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  rule        TEXT NOT NULL,
  level       TEXT NOT NULL,
  equipment   TEXT DEFAULT '',
  title       TEXT NOT NULL,
  detail      TEXT DEFAULT '',
  fault       TEXT DEFAULT '',
  started_at  TEXT NOT NULL,
  cleared_at  TEXT,
  acked_by    TEXT,
  acked_at    TEXT,
  wo_id       INTEGER
);
CREATE INDEX IF NOT EXISTS idx_pa_open ON plant_alarms(cleared_at, rule);

-- Newest value per key, kept current by a trigger on every insert (gateway,
-- BAS scanner, mapped points). Before this, every plant screen load and every
-- gateway post ran MAX(ts) GROUP BY key over up to 90 days of readings, which
-- slows down as the history grows.
CREATE TABLE IF NOT EXISTS plant_latest (
  key   TEXT PRIMARY KEY,
  value REAL,
  text  TEXT,
  ts    TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS trg_plant_latest AFTER INSERT ON plant_readings BEGIN
  INSERT INTO plant_latest (key, value, text, ts) VALUES (NEW.key, NEW.value, NEW.text, NEW.ts)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, text = excluded.text, ts = excluded.ts
  WHERE excluded.ts >= plant_latest.ts;
END;
`);
if (!db.prepare('SELECT 1 FROM plant_latest LIMIT 1').get()) {
  db.exec(`INSERT OR REPLACE INTO plant_latest (key, value, text, ts)
    SELECT r.key, r.value, r.text, r.ts FROM plant_readings r
    JOIN (SELECT key, MAX(ts) ts FROM plant_readings GROUP BY key) m ON m.key = r.key AND m.ts = r.ts`);
}

/* ---------------- alarm notices ----------------
   alerted_at: when a push/text/email went out for this alarm (or when it was
   marked as not needing one). Alarms already open when this column is added
   count as sent, so an upgrade doesn't page anyone for old alarms. */
{
  const have = db.prepare('PRAGMA table_info(plant_alarms)').all().map(c => c.name);
  if (!have.includes('alerted_at')) {
    db.exec('ALTER TABLE plant_alarms ADD COLUMN alerted_at TEXT');
    db.exec(`UPDATE plant_alarms SET alerted_at=datetime('now')`);
  }
  if (!have.includes('notified')) db.exec('ALTER TABLE plant_alarms ADD COLUMN notified INTEGER DEFAULT 0');
  if (!have.includes('clear_alerted_at')) db.exec('ALTER TABLE plant_alarms ADD COLUMN clear_alerted_at TEXT');
}
watchdog.ensureColumns();

/* ---------------- helpers ---------------- */
const iso = d => (d || new Date()).toISOString();
const num = v => (v == null || v === '' || isNaN(+v)) ? null : +v;
const f1 = v => v == null ? '?' : (+v).toFixed(1);

function latest() {
  const rows = db.prepare('SELECT key, value, text, ts FROM plant_latest').all();
  const v = {};
  for (const r of rows) v[r.key] = r;
  return v;
}

// Compressor starts = off-to-on changes of comp_running since `sinceIso`.
function startsSince(sinceIso) {
  const rows = db.prepare(`SELECT value FROM plant_readings WHERE key='comp_running' AND ts >= ? ORDER BY ts`).all(sinceIso);
  let n = 0, prev = null;
  for (const r of rows) { if (prev === 0 && r.value === 1) n++; prev = r.value; }
  return n;
}

/* ---------------- alarm rules ---------------- */
// Each rule looks at the latest values (x) and returns null or { detail }.
const RULES = [
  { id: 'trip', level: 'critical', eq: 'Chiller (York YK)',
    test: x => x.fault ? { title: 'Chiller shutdown: ' + x.fault, detail: `Leaving chilled water ${f1(x.lchwt)}°F, flow ${x.chw_gpm == null ? '?' : Math.round(x.chw_gpm)} gpm.`, fault: x.fault } : null },
  { id: 'short', level: 'warn', eq: 'Chiller (York YK)',
    test: x => x.starts2h >= 4 ? { title: 'Chiller short cycling', detail: `${x.starts2h} starts in the last 2 hours.`, fault: 'LEAVING CHILLED LIQUID - LOW TEMPERATURE' } : null },
  { id: 'walkin', level: 'critical', eq: 'Walk-in cooler',
    test: x => x.walkin_temp > 41 ? { title: 'Walk-in cooler above 41°F', detail: `Box at ${f1(x.walkin_temp)}°F. Condenser water pump is ${x.cw_pump === 1 ? 'on' : 'off'}. Tell the chef so product can be moved.` } : null },
  { id: 'tower', level: 'warn', eq: 'Tower VFD 505002',
    test: x => (x.tower_signal != null && x.tower_hz != null && Math.abs(x.tower_signal * 0.6 - x.tower_hz) > 10)
      ? { title: 'Tower VFD not following the BAS', detail: `BAS signal ${Math.round(x.tower_signal)}% (about ${Math.round(x.tower_signal * 0.6)} Hz) but the drive runs ${Math.round(x.tower_hz)} Hz.` } : null },
  { id: 'coldcw', level: 'warn', eq: 'Condenser water',
    test: x => (x.comp_running === 1 && x.ecwt != null && x.ecwt < 55) ? { title: 'Condenser water too cold for the chiller', detail: `Entering condenser water ${f1(x.ecwt)}°F.` } : null },
  { id: 'lowdt', level: 'warn', eq: 'Chilled water loop',
    test: x => {
      const dt = (x.echwt != null && x.lchwt != null) ? x.echwt - x.lchwt : null;
      return (x.comp_running === 1 && x.fla_pct > 45 && x.chw_gpm > 300 && dt != null && dt < 5)
        ? { title: 'Low chilled water delta T', detail: `Delta T ${dt.toFixed(1)}°F at ${Math.round(x.chw_gpm)} gpm.` } : null;
    } },
  { id: 'phx', level: 'critical', eq: 'PHX-1 heat exchanger',
    test: x => (x.phx_on === 1 && x.chws > 50) ? { title: 'PHX-1 on but chilled water is not cooling', detail: `CHW supply ${f1(x.chws)}°F. PHX-1 CHW in/out ${f1(x.phx_chw_in)}/${f1(x.phx_chw_out)}°F.` } : null },
  { id: 'boiler', level: 'critical', eq: 'Boilers 3 and 4',
    test: x => (x.hw_pump === 1 && x.hws != null && x.hws < 120) ? { title: 'Hot water supply low: boilers not making heat', detail: `HW supply ${f1(x.hws)}°F, flow ${x.hw_gpm == null ? '?' : Math.round(x.hw_gpm) + ' gpm'}. Hot decks and fan coils on this loop lose heat.` } : null },
  { id: 'stale', level: 'warn', eq: 'Plant gateway',
    test: x => x.staleMin != null && x.staleMin > STALE_MIN ? { title: 'No plant data from the gateway', detail: `Last reading ${Math.round(x.staleMin)} minutes ago. Check the gateway box and the BAS network.` } : null }
];

/* Some rules (the Guideline 36 air handler checks) only become alarms once
   the fault has held for a while, so a damper or valve moving through a
   change does not raise one. h.persist = minutes. Kept in memory; a restart
   starts the clock over, which only delays an alarm, never loses one.
   h.soft = the reading is a little under the limit: it keeps an alarm that is
   counting or open going, but does not start one. */
const pendingSince = new Map();
function persistFilter(hits) {
  const now = Date.now(), live = new Set();
  const out = hits.filter(h => {
    if (!h.persist) return true;
    if (h.soft && !pendingSince.has(h.id)) return false;
    live.add(h.id);
    if (!pendingSince.has(h.id)) pendingSince.set(h.id, now);
    const t0 = pendingSince.get(h.id);
    if (now - t0 < h.persist * 60000) return false;
    h.since = iso(new Date(t0));
    return true;
  });
  for (const k of [...pendingSince.keys()]) if (!live.has(k)) pendingSince.delete(k);
  return out;
}

/* Clearing (1/2/2027). An alarm used to clear on the first scan that looked
   right and open again, as a new alarm, on the next one that did not, so one
   problem could fill the history and the reports. Now the condition has to stay
   gone for a while before the alarm clears: 10 minutes for critical, 20 for a
   warning. The time it is marked cleared is when the condition really went away.
   The chiller's own trip message and the data feeds still clear at once.
   Nobody is paged for an alarm while it is waiting to clear. */
const CLEAR_MIN = { critical: 10, warn: 20 };
const CLEAR_NOW = /^(stale|trip|wd\..*)$/;
const goneSince = new Map(); // alarm id -> when the condition was last seen to be gone

function evaluate() {
  const v = latest();
  const x = {};
  for (const k of KEYS) x[k] = v[k] ? num(v[k].value) : null;
  x.fault = v.fault_text && v.fault_text.text ? String(v.fault_text.text).trim() : '';
  const lastTs = Object.values(v).reduce((m, r) => r.ts > m ? r.ts : m, '');
  x.staleMin = lastTs ? (Date.now() - Date.parse(lastTs)) / 60000 : null;
  x.starts2h = startsSince(iso(new Date(Date.now() - 2 * 3600e3)));
  const now = iso();
  const open = db.prepare('SELECT * FROM plant_alarms WHERE cleared_at IS NULL').all();
  const hits = [];
  for (const r of RULES) { const h = r.test(x); if (h) hits.push(Object.assign({ id: r.id, level: r.level, eq: r.eq }, h)); }
  for (const a of AHUS) {
    const { x: ax, ts } = ahuValues(v, a);
    if (ts && (Date.now() - Date.parse(ts)) < STALE_MIN * 60000) { hits.push(...ahuHits(a, ax, x)); const sh = sensors.hit(`ahu.${a.dev}`, a.tag, a.name, v, a.mz || !!v[`ahu.${a.dev}.hd`]); if (sh) hits.push(sh); }
  }
  hits.push(...bas.hits(v));
  hits.push(...fanproof.offline(AHUS.map(a => ({ id: `ahu.${a.dev}`, ahu: true, dev: a.dev, tag: a.tag, name: a.name, ts: ahuValues(v, a).ts }))
    .concat(bas.equipment(v).filter(e => e.kind === 'fcu'))));
  try { hits.push(...watchdog.hits(x)); } catch (e) { console.log('Watchdog check failed: ' + e.message); }
  try { hits.push(...require('./faults').ahuChecks(v, AHUS, ahuValues, x)); } catch (e) { console.log('AHU fault checks failed: ' + e.message); }
  try { hits.push(...require('./plantwx').hits(x)); } catch (e) { console.log('Plant weather checks failed: ' + e.message); }
  const confirmed = persistFilter(hits);
  for (const h of confirmed) {
    const cur = open.find(a => a.rule === h.id);
    if (!cur) {
      const info = db.prepare(`INSERT INTO plant_alarms (rule, level, equipment, title, detail, fault, started_at) VALUES (?,?,?,?,?,?,?)`)
        .run(h.id, h.level, h.eq, h.title, h.detail, h.fault || '', h.since || now);
      // The same alarm back while its work order is still open belongs to that work order.
      try { const w = require('./worepeat').openFor(h.id); if (w) db.prepare('UPDATE plant_alarms SET wo_id=? WHERE id=?').run(w.id, info.lastInsertRowid); } catch (e) { /* the link is extra */ }
      try { require('./native').plantAlarm({ rule: h.id, level: h.level, title: h.title, detail: h.detail }); } catch (e) { /* phone push is optional */ }
      try { watchdog.onOpened(db.prepare('SELECT * FROM plant_alarms WHERE id=?').get(info.lastInsertRowid)); } catch (e) { /* gap log is extra */ }
    }
    else {
      db.prepare('UPDATE plant_alarms SET detail=?, title=? WHERE id=?').run(h.detail, h.title, cur.id);
      // A warning that gets worse (a walk-in climbing) becomes critical on the same record, and pages as a new critical alarm would.
      if (h.level === 'critical' && cur.level !== 'critical') db.prepare(`UPDATE plant_alarms SET level='critical', alerted_at=NULL, notified=0, nag_count=0, last_nag_at=NULL, acked_by=NULL, acked_at=NULL WHERE id=?`).run(cur.id);
    }
  }
  const hitIds = new Set(hits.map(h => h.id));
  for (const cur of open) {
    if (hitIds.has(cur.rule)) { goneSince.delete(cur.id); continue; }
    let gone = now;
    // "Sensor not working" stays through missed scans, and goes at once when no sensor is expected there.
    const sen = sensors.hold(cur.rule, v, id => { const a = AHUS.find(q => 'ahu.' + q.dev === id); return !!a && (a.mz || !!v[id + '.hd']); });
    if (sen === 'hold') { goneSince.delete(cur.id); continue; }
    if (sen !== 'off' && !CLEAR_NOW.test(cur.rule)) {
      if (!goneSince.has(cur.id)) goneSince.set(cur.id, now);
      gone = goneSince.get(cur.id);
      if (Date.parse(now) - Date.parse(gone) < (sen === '' ? sensors.CLEAR_MIN : CLEAR_MIN[cur.level] || CLEAR_MIN.warn) * 60000) continue;
      goneSince.delete(cur.id);
    }
    db.prepare('UPDATE plant_alarms SET cleared_at=? WHERE id=?').run(gone, cur.id);
    try { watchdog.onCleared(cur, gone); } catch (e) { /* gap log is extra */ }
  }
  return x;
}

let lastPrune = 0;
function prune(force) {
  if (!force && Date.now() - lastPrune < 3600e3) return;
  lastPrune = Date.now();
  db.prepare(`DELETE FROM plant_readings WHERE ts < ?`).run(iso(new Date(Date.now() - 90 * 86400e3)));
  // Air side and BAS equipment points are many; keep three weeks of those.
  db.prepare(`DELETE FROM plant_readings WHERE ts < ? AND (key LIKE 'ahu.%' OR key LIKE 'fcu.%' OR key LIKE 'ef.%' OR key LIKE 'ref.%' OR key LIKE 'zone.%' OR key LIKE 'dev.%')`)
    .run(iso(new Date(Date.now() - 21 * 86400e3)));
  // Commons Raypak points (rpk.*) keep 30 days. Every other point on every
  // controller (pt.*) is the biggest table by far; keep 14 days (12/21: the 1 GB disk filled).
  db.prepare(`DELETE FROM plant_readings WHERE ts < ? AND key LIKE 'rpk.%'`).run(iso(new Date(Date.now() - 30 * 86400e3)));
  db.prepare(`DELETE FROM plant_readings WHERE ts < ? AND key LIKE 'pt.%'`).run(iso(new Date(Date.now() - 14 * 86400e3)));
  // Drop newest-value rows for points that have not reported in 90 days.
  db.prepare(`DELETE FROM plant_latest WHERE ts < ?`).run(iso(new Date(Date.now() - 90 * 86400e3)));
}

function keyOk(req) {
  const want = process.env.PLANT_INGEST_KEY || '';
  const got = String(req.get('x-plant-key') || '');
  if (want.length < 24 || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/* Remote control changes show up in the drawings right away. The BAS scan
   only comes around every few minutes, so until a reading newer than the
   write arrives, the value the HVAC PC read back after writing stands in for
   it. Pending changes go to the client too, so it can start moving there. */
function recentCmds() {
  const out = {};
  try {
    db.prepare(`SELECT id, key, action, value, status, readback, created_at, done_at FROM bas_commands
      WHERE (key LIKE 'ahu.%' OR key LIKE 'zdmp.%') AND created_at >= ? ORDER BY id DESC`)
      .all(iso(new Date(Date.now() - 30 * 60000))).forEach(c => { if (!out[c.key]) out[c.key] = c; });
  } catch (e) { /* controls table not created yet */ }
  return out;
}
function cmdApply(x, v, cmds, prefix, ptKey, zoneKey) {
  const one = (cmdKey, role) => {
    const c = cmds[cmdKey];
    if (!c || c.status !== 'done' || c.readback == null) return;
    const r = v[ptKey(role)], at = Date.parse(c.done_at || c.created_at);
    if (r && Date.parse(r.ts) >= at) return;  // the scan has caught up
    x[role] = c.readback;
  };
  if (zoneKey) one(zoneKey, 'damper');
  else ['oa_dmp', 'oa_min', 'chw_vlv', 'hw_vlv', 'fan_cmd', 'cd_sp', 'hd_sp'].forEach(r => one(prefix + r, r));
}

function status() {
  const v = latest();
  const equip = bas.equipment(v);
  const lastTs = Object.values(v).reduce((m, r) => r.ts > m ? r.ts : m, '');
  const live = !!lastTs && (Date.now() - Date.parse(lastTs)) < STALE_MIN * 60000;
  const cmds = recentCmds();
  equip.forEach(e => { if (e.kind === 'zone' && e.values) cmdApply(e.values, v, cmds, null, r => `${e.id}.${r}`, `zdmp.${e.id}`); });
  return {
    live, last_ts: lastTs || null, gateway_key_set: (process.env.PLANT_INGEST_KEY || '').length >= 24,
    points: POINTS.map(p => Object.assign({}, p, v[p.key] ? { value: v[p.key].value, text: v[p.key].text, ts: v[p.key].ts } : {})),
    ahu_points: AHU_PTS,
    equip,
    boxes: (() => { try { return require('./boxes').list(equip); } catch (e) { return []; } })(),
    equip_roles: bas.ROLES,
    hw_map: (() => { try { return bas.hwMap(); } catch (e) { return {}; } })(),
    ahus: AHUS.map(a => { const { x, ts, bad } = ahuValues(v, a); cmdApply(x, v, cmds, `ahu.${a.dev}.`, r => `ahu.${a.dev}.${r}`); return Object.assign({}, a, { values: x, ts: ts || null, bad: bad || undefined }); }),
    cmds: Object.values(cmds),
    starts_1h: startsSince(iso(new Date(Date.now() - 3600e3))),
    starts_2h: startsSince(iso(new Date(Date.now() - 2 * 3600e3))),
    alarms: require('./faults').rank(openAlarms()),
    history: require('./alarmgroup').history(30, 40),
    advice: (() => { try { const x = {}; for (const k of KEYS) x[k] = v[k] ? num(v[k].value) : null; return require('./plantwx').advice(x); } catch (e) { return []; } })(),
    gaps: watchdog.gaps(15),
    feeds: (() => { const ls = watchdog.lastSeen(); return Object.entries(watchdog.FEEDS).map(([k, f]) => ({ source: k, label: f.label, last_at: ls[k] || null })); })()
  };
}

/* Open alarms, each with how often it has come back in 30 days and whether its
   work order is still open (a closed one must not hide the button to make a new one). */
function openAlarms() {
  const since = iso(new Date(Date.now() - 30 * 86400e3));
  const n = db.prepare('SELECT COUNT(*) n, MIN(started_at) f FROM plant_alarms WHERE rule=? AND started_at>=?'), w = db.prepare('SELECT status FROM work_orders WHERE id=?');
  return db.prepare('SELECT * FROM plant_alarms WHERE cleared_at IS NULL ORDER BY level, started_at DESC').all().map(a => {
    const o = stripPrivate(a), r = n.get(a.rule, since);
    o.times = Math.max(1, r.n); o.first_at = r.f || a.started_at;
    if (goneSince.has(a.id)) o.clearing = true;
    if (a.wo_id) { const s = w.get(a.wo_id); o.wo_open = !!s && !['done', 'cancelled'].includes(s.status); }
    return o;
  });
}

const stripPrivate = a => { const o = Object.assign({}, a); delete o.po_receipt; if (o.dx_json) o.has_dx = true; delete o.dx_json; return o; };

/* Storage report in the log at start, and the old-reading cleanup run right
   away, so a full disk shows what filled it and frees space without waiting
   for the next scan. */
function storageReport() {
  try {
    const fs = require('fs'), path = require('path');
    const dir = path.dirname(db.name), mb = b => (b / 1048576).toFixed(1) + ' MB';
    const files = fs.readdirSync(dir).map(f => { try { const st = fs.statSync(path.join(dir, f)); return st.isFile() ? [f, st.size] : null; } catch (e) { return null; } }).filter(Boolean).sort((a, b) => b[1] - a[1]);
    console.log('[storage] ' + dir + ': ' + files.slice(0, 12).map(([f, sz]) => f + ' ' + mb(sz)).join(', '));
    const rows = db.prepare(`SELECT CASE WHEN instr(key,'.')>0 THEN substr(key,1,instr(key,'.')-1) ELSE key END k, COUNT(*) c FROM plant_readings GROUP BY k ORDER BY c DESC LIMIT 12`).all();
    console.log('[storage] plant_readings rows: ' + rows.map(r => r.k + ' ' + r.c).join(', '));
    const pg = db.pragma('page_count', { simple: true }), fr = db.pragma('freelist_count', { simple: true }), ps = db.pragma('page_size', { simple: true });
    console.log('[storage] database ' + mb(pg * ps) + ', free inside it ' + mb(fr * ps));
  } catch (e) { console.log('[storage] report failed: ' + e.message); }
}

/* Tower readings (12/29): the gateway began sending tower_signal and tower_hz
   about every 0.65 s on 12/25, some 132,000 rows a day each. Keep a row when
   the value moves past a small deadband, and at least every 5 minutes;
   otherwise only the newest-value row (plant_latest) is updated, so live
   screens, the stale-data check and alarms stay as fresh as before. */
const THIN = { tower_signal: 1, tower_hz: 0.5 };
const THIN_MAX_MS = 5 * 60000;
const thinLast = new Map();
const thinPrev = db.prepare('SELECT value, ts FROM plant_readings WHERE key=? ORDER BY ts DESC LIMIT 1');
const touchLatest = db.prepare(`INSERT INTO plant_latest (key, value, text, ts) VALUES (?,?,?,?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, text = excluded.text, ts = excluded.ts WHERE excluded.ts >= plant_latest.ts`);
function thinKeep(key, v, t) {
  if (!(key in THIN)) return true;
  let last = thinLast.get(key);
  if (last === undefined) { const r = thinPrev.get(key); last = r ? { v: r.value, t: Date.parse(r.ts) } : null; }
  const ms = Date.parse(t);
  const keep = !last || v == null || last.v == null || Math.abs(v - last.v) > THIN[key] || ms - last.t >= THIN_MAX_MS || ms < last.t;
  thinLast.set(key, keep ? { v, t: ms } : last);
  return keep;
}

/* ---------------- routes ---------------- */
function mount(app, auth) {
  // Report later, after the server is up (the full count blocks for about a minute).
  setTimeout(storageReport, 10 * 60000);
  watchdog.mount(app);
  bas.mount(app, auth, { keyOk, evaluate, prune });
  require('./setpoints').mount(app, auth, keyOk);
  require('./controls').mount(app, auth, keyOk);
  require('./points').mount(app, auth);
  require('./trendlog').mount(app, auth);
  require('./forecast').mount(app, auth);
  require('./advisor').mount(app, auth);
  sensors.mount(app, auth);
  // Gateway feed. Not behind staff login: uses the plant key instead.
  app.post('/api/plant/ingest', (req, res) => {
    if (!keyOk(req)) return res.status(401).json({ error: 'Bad or missing plant key' });
    const b = req.body || {};
    let rows = [];
    if (Array.isArray(b.readings)) rows = b.readings;
    else if (b.values && typeof b.values === 'object') rows = Object.entries(b.values).map(([key, value]) => ({ key, value, ts: b.ts }));
    if (!rows.length || rows.length > 1000) return res.status(400).json({ error: 'Send 1 to 1000 readings' });
    const ins = db.prepare('INSERT INTO plant_readings (ts, key, value, text) VALUES (?,?,?,?)');
    let n = 0, held = 0, skipped = [];
    db.transaction(() => {
      for (const r of rows) {
        if (!r || !validKey(r.key)) { skipped.push(r && r.key); continue; }
        const t = r.ts && !isNaN(Date.parse(r.ts)) ? iso(new Date(r.ts)) : iso();
        const isText = r.key === 'fault_text';
        const value = isText ? null : num(r.value), text = isText ? String(r.value == null ? '' : r.value).slice(0, 120) : (r.text ? String(r.text).slice(0, 120) : null);
        if (!isText && !thinKeep(r.key, value, t)) { touchLatest.run(r.key, value, text, t); held++; continue; }
        ins.run(t, r.key, value, text);
        n++;
      }
    })();
    watchdog.seen('gateway');
    evaluate(); prune();
    res.json({ ok: true, stored: n, held, skipped: skipped.filter(Boolean) });
  });

  app.get('/api/plant', auth, (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    if (status().last_ts) evaluate(); // also catches the gateway going quiet
    res.json(status());
  });

  // Trend: averaged buckets for the asked points, up to the 90 days kept.
  // offset=H returns the same window H hours earlier, with its timestamps
  // moved forward H hours so it lines up under the current window
  // (yesterday under today, last week under this week).
  /* Fan coil and zone readings (12/22): their own rows count from when the
     reading started coming from its current BAS point. Before that, and for a
     reading that is new, the trend shows that point's own history (every
     point on every controller is kept 14 days, on change and at least hourly). */
  const firstRow = db.prepare('SELECT MIN(ts) t FROM plant_readings WHERE key=? AND ts>=? AND ts<=?');
  function roleTrend(q, k, since, until, bucket) {
    const m = k.match(/^((fcu|zone)\.(\d+))\.(\w+)$/);
    if (!m) return q.all(k, since, until);
    let src = bas.roleSrc(k);
    if (!src) {
      const e = bas.allEquip().find(x => x.id === m[1]);
      const r = e ? bas.mapEquip(e, bas.pointsByDev([e.dev]), bas.overridesAll())[m[4]] : null;
      src = r ? { dev: r.dev, obj: r.obj, since: '' } : null;
    }
    const from = src && src.since && src.since > since ? src.since : since;
    const own = from < until ? q.all(k, from, until) : [];
    if (!src) return own;
    const first = (firstRow.get(k, from, until) || {}).t || until;
    if (first <= since) return own;
    // the point's own history fills the buckets before the reading's first row
    const fb = Math.floor(Date.parse(first) / 1000 / bucket) * bucket;
    const pt = q.all(bas.ptKey(src.dev, src.obj), since, first).filter(r => r.b < fb);
    return pt.concat(own);
  }
  app.get('/api/plant/trend', auth, (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    const hours = Math.min(Math.max(parseInt(req.query.hours, 10) || 4, 1), 9600);
    const offset = Math.min(Math.max(parseInt(req.query.offset, 10) || 0, 0), 9600);
    const keys = String(req.query.keys || '').split(',').filter(validKey).slice(0, 6);
    if (!keys.length) return res.json({ series: {} });
    const bucket = hours <= 24 ? 300 : hours <= 168 ? 1800 : hours <= 720 ? 7200 : hours <= 2400 ? 21600 : 86400;
    const end = Date.now() - offset * 3600e3;
    const since = iso(new Date(end - hours * 3600e3)), until = iso(new Date(end));
    const out = {};
    const sql = ok => db.prepare(`SELECT (CAST(strftime('%s', ts) AS INTEGER) / ${bucket}) * ${bucket} b, AVG(value) v
                          FROM plant_readings WHERE key=? AND ts>=? AND ts<=? AND value IS NOT NULL${ok} GROUP BY b ORDER BY b`);
    const q = sql(' AND value>-100'), qRaw = sql(''); // raw points are charted as they came
    for (const k of keys) {
      // Calculated zone discharge air (no sensor): built from the zone damper and the air handler decks.
      const cm = k.match(/^zone\.(\d+)\.sat_calc$/);
      out[k] = cm ? bas.satCalcSeries(+cm[1], since, until, bucket).map(([t, v]) => [t + offset * 3600e3, v])
        : require('./trendlog').older(k, since, until, bucket, roleTrend(k.startsWith('pt.') ? qRaw : q, k, since, until, bucket)).map(r => [r.b * 1000 + offset * 3600e3, Math.round(r.v * 10) / 10]);
    }
    res.json({ hours, offset, bucket, series: out, changes: req.query.changes ? require('./trendlog').changes(keys, since, until) : undefined });
  });

  app.post('/api/plant/alarms/:id/ack', auth, (req, res) => {
    if (req.user.role === 'staff' || req.user.role === 'viewer') return res.status(403).json({ error: 'Your role can view alarms but not change them' });
    const a = db.prepare('SELECT id FROM plant_alarms WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Alarm not found' });
    watchdog.ack(a.id, req.user.name);
    res.json(status());
  });

  app.post('/api/plant/alarms/:id/wo', auth, (req, res) => {
    if (req.user.role === 'staff' || req.user.role === 'viewer') return res.status(403).json({ error: 'Your role can view alarms but not change them' });
    const a = db.prepare('SELECT id FROM plant_alarms WHERE id=?').get(req.params.id);
    const wo = parseInt((req.body || {}).wo_id, 10);
    if (!a || !wo) return res.status(400).json({ error: 'Alarm or work order missing' });
    db.prepare('UPDATE plant_alarms SET wo_id=? WHERE id=?').run(wo, a.id);
    // A parts list from this alarm's diagnosis follows the work order.
    try {
      const r = db.prepare('SELECT dx_json FROM plant_alarms WHERE id=?').get(a.id);
      const t = r && r.dx_json ? JSON.parse(r.dx_json) : null;
      if (t && t.parts_list_id) db.prepare('UPDATE dx_parts_lists SET wo_id=? WHERE id=? AND wo_id IS NULL').run(wo, t.parts_list_id);
    } catch (e) { /* the link is extra */ }
    res.json({ ok: true });
  });
}

/* Which alarms should page someone. ops.js tick() calls this every 2 minutes.
   ALARM_LEVELS   critical (default) or critical,warn
   ALARM_DELAY_MIN  minutes an alarm must stay open first (default 3), so a
                    blip that clears on the next reading doesn't page anyone
   ALARM_REPEAT_MIN  minutes before the same alarm can page again after it
                    clears and comes back (default 60)
   Boiler alarms, the Raypak error and the gateway going quiet page even
   though some are "warn", because each means heat or monitoring is lost.

   After-hours rule (ALARM_COMFORT, on unless set to off): the other "warn"
   alarms (comfort and efficiency: air handlers, fan coils, valves, sensors)
   page during the day once they have held ALARM_WARN_DELAY_MIN (30) minutes.
   Between ALARM_DAY_END (18, 6 PM) and ALARM_DAY_START (6, 6 AM) local time
   they wait, and one morning summary lists the ones still open. They never
   repeat; only critical and the always-page alarms above repeat until
   acknowledged. */
const ALWAYS = /(^stale$|^frz\.oa$|^wd\.(gateway|scanner|control)$|b\d+alarm$|\.err$|^boiler$|^walkin$)/;
function localHourNow(d = new Date()) {
  return parseInt(new Intl.DateTimeFormat('en-US', { timeZone: process.env.TZ_NAME || 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(d), 10);
}
function isDaytime(d) {
  const st = parseInt(process.env.ALARM_DAY_START || '6', 10), en = parseInt(process.env.ALARM_DAY_END || '18', 10);
  const h = localHourNow(d);
  return st <= en ? (h >= st && h < en) : (h >= st || h < en);
}
const comfortOn = () => String(process.env.ALARM_COMFORT || 'on').toLowerCase() !== 'off';
const pagesAnytime = (a, levels) => levels.includes(a.level) || ALWAYS.test(a.rule);
function alarmNotices(nowDate) {
  const levels = String(process.env.ALARM_LEVELS || 'critical').split(',').map(s => s.trim()).filter(Boolean);
  const delay = Math.max(0, parseFloat(process.env.ALARM_DELAY_MIN || '3')) * 60000;
  const warnDelay = Math.max(0, parseFloat(process.env.ALARM_WARN_DELAY_MIN || '30')) * 60000;
  const repeat = Math.max(0, parseFloat(process.env.ALARM_REPEAT_MIN || '60')) * 60000;
  const nowD = nowDate || new Date(), now = nowD.getTime(), opened = [], cleared = [], morning = [];
  const day = isDaytime(nowD);
  const pending = db.prepare('SELECT * FROM plant_alarms WHERE alerted_at IS NULL ORDER BY started_at').all();
  const lastSent = db.prepare('SELECT MAX(alerted_at) t FROM plant_alarms WHERE rule=? AND notified=1 AND id<>?');
  const mark = db.prepare('UPDATE plant_alarms SET alerted_at=?, notified=? WHERE id=?');
  for (const a of pending) {
    if (goneSince.has(a.id)) continue; // the condition is gone; waiting to clear
    const anytime = pagesAnytime(a, levels);
    const comfort = !anytime && comfortOn() && a.level === 'warn';
    if (!anytime && !comfort) { mark.run(iso(), 0, a.id); continue; }
    if (a.cleared_at) { mark.run(iso(), 0, a.id); continue; }          // cleared before the delay ran out
    if (comfort && a.acked_at) { mark.run(iso(), 0, a.id); continue; } // someone already has it
    if (now - Date.parse(a.started_at) < (comfort ? warnDelay : delay)) continue; // wait a little longer
    if (comfort && !day) continue;                                      // after hours: wait for the morning
    if (comfort && !isDaytime(new Date(Date.parse(a.started_at) + warnDelay))) {
      // Held overnight: goes in one morning summary instead of its own page.
      mark.run(iso(), 1, a.id); morning.push(a); continue;
    }
    const prev = lastSent.get(a.rule, a.id).t;
    if (prev && now - Date.parse(prev) < repeat) { mark.run(iso(), 0, a.id); continue; } // flapping
    mark.run(iso(), 1, a.id);
    opened.push(a);
  }
  // Repeat until someone acknowledges. Alarms that paged and are still open
  // and unacknowledged go out again every ALARM_NAG_MIN (default 15) minutes
  // for the first hour, then every hour. ALARM_NAG_MIN=0 turns repeats off.
  // A Pushover emergency alert repeats on the phone by itself, so those are
  // skipped here while the receipt is live.
  const nagMin = Math.max(0, parseFloat(process.env.ALARM_NAG_MIN || '15'));
  const nags = [];
  if (nagMin > 0) {
    for (const a of db.prepare(`SELECT * FROM plant_alarms WHERE notified=1 AND cleared_at IS NULL AND acked_at IS NULL`).all()) {
      if (!pagesAnytime(a, levels)) continue;                           // comfort alarms don't repeat
      if (goneSince.has(a.id)) continue;                                // gone, waiting to clear
      // Pushover repeats an emergency alert itself until it expires (3 hours by default).
      const poExp = Math.min(10800, Math.max(60, parseInt(process.env.PUSHOVER_EXPIRE_SEC || '10800', 10))) * 1000;
      if (a.po_receipt && now - Date.parse(a.alerted_at) < poExp) continue;
      const step = (a.nag_count || 0) < 4 ? nagMin : Math.max(60, nagMin);
      const last = a.last_nag_at || a.alerted_at;
      if (last && now - Date.parse(last) < step * 60000) continue;
      db.prepare('UPDATE plant_alarms SET nag_count=COALESCE(nag_count,0)+1, last_nag_at=? WHERE id=?').run(iso(), a.id);
      nags.push(Object.assign({}, a, { nag_count: (a.nag_count || 0) + 1 }));
    }
  }
  // "Back to normal" for alarms that paged.
  for (const a of db.prepare('SELECT * FROM plant_alarms WHERE notified=1 AND cleared_at IS NOT NULL AND clear_alerted_at IS NULL').all()) {
    db.prepare('UPDATE plant_alarms SET clear_alerted_at=? WHERE id=?').run(iso(), a.id);
    cleared.push(a);
  }
  return { opened, cleared, nags, morning };
}

/* Dashboard alert list hook (ops.js). */
function alerts(user) {
  if (!user || user.role === 'staff') return [];
  try {
    // The same warning on 3 or more units is one line that names them; critical alarms are always their own.
    const G = require('./alarmgroup');
    return G.rollup(G.condense(db.prepare('SELECT * FROM plant_alarms WHERE cleared_at IS NULL ORDER BY started_at').all())).map(a => ({
      level: a.level === 'critical' ? 'critical' : 'warn', kind: 'plant', title: a.units ? `${a.title}: ${a.units.length} units` : a.title, detail: a.units ? a.units.map(u => u.equipment).join(', ') : a.detail, go: { tab: 'plant' }
    }));
  } catch (e) { return []; }
}

const alwaysPages = a => pagesAnytime(a, String(process.env.ALARM_LEVELS || 'critical').split(',').map(s => s.trim()));
module.exports = { alwaysPages, isDaytime, mount, alerts, alarmNotices, status, POINTS, RULES, AHUS, AHU_PTS, ahuHits, evaluate, latest };
