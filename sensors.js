/**
 * Temperature sensors that are not there, or not working (1/2/2027).
 *
 * An Alerton input with nothing on it, or a broken wire, reads about -148°F.
 * Two different things give that reading:
 *
 *   a slave zone   its damper follows another zone (its master), so it has no
 *                  room sensor of its own. Nothing is wrong: no alarm, and the
 *                  app shows which zone it follows.
 *   a failed one   a unit that should have a sensor. That is one alarm that
 *                  stays until the reading has been good for 2 hours. A missed
 *                  scan does not clear it and open it again.
 *
 * Either way the number is not a temperature, so it is stored as "no value" with
 * the raw reading kept in the text, and averages, trends, forecasts, suggestions
 * and reports never see it. Readings stored before this are skipped on the way
 * out (READ_OK, okHour).
 *
 * A manager can say a sensor isn't there, or that it should be, on the sensor
 * list (Plant > Air side > Zones or Fan coils) or on the alarm.
 */
const { db } = require('./db');
db.exec(`CREATE TABLE IF NOT EXISTS sensor_notes (key TEXT PRIMARY KEY, mode TEXT NOT NULL, by TEXT DEFAULT '', at TEXT)`);

// Slave zone controller -> the master it follows. From the Compass Quickviews.
const FOLLOWS = { 101003: 101004, 101015: 101014, 101024: 101023, 101035: 101041, 101038: 101042 };
const masterId = id => { const m = /^zone\.(\d+)$/.exec(String(id)), d = m && FOLLOWS[m[1]]; return d ? 'zone.' + d : null; };

const KEY = /^(fcu|zone|dev|ahu)\.([\w-]+)\.(space|sat|mat|cd|hd|oat)$/;
const LABEL = { space: 'room sensor', sat: 'supply air sensor', mat: 'mixed air sensor', cd: 'cold deck or supply air sensor', hd: 'hot deck sensor', oat: 'outside air sensor' };
function failed(key, v) {
  if (v == null || !KEY.test(key)) return false;
  return key.endsWith('.space') && !key.startsWith('ahu.') ? v < 10 || v > 120 : v < -40 || v > 250;
}
const PRE = 'sensor reads ';
/* What to store for a reading: [value, text]. */
const store = (key, v) => failed(key, v) ? [null, PRE + Math.round(v * 10) / 10] : [v, null];
/* The raw number behind a bad reading, from a plant_latest row, or null if the reading is fine. */
function raw(key, r) {
  if (!r) return null;
  if (r.value == null) return String(r.text || '').startsWith(PRE) ? parseFloat(r.text.slice(PRE.length)) : null;
  return failed(key, +r.value) ? +r.value : null;
}
// Readings stored before 1/2/2027 can still hold the -148. Raw points (pt.*) are left as they came.
const READ_OK = `(value>-100 OR (key>='pt.' AND key<'pt/'))`;
const okHour = (key, lo) => lo > -100 || key.startsWith('pt.');

let notes = null;
const noteOf = key => { if (!notes) notes = new Map(db.prepare('SELECT * FROM sensor_notes').all().map(r => [r.key, r])); return notes.get(key) || null; };
// The Commons outside air unit has no room of its own.
const NO_ROOM = new Set(['ahu.201101.space']);
/* Is a sensor expected here? A manager's word first, then the slave list. */
function expected(key) {
  const n = noteOf(key); if (n) return n.mode === 'has';
  return !NO_ROOM.has(key) && !(key.endsWith('.space') && masterId(key.replace(/\.space$/, '')));
}

/* The sensors whose loss is worth an alarm: the room sensor of a fan coil or
   zone, and the deck, supply and mixed air sensors an air handler runs on. A
   multizone unit has no room of its own. */
const AHU_WATCH = mz => mz ? ['mat', 'cd', 'hd'] : ['mat', 'cd', 'space'];
function watched(eid, mz) { return eid.startsWith('ahu.') ? AHU_WATCH(mz).map(r => `${eid}.${r}`) : [`${eid}.space`]; }

