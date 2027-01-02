/*
 * Heating and cooling setpoints, occupied and unoccupied, for every fan coil,
 * zone and air handler, and who is occupied right now (1/2027).
 *
 * One view per unit, the same shape everywhere, so a fan coil, a zone and an
 * air handler with its own room all use one set of controls:
 *   occupied     an occupied setpoint with a heating and a cooling offset
 *                (Alerton), or two plain setpoints, or one setpoint
 *   unoccupied   two plain setpoints
 *   occupancy    the controller's status, its command (Occupied, Unoccupied or
 *                follow the schedule) and its after-hours timer
 *
 * Points are found by name, and a manager can pick any of them by hand
 * (bas_map, the same table the equipment sheets use). A unit with no writable
 * point says so. Nothing here writes to the BAS: every change goes through
 * controls.request(), with its role check, limits, log and HVAC PC program.
 *
 * Changes that take more than one write travel as a group, in an order that
 * keeps heating below cooling, and the rest stops if one fails.
 */
const { db } = require('./db');
const PLAN = require('./public/setplan');

db.exec(`CREATE TABLE IF NOT EXISTS bas_sched_read (
  id TEXT PRIMARY KEY, dev INTEGER, obj TEXT, name TEXT, descr TEXT, week TEXT, exceptions INTEGER DEFAULT 0, value REAL, refs TEXT, ts TEXT);
CREATE TABLE IF NOT EXISTS bas_sched_units (
  sched TEXT NOT NULL, eid TEXT NOT NULL, by TEXT, at TEXT, PRIMARY KEY (sched, eid));`);

const ED = require('./schededit'); // changing the hours, off until it is tested
const L = PLAN.LIM;
const HT = '(htg|heat(ing)?)', CL = '(clg|cool(ing)?)', UN = '(unocc(upied)?|un-occ\\w*|unoc|night|setback|nsb)', SPW = '(set\\s*-?\\s*point|stpt|\\bsp\\b|setpt)';
const JUNK = /limit|alarm|attained|bias|differential|dehum|humid|valve|vlv|signal|demand|request|enable|status|mode|output|\bcmd\b|command|offset|supply|discharge|\bsat\b|\bsa\b|\bda\b|deck|water|max|min|delay|timer/i;
const CALC = /active|actual|current|eff(ective)?|present|working|in use|calc/i;
/* What each role is, where the name match comes from, and its limits. */
const ROLE = {
  sp: { map: 'space_sp', label: 'Occupied setpoint', kind: 'sp', lim: L.sp, types: ['AV'] },
  ho: { map: 'htg_off', label: 'Heating offset', kind: 'sp', lim: L.off, types: ['AV'], re: new RegExp(`^\\s*(occ(upied)?\\s*)?${HT}\\s*(${SPW}\\s*)?offset\\s*$|^\\s*offset\\s*${HT}`, 'i'), range: [0, 10] },
  co: { map: 'clg_off', label: 'Cooling offset', kind: 'sp', lim: L.off, types: ['AV'], re: new RegExp(`^\\s*(occ(upied)?\\s*)?${CL}\\s*(${SPW}\\s*)?offset\\s*$|^\\s*offset\\s*${CL}`, 'i'), range: [0, 10] },
  dh: { map: 'occ_htg_sp', label: 'Occupied heating setpoint', kind: 'sp', lim: L.heat, types: ['AV'], re: new RegExp(`^\\s*(occ(upied)?\\s*)?${HT}\\s*${SPW}\\s*$|^\\s*occ(upied)?\\s*${SPW}\\s*${HT}\\s*$`, 'i'), not: CALC, range: [50, 85] },
  dc: { map: 'occ_clg_sp', label: 'Occupied cooling setpoint', kind: 'sp', lim: L.cool, types: ['AV'], re: new RegExp(`^\\s*(occ(upied)?\\s*)?${CL}\\s*${SPW}\\s*$|^\\s*occ(upied)?\\s*${SPW}\\s*${CL}\\s*$`, 'i'), not: CALC, range: [55, 95] },
  uh: { map: 'unocc_htg_sp', label: 'Unoccupied heating setpoint', kind: 'sp', lim: L.uheat, types: ['AV'], re: new RegExp(`${UN}.*${HT}|${HT}.*${UN}`, 'i'), not: JUNK, range: [40, 95] },
  uc: { map: 'unocc_clg_sp', label: 'Unoccupied cooling setpoint', kind: 'sp', lim: L.ucool, types: ['AV'], re: new RegExp(`${UN}.*${CL}|${CL}.*${UN}`, 'i'), not: JUNK, range: [50, 100] },
  cmd: { map: 'occ_cmd', label: 'Occupied or unoccupied', kind: 'bin', types: ['BV', 'BO'], re: /^\s*command\s*mode\s*$|\bocc(upied|upancy)?\s*(mode\s*)?(cmd|command)\b|\b(cmd|command)\s*occ/i, not: /timer|time\b|delay|setpoint|stpt|unocc/i },
  force: { map: 'occ_force', label: 'Force occupied', kind: 'bin', types: ['BV', 'BO'], re: /force\w*\s*occ|occ(upied)?\s*(force|override)\b/i, not: /timer|time\b|limit|sensor|button|enable|unocc|hours/i },
  timer: { map: 'occ_timer', label: 'After-hours timer', kind: 'sp', lim: L.timer, units: 'hours', types: ['AV'], re: /after\s*-?\s*hours?\s*(override\s*)?(timer|time|remaining)/i, not: /limit|max|min\b|enable|delay/i, range: [0, 24] }
};
const WATCH = { // read only
  occ: { map: 'occ', types: ['BV', 'BI', 'MSV'] },
  lo: { map: 'sp_lo', types: ['AV'], re: new RegExp(`(occ(upied)?|space|zone)\\s*${SPW}.*\\b(lo|low|min)\\b`, 'i'), range: [50, 80] },
  hi: { map: 'sp_hi', types: ['AV'], re: new RegExp(`(occ(upied)?|space|zone)\\s*${SPW}.*\\b(hi|high|max)\\b`, 'i'), range: [60, 95] },
  tlim: { map: 'occ_timer_max', types: ['AV'], re: /after\s*-?\s*hours?\s*(override\s*)?(limit|max)/i, range: [0.5, 24] }
};
const MAPS = Object.assign({}, ...Object.entries(ROLE).concat(Object.entries(WATCH)).map(([r, d]) => ({ [d.map]: r })));

