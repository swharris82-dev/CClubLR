/**
 * Work orders, preventive maintenance schedule, staff request portal, and the
 * manager dashboard.
 *
 * Mounted from server.js:  require('./workorders')(app, auth)
 */
const crypto = require('crypto');
const path = require('path');
const QRCode = require('qrcode');
const { db } = require('./db');
const { getProfile } = require('./profiles');
const ops = require('./ops');
const hooks = require('./pm2');
const woai = require('./woai');
const repeat = require('./worepeat');

const STATUSES = ['new', 'open', 'in_progress', 'on_hold', 'done', 'cancelled'];
const OPEN_STATUSES = ['new', 'open', 'in_progress', 'on_hold'];
const PRIORITIES = ['emergency', 'high', 'normal', 'low'];
const STATUS_LABEL = {
  new: 'Received', open: 'Scheduled', in_progress: 'In progress',
  on_hold: 'On hold', done: 'Completed', cancelled: 'Closed'
};
// How long each priority gets before a work order counts as overdue.
const PRIORITY_DAYS = { emergency: 0, high: 1, normal: 7, low: 30 };

const DEFAULT_BUILDINGS = [
  'Clubhouse', 'Central Plant', 'Indoor Tennis Center', 'Fitness Center',
  'Pool Pavilion', 'Family & Teen Center', 'Golf Shop', 'Cart Barn',
  'Maintenance Shop', 'Grounds / Course'
];
const DEPARTMENTS = [
  'Kitchen', 'Dining / Banquets', 'Front Desk', 'Golf Shop', 'Tennis',
  'Fitness', 'Pool', 'Housekeeping', 'Grounds', 'Administration',
  'Member', 'Other'
];
const CATEGORIES = ['HVAC', 'Boiler', 'Cooling tower', 'Water treatment', 'Plumbing',
  'Electrical', 'Refrigeration', 'Kitchen', 'Pool', 'Building', 'Grounds', 'PM', 'General'];

const OPEN_SQL = `('new','open','in_progress','on_hold')`;

/* ---------------- helpers ---------------- */

