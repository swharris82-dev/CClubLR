/*
 * Every adjustable point on the BAS (12/27).
 *
 * controls.js holds the named controls (plant, air handlers, zones). This
 * module opens the rest: any AO, AV, BO, BV, MSV or MSO the scanner has found
 * can become a control with the key pt.<device>.<TYPE_n>, the same key its
 * trend uses.
 *
 *   open    the name says what it is, so the limits are known (a zone setpoint,
 *           a valve, a damper minimum). Adjustable right away.
 *   closed  no usable name, or no safe limits can be told from it. A manager
 *           opens it once by giving it a name and a low and high limit.
 *   locked  never written from here: equipment protection (freezestats, smoke,
 *           flow proof, limits that trip) and the chiller panel, tower drive and
 *           Raypak's own controllers. Those are changed at the machine.
 *
 * A point already behind a named control always goes through that control, so
 * its tighter limits and warnings still apply.
 */
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS bas_point_ctl (
  dev INTEGER NOT NULL, obj TEXT NOT NULL, label TEXT, min REAL, max REAL, step REAL, units TEXT,
  by TEXT, at TEXT, PRIMARY KEY (dev, obj));
CREATE TABLE IF NOT EXISTS bas_prio (
  dev INTEGER NOT NULL, obj TEXT NOT NULL, level INTEGER, value REAL, since TEXT, checked TEXT,
  PRIMARY KEY (dev, obj));
