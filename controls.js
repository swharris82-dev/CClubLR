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

db.exec(`
CREATE TABLE IF NOT EXISTS bas_ctl_map (key TEXT PRIMARY KEY, device INTEGER, object TEXT, updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS bas_ctl_values (key TEXT PRIMARY KEY, value REAL, text TEXT, priority INTEGER, ts TEXT);
CREATE TABLE IF NOT EXISTS bas_commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT, device INTEGER, object TEXT,
  action TEXT, value REAL, prev REAL, priority INTEGER, reason TEXT,
  requested_by TEXT, requested_by_id INTEGER, status TEXT DEFAULT 'pending',
  result TEXT, readback REAL, created_at TEXT, sent_at TEXT, done_at TEXT);
CREATE TABLE IF NOT EXISTS bas_ctl_state (k TEXT PRIMARY KEY, v TEXT);
`);
// Chilled water sequences: steps share a seq id; a step is not sent before not_before.
for (const col of ['seq TEXT', 'not_before TEXT', 'seq_label TEXT']) {
  try { db.exec('ALTER TABLE bas_commands ADD COLUMN ' + col); } catch (e) { /* already there */ }
}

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
  { key: 'chw_sys_disable', group: 'CHW system program', label: 'Disable CHW system', kind: 'flag', dev: 120, obj: '', find: /disable.*(chw|chill).*(sys|system|plant)|(chw|chill).*(sys|system).*disable/i,
    help: 'The "Disable CHW system" checkbox on the Compass Chilled Water System Setup page. On stops the whole chilled water program (chiller, pumps, tower).' },
  { key: 'chw_continuous', group: 'CHW system program', label: 'Run mechanical cooling continuously', kind: 'flag', dev: 120, obj: '', find: /(mech(anical)?\s*cool|chiller).*continu|continu.*(mech|cool|chiller)/i,
    help: 'On: the chiller runs whenever the CHW system is enabled. Off: it runs only when AHU polling calls for it (set Off on 11/10).' },
  { key: 'chiller_manual', group: 'CHW system program', label: 'Manual Run Chiller', kind: 'flag', dev: 120, obj: '', find: /manual\s*run.*chill|chill.*manual\s*run/i,
    help: 'The BAS program starts the chiller with its own sequence: pumps first, flow proof, then the chiller. Safest way to run it by hand.' },
  { key: 'phx_disable', group: 'CHW system program', label: 'Disable PHX-1', kind: 'flag', dev: 120, obj: '', find: /disable.*(phx|hx|heat\s*ex|plate)|(phx|heat\s*ex).*disable/i,
    help: 'On keeps the plant out of free cooling. Off lets the BAS change over to PHX-1 when the wet bulb is below the enable setpoint.' },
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
        sp: pv && pv.value != null ? pv.value : null, space: ps && ps.value != null ? ps.value : null, ts: pv ? pv.ts : null,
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
        current: pv && pv.value != null ? { value: pv.value, ts: pv.ts, src: 'bas' } : null, space: sp && sp.value != null ? sp.value : null,
        help: (/slave/i.test(e.name) ? 'Slave zone: normally follows its master. ' : '') + '0% sends all cold deck air, 100% all hot deck air. Holds at priority 8; Auto gives it back to the zone controller.' };
    });
  } catch (e) { return []; }
}
function ctlFor(key) {
  if (BY[key]) return BY[key];
  if (String(key).startsWith('zsp.')) return zoneControls().find(z => z.key === key) || null;
  if (String(key).startsWith('ahu.')) return ahuControls().find(z => z.key === key) || null;
  if (String(key).startsWith('zdmp.')) return zoneDampers().find(z => z.key === key) || null;
  return null;
}
const OBJ_RE = /^(AI|AO|AV|BI|BO|BV|MSV|MSO) \d{1,7}$/;
const WRITE_ROLES = ['admin', 'manager', 'tech'];
const MAP_ROLES = ['admin', 'manager'];