let bas = null, plant = null;
const B = () => (bas = bas || require('./bas')), P = () => (plant = plant || require('./plant'));
const slave = e => /slave/i.test(e.name || '');
const NO_ROOM = new Set([201101]); // makes outside air for other units, so it has no room to hold

/* Every unit this covers. ov is where a manager's picks are kept. */
function units() {
  const eq = B().allEquip().filter(e => (e.kind === 'fcu' || e.kind === 'zone') && e.dev != null)
    .map(e => ({ eid: e.id, ov: e.id, kind: e.kind, dev: e.dev, ahu: e.ahu || null, tag: e.tag, name: e.name, building: e.building || '', slave: slave(e), e }));
  return P().AHUS.map(a => ({ eid: 'ahu.' + a.dev, ov: 'ahuctl.' + a.dev, kind: 'ahu', dev: a.dev, ahu: null, mz: !!a.mz, tag: a.tag, name: a.name, building: a.building || '', slave: false })).concat(eq);
}
const load = () => ({ by: B().pointsByDev(), ov: B().overridesAll() });

/* role -> { dev, obj, name, value, ts, manual } for one unit. */
function points(u, D) {
  const pts = D.by[u.dev] || [], o = D.ov[u.ov] || {}, used = new Set(), out = {};
  const put = (r, p, manual) => { if (p) { out[r] = { dev: p.dev, obj: p.obj, name: p.name || '', value: p.value, ts: p.ts, manual: !!manual }; used.add(p.dev + ':' + p.obj); } };
  const find = (dev, obj) => (D.by[dev] || []).find(p => p.obj === obj);
  const off = {};
  for (const [role, r] of Object.entries(MAPS)) if (o[role] !== undefined) { off[r] = !o[role]; if (o[role]) put(r, find(o[role].dev || u.dev, o[role].obj), true); }
  // What the equipment sheet already matched keeps its match.
  const pick = (r, pat) => { if (out[r] || off[r]) return; const hit = B().pickPoint(pat, pts.map(p => Object.assign({ dev: u.dev }, p)), used); if (hit) put(r, hit); };
  if (u.e) { const m = B().mapEquip(u.e, D.by, D.ov); for (const r of ['sp', 'ho', 'co', 'uh', 'uc', 'occ']) { const k = (ROLE[r] || WATCH[r]).map; if (!out[r] && !off[r] && m[k]) put(r, find(m[k].dev, m[k].obj), m[k].manual); } }
  else {
    const ao = D.ov['ahu.' + u.dev] || {}, am = B().mapAhu(u.dev, pts);
    if (!out.occ) put('occ', ao.occ ? find(ao.occ.dev || u.dev, ao.occ.obj) : ao.occ === null ? null : find(u.dev, am.occ));
    pick('sp', B().PAT.space_sp);
  }
  // A command, a forced mode or a mode number is not the status when the controller has a plain one.
  const PLAIN = /^\s*occ(upied|upancy)?\s*(status|state)?\s*$/i;
  if (out.occ && !out.occ.manual && !PLAIN.test(out.occ.name) && pts.some(p => /^B[IV]/.test(p.obj) && PLAIN.test(p.name || ''))) { used.delete(out.occ.dev + ':' + out.occ.obj); delete out.occ; pick('occ', { re: PLAIN, types: ['BI', 'BV'], prefer: ['BI', 'BV'] }); }
  for (const r of ['ho', 'co', 'uh', 'uc', 'timer', 'lo', 'hi', 'tlim']) { const d = ROLE[r] || WATCH[r]; if (d.re) pick(r, { re: d.re, types: d.types, not: d.not, range: d.range }); }
  // The mode command may be the same point the status was matched to.
  for (const r of ['cmd', 'force']) if (!out[r] && !off[r]) { const d = ROLE[r], hit = pts.find(p => d.types.includes(p.obj.split(' ')[0]) && d.re.test(p.name || '') && !d.not.test(p.name || '')); if (hit) out[r] = { dev: u.dev, obj: hit.obj, name: hit.name, value: hit.value, ts: hit.ts, manual: false }; }
  // Plain heating and cooling setpoints count only where there are no offsets;
  // with offsets those two are worked out by the controller and can't be written.
  if (!(out.sp && out.ho && out.co)) for (const r of ['dh', 'dc']) pick(r, { re: ROLE[r].re, types: ['AV'], not: ROLE[r].not, range: ROLE[r].range });
  return out;
}
const writable = (r, p) => !!p && ROLE[r].types.includes(p.obj.split(' ')[0]);

