/*
 * Changing Alerton's own schedule hours from the app (1/2027).
 *
 * The building controllers keep running every schedule. An edit here changes the
 * weekly hours they hold, through the HVAC PC, so it still works with the
 * internet down. It is OFF until an admin or manager tests it on one real
 * schedule (change, look in Compass, put back) and then turns it on.
 *
 * Every edit carries the hours the person was looking at. The HVAC PC writes only
 * if the controller still holds those, saves the old week, reads back, and puts
 * the old week back if it doesn't match. Holidays are never touched.
 */
const { db } = require('./db');
db.exec(`CREATE TABLE IF NOT EXISTS bas_sched_edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sched TEXT NOT NULL, dev INTEGER, obj TEXT, name TEXT, units TEXT, old_week TEXT, new_week TEXT, reason TEXT,
  requested_by TEXT, requested_by_id TEXT, created_at TEXT, sent_at TEXT, done_at TEXT, status TEXT DEFAULT 'pending', result TEXT, undo_of INTEGER);
CREATE INDEX IF NOT EXISTS bas_sched_edits_s ON bas_sched_edits (sched, id);`);
if (!db.prepare('PRAGMA table_info(bas_sched_read)').all().some(c => c.name === 'def')) db.exec('ALTER TABLE bas_sched_read ADD COLUMN def REAL');

const C = () => require('./controls');
const iso = d => (d || new Date()).toISOString();
const bad = (s, m) => Object.assign(new Error(m), { status: s });
const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const min = t => +t.slice(0, 2) * 60 + +t.slice(3);
const tm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function spans(ev) { let s = null; const out = []; for (const [t, v] of (ev || []).slice().sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) { if (v != null && v >= 1) { if (s == null) s = min(t); } else if (s != null) { if (min(t) > s) out.push([s, min(t)]); s = null; } } if (s != null && s < 1440) out.push([s, 1440]); return out; }
const same = (a, b) => JSON.stringify(DAY.map((_, i) => spans(a[i]))) === JSON.stringify(DAY.map((_, i) => spans(b[i])));

/* What the person typed: seven days of [start, stop] in minutes. */
function weekFrom(w) {
  if (!Array.isArray(w) || w.length !== 7) throw bad(400, 'Send all seven days');
  return w.map((d, i) => {
    const L = (Array.isArray(d) ? d : []).map(x => [Number(x && x[0]), Number(x && x[1])]).sort((a, b) => a[0] - b[0]);
    if (L.length > 4) throw bad(400, `${DAY[i]}: four occupied times is the most for one day`);
    L.forEach(([a, b], k) => {
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > 1440 || a >= b) throw bad(400, `${DAY[i]}: the stop time has to be after the start time.`);
      if (k && a <= L[k - 1][1]) throw bad(400, `${DAY[i]}: two occupied times overlap or touch. Make them one.`);
    });
    return L.flatMap(([a, b]) => [[tm(a), 1], [tm(b), 0]]);
  });
}
/* Why a schedule's hours can't be changed from here, '' when they can. */
function blocked(s, u) {
  const v = s.week.flat().map(e => e[1]);
  if (v.some(x => x != null && x !== 0 && x !== 1)) return 'This one uses more than occupied and unoccupied, so change it in Compass.';
  if (s.def != null && s.def >= 1) return 'This one is occupied unless its hours say otherwise, so change it in Compass.';
  if (!v.includes(1)) return 'This one has no occupied hours to copy yet. Set the first ones in Compass.';
  if (!u.eids.length && !u.others.length) return 'The app does not know what this runs. Set its units first.';
  if (u.how === 'name') return 'Its units were matched by name only. Check them under Units on it and save, then you can change the hours.';
  return '';
}

