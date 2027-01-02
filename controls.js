/*
 * Remote BAS controls for the central plant loop.
 *
 * The app never talks BACnet. A signed-in admin, manager or tech asks for a
 * change here; it is saved as a pending command. The control program on the
 * HVAC PC (gateway/ciq_bas_control.py) polls for pending commands with the
 * plant key, writes them to the BAS, reads the point back, and reports.
 *
 * Safety:
 *   - Off until an admin or manager turns remote control on in the app.
 *   - Only points in the catalog below can be written, inside their limits.
 *   - Commands older than 10 minutes when the PC asks are expired, not sent.
 *   - One pending command per point; a newer one replaces it.
 *   - Every request is kept with who, when, why, the old value and the result.
 *   - The PC program has its own switch (allow_writes) and device allowlist.
 */
const { db } = require('./db');
const sensors = require('./sensors');

db.exec(`
CREATE TABLE IF NOT EXISTS bas_ctl_map (key TEXT PRIMARY KEY, device INTEGER, object TEXT, updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS bas_ctl_values (key TEXT PRIMARY KEY, value REAL, text TEXT, priority INTEGER, ts TEXT);
CREATE TABLE IF NOT EXISTS bas_commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT, device INTEGER, object TEXT,
  action TEXT, value REAL, prev REAL, priority INTEGER, reason TEXT,
  requested_by TEXT, requested_by_id INTEGER, status TEXT DEFAULT 'pending',
  result TEXT, readback REAL, created_at TEXT, sent_at TEXT, done_at TEXT);
CREATE TABLE IF NOT EXISTS bas_ctl_state (k TEXT PRIMARY KEY, v TEXT);
-- Timed changes: when the time is up the app puts the point back by itself.
CREATE TABLE IF NOT EXISTS bas_holds (
  key TEXT PRIMARY KEY, cmd_id INTEGER, until TEXT, action TEXT, value REAL, by TEXT, back_id INTEGER, tries INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_bc_key ON bas_commands(key, id);
`);
// Changes that take more than one write share a grp (1/2027): the next goes out
// only after the one before it is done, and the rest stop if one fails.
try { db.exec('ALTER TABLE bas_commands ADD COLUMN grp INTEGER'); } catch (e) { /* already there */ }