`);

const LOCKED_DEVS = { 0: 'Compass itself', 5001: 'the chiller panel', 505002: 'the tower drive', 202001: "the Raypak's own controller" };
const PROTECT = /freeze?\s*-?\s*stat|\bfrz\s*st|smoke|\bfire\b(?!\s*rate)|flow\s*(switch|sw\b|proof|prov)|safety|\be-?stop\b|emergency|refrigerant|lock\s*-?out|\btrip|\bfault|alarm|anti\s*-?\s*(recycle|short)|min(imum)?\s*(on|off)\s*(time|timer)|high\s*limit\s*(cut|switch|stat)|baud|mac\s*addr|instance|password/i;
const GENERIC = /^\s*$|^(exp\s*\d+\s*)?(ai|ao|av|bi|bo|bv|msv|mso|analog|binary|multi)[\s_-]*(input|output|value)?[\s_-]*\d*\s*$/i;
const SPW = '(set\\s*-?\\s*point|stpt|\\bsp\\b|setpt|\\bspt\\b)';
const T = (min, max, step, units) => ({ min, max, step, units });
/* Names whose safe range is known, most specific first. */
const AV_RULES = [
  [/(domestic|\bdhw\b|\btank\b).*(set|stpt|\bsp\b)/i, T(120, 150, 1, '°F'), 'Under 120°F grows bacteria in the tank; hotter water scalds faster at a fixture without a mixing valve.'],
  [/(heat|cool|htg|clg|set\s*point|stpt|\bsp\b).*offset|offset.*(heat|cool|htg|clg)/i, T(0, 10, 0.5, '°F'), 'How far the room can drift from its setpoint before heating or cooling starts.'],
  [new RegExp(`(unocc|night|setback).*(htg|heat).*${SPW}|(htg|heat).*(unocc|night|setback).*${SPW}|unocc.*${SPW}.*(htg|heat)`, 'i'), T(55, 70, 1, '°F'), 'Lowest the room gets before heat comes on while unoccupied.'],
  [new RegExp(`(unocc|night|setback).*(clg|cool).*${SPW}|(clg|cool).*(unocc|night|setback).*${SPW}|unocc.*${SPW}.*(clg|cool)`, 'i'), T(74, 88, 1, '°F'), 'Warmest the room gets before cooling comes on while unoccupied.'],
  [new RegExp(`(chw|chilled).*${SPW}`, 'i'), T(42, 52, 0.5, '°F'), 'Too low at light load trips the chiller on low temperature.'],
  [new RegExp(`(\\bhw|hot water|\\bhws|boiler).*${SPW}`, 'i'), T(120, 180, 1, '°F'), 'Hot decks need about 115°F or more.'],
  [new RegExp(`(hot|htg|heating)\\s*(deck|dk).*${SPW}`, 'i'), T(75, 120, 1, '°F'), 'The reset program can overwrite a fixed value here.'],
  [new RegExp(`(heat|htg).*(sa|da|supply|discharge).*${SPW}|(sa|da|supply|discharge).*(heat|htg).*${SPW}`, 'i'), T(75, 120, 1, '°F'), 'Supply air target in heating.'],
  [new RegExp(`(supply|discharge|\\bsa\\b|\\bda\\b|cold\\s*(deck|dk)).*${SPW}`, 'i'), T(50, 70, 0.5, '°F'), 'Supply air target. Above about 58°F in humid weather the room gets damp.'],
  [new RegExp(`(humid|\\brh\\b|dehum).*${SPW}`, 'i'), T(40, 65, 1, '%'), 'Humidity the unit holds.'],
  [/(damper|dmpr|\boa\b|osa|outside air).*(min|max)|(min|max).*(damper|dmpr|\boa\b|osa|outside air).*(pos)?/i, T(0, 100, 5, '%'), 'Damper position limit. A 0% minimum means no fresh air.'],
  [new RegExp(`(space|zone|room|\\bocc(upied)?\\b|\\bzn\\b|heat|htg|cool|clg).*${SPW}|^\\s*${SPW}\\s*$`, 'i'), T(62, 80, 0.5, '°F'), 'Room setpoint. The schedule still applies.']
];
// Setpoint-looking names that are not a plain setpoint.
const AV_NOT = /\bhi\b|\blo\b|high|low|limit|reset|bias|delay|deadband|differential|gain|\bk[pi]\b|proportional|integral|runtime|hours|timer|current|active|actual|calc|effective|status|static|press/i;
const PCT_NAME = /valve|vlv|damper|dmpr|speed|signal|\bvfd\b|output|\bcmd\b|command|position|economi/i;
const BIN_NAME = /fan|pump|occ|mode|enable|disable|command|\bcmd\b|start|stop|override|allow|request|valve|vlv|light|heater|schedule|boiler|compressor/i;

const keyOf = (dev, obj) => `pt.${dev}.${String(obj).replace(/\s+/g, '_')}`;
function refOf(key) { const m = String(key).match(/^pt\.(\d+)\.(AO|AV|BO|BV|MSV|MSO)_(\d+)$/); return m ? { dev: +m[1], obj: `${m[2]} ${m[3]}` } : null; }
const typeOf = obj => String(obj).split(' ')[0];

/* What can be done with this point, before looking at named controls. */
function classify(p, opened) {
  const t = typeOf(p.obj), name = String(p.name || '').trim();
  if (!/^(AO|AV|BO|BV|MSV|MSO)$/.test(t)) return { state: 'read' };
  if (LOCKED_DEVS[p.dev]) return { state: 'locked', why: `This lives on ${LOCKED_DEVS[p.dev]}. Change it at the machine.` };
  if (PROTECT.test(name)) return { state: 'locked', why: 'Equipment protection. Not changed from the app.' };
  const bin = t === 'BO' || t === 'BV', kind = bin ? 'bin' : t === 'AV' ? 'sp' : 'ao';
  if (opened) return { state: 'open', by: opened.by, kind, min: opened.min, max: opened.max, step: opened.step || 1, units: opened.units || p.units || '', label: opened.label || name, help: `Opened by ${opened.by || 'a manager'}.` };
  if (GENERIC.test(name)) return { state: 'closed', kind, why: 'The BAS has no name for this point. Check it in Compass first.' };
  if (bin) return BIN_NAME.test(name) ? { state: 'open', kind, label: name, help: 'Held at priority 8. Auto gives it back to the BAS program.' } : { state: 'closed', kind, why: 'The name does not say what this switches.' };
  if (t === 'AO') {
    const pct = /percent|%/i.test(p.units || '') || PCT_NAME.test(name);
    return pct && (p.value == null || (p.value >= -1 && p.value <= 101)) ? { state: 'open', kind, min: 0, max: 100, step: 5, units: '%', label: name, help: 'Held at priority 8. Auto gives it back to the BAS program.' }
      : { state: 'closed', kind, why: 'Needs limits before it can be changed.' };
  }
  if (t === 'AV' && !AV_NOT.test(name)) for (const [re, r, help] of AV_RULES) if (re.test(name)) {
    // A value outside its own range means the name misled us, or it is in other units.
    if (p.value != null && (p.value < r.min - 15 || p.value > r.max + 15)) break;
    return Object.assign({ state: 'open', kind, label: name, help }, r);
  }
  return { state: 'closed', kind, why: 'Needs limits before it can be changed.' };
}

const openedRow = (dev, obj) => db.prepare('SELECT * FROM bas_point_ctl WHERE dev=? AND obj=?').get(dev, obj);
const devNames = () => {
  const n = {}; try { const bas = require('./bas'); bas.allEquip().forEach(e => { if (e.dev != null && !n[e.dev]) n[e.dev] = `${e.tag} ${e.name}`; }); require('./plant').AHUS.forEach(a => { n[a.dev] = `${a.tag} ${a.name}`; }); } catch (e) { /* names are extra */ }
  Object.assign(n, { 120: 'Central plant controller', 101: 'Global controller', 201: 'New Wing global controller', 201110: 'Commons hot water controller', 201099: 'Exhaust fans EF-7 to EF-11', 5001: 'York chiller panel', 505002: 'Tower drive', 202001: 'Commons Raypak' });
  return n;
};

/* One control, shaped like the ones in controls.js. */
function control(key) {
  const r = refOf(key); if (!r) return null;
  const p = db.prepare('SELECT * FROM bas_points WHERE dev=? AND obj=?').get(r.dev, r.obj); if (!p) return null;
  const c = classify(p, openedRow(r.dev, r.obj)); if (c.state !== 'open') return null;
  return { key, pt: true, group: devNames()[r.dev] || `Device ${r.dev}`, label: c.label || p.name, kind: c.kind, units: c.units || '', min: c.min, max: c.max, step: c.step || 1, dev: r.dev, obj: r.obj, point: p.name, help: c.help || '',
    multi: /^MS/.test(r.obj), current: p.value != null ? { value: p.value, ts: p.ts, src: 'bas' } : null };
}

/* ---------- who is holding an output ----------
   The HVAC PC reads the priority array of a few outputs a minute, so the app
   knows which ones are held by hand (priority 8), here or in Compass. */
let cursor = 0;
function nextInspect(n) {
  const rows = db.prepare(`SELECT p.dev, p.obj FROM bas_points p LEFT JOIN bas_prio q ON q.dev=p.dev AND q.obj=p.obj
    WHERE (p.obj LIKE 'AO %' OR p.obj LIKE 'BO %') AND p.ts > ? AND p.dev NOT IN (${Object.keys(LOCKED_DEVS).join(',')})
    ORDER BY q.checked IS NOT NULL, q.checked LIMIT ?`).all(new Date(Date.now() - 3600e3).toISOString(), n);
  const recent = db.prepare(`SELECT DISTINCT device dev, object obj FROM bas_commands WHERE status='done' AND done_at > ? AND (object LIKE 'AO %' OR object LIKE 'BO %' OR object LIKE 'BV %') LIMIT 2`).all(new Date(Date.now() - 10 * 60000).toISOString());
  cursor++;
  return recent.concat(rows).slice(0, n).map(r => ({ device: r.dev, object: r.obj }));
}
function savePriorities(list) {
  const now = new Date().toISOString();
  const get = db.prepare('SELECT * FROM bas_prio WHERE dev=? AND obj=?');
  const up = db.prepare(`INSERT INTO bas_prio (dev, obj, level, value, since, checked) VALUES (?,?,?,?,?,?)
    ON CONFLICT(dev, obj) DO UPDATE SET level=excluded.level, value=excluded.value, since=excluded.since, checked=excluded.checked`);
  for (const r of (Array.isArray(list) ? list : []).slice(0, 40)) {
    const dev = parseInt(r.device, 10), obj = String(r.object || ''); if (!Number.isFinite(dev) || !/^(AO|BO|BV|AV) \d+$/.test(obj)) continue;
    const level = r.level == null ? null : parseInt(r.level, 10), value = r.value == null || isNaN(+r.value) ? null : +r.value, was = get.get(dev, obj);
    up.run(dev, obj, level, value, was && was.level === level && was.value === value && was.since ? was.since : now, now);
  }
}
// A room unit's Command Mode sits at priority 8 whenever it is commanded, by its
// schedule too, so that alone doesn't mean somebody is holding it.
const held = () => db.prepare(`SELECT q.*, p.name FROM bas_prio q LEFT JOIN bas_points p ON p.dev=q.dev AND p.obj=q.obj WHERE q.level=8 AND q.checked > ? ORDER BY q.since`).all(new Date(Date.now() - 6 * 3600e3).toISOString())
  .filter(h => !(/^BV/.test(h.obj) && /command\s*mode|\bocc/i.test(h.name || '')));

/* ---------- list for the Adjust screen ---------- */
function list({ q, dev, only }) {
  const ctl = require('./controls'), alias = ctl.aliases(), names = devNames();
  const opened = {}; db.prepare('SELECT * FROM bas_point_ctl').all().forEach(r => { opened[r.dev + ':' + r.obj] = r; });
  const prio = {}; db.prepare('SELECT * FROM bas_prio').all().forEach(r => { prio[r.dev + ':' + r.obj] = r; });
  const counts = { open: 0, closed: 0, locked: 0 }, byDev = {}, out = [];
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  for (const p of db.prepare(`SELECT dev, obj, name, value, text, units, ts FROM bas_points WHERE obj LIKE 'AO %' OR obj LIKE 'AV %' OR obj LIKE 'BO %' OR obj LIKE 'BV %' OR obj LIKE 'MS%' ORDER BY dev, obj`).all()) {
    const id = p.dev + ':' + p.obj, c = classify(p, opened[id]), a = alias[id];
    if (c.state === 'read') continue;
    const state = a ? 'open' : c.state;
    counts[state]++; (byDev[p.dev] = byDev[p.dev] || { dev: p.dev, name: names[p.dev] || '', open: 0, total: 0 }).total++; if (state === 'open') byDev[p.dev].open++;
    if (dev && p.dev !== dev) continue;
    if (only && only !== 'held' && state !== only) continue;
    const h = prio[id]; if (only === 'held' && !(h && h.level === 8)) continue;
    if (words.length && !words.every(w => `${p.name} ${(opened[id] || {}).label || ''} ${p.obj} ${p.dev} ${names[p.dev] || ''} ${a ? a.label : ''}`.toLowerCase().includes(w))) continue;
    out.push({ dev: p.dev, obj: p.obj, name: (!a && opened[id] && opened[id].label) || p.name, value: p.value, text: p.text, ts: p.ts, key: a ? a.key : keyOf(p.dev, p.obj), trend: require('./bas').ptKeyFor(p.dev, p.obj), named: a ? a.label : '', state,
      kind: a ? a.kind : c.kind, units: a ? a.units : c.units || p.units || '', min: a ? a.min : c.min, max: a ? a.max : c.max, step: a ? a.step : c.step, help: a ? a.help : c.help || '', why: a ? '' : c.why || '', opened_by: opened[id] ? opened[id].by : '', held: h && h.level != null ? { level: h.level, value: h.value, since: h.since } : null });
  }
  return { counts, devices: Object.values(byDev), total: out.length, points: out.slice(0, 150) };
}

function mount(app, auth) {
  const MGR = ['admin', 'manager'];
  app.get('/api/plant/adjust', auth, (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    const o = String(req.query.only || '');
    res.json(Object.assign(list({ q: String(req.query.q || '').slice(0, 80), dev: parseInt(req.query.dev, 10) || 0, only: ['open', 'closed', 'locked', 'held'].includes(o) ? o : '' }), { can_open: MGR.includes(req.user.role) }));
  });
  app.post('/api/plant/adjust/open', auth, (req, res) => {
    if (!MGR.includes(req.user.role)) return res.status(403).json({ error: 'Only an admin or manager can open a point' });
    const b = req.body || {}, r = refOf(String(b.key || '')); if (!r) return res.status(400).json({ error: 'Unknown point' });
    const p = db.prepare('SELECT * FROM bas_points WHERE dev=? AND obj=?').get(r.dev, r.obj); if (!p) return res.status(404).json({ error: 'The scanner has not found that point' });
    if (b.close) { db.prepare('DELETE FROM bas_point_ctl WHERE dev=? AND obj=?').run(r.dev, r.obj); return res.json({ ok: true }); }
    const label = String(b.label || '').trim().slice(0, 80), c = classify(Object.assign({}, p, { name: PROTECT.test(label) ? label : p.name }));
    if (c.state === 'locked') return res.status(400).json({ error: c.why });
    if (require('./controls').aliases()[r.dev + ':' + r.obj]) return res.status(400).json({ error: 'This point already has a named control. Use that one.' });
    if (label.length < 3) return res.status(400).json({ error: 'Give it a name people will recognize' });
    let min = null, max = null, step = null;
    if (!/^(BO|BV)/.test(r.obj)) {
      min = Number(b.min); max = Number(b.max); step = Number(b.step) > 0 ? Number(b.step) : 1;
      if (b.min === '' || b.max === '' || b.min == null || b.max == null || !isFinite(min) || !isFinite(max) || min >= max) return res.status(400).json({ error: 'Give a low and a high limit' });
      if (/^MS/.test(r.obj)) { step = 1; if (min < 1 || max > 32 || min % 1 || max % 1) return res.status(400).json({ error: 'A mode point uses whole numbers from 1 to 32' }); }
    }
    db.prepare(`INSERT INTO bas_point_ctl (dev, obj, label, min, max, step, units, by, at) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(dev, obj) DO UPDATE SET label=excluded.label, min=excluded.min, max=excluded.max, step=excluded.step, units=excluded.units, by=excluded.by, at=excluded.at`)
      .run(r.dev, r.obj, label, min, max, step, String(b.units || p.units || '').slice(0, 12), req.user.name, new Date().toISOString());
    res.json({ ok: true });
  });
}

module.exports = { mount, classify, control, refOf, keyOf, list, nextInspect, savePriorities, held, devNames, LOCKED_DEVS };
