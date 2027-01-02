/**
 * Plant alarm details: what the Plant screen shows when an alarm in the
 * alarm history (or an active alarm card) is tapped.
 *
 *   GET  /api/plant/alarms/:id           the alarm, its ranking, the readings
 *                                        when it started and when it cleared
 *                                        (or now), low and high during it, how
 *                                        often the same alarm happened in 90
 *                                        days, its work order, the equipment
 *                                        record that matches, and the last
 *                                        diagnosis saved on it
 *   POST /api/plant/alarms/:id/diagnose  runs the written diagnosis with all of
 *                                        that as context and saves the result
 *                                        on the alarm (dx_json), so reopening
 *                                        the alarm shows it and a work order
 *                                        made after it carries it
 *
 * Read only toward the BAS, like the rest of the plant code.
 * Mounted from server.js after plant.js.
 */
const { db } = require('./db');
const plant = require('./plant');
const bas = require('./bas');

function ensureColumns() {
  const have = db.prepare('PRAGMA table_info(plant_alarms)').all().map(c => c.name);
  for (const [c, t] of [['dx_json', 'TEXT'], ['dx_at', 'TEXT'], ['dx_by', 'TEXT']])
    if (!have.includes(c)) db.exec(`ALTER TABLE plant_alarms ADD COLUMN ${c} ${t}`);
}
ensureColumns();

const iso = d => (d || new Date()).toISOString();
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

/* Points that tell the story of each plant-level alarm. */
const RULE_KEYS = {
  trip: ['lchwt', 'echwt', 'chw_gpm', 'evap_psi', 'cond_psi', 'fla_pct', 'ecwt', 'lcwt', 'chw_sp', 'phx_on'],
  short: ['lchwt', 'echwt', 'chw_sp', 'chw_gpm', 'fla_pct', 'starts', 'oa_db'],
  walkin: ['walkin_temp', 'cw_pump', 'comp_running', 'ecwt', 'lcwt'],
  tower: ['tower_signal', 'tower_hz', 'ecwt', 'lcwt', 'oa_wb'],
  coldcw: ['ecwt', 'lcwt', 'tower_hz', 'tower_signal', 'oa_wb', 'phx_on'],
  lowdt: ['echwt', 'lchwt', 'chwr', 'chws', 'chw_gpm', 'fla_pct', 'chw_pump'],
  phx: ['phx_on', 'chws', 'chwr', 'phx_chw_in', 'phx_chw_out', 'chw_gpm', 'oa_wb'],
  boiler: ['hws', 'hwr', 'hw_gpm', 'hw_pump', 'boiler1_on', 'boiler2_on', 'boiler1_fire', 'boiler2_fire', 'boiler1_err', 'boiler2_err', 'oa_db'],
  'frz.hw': ['oa_db', 'hw_pump', 'hws', 'hwr'],
  'frz.boil': ['oa_db', 'boiler1_on', 'boiler2_on', 'hws'],
  'frz.oa': ['oa_db', 'hw_pump', 'hws', 'hwr'],
  'frz.cw': ['oa_db', 'cw_pump', 'ecwt', 'lcwt']
};
/* Equipment record tags to try for plant-level alarms. Only an existing
   record is used; nothing is created. */
const RULE_UNITS = {
  trip: ['CH-1', 'CHILLER-1', 'CH-01'], short: ['CH-1', 'CHILLER-1', 'CH-01'], lowdt: ['CH-1', 'CHILLER-1'],
  walkin: ['KIT-WIC-1', 'WIC-1'], tower: ['CT-1'], coldcw: ['CT-1'], 'frz.cw': ['CT-1'],
  phx: ['HX-1', 'PHX-1'], boiler: ['BLR-1', 'BLR-2'], 'frz.boil': ['BLR-1', 'BLR-2'], 'frz.hw': ['BLR-1', 'P-1']
};

function pointLabel(key) {
  const p = plant.POINTS.find(x => x.key === key);
  if (p) return { label: p.label, units: p.units };
  let m = /^ahu\.(\d+)\.(.+)$/.exec(key);
  if (m) {
    const a = plant.AHUS.find(x => String(x.dev) === m[1]), pt = plant.AHU_PTS.find(x => x.key === m[2]);
    if (pt) return { label: (a ? a.tag + ' ' : '') + pt.label.toLowerCase(), units: pt.units };
  }
  m = /^(.+)\.([^.]+)$/.exec(key);
  if (m) {
    const e = equipById(m[1]);
    const roles = e ? (bas.ROLES[e.kind] || []) : [];
    const r = roles.find(x => x[0] === m[2]);
    if (r) return { label: (e.tag ? e.tag + ' ' : '') + String(r[1]).toLowerCase(), units: r[2] || '' };
  }
  return { label: key, units: '' };
}

