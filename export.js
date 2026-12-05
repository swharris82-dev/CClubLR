// Moving a club up to Pro or Plant. Pro and Plant run on the full Clubhouse IQ
// app, one server per club. This writes the club's Starter data into a
// database file in the full app's format, so the new server takes it with
// Team > Backup > Restore and everyone signs in with the same passwords.
const Database = require('better-sqlite3');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { db } = require('./db');

// Core tables of the full app (CClubLR db.js and ops.js). The full app adds
// its other tables and columns itself on first start.
const PRO_SCHEMA = `
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'tech', property_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  active INTEGER NOT NULL DEFAULT 1, phone TEXT DEFAULT '', dept TEXT DEFAULT '', last_login TEXT, notify TEXT DEFAULT '', must_change INTEGER NOT NULL DEFAULT 0);
CREATE TABLE properties (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, city TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE units (id INTEGER PRIMARY KEY AUTOINCREMENT, property_id INTEGER NOT NULL DEFAULT 1, apt TEXT NOT NULL, building TEXT, side TEXT, floor INTEGER,
  system_type TEXT DEFAULT 'Other', drain_design TEXT DEFAULT '', switch_present TEXT DEFAULT 'unk', switch_functioning TEXT DEFAULT 'unk',
  switch_notes TEXT DEFAULT '', notes TEXT DEFAULT '', updated_by TEXT, updated_at TEXT, system_meta TEXT DEFAULT '{}', manufacturer TEXT DEFAULT '',
  ai_brief TEXT DEFAULT '', ai_brief_at TEXT, ai_brief_stamp TEXT DEFAULT '', UNIQUE(property_id, apt));
CREATE TABLE equipment (id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id INTEGER NOT NULL, component TEXT NOT NULL, manufacturer TEXT DEFAULT '',
  model TEXT DEFAULT '', serial TEXT DEFAULT '', install_date TEXT DEFAULT '', warranty_years INTEGER DEFAULT 0, refrigerant TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), FOREIGN KEY(unit_id) REFERENCES units(id) ON DELETE CASCADE);
CREATE TABLE jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id INTEGER NOT NULL, job_date TEXT NOT NULL, reported TEXT DEFAULT '', category TEXT DEFAULT 'HVAC',
  priority TEXT DEFAULT 'normal', diagnosis TEXT DEFAULT '', work_performed TEXT DEFAULT '', parts_used TEXT DEFAULT '', triage_json TEXT,
  vendor_cost_avoided REAL DEFAULT 0, cost_basis TEXT DEFAULT '', hours REAL DEFAULT 0, callback_of INTEGER, logged_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), error_code TEXT DEFAULT '', wo_id INTEGER, FOREIGN KEY(unit_id) REFERENCES units(id) ON DELETE CASCADE);
CREATE TABLE work_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id INTEGER, building TEXT DEFAULT '', location TEXT DEFAULT '', title TEXT NOT NULL,
  description TEXT DEFAULT '', category TEXT DEFAULT 'General', priority TEXT DEFAULT 'normal', status TEXT DEFAULT 'open', source TEXT DEFAULT 'tech',
  pm_id INTEGER, requested_by TEXT DEFAULT '', requester_dept TEXT DEFAULT '', requester_contact TEXT DEFAULT '', assigned_to TEXT DEFAULT '', due_date TEXT,
  photo TEXT, track_code TEXT, resolution TEXT DEFAULT '', hours REAL DEFAULT 0, cost_avoided REAL DEFAULT 0, job_id INTEGER, created_by TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), started_at TEXT, completed_at TEXT);
CREATE UNIQUE INDEX idx_wo_track ON work_orders(track_code);
CREATE TABLE wo_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, wo_id INTEGER NOT NULL, kind TEXT DEFAULT 'note', body TEXT NOT NULL, by TEXT DEFAULT '',
  at TEXT NOT NULL DEFAULT (datetime('now')), FOREIGN KEY(wo_id) REFERENCES work_orders(id) ON DELETE CASCADE);
CREATE TABLE pm_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id INTEGER, building TEXT DEFAULT '', title TEXT NOT NULL, checklist TEXT DEFAULT '',
  category TEXT DEFAULT 'HVAC', freq_days INTEGER NOT NULL DEFAULT 30, lead_days INTEGER NOT NULL DEFAULT 7, next_due TEXT NOT NULL, last_done TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`;