const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
function hit(eid, tag, name, v, mz) {
  const bad = watched(eid, mz).filter(k => expected(k) && raw(k, v[k]) != null); if (!bad.length) return null;
  const say = bad.map(k => LABEL[k.split('.').pop()]), what = say.length > 1 ? say.slice(0, -1).join(', ') + ' and ' + say[say.length - 1] : say[0];
  return { id: `${eid}.sensor`, level: 'warn', eq: tag, persist: 15, title: `${tag} ${what} not working`,
    detail: `${name}. It reads ${bad.map(k => f1(raw(k, v[k])) + '°F').join(' and ')}. That is an unplugged, broken or missing sensor, not the real temperature. Until it is fixed the controls run without that reading. If there is no sensor here, a manager can say so and this alarm stops.` };
}

/* Should an open "sensor not working" alarm stay? 'off' = no sensor is expected
   there any more, 'hold' = still bad, or nothing newer has come in, '' = the
   reading is good again and the normal clearing wait applies. */
const RULE = /^((?:fcu|zone|ahu)\.[\w-]+)\.sensor$/;
function hold(rule, v, mzOf) {
  const m = RULE.exec(String(rule || '')); if (!m) return null;
  const ks = watched(m[1], mzOf(m[1])).filter(expected);
  if (!ks.length) return 'off';
  return ks.some(k => raw(k, v[k]) != null) ? 'hold' : '';
}
const CLEAR_MIN = 120;
/* Old alarms for a sensor that was never there stay out of history and reports. */
function ignored(rule) { const m = RULE.exec(String(rule || '')); return !!m && !m[1].startsWith('ahu.') && !expected(`${m[1]}.space`); }

/* For one piece of equipment: takes bad temperatures out of x and says why. */
function clean(eid, x, v) {
  const bad = {};
  for (const r of Object.keys(LABEL)) { const k = `${eid}.${r}`, n = raw(k, v[k]); if (n != null) { bad[r] = n; if (r in x) x[r] = null; } }
  return Object.keys(bad).length ? bad : null;
}

/* The list a manager works from. */
function list(equip, ahus, v) {
  const by = Object.fromEntries(equip.map(e => [e.id, e])), out = [];
  const row = (key, e, name) => {
    const n = raw(key, v[key]), note = noteOf(key), m = key.endsWith('.space') ? masterId(e.id) : null, has = expected(key);
    if (n == null && !m && !note) return;
    out.push({ key, tag: e.tag, name, role: LABEL[key.split('.').pop()], reads: n, ts: (v[key] || {}).ts || null, expected: has, follows: m ? (by[m] || {}).tag || m : null, by: note ? note.by : '', at: note ? note.at : null,
      state: has ? (n == null ? 'ok' : 'failed') : n == null && (v[key] || {}).value != null ? 'extra' : 'none' });
  };
  equip.filter(e => ['fcu', 'zone', 'other'].includes(e.kind)).forEach(e => ['space', 'sat'].forEach(r => row(`${e.id}.${r}`, e, e.name)));
  ahus.forEach(a => ['mat', 'cd', 'hd', 'space', 'oat'].forEach(r => row(`ahu.${a.dev}.${r}`, { id: 'ahu.' + a.dev, tag: a.tag }, a.name)));
  const rank = { failed: 0, none: 1, extra: 2, ok: 3 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || a.tag.localeCompare(b.tag, 'en', { numeric: true }));
}

function mount(app, auth) {
  const plant = require('./plant'), bas = require('./bas');
  const all = req => { const v = plant.latest(); return { sensors: list(bas.equipment(v), plant.AHUS, v), can_edit: ['admin', 'manager'].includes(req.user.role) }; };
  app.get('/api/plant/sensors', auth, (req, res) => { if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' }); res.json(all(req)); });
  app.post('/api/plant/sensors', auth, (req, res) => {
    if (!['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ error: 'Managers and admins only' });
    const { key, mode } = req.body || {};
    if (!KEY.test(String(key || '')) || !['none', 'has', null].includes(mode)) return res.status(400).json({ error: 'Pick a sensor from the list' });
    if (mode) db.prepare(`INSERT INTO sensor_notes (key, mode, by, at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET mode=excluded.mode, by=excluded.by, at=excluded.at`).run(key, mode, req.user.name || '', new Date().toISOString());
    else db.prepare('DELETE FROM sensor_notes WHERE key=?').run(key);
    notes = null; plant.evaluate();
    res.json(all(req));
  });
}

module.exports = { mount, store, raw, failed, clean, hit, hold, ignored, expected, masterId, list, READ_OK, okHour, CLEAR_MIN, FOLLOWS };