function mapped(c) {
  if (c.zone || c.ahu || c.zdmp) return { device: c.dev, object: c.obj };
  const m = db.prepare('SELECT * FROM bas_ctl_map WHERE key=?').get(c.key);
  return { device: m && m.device ? m.device : c.dev, object: m ? (m.object || '') : c.obj };
}
function priorityFor(c, obj) {
  // Commandable outputs get the manual operator priority. AV setpoints are
  // written straight to present value, which is how Compass changes them.
  if (c.kind === 'flag') return null; // program checkbox: present value, like Compass
  if (/^(AO|BO|BV|MSO)\b/.test(obj) && c.kind !== 'sp') return 8;
  if ((c.ahu || c.zdmp) && /^AV\b/.test(obj) && c.kind === 'ao') return 8; // commandable AV used as an override
  return null;
}
function expire() {
  db.prepare(`UPDATE bas_commands SET status='expired', done_at=?, result='The HVAC PC did not pick it up within 10 minutes. Nothing was written.'
              WHERE status='pending' AND COALESCE(not_before, created_at) < ?`).run(iso(), iso(new Date(Date.now() - 10 * 60000)));
  cancelBrokenSeqs();
  db.prepare(`UPDATE bas_commands SET status='failed', done_at=?, result='Sent to the HVAC PC but no result came back.'
              WHERE status='sent' AND sent_at < ?`).run(iso(), iso(new Date(Date.now() - 5 * 60000)));
}
function plantVal(key) {
  if (!key) return null;
  const r = db.prepare('SELECT value, ts FROM plant_readings WHERE key=? ORDER BY ts DESC LIMIT 1').get(key);
  return r ? r : null;
}
function view(user) {
  expire();
  const gw = getS('gw_last_poll');
  const gwAge = gw ? (Date.now() - Date.parse(gw)) / 60000 : null;
  const list = CATALOG.map(c => {
    const m = mapped(c);
    const cv = db.prepare('SELECT * FROM bas_ctl_values WHERE key=?').get(c.key);
    const pv = plantVal(c.read);
    const last = db.prepare('SELECT * FROM bas_commands WHERE key=? ORDER BY id DESC LIMIT 1').get(c.key);
    let suggest = null;
    if (c.find && !m.object) try {
      bas = bas || require('./bas');
      const hit = (bas.pointsByDev()[c.dev] || []).find(p => /^BV /.test(p.obj) && c.find.test(p.name || ''));
      if (hit) suggest = { object: hit.obj, name: hit.name, value: hit.value };
    } catch (e) { /* scanner data not available */ }
    return Object.assign({}, c, { dev: undefined, obj: undefined, find: undefined, suggest, device: m.device, object: m.object, mapped: !!m.object,
      priority: m.object ? priorityFor(c, m.object) : null,
      current: cv ? { value: cv.value, text: cv.text, priority: cv.priority, ts: cv.ts, src: 'bas' } : pv ? { value: pv.value, ts: pv.ts, src: 'plant' } : null,
      last: last || null });
  });
  return {
    enabled: getS('enabled') === '1', enabled_by: getS('enabled_by'), enabled_at: getS('enabled_at'),
    gateway: { last_poll: gw, online: gwAge != null && gwAge < 3, writes_allowed: getS('gw_allow') === '1', version: getS('gw_version') },
    can_write: WRITE_ROLES.includes(user.role), can_map: MAP_ROLES.includes(user.role),
    controls: list,
    chw: chwView(),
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
    log: db.prepare('SELECT * FROM bas_commands ORDER BY id DESC LIMIT 40').all()
  };
}

/* ---------- Chilled water system control ----------
   Plant-level actions built from the controls above. Each one is a short
   sequence of commands sharing a seq id. Steps wait for their not_before time
   (so pumps prove flow before the chiller is enabled), and if any step fails,
   the steps after it are cancelled instead of being written blind.
   Preferred path: the BAS program's own checkboxes (Manual Run Chiller,
   Disable PHX-1, Disable CHW system), which keep every interlock in the BAS.
   Fallback when those aren't mapped yet: priority 8 holds on the outputs. */
