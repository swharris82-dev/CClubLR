/**
 * Refrigerant leak log (EPA leak repair records).
 *
 * Each appliance (a chiller circuit, the walk-in, an ice machine, a split
 * system) has a refrigerant, a full charge in pounds and a type: comfort
 * cooling, commercial refrigeration or industrial process refrigeration.
 * Techs log every add, recovery, leak inspection, repair and verification
 * test. On every add the app works out the annualized leak rate the way
 * EPA asks for it:
 *
 *   leak rate % = lbs added / full charge x 365 / days since the last add
 *                 (365 if nothing was added in the past year) x 100
 *
 * and compares it with the trigger rate for the type (comfort 10%,
 * commercial refrigeration 20%, industrial process 30%). Over the trigger
 * starts a 30-day repair clock: a repair and a follow-up verification test
 * close it (or a retrofit or retirement plan). More than 125% of the full
 * charge added in a calendar year is flagged as a chronic leaker, which
 * has a report due to EPA by March 1 of the next year.
 *
 * Who it covers (checked here, still worth confirming against the rule):
 *   HFCs and other substitutes with a GWP above 53, 15 lb or more of charge
 *     (Technology Transitions / Emissions Reduction rule, 40 CFR part 84, from Jan 1 2026)
 *   R-22, R-123 and other ozone-depleting refrigerants, 50 lb or more
 *     (Section 608, 40 CFR part 82 subpart F)
 * Smaller appliances can still be logged; they just show "not covered".
 * Records are kept and shown for 3 years.
 *
 * Mounted from server.js:  require('./refrigerant').mount(app, auth)
 */
const { db, getOrCreateUnit } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS ref_appliances (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id     INTEGER,
  apt         TEXT DEFAULT '',
  name        TEXT NOT NULL,
  refrigerant TEXT DEFAULT '',
  charge_lb   REAL,
  kind        TEXT DEFAULT 'comfort',
  location    TEXT DEFAULT '',
  notes       TEXT DEFAULT '',
  retired_at  TEXT,
  updated_by  TEXT DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ref_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  appliance_id INTEGER NOT NULL,
  on_date      TEXT NOT NULL,
  kind         TEXT NOT NULL,
  lbs          REAL,
  tech         TEXT DEFAULT '',
  cert         TEXT DEFAULT '',
  wo_id        INTEGER,
  result       TEXT DEFAULT '',
  notes        TEXT DEFAULT '',
  leak_rate    REAL,
  created_by   TEXT DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ref_ev ON ref_events(appliance_id, on_date);
`);

// Global warming potentials (AR4, the values EPA's rules use) and whether the
// refrigerant depletes ozone. A blend not listed here is treated as an HFC.
const GAS = {
  'R-22': { gwp: 1810, ods: true }, 'R-123': { gwp: 77, ods: true }, 'R-11': { gwp: 4750, ods: true }, 'R-12': { gwp: 10900, ods: true },
  'R-502': { gwp: 4657, ods: true }, 'R-401A': { gwp: 1182, ods: true }, 'R-409A': { gwp: 1585, ods: true },
  'R-410A': { gwp: 2088 }, 'R-134A': { gwp: 1430 }, 'R-404A': { gwp: 3922 }, 'R-407A': { gwp: 2107 }, 'R-407C': { gwp: 1774 },
  'R-407F': { gwp: 1825 }, 'R-422D': { gwp: 2729 }, 'R-427A': { gwp: 2138 }, 'R-438A': { gwp: 2265 }, 'R-507A': { gwp: 3985 },
  'R-417A': { gwp: 2346 }, 'R-421A': { gwp: 2631 }, 'R-448A': { gwp: 1387 }, 'R-449A': { gwp: 1397 }, 'R-513A': { gwp: 631 },
  'R-32': { gwp: 675 }, 'R-452B': { gwp: 698 }, 'R-454B': { gwp: 466 }, 'R-454C': { gwp: 148 }, 'R-455A': { gwp: 148 },
  'R-514A': { gwp: 2 }, 'R-1234ZE': { gwp: 7 }, 'R-1234YF': { gwp: 4 }, 'R-1233ZD': { gwp: 1 },
  'R-290': { gwp: 3 }, 'R-600A': { gwp: 3 }, 'R-744': { gwp: 1 }, 'R-717': { gwp: 0 }
};
const TRIGGER = { comfort: 10, commercial: 20, ipr: 30 };
const KIND_LABEL = { comfort: 'Comfort cooling', commercial: 'Commercial refrigeration', ipr: 'Industrial process refrigeration' };
const EVENTS = {
  add: 'Refrigerant added', recover: 'Refrigerant recovered', inspect: 'Leak inspection', repair: 'Leak repair',
  initial_test: 'Initial verification test', followup_test: 'Follow-up verification test',
  plan: 'Retrofit or retirement plan', retire: 'Retired or replaced', note: 'Note'
};

const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const canEdit = u => !['staff', 'viewer'].includes(u.role);
const canDelete = u => ['admin', 'manager'].includes(u.role);
const dayMs = 86400000;
const days = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / dayMs);
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * dayMs).toISOString().slice(0, 10);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TZ_NAME || 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function normGas(s) {
  const t = String(s || '').toUpperCase().replace(/\s+/g, '').replace(/^R(?=\d)/, 'R-').replace(/^(\d)/, 'R-$1');
  return t;
}
function gasInfo(s) {
  const g = normGas(s);
  if (!g) return { name: '', known: false };
  const i = GAS[g];
  return i ? Object.assign({ name: g, known: true }, i) : { name: g, known: false, gwp: null, ods: false };
}

// Which rule covers this appliance, if any.
function coverage(a) {
  const g = gasInfo(a.refrigerant), lb = num(a.charge_lb);
  if (!g.name) return { covered: false, why: 'Add the refrigerant to check whether EPA leak repair rules apply.' };
  if (lb == null) return { covered: false, why: 'Add the full charge from the nameplate to check whether EPA leak repair rules apply.' };
  if (g.ods) return lb >= 50
    ? { covered: true, rule: 'Section 608 (ozone-depleting refrigerant, 50 lb or more)' }
    : { covered: false, why: `${g.name} under 50 lb is below the Section 608 leak repair threshold.` };
  if (g.known && g.gwp <= 53) return { covered: false, why: `${g.name} has a GWP of ${g.gwp}, below the 53 cutoff for the HFC leak repair rule.` };
  return lb >= 15
    ? { covered: true, rule: 'HFC leak repair rule (15 lb or more, from Jan 1 2026)' + (g.known ? '' : `; ${g.name} is not in the app's list, so it is treated as an HFC`) }
    : { covered: false, why: `Under 15 lb is below the HFC leak repair threshold.` };
}