/* ---------- off, test, on ---------- */
function state() {
  const g = C().getS, mode = ['test', 'on'].includes(g('sched_mode')) ? g('sched_mode') : 'off', test = g('sched_test') || '', since = g('sched_test_at') || '';
  const one = db.prepare(`SELECT * FROM bas_sched_edits WHERE sched=? AND status='done' AND undo_of IS NULL AND created_at>=? ORDER BY id DESC LIMIT 1`).get(test, since);
  const back = one && db.prepare(`SELECT id FROM bas_sched_edits WHERE undo_of=? AND status='done' LIMIT 1`).get(one.id);
  return { mode, test, changed: !!(since && one), back: !!(since && back), by: g('sched_mode_by') || '', at: g('sched_mode_at') || '' };
}
const canEdit = u => ['admin', 'manager'].includes(u.role);
function gate(user) {
  const c = C(), g = c.gatewayStatus(), pc = c.getS('gw_sched') === '1';
  return { can: canEdit(user), pc, online: g.online, enabled: g.enabled,
    why: !canEdit(user) ? 'Only an admin or manager can change schedule hours.' : !pc ? 'The HVAC PC needs its update first. Run update_2027_01_02.bat on it once.' : !g.enabled ? 'Remote control is off. Turn it on at the top of Plant > Controls.' : !g.writes_allowed ? 'Writing is turned off on the HVAC PC.' : '' };
}
const allowed = (st, id) => st.mode === 'on' || (st.mode === 'test' && st.test === id);

function expire() {
  db.prepare(`UPDATE bas_sched_edits SET status='expired', done_at=?, result='The HVAC PC did not pick it up within 10 minutes. Nothing was written.' WHERE status='pending' AND created_at<?`).run(iso(), iso(new Date(Date.now() - 6e5)));
  const n = db.prepare(`UPDATE bas_sched_edits SET status='unsure', done_at=?, result='Sent to the HVAC PC but no answer came back. Check this schedule in Compass.' WHERE status='sent' AND sent_at<?`).run(iso(), iso(new Date(Date.now() - 8 * 6e4)));
  if (n.changes) C().setS('sched_read_req', '1');
}
const pub = e => e && { id: e.id, status: e.status, result: e.result, by: e.requested_by, at: e.done_at || e.created_at, reason: e.reason, undo: !!e.undo_of, old: JSON.parse(e.old_week), week: JSON.parse(e.new_week) };
/* Adds to one schedule: can it be changed, its last change, and what can be put back. */
function extra(s, u, st, g) {
  const last = db.prepare('SELECT * FROM bas_sched_edits WHERE sched=? ORDER BY id DESC LIMIT 1').get(s.id), b = blocked(s, u);
  const busy = !!last && ['pending', 'sent'].includes(last.status), done = db.prepare(`SELECT * FROM bas_sched_edits WHERE sched=? AND status='done' ORDER BY id DESC LIMIT 1`).get(s.id);
  return { blocked: b, can_edit: !b && !g.why && allowed(st, s.id) && !busy, busy, last: pub(last), back: !busy && done && !done.undo_of && same(JSON.parse(done.new_week), s.week) ? done.id : null };
}