const CHW_KEYS = ['chw_sys_disable', 'chw_continuous', 'chiller_manual', 'phx_disable', 'chiller_en', 'chw_pump', 'cw_pump', 'tower_fan_en', 'phx_cond_vlv', 'phx_chw_vlv'];
const PROOF_SEC = 90;     // pumps run this long before the chiller is enabled
const COAST_SEC = 180;    // York coastdown before pumps go back to the BAS
function cancelBrokenSeqs() {
  const bad = db.prepare(`SELECT DISTINCT seq FROM bas_commands WHERE seq IS NOT NULL AND status IN ('failed','expired')
                          AND seq IN (SELECT seq FROM bas_commands WHERE status='pending' AND seq IS NOT NULL)`).all();
  for (const r of bad) db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result='An earlier step in this sequence failed, so this step was not sent.' WHERE seq=? AND status='pending'`).run(iso(), r.seq);
}
function cancelSeqsTouching(keys, why) {
  const q = db.prepare(`SELECT DISTINCT seq FROM bas_commands WHERE status='pending' AND seq IS NOT NULL AND key IN (${keys.map(() => '?').join(',')})`).all(...keys);
  for (const r of q) db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result=? WHERE seq=? AND status='pending'`).run(iso(), String(why).slice(0, 300), r.seq);
}
function cur(key) {
  const c = BY[key]; if (!c) return null;
  const cv = db.prepare('SELECT value FROM bas_ctl_values WHERE key=?').get(key);
  if (cv && cv.value != null) return cv.value;
  const pv = plantVal(c.read); return pv ? pv.value : null;
}
function held(key) { // an app hold that is still in place on an output
  const l = db.prepare(`SELECT action, status FROM bas_commands WHERE key=? AND status IN ('done','pending','sent') ORDER BY id DESC LIMIT 1`).get(key);
  return !!(l && l.action === 'write');
}
const isMapped = k => BY[k] && !!mapped(BY[k]).object;
function plantNow() {
  const r = k => { const v = plantVal(k); return v && Date.now() - Date.parse(v.ts) < 15 * 60000 ? v.value : null; };
  const fla = r('fla_pct'), gpm = r('chw_gpm');
  return { run: r('comp_running') === 1 || (fla != null && fla > 10), fla, chws: r('chws'), chwr: r('chwr'), lchw: r('lchwt'), gpm, ecwt: r('ecwt'),
    oa_wb: r('oa_wb'), oa_db: r('oa_db'), phx: r('phx_on') === 1, chwp: r('chw_pump') != null ? r('chw_pump') >= 1 : gpm != null ? gpm > 100 : null,
    cwp: r('cw_pump'), sp: r('chw_sp'), fault: (() => { const f = db.prepare(`SELECT text FROM plant_readings WHERE key='fault_text' ORDER BY ts DESC LIMIT 1`).get(); return f && f.text ? f.text : ''; })() };
}
/* step: [key, 'on'|'off'|'auto', delaySec] */
const SEQS = {
  manual_run: { label: 'Manual run chiller', steps: () => isMapped('chiller_manual')
      ? [...(cur('chw_sys_disable') === 1 && isMapped('chw_sys_disable') ? [['chw_sys_disable', 'off', 0]] : []), ['chiller_manual', 'on', 0]]
      : SEQS.direct_start.steps(),
    how: () => isMapped('chiller_manual') ? 'program' : 'direct' },
  direct_start: { label: 'Direct start chiller (hold outputs)', steps: () => [['chw_pump', 'on', 0], ['cw_pump', 'on', 0], ['tower_fan_en', 'auto', 0], ['chiller_en', 'on', PROOF_SEC]], how: () => 'direct' },
  chiller_auto: { label: 'Chiller back to Auto', steps: () => [
      ...(isMapped('chiller_manual') && cur('chiller_manual') !== 0 ? [['chiller_manual', 'off', 0]] : []),
      ['chiller_en', 'auto', 0],
      ...(held('chw_pump') ? [['chw_pump', 'auto', COAST_SEC]] : []), ...(held('cw_pump') ? [['cw_pump', 'auto', COAST_SEC]] : [])], how: () => 'mixed' },
  chiller_off: { label: 'Hold chiller off', steps: () => [
      ...(isMapped('chiller_manual') && cur('chiller_manual') !== 0 ? [['chiller_manual', 'off', 0]] : []), ['chiller_en', 'off', 0],
      ...(held('chw_pump') ? [['chw_pump', 'auto', COAST_SEC]] : []), ...(held('cw_pump') ? [['cw_pump', 'auto', COAST_SEC]] : [])], how: () => 'direct' },
  continuous_on: { label: 'Run mechanical cooling continuously', steps: () => [['chw_continuous', 'on', 0]], how: () => 'program', needs: ['chw_continuous'] },
  continuous_off: { label: 'Chiller on AHU demand (polling)', steps: () => [['chw_continuous', 'off', 0]], how: () => 'program', needs: ['chw_continuous'] },
  phx_disable: { label: 'Disable PHX-1 free cooling', steps: () => isMapped('phx_disable') ? [['phx_disable', 'on', 0]] : [['phx_cond_vlv', 'off', 0], ['phx_chw_vlv', 'off', 0]],
    how: () => isMapped('phx_disable') ? 'program' : 'direct' },
  phx_enable: { label: 'Enable PHX-1 free cooling (BAS decides)', steps: () => [
      ...(isMapped('phx_disable') ? [['phx_disable', 'off', 0]] : []), ...(held('phx_cond_vlv') ? [['phx_cond_vlv', 'auto', 0]] : []), ...(held('phx_chw_vlv') ? [['phx_chw_vlv', 'auto', 0]] : [])],
    how: () => isMapped('phx_disable') ? 'program' : 'direct' },
  phx_force: { label: 'Force PHX-1 free cooling on', steps: () => [['chw_pump', 'on', 0], ['phx_chw_vlv', 'on', 30], ['phx_cond_vlv', 'on', 30], ['cw_pump', 'on', 30]], how: () => 'direct' },
  chw_disable: { label: 'Disable CHW system', steps: () => [['chw_sys_disable', 'on', 0]], how: () => 'program', needs: ['chw_sys_disable'] },
  chw_enable: { label: 'Enable CHW system', steps: () => [['chw_sys_disable', 'off', 0]], how: () => 'program', needs: ['chw_sys_disable'] },
  release_all: { label: 'Release every CHW hold to the BAS', steps: () => {
      const out = [];
      if (isMapped('chiller_manual') && cur('chiller_manual') !== 0) out.push(['chiller_manual', 'off', 0]);
      for (const k of ['chiller_en', 'tower_fan_en', 'phx_cond_vlv', 'phx_chw_vlv']) if (held(k)) out.push([k, 'auto', 0]);
      for (const k of ['chw_pump', 'cw_pump']) if (held(k)) out.push([k, 'auto', out.some(s => s[0] === 'chiller_en') ? COAST_SEC : 0]);
      return out; }, how: () => 'mixed' }
};
function seqBlock(name, P) {
  if (name === 'phx_force') {
    if (P.run) return 'The chiller is running. Hold it off or let it stop before forcing free cooling, or the evaporator loses flow (the 11/7 trip).';
    if (P.oa_wb != null && P.oa_wb > 56) return `Outside wet bulb is ${P.oa_wb.toFixed(1)}°F. The tower can't make water cold enough for free cooling.`;
  }
  if (name === 'direct_start' || (name === 'manual_run' && !isMapped('chiller_manual'))) {
    if (P.phx) return 'PHX-1 is in free cooling. Disable PHX-1 first so the chiller and the heat exchanger don\'t fight over the flow.';
  }
  return '';
}
function seqWarn(name, P) {
  const w = [], sp = P.sp != null && P.sp > 30 ? P.sp : 44;
  const starting = ['manual_run', 'direct_start', 'continuous_on'].includes(name);
  if (starting) {
    if (P.chws != null && P.chws < sp + 2) w.push(`Chilled water is already ${P.chws.toFixed(1)}°F (setpoint about ${sp}°F). With little load the York may trip on low leaving temperature and short cycle.`);
    if (P.ecwt != null && P.ecwt < 55) w.push(`Condenser water is ${P.ecwt.toFixed(1)}°F. Under about 55°F the York can trip on low evaporator pressure.`);
    if (P.fault) w.push('The chiller panel shows a fault: ' + P.fault + '. A safety lockout has to be reset at the OptiView.');
    const starts = db.prepare(`SELECT value FROM plant_readings WHERE key='comp_running' AND ts >= ? ORDER BY ts`).all(iso(new Date(Date.now() - 3600e3)));
    let n = 0; for (let i = 1; i < starts.length; i++) if (starts[i - 1].value !== 1 && starts[i].value === 1) n++;
    if (n >= 2) w.push(`${n} starts in the last hour already. Each start loads the motor and starter.`);
  }
  if (name === 'direct_start' || (name === 'manual_run' && !isMapped('chiller_manual')))
    w.push(`Direct start: the app holds the CHW and condenser pumps on, then enables the chiller ${PROOF_SEC} seconds later. The BAS program's polling and alarms no longer control these outputs until you use Chiller back to Auto.`);
  if (name === 'chiller_off' || name === 'chw_disable') w.push('The building loses chilled water. Front of house warms in 30 to 60 minutes on a warm day.');
  if (name === 'chw_disable') w.push('The water-cooled walk-in needs the condenser pump. Check the walk-in temperature, or hold the condenser pump on.');
  if (name === 'phx_force') w.push('Force is for testing PHX-1 (the 11/16 flow checks). On 11/13 and 11/14 PHX-1 ran with no chilled water flow. Watch CHW supply; if it climbs above 50°F, release.', 'Free cooling stays forced until you use Enable PHX-1 or Release every hold.');
  if (name === 'phx_enable' && P.oa_wb != null && P.oa_wb < 52) w.push(`Wet bulb is ${P.oa_wb.toFixed(1)}°F, below the 52°F start, so the BAS will likely change over to PHX-1 now.`);
  if (name === 'phx_disable' && !isMapped('phx_disable')) w.push('Disable PHX-1 isn\'t mapped yet, so the app holds both PHX-1 changeover valves off at priority 8 instead.');
  return w;
}
function chwView() {
  const P = plantNow();
  const flags = Object.fromEntries(['chw_sys_disable', 'chw_continuous', 'chiller_manual', 'phx_disable'].map(k => [k, { mapped: isMapped(k), value: cur(k) }]));
  const holds = ['chiller_en', 'chw_pump', 'cw_pump', 'tower_fan_en', 'phx_cond_vlv', 'phx_chw_vlv'].filter(held);
  let mode = 'auto';
  if (flags.chw_sys_disable.value === 1) mode = 'disabled';
  else if (holds.includes('chiller_en') && cur('chiller_en') === 0) mode = 'held_off';
  else if (flags.chiller_manual.value === 1 || (holds.includes('chiller_en') && cur('chiller_en') === 1)) mode = 'manual';
  else if (flags.chw_continuous.value === 1) mode = 'continuous';
  const phx = flags.phx_disable.value === 1 || (holds.includes('phx_cond_vlv') && cur('phx_cond_vlv') === 0) ? 'disabled'
    : (holds.includes('phx_chw_vlv') && cur('phx_chw_vlv') === 1) ? 'forced' : 'auto';
  const seqs = db.prepare(`SELECT seq, seq_label, requested_by, MIN(created_at) created_at,
      SUM(status IN ('pending','sent')) open, SUM(status='done') done, SUM(status IN ('failed','expired')) bad, COUNT(*) n
      FROM bas_commands WHERE seq IS NOT NULL GROUP BY seq ORDER BY MIN(id) DESC LIMIT 6`).all()
    .map(r => Object.assign(r, { steps: db.prepare(`SELECT id, key, action, value, status, result, not_before, done_at FROM bas_commands WHERE seq=? ORDER BY id`).all(r.seq) }));
  const actions = Object.fromEntries(Object.entries(SEQS).map(([k, d]) => {
    const steps = d.steps(), miss = (d.needs || []).concat(steps.map(s => s[0])).filter(x => !isMapped(x));
    return [k, { label: d.label, how: d.how(), steps: steps.map(([key, act, sec]) => ({ key, act, sec, label: BY[key].label })),
      ready: !miss.length && steps.length > 0, missing: [...new Set(miss)].map(x => BY[x].label), block: seqBlock(k, P), warn: seqWarn(k, P),
      nothing: !steps.length && !miss.length }];
  }));
  return { plant: P, flags, holds, mode, phx, seqs, actions, proof_sec: PROOF_SEC, coast_sec: COAST_SEC };
}

