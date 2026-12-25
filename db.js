const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// On Render, a persistent disk mounts at /var/data and DATA_DIR points there.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = path.join(DATA_DIR, 'starter.db');
const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Every table carries club_id. Every query filters on it. One server, many clubs.
db.exec(`
CREATE TABLE IF NOT EXISTS clubs (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL,
  city             TEXT DEFAULT '',
  tz               TEXT DEFAULT 'America/Chicago',
  logo             TEXT DEFAULT '',
  color1           TEXT DEFAULT '#17325C',
  color2           TEXT DEFAULT '#B8963E',
  plan             TEXT NOT NULL DEFAULT 'starter',
  status           TEXT NOT NULL DEFAULT 'trialing',
  trial_ends       TEXT,
  comped           INTEGER NOT NULL DEFAULT 0,
  stripe_customer  TEXT,
  stripe_sub       TEXT,
  billing_interval TEXT DEFAULT '',
  period_end       TEXT,
  dedicated_url    TEXT DEFAULT '',
  req_code         TEXT UNIQUE NOT NULL,
  setup_done       INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id       INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  email         TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'tech',
  lang          TEXT DEFAULT 'en',
  active        INTEGER NOT NULL DEFAULT 1,
  must_change   INTEGER NOT NULL DEFAULT 0,
  last_login    TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_users_club ON users(club_id);

CREATE TABLE IF NOT EXISTS buildings (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id  INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  sort     INTEGER DEFAULT 0,
  UNIQUE(club_id, name)
);

CREATE TABLE IF NOT EXISTS assets (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id       INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  building_id   INTEGER REFERENCES buildings(id) ON DELETE SET NULL,
  tag           TEXT NOT NULL,
  name          TEXT DEFAULT '',
  type          TEXT DEFAULT 'Other',
  manufacturer  TEXT DEFAULT '',
  model         TEXT DEFAULT '',
  serial        TEXT DEFAULT '',
  install_date  TEXT DEFAULT '',
  location      TEXT DEFAULT '',
  notes         TEXT DEFAULT '',
  status        TEXT DEFAULT 'ok',
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(club_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_assets_club ON assets(club_id);

CREATE TABLE IF NOT EXISTS work_orders (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id           INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  asset_id          INTEGER REFERENCES assets(id) ON DELETE SET NULL,
  building_id       INTEGER REFERENCES buildings(id) ON DELETE SET NULL,
  location          TEXT DEFAULT '',
  title             TEXT NOT NULL,
  description       TEXT DEFAULT '',
  category          TEXT DEFAULT 'General',
  priority          TEXT DEFAULT 'normal',
  status            TEXT DEFAULT 'open',
  source            TEXT DEFAULT 'tech',
  pm_id             INTEGER,
  requested_by      TEXT DEFAULT '',
  requester_contact TEXT DEFAULT '',
  assigned_to       INTEGER,
  photo             TEXT,
  after_photo       TEXT,
  resolution        TEXT DEFAULT '',
  hours             REAL DEFAULT 0,
  signed_by         TEXT DEFAULT '',
  track_code        TEXT UNIQUE,
  due_date          TEXT,
  created_by        TEXT DEFAULT '',
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_wo_club ON work_orders(club_id, status);
CREATE INDEX IF NOT EXISTS idx_wo_asset ON work_orders(asset_id);

CREATE TABLE IF NOT EXISTS wo_notes (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  wo_id   INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  kind    TEXT DEFAULT 'note',
  body    TEXT NOT NULL,
  by      TEXT DEFAULT '',
  at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_won_wo ON wo_notes(wo_id);

CREATE TABLE IF NOT EXISTS pm_tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id     INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  asset_id    INTEGER REFERENCES assets(id) ON DELETE CASCADE,
  building_id INTEGER REFERENCES buildings(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  checklist   TEXT DEFAULT '',
  freq_days   INTEGER NOT NULL DEFAULT 30,
  lead_days   INTEGER NOT NULL DEFAULT 7,
  next_due    TEXT NOT NULL,
  last_done   TEXT,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pm_club ON pm_tasks(club_id);

CREATE TABLE IF NOT EXISTS upgrade_requests (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id    INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
  club_name  TEXT DEFAULT '',
  tier       TEXT NOT NULL,
  name       TEXT DEFAULT '',
  email      TEXT DEFAULT '',
  phone      TEXT DEFAULT '',
  note       TEXT DEFAULT '',
  status     TEXT DEFAULT 'new',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS leads (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT, club TEXT, email TEXT, phone TEXT DEFAULT '', plan TEXT DEFAULT '', note TEXT DEFAULT '',
  status     TEXT DEFAULT 'new',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
// Columns added after the first release.
for (const [t, c, d] of [
  ['clubs', 'demo', 'INTEGER NOT NULL DEFAULT 0'],      // a visitor's sample club, deleted after a day
  ['users', 'token_v', 'INTEGER NOT NULL DEFAULT 0'],   // raised to sign a user out everywhere
  ['work_orders', 'client_ref', 'TEXT'],                // set by the phone, so a resend never makes a second copy
  ['wo_notes', 'client_ref', 'TEXT']
]) if (!db.pragma(`table_info(${t})`).some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`);
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_wo_ref ON work_orders(club_id, client_ref) WHERE client_ref IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_won_ref ON wo_notes(club_id, client_ref) WHERE client_ref IS NOT NULL;`);

module.exports = { db, DB_FILE, DATA_DIR };