/* ---------- controls: one per writable point, key usp.<unit>.<role> ---------- */
function controlOf(u, r, p) {
  const d = ROLE[r]; if (!writable(r, p)) return null;
  const keep = r === 'sp' && u.kind !== 'ahu'; // fan coils and zones keep the key they have had
  return { key: keep ? 'zsp.' + u.eid : `usp.${u.eid}.${r}`, usp: u.eid, role: r, group: `${u.tag} ${u.name}`, tag: u.tag, label: `${u.tag} ${u.name}: ${d.label.toLowerCase()}`, kind: d.kind, units: d.kind === 'bin' ? '' : d.units || '°F',
    min: d.lim ? d.lim[0] : undefined, max: d.lim ? d.lim[1] : undefined, step: L.step, dev: p.dev, obj: p.obj, point: p.name, current: p.value != null ? { value: p.value, ts: p.ts, src: 'bas' } : null,
    help: r === 'cmd' ? 'On is Occupied, off is Unoccupied. Auto gives it back to the schedule.' : 'Room setpoint, kept with its heating or cooling partner.' };
}
function controls() {
  try { const D = load(); return units().filter(u => !NO_ROOM.has(u.dev)).flatMap(u => { const p = points(u, D); return Object.keys(ROLE).filter(r => p[r] && !(r === 'sp' && u.kind !== 'ahu')).map(r => controlOf(u, r, p[r])).filter(Boolean); }); }
  catch (e) { return []; }
}
function controlFor(key) {
  const m = /^usp\.(.+)\.(\w+)$/.exec(String(key)); if (!m || !ROLE[m[2]]) return null;
  const u = units().find(x => x.eid === m[1]); if (!u || NO_ROOM.has(u.dev)) return null;
  return controlOf(u, m[2], points(u, load())[m[2]]);
}
/* A write on its way counts as the value there, so two quick changes can't cross. */
const inflight = (key, also) => { const c = db.prepare(`SELECT value, action FROM bas_commands WHERE key=? AND status IN ('sent'${also ? ",'pending'" : ''}) ORDER BY id DESC LIMIT 1`).get(key); return c && c.action === 'write' ? c.value : null; };
/* A single value changed somewhere else in the app still has to respect its partner. */
function check(c, value) {
  const other = { uh: 'uc', uc: 'uh', dh: 'dc', dc: 'dh' }[c.role]; if (!other || value == null) return '';
  const u = units().find(x => x.eid === c.usp), p = u && points(u, load())[other], way = inflight(`usp.${c.usp}.${other}`, true), v = way != null ? way : p ? p.value : null; if (v == null) return '';
  const heat = c.role[1] === 'h' ? value : v, cool = c.role[1] === 'h' ? v : value;
  return cool - heat < L.gap ? `Keep cooling at least ${L.gap}° above heating. ${ROLE[other].label} is ${PLAN.txt(v)}.` : '';
}