// Annualized leak rate for an add, from the add before it.
function leakRate(lbs, charge, prevAddDate, onDate) {
  if (!(lbs > 0) || !(charge > 0)) return null;
  let d = prevAddDate ? days(prevAddDate, onDate) : 365;
  if (!(d > 0) || d > 365) d = 365;
  return Math.round(lbs / charge * (365 / d) * 1000) / 10;
}

function eventsFor(id) {
  return db.prepare('SELECT * FROM ref_events WHERE appliance_id=? ORDER BY on_date, id').all(id);
}

// Recompute stored leak rates (an add entered out of order changes the next one).
function recompute(a) {
  const ev = eventsFor(a.id);
  let prev = null;
  const up = db.prepare('UPDATE ref_events SET leak_rate=? WHERE id=?');
  for (const e of ev) {
    if (e.kind !== 'add') continue;
    const r = leakRate(e.lbs, num(a.charge_lb), prev, e.on_date);
    if (r !== e.leak_rate) up.run(r, e.id);
    prev = e.on_date;
  }
}

// Where the appliance stands: last rate, open repair clock, chronic flag.
function status(a) {
  const ev = eventsFor(a.id);
  const cov = coverage(a);
  const trig = TRIGGER[a.kind] || 10;
  const t = today();
  const adds = ev.filter(e => e.kind === 'add');
  const last = adds[adds.length - 1] || null;
  // Latest add over the trigger that has not been closed by a repair plus a
  // passing follow-up test (or a plan / retirement) on or after it.
  let open = null;
  for (const e of adds) {
    if (e.leak_rate == null || e.leak_rate <= trig) continue;
    const after = ev.filter(x => x.on_date >= e.on_date && x.id !== e.id);
    const repaired = after.some(x => x.kind === 'repair');
    const followOk = after.some(x => x.kind === 'followup_test' && !/fail/i.test(x.result || ''));
    const planned = after.some(x => x.kind === 'plan' || x.kind === 'retire');
    if ((repaired && followOk) || planned) { open = null; continue; }
    const due = addDays(e.on_date, 30);
    open = { add_id: e.id, on_date: e.on_date, rate: e.leak_rate, due, days_left: days(t, due), repaired, followOk,
      initialOk: after.some(x => x.kind === 'initial_test' && !/fail/i.test(x.result || '')) };
  }
  // Chronic leaker: more than 125% of full charge added in a calendar year.
  const byYear = {};
  for (const e of adds) { const y = e.on_date.slice(0, 4); byYear[y] = (byYear[y] || 0) + (num(e.lbs) || 0); }
  const charge = num(a.charge_lb);
  const chronic = charge > 0 ? Object.entries(byYear).filter(([, lb]) => lb > charge * 1.25).map(([y, lb]) => ({ year: +y, lbs: Math.round(lb * 10) / 10, report_due: (+y + 1) + '-03-01' })) : [];
  const yr = t.slice(0, 4);
  return {
    covered: cov.covered, rule: cov.rule || '', why: cov.why || '', trigger: trig, kind_label: KIND_LABEL[a.kind] || KIND_LABEL.comfort,
    gwp: gasInfo(a.refrigerant).gwp, last_add: last ? { on_date: last.on_date, lbs: last.lbs, rate: last.leak_rate } : null,
    added_this_year: Math.round((byYear[yr] || 0) * 10) / 10, open, chronic,
    level: !cov.covered ? 'none' : open ? (open.days_left < 0 ? 'late' : 'open') : chronic.length ? 'chronic' : 'ok'
  };
}

