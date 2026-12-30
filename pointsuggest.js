/**
 * Suggested BAS point mapping.
 *
 * Clubhouse IQ maps BAS points to readings (supply air, valve, fan status...)
 * by matching point names. When a reading is still blank, a manager can ask
 * for suggestions: the AI looks at the controller's unused points (names,
 * object types, current values and units) and picks the most likely point
 * for each blank reading, with how sure it is and why. The app then checks
 * each pick against what the reading should look like (a temperature in a
 * believable range, a percent from 0 to 100, an on/off point as binary) and
 * drops picks that fail. Nothing is saved until a manager taps Use on one;
 * that saves it through the same mapping the points sheet uses.
 *
 *   POST /api/plant/bas/suggest { eid }    managers and admins
 *
 * Mounted from server.js:  require('./pointsuggest').mount(app, auth)
 */
const { db } = require('./db');
const ai = require('./ai');

const isMgr = u => u && ['admin', 'manager'].includes(u.role);
const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const BINARY = /^(occ|fan_cmd|fan_status|fan_fail|cmd|status|pump|hw_pump|recirc|lead|b\d_cmd|b\d_status|b\d_alarm|chw_req|hw_req)$/;

// What a point has to look like to fill a role.
function fits(role, units, p) {
  const type = String(p.obj || '').split(' ')[0];
  if (BINARY.test(role)) return /^(BI|BO|BV|MI|MO|MSV|MV)$/.test(type);
  if (/^(BI|BO|BV)$/.test(type)) return false;
  const v = p.value;
  if (units === '°F') return v == null || (v > -30 && v < 260);
  if (units === '%') return v == null || (v >= -1 && v <= 101);
  return true;
}

function context(eid) {
  const bas = require('./bas');
  const ov = bas.overridesAll(), byDev = bas.pointsByDev();
  if (eid.startsWith('ahu.')) {
    const dev = parseInt(eid.slice(4), 10);
    const pts = (byDev[dev] || []).map(p => Object.assign({ dev }, p));
    const am = bas.mapAhu(dev, pts), o = ov[eid] || {}, map = {};
    Object.keys(am).forEach(k => { map[k] = { dev, obj: am[k] }; });
    Object.entries(o).forEach(([k, r]) => { if (r) map[k] = r; else delete map[k]; });
    let roles = []; try { roles = require('./plant').AHU_PTS.map(p => [p.key, p.label, p.units]); } catch (e) { /* none */ }
    const name = (db.prepare('SELECT name FROM bas_devices WHERE dev=?').get(dev) || {}).name || eid;
    return { eid, name, kind: 'air handler', roles, map, pts };
  }
  const e = bas.allEquip().find(x => x.id === eid);
  if (!e) return null;
  const map = bas.mapEquip(e, byDev, ov);
  let pts = [];
  if (e.devs) for (const d of e.devs) pts.push(...(byDev[d] || []).map(p => Object.assign({ dev: d }, p)));
  else if (e.dev != null) pts = (byDev[e.dev] || []).map(p => Object.assign({ dev: e.dev }, p));
  return { eid, name: [e.tag, e.name].filter(Boolean).join(' '), kind: e.kind, roles: bas.ROLES[e.kind] || bas.ROLES.other, map, pts };
}

function prompt(c, missing, cands) {
  return `You are mapping Alerton BACnet points for a building automation system at a country club. Equipment: ${c.name} (${c.kind}).

Readings that have no point yet:
${missing.map(([k, l, u]) => `- ${k}: ${l}${u ? ' (' + u + ')' : ''}`).join('\n')}

Unused points on this equipment's controller (object, name, current value, units):
${cands.map(p => `- ${p.dev}:${p.obj} | ${clip(p.name, 60)} | ${p.value == null ? (p.text || '') : p.value} | ${p.units || ''}`).join('\n')}

For each reading, pick the one point most likely to be it, or none if no point plausibly is. Use the name first, then whether the object type and value fit (binary objects for on/off, a believable temperature for °F, 0 to 100 for %). Never use one point for two readings. Answer only JSON:
{"suggestions":[{"role":"reading key","point":"dev:obj exactly as listed","confidence":"high | medium | low","why":"one short plain sentence"}]}`;
}

async function suggest(eid) {
  const c = context(eid);
  if (!c) throw Object.assign(new Error('Unknown equipment'), { status: 404 });
  const missing = c.roles.filter(([k]) => !c.map[k]);
  if (!missing.length) return { eid, suggestions: [], note: 'Every reading on this equipment already has a point.' };
  const used = new Set(Object.values(c.map).filter(Boolean).map(r => r.dev + ':' + r.obj));
  const cands = c.pts.filter(p => !used.has(p.dev + ':' + p.obj)).slice(0, 250);
  if (!cands.length) return { eid, suggestions: [], note: 'No unused points on this controller to choose from.' };
  const out = await ai.askJson({ prompt: prompt(c, missing, cands), maxTokens: 2000 });
  const byKey = {}; cands.forEach(p => { byKey[p.dev + ':' + p.obj] = p; });
  const taken = new Set(), list = [];
  for (const s of (out && out.suggestions) || []) {
    const role = missing.find(r => r[0] === s.role); const p = byKey[String(s.point || '').trim()];
    if (!role || !p || taken.has(p.dev + ':' + p.obj)) continue;
    if (!fits(role[0], role[2], p)) continue;
    taken.add(p.dev + ':' + p.obj);
    list.push({ role: role[0], label: role[1], units: role[2], dev: p.dev, obj: p.obj, name: p.name, value: p.value, text: p.text || null,
      confidence: /^(high|medium|low)$/.test(s.confidence) ? s.confidence : 'low', why: clip(s.why, 200) });
  }
  const order = { high: 0, medium: 1, low: 2 };
  list.sort((a, b) => order[a.confidence] - order[b.confidence]);
  return { eid, name: c.name, missing: missing.map(r => r[0]), suggestions: list };
}

function mount(app, auth) {
  app.post('/api/plant/bas/suggest', auth, async (req, res) => {
    if (!isMgr(req.user)) return res.status(403).json({ error: 'Managers and admins only' });
    const eid = String((req.body || {}).eid || '');
    if (!/^[\w.-]+$/.test(eid)) return res.status(400).json({ error: 'Bad equipment' });
    try { res.json(await suggest(eid)); }
    catch (e) { res.status(e.status || (e instanceof ai.AiError ? 502 : 500)).json({ error: e.message, kind: e.kind || null }); }
  });
}

module.exports = { mount, suggest, context, fits, prompt };