/* ---------- one unit, as the screens show it ---------- */
const num = p => p && p.value != null && isFinite(p.value) ? +p.value : null;
const lastOf = eid => db.prepare(`SELECT id, key, device, object, action, value, prev, readback, status, result, requested_by, created_at, done_at, grp FROM bas_commands WHERE key=? OR key LIKE ? ORDER BY id DESC LIMIT 6`).all('zsp.' + eid, 'usp.' + eid + '.%');
function occupancy(u, p) {
  const s = num(p.occ), own = p.occ && /^MSV/.test(p.occ.obj) ? null : s; // a mode point's numbers mean different things on different controllers
  const c = num(p.cmd), state = own != null ? own >= 1 : writable('cmd', p.cmd) && c != null ? c >= 1 : null;
  const t = num(p.timer), l = db.prepare(`SELECT action, value, requested_by, done_at FROM bas_commands WHERE key IN (?,?) AND status='done' ORDER BY id DESC LIMIT 1`).get(`usp.${u.eid}.cmd`, `usp.${u.eid}.force`);
  const hold = db.prepare('SELECT until FROM bas_holds WHERE key IN (?,?)').get(`usp.${u.eid}.cmd`, `usp.${u.eid}.force`);
  let why = '';
  if (t > 0) why = `After-hours timer, ${t < 1 ? Math.round(t * 60) + ' minutes' : (Math.round(t * 10) / 10) + (t === 1 ? ' hour' : ' hours')} left`;
  else if (l && l.action === 'write' && (state == null || (l.value >= 1) === state)) why = `Set from this app by ${l.requested_by}`;
  else if (l && l.action === 'write' && Date.now() - Date.parse(l.done_at) < 20 * 60000) why = `Set to ${l.value >= 1 ? 'Occupied' : 'Unoccupied'} by ${l.requested_by}, waiting for the unit to report it`;
  return { on: state, ts: (own != null ? p.occ : p.cmd || {}).ts || null, why, until: hold ? hold.until : null, held: !!(l && l.action === 'write') };
}
const AHU_SLAVE = 'This zone follows its master zone, so its own setpoints do nothing. Change the master.';
function unitView(u, D, lite) {
  const p = points(u, D), n = r => num(p[r]), w = r => writable(r, p[r]);
  const out = { eid: u.eid, kind: u.kind, tag: u.tag, name: u.name, building: u.building, dev: u.dev, ahu: u.ahu, slave: u.slave, occ: occupancy(u, p) };
  const ok3 = w('sp') && w('ho') && w('co') && n('ho') != null && n('co') != null && n('sp') != null, okD = !ok3 && w('dh') && w('dc') && n('dh') != null && n('dc') != null;
  out.mode = ok3 ? 'offset' : okD ? 'direct' : w('sp') ? 'single' : 'none';
  const r1 = v => v == null ? null : Math.round(v * 10) / 10;
  out.occupied = ok3 ? { sp: r1(n('sp')), ho: r1(n('ho')), co: r1(n('co')), heat: r1(n('sp') - n('ho')), cool: r1(n('sp') + n('co')), lo: n('lo'), hi: n('hi') }
    : okD ? { heat: r1(n('dh')), cool: r1(n('dc')) } : { sp: r1(n('sp')), heat: n('sp') != null && n('ho') != null ? r1(n('sp') - n('ho')) : null, cool: n('sp') != null && n('co') != null ? r1(n('sp') + n('co')) : null };
  out.unoccupied = { heat: r1(n('uh')), cool: r1(n('uc')), can: w('uh') && w('uc') && n('uh') != null && n('uc') != null };
  const room = (() => { const e = D.values || {}; const s = e[u.eid + '.space']; return s && s.value != null && s.value > 20 && s.value < 120 ? r1(s.value) : null; })();
  out.space = room;
  out.command = { can: w('cmd') ? 'both' : w('force') ? 'force' : '', timer: w('timer') && n('timer') != null, timer_max: Math.min(L.timer[1], n('tlim') || L.timer[1]) };
  if (NO_ROOM.has(u.dev)) Object.assign(out, { mode: 'none', noroom: true, unoccupied: { heat: null, cool: null, can: false } });
  out.notes = PLAN.notes(out.occupied, out.unoccupied);
  const recent = lastOf(u.eid); out.pending = recent.filter(c => c.status === 'pending' || c.status === 'sent').length; out.last = recent[0] || null;
  if (recent[0] && recent[0].status !== 'done' && recent[0].grp) out.failed = recent.find(c => c.grp === recent[0].grp && c.status === 'failed') || null;
  if (lite) return out;
  out.points = Object.entries(Object.assign({}, ROLE, WATCH)).filter(([r]) => r !== 'dh' && r !== 'dc' || !ok3).map(([r, d]) => ({ role: d.map, label: d.label || { occ: 'Occupied status', lo: 'Setpoint low limit', hi: 'Setpoint high limit', tlim: 'After-hours limit' }[r], dev: p[r] ? p[r].dev : u.dev, obj: p[r] ? p[r].obj : '', name: p[r] ? p[r].name : '', value: n(r), manual: !!(p[r] && p[r].manual), types: d.types }));
  return out;
}
function values() { const o = {}; try { const s = P().status(); (s.equip || []).forEach(e => { if (e.values) o[e.id + '.space'] = { value: e.values.space }; }); (s.ahus || []).forEach(a => { if (a.values) o['ahu.' + a.dev + '.space'] = { value: a.values.space }; }); } catch (e) { /* room temperature is extra */ } return o; }
function rooms(u, all) { return u.kind === 'ahu' && u.mz ? all.filter(z => z.ahu === u.dev) : []; }
function gate(user) {
  const g = require('./controls').gatewayStatus(), can = ['admin', 'manager', 'tech'].includes(user.role);
  return { enabled: g.enabled, online: g.online, allow: g.writes_allowed, capable: g.point_capable, can_write: can, can_map: ['admin', 'manager'].includes(user.role),
    why: !can ? 'Your role can see these but not change them.' : !g.enabled ? 'Remote control is off. An admin or manager can turn it on at the top of Plant > Controls.' : !g.point_capable ? 'The HVAC PC needs its update before these can be changed from here. Run update_2027_01_02.bat on it once.' : '' };
}
function one(eid, user) {
  const all = units(), u = all.find(x => x.eid === eid); if (!u) return null;
  const D = load(); D.values = values();
  return Object.assign(unitView(u, D), { gate: gate(user), rooms: rooms(u, all).map(z => unitView(z, D, true)), limits: L });
}