function shape(a, withEvents) {
  const s = status(a);
  const o = Object.assign({}, a, { status: s });
  if (withEvents) {
    const cut = addDays(today(), -365 * 3);
    o.events = eventsFor(a.id).filter(e => e.on_date >= cut).reverse().map(e => Object.assign({}, e, { kind_label: EVENTS[e.kind] || e.kind }));
    o.older = eventsFor(a.id).filter(e => e.on_date < cut).length;
  }
  return o;
}

function readAppliance(b, prev) {
  const kind = ['comfort', 'commercial', 'ipr'].includes(b.kind) ? b.kind : (prev && prev.kind) || 'comfort';
  return {
    name: clip(b.name, 120) || (prev && prev.name) || '',
    refrigerant: b.refrigerant !== undefined ? normGas(clip(b.refrigerant, 20)) : (prev ? prev.refrigerant : ''),
    charge_lb: b.charge_lb !== undefined ? num(b.charge_lb) : (prev ? prev.charge_lb : null),
    kind, location: b.location !== undefined ? clip(b.location, 120) : (prev ? prev.location : ''),
    notes: b.notes !== undefined ? clip(b.notes, 1000) : (prev ? prev.notes : '')
  };
}

// For the Plant summary and the morning brief: anything that needs action.
function dueList() {
  return db.prepare('SELECT * FROM ref_appliances WHERE retired_at IS NULL').all().map(a => shape(a))
    .filter(a => ['open', 'late', 'chronic'].includes(a.status.level));
}

