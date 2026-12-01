/*
 * Floor plans for the zone map, level by level, the way Alerton floor
 * graphics work: each level is a picture (a floor plan, a photo of the
 * Compass graphic, or nothing for a plain grid) with zone pins on it.
 * The app colors each pin by space temperature against setpoint and opens
 * the zone's setpoint control when tapped.
 *
 * Levels and pins are kept per club. Pins hold the equipment id (fcu.<dev>,
 * zone.<dev>, ahu.<dev>) and a position as a fraction of the picture.
 */
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS zone_levels (
  id INTEGER PRIMARY KEY AUTOINCREMENT, building TEXT NOT NULL, name TEXT NOT NULL,
  sort INTEGER DEFAULT 0, image TEXT, img_w INTEGER, img_h INTEGER,
  updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS zone_pins (
  eid TEXT PRIMARY KEY, level_id INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
  label TEXT, updated_by TEXT, updated_at TEXT);
`);

const iso = () => new Date().toISOString();
const MGR = ['admin', 'manager'];
const EID_RE = /^(fcu|zone|ahu|ef|ref)\.[\w-]+$/;
const IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const clamp01 = v => Math.max(0, Math.min(1, +v));

function levels() {
  return db.prepare('SELECT id, building, name, sort, img_w, img_h, image IS NOT NULL AND image<>\'\' has_image, updated_at FROM zone_levels ORDER BY building, sort, id').all()
    .map(l => Object.assign(l, { has_image: !!l.has_image }));
}

function mount(app, auth) {
  const see = req => req.user.role !== 'staff';

  app.get('/api/zones/plan', auth, (req, res) => {
    if (!see(req)) return res.status(403).json({ error: 'Not available for department staff' });
    res.json({ levels: levels(), pins: db.prepare('SELECT eid, level_id, x, y, label FROM zone_pins').all(), can_edit: MGR.includes(req.user.role) });
  });

  // Plan pictures are sent separately and cached by the phone (data changes
  // with updated_at in the query string).
  app.get('/api/zones/levels/:id/image', auth, (req, res) => {
    const l = db.prepare('SELECT image FROM zone_levels WHERE id=?').get(req.params.id);
    if (!l || !l.image) return res.status(404).json({ error: 'No picture for this level' });
    const m = l.image.match(/^data:(image\/\w+);base64,(.*)$/);
    res.set('Content-Type', m[1]).set('Cache-Control', 'private, max-age=604800').send(Buffer.from(m[2], 'base64'));
  });

  app.post('/api/zones/levels', auth, (req, res) => {
    if (!MGR.includes(req.user.role)) return res.status(403).json({ error: 'Only an admin or manager can change floor plans' });
    const b = req.body || {};
    const building = String(b.building || '').trim().slice(0, 60), name = String(b.name || '').trim().slice(0, 60);
    if (!building || !name) return res.status(400).json({ error: 'Give the building and the level name' });
    const img = b.image ? String(b.image) : null;
    if (img && (!IMG_RE.test(img) || img.length > 6e6)) return res.status(400).json({ error: 'Picture must be a JPEG or PNG under about 4 MB' });
    const id = b.id ? parseInt(b.id, 10) : null;
    if (id) {
      const cur = db.prepare('SELECT * FROM zone_levels WHERE id=?').get(id); if (!cur) return res.status(404).json({ error: 'Level not found' });
      db.prepare('UPDATE zone_levels SET building=?, name=?, sort=?, image=?, img_w=?, img_h=?, updated_by=?, updated_at=? WHERE id=?')
        .run(building, name, parseInt(b.sort, 10) || 0, b.clear_image ? null : (img || cur.image), img ? (parseInt(b.img_w, 10) || null) : b.clear_image ? null : cur.img_w,
          img ? (parseInt(b.img_h, 10) || null) : b.clear_image ? null : cur.img_h, req.user.name, iso(), id);
    } else {
      db.prepare('INSERT INTO zone_levels (building, name, sort, image, img_w, img_h, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(building, name, parseInt(b.sort, 10) || 0, img, parseInt(b.img_w, 10) || null, parseInt(b.img_h, 10) || null, req.user.name, iso());
    }
    res.json({ levels: levels() });
  });

  app.delete('/api/zones/levels/:id', auth, (req, res) => {
    if (!MGR.includes(req.user.role)) return res.status(403).json({ error: 'Only an admin or manager can change floor plans' });
    db.prepare('DELETE FROM zone_pins WHERE level_id=?').run(req.params.id);
    db.prepare('DELETE FROM zone_levels WHERE id=?').run(req.params.id);
    res.json({ levels: levels() });
  });

  // Place, move or remove pins. Body: { pins: [{eid, level_id, x, y, label}] } ; level_id null removes.
  app.post('/api/zones/pins', auth, (req, res) => {
    if (!MGR.includes(req.user.role)) return res.status(403).json({ error: 'Only an admin or manager can move zones on the plan' });
    const pins = Array.isArray((req.body || {}).pins) ? req.body.pins.slice(0, 300) : [];
    const up = db.prepare(`INSERT INTO zone_pins (eid, level_id, x, y, label, updated_by, updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(eid) DO UPDATE SET level_id=excluded.level_id, x=excluded.x, y=excluded.y, label=COALESCE(excluded.label, label), updated_by=excluded.updated_by, updated_at=excluded.updated_at`);
    const del = db.prepare('DELETE FROM zone_pins WHERE eid=?');
    const lvl = new Set(db.prepare('SELECT id FROM zone_levels').all().map(r => r.id));
    db.transaction(() => {
      for (const p of pins) {
        if (!p || !EID_RE.test(String(p.eid))) continue;
        if (p.level_id == null) { del.run(p.eid); continue; }
        if (!lvl.has(+p.level_id)) continue;
        up.run(p.eid, +p.level_id, clamp01(p.x), clamp01(p.y), p.label ? String(p.label).slice(0, 40) : null, req.user.name, iso());
      }
    })();
    res.json({ pins: db.prepare('SELECT eid, level_id, x, y, label FROM zone_pins').all() });
  });
}

module.exports = { mount };