/* ---------- a change: work out the writes, then hand them over as one group ---------- */
const bad = (s, m) => Object.assign(new Error(m), { status: s });
function plan(u, D, b) {
  const v = unitView(u, D, true), p = points(u, D), o = v.occupied;
  const n = r => { const k = p[r] && ROLE[r] && controlOf(u, r, p[r]), w = k ? inflight(k.key) : null; return w != null ? w : num(p[r]); };
  if (v.unoccupied.can) Object.assign(v.unoccupied, { heat: n('uh'), cool: n('uc') });
  if (v.mode === 'direct') Object.assign(o, { heat: n('dh'), cool: n('dc') });
  if (u.slave) throw bad(400, AHU_SLAVE);
  if (NO_ROOM.has(u.dev)) throw bad(400, `${u.tag} makes outside air for other units and has no room setpoint.`);
  const want = k => { const x = b[k] === '' || b[k] == null ? NaN : Number(b[k]); if (!isFinite(x)) throw bad(400, 'Enter a number'); return x; };
  let r, after = { o: v.occupied, u: v.unoccupied };
  if (b.set === 'occupied') {
    if (v.mode === 'offset') r = PLAN.occupied({ sp: n('sp'), ho: n('ho'), co: n('co'), lo: n('lo'), hi: n('hi') }, want('heat'), want('cool'));
    else if (v.mode === 'direct') r = PLAN.direct(o, want('heat'), want('cool'));
    else if (v.mode === 'single') r = PLAN.single({ sp: o.sp }, want('sp'));
    else throw bad(400, `No occupied setpoint that can be changed is matched for ${u.tag} yet.`);
    if (!r.error && r.heat != null) after.o = r;
  } else if (b.set === 'unoccupied') {
    if (!v.unoccupied.can) throw bad(400, `No unoccupied setpoints that can be changed are matched for ${u.tag} yet.`);
    r = PLAN.unoccupied(v.unoccupied, want('heat'), want('cool')); if (!r.error) after.u = r;
  } else if (b.set === 'occupancy') {
    const c = v.command.can;
    if (b.mode === 'timer') { if (!v.command.timer) throw bad(400, `${u.tag} has no after-hours timer the app can set.`); const h = want('hours'); if (!(h >= 0 && h <= v.command.timer_max)) throw bad(400, `The after-hours timer goes from 0 to ${v.command.timer_max} hours`); r = { writes: [{ role: 'timer', value: PLAN.half(h) }] }; }
    else if (!c) throw bad(400, `No occupied command that can be changed is matched for ${u.tag} yet.`);
    else if (b.mode === 'schedule') r = { writes: [{ role: c === 'both' ? 'cmd' : 'force', release: true }] };
    else if (b.mode === 'occupied') r = { writes: [{ role: c === 'both' ? 'cmd' : 'force', value: 1 }] };
    else if (b.mode === 'unoccupied' && c === 'both') r = { writes: [{ role: 'cmd', value: 0 }] };
    else throw bad(400, 'Choose occupied, unoccupied or the schedule');
  } else throw bad(400, 'Nothing to change');
  if (r.error) throw bad(400, r.error);
  return { unit: u, writes: r.writes.map(w => Object.assign({}, w, { control: controlOf(u, w.role, p[w.role]), from: num(p[w.role]) })), notes: b.set === 'occupancy' ? [] : PLAN.notes(after.o, after.u, b.set === 'unoccupied' ? 'unocc' : '') };
}
const line = w => ({ label: ROLE[w.role].label, unit: w.control.tag, role: w.role, from: w.from, to: w.release ? null : w.value, release: !!w.release, device: w.control.dev, object: w.control.obj, point: w.control.point });
function plans(eids, b) {
  const all = units(), D = load(), out = [];
  for (const id of eids) { const u = all.find(x => x.eid === id); if (!u) throw bad(404, 'Unknown unit'); out.push(plan(u, D, b)); }
  return out;
}