function equipById(id) {
  try { return (bas.allEquip() || []).find(e => e.id === id) || null; } catch (e) { return null; }
}

/* Which points to show for an alarm. */
function keysFor(a) {
  const rule = String(a.rule || '');
  if (RULE_KEYS[rule]) return RULE_KEYS[rule];
  let m = /^wd\.stuck\.(.+)$/.exec(rule);
  if (m) return [m[1]];
  m = /^ahu\.(\d+)\./.exec(rule);
  if (m) return plant.AHU_PTS.map(p => `ahu.${m[1]}.${p.key}`);
  const eqId = rule.replace(/\.[^.]+$/, '');
  const e = rule.includes('.') ? equipById(eqId) : null;
  if (e) return (bas.ROLES[e.kind] || []).map(r => `${e.id}.${r[0]}`);
  return [];
}

function unitFor(a) {
  const rule = String(a.rule || '');
  const tags = [];
  const m = /^ahu\.(\d+)\./.exec(rule);
  if (m) { const h = plant.AHUS.find(x => String(x.dev) === m[1]); if (h) tags.push(h.tag); }
  else if (rule.includes('.')) { const e = equipById(rule.replace(/\.[^.]+$/, '')); if (e && e.tag) tags.push(e.tag); }
  tags.push(...(RULE_UNITS[rule] || []));
  if (a.equipment && /^[A-Z]{1,5}-?\d/i.test(a.equipment)) tags.push(a.equipment);
  const q = db.prepare('SELECT id, apt, building, system_type, manufacturer FROM units WHERE apt=?');
  for (const t of tags) { const u = q.get(String(t).trim().toUpperCase()); if (u) return u; }
  return null;
}

/* Value of a point at a moment: the last reading at or before it, if it is
   no older than an hour. Low and high across the alarm window, up to a day. */
function readings(a) {
  const keys = keysFor(a).filter(k => plant.POINTS.some(p => p.key === k) || /\./.test(k)).slice(0, 18);
  if (!keys.length) return [];
  const at = db.prepare('SELECT value, text, ts FROM plant_readings WHERE key=? AND ts<=? AND ts>=? ORDER BY ts DESC LIMIT 1');
  const span = db.prepare('SELECT MIN(value) lo, MAX(value) hi, COUNT(*) n FROM plant_readings WHERE key=? AND ts>=? AND ts<=? AND value IS NOT NULL');
  const latest = db.prepare('SELECT value, text, ts FROM plant_latest WHERE key=?');
  const t0 = a.started_at, end = a.cleared_at || iso();
  const back = t => iso(new Date(Date.parse(t) - 3600e3));
  const spanEnd = iso(new Date(Math.min(Date.parse(end), Date.parse(t0) + 24 * 3600e3)));
  return keys.map(k => {
    const s = at.get(k, t0, back(t0));
    const e = a.cleared_at ? at.get(k, a.cleared_at, back(a.cleared_at)) : latest.get(k);
    const w = span.get(k, t0, spanEnd);
    if (!s && !e && !(w && w.n)) return null;
    const { label, units } = pointLabel(k);
    return { key: k, label, units, start: s ? (s.text || s.value) : null, end: e ? (e.text || e.value) : null, end_ts: e ? e.ts : null,
      lo: w && w.n ? w.lo : null, hi: w && w.n ? w.hi : null };
  }).filter(Boolean);
}

function repeats(a) {
  const since = iso(new Date(Date.now() - 90 * 86400e3));
  const n = db.prepare('SELECT COUNT(*) n FROM plant_alarms WHERE rule=? AND id<>? AND started_at>=?').get(a.rule, a.id, since).n;
  const list = db.prepare('SELECT id, level, title, started_at, cleared_at, wo_id FROM plant_alarms WHERE rule=? AND id<>? AND started_at>=? ORDER BY started_at DESC LIMIT 8').all(a.rule, a.id, since);
  return { count: n, list };
}

function workOrder(id) {
  if (!id) return null;
  try { return db.prepare('SELECT id, title, status, priority, assigned_to, due_date FROM work_orders WHERE id=?').get(require('./worepeat').rootId(id)) || null; } catch (e) { return null; }
}