function toProDb(cid) {
  const club = db.prepare('SELECT * FROM clubs WHERE id=?').get(cid);
  const file = path.join(os.tmpdir(), `ciq-export-${cid}-${crypto.randomBytes(4).toString('hex')}.db`);
  const out = new Database(file);
  out.exec(PRO_SCHEMA);
  const bname = {}; db.prepare('SELECT id, name FROM buildings WHERE club_id=?').all(cid).forEach(b => bname[b.id] = b.name);
  const uname = {}; const umap = {};
  out.transaction(() => {
    out.prepare('INSERT INTO properties (id, name, city) VALUES (1,?,?)').run(club.name, club.city || '');
    for (const u of db.prepare('SELECT * FROM users WHERE club_id=?').all(cid)) {
      const r = out.prepare(`INSERT INTO users (email,name,password_hash,role,property_id,active,last_login,must_change,created_at) VALUES (?,?,?,?,1,?,?,?,?)`)
        .run(u.email, u.name, u.password_hash, u.role, u.active, u.last_login, u.must_change, u.created_at);
      uname[u.id] = u.name; umap[u.id] = r.lastInsertRowid;
    }
    const amap = {};
    for (const a of db.prepare('SELECT * FROM assets WHERE club_id=?').all(cid)) {
      const notes = [a.name, a.location ? 'Location: ' + a.location : '', a.notes].filter(Boolean).join('\n');
      const r = out.prepare(`INSERT INTO units (property_id, apt, building, system_type, notes, manufacturer, updated_at) VALUES (1,?,?,?,?,?,?)`)
        .run(a.tag, bname[a.building_id] || '', a.type, notes, a.manufacturer, a.updated_at);
      amap[a.id] = r.lastInsertRowid;
      if (a.manufacturer || a.model || a.serial || a.install_date)
        out.prepare('INSERT INTO equipment (unit_id, component, manufacturer, model, serial, install_date) VALUES (?,?,?,?,?,?)')
          .run(r.lastInsertRowid, a.type, a.manufacturer, a.model, a.serial, a.install_date);
    }
    const pmap = {};
    for (const p of db.prepare('SELECT * FROM pm_tasks WHERE club_id=?').all(cid)) {
      const r = out.prepare(`INSERT INTO pm_tasks (unit_id, building, title, checklist, freq_days, lead_days, next_due, last_done, active, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .run(amap[p.asset_id] || null, bname[p.building_id] || '', p.title, p.checklist, p.freq_days, p.lead_days, p.next_due, p.last_done, p.active, p.created_at);
      pmap[p.id] = r.lastInsertRowid;
    }
    for (const w of db.prepare('SELECT * FROM work_orders WHERE club_id=? ORDER BY id').all(cid)) {
      const src = w.source === 'request' ? 'request' : w.source === 'pm' ? 'pm' : 'tech';
      const r = out.prepare(`INSERT INTO work_orders (unit_id, building, location, title, description, category, priority, status, source, pm_id, requested_by,
          requester_contact, assigned_to, due_date, photo, track_code, resolution, hours, created_by, created_at, updated_at, completed_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(amap[w.asset_id] || null, bname[w.building_id] || '', w.location, w.title, w.description, w.category, w.priority,
          w.status === 'on_hold' ? 'on_hold' : w.status, src, pmap[w.pm_id] || null, w.requested_by, w.requester_contact,
          w.assigned_to ? (uname[w.assigned_to] || '') : '', w.due_date, w.photo, w.track_code, w.resolution, w.hours,
          uname[w.created_by] || w.created_by, w.created_at, w.updated_at, w.completed_at);
      const nid = r.lastInsertRowid;
      for (const n of db.prepare('SELECT * FROM wo_notes WHERE wo_id=?').all(w.id))
        out.prepare('INSERT INTO wo_notes (wo_id, kind, body, by, at) VALUES (?,?,?,?,?)').run(nid, n.kind, n.body, n.by, n.at);
      // Finished work on a piece of equipment becomes its service history.
      if (w.status === 'done' && amap[w.asset_id]) {
        const j = out.prepare(`INSERT INTO jobs (unit_id, job_date, reported, category, priority, work_performed, hours, logged_by, wo_id) VALUES (?,?,?,?,?,?,?,?,?)`)
          .run(amap[w.asset_id], (w.completed_at || w.created_at).slice(0, 10), w.title, w.category === 'PM' ? 'PM' : 'HVAC', w.priority,
            w.resolution || w.description, w.hours, w.signed_by || uname[w.assigned_to] || '', nid);
        out.prepare('UPDATE work_orders SET job_id=? WHERE id=?').run(j.lastInsertRowid, nid);
      }
    }
  })();
  out.close();
  return file;
}

const q = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function csv(cid, what) {
  const sets = {
    assets: ['SELECT a.tag, a.name, a.type, b.name building, a.location, a.manufacturer, a.model, a.serial, a.install_date, a.status, a.notes FROM assets a LEFT JOIN buildings b ON b.id=a.building_id WHERE a.club_id=? ORDER BY a.tag'],
    work: [`SELECT w.id, w.title, w.status, w.priority, w.source, b.name building, a.tag asset, w.location, w.requested_by, u.name assigned_to, w.created_at, w.completed_at, w.hours, w.resolution
      FROM work_orders w LEFT JOIN buildings b ON b.id=w.building_id LEFT JOIN assets a ON a.id=w.asset_id LEFT JOIN users u ON u.id=w.assigned_to WHERE w.club_id=? ORDER BY w.id`],
    pm: ['SELECT p.title, a.tag asset, b.name building, p.freq_days, p.next_due, p.last_done, p.checklist FROM pm_tasks p LEFT JOIN assets a ON a.id=p.asset_id LEFT JOIN buildings b ON b.id=p.building_id WHERE p.club_id=? AND p.active=1 ORDER BY p.next_due']
  };
  if (!sets[what]) return null;
  const rows = db.prepare(sets[what][0]).all(cid);
  const cols = rows.length ? Object.keys(rows[0]) : [];
  return [cols.join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\n') + '\n';
}

module.exports = { toProDb, csv };
