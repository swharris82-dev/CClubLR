/* Cold boxes on the Plant screens (12/10): the walk-in freezer, the cook line
 * reach-in and the bar cooler, drawn next to the water-cooled main kitchen
 * walk-in. Each box reads from the BAS where a point exists and is fresh
 * (the walk-in freezer, WI-FRZ on AHU-5's controller, AI 8), and from the
 * kitchen temperature log otherwise. The main kitchen walk-in stays on the
 * plant point walkin_temp.
 *
 * Returned in /api/plant as boxes: [{ k, name, kind, limit, temp, src,
 * at, by, state, note, log }] where src is 'bas', 'log' or null and state is
 * 'ok', 'warn', 'bad', 'old' (last log over a day old) or 'none'.
 */
const { db } = require('./db');

const BAS_FRESH_MIN = 15;   // same as bas.js STALE_MIN
const LOG_OLD_HRS = 26;     // a twice-a-day log older than this is stale

const BOXES = [
  { k: 'frz', name: 'Walk-in freezer', kind: 'freezer', limit: 0, bas: 'ref.101105-8', basHi: 10,
    find: ps => ps.find(p => p.kind === 'freezer' && /walk/i.test(p.name)) || ps.find(p => p.kind === 'freezer') },
  { k: 'reach', name: 'Cook line reach-in', kind: 'cooler', limit: 41,
    find: ps => ps.find(p => p.kind === 'cooler' && /reach/i.test(p.name) && /cook/i.test(p.name + ' ' + p.location)) || ps.find(p => p.kind === 'cooler' && /reach/i.test(p.name)) },
  { k: 'bar', name: 'Bar cooler', kind: 'cooler', limit: 41,
    find: ps => ps.find(p => p.kind === 'cooler' && /\bbar\b/i.test(p.name)) || ps.find(p => p.kind === 'cooler' && /\bbar\b/i.test(p.location || '')) }
];

const isoMs = t => { if (!t) return NaN; const s = String(t); return Date.parse(s.includes('T') ? s : s.replace(' ', 'T') + 'Z'); };

function points() {
  try { return db.prepare('SELECT * FROM temp_points WHERE active=1 ORDER BY sort, id').all(); } catch (e) { return []; }
}
function recentLogs(pointId) {
  try {
    return db.prepare(`SELECT reading, ok, by, at, action FROM temp_logs WHERE point_id=? AND datetime(at) >= datetime('now','-7 days') ORDER BY at DESC LIMIT 30`).all(pointId);
  } catch (e) { return []; }
}

function list(equip, now = Date.now()) {
  const ps = points();
  const eq = {}; (equip || []).forEach(e => { eq[e.id] = e; });
  return BOXES.map(b => {
    const p = b.find(ps) || null;
    const limit = p && p.max_f != null ? p.max_f : b.limit;
    const logs = p ? recentLogs(p.id) : [];
    const last = logs[0] || null;
    const out = { k: b.k, name: b.name, kind: b.kind, limit, point_id: p ? p.id : null, point_name: p ? p.name : null,
      location: p ? p.location || '' : '', temp: null, src: null, at: null, by: '', state: 'none', note: '',
      bas_id: b.bas || null, log: logs.slice().reverse().map(l => [isoMs(l.at), l.reading]) };
    const e = b.bas ? eq[b.bas] : null;
    const basT = e && e.values && e.values.temp != null ? +e.values.temp : null;
    const basFresh = basT != null && e.ts && now - isoMs(e.ts) < BAS_FRESH_MIN * 60000;
    if (basFresh) {
      Object.assign(out, { temp: basT, src: 'bas', at: e.ts });
      const hi = b.basHi != null ? b.basHi : limit;
      out.state = basT > hi ? 'bad' : basT > limit ? 'warn' : 'ok';
      if (out.state === 'warn') out.note = 'Over ' + limit + '°F. Could be a defrost; check again in 30 minutes.';
    } else if (last) {
      Object.assign(out, { temp: last.reading, src: 'log', at: last.at, by: last.by || '' });
      const old = now - isoMs(last.at) > LOG_OLD_HRS * 3600e3;
      out.state = !last.ok ? 'bad' : old ? 'old' : 'ok';
      if (!last.ok && last.action) out.note = 'Logged action: ' + String(last.action).slice(0, 120);
      else if (old) out.note = 'No temperature logged in over a day.';
    } else if (!p) {
      out.note = 'Not on the kitchen temperature log.';
    } else {
      out.note = 'No readings logged this week.';
    }
    return out;
  });
}

module.exports = { list, BOXES };
