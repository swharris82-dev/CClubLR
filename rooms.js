/*
 * Rooms: the layout behind Plant > Air side > Rooms, and the names people
 * give rooms the BAS only knows by number.
 *
 * The layout is loaded from a file by an admin or manager and kept in the
 * club's database. It is never part of this code: the repository is public
 * and the layout shows a real building. Only signed-in people who can see
 * the plant can read it.
 *
 * File format: { "levels": [ { "name", "w", "h",
 *   "foot":  [[[x,y],...]],  outside walls
 *   "porch": [[[x,y],...]],  outdoor and unconditioned parts (optional)
 *   "walls": [[[x,y],...]],  inside walls as open lines (optional)
 *   "rooms": [ { "eid": "zone.<device>", "name", "shapes": [[[x,y],...]], "at": [x,y] } ],
 *   "notes": [ { "text", "at": [x,y] } ] } ] }
 */
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS room_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sort INTEGER NOT NULL, data TEXT NOT NULL,
  updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS room_names (
  eid TEXT PRIMARY KEY, name TEXT NOT NULL, updated_by TEXT, updated_at TEXT);
`);

const MGR = ['admin', 'manager'];
const EID_RE = /^(fcu|zone|ahu|dev)\.[\w-]{1,40}$/;
const MAX_LEVELS = 8, MAX_ITEMS = 400, MAX_PTS = 120;
const iso = () => new Date().toISOString();
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/* Keeps only numbers inside the drawing and short plain text, so nothing else
   in the file can reach a screen. Throws a sentence the person can act on. */
function cleanLevel(l, i) {
  const name = text(l && l.name, 40), w = Math.round(+(l && l.w)), h = Math.round(+(l && l.h));
  if (!name) throw new Error(`Floor ${i + 1} has no name`);
  if (!(w >= 100 && w <= 20000 && h >= 100 && h <= 20000)) throw new Error(`${name} has no usable size`);
  const pt = p => Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number' && isFinite(n))
    ? [Math.round(Math.max(0, Math.min(w, p[0])) * 10) / 10, Math.round(Math.max(0, Math.min(h, p[1])) * 10) / 10] : null;
  const line = (v, min) => { const a = Array.isArray(v) ? v.slice(0, MAX_PTS).map(pt) : []; return a.length >= min && a.every(Boolean) ? a : null; };
  const lines = (v, min) => (Array.isArray(v) ? v.slice(0, MAX_ITEMS) : []).map(x => line(x, min)).filter(Boolean);
  const seen = new Set(), rooms = [];
  for (const r of Array.isArray(l.rooms) ? l.rooms.slice(0, MAX_ITEMS) : []) {
    const eid = String((r && r.eid) || ''), shapes = lines(r && r.shapes, 3);
    if (!EID_RE.test(eid) || !shapes.length || seen.has(eid)) continue;
    seen.add(eid);
    rooms.push({ eid, name: text(r.name, 40), shapes, at: pt(r.at) });
  }
  if (!rooms.length) throw new Error(`${name} has no rooms in it`);
  const notes = (Array.isArray(l.notes) ? l.notes.slice(0, 40) : []).map(n => ({ text: text(n && n.text, 40), at: pt(n && n.at) })).filter(n => n.text && n.at);
  return { name, w, h, foot: lines(l.foot, 3), porch: lines(l.porch, 3), walls: lines(l.walls, 2), rooms, notes };
}

const levels = () => db.prepare('SELECT id, data, updated_at FROM room_plans ORDER BY sort, id').all()
  .map(r => Object.assign(JSON.parse(r.data), { id: r.id, updated_at: r.updated_at }));
const names = () => Object.fromEntries(db.prepare('SELECT eid, name FROM room_names').all().map(r => [r.eid, r.name]));
const out = user => ({ levels: levels(), names: names(), can_edit: MGR.includes(user.role) });

function mount(app, auth) {
  const mgr = (req, res, next) => MGR.includes(req.user.role) ? next() : res.status(403).json({ error: 'Only an admin or manager can change the floor plan or room names' });

  app.get('/api/rooms/plan', auth, (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    res.set('Cache-Control', 'private, no-store').json(out(req.user));
  });

  // Replaces every floor with the ones in the file. Room names typed in the
  // app live in their own table and are not touched.
  app.post('/api/rooms/plan', auth, mgr, (req, res) => {
    const L = (req.body || {}).levels;
    if (!Array.isArray(L) || !L.length) return res.status(400).json({ error: "This file isn't a floor plan for this app" });
    if (L.length > MAX_LEVELS) return res.status(400).json({ error: `A floor plan can have up to ${MAX_LEVELS} floors` });
    let clean;
    try { clean = L.map(cleanLevel); } catch (e) { return res.status(400).json({ error: e.message }); }
    const ins = db.prepare('INSERT INTO room_plans (sort, data, updated_by, updated_at) VALUES (?,?,?,?)');
    db.transaction(() => {
      db.prepare('DELETE FROM room_plans').run();
      clean.forEach((l, i) => ins.run(i, JSON.stringify(l), req.user.name, iso()));
    })();
    res.json(out(req.user));
  });

  app.delete('/api/rooms/plan', auth, mgr, (req, res) => {
    db.prepare('DELETE FROM room_plans').run();
    res.json(out(req.user));
  });

  // An empty name goes back to the one from the plan or the BAS.
  app.post('/api/rooms/name', auth, mgr, (req, res) => {
    const eid = String((req.body || {}).eid || ''), name = text((req.body || {}).name, 40);
    if (!EID_RE.test(eid)) return res.status(400).json({ error: 'Room not found' });
    if (name) db.prepare(`INSERT INTO room_names (eid, name, updated_by, updated_at) VALUES (?,?,?,?)
      ON CONFLICT(eid) DO UPDATE SET name=excluded.name, updated_by=excluded.updated_by, updated_at=excluded.updated_at`).run(eid, name, req.user.name, iso());
    else db.prepare('DELETE FROM room_names WHERE eid=?').run(eid);
    res.json(out(req.user));
  });
}

module.exports = { mount, cleanLevel };