/* Air handlers with a room of their own: what the Rooms screen holds them to. */
function ahuRooms() {
  try { const D = load(), o = {}; for (const u of units()) { if (u.kind !== 'ahu' || u.mz || NO_ROOM.has(u.dev)) continue; const v = unitView(u, D, true); if (v.occupied.heat != null || v.occupied.sp != null) o[u.dev] = { space_sp: v.occupied.sp, htg_sp: v.occupied.heat, clg_sp: v.occupied.cool, unocc_htg_sp: v.unoccupied.heat, unocc_clg_sp: v.unoccupied.cool }; } return o; }
  catch (e) { return {}; }
}

/* ---------- history of occupied hours ---------- */
let HIST = null;
function hours(days) {
  if (HIST && HIST.days === days && Date.now() - HIST.at < 10 * 60000) return HIST.out;
  const start = Math.floor(Date.now() / 3600e3) - days * 24 + 1, since = new Date(start * 3600e3).toISOString();
  const q = db.prepare('SELECT substr(ts,1,13) h, AVG(value) v FROM plant_readings WHERE key=? AND ts>=? GROUP BY h'), out = {};
  const D = load();
  for (const u of units()) {
    if (u.slave) continue;
    const p = points(u, D); if (p.occ && /^MSV/.test(p.occ.obj)) continue;
    const a = new Array(days * 24).fill(null); let any = false;
    for (const r of q.all(u.eid + '.occ', since)) { const i = Math.round(Date.parse(r.h + ':00:00Z') / 3600e3) - start; if (i >= 0 && i < a.length && r.v != null) { a[i] = Math.round(Math.max(0, Math.min(1, r.v)) * 100) / 100; any = true; } }
    if (any) out[u.eid] = a;
  }
  HIST = { days, at: Date.now(), out: { start: start * 3600e3, units: out } };
  return HIST.out;
}

/* ---------- Alerton's own schedules ----------
   The controllers run them. The HVAC PC reads them (ciq_bas_schedules.py) and the
   app shows each one with every unit that shares it. schededit.js changes hours. */
const DAYS = 7;
const cleanWeek = w => Array.from({ length: DAYS }, (_, d) => (Array.isArray(w) && Array.isArray(w[d]) ? w[d] : []).slice(0, 12).map(x => [String(x[0]), x[1] == null ? null : Number(x[1])]).filter(x => /^([01]\d|2[0-4]):[0-5]\d$/.test(x[0]) && (x[1] == null || isFinite(x[1]))));
const saveWeek = (id, w) => db.prepare('UPDATE bas_sched_read SET week=?, ts=? WHERE id=?').run(JSON.stringify(cleanWeek(w)), new Date().toISOString(), id);
function saveSchedules(list) {
  const up = db.prepare(`INSERT INTO bas_sched_read (id, dev, obj, name, descr, week, exceptions, value, refs, ts, def) VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, descr=excluded.descr, week=excluded.week, exceptions=excluded.exceptions, value=excluded.value, refs=excluded.refs, ts=excluded.ts, def=excluded.def`);
  let n = 0;
  for (const s of (Array.isArray(list) ? list : []).slice(0, 300)) {
    const dev = parseInt(s.dev, 10), k = parseInt(s.instance, 10); if (!(dev >= 0) || !(k >= 0)) continue;
    const week = cleanWeek(s.week);
    const refs = (Array.isArray(s.refs) ? s.refs : []).slice(0, 60).map(r => [parseInt(r[0], 10), String(r[1])]).filter(r => r[0] >= 0 && /^[A-Z]{2,3} \d+$/.test(r[1]));
    up.run(`${dev}:${k}`, dev, 'SCH ' + k, String(s.name || '').slice(0, 80), String(s.description || '').slice(0, 80), JSON.stringify(week), parseInt(s.exceptions, 10) || 0, s.value == null || !isFinite(s.value) ? null : +s.value, JSON.stringify(refs), new Date().toISOString(), s.default == null || !isFinite(s.default) ? null : +s.default); n++;
  }
  return n;
}
/* Units a schedule runs: a manager's list, else what it writes to, else its name. */
function schedUnits(s, all) {
  const mine = db.prepare('SELECT eid FROM bas_sched_units WHERE sched=?').all(s.id).map(r => r.eid).filter(e => e); if (mine.length) return { eids: mine.filter(e => e !== '-'), how: 'set' };
  const refs = JSON.parse(s.refs || '[]'), dev = new Set(refs.map(r => r[0])), hit = all.filter(u => dev.has(u.dev)); if (hit.length) return { eids: hit.map(u => u.eid), how: 'points' };
  const nm = `${s.name} ${s.descr}`, a = /\bAH?U?[\s-]*0?(\d{1,2})\b/i.exec(nm), f = /\bFC(?:U)?[\s-]*0?(\d{1,2})\b/i.exec(nm);
  const t = f ? `FCU-${f[1]}` : a && /\bAH/i.test(a[0]) ? `AHU-${a[1]}` : '';
  let g = t ? all.filter(u => u.tag === t) : [];
  if (!g.length) { const w = nm.toLowerCase(); g = all.filter(u => u.kind === 'ahu' && u.name.length > 5 && w.includes(u.name.toLowerCase())); }
  const ahu = g.find(u => u.kind === 'ahu' && u.mz); if (ahu) g = g.concat(all.filter(z => z.ahu === ahu.dev && !z.slave));
  return { eids: g.map(u => u.eid), how: g.length ? 'name' : '' };
}
const schedRows = id => db.prepare('SELECT * FROM bas_sched_read' + (id ? ' WHERE id=?' : ' ORDER BY dev, CAST(substr(obj,5) AS INTEGER)')).all(...(id ? [id] : [])).map(s => Object.assign(s, { name: s.name || s.obj, week: JSON.parse(s.week || '[]') }));
/* Things it writes to that aren't one of the app's units, exhaust fans for one. */
function others(s, all) {
  const dev = new Set(all.map(u => u.dev)), q = db.prepare('SELECT name FROM bas_points WHERE dev=? AND obj=?');
  return JSON.parse(s.refs || '[]').filter(r => !dev.has(r[0])).map(r => { const p = q.get(r[0], r[1]); return `${p && p.name ? p.name : r[1]} (${r[0]})`; }).slice(0, 20);
}
function schedules(user) {
  const all = units(), D = load(); D.values = values();
  ED.expire();
  const st = ED.state(), eg = ED.gate(user), sch = schedRows().map(s => { const u = Object.assign(schedUnits(s, all), { others: others(s, all) }); return Object.assign({ id: s.id, dev: s.dev, obj: s.obj, name: s.name, descr: s.descr, week: s.week, exceptions: s.exceptions, value: s.value, ts: s.ts }, u, ED.extra(s, u, st, eg)); });
  return { units: all.filter(u => !u.slave).map(u => unitView(u, D, true)), hours: hours(7), schedules: sch, gate: gate(user), editing: Object.assign(st, eg) };
}

