/*
 * Club Autopilot: gets the building ready for each booked event.
 *
 *  1. Readiness check. Every event is matched to rooms, every room to the
 *     equipment that serves it. From 48 hours out the app scores the event
 *     green, yellow or red and lists what to fix.
 *  2. Schedule from the booking. Proposes start and stop times for the units.
 *     A person approves it, which opens a work order. Nothing here writes to
 *     the BAS.
 *  3. Watch. While the event runs, room and equipment problems go to the top
 *     of the alert list.
 *  4. Report after. Comfort, alarms and repairs during the event.
 *
 * 1/2: each thing to fix says what it is worth in the score and what to do
 * next, rooms show where they are headed by the start when the forecast
 * reaches that far, and times that wait for an OK are listed on the screen.
 */
const { db } = require('./db');
const TZ = process.env.TZ_NAME || 'America/Chicago';
const DEMO = /^(1|true|yes)$/i.test(process.env.DEMO_MODE || '');

db.exec(`
CREATE TABLE IF NOT EXISTS ap_rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, building TEXT DEFAULT '',
  target REAL DEFAULT 71, band REAL DEFAULT 3, equip TEXT DEFAULT '[]', active INTEGER DEFAULT 1,
  updated_by TEXT DEFAULT '', updated_at TEXT);
CREATE TABLE IF NOT EXISTS ap_event_rooms (event_id INTEGER NOT NULL, room_id INTEGER NOT NULL, PRIMARY KEY(event_id, room_id));
CREATE TABLE IF NOT EXISTS ap_schedules (
  event_id INTEGER PRIMARY KEY, plan TEXT NOT NULL, approved_by TEXT, approved_at TEXT, wo_id INTEGER);
`);

// Rooms and the units that serve them, from the club's AHU sheet and the BAS
// unit names. Loaded once; edits in the app are kept.
const SEED = [
  ['Ballroom', 'Clubhouse', ['ahu.101101']], ['Garden Room', 'Clubhouse', ['ahu.101104', 'ahu.101109']],
  ['Terrace Room', 'Clubhouse', ['ahu.101111']], ['Centennial Bar', 'Clubhouse', ['ahu.101104']],
  ['Presidents Lounge', 'Clubhouse', ['ahu.101104']], ['Adams Room', 'Clubhouse', ['ahu.101103']],
  ['Washington Room', 'Clubhouse', ['ahu.101103']], ['Jefferson Room', 'Clubhouse', ['ahu.101103']],
  ['Mixed Grill', 'Clubhouse', ['ahu.101110', 'ahu.101105']], ["Men's Bar", 'Clubhouse', ['ahu.101110']],
  ['Main Kitchen', 'Clubhouse', ['ahu.101107']], ['Pro Shop', 'Golf Shop', ['ahu.101106']],
  ['Commons', 'Fitness Center', ['ahu.201101']]
];
if (!/^(none|auto)$/i.test(process.env.SITE_DATA || '') && !db.prepare('SELECT COUNT(*) c FROM ap_rooms').get().c) {
  const ins = db.prepare('INSERT INTO ap_rooms (name, building, equip, updated_by) VALUES (?,?,?,?)');
  db.transaction(() => SEED.forEach(r => ins.run(r[0], r[1], JSON.stringify(r[2]), 'AHU sheet')))();
}

/* ---------- time, in the club's own time zone ---------- */
const localNow = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
};
const wall = (date, time) => { const [y, m, d] = date.split('-').map(Number); const [h, n] = (/^\d\d?:\d\d$/.test(time || '') ? time : '00:00').split(':').map(Number); return Date.UTC(y, m - 1, d, h, n); };
const HOUR = 3600e3;
const span = e => {
  const start = wall(e.start_date, e.start_time || '08:00'); let end = wall(e.end_date || e.start_date, e.end_time || '22:00');
  if (end <= start) end += 24 * HOUR; // runs past midnight
  return { start, end };
};
const toUtcIso = w => new Date(w + (Date.now() - localNow())).toISOString();
const wallStr = w => new Date(w).toISOString().slice(0, 16).replace('T', ' ');