const iso = d => (d || new Date()).toISOString();
const getS = k => { const r = db.prepare('SELECT v FROM bas_ctl_state WHERE k=?').get(k); return r ? r.v : null; };
const setS = (k, v) => db.prepare('INSERT INTO bas_ctl_state (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));

/* kind: 'sp' analog setpoint (written directly), 'ao' analog output override
   (priority 8, Auto releases it), 'bin' on/off command (priority 8, Auto releases).
   obj: known object on plant controller 120 from the Compass graphic, or '' if
   it still needs to be found in Compass and entered on the Controls screen.
   read: plant reading key to show as the current value when the PC hasn't read the object yet. */
const CATALOG = [
  { key: 'chw_sp', group: 'Chilled water', label: 'Chilled water supply setpoint', kind: 'sp', units: '°F', min: 40, max: 50, step: 0.5, dev: 120, obj: '', read: 'chw_sp',
    help: 'What the chiller makes. Raising it 1 to 2°F on mild days saves energy; too low drives low-temperature short cycling.' },
  { key: 'chiller_en', group: 'Chilled water', label: 'Chiller enable', kind: 'bin', dev: 120, obj: 'BO 3', read: 'comp_running',
    help: 'BAS run permission to the chiller. Auto gives control back to the BAS program (polling / Manual Run).' },
  { key: 'chw_pump', group: 'Chilled water', label: 'Building CHW pump', kind: 'bin', dev: 120, obj: 'BO 1', read: 'chw_pump',
    help: 'Turning this off with the chiller running trips it on the flow switch.' },
  { key: 'cw_pump', group: 'Condenser water', label: 'Condenser water pump', kind: 'bin', dev: 120, obj: 'BO 2', read: 'cw_pump',
    help: 'The water-cooled walk-in needs this pump even when the chiller is off.' },
  { key: 'tower_approach', group: 'Cooling tower', label: 'Tower approach (setpoint above wet bulb)', kind: 'sp', units: '°F', min: 3, max: 12, step: 0.5, dev: 120, obj: '',
    help: 'Tower supply setpoint = outside wet bulb + this. The BAS was set to 5°F on 10/13.' },
  { key: 'tower_min', group: 'Cooling tower', label: 'Minimum condenser water to chiller', kind: 'sp', units: '°F', min: 55, max: 85, step: 1, dev: 120, obj: '',
    help: 'Floor on the tower setpoint. Under about 55°F the York trips on low evaporator pressure.' },
  { key: 'tower_fan_en', group: 'Cooling tower', label: 'Tower fan enable', kind: 'bin', dev: 120, obj: 'BO 0',
    help: 'Run permission to the tower VFD.' },
  { key: 'tower_fan_sig', group: 'Cooling tower', label: 'Tower fan speed override', kind: 'ao', units: '%', min: 0, max: 100, step: 5, dev: 120, obj: 'AO 0', read: 'tower_signal',
    help: 'Holds the fan signal at a fixed speed. Use Auto to hand it back to the tower loop.' },
  { key: 'tower_bypass', group: 'Cooling tower', label: 'Tower bypass valve override', kind: 'ao', units: '%', min: 0, max: 100, step: 5, dev: 120, obj: 'AO 1',
    help: 'Percent to bypass. Auto gives it back to the BAS.' },
  { key: 'phx_wb', group: 'PHX-1 free cooling', label: 'PHX-1 enable below wet bulb', kind: 'sp', units: '°F', min: 35, max: 56, step: 0.5, dev: 120, obj: '',
    help: 'Free cooling starts when the outside wet bulb drops below this. Original setting 52°F.' },
  { key: 'phx_cond_vlv', group: 'PHX-1 free cooling', label: 'PHX-1 condenser valve', kind: 'bin', dev: 120, obj: 'BO 1000',
    help: 'Changeover valve on the condenser side. Normally Auto.' },
  { key: 'phx_chw_vlv', group: 'PHX-1 free cooling', label: 'PHX-1 chilled water valve', kind: 'bin', dev: 120, obj: 'BO 1001',
    help: 'Changeover valve on the chilled water side. With PHX-1 on and no flow, water bypasses the evaporator (11/7 trip).' },
  { key: 'hw_sp', group: 'Heating hot water', label: 'Hot water supply setpoint', kind: 'sp', units: '°F', min: 110, max: 180, step: 1, dev: 120, obj: '', read: 'hws',
    help: 'Top of the outdoor reset. Lower it on mild days; hot decks need about 115°F or more.' },
  { key: 'hw_pump', group: 'Heating hot water', label: 'Hot water pump', kind: 'bin', dev: 120, obj: '', read: 'hw_pump',
    help: 'Boilers lock out on no flow (error 59) if this stops.' },
  { key: 'boiler_en', group: 'Heating hot water', label: 'Boiler enable', kind: 'bin', dev: 120, obj: '',
    help: 'BAS enable to the boilers.' },
  { key: 'mech_ef', group: 'Mechanical room', label: 'Mechanical room exhaust fan', kind: 'bin', dev: 120, obj: 'BO 2009',
    help: 'Room temperature control normally runs this.' }
];
const BY = Object.fromEntries(CATALOG.map(c => [c.key, c]));

/* Zone setpoints: one control per fan coil and VAV zone, written to the
   point mapped as "Space setpoint" on its equipment sheet (auto-matched by
   name, or set by a manager there). Key: zsp.<equipment id>. */
const ZONE_MIN = 62, ZONE_MAX = 80;
let bas = null;
const setpts = () => require('./setpoints');
function zoneControls() {
  try {
    bas = bas || require('./bas');
    const ptsByDev = bas.pointsByDev(), ov = bas.overridesAll();
    return bas.allEquip().filter(e => e.kind === 'fcu' || e.kind === 'zone').map(e => {
      const m = bas.mapEquip(e, ptsByDev, ov), r = m.space_sp, rs = m.space;
      const pv = r ? (ptsByDev[r.dev] || []).find(p => p.obj === r.obj) : null;
      const ps = rs ? (ptsByDev[rs.dev] || []).find(p => p.obj === rs.obj) : null;
      return { key: 'zsp.' + e.id, group: 'Zones', zone: e.id, building: e.building || '', tag: e.tag, label: `${e.tag} ${e.name} setpoint`, kind: 'sp', units: '°F',
        min: ZONE_MIN, max: ZONE_MAX, step: 0.5, dev: r ? r.dev : e.dev, obj: r && /^(AV|AO)\b/.test(r.obj) ? r.obj : '', point: pv ? pv.name : '',
        sp: pv && pv.value != null ? pv.value : null, space: ps && ps.value != null && !sensors.failed(e.id + '.space', ps.value) ? ps.value : null, ts: pv ? pv.ts : null,
        help: r && !/^(AV|AO)\b/.test(r.obj) ? `The space setpoint is mapped to ${r.obj}, which can't be written. Map a writable AV on the equipment sheet.` : 'Changes the setpoint in the zone controller. The BAS schedule and occupancy still apply.' };
    });
  } catch (e) { return []; }
}
/* Air handler controls: OA damper, discharge (cold deck) and hot deck
   setpoints, valve overrides and the supply fan, one set per AHU controller.
   Key: ahu.<device>.<role>. The object is found by name on the AZ60 point
   list (outputs preferred over values for overrides), or set by a manager
   (stored in bas_map as eid ahuctl.<device>). */
const HOT_DECK = /hot\s*d(ec)?k|\bh\.?d\.?\b|\bhdt\b|\bhds\b|(heat(ing)?|htg|warm)\s*d(ec)?k/i;
const COLD_DECK = /cold\s*d(ec)?k|\bc\.?d\.?\b|\bcdt\b|\bcds\b|(cool(ing)?|clg)\s*d(ec)?k|cld\s*d(ec)?k/i;
const SP_LIMITS = /reset|limit|\bhi\b|\blo\b|warm\s*up|warmup|manual|startup/i;
const AHU_CTL = [
  { role: 'oa_dmp', label: 'Outside air damper', kind: 'ao', units: '%', min: 0, max: 100, step: 5, types: ['AO'],
    re: /^(?!.*(min(imum)?\b|max(imum)?\b|\blimit|status|feedback|\bfb\b|alarm|speed|stroke|time)).*((oa|osa|outside air|fresh air|econ(omizer)?|mixed air).*(damper|dmpr|dmp)|^\s*econ(omizer)?\s*(output|signal|%)?\s*$)/i,
    help: 'Holds the outside air damper at this position at priority 8. Auto hands it back to the economizer and minimum position logic.' },
  { role: 'oa_min', label: 'OA damper minimum position', kind: 'sp', units: '%', min: 0, max: 100, step: 5, types: ['AV'],
    re: /(oa|osa|outside air|damper).*(min(imum)?\b|min pos)|min(imum)?\s*(oa|osa|outside air|damper|pos)/i,
    help: 'Fresh air floor while occupied. 0% means no ventilation air (found on AHU-5 11/13). 15 to 20% is typical.' },
  { role: 'hd_sp', label: 'Hot deck setpoint', kind: 'sp', units: '°F', min: 75, max: 120, step: 1, types: ['AV'], mz: true,
    re: /(hot\s*d(ec)?k|\bh\.?d\.?\b|\bhdt\b|(heat(ing)?|htg)\s*d(ec)?k).*(set\s*point|stpt|\bsp\b|setpt)/i, not: SP_LIMITS,
    help: 'Multizone hot deck target. Most of these reset with outside air; a fixed value here can be overwritten by the reset program.' },
  { role: 'cd_sp', label: 'Discharge / cold deck setpoint', kind: 'sp', units: '°F', min: 50, max: 65, step: 0.5, types: ['AV'],
    re: /(cold\s*d(ec)?k|\bc\.?d\.?\b|\bcdt\b|(cool(ing)?|clg)\s*d(ec)?k).*(set\s*point|stpt|\bsp\b|setpt)|(supply|discharge|\bsa\b|\bda\b)\s*(air)?\s*(temp)?.*(set\s*point|stpt|\bsp\b|setpt)|clg.*sat.*sp/i, not: new RegExp(HOT_DECK.source + '|' + SP_LIMITS.source, 'i'),
    help: 'Supply air the cooling coil aims for. Raising it 1 to 2°F on mild days saves chilled water; above about 58°F humidity climbs.' },
  { role: 'chw_vlv', label: 'Chilled water valve', kind: 'ao', units: '%', min: 0, max: 100, step: 5, types: ['AO'],
    re: /^(?!.*(status|feedback|\bfb\b|alarm|request|\breq\b)).*(chw|chilled|cool(ing)?|clg).*(valve|vlv)/i,
    help: 'Holds the cooling valve. Use for testing a coil, then set back to Auto.' },
  { role: 'hw_vlv', label: 'Hot water valve', kind: 'ao', units: '%', min: 0, max: 100, step: 5, types: ['AO'],
    re: /^(?!.*(status|feedback|\bfb\b|alarm)).*(hw|hot water|heat(ing)?|htg|reheat).*(valve|vlv)/i,
    help: 'Holds the heating valve. AHU-2 was found held at 100% on 11/13; Auto releases a hold like that.' },
  { role: 'fan_cmd', label: 'Supply fan', kind: 'bin', types: ['BO', 'BV'],
    re: /^(?!.*(alarm|fail|delay|hours|runtime|status|proof|exh|return|\bef\b|\brf\b)).*(supply fan|\bsf\b).*(cmd|command|start|enable|s\/s|c\/s)?/i,
    help: 'Start or stop the supply fan at priority 8. Auto gives it back to the schedule.' }
];
const AHU_LIMITS = Object.fromEntries(AHU_CTL.filter(c => c.kind !== 'bin').map(c => [c.role, [c.min, c.max]]));
let plantMod = null;
function ahuMeta() { try { plantMod = plantMod || require('./plant'); return plantMod.AHUS; } catch (e) { return []; } }
function ahuControls() {
  try {
    bas = bas || require('./bas');
    const ptsByDev = bas.pointsByDev(), ov = bas.overridesAll(), out = [];
    for (const a of ahuMeta()) {
      const pts = ptsByDev[a.dev] || [], o = ov['ahuctl.' + a.dev] || {}, used = new Set();
      for (const c of AHU_CTL) {
        if (c.mz && !a.mz) continue;
        let obj = '';
        if (o[c.role] !== undefined) obj = o[c.role] ? o[c.role].obj : '';
        else {
          for (const t of c.types) {
            const hit = pts.find(p => !used.has(p.obj) && p.obj.split(' ')[0] === t && c.re.test(p.name) && !(c.not && c.not.test(p.name)));
            if (hit) { obj = hit.obj; break; }
          }
        }
        if (obj) used.add(obj);
        const pv = obj ? pts.find(p => p.obj === obj) : null;
        out.push({ key: `ahu.${a.dev}.${c.role}`, group: `${a.tag} ${a.name}`, ahu: a.dev, tag: a.tag, role: c.role, label: c.label, kind: c.kind, units: c.units || '',
          min: c.min, max: c.max, step: c.step, dev: a.dev, obj, point: pv ? pv.name : '', manual: o[c.role] !== undefined,
          current: pv && pv.value != null ? { value: pv.value, ts: pv.ts, src: 'bas' } : null, help: c.help });
      }
    }
    return out;
  } catch (e) { return []; }
}
/* Multizone zone dampers: one per zone controller on AHU-2, 3, 4, 5 and 10.
   The damper mixes hot deck and cold deck air; the BAS shows it as % hot.
   Key: zdmp.<equipment id>. Writes the zone's damper output (AO preferred)
   at priority 8; Auto releases it back to the zone's own control. A manager
   can set the object by hand (bas_map eid zdmpctl.<device>). */
const DMP_RE = /^(?!.*(min(imum)?\b|max(imum)?\b|vent|set\s*point|stpt|\bsp\b|limit|feedback|\bfb\b|alarm|desired)).*(damper|dmpr|dmp)/i;
function zoneDampers() {
  try {
    bas = bas || require('./bas');
    const ptsByDev = bas.pointsByDev(), ov = bas.overridesAll(), meta = Object.fromEntries(ahuMeta().map(a => [a.dev, a]));
    return bas.allEquip().filter(e => e.kind === 'zone' && e.dev != null).map(e => {
      const pts = ptsByDev[e.dev] || [], o = ov['zdmpctl.' + e.dev] || {};
      let obj = '';
      if (o.damper !== undefined) obj = o.damper ? o.damper.obj : '';
      else for (const t of ['AO', 'AV']) { const hit = pts.find(p => p.obj.split(' ')[0] === t && DMP_RE.test(p.name)); if (hit) { obj = hit.obj; break; } }
      const pv = obj ? pts.find(p => p.obj === obj) : null, sp = pts.find(p => /^(AI|AV)/.test(p.obj) && /space\s*t|zone\s*t|room\s*t|\bspace\b/i.test(p.name) && !/set|stpt|\bsp\b/i.test(p.name));
      const a = meta[e.ahu] || null;
      return { key: 'zdmp.' + e.id, group: a ? `${a.tag} zone dampers` : 'Zone dampers', zdmp: e.id, ahu_dev: e.ahu || null, tag: e.tag, label: `${e.tag} ${e.name} damper`,
        kind: 'ao', units: '%', min: 0, max: 100, step: 5, dev: e.dev, obj, point: pv ? pv.name : '', manual: o.damper !== undefined,
        current: pv && pv.value != null ? { value: pv.value, ts: pv.ts, src: 'bas' } : null, space: sp && sp.value != null && !sensors.failed(e.id + '.space', sp.value) ? sp.value : null,
        help: (/slave/i.test(e.name) ? 'Slave zone: normally follows its master. ' : '') + '0% sends all cold deck air, 100% all hot deck air. Holds at priority 8; Auto gives it back to the zone controller.' };
    });
  } catch (e) { return []; }
}
function ctlFor(key) {
  if (BY[key]) return BY[key];
  if (String(key).startsWith('zsp.')) return zoneControls().find(z => z.key === key) || null;
  if (String(key).startsWith('ahu.')) return ahuControls().find(z => z.key === key) || null;
  if (String(key).startsWith('zdmp.')) return zoneDampers().find(z => z.key === key) || null;
  if (String(key).startsWith('usp.')) return setpts().controlFor(key);
  if (String(key).startsWith('pt.')) {
    // A point behind a named control goes through that control and its limits.
    const r = require('./points').refOf(key), a = r && aliases()[r.dev + ':' + r.obj];
    return a ? ctlFor(a.key) : require('./points').control(key);
  }
  return null;
}
/* dev:object -> the named control that writes it. */
function aliases() {
  const out = {};
  for (const c of CATALOG) { const m = mapped(c); if (m.object) out[m.device + ':' + m.object] = c; }
  for (const c of [...ahuControls(), ...zoneControls(), ...setpts().controls(), ...zoneDampers()]) if (c.obj && !out[c.dev + ':' + c.obj]) out[c.dev + ':' + c.obj] = c;
  return out;
}
const OBJ_RE = /^(AI|AO|AV|BI|BO|BV|MSV|MSO) \d{1,7}$/;
const WRITE_ROLES = ['admin', 'manager', 'tech'];
const MAP_ROLES = ['admin', 'manager'];

function mapped(c) {
  if (c.zone || c.ahu || c.zdmp || c.pt || c.usp) return { device: c.dev, object: c.obj };
  const m = db.prepare('SELECT * FROM bas_ctl_map WHERE key=?').get(c.key);
  return { device: m && m.device ? m.device : c.dev, object: m ? (m.object || '') : c.obj };
}
function priorityFor(c, obj) {
  // Commandable outputs get the manual operator priority. AV setpoints are
  // written straight to present value, which is how Compass changes them.
  if (/^(AO|BO|BV|MSO|MSV)\b/.test(obj) && c.kind !== 'sp') return 8;
  if ((c.ahu || c.zdmp) && /^AV\b/.test(obj) && c.kind === 'ao') return 8; // commandable AV used as an override
  return null;
}
function expire() {
  db.prepare(`UPDATE bas_commands SET status='expired', done_at=?, result='The HVAC PC did not pick it up within 10 minutes. Nothing was written.'
              WHERE status='pending' AND created_at < ?`).run(iso(), iso(new Date(Date.now() - 10 * 60000)));
  db.prepare(`UPDATE bas_commands SET status='failed', done_at=?, result='Sent to the HVAC PC but no result came back.'
              WHERE status='sent' AND sent_at < ?`).run(iso(), iso(new Date(Date.now() - 5 * 60000)));
  stopGroups();
}
function plantVal(key) {
  if (!key) return null;
  const r = db.prepare('SELECT value, ts FROM plant_readings WHERE key=? ORDER BY ts DESC LIMIT 1').get(key);
  return r ? r : null;
}
function view(user) {
  let roomCtl = null;
  expire();
  const gw = getS('gw_last_poll');
  const gwAge = gw ? (Date.now() - Date.parse(gw)) / 60000 : null;
  const list = CATALOG.map(c => {
    const m = mapped(c);
    const cv = db.prepare('SELECT * FROM bas_ctl_values WHERE key=?').get(c.key);
    const pv = plantVal(c.read);
    const last = db.prepare('SELECT * FROM bas_commands WHERE key=? ORDER BY id DESC LIMIT 1').get(c.key);
    return Object.assign({}, c, { dev: undefined, obj: undefined, device: m.device, object: m.object, mapped: !!m.object,
      priority: m.object ? priorityFor(c, m.object) : null,
      current: cv ? { value: cv.value, text: cv.text, priority: cv.priority, ts: cv.ts, src: 'bas' } : pv ? { value: pv.value, ts: pv.ts, src: 'plant' } : null,
      last: last || null });
  });
  return {
    enabled: getS('enabled') === '1', enabled_by: getS('enabled_by'), enabled_at: getS('enabled_at'),
    gateway: { last_poll: gw, online: gwAge != null && gwAge < 3, writes_allowed: getS('gw_allow') === '1', version: getS('gw_version') },
    can_write: WRITE_ROLES.includes(user.role), can_map: MAP_ROLES.includes(user.role),
    controls: list,
    zones: zoneControls().map(z => {
      const last = db.prepare('SELECT * FROM bas_commands WHERE key=? ORDER BY id DESC LIMIT 1').get(z.key);
      return Object.assign({}, z, { device: z.dev, object: z.obj, mapped: !!z.obj, last: last || null });
    }),
    zone_limits: [ZONE_MIN, ZONE_MAX],
    dampers: zoneDampers().map(c => {
      const last = db.prepare('SELECT * FROM bas_commands WHERE key=? ORDER BY id DESC LIMIT 1').get(c.key);
      return Object.assign({}, c, { dev: undefined, obj: undefined, device: c.dev, object: c.obj, mapped: !!c.obj, priority: c.obj ? priorityFor(c, c.obj) : null, last: last || null });
    }),
    ahus: ahuControls().map(c => {
      const last = db.prepare('SELECT * FROM bas_commands WHERE key=? ORDER BY id DESC LIMIT 1').get(c.key);
      return Object.assign({}, c, { dev: undefined, obj: undefined, device: c.dev, object: c.obj, mapped: !!c.obj, priority: c.obj ? priorityFor(c, c.obj) : null, last: last || null });
    }),
    ahu_sp: setpts().ahuRooms(),
    holds: db.prepare('SELECT * FROM bas_holds ORDER BY until').all().map(h => { const c = ctlFor(h.key); return Object.assign(h, { label: c ? `${c.tag && !String(c.label).startsWith(c.tag) ? c.tag + ' ' : ''}${c.label}` : h.key }); }),
    log: db.prepare('SELECT * FROM bas_commands ORDER BY id DESC LIMIT 40').all().map(l => { const c = /^(usp|zsp)\./.test(l.key) ? (roomCtl = roomCtl || Object.fromEntries([...setpts().controls(), ...zoneControls()].map(x => [x.key, x])))[l.key] : null; return c ? Object.assign(l, { label: c.label, kind: c.kind, units: c.units, step: c.step, role: c.role }) : l; })
  };
}

const bad = (status, m) => Object.assign(new Error(m), { status });
/* Every change, from a person, a timer or the Advisor, goes through here.
   by: { id, name }. id 0 is the app itself. Throws with .status on a refusal. */
function request(key, o, by) {
  if (getS('enabled') !== '1') throw bad(400, 'Remote control is off. An admin or manager can turn it on under Plant, Controls.');
  const c = ctlFor(key); if (!c) throw bad(404, String(key).startsWith('pt.') ? 'This point is not open for changes' : 'Unknown control');
  const m = mapped(c);
  if (!m.object) throw bad(400, c.zone ? 'No writable space setpoint is mapped for this zone yet. Set it on the equipment sheet.' : 'This control is not tied to a BAS point yet. Enter the object from Compass first.');
  if ((c.pt || c.usp) && !pointCapable()) throw bad(400, 'The HVAC PC needs its update before it can change this point. Run update_2027_01_02.bat on it once.');
  const reason = String(o.reason || '').trim().slice(0, 300);
  if (reason.length < 3) throw bad(400, 'Say why, so the log makes sense later');
  const action = o.action === 'release' ? 'release' : 'write', pri = priorityFor(c, m.object); let value = null;
  if (action === 'write') {
    value = o.value === '' || o.value == null ? NaN : Number(o.value);
    if (c.kind === 'bin') { if (value !== 0 && value !== 1) throw bad(400, 'On or off only'); }
    else {
      if (!isFinite(value)) throw bad(400, 'Enter a number');
      if (value < c.min || value > c.max) throw bad(400, `Allowed range is ${c.min} to ${c.max} ${c.units || ''}`.trim());
      value = Math.min(c.max, Math.max(c.min, Math.round(Math.round(value / c.step) * c.step * 1000) / 1000));
    }
    // One value of a heating and cooling pair, changed alone or put back by a timer.
    if (c.usp && !o.grp) { const m2 = setpts().check(c, value); if (m2) throw bad(400, m2); }
  } else if (pri == null) throw bad(400, 'Setpoints are changed, not released. Enter the value you want.');
  const hours = o.hours == null || o.hours === '' ? 0 : Number(o.hours);
  if (!(hours >= 0 && hours <= 168)) throw bad(400, 'A timed change can run up to 7 days');
  if (by.id) {
    const n = db.prepare('SELECT COUNT(*) n FROM bas_commands WHERE requested_by_id=? AND created_at>?').get(by.id, iso(new Date(Date.now() - 3600e3))).n;
    if (n >= 60) throw bad(429, 'Too many changes in the last hour. Wait a bit or make the change in Compass.');
  }
  const prev = currentOf(c);
  if (hours && action === 'write' && pri == null && prev == null) throw bad(400, 'The app has not read the value there now, so it could not put it back. Leave the time off, or try again after the next scan.');
  return db.transaction(() => {
    db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result='Replaced by a newer change' WHERE key=? AND status='pending'`).run(iso(), c.key);
    // A timed setpoint changed again still goes back to where it was before the first change.
    const h0 = db.prepare('SELECT * FROM bas_holds WHERE key=?').get(c.key);
    if (!o.back) db.prepare('DELETE FROM bas_holds WHERE key=?').run(c.key);
    const id = Number(db.prepare(`INSERT INTO bas_commands (key, device, object, action, value, prev, priority, reason, requested_by, requested_by_id, status, created_at, grp)
      VALUES (?,?,?,?,?,?,?,?,?,?, 'pending', ?, ?)`).run(c.key, m.device, m.object, action, value, prev, pri, reason, by.name, by.id, iso(), o.grp || null).lastInsertRowid);
    if (hours && action === 'write') db.prepare('INSERT INTO bas_holds (key, cmd_id, until, action, value, by) VALUES (?,?,?,?,?,?)')
      .run(c.key, id, iso(new Date(Date.now() + hours * 3600e3)), pri == null ? 'write' : 'release', pri == null ? (h0 && h0.action === 'write' ? h0.value : prev) : null, by.name);
    return { id, c, prev, value };
  })();
}
function currentOf(c) {
  if (c.zone) return c.sp;
  if (c.ahu || c.zdmp || c.pt || c.usp) return c.current ? c.current.value : null;
  const cv = db.prepare('SELECT value FROM bas_ctl_values WHERE key=?').get(c.key), pv = plantVal(c.read);
  return cv ? cv.value : pv ? pv.value : null;
}
const newGroup = () => Number(db.prepare('SELECT COALESCE(MAX(grp),0)+1 g FROM bas_commands').get().g);
/* A newer change to a unit replaces what is still waiting for the same values. */
function cancelUnit(eid, roles) {
  const q = db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result='Replaced by a newer change' WHERE key=? AND status='pending'`);
  roles.forEach(r => q.run(iso(), r === 'sp' && !eid.startsWith('ahu.') ? 'zsp.' + eid : `usp.${eid}.${r}`));
}
/* Drop the rest of a group once one of its writes did not go through. */
function stopGroups() {
  db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result='Not sent, because the write before it did not go through' WHERE status='pending' AND grp IS NOT NULL
    AND EXISTS (SELECT 1 FROM bas_commands p WHERE p.grp=bas_commands.grp AND p.id<bas_commands.id AND p.status IN ('failed','expired','cancelled'))`).run(iso());
}
/* The HVAC PC knows a point by its device and object, so a unit's setpoint travels under that name. */
const wireKey = c => String(c.key).startsWith('usp.') ? `pt.${c.device}.${String(c.object).replace(/\s+/g, '_')}` : c.key;
const pointCapable = () => (getS('gw_version') || '') >= 'ctl-2026-12-27';
/* Put timed changes back when their time is up. Runs on every check-in from
   the HVAC PC and every minute. If remote control is off or the PC is away it
   keeps the timer and tries again, so a hold is never quietly forgotten. */
function runHolds() {
  const now = iso();
  for (const h of db.prepare('SELECT * FROM bas_holds').all()) {
    const c = db.prepare('SELECT status FROM bas_commands WHERE id=?').get(h.cmd_id);
    if (!c || ['failed', 'expired', 'cancelled'].includes(c.status)) { db.prepare('DELETE FROM bas_holds WHERE key=?').run(h.key); continue; }
    if (h.back_id) {
      const b = db.prepare('SELECT status FROM bas_commands WHERE id=?').get(h.back_id);
      if (b && b.status === 'done') { db.prepare('DELETE FROM bas_holds WHERE key=?').run(h.key); continue; }
      if (b && (b.status === 'pending' || b.status === 'sent')) continue;
      db.prepare('UPDATE bas_holds SET back_id=NULL, tries=tries+1, until=? WHERE key=?').run(iso(new Date(Date.now() + 5 * 60000)), h.key); continue;
    }
    if (h.until > now || c.status !== 'done' || !gwOnline()) continue;
    try { const r = request(h.key, { action: h.action, value: h.value, reason: `Time is up on the change ${h.by} made`, back: true }, { id: 0, name: 'Timer' }); db.prepare('UPDATE bas_holds SET back_id=? WHERE key=?').run(r.id, h.key); }
    catch (e) { /* remote control is off; stays on the list as overdue */ }
  }
}
const gwOnline = () => { const g = getS('gw_last_poll'); return !!g && Date.now() - Date.parse(g) < 180000; };

function mount(app, auth, keyOk) {
  setInterval(() => { try { runHolds(); } catch (e) { console.log('Timed changes: ' + e.message); } }, 60000).unref();
  app.get('/api/plant/controls', auth, (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    res.json(view(req.user));
  });

  app.post('/api/plant/controls/enable', auth, (req, res) => {
    if (!MAP_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Only an admin or manager can turn remote control on or off' });
    const on = !!(req.body || {}).enabled;
    setS('enabled', on ? '1' : '0'); setS('enabled_by', req.user.name); setS('enabled_at', iso());
    if (!on) db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result='Remote control turned off' WHERE status='pending'`).run(iso());
    res.json(view(req.user));
  });

  app.post('/api/plant/controls/:key/map', auth, (req, res) => {
    if (!MAP_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Only an admin or manager can change which BAS point a control writes' });
    const b = req.body || {};
    if (String(req.params.key).startsWith('zdmp.')) {
      const c = ctlFor(req.params.key); if (!c) return res.status(404).json({ error: 'Unknown zone damper' });
      const object = String(b.object || '').trim().toUpperCase().replace(/\s+/g, ' ');
      if (object && !/^(AO|AV) \d{1,7}$/.test(object)) return res.status(400).json({ error: 'A damper needs an AO or AV object, like "AO 2"' });
      if (b.auto) db.prepare('DELETE FROM bas_map WHERE eid=? AND role=?').run('zdmpctl.' + c.dev, 'damper');
      else db.prepare(`INSERT INTO bas_map (eid, role, dev, obj, by, at) VALUES (?,?,?,?,?,?)
        ON CONFLICT(eid, role) DO UPDATE SET dev=excluded.dev, obj=excluded.obj, by=excluded.by, at=excluded.at`)
        .run('zdmpctl.' + c.dev, 'damper', c.dev, object || null, req.user.name || '', iso());
      return res.json(view(req.user));
    }
    if (String(req.params.key).startsWith('ahu.')) {
      const c = ctlFor(req.params.key); if (!c) return res.status(404).json({ error: 'Unknown air handler control' });
      const object = String(b.object || '').trim().toUpperCase().replace(/\s+/g, ' ');
      if (object && !OBJ_RE.test(object)) return res.status(400).json({ error: 'Object looks like "AO 3" or "AV 12"' });
      if (object && c.kind === 'bin' && !/^(BO|BV)/.test(object)) return res.status(400).json({ error: 'An on/off control needs a BO or BV object' });
      if (object && c.kind !== 'bin' && !/^(AO|AV)/.test(object)) return res.status(400).json({ error: 'A value control needs an AO or AV object' });
      if (b.auto) db.prepare('DELETE FROM bas_map WHERE eid=? AND role=?').run('ahuctl.' + c.ahu, c.role);
      else db.prepare(`INSERT INTO bas_map (eid, role, dev, obj, by, at) VALUES (?,?,?,?,?,?)
        ON CONFLICT(eid, role) DO UPDATE SET dev=excluded.dev, obj=excluded.obj, by=excluded.by, at=excluded.at`)
        .run('ahuctl.' + c.ahu, c.role, c.ahu, object || null, req.user.name || '', iso());
      return res.json(view(req.user));
    }
    const c = BY[req.params.key]; if (!c) return res.status(404).json({ error: String(req.params.key).startsWith('zsp.') ? 'Zone setpoints use the Space setpoint point on the equipment sheet. Change it there.' : 'Unknown control' });
    const object = String(b.object || '').trim().toUpperCase().replace(/\s+/g, ' ');
    const device = parseInt(b.device, 10) || c.dev;
    if (object && !OBJ_RE.test(object)) return res.status(400).json({ error: 'Object looks like "AV 23" or "BO 3"' });
    if (c.kind === 'bin' && object && !/^(BO|BV)/.test(object)) return res.status(400).json({ error: 'An on/off control needs a BO or BV object' });
    if (c.kind !== 'bin' && object && !/^(AO|AV)/.test(object)) return res.status(400).json({ error: 'A value control needs an AO or AV object' });
    db.prepare(`INSERT INTO bas_ctl_map (key, device, object, updated_by, updated_at) VALUES (?,?,?,?,?)
                ON CONFLICT(key) DO UPDATE SET device=excluded.device, object=excluded.object, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
      .run(c.key, device, object, req.user.name, iso());
    db.prepare('DELETE FROM bas_ctl_values WHERE key=?').run(c.key);
    res.json(view(req.user));
  });

  app.post('/api/plant/controls/:key', auth, (req, res) => {
    if (!WRITE_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Your role can view controls but not change them' });
    const b = req.body || {};
    try {
      const r = request(req.params.key, { action: b.action, value: b.value, reason: b.reason, hours: b.hours }, req.user);
      if (r.c.zone && req.query.lite) return res.json({ ok: true, zone: view(req.user).zones.find(z => z.key === r.c.key) });
      if (req.query.brief) return res.json({ ok: true, id: r.id });
      res.json(view(req.user));
    } catch (e) { if (!e.status) throw e; res.status(e.status).json({ error: e.message }); }
  });
  app.get('/api/plant/commands/:id', auth, (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    expire(); const c = db.prepare('SELECT * FROM bas_commands WHERE id=?').get(req.params.id);
    c ? res.json(c) : res.status(404).json({ error: 'Not found' });
  });

  app.post('/api/plant/commands/:id/cancel', auth, (req, res) => {
    if (!WRITE_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Not allowed' });
    db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result=? WHERE id=? AND status='pending'`).run(iso(), 'Cancelled by ' + req.user.name, req.params.id);
    res.json(view(req.user));
  });

  /* ---- HVAC PC side (plant key, no login) ---- */
  app.post('/api/plant/gateway/commands', (req, res) => {
    if (!keyOk(req)) return res.status(401).json({ error: 'Bad or missing plant key' });
    const b = req.body || {};
    setS('gw_last_poll', iso()); setS('gw_allow', b.allow_writes ? '1' : '0'); if (b.version) setS('gw_version', String(b.version).slice(0, 30));
    // values it read since last time
    if (b.values && typeof b.values === 'object') {
      const up = db.prepare(`INSERT INTO bas_ctl_values (key, value, text, priority, ts) VALUES (?,?,?,?,?)
                             ON CONFLICT(key) DO UPDATE SET value=excluded.value, text=excluded.text, priority=excluded.priority, ts=excluded.ts`);
      for (const [k, v] of Object.entries(b.values)) if ((BY[k] || /^(pt|ahu|zsp|zdmp)\./.test(k)) && v && typeof v === 'object') up.run(k, v.value == null || isNaN(+v.value) ? null : +v.value, v.text ? String(v.text).slice(0, 60) : null, v.priority == null ? null : +v.priority, iso());
    }
    // Points being watched after a change also go to the point list and the trend.
    if (Array.isArray(b.reads)) require('./bas').directReads(b.reads.slice(0, 60));
    if (b.priorities) require('./points').savePriorities(b.priorities);
    // results of writes it did
    if (Array.isArray(b.results)) {
      const up = db.prepare(`UPDATE bas_commands SET status=?, result=?, readback=?, done_at=? WHERE id=? AND status='sent'`);
      for (const r of b.results.slice(0, 50)) up.run(r.ok ? 'done' : 'failed', String(r.message || (r.ok ? 'Written and read back' : 'Write failed')).slice(0, 300), r.readback == null || isNaN(+r.readback) ? null : +r.readback, iso(), parseInt(r.id, 10));
      const done = b.results.slice(0, 50).filter(r => r.ok && r.readback != null).map(r => { const c = db.prepare('SELECT device, object FROM bas_commands WHERE id=?').get(parseInt(r.id, 10)); return c && { device: c.device, object: c.object, value: r.readback }; }).filter(Boolean);
      if (done.length) require('./bas').directReads(done);
    }
    expire(); runHolds();
    let cmds = [];
    if (getS('enabled') === '1') {
      cmds = db.prepare(`SELECT id, key, device, object, action, value, priority FROM bas_commands c WHERE status='pending'
        AND NOT EXISTS (SELECT 1 FROM bas_commands p WHERE p.grp=c.grp AND p.id<c.id AND p.status IN ('pending','sent')) ORDER BY id LIMIT 10`).all();
      const mark = db.prepare(`UPDATE bas_commands SET status='sent', sent_at=? WHERE id=?`);
      for (const c of cmds) mark.run(iso(), c.id);
    }
    // For two hours after a change, read that point every minute.
    const follow = pointCapable() ? db.prepare(`SELECT DISTINCT device, object FROM bas_commands WHERE status='done' AND done_at > ? ORDER BY id DESC LIMIT 20`).all(iso(new Date(Date.now() - 2 * 3600e3))) : [];
    let inspect = [];
    if (pointCapable() && Date.now() - lastInspect > 55000) { lastInspect = Date.now(); inspect = require('./points').nextInspect(6); }
    const watch = CATALOG.map(c => Object.assign({ key: c.key }, mapped(c))).filter(m => m.object);
    const sched = require('./schededit').gateway(b, require('./setpoints').saveWeek);
    res.json({ ...sched, enabled: getS('enabled') === '1', commands: cmds.map(c => Object.assign({}, c, { key: wireKey(c) })), watch, follow, inspect,
      limits: Object.assign(Object.fromEntries(CATALOG.filter(c => c.kind !== 'bin').map(c => [c.key, [c.min, c.max]])),
        Object.fromEntries(cmds.filter(c => String(c.key).startsWith('zsp.')).map(c => [c.key, [ZONE_MIN, ZONE_MAX]])),
        Object.fromEntries(cmds.filter(c => String(c.key).startsWith('ahu.')).map(c => [c.key, AHU_LIMITS[String(c.key).split('.')[2]]]).filter(x => x[1])),
        Object.fromEntries(cmds.filter(c => String(c.key).startsWith('zdmp.')).map(c => [c.key, [0, 100]])),
        Object.fromEntries(cmds.filter(c => String(c.key).startsWith('usp.')).map(c => { const k = ctlFor(c.key); return [wireKey(c), k && k.kind !== 'bin' ? [k.min, k.max] : null]; }).filter(x => x[1])),
        Object.fromEntries(cmds.filter(c => String(c.key).startsWith('pt.')).map(c => { const k = ctlFor(c.key); return [c.key, k && k.kind !== 'bin' ? [k.min, k.max] : null]; }).filter(x => x[1]))) });
  });
}

let lastInspect = 0;
/* For the air handler point check: is remote control able to reach the
   dampers right now, and how did the last damper commands end. */
function gatewayStatus() {
  const gw = getS('gw_last_poll'), age = gw ? (Date.now() - Date.parse(gw)) / 60000 : null, ver = getS('gw_version') || '';
  const recent = db.prepare(`SELECT key, action, value, status, result, created_at, done_at FROM bas_commands WHERE key LIKE 'ahu.%' OR key LIKE 'zdmp.%' ORDER BY id DESC LIMIT 12`).all();
  return { enabled: getS('enabled') === '1', last_poll: gw, online: age != null && age < 3, writes_allowed: getS('gw_allow') === '1', version: ver,
    point_capable: pointCapable(), ahu_capable: /^ctl-2026-12-0[3-9]|^ctl-2026-12-[1-3]\d|^ctl-202[7-9]/.test(ver), recent };
}
module.exports = { getS, setS, newGroup, cancelUnit, request, ctlFor, currentOf, aliases, mapped, runHolds, mount, CATALOG, zoneControls, ahuControls, AHU_CTL, zoneDampers, gatewayStatus };