function mount(app, auth, keyOk) {
  const no = (req, res) => req.user.role === 'staff' && !!res.status(403).json({ error: 'Not available for department staff' });
  const safe = (res, f) => { try { f(); } catch (e) { if (!e.status) throw e; res.status(e.status).json({ error: e.message }); } };
  app.get('/api/plant/setpoints/:eid', auth, (req, res) => { if (no(req, res)) return; const v = one(req.params.eid, req.user); v ? res.json(v) : res.status(404).json({ error: 'Not found' }); });
  app.get('/api/plant/schedules', auth, (req, res) => { if (no(req, res)) return; res.json(schedules(req.user)); });
  /* b: { eids, set, heat, cool, sp, mode, hours, note, preview } */
  app.post('/api/plant/setpoints', auth, (req, res) => safe(res, () => {
    if (!['admin', 'manager', 'tech'].includes(req.user.role)) throw bad(403, 'Your role can view setpoints but not change them');
    const b = req.body || {}, eids = [...new Set((Array.isArray(b.eids) ? b.eids : []).map(String))].slice(0, 40); if (!eids.length) throw bad(400, 'Choose a unit');
    const ps = plans(eids, b), lines = ps.flatMap(p => p.writes.map(line)), notes = [...new Set(ps.flatMap(p => p.notes.map(x => (ps.length > 1 ? p.unit.tag + ': ' : '') + x)))];
    if (b.preview) return res.json({ lines, notes, gate: gate(req.user) });
    if (!lines.length) throw bad(400, 'That is what it is set to now');
    const g = gate(req.user); if (g.why) throw bad(400, g.why);
    const note = String(b.note || '').trim().slice(0, 200), what = { occupied: 'Occupied temperatures', unoccupied: 'Unoccupied temperatures', occupancy: 'Occupancy' }[b.set];
    // Only changes that stay safe one value at a time can put themselves back.
    const hrs = b.set === 'occupancy' && (b.mode === 'occupied' || b.mode === 'unoccupied') || (b.set === 'occupied' && ps.every(p => p.writes.every(w => ['sp', 'ho', 'co'].includes(w.role)))) ? b.for_hours : '';
    const C = require('./controls');
    db.transaction(() => ps.forEach(p => {
      const grp = C.newGroup(); C.cancelUnit(p.unit.eid, b.set === 'occupancy' ? ['cmd', 'force', 'timer'] : b.set === 'occupied' ? ['sp', 'ho', 'co', 'dh', 'dc'] : ['uh', 'uc']);
      p.writes.forEach(w => C.request(w.control.key, { action: w.release ? 'release' : 'write', value: w.value, hours: w.release || w.role === 'timer' ? '' : hrs, reason: what + (note ? ': ' + note : ''), grp }, req.user));
    }))();
    res.json({ ok: true, sent: lines.length, unit: one(eids[0], req.user) });
  }));
  app.post('/api/plant/setpoints/:eid/map', auth, (req, res) => safe(res, () => {
    if (!['admin', 'manager'].includes(req.user.role)) throw bad(403, 'Only an admin or manager can choose the BAS point');
    const u = units().find(x => x.eid === req.params.eid), b = req.body || {}, r = MAPS[b.role]; if (!u || !r) throw bad(404, 'Not found');
    const obj = b.obj == null ? null : String(b.obj).trim().toUpperCase().replace(/\s+/g, ' '), types = (ROLE[r] || WATCH[r]).types;
    if (b.auto) db.prepare('DELETE FROM bas_map WHERE eid=? AND role=?').run(u.ov, b.role);
    else {
      if (obj && !new RegExp(`^(${types.join('|')}) \\d{1,7}$`).test(obj)) throw bad(400, `This one has to be ${types.join(' or ')}, like "${types[0]} 12"`);
      if (obj && !db.prepare('SELECT 1 FROM bas_points WHERE dev=? AND obj=?').get(u.dev, obj)) throw bad(400, `The scanner has not seen ${obj} on ${u.tag}`);
      db.prepare(`INSERT INTO bas_map (eid, role, dev, obj, by, at) VALUES (?,?,?,?,?,?) ON CONFLICT(eid, role) DO UPDATE SET dev=excluded.dev, obj=excluded.obj, by=excluded.by, at=excluded.at`).run(u.ov, b.role, u.dev, obj || null, req.user.name || '', new Date().toISOString());
    }
    res.json(one(u.eid, req.user));
  }));
  app.get('/api/plant/setpoints/:eid/points', auth, (req, res) => { if (no(req, res)) return; const u = units().find(x => x.eid === req.params.eid); if (!u) return res.status(404).json({ error: 'Not found' }); res.json({ points: db.prepare(`SELECT obj, name, value FROM bas_points WHERE dev=? AND (obj LIKE 'AV %' OR obj LIKE 'BV %' OR obj LIKE 'BI %' OR obj LIKE 'BO %' OR obj LIKE 'MSV %') ORDER BY name, obj`).all(u.dev) }); });
  app.post('/api/plant/schedules/units', auth, (req, res) => safe(res, () => {
    if (!['admin', 'manager'].includes(req.user.role)) throw bad(403, 'Only an admin or manager can say which units share a schedule');
    const b = req.body || {}, id = String(b.id || ''), ok = new Set(units().map(u => u.eid)); if (!db.prepare('SELECT 1 FROM bas_sched_read WHERE id=?').get(id)) throw bad(404, 'Not found');
    db.transaction(() => { db.prepare('DELETE FROM bas_sched_units WHERE sched=?').run(id); if (b.auto) return; const l = (Array.isArray(b.eids) ? b.eids : []).map(String).filter(e => ok.has(e)); (l.length ? l : ['-']).forEach(e => db.prepare('INSERT OR IGNORE INTO bas_sched_units (sched, eid, by, at) VALUES (?,?,?,?)').run(id, e, req.user.name || '', new Date().toISOString())); })();
    res.json(schedules(req.user));
  }));
  const sched1 = id => { const s = schedRows(String(id))[0]; if (!s) throw bad(404, 'Not found'); const all = units(); return [s, Object.assign(schedUnits(s, all), { others: others(s, all) })]; };
  app.post('/api/plant/schedules/mode', auth, (req, res) => safe(res, () => { ED.setMode(req.body || {}, req.user, schedules(req.user).schedules); res.json(schedules(req.user)); }));
  app.post('/api/plant/schedules/read', auth, (req, res) => safe(res, () => {
    if (!['admin', 'manager'].includes(req.user.role)) throw bad(403, 'Only an admin or manager can do this');
    const g = ED.gate(req.user); if (!g.pc) throw bad(400, 'The HVAC PC needs its update first. Run update_2027_01_02.bat on it once.'); if (!g.online) throw bad(400, 'The HVAC PC is not connected right now.');
    require('./controls').setS('sched_read_req', '1'); res.json({ ok: true });
  }));
  /* b: { id, week: 7 x [[start, stop]] in minutes, expect, note, preview } */
  app.post('/api/plant/schedules/hours', auth, (req, res) => safe(res, () => { const b = req.body || {}, [s, u] = sched1(b.id), r = ED.request(s, u, b, req.user); res.json(b.preview ? r : schedules(req.user)); }));
  app.post('/api/plant/schedules/back', auth, (req, res) => safe(res, () => { const b = req.body || {}, [s, u] = sched1(b.id), r = ED.putBack(s, u, b, req.user); res.json(b.preview ? r : schedules(req.user)); }));
  app.post('/api/plant/schedules/cancel', auth, (req, res) => safe(res, () => { ED.cancel((req.body || {}).edit, req.user); res.json(schedules(req.user)); }));
  app.post('/api/plant/bas/schedules', (req, res) => { if (!keyOk(req)) return res.status(401).json({ error: 'Bad or missing plant key' }); res.json({ ok: true, saved: saveSchedules((req.body || {}).schedules) }); });
}
module.exports = { mount, saveWeek, ahuRooms, controls, controlFor, check, units, points, load, one, schedules, ROLE };
