/**
 * Filters: one screen for every unit that takes a filter.
 *
 * Each unit shows its filter size and count, where it is, and when it is due.
 * One tap logs a change: it closes (or opens and closes) the unit's filter PM
 * work order, writes the equipment history, and rolls the next due date.
 *
 * Sizes live on the unit record (system_meta.filter_list, and filter_size as
 * text so PM parts kits keep working). The schedule is the unit's filter PM
 * in pm_tasks, so it shows up in Work > PM and on the Today screen as before.
 *
 * loadFilters() runs on every server start. It adds units that are missing,
 * fills in filter sizes only where none were entered, and adds a filter PM
 * to units that have none. It never overwrites anything edited in the app.
 */
const { db, getOrCreateUnit } = require('./db');

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date((d || today()) + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const SOON = 14;

const AHU = 'Air handling unit (AHU)', FCU = 'Fan coil unit (hot / chilled water)', PKG = 'Rooftop / package unit',
  SPLIT = 'Split system / air handler', MINI = 'Ductless mini-split';

// From the CCLR filter survey (field walks Oct to Nov 2026, ASO reports, Bruce's sheets).
// f: [[size, count], ...]. ok: size checked in the field. last: last change on record.
const LIST = [
  { tag: 'AHU-1', f: [['18x24x2', 8]], every: 90, note: 'Size from ASO. Filter door says 4 x 24x38x2. Measure the rack.' },
  { tag: 'AHU-2', f: [['16x24x2', 8]], ok: true, every: 90 },
  { tag: 'AHU-3', f: [['16x24x2', 6]], ok: true, every: 90, note: 'Rack marked 3-24x32x2. Two 16x24 per opening.' },
  { tag: 'AHU-4', f: [['15x25x2', 8]], ok: true, every: 90, note: '16x24x2 with a wood shim is in there now. Wrong size, replace with 15x25x2.' },
  { tag: 'AHU-5', f: [['20x25x2', 4], ['18x25x2', 4]], ok: true, every: 90, note: 'Two sizes in one bank.' },
  { tag: 'AHU-6', f: [['20x25x2', 4]], ok: true, every: 90, last: '2026-10-29', note: 'Reset the BAS runtime counter after each change.' },
  { tag: 'AHU-7', f: [['16x16x2', 18]], ok: true, every: 60, note: 'Kitchen unit. Shorter interval for grease.' },
  { tag: 'AHU-9', f: [['16x24x2', 8]], every: 90, note: 'Size from ASO. Location not found yet.' },
  { tag: 'AHU-10', f: [['20x25x2', 3]], every: 90, note: 'Size from ASO.' },
  { tag: 'AHU-11', f: [['18x25x2', 6]], ok: true, every: 90, last: '2026-03-20', note: 'Counter likely not reset after the 3/20 change.' },
  { tag: 'DOAS-1', alias: ['DOASU', 'COMMONS DOASU', 'DOASU-1', 'AHU-1 DOASU', 'COMMONS AHU-1'], building: 'Commons', type: AHU,
    serves: 'Commons (dedicated outside air)', model: 'York XI-051X045', f: [['16x20x2', 8]], every: 90, note: 'Check for a second filter bank. BAS filter DP reads 0.00.' },
  { tag: 'TENNIS-AHU-1', alias: ['TENNIS SHOP AHU 1', 'TENNIS AHU-1', 'TPS-AHU-1'], building: 'Indoor Tennis Center', type: SPLIT,
    serves: 'Tennis pro shop', model: 'Lennox CBA25UH-048', f: [['18x20x1', 1]], ok: true, every: 60, last: '2026-10-29' },
  { tag: 'TENNIS-AHU-2', alias: ['TENNIS SHOP AHU 2', 'TENNIS AHU-2', 'TPS-AHU-2'], building: 'Indoor Tennis Center', type: SPLIT,
    serves: 'Tennis pro shop', model: 'CBX32M-036', f: [], every: 60, last: '2026-10-29', note: 'Changed 10/29. Size and count not written down.' },
  { tag: 'LENNOX-ATTIC', alias: ['CBX32M-018', 'LENNOX CBX32M'], building: 'Clubhouse', type: SPLIT,
    serves: 'Not known yet', location: 'Attic, under the Nucor Arkansas duct.', model: 'Lennox CBX32M-018/024', f: [], every: 90 },
  { tag: 'BUBBLE-1', alias: ['BUBBLE UNIT 1', 'TENNIS RTU-1', 'RTU-TN-1'], building: 'Tennis Dome', type: PKG,
    serves: 'Tennis bubble', model: 'Trane TCH360 (30 ton Voyager)', f: [['20x20x2', 16]], every: 90, note: 'Size from the Trane spec sheet. Verify at the rack.' },
  { tag: 'BUBBLE-2', alias: ['BUBBLE UNIT 2', 'TENNIS RTU-2', 'RTU-TN-2'], building: 'Tennis Dome', type: PKG,
    serves: 'Tennis bubble', model: 'Trane', f: [], every: 90, note: 'Probably the same as Bubble 1 (16 x 20x20x2). Check the nameplate.' },
  { tag: 'AC-7', alias: ['AC7'], type: PKG, model: 'Trane package unit', f: [], every: 90 },
  { tag: 'GOLF-RR-1', alias: ['GOLF COURSE RESTROOM'], building: 'Golf Course', type: PKG,
    serves: 'Golf course restroom', model: 'Trane 4WCC3018A1000AA', f: [], every: 90 },
  { tag: 'MAINT-AHU', alias: ['MAINTENANCE SHOP AHU', 'MAINT SHOP AHU'], type: SPLIT, serves: 'Maintenance shop',
    model: 'Rheem RH1T6024STANJA', f: [], every: 90, note: 'The schedule board also lists a Rheem in the attic above the office. May be this same unit.' },
  { tag: 'MS-POOL', alias: ['POOL CAFE MINI SPLIT', 'POOL CAFE AH1'], building: 'Pool Pavilion', type: MINI,
    serves: 'Pool cafe', model: 'Mitsubishi MSZ-HM18NA', f: [], wash: true, every: 30 },
  { tag: 'MS-LAUNDRY', alias: ['LAUNDRY MINI SPLIT'], type: MINI, serves: 'Laundry', model: 'Mitsubishi MSZ-HM18NA', f: [], wash: true, every: 30 },
  { tag: 'FCU-1', building: 'Family & Teen Center', type: FCU, serves: 'Youth Center', model: 'Greenheck LFC-30-FC-10', f: [], every: 90, note: 'May be the same unit as YC-AHU-1 on the AHU sheet.' },
  { tag: 'FCU-2', type: FCU, serves: 'Laundry', model: 'Greenheck LFC-25-FC-7', f: [], every: 90 },
  { tag: 'FCU-3', building: 'Pool Pavilion', type: FCU, serves: 'Pool side cafe', model: 'Greenheck LFC-50-FC-30', f: [], every: 90 },
  { tag: 'FCU-4', building: 'Clubhouse', type: FCU, serves: 'Pastry', model: 'Greenheck LFC-45-FC-7', f: [], every: 60 },
  { tag: 'FCU-5', building: 'Commons', type: FCU, serves: 'Commons entry', model: 'Greenheck LFC-50-FC-20', f: [], every: 90 },
  { tag: 'FCU-6', building: 'Fitness Center', type: FCU, serves: 'West studio', model: 'Greenheck LFC-85-FC-15', f: [], every: 90 },
  { tag: 'FCU-7', building: 'Fitness Center', type: FCU, serves: 'Main gym', model: 'Greenheck LFC-50-FC-15', f: [], every: 90 },
  { tag: 'FCU-8', building: 'Fitness Center', type: FCU, serves: 'Gym office', model: 'Greenheck LFC-15-FC-4', f: [], every: 90 },
  { tag: 'FCU-9', building: 'Fitness Center', type: FCU, serves: 'Gym north studio', model: 'Greenheck LFC-50-FC-20', f: [], every: 90 },
  { tag: 'FCU-10', building: 'Pool Pavilion', type: FCU, serves: 'Pool kitchen', model: 'IEC LXB-12', f: [], every: 60 },
  { tag: 'FCU-11', building: 'Clubhouse', type: FCU, serves: 'Main grill kitchen', model: 'IEC LXB-12', f: [], every: 60 },
  { tag: 'FCU-12', building: 'Clubhouse', type: FCU, serves: 'Main grill kitchen', model: 'IEC LXB-12', f: [], every: 60 },
  { tag: 'FCU-13', building: 'Clubhouse', type: FCU, serves: 'Main grill kitchen', f: [], every: 60 }
];

/* ---------------- helpers ---------------- */
const meta = u => { try { return JSON.parse(u.system_meta || '{}') || {}; } catch (e) { return {}; } };
const fText = list => (list || []).filter(x => x && x.size).map(x => `${x.size} x ${x.qty || 1}`).join(' + ');

function filterPmFor(unitId) {
  return db.prepare(`SELECT * FROM pm_tasks WHERE unit_id=? AND active=1 AND
      ((title LIKE '%filter%' AND title NOT LIKE '%water filter%') OR title LIKE 'Wash filters%')
    ORDER BY id LIMIT 1`).get(unitId);
}
function addFilterPm(u, every, wash) {
  const title = wash ? 'Wash filters' : 'Filter change';
  const list = wash ? 'Wash and dry the filter screens\nCheck the coil face' : 'Replace filters\nDate the filter rack';
  const info = db.prepare(`INSERT INTO pm_tasks (unit_id, building, title, checklist, category, freq_days, lead_days, next_due)
    VALUES (?,?,?,?,?,?,?,?)`).run(u.id, u.building || '', title, list, 'HVAC', every, 7, today());
  return db.prepare('SELECT * FROM pm_tasks WHERE id=?').get(info.lastInsertRowid);
}

function findUnit(e) {
  const keys = [e.tag].concat(e.alias || []).map(norm);
  const all = db.prepare('SELECT * FROM units').all();
  return all.find(u => keys.includes(norm(u.apt))) || null;
}

/* ---------------- seed on start ---------------- */
function loadFilters() {
  let added = 0, sized = 0;
  const newIds = [];
  const tx = db.transaction(() => {
    for (const e of LIST) {
      let u = findUnit(e);
      if (!u) {
        u = getOrCreateUnit(e.tag);
        const m = {};
        if (e.serves) m.serves = e.serves;
        if (e.location) m.location = e.location;
        const notes = ['Added from the filter survey.', e.model ? 'Model: ' + e.model + '.' : ''].filter(Boolean).join(' ');
        db.prepare(`UPDATE units SET building=?, system_type=?, manufacturer=?, system_meta=?, notes=?, updated_by='Filter survey', updated_at=datetime('now') WHERE id=?`)
          .run(e.building || '', e.type || 'Other', (e.model || '').split(' ')[0] || '', JSON.stringify(m), notes, u.id);
        u = db.prepare('SELECT * FROM units WHERE id=?').get(u.id);
        newIds.push(u.id); added++;
      }
      const m = meta(u);
      if (!Array.isArray(m.filter_list) && (!m.filter_size || /verify|^\?$/i.test(m.filter_size))) {
        m.filter_list = e.f.map(([size, qty]) => ({ size, qty }));
        if (e.f.length) m.filter_size = fText(m.filter_list);
        if (e.wash) m.filter_wash = true;
        m.filter_ok = !!e.ok;
        if (e.note && !m.filter_note) m.filter_note = e.note;
        if (e.model && !m.model) m.model = e.model;
        db.prepare('UPDATE units SET system_meta=? WHERE id=?').run(JSON.stringify(m), u.id);
        if (e.f.length) sized++;
      }
      e._id = u.id;
    }
  });
  tx();

  // New units get the normal starter PM plan for their type.
  if (newIds.length) { try { require('./workorders').addStarterPMs(newIds); } catch (err) { console.log('  Filter unit PM setup skipped: ' + err.message); } }

  // Every listed unit gets one filter PM on the right interval, with the last change on record.
  // The survey intervals are applied once; after that, the interval set in the app wins.
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)');
  const first = !db.prepare(`SELECT 1 FROM settings WHERE key='filters_v1'`).get();
  db.transaction(() => {
    for (const e of LIST) {
      const u = db.prepare('SELECT * FROM units WHERE id=?').get(e._id);
      if (!u) continue;
      let pm = filterPmFor(u.id);
      const fresh = !pm || newIds.includes(u.id) || first;
      if (!pm) pm = addFilterPm(u, e.every, e.wash);
      if (fresh && pm.freq_days !== e.every) db.prepare('UPDATE pm_tasks SET freq_days=? WHERE id=?').run(e.every, pm.id);
      if (e.last && !pm.last_done) {
        db.prepare('UPDATE pm_tasks SET last_done=?, next_due=? WHERE id=?').run(e.last, addDays(e.last, fresh ? e.every : pm.freq_days), pm.id);
      }
    }
    db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('filters_v1', ?)`).run(today());
  })();
  return { added, sized };
}

/* ---------------- list ---------------- */
function stateOf(p, t) {
  if (!p) return 'none';
  const d = daysBetween(t, p.next_due);
  return d < 0 ? 'late' : d <= SOON ? 'soon' : 'ok';
}

function list() {
  const t = today();
  const pms = db.prepare(`SELECT p.*, u.apt, u.building ubld, u.system_type, u.system_meta
      FROM pm_tasks p JOIN units u ON u.id=p.unit_id
      WHERE p.active=1 AND ((p.title LIKE '%filter%' AND p.title NOT LIKE '%water filter%') OR p.title LIKE 'Wash filters%')
      ORDER BY p.id`).all();
  const seen = new Set();
  const rows = [];
  for (const p of pms) {
    if (seen.has(p.unit_id)) continue;
    seen.add(p.unit_id);
    const m = meta(p);
    let f = Array.isArray(m.filter_list) ? m.filter_list : [];
    if (!f.length && m.filter_size) {
      const mm = String(m.filter_size).match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i);
      if (mm) { const c = String(m.filter_size).replace(mm[0], ' ').match(/(\d{1,2})/); f = [{ size: `${mm[1]}x${mm[2]}x${mm[3]}`, qty: c ? +c[1] : 1 }]; }
    }
    const open = db.prepare(`SELECT id FROM work_orders WHERE pm_id=? AND status IN ('new','open','in_progress','on_hold') ORDER BY id DESC LIMIT 1`).get(p.id);
    const state = stateOf(p, t);
    rows.push({
      unit_id: p.unit_id, tag: p.apt, building: p.ubld || p.building || '', type: p.system_type || '',
      serves: m.serves || '', location: m.location || '', model: m.model || '',
      filters: f, wash: !!m.filter_wash || /^Wash filters/.test(p.title), confirmed: !!m.filter_ok, note: m.filter_note || '',
      pm_id: p.id, pm_title: p.title, every: p.freq_days, last_done: p.last_done, next_due: p.next_due,
      days: p.next_due ? daysBetween(t, p.next_due) : null, state, never: !p.last_done, open_wo: open ? open.id : null
    });
  }
  const rank = { late: 0, soon: 1, ok: 2 };
  rows.sort((a, b) => rank[a.state] - rank[b.state] || (a.days ?? 0) - (b.days ?? 0) || String(a.tag).localeCompare(String(b.tag), undefined, { numeric: true }));

  // What to have on hand for everything overdue, never logged, or due in 30 days.
  const need = {};
  rows.filter(r => !r.wash && r.days != null && r.days <= 30).forEach(r =>
    r.filters.forEach(x => { need[x.size] = (need[x.size] || 0) + (+x.qty || 0); }));
  const counts = { late: 0, soon: 0, ok: 0, never: 0, unsized: 0 };
  rows.forEach(r => { counts[r.state]++; if (r.never) counts.never++; if (!r.wash && (!r.filters.length || !r.confirmed)) counts.unsized++; });
  return { today: t, units: rows, counts, need: Object.entries(need).sort((a, b) => b[1] - a[1]).map(([size, qty]) => ({ size, qty })) };
}

/* ---------------- routes ---------------- */
function mount(app, auth) {
  app.get('/api/filters', auth, (req, res) => res.json(list()));

  // One tap: filters changed on this unit today.
  app.post('/api/filters/:unitId/done', auth, (req, res) => {
    const u = db.prepare('SELECT * FROM units WHERE id=?').get(req.params.unitId);
    if (!u) return res.status(404).json({ error: 'Unit not found' });
    const pm = filterPmFor(u.id) || addFilterPm(u, 90, false);
    const m = meta(u);
    const b = req.body || {};
    const wo = require('./workorders');
    db.transaction(() => {
      let w = db.prepare(`SELECT * FROM work_orders WHERE pm_id=? AND status IN ('new','open','in_progress','on_hold') ORDER BY id DESC LIMIT 1`).get(pm.id);
      if (!w) {
        const info = db.prepare(`INSERT INTO work_orders (unit_id, building, title, description, category, priority, status, source, pm_id, due_date, created_by)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(u.id, u.building || '', `PM: ${pm.title} (${u.apt})`, pm.checklist || '', 'HVAC', 'normal', 'open', 'pm', pm.id, today(), req.user.name);
        w = db.prepare('SELECT * FROM work_orders WHERE id=?').get(info.lastInsertRowid);
      }
      const what = m.filter_wash || /^Wash/.test(pm.title) ? 'Washed the filters.' :
        (Array.isArray(m.filter_list) && m.filter_list.length ? 'Changed filters: ' + fText(m.filter_list) + '.' : 'Changed filters.');
      const note = clip(b.note, 500);
      const extra = [note && !/[.!?]$/.test(note) ? note + '.' : note, b.counter_reset ? 'Reset the BAS filter runtime counter.' : ''].filter(Boolean).join(' ');
      wo.completeWorkOrder(w, { resolution: what + (extra ? ' ' + extra : ''), hours: num(b.hours) }, req.user.name);
    })();
    res.json(list());
  });

  // Edit sizes, count, interval, notes.
  app.put('/api/filters/:unitId', auth, (req, res) => {
    const u = db.prepare('SELECT * FROM units WHERE id=?').get(req.params.unitId);
    if (!u) return res.status(404).json({ error: 'Unit not found' });
    const b = req.body || {};
    const m = meta(u);
    if (Array.isArray(b.filters)) {
      const f = b.filters.map(x => ({ size: clip(x.size, 30).toLowerCase().replace(/\s+/g, '').replace(/×/g, 'x'), qty: Math.max(1, Math.min(99, parseInt(x.qty, 10) || 1)) }))
        .filter(x => /^\d+(\.\d+)?x\d+(\.\d+)?x\d+(\.\d+)?$/.test(x.size)).slice(0, 6);
      const before = fText(m.filter_list);
      m.filter_list = f;
      m.filter_size = fText(f);
      // A new size means the PM parts kit has to be rebuilt.
      if (before !== m.filter_size) db.prepare(`UPDATE pm_tasks SET kit='[]' WHERE unit_id=? AND title LIKE '%filter%'`).run(u.id);
    }
    if (b.confirmed != null) m.filter_ok = !!b.confirmed;
    if (b.note != null) m.filter_note = clip(b.note, 500);
    if (b.wash != null) m.filter_wash = !!b.wash;
    db.prepare(`UPDATE units SET system_meta=?, updated_by=?, updated_at=datetime('now') WHERE id=?`).run(JSON.stringify(m), req.user.name, u.id);
    const every = parseInt(b.every, 10);
    if (every >= 7 && every <= 730) {
      const pm = filterPmFor(u.id) || addFilterPm(u, every, !!m.filter_wash);
      const next = pm.last_done ? addDays(pm.last_done, every) : pm.next_due;
      db.prepare('UPDATE pm_tasks SET freq_days=?, next_due=? WHERE id=?').run(every, next, pm.id);
    }
    res.json(list());
  });
}
function num(v) { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; }

module.exports = { mount, loadFilters, list, LIST };