/* ---------- rooms ---------- */
const rooms = () => db.prepare('SELECT * FROM ap_rooms WHERE active=1 ORDER BY building, name').all().map(r => Object.assign(r, { equip: JSON.parse(r.equip || '[]') }));
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '');
function roomsFor(ev, all) {
  const set = db.prepare('SELECT room_id FROM ap_event_rooms WHERE event_id=?').all(ev.id).map(r => r.room_id);
  if (set.length) return { list: all.filter(r => set.includes(r.id)), how: 'set' };
  const text = ' ' + norm([ev.title, ev.notes, ev.buildings].join(' ')) + ' ';
  const named = all.filter(r => text.includes(' ' + norm(r.name).replace(/ room$/, '') + ' ') || text.includes(' ' + norm(r.name) + ' '));
  return { list: named, how: named.length ? 'matched' : 'none' };
}

/* ---------- live data, shared by every event for 20 seconds ---------- */
let snap = { at: 0 };
function snapshot() {
  if (Date.now() - snap.at < 20000) return snap;
  const s = { at: Date.now(), live: false, last_ts: null, units: {}, alarms: [], sample: false, kitchen: null, ls: null };
  try {
    const P = require('./plant').status();
    s.live = P.live; s.last_ts = P.last_ts; s.alarms = P.alarms || [];
    P.ahus.forEach(a => { s.units['ahu.' + a.dev] = { tag: a.tag, name: a.name, building: a.building, v: a.values || {} }; });
    P.equip.filter(e => ['fcu', 'zone'].includes(e.kind)).forEach(e => { s.units[e.id] = { tag: e.tag, name: e.name, building: e.building, v: e.values || {} }; });
  } catch (e) { console.log('  Autopilot: plant data not read: ' + e.message); }
  if (DEMO && !s.live) {
    const mg = db.prepare("SELECT id FROM events WHERE title='Member-Guest Invitational' AND notes='Sample event'").get();
    if (mg && !db.prepare('SELECT 1 FROM ap_event_rooms WHERE event_id=?').get(mg.id)) db.prepare("INSERT INTO ap_event_rooms SELECT ?, id FROM ap_rooms WHERE name IN ('Garden Room','Terrace Room','Mixed Grill')").run(mg.id);
    // Demo server with no gateway: made-up readings, always labeled as sample.
    s.sample = true; s.live = true;
    const T = { 'ahu.101101': [70.6, 1], 'ahu.101104': [74.9, 1], 'ahu.101109': [71.2, 1], 'ahu.101111': [70.1, 1] };
    Object.entries(s.units).forEach(([k, u]) => { const t = T[k] || [71.4, 1]; u.v = { occ: t[1], fan_cmd: 1, fan_status: 1, space: t[0], chw_vlv: k === 'ahu.101104' ? 100 : 34, hw_vlv: 0, cd: 55, cd_sp: 55 }; });
  }
  try { s.kitchen = require('./round2').kitchenState(); } catch (e) { /* optional */ }
  try { s.ls = require('./lifesafety').lsState(); } catch (e) { /* optional */ }
  return (snap = s);
}

/* What a room should read when the doors open, from the 12-hour forecast. */
let fcx = { at: 0, c: null };
function atDoors(id, start) {
  const t = Date.parse(toUtcIso(start)), now = Date.now(); if (t <= now || t - now > 12 * HOUR) return null;
  try {
    const F = require('./forecast'); if (now - fcx.at > 60000) fcx = { at: now, c: F.context() };
    const p = F.predict(id + '.space', fcx.c); if (p.state !== 'ok') return null;
    const L = [[now, p.now, 0]].concat(p.points), i = L.findIndex(x => x[0] >= t); if (i < 1) return null;
    const a = L[i - 1], b = L[i], k = (t - a[0]) / (b[0] - a[0]), r1 = x => Math.round(x * 10) / 10;
    return { v: r1(a[1] + (b[1] - a[1]) * k), band: r1(Math.max(a[2], b[2])) };
  } catch (e) { return null; }
}
/* The next step for each kind of problem. */
const NEXT = { rooms: '', map: 'Link its unit in the room map.', pm: 'Do the PM before the event, or move it past it.', kitchen: 'Check the box and log a new reading.', lifesafety: 'Put the device back in service, or set up a fire watch if the code calls for one.', event: 'Move the work or warn the crew.' };
const points = L => { const red = L.filter(i => i.level === 'red').length, yel = L.length - red; return Math.max(0, 100 - Math.min(80, red * 30) - Math.min(35, yel * 7)); };