/* ---------- a change ---------- */
function request(s, u, b, user, undo) {
  expire();
  const g = gate(user), st = state();
  if (!canEdit(user)) throw bad(403, g.why);
  const why = blocked(s, u); if (why && !undo) throw bad(400, why);
  const week = undo ? JSON.parse(undo.old_week) : weekFrom(b.week);
  const days = DAY.map((d, i) => ({ day: d, from: spans(s.week[i]), to: spans(week[i]) })).filter(d => JSON.stringify(d.from) !== JSON.stringify(d.to));
  if (!days.length) throw bad(400, 'Those are the hours it has now');
  if (b.preview) return { days, week, gate: g };
  if (b.expect && !same(b.expect, s.week)) throw bad(409, 'These hours changed while you were editing. Close this and open it again.');
  if (g.why) throw bad(400, g.why);
  if (!g.online) throw bad(400, 'The HVAC PC is not connected right now, so nothing was sent.');
  if (!allowed(st, s.id)) throw bad(400, st.mode === 'test' ? 'Only the test schedule can be changed until schedule editing is turned on.' : 'Changing schedule hours is off.');
  if (db.prepare(`SELECT 1 FROM bas_sched_edits WHERE sched=? AND status IN ('pending','sent')`).get(s.id)) throw bad(409, 'A change to this schedule is already on its way.');
  const id = db.prepare(`INSERT INTO bas_sched_edits (sched, dev, obj, name, units, old_week, new_week, reason, requested_by, requested_by_id, created_at, undo_of) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(s.id, s.dev, s.obj, s.name, JSON.stringify(u.eids), JSON.stringify(s.week), JSON.stringify(week), String(b.note || '').trim().slice(0, 200), user.name || '', String(user.id || ''), iso(), undo ? undo.id : null).lastInsertRowid;
  return { id: Number(id) };
}
function putBack(s, u, b, user) {
  const e = db.prepare(`SELECT * FROM bas_sched_edits WHERE id=? AND sched=? AND status='done'`).get(parseInt(b.edit, 10), s.id); if (!e || e.undo_of) throw bad(404, 'Not found');
  if (!same(JSON.parse(e.new_week), s.week)) throw bad(409, 'These hours were changed again since then, so the old ones can no longer be put back from here.');
  return request(s, u, { note: 'Old hours put back', preview: b.preview }, user, e);
}
function setMode(b, user, list) {
  if (!canEdit(user)) throw bad(403, 'Only an admin or manager can turn this on or off');
  const c = C(), st = state(), mode = String(b.mode || '');
  if (mode === 'test') {
    const s = list.find(x => x.id === String(b.sched || '')); if (!s) throw bad(400, 'Choose the schedule to test on');
    const g = gate(user); if (g.why) throw bad(400, g.why); if (s.blocked) throw bad(400, s.blocked);
    c.setS('sched_test', s.id); c.setS('sched_test_at', iso());
  } else if (mode === 'on') {
    if (st.mode !== 'test' || !st.changed || !st.back) throw bad(400, 'Finish the test first: one change and putting it back, both read back from the controller.');
    if (b.compass !== true) throw bad(400, 'Check that Compass showed the new hours during the test.');
  } else if (mode === 'off') db.prepare(`UPDATE bas_sched_edits SET status='cancelled', done_at=?, result=? WHERE status='pending'`).run(iso(), 'Schedule editing was turned off.');
  else throw bad(400, 'Choose off, test or on');
  c.setS('sched_mode', mode); c.setS('sched_mode_by', user.name || ''); c.setS('sched_mode_at', iso());
}
const cancel = (id, user) => { if (!canEdit(user)) throw bad(403, 'Not allowed'); db.prepare(`UPDATE bas_sched_edits SET status='cancelled', done_at=?, result=? WHERE id=? AND status='pending'`).run(iso(), 'Cancelled by ' + user.name, parseInt(id, 10)); };

/* ---------- the HVAC PC's side, called from the control poll ---------- */
function gateway(b, saveWeek) {
  const c = C(), pc = b.schedules === true; c.setS('gw_sched', pc ? '1' : '0');
  for (const r of (Array.isArray(b.schedule_results) ? b.schedule_results : []).slice(0, 10)) {
    const e = db.prepare(`SELECT * FROM bas_sched_edits WHERE id=? AND status IN ('sent','unsure')`).get(parseInt(r.id, 10)); if (!e) continue;
    db.prepare('UPDATE bas_sched_edits SET status=?, result=?, done_at=? WHERE id=?').run(r.ok === true ? 'done' : 'failed', String(r.message || '').slice(0, 300), iso(), e.id);
    if (Array.isArray(r.week) && r.week.length === 7) saveWeek(e.sched, r.week);
  }
  expire();
  const out = {}; if (!pc) return out;
  if (c.getS('sched_read_req') === '1') { c.setS('sched_read_req', '0'); out.read_schedules = true; }
  const st = state(); if (c.getS('enabled') !== '1' || b.allow_writes !== true || st.mode === 'off') return out;
  if (db.prepare(`SELECT 1 FROM bas_sched_edits WHERE status='sent'`).get()) return out; // one at a time
  const e = db.prepare(`SELECT * FROM bas_sched_edits WHERE status='pending' ORDER BY id LIMIT 1`).get(); if (!e) return out;
  if (!allowed(st, e.sched)) { db.prepare(`UPDATE bas_sched_edits SET status='cancelled', done_at=?, result='Schedule editing is no longer on for this one.' WHERE id=?`).run(iso(), e.id); return out; }
  db.prepare(`UPDATE bas_sched_edits SET status='sent', sent_at=? WHERE id=?`).run(iso(), e.id);
  out.schedule_jobs = [{ id: e.id, device: e.dev, instance: +e.obj.split(' ')[1], week: JSON.parse(e.new_week), expect: JSON.parse(e.old_week) }];
  return out;
}
module.exports = { state, gate, extra, request, putBack, setMode, cancel, gateway, expire };