const today = () => new Date().toISOString().slice(0, 10);
function addDays(dateStr, n) {
  const d = new Date((dateStr || today()) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

function unitByTag(tag) {
  if (!tag) return null;
  return db.prepare('SELECT * FROM units WHERE apt=?').get(String(tag).trim().toUpperCase()) || null;
}

function addNote(woId, body, by, kind = 'note') {
  db.prepare('INSERT INTO wo_notes (wo_id, kind, body, by) VALUES (?,?,?,?)').run(woId, kind, body, by || '');
}

function woRow(id) {
  return db.prepare(`
    SELECT w.*, u.apt, u.system_type, v.name vendor_name, v.phone vendor_phone, a.name asset_name, a.place asset_place,
           (w.photo IS NOT NULL AND w.photo != '') AS has_photo
    FROM work_orders w LEFT JOIN units u ON u.id = w.unit_id LEFT JOIN vendors v ON v.id = w.vendor_id LEFT JOIN assets a ON a.id = w.asset_id
    WHERE w.id=?`).get(id);
}

function woFull(id) {
  const w = woRow(id);
  if (!w) return null;
  w.has_signature = !!w.signature;
  delete w.photo;
  delete w.signature;
  delete w.track_code;
  delete w.uk_json;
  w.photo_count = db.prepare('SELECT COUNT(*) c FROM wo_photos WHERE wo_id=?').get(id).c;
  w.notes = db.prepare('SELECT * FROM wo_notes WHERE wo_id=? ORDER BY id').all(id);
  const m = repeat.mergedInto(w.id);
  w.merged = m.rows; w.last_merge = m.last;
  w.seen = repeat.seen(w.id);
  if (w.merged_into) { const r = db.prepare('SELECT id, title, status FROM work_orders WHERE id=?').get(repeat.rootId(w.id)); w.merged_to = r ? Object.assign(r, { label: STATUS_LABEL[r.status] || r.status }) : null; }
  w.parts = db.prepare(`SELECT t.qty, t.unit_cost, p.name, p.uom FROM part_txns t JOIN parts p ON p.id=t.part_id WHERE t.wo_id=? AND t.kind='use' ORDER BY t.id`).all(id);
  w.invoices = db.prepare(`SELECT i.id, i.invoice_no, i.amount, i.status, v.name vendor FROM invoices i JOIN vendors v ON v.id=i.vendor_id WHERE i.wo_id=? AND i.status!='void'`).all(id);
  if (w.pm_id) {
    const pm = db.prepare('SELECT * FROM pm_tasks WHERE id=?').get(w.pm_id);
    w.pm = pm ? hooks.decoratePm(pm) : null;
  }
  return w;
}

function trackCode() {
  // Short, unambiguous, hard to guess. No 0/O or 1/I.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

function buildingList() {
  const fromUnits = db.prepare(`SELECT DISTINCT building FROM units WHERE building IS NOT NULL AND building != '' ORDER BY building`)
    .all().map(r => r.building);
  const all = [...fromUnits];
  DEFAULT_BUILDINGS.forEach(b => { if (!all.includes(b)) all.push(b); });
  return all;
}

/* ---------------- preventive maintenance ---------------- */

// Open a work order for every PM task coming due inside its lead window,
// unless one is already open for it. Cheap enough to run on every list call.
function ensurePmWorkOrders() {
  hooks.beforeEnsure();
  const due = db.prepare(`
    SELECT p.*, u.apt FROM pm_tasks p LEFT JOIN units u ON u.id = p.unit_id
    WHERE p.active=1 AND date(p.next_due) <= date('now', '+' || p.lead_days || ' days')
      AND NOT EXISTS (SELECT 1 FROM work_orders w WHERE w.pm_id=p.id AND w.status IN ${OPEN_SQL})`).all();
  const ins = db.prepare(`
    INSERT INTO work_orders (unit_id, building, title, description, category, priority, status, source, pm_id, due_date, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  let made = 0;
  for (const p of due) {
    const title = p.apt ? `PM: ${p.title} (${p.apt})` : `PM: ${p.title}`;
    const info = ins.run(p.unit_id, p.building || '', title, p.checklist || '', p.category || 'PM',
      'normal', 'open', 'pm', p.id, p.next_due, 'PM schedule');
    addNote(info.lastInsertRowid, `Opened automatically. Due ${p.next_due}, ` + hooks.repeatText(p) + '.', 'PM schedule', 'status');
    hooks.opened(info.lastInsertRowid, p, addNote);
    made++;
  }
  return made;
}

// Standard preventive maintenance by equipment type, tuned for the club's
// central plant (chiller, tower, boilers) and air handlers.
// [title, every N days, category, checklist lines, options]
// A checklist line ending in [unit range] is a reading: the tech enters a
// number, and a value outside the range opens a repair work order.
//   "CHW leaving temp [°F 42-48]"   reading with a range
//   "Motor amps [A]"                reading, no range
//   "CO in flue [ppm max 100]"      upper limit only ("min 12" for a lower limit)
// options: shutdown (unit has to be off), season ('MM-DD' yearly date),
//          runtime (run hours between services; days is then the backstop)
const STARTER = {
  boiler: [
    ['Test low water cutoff', 30, 'Boiler', 'Blow down or test LWCO with burner firing\nConfirm burner shuts down\nLog result on boiler tag'],
    ['Condensate trap and neutralizer', 90, 'Boiler', 'Clean condensate trap\nCheck neutralizer media, replace if spent\nCheck flue for leaks'],
    ['Annual boiler service and combustion test', 365, 'Boiler', 'CO in flue [ppm max 100]\nO2 in flue [% 3-9]\nStack temperature [°F]\nClean flame sensor, check igniter\nInspect heat exchanger\nCheck state certificate date', { shutdown: true, season: '09-15' }]
  ],
  chiller: [
    ['Chiller daily log', 1, 'Chiller', 'CHW leaving temp [°F 42-50]\nCHW entering temp [°F 45-60]\nCondenser water entering temp [°F 60-87]\nCondenser water leaving temp [°F 65-97]\nEvaporator pressure [psi]\nCondenser pressure [psi]\nOil pressure [psi]\nCompressor amps [A]\nNote any alarms and unusual noise'],
    ['Chiller monthly check', 30, 'Chiller', 'Review alarm history on the chiller panel\nCheck flow switches and couplings for leaks\nEvaporator approach [°F max 5]\nCondenser approach [°F max 5]\nConfirm BAS reads the chiller interface (no NR)'],
    ['Annual chiller service', 365, 'Chiller', 'Clean condenser tubes, inspect evaporator tubes\nOil and refrigerant analysis\nLeak check\nCalibrate sensors and test safeties', { shutdown: true, season: '01-15' }]
  ],
  tower: [
    ['Cooling tower inspection', 30, 'Cooling tower', 'Basin level and makeup float\nStrainer and basin debris\nFan, belt, and vibration switch\nDrift eliminators and fill\nBleed and chemical feed working\nTower leaving water temp [°F 55-90]\nFan speed [% 0-100]'],
    ['Tower fan drive service', 90, 'Cooling tower', 'Gearbox oil level or belt tension\nGrease fan bearings\nFan motor amps [A]', { shutdown: true }],
    ['Tower spring startup', 365, 'Cooling tower', 'Clean and refill basin\nInspect fill and nozzles\nTest basin heater and vibration switch\nStart chemical program', { shutdown: true, season: '03-15' }]
  ],
  pump: [
    ['Pump inspection', 90, 'HVAC', 'Seal leaks\nBearing noise and vibration\nMotor amps [A]\nSuction pressure [psi]\nDischarge pressure [psi]\nClean strainer if DP is high'],
    ['Rotate lead and lag pumps', 30, 'HVAC', 'Swap lead pump\nConfirm flow proven on new lead']
  ],
  hx: [
    ['Plate heat exchanger approach check', 90, 'HVAC', 'Approach temperature [°F max 5]\nPressure drop, tower side [psi]\nCheck for leaks at frame'],
    ['Free cooling changeover test', 365, 'HVAC', 'Stroke both changeover valves and confirm linkages\nConfirm BAS wet bulb enable setpoint\nRun PHX-1 and confirm chilled water holds setpoint', { season: '10-01' }]
  ],
  fcu: [
    ['Fan coil filter change', 90, 'HVAC', 'Replace filter\nNote filter size on record'],
    ['Fan coil semiannual PM', 180, 'HVAC', 'Clean coil\nFlush condensate pan and test switch\nStroke coil valves\nSupply air temp [°F]\nConfirm BAS reads space temp and humidity', { shutdown: true }]
  ],
  accessory: [['Expansion tank and air separator check', 180, 'HVAC', 'Expansion tank precharge [psi]\nSystem fill pressure [psi]\nBleed air separator\nCheck makeup PRV setting and backflow']],
  chem: [
    ['Tower and closed loop water test', 7, 'Water treatment', 'Tower conductivity [µS/cm]\nTower pH [pH 7-9]\nChilled water loop inhibitor [ppm]\nHot water loop inhibitor [ppm]\nLog results'],
    ['Chemical feed and inventory', 30, 'Water treatment', 'Check feed pumps and tubing\nCheck drum levels, reorder if low\nVerify bleed valve operation']
  ],
  wshp: [
    ['Heat pump filter change', 90, 'HVAC', 'Replace filter\nNote filter size on record'],
    ['Heat pump semiannual PM', 180, 'HVAC', 'Clean hose kit strainer\nWater temp rise or drop [°F]\nFlush condensate and test switch\nCompressor amps [A]']
  ],
  package: [
    ['Filter change', 90, 'HVAC', 'Replace filters\nCheck belts'],
    ['Seasonal PM', 180, 'HVAC', 'Clean coils\nFlush condensate\nSupply air temp [°F]\nCompressor amps [A]\nInspect economizer', { shutdown: true }]
  ],
  split: [
    ['Filter change', 90, 'HVAC', 'Replace filter'],
    ['Seasonal PM', 180, 'HVAC', 'Clean coils\nFlush condensate and test float switch\nSupply air temp [°F]\nCompressor amps [A]', { shutdown: true }]
  ],
  ahu: [
    ['AHU filter change', 90, 'HVAC', 'Filter pressure drop before change [in. w.c. max 1.0]\nReplace filters\nWrite filter size and count on the unit record\nDate the filter rack'],
    ['AHU belt and bearing check', 90, 'HVAC', 'Check belt tension and wear, note belt size\nGrease blower and motor bearings\nCheck sheave alignment\nBlower motor amps [A]', { shutdown: true }],
    ['AHU semiannual PM', 180, 'HVAC', 'Inspect and clean coils\nFlush condensate pan and drain, test float switch\nCheck zone dampers and actuators\nCold deck temp [°F 50-60]\nHot deck temp [°F]\nCheck freeze stat and controls\nLook for water or air leaks at the cabinet', { shutdown: true }]
  ],
  ductless: [['Ductless clean and inspect', 180, 'HVAC', 'Wash filters\nClean coil and blower wheel\nFlush drain\nCheck for fault history']],
  vrf: [['VRF seasonal PM', 180, 'HVAC', 'Clean indoor filters\nCheck outdoor unit fault history\nClean condenser coil\nCheck drains']],
  walkin: [['Walk-in cooler / freezer PM', 90, 'Refrigeration', 'Box temp [°F]\nClean condenser coil\nCheck door gasket and heater\nVerify defrost\nCheck drain line heater (freezer)']],
  ice: [
    ['Ice machine clean and sanitize', 180, 'Kitchen', 'Descale and sanitize per manufacturer\nClean bin\nCheck water filter', { shutdown: true }],
    ['Ice machine water filter change', 180, 'Kitchen', 'Replace filter cartridge\nDate the housing']
  ],
  kitchen: [['Kitchen equipment inspection', 90, 'Kitchen', 'Gas connections and shutoffs\nPilot and burner operation\nHood filters and fan']],
  pool: [['Pool equipment check', 30, 'Pool', 'Free chlorine [ppm 1-5]\npH [pH 7.2-7.8]\nFilter pressure [psi]\nPump and seal\nBackwash if filter pressure is high\nHeater operation\nChemical controller calibration']],
  dhw: [['Water heater flush and T&P test', 365, 'Plumbing', 'Outlet water temp [°F]\nFlush tank\nTest T&P valve\nCheck anode (tank type)\nCheck venting', { shutdown: true }]],
  bas: [['BAS alarm and trend review', 30, 'HVAC', 'Clear or resolve standing alarms\nCheck chilled water and hot water temp trends\nList points in manual override and NR points\nConfirm schedules match club calendar']]
};

function createStarterPlan(byName, onlyIds) {
  let units = db.prepare(`SELECT id, apt, building, system_type FROM units ORDER BY building, apt`).all();
  if (Array.isArray(onlyIds)) units = units.filter(u => onlyIds.includes(u.id));
  const exists = db.prepare('SELECT 1 FROM pm_tasks WHERE unit_id=? AND title=? AND active=1');
  const ins = db.prepare(`INSERT INTO pm_tasks (unit_id, building, title, checklist, category, freq_days, lead_days, next_due,
                            needs_shutdown, season, trigger_type, run_hours)
                          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  let made = 0, i = 0;
  const tx = db.transaction(() => {
    for (const u of units) {
      const key = getProfile(u.system_type).key;
      for (const [title, days, cat, list, opt = {}] of (STARTER[key] || [])) {
        if (exists.get(u.id, title)) continue;
        // Stagger first due dates so everything doesn't land on one day.
        const window = Math.min(days, 28);
        const offset = days <= 1 ? 0 : (i * 3) % window;
        const lead = days <= 7 ? 0 : days <= 30 ? 5 : 10;
        const first = opt.season ? hooks.nextSeason(opt.season, today()) : addDays(today(), offset);
        ins.run(u.id, u.building || '', title, list, cat, days, lead, first,
          opt.shutdown ? 1 : 0, opt.season || '', opt.runtime ? 'runtime' : (opt.season ? 'seasonal' : 'calendar'), opt.runtime || 0);
        made++; i++;
      }
    }
  });
  tx();
  return made;
}

/* ---------------- completing work ---------------- */

function completeWorkOrder(w, body, userName) {
  const resolution = clip(body.resolution, 4000);
  const hours = parseFloat(body.hours || 0) || 0;
  const cost = parseFloat(body.cost_avoided || 0) || 0;
  let parts = clip(body.parts_used, 500);
  const stock = ops.useParts(w, body.parts_stock, userName);
  if (stock.text) parts = [stock.text, parts].filter(Boolean).join('; ');
  const checked = Array.isArray(body.checklist_done) ? body.checklist_done.map(s => clip(s, 200)).filter(Boolean) : [];
  const skipped = Array.isArray(body.checklist_skipped) ? body.checklist_skipped.map(s => clip(s, 200)).filter(Boolean) : [];

  let work = resolution;
  const readText = hooks.readingsText(w, body);
  if (readText) work += (work ? '\n' : '') + 'Readings: ' + readText;
  if (checked.length) work += (work ? '\n' : '') + 'Checklist done: ' + checked.join('; ');
  if (skipped.length) work += (work ? '\n' : '') + 'Not done: ' + skipped.join('; ');

  let jobId = null;
  if (w.unit_id) {
    const info = db.prepare(`
      INSERT INTO jobs (unit_id, job_date, reported, category, priority, diagnosis, work_performed,
                        parts_used, vendor_cost_avoided, cost_basis, hours, logged_by, error_code, wo_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(w.unit_id, today(),
        `WO #${w.id}: ${w.title}` + (w.description && w.source !== 'pm' ? ` / ${w.description}` : ''),
        w.category || 'General', w.priority === 'emergency' ? 'emergency' : (w.priority === 'high' ? 'same-day' : w.priority || 'normal'),
        clip(body.diagnosis, 500), work, parts, cost, clip(body.cost_basis, 200), hours, userName, clip(body.error_code, 60), w.id);
    jobId = info.lastInsertRowid;
  }

  const sig = typeof body.signature === 'string' && body.signature.length < 400000 && /^[A-Za-z0-9+/=]+$/.test(body.signature) ? body.signature : null;
  if (sig || body.signed_by) {
    db.prepare('UPDATE work_orders SET signature=COALESCE(?, signature), signed_by=? WHERE id=?').run(sig, clip(body.signed_by, 80), w.id);
  }
  db.prepare(`UPDATE work_orders SET status='done', resolution=?, hours=?, cost_avoided=?, job_id=?,
              completed_at=datetime('now'), updated_at=datetime('now'),
              started_at=COALESCE(started_at, datetime('now')),
              assigned_to=CASE WHEN assigned_to='' THEN ? ELSE assigned_to END
              WHERE id=?`).run(work, hours, cost, jobId, userName, w.id);
  if (clip(body.signed_by, 80)) addNote(w.id, `Signed off by ${clip(body.signed_by, 80)}.`, userName, 'status');
  addNote(w.id, 'Completed' + (hours ? ` in ${hours} hr` : '') + (stock.cost ? `. Parts from stock: $${stock.cost.toFixed(2)}` : '') + (jobId ? '. Logged to equipment history.' : '.'), userName, 'status');

  if (w.asset_id) {
    db.prepare("INSERT INTO asset_log (asset_id, kind, body, by) VALUES (?,'repair',?,?)")
      .run(w.asset_id, clip(`WO #${w.id} done: ${w.title}` + (resolution ? '. ' + resolution : ''), 2000), userName);
  }

  // Readings, out-of-range repairs, and rolling the PM forward (calendar,
  // seasonal, or run-hours). See pm2.js.
  if (w.pm_id) {
    const pm = db.prepare('SELECT * FROM pm_tasks WHERE id=?').get(w.pm_id);
    if (pm) hooks.completed(w, pm, body, userName, addNote);
  }
}

/* ---------------- dashboard ---------------- */

function dashboard() {
  ensurePmWorkOrders();
  const t = today();
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);

  const wo = one(`
    SELECT
      SUM(CASE WHEN status IN ${OPEN_SQL} AND source != 'pm' THEN 1 ELSE 0 END) open,
      SUM(CASE WHEN status='new' THEN 1 ELSE 0 END) new_requests,
      SUM(CASE WHEN status='in_progress' THEN 1 ELSE 0 END) in_progress,
      SUM(CASE WHEN status='on_hold' THEN 1 ELSE 0 END) on_hold,
      SUM(CASE WHEN status IN ${OPEN_SQL} AND priority='emergency' THEN 1 ELSE 0 END) emergency,
      SUM(CASE WHEN status IN ${OPEN_SQL} AND priority='high' THEN 1 ELSE 0 END) high,
      SUM(CASE WHEN status IN ${OPEN_SQL} AND due_date IS NOT NULL AND date(due_date) < date(?) THEN 1 ELSE 0 END) overdue,
      SUM(CASE WHEN status='done' AND date(completed_at) >= date('now','-7 days') THEN 1 ELSE 0 END) done_7,
      SUM(CASE WHEN status='done' AND date(completed_at) >= date('now','-30 days') THEN 1 ELSE 0 END) done_30,
      SUM(CASE WHEN source != 'pm' AND merged_into IS NULL AND date(created_at) >= date('now','-30 days') THEN 1 ELSE 0 END) created_30,
      SUM(CASE WHEN status IN ${OPEN_SQL} AND source='pm' THEN 1 ELSE 0 END) open_pm,
      SUM(CASE WHEN source='request' AND date(created_at) >= date('now','-30 days') THEN 1 ELSE 0 END) requests_30
    FROM work_orders`, t);
  Object.keys(wo).forEach(k => { wo[k] = wo[k] || 0; });

  const close = one(`
    SELECT AVG(julianday(completed_at) - julianday(created_at)) d, COUNT(*) n
    FROM work_orders WHERE status='done' AND source != 'pm' AND date(completed_at) >= date('now','-30 days')`);
  wo.avg_close_days = close.n ? Math.round(close.d * 10) / 10 : null;

  const aging = one(`
    SELECT
      SUM(CASE WHEN julianday('now') - julianday(created_at) < 1 THEN 1 ELSE 0 END) d0,
      SUM(CASE WHEN julianday('now') - julianday(created_at) >= 1 AND julianday('now') - julianday(created_at) < 3 THEN 1 ELSE 0 END) d1,
      SUM(CASE WHEN julianday('now') - julianday(created_at) >= 3 AND julianday('now') - julianday(created_at) < 7 THEN 1 ELSE 0 END) d3,
      SUM(CASE WHEN julianday('now') - julianday(created_at) >= 7 THEN 1 ELSE 0 END) d7
    FROM work_orders WHERE status IN ${OPEN_SQL} AND source != 'pm'`);
  Object.keys(aging).forEach(k => { aging[k] = aging[k] || 0; });

  const pm = one(`
    SELECT COUNT(*) active,
      SUM(CASE WHEN date(next_due) < date(?) THEN 1 ELSE 0 END) overdue,
      SUM(CASE WHEN date(next_due) >= date(?) AND date(next_due) <= date(?, '+7 days') THEN 1 ELSE 0 END) due_7
    FROM pm_tasks WHERE active=1`, t, t, t);
  Object.keys(pm).forEach(k => { pm[k] = pm[k] || 0; });
  const comp = one(`
    SELECT COUNT(*) n,
      SUM(CASE WHEN date(completed_at) <= date(due_date) THEN 1 ELSE 0 END) on_time
    FROM work_orders WHERE source='pm' AND status='done' AND date(completed_at) >= date('now','-90 days')`);
  pm.completed_90 = comp.n || 0;
  pm.on_time_pct = comp.n ? Math.round(100 * (comp.on_time || 0) / comp.n) : null;

  // Labor and cost: jobs, plus closed work orders that had no equipment attached.
  const money = (since) => {
    const j = one(`SELECT COALESCE(SUM(hours),0) h, COALESCE(SUM(vendor_cost_avoided),0) c, COUNT(*) n
                   FROM jobs WHERE date(job_date) >= date(?)`, since);
    const w = one(`SELECT COALESCE(SUM(hours),0) h, COALESCE(SUM(cost_avoided),0) c, COUNT(*) n
                   FROM work_orders WHERE status='done' AND job_id IS NULL AND date(completed_at) >= date(?)`, since);
    return { hours: Math.round((j.h + w.h) * 10) / 10, cost_avoided: Math.round(j.c + w.c), jobs: j.n + w.n };
  };
  const month = money(t.slice(0, 7) + '-01');
  const ytd = money(t.slice(0, 4) + '-01-01');

  // Created vs completed, last 8 weeks (week starting Monday).
  const weeks = [];
  const now = new Date(t + 'T12:00:00Z');
  const dow = (now.getUTCDay() + 6) % 7;
  const monday = addDays(t, -dow);
  for (let i = 7; i >= 0; i--) {
    const start = addDays(monday, -7 * i), end = addDays(start, 7);
    const c = one(`SELECT COUNT(*) n FROM work_orders WHERE source != 'pm' AND merged_into IS NULL AND date(created_at) >= date(?) AND date(created_at) < date(?)`, start, end).n;
    const d = one(`SELECT COUNT(*) n FROM work_orders WHERE source != 'pm' AND status='done' AND date(completed_at) >= date(?) AND date(completed_at) < date(?)`, start, end).n;
    weeks.push({ week: start, created: c, completed: d });
  }

  const byBuilding = all(`
    SELECT COALESCE(NULLIF(w.building,''), u.building, 'Unassigned') building,
           COUNT(*) open,
           SUM(CASE WHEN w.priority IN ('emergency','high') THEN 1 ELSE 0 END) urgent,
           SUM(CASE WHEN w.due_date IS NOT NULL AND date(w.due_date) < date(?) THEN 1 ELSE 0 END) overdue
    FROM work_orders w LEFT JOIN units u ON u.id=w.unit_id
    WHERE w.status IN ${OPEN_SQL}
    GROUP BY 1 ORDER BY open DESC`, t);

  const byCategory = all(`
    SELECT category, COUNT(*) n FROM work_orders
    WHERE merged_into IS NULL AND date(created_at) >= date('now','-30 days') GROUP BY category ORDER BY n DESC`);

  const attention = all(`
    SELECT w.id, w.title, w.priority, w.status, w.due_date, w.source, w.created_at,
           COALESCE(NULLIF(w.building,''), u.building, '') building, u.apt
    FROM work_orders w LEFT JOIN units u ON u.id=w.unit_id
    WHERE w.status IN ${OPEN_SQL}
      AND (w.priority='emergency' OR w.status='new' OR (w.due_date IS NOT NULL AND date(w.due_date) < date(?)))
    ORDER BY CASE w.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
             date(w.due_date) LIMIT 10`, t);

  const overduePms = all(`
    SELECT p.id, p.title, p.next_due, p.freq_days, u.apt, COALESCE(NULLIF(p.building,''), u.building, '') building
    FROM pm_tasks p LEFT JOIN units u ON u.id=p.unit_id
    WHERE p.active=1 AND date(p.next_due) < date(?) ORDER BY date(p.next_due) LIMIT 10`, t);

  const recentDone = all(`
    SELECT w.id, w.title, w.completed_at, w.hours, w.assigned_to, u.apt,
           COALESCE(NULLIF(w.building,''), u.building, '') building
    FROM work_orders w LEFT JOIN units u ON u.id=w.unit_id
    WHERE w.status='done' ORDER BY w.completed_at DESC LIMIT 6`);

  const safety = one(`SELECT COUNT(*) n FROM units WHERE switch_present='no' OR switch_functioning='no'`).n;
  const equipment = one(`SELECT COUNT(*) n FROM units`).n;

  return { today: t, wo, aging, pm, month, ytd, weeks, byBuilding, byCategory,
           attention, overduePms, recentDone, safety, equipment };
}

/* ---------------- public rate limit ---------------- */

const hits = new Map();
function rateLimited(ip, max = 8, windowMs = 60 * 60 * 1000) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < windowMs);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}

/* ---------------- routes ---------------- */

module.exports = function mount(app, auth) {
  app.set('trust proxy', 1);

  const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
  const MAINT_PHONE = process.env.MAINT_PHONE || '';
  const origin = req => PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
  const clubName = () => (db.prepare('SELECT name FROM properties WHERE id=1').get() || {}).name || 'Country Club of Little Rock';

  // Friendly URLs for the public pages.
  app.get('/request', (req, res) => res.sendFile(path.join(__dirname, 'public', 'request.html')));
  app.get('/signs', (req, res) => res.sendFile(path.join(__dirname, 'public', 'signs.html')));

  /* ----- lookups for forms ----- */
  app.get('/api/wo-meta', auth, (req, res) => {
    const staff = db.prepare(`SELECT name FROM users WHERE active=1 AND role IN ('admin','manager','tech') ORDER BY name`).all().map(r => r.name);
    const vendors = req.user.role === 'staff' ? [] : db.prepare('SELECT id, name, trade, phone FROM vendors WHERE active=1 ORDER BY name').all();
    const tags = db.prepare('SELECT apt, building, system_type FROM units ORDER BY building, apt').all();
    res.json({ statuses: STATUSES, statusLabel: STATUS_LABEL, priorities: PRIORITIES, categories: CATEGORIES,
               buildings: buildingList(), departments: DEPARTMENTS, staff, tags: req.user.role === 'staff' ? [] : tags, vendors });
  });

  /* ----- work orders ----- */
  app.get('/api/workorders', auth, (req, res) => {
    ensurePmWorkOrders();
    woai.backfill();
    const view = req.query.view || 'open';
    const where = [];
    const args = [];
    if (view === 'open') { where.push(`w.status IN ${OPEN_SQL}`); if (!req.query.unit) where.push(`w.source != 'pm'`); }
    else if (view === 'new') where.push(`w.status='new'`);
    else if (view === 'mine') { where.push(`w.status IN ${OPEN_SQL}`); where.push(`w.assigned_to=?`); args.push(req.user.name); }
    else if (view === 'pm') { where.push(`w.status IN ${OPEN_SQL}`); where.push(`w.source='pm'`); }
    else if (view === 'done') where.push(`w.status IN ('done','cancelled') AND w.merged_into IS NULL`);
    if (req.user.role === 'staff') {
      // Department staff only ever see their own requests.
      where.length = 0; args.length = 0;
      // A request that was merged follows the work order it went into.
      where.push(`COALESCE((SELECT r.status FROM work_orders r WHERE r.id=w.merged_into), w.status) IN ${view === 'done' ? `('done','cancelled')` : OPEN_SQL}`);
      where.push('(w.created_by_id=? OR w.requested_by=? OR w.created_by=?)'); args.push(req.user.id, req.user.name, req.user.name);
    }
    if (req.query.vendor) { where.push('w.vendor_id=?'); args.push(parseInt(req.query.vendor, 10) || 0); }
    if (req.query.unit) { where.push('u.apt=?'); args.push(String(req.query.unit).toUpperCase()); }
    if (req.query.building) { where.push(`COALESCE(NULLIF(w.building,''), u.building)=?`); args.push(req.query.building); }
    const order = view === 'done'
      ? 'ORDER BY w.completed_at DESC, w.id DESC LIMIT 100'
      : `ORDER BY CASE w.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
                 COALESCE(w.ai_score, CASE w.priority WHEN 'emergency' THEN 90 WHEN 'high' THEN 70 WHEN 'normal' THEN 45 ELSE 20 END) DESC,
                 CASE w.status WHEN 'new' THEN 0 ELSE 1 END,
                 COALESCE(date(w.due_date),'9999-12-31'), w.id`;
    const rows = db.prepare(`
      SELECT w.id, w.title, w.description, w.category, w.priority, w.status, w.source, w.pm_id,
             w.location, w.requested_by, w.requester_dept, w.assigned_to, w.due_date,
             w.created_at, w.updated_at, w.completed_at, w.hours, w.merged_into,
             (SELECT COUNT(*) FROM work_orders m WHERE m.merged_into=w.id) merged,
             w.priority_source, w.ai_score, w.ai_reason,
             COALESCE(NULLIF(w.building,''), u.building, '') building,
             u.apt, u.system_type, v.name vendor_name, w.asset_id, a.name asset_name, w.upkeep_no,
             (w.photo IS NOT NULL AND w.photo != '') has_photo
      FROM work_orders w LEFT JOIN units u ON u.id=w.unit_id LEFT JOIN vendors v ON v.id=w.vendor_id LEFT JOIN assets a ON a.id=w.asset_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ${order}`).all(...args);
    const counts = db.prepare(`
      SELECT SUM(CASE WHEN status IN ${OPEN_SQL} AND source != 'pm' THEN 1 ELSE 0 END) open,
             SUM(CASE WHEN status='new' THEN 1 ELSE 0 END) new,
             SUM(CASE WHEN status IN ${OPEN_SQL} AND assigned_to=? THEN 1 ELSE 0 END) mine,
             SUM(CASE WHEN status IN ${OPEN_SQL} AND source='pm' THEN 1 ELSE 0 END) pm
      FROM work_orders`).get(req.user.name);
    Object.keys(counts).forEach(k => { counts[k] = counts[k] || 0; });
    if (req.user.role === 'staff') {
      const c = db.prepare(`SELECT SUM(CASE WHEN COALESCE((SELECT r.status FROM work_orders r WHERE r.id=w.merged_into), w.status) IN ${OPEN_SQL} THEN 1 ELSE 0 END) open FROM work_orders w WHERE w.created_by_id=? OR w.requested_by=? OR w.created_by=?`)
        .get(req.user.id, req.user.name, req.user.name);
      Object.keys(counts).forEach(k => { counts[k] = 0; });
      counts.open = c.open || 0;
    }
    if (req.user.role === 'staff') rows.forEach(r => { if (r.merged_into) { const k = db.prepare('SELECT status FROM work_orders WHERE id=?').get(r.merged_into); if (k) r.status = k.status; } });
    res.json({ workorders: rows, counts, today: today() });
  });

  app.get('/api/workorders/:id', auth, (req, res) => {
    const w = woFull(req.params.id);
    if (!w) return res.status(404).json({ error: 'Work order not found' });
    // Department staff see their own request, not what others wrote on ones merged into it.
    if (req.user.role === 'staff') { w.notes = w.notes.filter(n => !n.from_wo); w.merged = []; w.last_merge = null; w.seen = null; if (w.merged_to) { w.status = w.merged_to.status; w.merged_to = null; w.merged_into = null; } }
    res.json({ workorder: w });
  });

  app.get('/api/workorders/:id/photo', auth, (req, res) => {
    const r = db.prepare('SELECT photo FROM work_orders WHERE id=?').get(req.params.id);
    if (!r || !r.photo) return res.status(404).end();
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'private, max-age=86400');
    res.send(Buffer.from(r.photo, 'base64'));
  });

  app.post('/api/workorders', auth, (req, res) => {
    const b = req.body || {};
    let title = clip(b.title, 160);
    if (!title) return res.status(400).json({ error: 'Give the work order a short title' });
    // The same request arriving twice (weak signal, a second tap) is one work order.
    const same = (w, why) => { repeat.markRequest(b.req_id, w.id); res.json({ workorder: woFull(w.id), existing: true, why }); };
    const sent = repeat.seenRequest(b.req_id);
    if (sent && sent.created_by_id === req.user.id) return same(sent, 'sent');
    // Raised from an alarm or an equipment screen: one open work order per problem.
    const problem = req.user.role !== 'staff' && !b.separate ? repeat.problemOf(b) : null;
    if (problem && problem.existing) return same(problem.existing, 'open');
    if (problem && problem.free.length) title = clip(problem.free[0].title, 160) || title;
    let unit = null;
    if (b.apt) {
      unit = unitByTag(b.apt);
      if (!unit) return res.status(400).json({ error: `No equipment tagged ${String(b.apt).toUpperCase()}. Check the tag or leave it blank.` });
    }
    // An asset brings its place, and its equipment record if it has one.
    const asset = b.asset_id && req.user.role !== 'staff' ? db.prepare('SELECT id, unit_id, building, place FROM assets WHERE id=?').get(parseInt(b.asset_id, 10) || 0) : null;
    if (asset && !unit && asset.unit_id) unit = db.prepare('SELECT * FROM units WHERE id=?').get(asset.unit_id) || null;
    // A priority the person picked is kept. Anything else ("auto", blank, or
    // raised from an alarm) gets a quick guess now and the AI sets it after.
    const picked = PRIORITIES.includes(b.priority);
    const hint = PRIORITIES.includes(b.priority_hint) ? b.priority_hint : '';
    const priority = picked ? b.priority : woai.guess({ title: b.title, description: b.description, category: b.category, location: b.location, priority_hint: hint });
    const due = isDate(b.due_date) ? b.due_date : addDays(today(), PRIORITY_DAYS[priority]);
    const staff = req.user.role === 'staff';
    const assigned = staff ? '' : clip(b.assigned_to, 80);
    let photo = null;
    if (b.photo && typeof b.photo === 'string' && b.photo.length < 2000000 && /^[A-Za-z0-9+/=]+$/.test(b.photo)) photo = b.photo;
    const place = { building: clip(b.building, 80) || (asset && asset.building) || (unit && unit.building) || '', location: clip(b.location, 120) || (asset && asset.place) || '' };
    if (!b.separate) {
      const tap = repeat.secondTap(Object.assign({ title, description: clip(b.description, 4000), unit_id: unit ? unit.id : null }, place), req.user);
      if (tap) return same(tap, 'tap');
    }
    const info = db.prepare(`
      INSERT INTO work_orders (unit_id, building, location, title, description, category, priority, status,
                               source, assigned_to, due_date, requested_by, requester_dept, created_by, created_by_id, vendor_id, photo)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(unit ? unit.id : null, place.building, place.location,
        title, clip(b.description, 4000), CATEGORIES.includes(b.category) ? b.category : 'General',
        priority, staff ? 'new' : 'open', staff ? 'request' : 'tech', assigned, due,
        staff ? req.user.name : clip(b.requested_by, 80), staff ? (req.user.dept || '') : '', req.user.name, req.user.id,
        staff ? null : (parseInt(b.vendor_id, 10) || null), photo);
    const newId = info.lastInsertRowid;
    db.prepare('UPDATE work_orders SET priority_source=?, priority_hint=?, asset_id=? WHERE id=?').run(picked ? 'user' : 'ai_pending', hint, asset ? asset.id : null, newId);
    db.prepare('UPDATE work_orders SET keyed=1 WHERE id=?').run(newId);
    repeat.markRequest(b.req_id, newId);
    if (problem) repeat.link(newId, problem);
    addNote(newId, (staff ? 'Submitted by ' + req.user.name : 'Created') + (assigned ? `, assigned to ${assigned}` : '') + '.', req.user.name, 'status');
    ops.kick();
    if (picked) woai.rank(newId, { setPriority: false }).catch(() => {});
    else woai.rank(newId, { addNote, onEmergency: id => { db.prepare('UPDATE work_orders SET alerted_at=NULL WHERE id=?').run(id); ops.kick(); } }).catch(() => {});
    if (assigned && assigned !== req.user.name) ops.announceAssignment(woRow(info.lastInsertRowid), assigned).catch(() => {});
    res.json({ workorder: woFull(info.lastInsertRowid) });
  });

  app.put('/api/workorders/:id', auth, (req, res) => {
    const w = woRow(req.params.id);
    if (!w) return res.status(404).json({ error: 'Work order not found' });
    const b = req.body || {};
    if (w.merged_into) return res.status(409).json({ error: `#${w.id} was merged into #${repeat.rootId(w.id)}. Change that one, or undo the merge there.` });
    const changes = [];
    const set = [];
    const args = [];
    const field = (col, val, label) => {
      if (val === undefined || val === w[col]) return;
      set.push(`${col}=?`); args.push(val);
      if (label) changes.push(label);
    };

    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) return res.status(400).json({ error: 'Unknown status' });
      if (b.status === 'done') return res.status(400).json({ error: 'Use Complete to close a work order' });
      field('status', b.status, `Status: ${STATUS_LABEL[b.status]}`);
      if (b.status === 'in_progress' && !w.started_at) set.push(`started_at=datetime('now')`);
      if (b.status === 'cancelled') set.push(`completed_at=datetime('now')`);
      if (w.status === 'done' || w.status === 'cancelled') set.push('completed_at=NULL');
    }
    if (b.priority !== undefined) {
      if (!PRIORITIES.includes(b.priority)) return res.status(400).json({ error: 'Unknown priority' });
      if (b.priority !== w.priority || w.priority_source !== 'user') { set.push(`priority_source='user'`); }
      field('priority', b.priority, `Priority: ${b.priority}`);
    }
    if (b.assigned_to !== undefined) field('assigned_to', clip(b.assigned_to, 80), b.assigned_to ? `Assigned to ${clip(b.assigned_to, 80)}` : 'Unassigned');
    if (b.vendor_id !== undefined) {
      const vid = parseInt(b.vendor_id, 10) || null;
      const v = vid ? db.prepare('SELECT name FROM vendors WHERE id=?').get(vid) : null;
      if (vid && !v) return res.status(400).json({ error: 'Vendor not found' });
      field('vendor_id', vid, v ? `Sent to vendor: ${v.name}` : 'Vendor removed');
    }
    if (b.due_date !== undefined) field('due_date', isDate(b.due_date) ? b.due_date : null, `Due ${b.due_date || 'cleared'}`);
    if (b.title !== undefined && clip(b.title, 160)) field('title', clip(b.title, 160));
    if (b.description !== undefined) field('description', clip(b.description, 4000));
    if (b.location !== undefined) field('location', clip(b.location, 120));
    if (b.building !== undefined) field('building', clip(b.building, 80));
    if (b.category !== undefined && CATEGORIES.includes(b.category)) field('category', b.category);
    if (b.apt !== undefined) {
      if (b.apt) {
        const u = unitByTag(b.apt);
        if (!u) return res.status(400).json({ error: `No equipment tagged ${String(b.apt).toUpperCase()}` });
        field('unit_id', u.id, `Linked to ${u.apt}`);
        if (!w.building && u.building) { set.push('building=?'); args.push(u.building); }
      } else field('unit_id', null, 'Equipment unlinked');
    }
    if (b.asset_id !== undefined) {
      const a = b.asset_id ? db.prepare('SELECT id, name, unit_id FROM assets WHERE id=?').get(parseInt(b.asset_id, 10) || 0) : null;
      if (b.asset_id && !a) return res.status(400).json({ error: 'That asset is not on file' });
      field('asset_id', a ? a.id : null, a ? `Asset: ${a.name}` : 'Asset unlinked');
      if (a && a.unit_id && !w.unit_id && b.apt === undefined) field('unit_id', a.unit_id);
    }
    // Accepting a new request moves it into the queue.
    if (w.status === 'new' && b.status === undefined && (b.assigned_to || b.priority)) {
      set.push(`status='open'`); changes.push('Accepted');
    }

    if (set.length) {
      set.push(`updated_at=datetime('now')`);
      db.prepare(`UPDATE work_orders SET ${set.join(', ')} WHERE id=?`).run(...args, w.id);
      if (changes.length) addNote(w.id, changes.join('. ') + '.', req.user.name, 'status');
      if (b.assigned_to && clip(b.assigned_to, 80) !== w.assigned_to && clip(b.assigned_to, 80) !== req.user.name) {
        ops.announceAssignment(woRow(w.id), clip(b.assigned_to, 80)).catch(() => {});
      }
      if (b.priority === 'emergency' && w.priority !== 'emergency') {
        db.prepare('UPDATE work_orders SET alerted_at=NULL WHERE id=?').run(w.id);
        ops.kick();
      }
    }
    res.json({ workorder: woFull(w.id) });
  });

  app.post('/api/workorders/:id/note', auth, (req, res) => {
    const w = woRow(req.params.id);
    if (!w) return res.status(404).json({ error: 'Work order not found' });
    const body = clip((req.body || {}).body, 2000);
    if (!body) return res.status(400).json({ error: 'Write a note first' });
    // A note on a merged request goes to the work order being worked on.
    const to = repeat.rootId(w.id);
    addNote(to, to === w.id ? body : `${body} (added on #${w.id})`, req.user.name, 'note');
    db.prepare(`UPDATE work_orders SET updated_at=datetime('now') WHERE id=?`).run(to);
    if (to !== w.id && req.user.role === 'staff') addNote(w.id, body, req.user.name, 'note'); // so the sender still sees it
    res.json({ workorder: woFull(w.id) });
  });

  app.post('/api/workorders/:id/complete', auth, (req, res) => {
    const w = woRow(req.params.id);
    if (!w) return res.status(404).json({ error: 'Work order not found' });
    if (w.status === 'done') return res.status(400).json({ error: 'Already completed' });
    if (w.merged_into) return res.status(409).json({ error: `#${w.id} was merged into #${repeat.rootId(w.id)}. Close that one.` });
    const b = req.body || {};
    const hasReadings = Array.isArray(b.readings) && b.readings.some(r => r && r.value !== '' && r.value != null && !isNaN(parseFloat(r.value)));
    if (!clip(b.resolution, 10) && !(Array.isArray(b.checklist_done) && b.checklist_done.length) && !hasReadings) {
      return res.status(400).json({ error: 'Say what you did before closing it out' });
    }
    db.transaction(() => completeWorkOrder(w, b, req.user.name))();
    res.json({ workorder: woFull(w.id) });
  });

  /* ----- preventive maintenance ----- */
  app.get('/api/pm', auth, (req, res) => {
    ensurePmWorkOrders();
    const rows = db.prepare(`
      SELECT p.*, u.apt, u.system_type, COALESCE(NULLIF(p.building,''), u.building, '') bldg,
             (SELECT w.id FROM work_orders w WHERE w.pm_id=p.id AND w.status IN ${OPEN_SQL} LIMIT 1) open_wo
      FROM pm_tasks p LEFT JOIN units u ON u.id=p.unit_id
      WHERE p.active=1
      ORDER BY date(p.next_due), p.id`).all().map(hooks.decoratePm);
    res.json({ pms: rows, today: today() });
  });

  app.post('/api/pm', auth, (req, res) => {
    const b = req.body || {};
    const title = clip(b.title, 160);
    if (!title) return res.status(400).json({ error: 'Name the task' });
    const freq = parseInt(b.freq_days, 10);
    if (!freq || freq < 1 || freq > 3650) return res.status(400).json({ error: 'Pick how often it repeats' });
    let unit = null;
    if (b.apt) {
      unit = unitByTag(b.apt);
      if (!unit) return res.status(400).json({ error: `No equipment tagged ${String(b.apt).toUpperCase()}` });
    }
    const lead = Math.max(0, Math.min(60, parseInt(b.lead_days, 10) || (freq <= 7 ? 1 : freq <= 30 ? 5 : 10)));
    const info = db.prepare(`INSERT INTO pm_tasks (unit_id, building, title, checklist, category, freq_days, lead_days, next_due)
                             VALUES (?,?,?,?,?,?,?,?)`)
      .run(unit ? unit.id : null, clip(b.building, 80) || (unit && unit.building) || '', title,
        clip(b.checklist, 3000), CATEGORIES.includes(b.category) ? b.category : 'PM', freq, lead,
        isDate(b.next_due) ? b.next_due : today());
    const err = hooks.saveExtras(info.lastInsertRowid, b);
    if (err) return res.status(400).json({ error: err });
    ensurePmWorkOrders();
    res.json({ id: info.lastInsertRowid });
  });

  app.put('/api/pm/:id', auth, (req, res) => {
    const p = db.prepare('SELECT * FROM pm_tasks WHERE id=?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {};
    const freq = b.freq_days !== undefined ? parseInt(b.freq_days, 10) : p.freq_days;
    if (!freq || freq < 1) return res.status(400).json({ error: 'Pick how often it repeats' });
    db.prepare(`UPDATE pm_tasks SET title=?, checklist=?, category=?, freq_days=?, lead_days=?, next_due=? WHERE id=?`)
      .run(clip(b.title, 160) || p.title, b.checklist !== undefined ? clip(b.checklist, 3000) : p.checklist,
        CATEGORIES.includes(b.category) ? b.category : p.category, freq,
        b.lead_days !== undefined ? Math.max(0, Math.min(60, parseInt(b.lead_days, 10) || 0)) : p.lead_days,
        isDate(b.next_due) ? b.next_due : p.next_due, p.id);
    const err = hooks.saveExtras(p.id, b);
    if (err) return res.status(400).json({ error: err });
    // Keep an open PM work order's due date in step.
    if (isDate(b.next_due)) {
      db.prepare(`UPDATE work_orders SET due_date=? WHERE pm_id=? AND status IN ${OPEN_SQL}`).run(b.next_due, p.id);
    }
    res.json({ ok: true });
  });

  app.delete('/api/pm/:id', auth, (req, res) => {
    const p = db.prepare('SELECT * FROM pm_tasks WHERE id=?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Not found' });
    db.prepare('UPDATE pm_tasks SET active=0 WHERE id=?').run(p.id);
    const open = db.prepare(`SELECT id FROM work_orders WHERE pm_id=? AND status IN ${OPEN_SQL}`).all(p.id);
    open.forEach(o => {
      db.prepare(`UPDATE work_orders SET status='cancelled', completed_at=datetime('now'), updated_at=datetime('now') WHERE id=?`).run(o.id);
      addNote(o.id, 'PM task removed from the schedule.', req.user.name, 'status');
    });
    res.json({ ok: true });
  });

  app.post('/api/pm/starter', auth, (req, res) => {
    const made = createStarterPlan(req.user.name);
    const opened = ensurePmWorkOrders();
    res.json({ created: made, opened });
  });

  /* ----- dashboard ----- */
  app.get('/api/dashboard', auth, (req, res) => res.json(dashboard()));

  /* ----- public request portal (no login) ----- */
  app.get('/api/public/info', (req, res) => {
    res.json({ club: clubName(), buildings: buildingList(), departments: DEPARTMENTS, phone: MAINT_PHONE });
  });

  app.post('/api/public/request', (req, res) => {
    const b = req.body || {};
    if (b.website) return res.json({ ticket: 0, code: '' }); // honeypot field, bots fill it
    if (rateLimited(require('./security').ipOf(req))) return res.status(429).json({ error: 'Too many requests from this device. Call maintenance directly.' });
    const name = clip(b.name, 80);
    const what = clip(b.description, 2000);
    const building = clip(b.building, 80);
    if (!name) return res.status(400).json({ error: 'Enter your name' });
    if (!building) return res.status(400).json({ error: 'Pick the building' });
    if (what.length < 5) return res.status(400).json({ error: 'Describe the problem' });
    const urgency = { emergency: 'emergency', today: 'high', week: 'normal', whenever: 'low' }[b.urgency] || 'normal';
    let photo = null;
    if (b.photo && typeof b.photo === 'string') {
      // Client shrinks photos first. Anything still over ~1.5MB is refused.
      if (b.photo.length > 2000000) return res.status(400).json({ error: 'That photo is too large. Try again without it.' });
      if (/^[A-Za-z0-9+/=]+$/.test(b.photo)) photo = b.photo;
    }
    const location = clip(b.location, 120);
    const firstLine = what.split(/[.\n!?]/)[0].slice(0, 90).trim() || 'Maintenance request';
    const title = (location ? `${location}: ` : '') + firstLine;
    const code = trackCode();
    const info = db.prepare(`
      INSERT INTO work_orders (building, location, title, description, category, priority, status, source,
                               requested_by, requester_dept, requester_contact, due_date, photo, track_code, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(building, location, title.slice(0, 160), what, 'General', urgency, 'new', 'request',
        name, clip(b.department, 60), clip(b.contact, 120), addDays(today(), PRIORITY_DAYS[urgency]),
        photo, code, name);
    addNote(info.lastInsertRowid, `Submitted through the request page${b.department ? ' (' + clip(b.department, 60) + ')' : ''}.`, name, 'status');
    ops.kick();
    res.json({ ticket: info.lastInsertRowid, code });
  });

  app.get('/api/public/status/:code', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 8) return res.status(404).json({ error: 'Not found' });
    const w = db.prepare('SELECT id, title, status, created_at, updated_at, completed_at, building, location, merged_into FROM work_orders WHERE track_code=?').get(code);
    if (!w) return res.status(404).json({ error: 'Not found' });
    const at = repeat.rootId(w.id);
    if (at !== w.id) Object.assign(w, db.prepare('SELECT status, updated_at, completed_at FROM work_orders WHERE id=?').get(at));
    const last = db.prepare(`SELECT body, at FROM wo_notes WHERE wo_id=? AND kind='status' ORDER BY id DESC LIMIT 1`).get(at);
    res.json({ ticket: w.id, title: w.title, building: w.building, location: w.location,
               status: w.status, label: STATUS_LABEL[w.status] || w.status,
               created_at: w.created_at, updated_at: w.updated_at, completed_at: w.completed_at,
               last_update: last ? last.at : null });
  });

  // QR code that opens the request page, optionally with the building filled in.
  app.get('/api/public/qr.svg', async (req, res) => {
    const b = clip(req.query.b, 80);
    const url = origin(req) + '/request' + (b ? '?b=' + encodeURIComponent(b) : '');
    try {
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M',
        color: { dark: '#1F3A63', light: '#FFFFFF' } });
      res.set('Content-Type', 'image/svg+xml');
      res.set('Cache-Control', 'public, max-age=3600');
      res.send(svg);
    } catch (e) {
      res.status(500).end();
    }
  });
  app.get('/api/public/request-url', (req, res) => res.json({ url: origin(req) + '/request' }));
};

module.exports.ensurePmWorkOrders = ensurePmWorkOrders;
module.exports.createStarterPlan = createStarterPlan;
module.exports.addStarterPMs = ids => createStarterPlan('AHU sheet', ids);
module.exports.addDays = addDays;
module.exports.STARTER = STARTER;
module.exports.OPEN_SQL = OPEN_SQL;
module.exports.addNote = addNote;
module.exports.completeWorkOrder = completeWorkOrder;