/* ---------- 1. readiness ---------- */
const FOOD = /wedding|banquet|party|dinner|reception|brunch|lunch|open house|member event|holiday/i;
function readiness(ev, all) {
  const S = snapshot(), now = localNow(), { start, end } = span(ev);
  const hours = (start - now) / HOUR, phase = now >= end ? 'done' : now >= start ? 'live' : hours <= 48 ? 'check' : 'ahead';
  const m = roomsFor(ev, all), issues = [], checks = [];
  const add = (level, title, detail, extra) => issues.push(Object.assign({ level, title, detail: detail || '' }, extra || {}));
  const ok = (name, good, note) => checks.push({ name, ok: good, note: note || '' });
  const eids = [...new Set(m.list.flatMap(r => r.equip))], tags = eids.map(id => (S.units[id] || {}).tag).filter(Boolean);

  if (!m.list.length) add('yellow', 'No room picked for this event', 'Pick the rooms so the app can check the units that serve them.', { act: 'rooms' });
  const noEq = m.list.filter(r => !r.equip.length);
  noEq.forEach(r => add('yellow', `${r.name} has no unit linked`, 'Link the air handler or fan coil in the room map.', { act: 'map' }));

  // air side
  if (eids.length) {
    let bad = 0;
    if (!S.live) { add('yellow', "Can't confirm the air handlers", S.last_ts ? 'The BAS gateway stopped reporting.' : 'No live BAS readings.'); bad++; }
    else eids.forEach(id => {
      const u = S.units[id]; if (!u) return;
      const v = u.v, rs = m.list.filter(r => r.equip.includes(id));
      const known = Object.values(v).some(x => x != null);
      if (!known) { bad++; add('yellow', `${u.tag} is not reporting`, 'No readings from this unit.', { next: 'Check the controller has power and is on the network.' }); return; }
      const cmd = v.fan_cmd, st = v.fan_status, running = st != null ? st >= 1 : cmd != null ? cmd >= 1 : null;
      if (cmd != null && cmd >= 1 && st === 0) { bad++; add('red', `${u.tag} fan is called on but not running`, rs.map(r => r.name).join(', '), { tag: u.tag, next: 'Check the disconnect, overload, belt and status switch.' }); }
      else if (phase === 'live' && running === false) { bad++; add('red', `${u.tag} is off during the event`, rs.map(r => r.name).join(', '), { tag: u.tag, next: 'Put it in occupied in Compass, then see that the fan starts.' }); }
      // A room drifts when its unit is off, so temperature only counts while running.
      if (running && v.space != null) rs.forEach(r => {
        const d = v.space - r.target; if (Math.abs(d) <= r.band) return; bad++;
        add(Math.abs(d) > r.band * 2 || phase === 'live' ? 'red' : 'yellow', `${r.name} is ${Math.round(v.space * 10) / 10}°F, target ${r.target}°F`,
          d > 0 ? (v.chw_vlv >= 95 ? `${u.tag} chilled water valve is wide open and not keeping up.` : `${u.tag} is running warm.`) : `${u.tag} is running cold.`, { tag: u.tag, next: d > 0 ? (v.chw_vlv >= 95 ? 'Check the coil, the filter and chilled water to this unit.' : 'Check its setpoint and that the cooling valve is opening.') : 'Check its setpoint and that the heating valve is opening.' });
      });
    });
    S.alarms.filter(a => tags.includes(a.equipment)).forEach(a => {
      if (issues.some(i => i.tag === a.equipment && /fan/.test(i.title) && a.rule.endsWith('.fan'))) return;
      bad++; add(a.level === 'critical' ? 'red' : 'yellow', a.title, a.detail, { tag: a.equipment, alarm: a.id, wo: a.wo_open === false ? undefined : a.wo_id || undefined });
    });
    ok('Air handlers', !bad, tags.join(', '));
  }
  // plant: chiller, tower, boilers, pumps serve every room
  const pl = S.alarms.filter(a => !/^(ahu|fcu|ef|ref|zone)\./.test(a.rule));
  pl.forEach(a => add(a.level === 'critical' ? 'red' : 'yellow', a.title, a.detail, { alarm: a.id, wo: a.wo_open === false ? undefined : a.wo_id || undefined, plant: 1 }));
  if (S.live) ok('Central plant', !pl.length, S.sample ? 'Sample data' : '');

  // open repairs and overdue PM on the units
  if (tags.length) {
    const q = tags.map(() => '?').join(',');
    const wos = db.prepare(`SELECT w.id, w.title, w.priority, u.apt FROM work_orders w JOIN units u ON u.id=w.unit_id
      WHERE w.status IN ('new','open','in_progress','on_hold') AND w.source!='pm' AND u.apt IN (${q})`).all(...tags);
    // A work order opened for something already on this list covers it, not adds to it.
    wos.filter(w => { const i = issues.find(x => !x.wo && x.tag === w.apt && x.title.slice(0, 120) === w.title); if (i) i.wo = w.id; return !i; }).forEach(w => add(w.priority === 'emergency' ? 'red' : 'yellow', `Open repair on ${w.apt}: ${w.title}`, '', { wo: w.id, tag: w.apt }));
    const pms = db.prepare(`SELECT p.title, p.next_due, u.apt FROM pm_tasks p JOIN units u ON u.id=p.unit_id WHERE p.active=1 AND date(p.next_due) < date(?) AND u.apt IN (${q})`).all(new Date(now).toISOString().slice(0, 10), ...tags);
    if (pms.length) add('yellow', `${pms.length} overdue PM on ${[...new Set(pms.map(p => p.apt))].join(', ')}`, pms.slice(0, 3).map(p => p.title).join(' · '), { act: 'pm' });
    ok('Repairs and PM', !wos.length && !pms.length);
  }
  // kitchen, when there is food
  if (FOOD.test(ev.kind + ' ' + ev.title) && S.kitchen) {
    const out = (S.kitchen.points || []).filter(p => p.last && p.last.ok === 0);
    out.forEach(p => add('red', `${p.name} logged ${p.last.reading}°F, out of range`, p.location || '', { act: 'kitchen', tag: p.apt || undefined }));
    ok('Kitchen', !out.length);
  }
  // life safety in the same building
  if (S.ls) {
    const bl = new Set([...m.list.map(r => r.building), ...(ev.buildings || '').split(',').map(x => x.trim())].filter(Boolean));
    const f = (S.ls.devices || []).filter(d => d.failed && bl.has(d.building));
    if (f.length) add('yellow', `${f.length} life safety device${f.length > 1 ? 's' : ''} out of service`, f.slice(0, 4).map(d => d.tag).join(', '), { act: 'lifesafety' });
    ok('Life safety', !f.length);
  }
  const clash = (ev.conflicts || []).filter(c => c.type !== 'kitchen' && c.type !== 'lifesafety');
  if (clash.length) add('yellow', `${clash.length} job${clash.length > 1 ? 's' : ''} scheduled during the event`, [...new Set(clash.map(c => c.title))].slice(0, 3).join(' · '), { act: 'event' });
  ok('No work in the way', !clash.length);

  const seen = new Set(), list = issues.filter(i => { const k = i.wo ? 'w' + i.wo : i.title; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (a.level === 'red' ? 0 : 1) - (b.level === 'red' ? 0 : 1));
  const red = list.filter(i => i.level === 'red').length, yel = list.length - red;
  const score = points(list);
  list.forEach(i => { i.worth = points(list.filter(x => x !== i)) - score; if (!i.next) i.next = NEXT[i.act] || ''; });
  return { phase, hours: Math.round(hours * 10) / 10, status: red ? 'red' : yel ? 'yellow' : 'green', score, issues: list, checks,
    rooms: m.list.map(r => ({ id: r.id, name: r.name, target: r.target, band: r.band, units: r.equip.map(id => { const u = S.units[id]; return u ? { id, tag: u.tag, space: u.v.space != null ? u.v.space : null, on: u.v.fan_status != null ? u.v.fan_status >= 1 : u.v.fan_cmd != null ? u.v.fan_cmd >= 1 : null, doors: S.live && !S.sample && phase === 'check' ? atDoors(id, start) : null } : { id, tag: id }; }) })), matched: m.how, sample: S.sample, bas_live: S.live && !S.sample };
}

/* ---------- 2. schedule from the booking ---------- */
function plan(ev, all) {
  const m = roomsFor(ev, all), S = snapshot(), { start, end } = span(ev);
  let lead = 2, why = 'Two hours before the event, to cover setup.';
  try {
    const w = require('./weather').view(); const p = (w.periods || []).filter(x => x.start && x.start.slice(0, 10) === ev.start_date).map(x => x.temp);
    if (p.length && Math.min(...p) <= 32) { lead = 3; why = `Three hours before, because it will be ${Math.min(...p)}°F that day.`; }
    else if (p.length && Math.max(...p) >= 90) { lead = 3; why = `Three hours before, because it will be ${Math.max(...p)}°F that day.`; }
  } catch (e) { /* no forecast */ }
  const units = {}; m.list.forEach(r => r.equip.forEach(id => { const u = S.units[id]; if (u) (units[u.tag] = units[u.tag] || { tag: u.tag, rooms: [], target: r.target }).rooms.push(r.name); }));
  return { on: wallStr(start - lead * HOUR), off: wallStr(end + HOUR / 2), lead, why, units: Object.values(units) };
}

/* ---------- 4. report after ---------- */
function report(ev, all) {
  const m = roomsFor(ev, all), S = snapshot(), { start, end } = span(ev), a = toUtcIso(start), b = toUtcIso(end);
  const rs = m.list.map(r => {
    const vals = r.equip.flatMap(id => db.prepare('SELECT value FROM plant_readings WHERE key=? AND ts BETWEEN ? AND ? AND value IS NOT NULL').all(id + '.space', a, b).map(x => x.value)).filter(x => x > 30 && x < 120);
    return { name: r.name, target: r.target, n: vals.length, low: vals.length ? Math.min(...vals) : null, high: vals.length ? Math.max(...vals) : null,
      comfort: vals.length ? Math.round(100 * vals.filter(x => Math.abs(x - r.target) <= r.band).length / vals.length) : null };
  });
  const tags = new Set(m.list.flatMap(r => r.equip).map(id => (S.units[id] || {}).tag));
  // Repeats counted once, and an alarm already on when the event began is in it too.
  const G = require('./alarmgroup'), rows = db.prepare('SELECT id, title, detail, level, equipment, rule, started_at, cleared_at, wo_id FROM plant_alarms WHERE started_at<=? AND (cleared_at IS NULL OR cleared_at>=?) ORDER BY started_at').all(b, a)
    .filter(x => !require('./sensors').ignored(x.rule)).filter(x => tags.has(x.equipment) || !/^(ahu|fcu|ef|ref|zone)\./.test(x.rule));
  const alarms = G.rollup(G.condense(rows, { start: a, end: b })).map(x => ({ title: x.title, detail: x.units ? G.unitsText(x) : x.detail, level: x.level, equipment: x.equipment, count: x.count, minutes: Math.round(x.minutes), started_at: x.first, last_at: x.last, cleared_at: x.active ? null : x.last_cleared }));
  const bl = (ev.buildings || '').split(',').map(x => x.trim()).filter(Boolean);
  const wos = db.prepare(`SELECT id, title, priority, status, building FROM work_orders WHERE source!='pm' AND merged_into IS NULL AND datetime(created_at) BETWEEN datetime(?) AND datetime(?)`).all(a, b).filter(w => !bl.length || bl.includes(w.building));
  return { rooms: rs, alarms, alarm_times: rows.length, wos };
}

/* ---------- screens ---------- */
const evRow = id => db.prepare('SELECT * FROM events WHERE id=?').get(id);
function list(days) {
  const all = rooms();
  return require('./round2').upcomingEvents(days || 45).filter(e => e.kind !== 'Closure').map(e => {
    const r = readiness(e, all), s = db.prepare('SELECT approved_by, approved_at, wo_id FROM ap_schedules WHERE event_id=?').get(e.id);
    // Times for anything in the next week that nobody has approved yet.
    const p = !s && r.phase !== 'live' && r.phase !== 'done' && r.hours <= 168 && r.rooms.length ? plan(e, all) : null;
    return Object.assign({ plan: p && p.units.length ? p : null, id: e.id, title: e.title, kind: e.kind, start_date: e.start_date, end_date: e.end_date, start_time: e.start_time, end_time: e.end_time, guests: e.guests, buildings: e.buildings, schedule: s || null }, r);
  });
}
function alerts(user) {
  if (!user || user.role === 'staff') return [];
  try {
    return list(3).filter(e => (e.phase === 'check' || e.phase === 'live') && e.status !== 'green').map(e => ({
      level: e.status === 'red' ? 'critical' : 'warn', kind: 'autopilot',
      title: e.phase === 'live' ? `${e.title}: ${e.issues[0].title}` : `${e.title} is ${e.status === 'red' ? 'not ready' : 'almost ready'}`,
      detail: e.phase === 'live' ? 'Happening now' : `${e.issues.length} item${e.issues.length > 1 ? 's' : ''} to clear · ${e.issues[0].title}`, go: { tab: 'autopilot', event: e.id } }));
  } catch (e) { return []; }
}

function mount(app, auth) {
  const mgr = q => ['admin', 'manager'].includes(q.user.role), work = q => mgr(q) || q.user.role === 'tech';
  const no = (res, m) => res.status(403).json({ error: m });
  app.get('/api/autopilot', auth, (req, res) => {
    if (req.user.role === 'staff') return no(res, 'Not available for department staff');
    const all = rooms(), today = new Date(localNow()).toISOString().slice(0, 10);
    const past = db.prepare(`SELECT id, title, kind, start_date, end_date, start_time, end_time, guests, buildings FROM events WHERE date(end_date) < date(?) AND date(end_date) >= date(?, '-21 days') ORDER BY end_date DESC LIMIT 8`).all(today, today);
    const S = snapshot();
    res.json({ events: list(45), past, rooms: all, sample: S.sample, live: S.live && !S.sample, last_ts: S.last_ts, can_map: mgr(req), can_work: work(req),
      units: Object.entries(S.units).map(([id, u]) => ({ id, tag: u.tag, name: u.name })) });
  });
  app.get('/api/autopilot/events/:id', auth, (req, res) => {
    if (req.user.role === 'staff') return no(res, 'Not available for department staff');
    const e0 = evRow(req.params.id); if (!e0) return res.status(404).json({ error: 'Event not found' });
    const e = require('./round2').upcomingEvents(400).find(x => x.id === e0.id) || Object.assign(e0, { conflicts: [] }), all = rooms();
    const r = readiness(e, all), s = db.prepare('SELECT * FROM ap_schedules WHERE event_id=?').get(e.id);
    res.json(Object.assign({}, e, r, { plan: s ? JSON.parse(s.plan) : plan(e, all), schedule: s ? { approved_by: s.approved_by, approved_at: s.approved_at, wo_id: s.wo_id } : null,
      report: r.phase === 'done' || r.phase === 'live' ? report(e, all) : null }));
  });
  app.put('/api/autopilot/events/:id/rooms', auth, (req, res) => {
    if (!work(req)) return no(res, 'Your role can view this but not change it');
    const e = evRow(req.params.id); if (!e) return res.status(404).json({ error: 'Event not found' });
    const ids = (Array.isArray((req.body || {}).rooms) ? req.body.rooms : []).map(Number).filter(n => db.prepare('SELECT 1 FROM ap_rooms WHERE id=?').get(n));
    db.transaction(() => { db.prepare('DELETE FROM ap_event_rooms WHERE event_id=?').run(e.id); ids.forEach(n => db.prepare('INSERT OR IGNORE INTO ap_event_rooms VALUES (?,?)').run(e.id, n)); })();
    res.json({ ok: true });
  });
  app.post('/api/autopilot/events/:id/approve', auth, (req, res) => {
    if (!work(req)) return no(res, 'Your role can view this but not change it');
    const e = evRow(req.params.id); if (!e) return res.status(404).json({ error: 'Event not found' });
    const old = db.prepare('SELECT wo_id FROM ap_schedules WHERE event_id=?').get(e.id); if (old) return res.json({ ok: true, wo_id: old.wo_id });
    const p = plan(e, rooms()); if (!p.units.length) return res.status(400).json({ error: 'Pick the rooms for this event first' });
    const due = new Date(Math.max(localNow(), wall(p.on.slice(0, 10), '00:00') - 24 * HOUR)).toISOString().slice(0, 10);
    const id = db.transaction(() => {
      const w = db.prepare(`INSERT INTO work_orders (building, location, title, description, category, priority, status, source, due_date, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .run((e.buildings || '').split(',')[0].trim() || 'Clubhouse', '', `Set BAS schedule: ${e.title}`.slice(0, 160),
          `Approved in Autopilot by ${req.user.name}.\nOccupied from ${p.on} to ${p.off}.\n${p.units.map(u => `${u.tag} (${u.rooms.join(', ')}), ${u.target}°F`).join('\n')}\nAdd it in Compass as an exception for this date, then close this.`,
          'HVAC', 'normal', 'open', 'manual', due, req.user.name).lastInsertRowid;
      db.prepare('INSERT INTO ap_schedules (event_id, plan, approved_by, approved_at, wo_id) VALUES (?,?,?,?,?)').run(e.id, JSON.stringify(p), req.user.name, new Date().toISOString(), w);
      return w;
    })();
    res.json({ ok: true, wo_id: id });
  });
  const roomIn = b => ({ name: String(b.name || '').trim().slice(0, 80), building: String(b.building || '').trim().slice(0, 80), target: Math.min(80, Math.max(60, +b.target || 71)), band: Math.min(8, Math.max(1, +b.band || 3)),
    equip: JSON.stringify((Array.isArray(b.equip) ? b.equip : []).filter(x => /^(ahu|fcu|zone)\.[\w-]+$/.test(x)).slice(0, 20)) });
  app.post('/api/autopilot/rooms', auth, (req, res) => {
    if (!mgr(req)) return no(res, 'Only a manager can change the room map');
    const f = roomIn(req.body || {}); if (!f.name) return res.status(400).json({ error: 'Room name is required' });
    const id = +(req.body || {}).id, by = req.user.name, at = new Date().toISOString();
    if (id) db.prepare('UPDATE ap_rooms SET name=@name, building=@building, target=@target, band=@band, equip=@equip, updated_by=@by, updated_at=@at WHERE id=@id').run(Object.assign(f, { id, by, at }));
    else db.prepare('INSERT INTO ap_rooms (name, building, target, band, equip, updated_by, updated_at) VALUES (@name,@building,@target,@band,@equip,@by,@at)').run(Object.assign(f, { by, at }));
    res.json({ ok: true });
  });
  app.delete('/api/autopilot/rooms/:id', auth, (req, res) => {
    if (!mgr(req)) return no(res, 'Only a manager can change the room map');
    db.prepare('UPDATE ap_rooms SET active=0 WHERE id=?').run(req.params.id); res.json({ ok: true });
  });
}
module.exports = { mount, alerts, readiness, roomsFor, span, toUtcIso };