function mount(app, auth, keyOk) {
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
    if (c.kind === 'flag' && object && !/^BV/.test(object)) return res.status(400).json({ error: 'Program checkboxes are BV objects, like "BV 12"' });
    if (c.kind === 'bin' && object && !/^(BO|BV)/.test(object)) return res.status(400).json({ error: 'An on/off control needs a BO or BV object' });
    if (c.kind !== 'bin' && c.kind !== 'flag' && object && !/^(AO|AV)/.test(object)) return res.status(400).json({ error: 'A value control needs an AO or AV object' });
    db.prepare(`INSERT INTO bas_ctl_map (key, device, object, updated_by, updated_at) VALUES (?,?,?,?,?)
                ON CONFLICT(key) DO UPDATE SET device=excluded.device, object=excluded.object, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
      .run(c.key, device, object, req.user.name, iso());
    db.prepare('DELETE FROM bas_ctl_values WHERE key=?').run(c.key);
    res.json(view(req.user));
  });

  app.post('/api/plant/controls/:key', auth, (req, res) => {
    if (!WRITE_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Your role can view controls but not change them' });
    if (getS('enabled') !== '1') return res.status(400).json({ error: 'Remote control is off. An admin or manager can turn it on at the top of this screen.' });
    const c = ctlFor(req.params.key); if (!c) return res.status(404).json({ error: 'Unknown control' });
    const m = mapped(c);
    if (!m.object) return res.status(400).json({ error: c.zone ? 'No writable space setpoint is mapped for this zone yet. Set it on the equipment sheet.' : 'This control is not tied to a BAS point yet. Enter the object from Compass first.' });
    const b = req.body || {};
    const reason = String(b.reason || '').trim().slice(0, 300);
    if (reason.length < 3) return res.status(400).json({ error: 'Say why, so the log makes sense later' });
    let action = b.action === 'release' ? 'release' : 'write', value = null;
    if (action === 'write') {
      value = Number(b.value);
      if (c.kind === 'bin' || c.kind === 'flag') { if (value !== 0 && value !== 1) return res.status(400).json({ error: 'On or off only' }); }
      else {
        if (!isFinite(value)) return res.status(400).json({ error: 'Enter a number' });
        if (value < c.min || value > c.max) return res.status(400).json({ error: `Allowed range is ${c.min} to ${c.max} ${c.units || ''}`.trim() });
        value = Math.round(value / c.step) * c.step;
      }
    } else if (c.kind === 'sp' || c.kind === 'flag') return res.status(400).json({ error: c.kind === 'flag' ? 'Program checkboxes are turned on or off, not released.' : 'Setpoints are changed, not released. Enter the value you want.' });
    // rate limit: 20 commands per person per hour
    const n = db.prepare(`SELECT COUNT(DISTINCT COALESCE(seq, 'c' || id)) n FROM bas_commands WHERE requested_by_id=? AND created_at>?`).get(req.user.id, iso(new Date(Date.now() - 3600e3))).n;
    if (n >= 20) return res.status(429).json({ error: 'Too many changes in the last hour. Wait a bit or make the change in Compass.' });
    db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result='Replaced by a newer change' WHERE key=? AND status='pending'`).run(iso(), c.key);
    if (BY[c.key] && CHW_KEYS.includes(c.key)) cancelSeqsTouching([c.key], 'Replaced by a change to ' + c.label);
    const cv = db.prepare('SELECT value FROM bas_ctl_values WHERE key=?').get(c.key);
    const pv = plantVal(c.read);
    const prev = c.zone ? c.sp : (c.ahu || c.zdmp) ? (c.current ? c.current.value : null) : cv ? cv.value : pv ? pv.value : null;
    db.prepare(`INSERT INTO bas_commands (key, device, object, action, value, prev, priority, reason, requested_by, requested_by_id, status, created_at)
                VALUES (?,?,?,?,?,?,?,?,?,?, 'pending', ?)`)
      .run(c.key, m.device, m.object, action, value, prev, priorityFor(c, m.object), reason, req.user.name, req.user.id, iso());
    res.json(c.zone && req.query.lite ? { ok: true, zone: view(req.user).zones.find(z => z.key === c.key) } : view(req.user));
  });


  app.post('/api/plant/chw/:action', auth, (req, res) => {
    if (!WRITE_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Your role can view controls but not change them' });
    if (getS('enabled') !== '1') return res.status(400).json({ error: 'Remote control is off. An admin or manager can turn it on at the top of this screen.' });
    const name = req.params.action, d = SEQS[name]; if (!d) return res.status(404).json({ error: 'Unknown chilled water action' });
    const reason = String((req.body || {}).reason || '').trim().slice(0, 300);
    if (reason.length < 3) return res.status(400).json({ error: 'Say why, so the log makes sense later' });
    const v = chwView(), a = v.actions[name];
    if (a.missing.length) return res.status(400).json({ error: 'Map these BAS points first: ' + a.missing.join(', ') });
    if (a.nothing) return res.status(400).json({ error: 'Nothing to change: the BAS is already in control.' });
    if (a.block && !(req.body || {}).override_block) return res.status(400).json({ error: a.block });
    const n = db.prepare(`SELECT COUNT(DISTINCT COALESCE(seq, 'c' || id)) n FROM bas_commands WHERE requested_by_id=? AND created_at>?`).get(req.user.id, iso(new Date(Date.now() - 3600e3))).n;
    if (n >= 20) return res.status(429).json({ error: 'Too many changes in the last hour. Wait a bit or make the change in Compass.' });
    const steps = d.steps(), keys = steps.map(s => s[0]);
    cancelSeqsTouching(CHW_KEYS, 'Replaced by ' + d.label);
    db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result=? WHERE status='pending' AND key IN (${keys.map(() => '?').join(',')})`).run(iso(), 'Replaced by ' + d.label, ...keys);
    const seq = 'chw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6), t0 = Date.now();
    const ins = db.prepare(`INSERT INTO bas_commands (key, device, object, action, value, prev, priority, reason, requested_by, requested_by_id, status, created_at, seq, seq_label, not_before)
                            VALUES (?,?,?,?,?,?,?,?,?,?, 'pending', ?, ?, ?, ?)`);
    db.transaction(() => {
      for (const [key, act, sec] of steps) {
        const c = BY[key], m = mapped(c);
        ins.run(key, m.device, m.object, act === 'auto' ? 'release' : 'write', act === 'auto' ? null : act === 'on' ? 1 : 0, cur(key),
          priorityFor(c, m.object), `${d.label}: ${reason}`, req.user.name, req.user.id, iso(), seq, d.label, sec ? iso(new Date(t0 + sec * 1000)) : null);
      }
    })();
    res.json(view(req.user));
  });

  app.post('/api/plant/chw/seq/:seq/cancel', auth, (req, res) => {
    if (!WRITE_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Not allowed' });
    db.prepare(`UPDATE bas_commands SET status='cancelled', done_at=?, result=? WHERE seq=? AND status='pending'`).run(iso(), 'Sequence stopped by ' + req.user.name, req.params.seq);
    res.json(view(req.user));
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
      for (const [k, v] of Object.entries(b.values)) if (BY[k] && v && typeof v === 'object') up.run(k, v.value == null || isNaN(+v.value) ? null : +v.value, v.text ? String(v.text).slice(0, 60) : null, v.priority == null ? null : +v.priority, iso());
    }
    // results of writes it did
    if (Array.isArray(b.results)) {
      const up = db.prepare(`UPDATE bas_commands SET status=?, result=?, readback=?, done_at=? WHERE id=? AND status='sent'`);
      for (const r of b.results.slice(0, 50)) up.run(r.ok ? 'done' : 'failed', String(r.message || (r.ok ? 'Written and read back' : 'Write failed')).slice(0, 300), r.readback == null || isNaN(+r.readback) ? null : +r.readback, iso(), parseInt(r.id, 10));
      cancelBrokenSeqs();
    }
    expire();
    let cmds = [];
    if (getS('enabled') === '1') {
      cmds = db.prepare(`SELECT id, key, device, object, action, value, priority FROM bas_commands
                         WHERE status='pending' AND (not_before IS NULL OR not_before <= ?) ORDER BY COALESCE(not_before, created_at), id LIMIT 10`).all(iso());
      const mark = db.prepare(`UPDATE bas_commands SET status='sent', sent_at=? WHERE id=?`);
      for (const c of cmds) mark.run(iso(), c.id);
    }
    const watch = CATALOG.map(c => Object.assign({ key: c.key }, mapped(c))).filter(m => m.object);
    res.json({ enabled: getS('enabled') === '1', commands: cmds, watch,
      limits: Object.assign(Object.fromEntries(CATALOG.filter(c => c.kind !== 'bin').map(c => [c.key, c.kind === 'flag' ? [0, 1] : [c.min, c.max]])),
        Object.fromEntries(cmds.filter(c => String(c.key).startsWith('zsp.')).map(c => [c.key, [ZONE_MIN, ZONE_MAX]])),
        Object.fromEntries(cmds.filter(c => String(c.key).startsWith('ahu.')).map(c => [c.key, AHU_LIMITS[String(c.key).split('.')[2]]]).filter(x => x[1])),
        Object.fromEntries(cmds.filter(c => String(c.key).startsWith('zdmp.')).map(c => [c.key, [0, 100]]))) });
  });
}

/* For the air handler point check: is remote control able to reach the
   dampers right now, and how did the last damper commands end. */
function gatewayStatus() {
  const gw = getS('gw_last_poll'), age = gw ? (Date.now() - Date.parse(gw)) / 60000 : null, ver = getS('gw_version') || '';
  const recent = db.prepare(`SELECT key, action, value, status, result, created_at, done_at FROM bas_commands WHERE key LIKE 'ahu.%' OR key LIKE 'zdmp.%' ORDER BY id DESC LIMIT 12`).all();
  return { enabled: getS('enabled') === '1', last_poll: gw, online: age != null && age < 3, writes_allowed: getS('gw_allow') === '1', version: ver,
    ahu_capable: /^ctl-2026-12-0[3-9]|^ctl-2026-12-[1-3]\d|^ctl-202[7-9]/.test(ver), recent };
}
module.exports = { mount, chwView, SEQS, CATALOG, zoneControls, ahuControls, AHU_CTL, zoneDampers, gatewayStatus };
