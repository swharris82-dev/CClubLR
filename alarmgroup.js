/**
 * Repeats of the same plant alarm, counted instead of listed.
 *
 * plant_alarms keeps one row for every time an alarm opened, and none of them
 * are ever removed here. This turns those rows into one line per alarm per
 * unit (times, first, last, still active), and can put the same kind of
 * warning on several units on one line.
 *
 *   condense(rows, win)   one line per alarm, unit and level
 *   rollup(lines)         warnings of one kind on 3 or more units share a line
 *   split(lines)          what a report lists in full, and what it can sum up
 *   history(days, limit)  condensed alarm history for the Plant screen
 *
 * A critical alarm, or one still active, is never rolled up or left out.
 */
const { db } = require('./db');

const LEVEL_RANK = { critical: 0, warn: 1, warning: 1, info: 2 };
const order = (a, b) => (b.active - a.active) || ((LEVEL_RANK[a.level] ?? 3) - (LEVEL_RANK[b.level] ?? 3)) || (b.count - a.count) || (a.first < b.first ? -1 : 1);

function condense(rows, win) {
  const g = new Map();
  const t0 = win ? Date.parse(win.start) : -Infinity, t1 = win ? Date.parse(win.end) : Infinity;
  for (const a of rows) {
    const k = [a.rule || a.title, String(a.equipment || '').toUpperCase(), a.level || ''].join('|');
    let x = g.get(k);
    if (!x) g.set(k, x = { id: a.id, rule: a.rule, equipment: a.equipment || '', level: a.level, title: a.title, detail: a.detail, count: 0, first: a.started_at, last: a.started_at, last_cleared: null, active: false, active_since: null, minutes: 0, wo: false, wo_id: null, acked_by: null });
    x.count++;
    if (a.started_at < x.first) x.first = a.started_at;
    if (a.started_at >= x.last) { x.last = a.started_at; x.id = a.id; x.title = a.title; x.detail = a.detail || x.detail; }
    if (!a.cleared_at) { x.active = true; if (!x.active_since || a.started_at < x.active_since) x.active_since = a.started_at; }
    else if (!x.last_cleared || a.cleared_at > x.last_cleared) x.last_cleared = a.cleared_at;
    const s = Math.max(Date.parse(a.started_at), t0), e = Math.min(a.cleared_at ? Date.parse(a.cleared_at) : Date.now(), t1);
    if (isFinite(s) && isFinite(e) && e > s) x.minutes += (e - s) / 60000;
    if (a.wo_id) { x.wo = true; if (!x.wo_id || a.started_at >= x.last) x.wo_id = a.wo_id; }
    if (a.acked_by) x.acked_by = a.acked_by;
    if (a.has_dx || a.dx_json) x.has_dx = true;
  }
  return [...g.values()].sort(order);
}

/* What a kind of warning is called when it is listed for several units. Only
   kinds named here are put together; anything else keeps its own line. */
const KINDS = {
  'ahu.fight': 'Heating and cooling at the same time', 'ahu.nocool': 'Not making its cold air temperature', 'ahu.hothd': 'Hot deck over its setpoint',
  'ahu.nooa': 'Outside air damper closed while occupied', 'ahu.fanoff': 'Supply fan off while occupied',
  'ahu.g36matlo': 'Mixed air colder than outside and return air', 'ahu.g36mathi': 'Mixed air warmer than outside and return air',
  'ahu.g36chwleak': 'Cooling with the CHW valve shut', 'ahu.g36hwleak': 'Heating with the HW valve shut',
  'ahu.g36econhot': 'Outside air damper open in hot weather', 'ahu.g36noecon': 'Using chilled water when outside air could cool',
  'fcu.temp': 'Fan coil room off its setpoint', 'zone.temp': 'Zone off its setpoint', 'fcu.nocool': 'Fan coil CHW valve wide open, not cooling', 'zone.nocool': 'Zone CHW valve wide open, not cooling',
  'fcu.noheat': 'Fan coil HW valve wide open, not heating', 'fcu.hwleak': 'Fan coil supply air hot with the HW valve closed', 'fcu.fanoff': 'Fan coil fan off with a valve open',
  'fcu.offline': 'Fan coil controller not answering', 'fcu.sensor': 'Fan coil room sensor not working', 'zone.sensor': 'Zone room sensor not working', 'ef.fan': 'Exhaust fan not proven'
};
function kindOf(rule) { const p = String(rule || '').split('.'); return p.length === 3 ? p[0] + '.' + p[2] : ''; }

function rollup(lines, min = 3) {
  const by = new Map(), out = [];
  for (const x of lines) {
    const k = x.level === 'critical' ? '' : kindOf(x.rule);
    if (!KINDS[k]) { out.push(x); continue; }
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(x);
  }
  for (const [k, list] of by) {
    if (list.length < min) { out.push(...list); continue; }
    const act = list.filter(x => x.active), pick = (f, better) => list.map(f).filter(Boolean).reduce((m, v) => m == null || better(v, m) ? v : m, null);
    out.push({ kind: k, rule: null, equipment: '', level: 'warn', title: KINDS[k], units: list.map(x => ({ equipment: x.equipment, count: x.count, active: x.active, minutes: x.minutes })),
      detail: '', count: list.reduce((n, x) => n + x.count, 0), first: pick(x => x.first, (a, b) => a < b), last: pick(x => x.last, (a, b) => a > b), last_cleared: pick(x => x.last_cleared, (a, b) => a > b),
      active: act.length > 0, active_since: act.length ? act.map(x => x.active_since).sort()[0] : null, minutes: list.reduce((n, x) => n + x.minutes, 0), wo: list.some(x => x.wo), wo_id: null, acked_by: null });
  }
  return out.sort(order);
}
const unitsText = x => (x.units || []).map(u => `${u.equipment}${u.count > 1 ? ' ×' + u.count : ''}${u.active ? ' (active)' : ''}`).join(', ');

/* Everything critical or still active is listed, however many there are. Past
   alarms that cleared fill in up to `room` lines; the rest become one sentence. */
function split(lines, room = 8) {
  const full = lines.filter(x => x.active || x.level === 'critical'), past = lines.filter(x => !(x.active || x.level === 'critical'));
  const take = Math.max(3, room - full.length);
  return { full: full.concat(past.slice(0, take)), rest: past.slice(take) };
}

function history(days = 30, limit = 40) {
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const rows = db.prepare(`SELECT id, rule, level, equipment, title, detail, started_at, cleared_at, acked_by, wo_id, (dx_json IS NOT NULL) has_dx FROM plant_alarms
    WHERE started_at>=? OR cleared_at IS NULL ORDER BY started_at`).all(since);
  return condense(rows.filter(a => !require('./sensors').ignored(a.rule))).sort((a, b) => (b.active - a.active) || (a.last < b.last ? 1 : -1)).slice(0, limit)
    .map(x => ({ id: x.id, rule: x.rule, level: x.level, equipment: x.equipment, title: x.title, started_at: x.last, first_at: x.first, count: x.count, minutes: Math.round(x.minutes),
      cleared_at: x.active ? null : x.last_cleared, wo_id: x.wo_id, has_dx: !!x.has_dx }));
}

module.exports = { condense, rollup, split, unitsText, history, kindOf, KINDS, LEVEL_RANK };