const fmtV = (v, u) => v == null ? '?' : (typeof v === 'number' ? (Math.round(v * 10) / 10) + (u ? ' ' + u : '') : String(v));

function detail(id) {
  const a = db.prepare('SELECT * FROM plant_alarms WHERE id=?').get(id);
  if (!a) return null;
  const ranked = a.cleared_at ? a : (require('./faults').rank([a])[0] || a);
  const out = Object.assign({}, ranked);
  delete out.po_receipt; delete out.dx_json;
  let dx = null;
  try { dx = a.dx_json ? JSON.parse(a.dx_json) : null; } catch (e) { dx = null; }
  const unit = unitFor(a);
  return { alarm: out, readings: readings(a), repeats: repeats(a), workorder: (() => { const w = require('./worepeat').openFor(a.rule); return workOrder(w ? w.id : a.wo_id); })(), unit, diagnosis: dx, dx_at: a.dx_at || null, dx_by: a.dx_by || null };
}

/* The context block for the diagnosis prompt. */
function promptBlock(d) {
  const a = d.alarm;
  const mins = Math.round(((a.cleared_at ? Date.parse(a.cleared_at) : Date.now()) - Date.parse(a.started_at)) / 60000);
  let s = `\n=== CENTRAL PLANT ALARM FROM THE BAS (read-only monitor) ===\n`;
  s += `Alarm: ${a.title} (${a.level}, rule ${a.rule}) on ${a.equipment || 'plant equipment'}.\n`;
  s += `Started ${a.started_at}${a.cleared_at ? `, cleared ${a.cleared_at} after ${mins} minutes` : `, still active after ${mins} minutes`}.`;
  s += a.acked_by ? ` Acknowledged by ${a.acked_by}.` : '';
  s += `\nDetail: ${a.detail || ''}\n`;
  if (a.fault) s += `Chiller panel message: ${a.fault}\n`;
  if (d.readings.length) {
    s += `Readings (when it started / ${a.cleared_at ? 'when it cleared' : 'now'} / low to high during the alarm):\n`;
    for (const r of d.readings) s += `- ${r.label}: ${fmtV(r.start, r.units)} / ${fmtV(r.end, r.units)}${r.lo != null ? ` / ${fmtV(r.lo)} to ${fmtV(r.hi, r.units)}` : ''}\n`;
  } else s += 'No BAS readings were stored for this alarm window.\n';
  if (d.repeats.count) s += `The same alarm happened ${d.repeats.count} other time(s) in the last 90 days: ${d.repeats.list.map(r => r.started_at.slice(0, 16).replace('T', ' ')).join(', ')}. Treat this as a repeat and say so.\n`;
  else s += 'This alarm has not happened in the last 90 days.\n';
  s += '=== END PLANT ALARM ===\n';
  return s;
}

function mount(app, auth, { runTriage }) {
  const canSee = req => req.user.role !== 'staff';
  app.get('/api/plant/alarms/:id', auth, (req, res) => {
    if (!canSee(req)) return res.status(403).json({ error: 'Not available for department staff' });
    const d = detail(parseInt(req.params.id, 10));
    if (!d) return res.status(404).json({ error: 'Alarm not found' });
    res.json(d);
  });

  app.post('/api/plant/alarms/:id/diagnose', auth, async (req, res) => {
    if (!canSee(req) || req.user.role === 'viewer') return res.status(403).json({ error: 'Your role can view alarms but not run a diagnosis' });
    const d = detail(parseInt(req.params.id, 10));
    if (!d) return res.status(404).json({ error: 'Alarm not found' });
    const a = d.alarm;
    const note = clip((req.body || {}).note, 600).trim();
    const report = `BAS alarm: ${a.title}. ${a.detail || ''}` + (note ? ` Tech note: ${note}` : '');
    try {
      const t = await runTriage(req, { apt: d.unit ? d.unit.apt : null, report, error_code: a.fault || '', extra: promptBlock(d), label: a.equipment || '' });
      db.prepare('UPDATE plant_alarms SET dx_json=?, dx_at=?, dx_by=? WHERE id=?').run(JSON.stringify(t), iso(), clip(req.user.name, 80), a.id);
      res.json({ triage: t, dx_at: iso(), dx_by: req.user.name || '' });
    } catch (e) {
      res.status(e.kind === 'nokey' ? 503 : 502).json({ error: e.message });
    }
  });
}

module.exports = { mount, detail, promptBlock, keysFor, readings, unitFor };
