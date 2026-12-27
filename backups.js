/**
 * Nightly backups, small enough to download and restore.
 *
 * The full database is over 1 GB, nearly all of it plant and BAS readings.
 * That is too big to restore through the app (and a second copy would fill
 * the disk). This keeps everything people entered (equipment, work orders,
 * PM, photos, parts, vendors, life safety, accounts, settings) and leaves out
 * only the rows of plant_readings and trend_hour. The daily trend history is kept.
 *
 * A file is made every night after 2 AM club time in DATA_DIR/backups, and
 * the newest 14 are kept. Those live on the same disk as the app, so an admin
 * should also download one now and then: the alert list says so when no copy
 * has been downloaded in 14 days. Manual PDFs (DATA_DIR/manuals) are not in it.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const Database = require('better-sqlite3');
const { db, DB_FILE } = require('./db');

const DIR = path.join(path.dirname(DB_FILE), 'backups');
const TZ = process.env.TZ_NAME || 'America/Chicago';
const KEEP = 14;
const MAX_TOTAL = 200 * 1048576;       // all kept backups together
const MIN_FREE = 150 * 1048576;        // never squeeze the live database
const OFFSITE_DAYS = 14;
const SKIP_ROWS = new Set(['plant_readings', 'trend_hour']);
const NAME = /^clubhouse-iq-\d{4}-\d{2}-\d{2}\.db\.gz$/;

const get = k => { try { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? r.value : ''; } catch (e) { return ''; } };
const set = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const hour = () => +new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date());
const q = s => '"' + String(s).replace(/"/g, '""') + '"';
const rm = f => { try { fs.unlinkSync(f); } catch (e) { /* not there */ } };

function list() {
  try {
    return fs.readdirSync(DIR).filter(f => NAME.test(f)).sort().reverse()
      .map(f => { const s = fs.statSync(path.join(DIR, f)); return { file: f, size: s.size, at: s.mtime.toISOString() }; });
  } catch (e) { return []; }
}

// Copy the database, minus the big readings table's rows, from one snapshot.
function copyTo(target) {
  rm(target);
  const out = new Database(target);
  try {
    out.pragma('journal_mode = OFF');
    out.pragma('synchronous = OFF');
    out.pragma('foreign_keys = OFF');
    out.prepare('ATTACH ? AS src').run(DB_FILE);
    out.exec('BEGIN');
    const items = out.prepare(`SELECT type, name, sql FROM src.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'`).all();
    const tables = items.filter(i => i.type === 'table');
    tables.forEach(t => out.exec(t.sql));
    tables.filter(t => !SKIP_ROWS.has(t.name)).forEach(t => out.exec(`INSERT INTO main.${q(t.name)} SELECT * FROM src.${q(t.name)}`));
    if (out.prepare(`SELECT 1 FROM src.sqlite_master WHERE name='sqlite_sequence'`).get()) {
      out.exec('DELETE FROM main.sqlite_sequence; INSERT INTO main.sqlite_sequence SELECT * FROM src.sqlite_sequence');
    }
    items.filter(i => i.type !== 'table').forEach(i => out.exec(i.sql));
    out.exec('COMMIT');
    out.exec('DETACH src');
    const ok = out.pragma('integrity_check', { simple: true });
    if (ok !== 'ok') throw new Error('the copy did not pass its check: ' + ok);
  } finally { out.close(); }
}

let running = null;
function make() {
  if (!running) running = run().finally(() => { running = null; });
  return running;
}
async function run() {
  fs.mkdirSync(DIR, { recursive: true });
  const name = `clubhouse-iq-${day()}.db.gz`;
  const raw = path.join(DIR, '.working.db'), gz = path.join(DIR, '.working.gz');
  try {
    const st = fs.statfsSync(DIR);
    if (st.bavail * st.bsize < MIN_FREE) throw new Error('the data disk is almost full');
    copyTo(raw);
    await pipeline(fs.createReadStream(raw), zlib.createGzip(), fs.createWriteStream(gz));
    fs.renameSync(gz, path.join(DIR, name));
    let total = 0;
    list().forEach((b, i) => { total += b.size; if (i > 0 && (i >= KEEP || total > MAX_TOTAL)) rm(path.join(DIR, b.file)); });
    set('backup_error', '');
    console.log(`  Backup made: ${name}`);
    return name;
  } catch (e) {
    try { set('backup_error', e.message); } catch (x) { /* disk full */ }
    console.log('  Backup failed: ' + e.message);
    throw e;
  } finally { rm(raw); rm(gz); }
}

const daysSince = t => t ? Math.floor((Date.now() - Date.parse(t)) / 86400000) : null;

function alerts(user) {
  if (!user || user.role !== 'admin' || process.env.DEMO_MODE === 'true') return [];
  const out = [], err = get('backup_error'), off = daysSince(get('backup_offsite_at'));
  if (err) out.push({ level: 'warn', kind: 'backup', title: 'Last nightly backup failed', detail: err, go: null });
  if (off === null || off >= OFFSITE_DAYS) out.push({ level: 'info', kind: 'backup', title: 'Download a backup copy',
    detail: (off === null ? 'None downloaded yet' : `Last one was ${off} days ago`) + '. Menu, then Back up data.', go: null });
  return out;
}

function mount(app, auth) {
  const admin = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Only an admin can use backups' });
  app.get('/api/admin/backups', auth, admin, (req, res) =>
    res.json({ backups: list(), error: get('backup_error'), offsite_at: get('backup_offsite_at') || null, keep: KEEP }));
  // A fresh copy, or a kept one by name.
  app.get('/api/admin/backups/download', auth, admin, async (req, res) => {
    try {
      const name = req.query.file ? String(req.query.file) : await make();
      if (!NAME.test(name) || !fs.existsSync(path.join(DIR, name))) return res.status(404).json({ error: 'That backup is not on file' });
      res.download(path.join(DIR, name), name, e => { if (!e) set('backup_offsite_at', new Date().toISOString()); });
    } catch (e) { res.status(500).json({ error: 'Backup failed: ' + e.message }); }
  });
  if (process.env.DEMO_MODE === 'true') return;
  let tried = 0;
  const tick = () => {
    if (hour() < 2 || list().some(b => b.file.includes(day())) || Date.now() - tried < 3 * 3600e3) return;
    tried = Date.now();
    make().catch(() => { /* logged, and on the alert list */ });
  };
  setTimeout(tick, 3 * 60000).unref();
  setInterval(tick, 15 * 60000).unref();
}

module.exports = { mount, alerts, make, list, copyTo, DIR };