function mount(app, auth) {
  app.get('/api/refrigerant', auth, (req, res) => {
    const list = db.prepare('SELECT * FROM ref_appliances ORDER BY retired_at IS NOT NULL, apt, name').all().map(a => shape(a));
    res.json({ appliances: list, events: EVENTS, kinds: KIND_LABEL, triggers: TRIGGER, gases: Object.keys(GAS) });
  });
  app.get('/api/refrigerant/:id', auth, (req, res) => {
    const a = db.prepare('SELECT * FROM ref_appliances WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    res.json(shape(a, true));
  });
  app.get('/api/unit/:apt/refrigerant', auth, (req, res) => {
    const u = db.prepare('SELECT id FROM units WHERE property_id=1 AND apt=?').get(String(req.params.apt).trim().toUpperCase());
    if (!u) return res.json({ appliances: [] });
    const list = db.prepare('SELECT * FROM ref_appliances WHERE unit_id=? ORDER BY retired_at IS NOT NULL, name').all(u.id).map(a => shape(a, true));
    // Offer the refrigerant already on the equipment record as a starting point.
    const eq = db.prepare("SELECT refrigerant FROM equipment WHERE unit_id=? AND refrigerant<>'' LIMIT 1").get(u.id);
    res.json({ appliances: list, suggest: eq ? normGas(eq.refrigerant) : '' });
  });
  app.post('/api/refrigerant', auth, (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Your role can view the refrigerant log but not change it' });
    const b = req.body || {};
    const f = readAppliance(b);
    let unitId = null, apt = '';
    if (b.apt) { const u = getOrCreateUnit(b.apt); unitId = u.id; apt = u.apt; }
    if (!f.name) f.name = apt || 'Appliance';
    const r = db.prepare('INSERT INTO ref_appliances (unit_id, apt, name, refrigerant, charge_lb, kind, location, notes, updated_by) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(unitId, apt, f.name, f.refrigerant, f.charge_lb, f.kind, f.location, f.notes, req.user.name || '');
    res.json(shape(db.prepare('SELECT * FROM ref_appliances WHERE id=?').get(r.lastInsertRowid), true));
  });
  app.put('/api/refrigerant/:id', auth, (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Your role can view the refrigerant log but not change it' });
    const a = db.prepare('SELECT * FROM ref_appliances WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    const f = readAppliance(req.body || {}, a);
    db.prepare(`UPDATE ref_appliances SET name=?, refrigerant=?, charge_lb=?, kind=?, location=?, notes=?, updated_by=?, updated_at=datetime('now') WHERE id=?`)
      .run(f.name, f.refrigerant, f.charge_lb, f.kind, f.location, f.notes, req.user.name || '', a.id);
    const n = db.prepare('SELECT * FROM ref_appliances WHERE id=?').get(a.id);
    recompute(n);
    res.json(shape(n, true));
  });
  app.delete('/api/refrigerant/:id', auth, (req, res) => {
    if (!canDelete(req.user)) return res.status(403).json({ error: 'Only a manager can remove an appliance from the log' });
    const a = db.prepare('SELECT * FROM ref_appliances WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    // EPA wants 3 years of records, so an appliance with history is retired, not erased.
    if (db.prepare('SELECT COUNT(*) c FROM ref_events WHERE appliance_id=?').get(a.id).c) {
      db.prepare('UPDATE ref_appliances SET retired_at=? WHERE id=?').run(today(), a.id);
      return res.json({ ok: true, retired: true });
    }
    db.prepare('DELETE FROM ref_appliances WHERE id=?').run(a.id);
    res.json({ ok: true });
  });
  app.post('/api/refrigerant/:id/events', auth, (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Your role can view the refrigerant log but not change it' });
    const a = db.prepare('SELECT * FROM ref_appliances WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {};
    const kind = EVENTS[b.kind] ? b.kind : null;
    if (!kind) return res.status(400).json({ error: 'Pick what was done' });
    const on = isDate(b.on_date) ? b.on_date : today();
    if (on > today()) return res.status(400).json({ error: 'The date is in the future' });
    const lbs = num(b.lbs);
    if ((kind === 'add' || kind === 'recover') && !(lbs > 0)) return res.status(400).json({ error: 'Enter the pounds ' + (kind === 'add' ? 'added' : 'recovered') });
    if (lbs != null && (lbs < 0 || lbs > 20000)) return res.status(400).json({ error: 'Check the pounds' });
    const wo = parseInt(b.wo_id, 10);
    db.prepare('INSERT INTO ref_events (appliance_id, on_date, kind, lbs, tech, cert, wo_id, result, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(a.id, on, kind, lbs, clip(b.tech, 80) || req.user.name || '', clip(b.cert, 40), wo > 0 ? wo : null,
        clip(b.result, 40), clip(b.notes, 1000), req.user.name || '');
    if (kind === 'retire') db.prepare('UPDATE ref_appliances SET retired_at=? WHERE id=?').run(on, a.id);
    recompute(a);
    res.json(shape(db.prepare('SELECT * FROM ref_appliances WHERE id=?').get(a.id), true));
  });
  app.delete('/api/refrigerant/events/:id', auth, (req, res) => {
    if (!canDelete(req.user)) return res.status(403).json({ error: 'Only a manager can remove a log entry' });
    const e = db.prepare('SELECT * FROM ref_events WHERE id=?').get(req.params.id);
    if (!e) return res.status(404).json({ error: 'Not found' });
    db.prepare('DELETE FROM ref_events WHERE id=?').run(e.id);
    const a = db.prepare('SELECT * FROM ref_appliances WHERE id=?').get(e.appliance_id);
    recompute(a);
    res.json(shape(a, true));
  });
}

module.exports = { mount, leakRate, coverage, status, dueList, gasInfo, normGas, TRIGGER, EVENTS };
