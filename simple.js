/**
 * The simple view and the work that runs in the background.
 *
 *   Simple view     a switch each person sets for themselves (simple_users).
 *                   It only changes what shows. No data moves, and the full
 *                   app stays one tap away. Admins can turn it on first.
 *   Alarm bar       /api/simple/now: critical plant alarms nobody has
 *                   acknowledged, and a plant data link that went quiet.
 *   Today           /api/simple/home: what needs a person, the housekeeping
 *                   list, the morning list and what was handled by itself.
 *   Background work each job has its own switch in Setup (bg_jobs). None of
 *                   them changes equipment or deletes a record.
 *   Self-check      data link, backup, storage, phone alerts, AI, timed changes.
 *   Screen counts   how often each screen is opened, by role and day. No names.
 */
const fs = require('fs');
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS simple_users (user_id INTEGER PRIMARY KEY, active INTEGER NOT NULL DEFAULT 0, at TEXT);
CREATE TABLE IF NOT EXISTS screen_opens (day TEXT NOT NULL, role TEXT NOT NULL, screen TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, role, screen));
CREATE TABLE IF NOT EXISTS bg_jobs (job TEXT PRIMARY KEY, off INTEGER NOT NULL DEFAULT 0, set_by TEXT, set_at TEXT, last_at TEXT, ok INTEGER, note TEXT, data TEXT);
`);

const TZ = process.env.TZ_NAME || 'America/Chicago';
const DEMO = process.env.DEMO_MODE === 'true';
const iso = d => (d || new Date()).toISOString();
const day = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d || new Date());
const hour = d => parseInt(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(d || new Date()), 10);
const plus = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const s = n => n === 1 ? '' : 's';
// SQLite writes "2027-01-02 15:04:05" in UTC; alarms are written in ISO already.
const utc = t => !t ? null : /T/.test(t) ? t : t.replace(' ', 'T') + 'Z';
const safe = (f, d) => { try { return f(); } catch (e) { return d; } };
const all = (q, ...a) => db.prepare(q).all(...a);
const one = (q, ...a) => db.prepare(q).get(...a);

/* ---------- background jobs ---------- */
const JOBS = [
  { job: 'morning', name: 'Morning list', what: 'At 6 AM, puts the day on Today: weather, overnight alarms, work due and events.', every: 26 * 60 },
  { job: 'sort', name: 'Housekeeping list', what: 'Keeps low parts, renewals, bills and upcoming items out of the alarm count.' },
  { job: 'check', name: 'Self-check', what: 'Every 10 minutes, checks the plant data, backups, storage, phone alerts and AI.', every: 30 },
  { job: 'monthly', name: 'Monthly report waits for your OK', what: 'On the 1st, last month\'s report is made ready and a manager is asked to check it. Off means it emails itself.' },
  { job: 'counts', name: 'Screen counts', what: 'Counts which screens get opened, by role and day. No names are kept.' }
];
const row = j => one('SELECT * FROM bg_jobs WHERE job=?', j) || { job: j, off: 0 };
const on = j => !row(j).off;
// With nobody on the simple view there is no one to ask, so the monthly report keeps emailing itself.
const holdMonthly = () => on('monthly') && !!one('SELECT 1 x FROM simple_users WHERE active=1');
function ran(j, ok, note, data) {
  db.prepare(`INSERT INTO bg_jobs (job, last_at, ok, note, data) VALUES (?,?,?,?,?)
    ON CONFLICT(job) DO UPDATE SET last_at=excluded.last_at, ok=excluded.ok, note=excluded.note, data=COALESCE(excluded.data, bg_jobs.data)`)
    .run(j, iso(), ok ? 1 : 0, String(note || '').slice(0, 300), data === undefined ? null : JSON.stringify(data));
}
const started = Date.now();
// A job is stopped when it failed, or has not run for longer than it should.
function jobState(j) {
  const r = row(j.job);
  if (r.off) return 'off';
  if (r.ok === 0) return 'failed';
  if (j.every && Date.now() - started > j.every * 60000 && (!r.last_at || Date.now() - Date.parse(r.last_at) > j.every * 60000)) return 'stopped';
  return 'on';
}
const jobs = () => JOBS.map(j => { const r = row(j.job); return { job: j.job, name: j.name, what: j.what, state: jobState(j), off: !!r.off, set_by: r.set_by || '', last_at: r.last_at || null, note: r.note || '' }; });

/* ---------- self-check ---------- */
function checks() {
  const out = [], add = (k, name, state, text, fix) => out.push({ k, name, state, text, fix: fix || '' });
  const ago = m => m < 1.5 ? 'just now' : m < 90 ? Math.round(m) + ' min ago' : m < 2880 ? Math.round(m / 60) + ' hours ago' : Math.round(m / 1440) + ' days ago';

  const ls = safe(() => require('./watchdog').lastSeen(), {}) || {};
  [['gateway', 'Plant readings'], ['scanner', 'Rooms and air handlers'], ['control', 'Equipment changes']].forEach(([k, name]) => {
    const m = ls[k] ? (Date.now() - Date.parse(ls[k])) / 60000 : null;
    if (m == null) add(k, name, 'none', 'Never connected');
    else add(k, name, m <= 15 ? 'ok' : 'late', 'Last heard ' + ago(m), m <= 15 ? '' : 'Check that the HVAC PC is on and its Clubhouse IQ tasks are running.');
  });

  const late = safe(() => all('SELECT key, until FROM bas_holds WHERE until < ?', iso(new Date(Date.now() - 10 * 60000))), []);
  add('holds', 'Timed changes', late.length ? 'late' : 'ok', late.length ? `${late.length} past ${late.length === 1 ? 'its' : 'their'} end time and still held` : 'None past their end time',
    late.length ? 'They go back by themselves once the HVAC PC is connected. To end one now, use Compass.' : '');

  const bk = safe(() => require('./backups').list(), []) || [], bErr = safe(() => (one(`SELECT value FROM settings WHERE key='backup_error'`) || {}).value, '');
  const bAge = bk.length ? safe(() => Math.round((Date.parse(day()) - Date.parse((/\d{4}-\d{2}-\d{2}/.exec(bk[0].file) || [])[0])) / 86400000), null) : null;
  if (DEMO) add('backup', 'Nightly backup', 'none', 'Not used in the demo');
  else if (bErr) add('backup', 'Nightly backup', 'late', 'The last one failed', bErr);
  else add('backup', 'Nightly backup', bAge == null ? 'soon' : bAge <= 1 ? 'ok' : 'late', bAge == null ? 'None made yet' : bAge <= 0 ? 'Made today' : bAge === 1 ? 'Made yesterday' : `Last one ${bAge} days ago`, bAge > 1 ? 'Download a copy from Setup, then check the storage line.' : '');

  safe(() => {
    const st = fs.statfsSync(require('./backups').DIR.replace(/[/\\][^/\\]+$/, '') || '.'), free = Math.round(100 * st.bavail / st.blocks);
    if (!DEMO) add('disk', 'Storage', free < 8 ? 'late' : free < 20 ? 'soon' : 'ok', free + '% free', free < 20 ? 'Raise the disk size in Render before it fills.' : '');
  });

  const ph = phone();
  add('phone', 'Phone alerts', ph.state, ph.text, ph.fix);

  const ai = safe(() => require('./ai').ready(), false);
  const aiAt = safe(() => utc((one(`SELECT MAX(at) t FROM wo_notes WHERE by='Clubhouse IQ AI'`) || {}).t), null);
  add('ai', 'AI', ai ? 'ok' : 'soon', ai ? 'Key is set' + (aiAt ? '. Last used ' + ago((Date.now() - Date.parse(aiAt)) / 60000) : '') : 'No key on the server', ai ? '' : 'Diagnosis and automatic priority use simple rules until a key is added in Render.');
  return out;
}

/* Can an alarm reach a phone with the app closed? */
function phone() {
  const env = process.env, ntfy = String(env.NTFY_TOPIC || '').length >= 8, po = !!(env.PUSHOVER_TOKEN && env.PUSHOVER_USER), sms = !!(env.TWILIO_SID && env.TWILIO_TOKEN && env.TWILIO_FROM);
  const last = safe(() => one(`SELECT at, ok, error, kind, channel FROM alert_log WHERE channel IN ('push','sms') ORDER BY id DESC LIMIT 1`), null);
  const good = safe(() => one(`SELECT at FROM alert_log WHERE channel IN ('push','sms') AND ok=1 ORDER BY id DESC LIMIT 1`), null);
  const ready = ntfy || po || sms, how = [ntfy && 'ntfy', po && 'Pushover', sms && 'text'].filter(Boolean).join(' and ');
  const base = { ready, how, last_ok: good ? utc(good.at) : null, last: last ? { at: utc(last.at), ok: !!last.ok, error: last.error || '' } : null };
  if (!ready) return Object.assign(base, { state: 'late', text: 'Not set up. Alarms only show with the app open.', fix: 'Add NTFY_TOPIC on Render, then send a test from Setup.' });
  if (last && !last.ok) return Object.assign(base, { state: 'late', text: 'The last one did not go through', fix: last.error || 'Send a test from Setup.' });
  if (!good) return Object.assign(base, { state: 'soon', text: `Set up through ${how}, not tested yet`, fix: 'Send a test from Setup.' });
  return Object.assign(base, { state: 'ok', text: `Working through ${how}`, fix: '' });
}

/* ---------- the alarm bar ---------- */
function now() {
  const crit = safe(() => all(`SELECT id, rule, level, equipment, title, detail, started_at, wo_id FROM plant_alarms
    WHERE cleared_at IS NULL AND acked_at IS NULL AND level='critical' ORDER BY started_at DESC LIMIT 12`), []);
  const last = safe(() => one('SELECT MAX(ts) t FROM plant_latest').t, null);
  const quiet = last ? (Date.now() - Date.parse(last)) / 60000 : null;
  return { critical: crit, link: { last_ts: last, minutes: quiet == null ? null : Math.round(quiet), dead: quiet != null && quiet > 10 } };
}

/* ---------- Today ---------- */
// Kinds that are jobs for a quiet hour, not something wrong right now.
const HOUSE = ['stock', 'contract', 'visit', 'insurance', 'invoice', 'warranty', 'capital'];
const isHouse = a => HOUSE.includes(a.kind) || (a.level === 'info' && !['account', 'plant'].includes(a.kind));

function plantNeeds() {
  const G = require('./alarmgroup');
  const rows = all('SELECT * FROM plant_alarms WHERE cleared_at IS NULL ORDER BY started_at'), by = new Map(rows.map(r => [r.id, r]));
  return G.rollup(G.condense(rows)).map(a => {
    const r = by.get(a.id) || {};
    return { level: a.level === 'critical' ? 'critical' : 'warn', kind: 'plant', title: a.units ? `${a.title}: ${a.units.length} units` : a.title,
      detail: a.units ? a.units.map(u => u.equipment).join(', ') : (a.equipment && !a.title.toLowerCase().includes(a.equipment.toLowerCase()) ? a.equipment : a.detail) || '', alarm: a.units ? null : a.id, at: a.active_since || a.first,
      acked_by: a.units ? '' : r.acked_by || '', wo_id: a.units ? null : r.wo_id || null, go: { tab: 'plant' } };
  });
}

function home(user) {
  const raw = require('./ops').computeAlerts(user);
  let list = raw.filter(a => a.kind !== 'plant').concat(safe(plantNeeds, raw.filter(a => a.kind === 'plant')));
  const sorting = on('sort');
  const house = sorting ? list.filter(isHouse) : [];
  let needs = sorting ? list.filter(a => !isHouse(a)) : list;
  const mgr = user.role === 'admin' || user.role === 'manager';
  const ck = checks();
  // A background job or check that stopped is something a person has to know.
  if (mgr) {
    jobs().filter(j => j.state === 'failed' || j.state === 'stopped').forEach(j => needs.push({ level: 'warn', kind: 'job', title: `${j.name} stopped`, detail: j.note || 'It has not run when it should have', go: { tab: 'setup' } }));
    if (on('check')) ck.filter(c => c.state === 'late' && ['holds', 'disk', 'phone'].includes(c.k)).forEach(c => needs.push({ level: 'warn', kind: 'check', title: c.k === 'phone' ? 'Phone alerts are not working' : `${c.name}: ${c.text}`, detail: c.k === 'phone' ? c.text : c.fix, go: { tab: 'setup' } }));
    const rep = safe(() => (one(`SELECT value FROM settings WHERE key='monthly_ready'`) || {}).value, '');
    if (rep) needs.push({ level: 'info', kind: 'monthly', title: `${monthName(rep)} report is ready to check`, detail: 'It goes to nobody until you say so', month: rep, go: { tab: 'reports' } });
  }
  const rank = { critical: 0, warn: 1, info: 2 }, K = { emergency: 0, plant: 1, check: 2, job: 2, lifesafety: 3, weather: 3 };
  needs.sort((a, b) => rank[a.level] - rank[b.level] || (a.acked_by ? 1 : 0) - (b.acked_by ? 1 : 0) || (K[a.kind] == null ? 5 : K[a.kind]) - (K[b.kind] == null ? 5 : K[b.kind]));
  const held = safe(() => one('SELECT COUNT(*) n FROM bas_prio WHERE level=8 AND checked > ?', iso(new Date(Date.now() - 6 * 3600e3))).n, 0);
  const late = ck.find(c => c.k === 'holds');
  return { needs, house, count: needs.filter(a => a.level !== 'info').length, held, held_late: late && late.state === 'late' ? late.text : '',
    morning: on('morning') ? morning() : null, handled: handled(7), link: now().link };
}
const monthName = m => safe(() => new Date(m + '-15T12:00:00Z').toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }), m);

/* ---------- morning list ---------- */
function buildMorning() {
  const t = day(), lines = [], put = (k, text, sub, state, go) => lines.push({ k, text, sub: sub || '', state: state || 'ok', go: go || null });
  const w = safe(() => require('./weather').view(), null);
  if (w && w.ok) {
    const p = (w.periods || [])[0], bad = (w.warnings || []).filter(x => x.level !== 'info');
    if (bad.length) put('weather', bad[0].title, bad[0].detail, bad[0].level === 'critical' ? 'late' : 'soon', { tab: 'today' });
    else if (p) put('weather', `${p.name || 'Today'}: ${p.temp != null ? p.temp + '°F, ' : ''}${String(p.short || '').toLowerCase()}`, 'No freeze or heat warning');
  }
  const from = iso(new Date(Date.now() - (hour() + 6) * 3600e3));
  const night = all('SELECT cleared_at, level FROM plant_alarms WHERE started_at >= ?', from), open = night.filter(a => !a.cleared_at).length;
  put('plant', night.length ? `${night.length} plant alarm${s(night.length)} since 6 PM` : 'Quiet night at the plant', night.length ? (open ? `${open} still open` : 'All back to normal') : 'No alarms since 6 PM',
    night.some(a => !a.cleared_at && a.level === 'critical') ? 'late' : open ? 'soon' : 'ok', { tab: 'plant' });
  const pm = one(`SELECT SUM(date(next_due)=date(?)) today, SUM(date(next_due)<date(?)) late FROM pm_tasks WHERE active=1`, t, t);
  put('pm', pm.today ? `${pm.today} PM task${s(pm.today)} due today` : 'No PM due today', pm.late ? `${pm.late} overdue` : 'Nothing overdue', pm.late ? 'late' : 'ok', { tab: 'work', view: 'pm' });
  const wo = one(`SELECT COUNT(*) n, SUM(priority IN ('emergency','high')) hot FROM work_orders WHERE status IN ('new','open','in_progress','on_hold') AND source!='pm' AND due_date IS NOT NULL AND date(due_date) <= date(?)`, t);
  put('work', wo.n ? `${wo.n} repair${s(wo.n)} due by today` : 'No repairs due today', wo.hot ? `${wo.hot} high priority or emergency` : '', wo.hot ? 'soon' : 'ok', { tab: 'work' });
  const ev = safe(() => all('SELECT title, start_date, start_time, buildings FROM events WHERE date(start_date) <= date(?) AND date(end_date) >= date(?) ORDER BY start_date, start_time LIMIT 6', plus(t, 1), t), []);
  put('events', ev.length ? ev[0].title : 'No events today or tomorrow', ev.length ? [ev[0].start_date <= t ? 'Today' : 'Tomorrow', ev[0].start_time, ev[0].buildings].filter(Boolean).join(', ') + (ev.length > 1 ? `, and ${ev.length - 1} more` : '') : '', 'ok', { tab: 'work', view: 'events' });
  return { date: t, made_at: iso(), lines };
}
function morning() {
  const r = row('morning'), m = safe(() => JSON.parse(r.data), null), t = day();
  if (m && m.date === t) return m;
  if (hour() < 6) return null;
  const n = buildMorning(); ran('morning', true, '', n); return n;
}

/* ---------- handled for you ---------- */
function handled(days) {
  const since = iso(new Date(Date.now() - days * 86400e3)), sq = since.slice(0, 19).replace('T', ' '), out = [];
  const add = (at, text, sub, go) => at && out.push({ at: utc(at), text, sub: sub || '', go: go || null });
  // One line a day for the routine ones.
  const byDay = (rows, f) => { const g = {}; rows.forEach(r => { const d = day(new Date(utc(r.at))); (g[d] = g[d] || []).push(r); }); Object.values(g).forEach(L => f(L, L[L.length - 1].at)); };
  const names = (L, k) => { const u = [...new Set(L.map(x => x[k]).filter(Boolean))]; return u.slice(0, 3).join(', ') + (u.length > 3 ? ` and ${u.length - 3} more` : ''); };
  safe(() => byDay(all(`SELECT title, created_at at FROM work_orders WHERE source='pm' AND created_at >= ? ORDER BY created_at`, sq), (L, at) =>
    add(at, `Opened ${L.length} PM work order${s(L.length)} that came due`, names(L, 'title'), { tab: 'work' })));
  safe(() => byDay(all(`SELECT title, equipment, cleared_at at FROM plant_alarms WHERE cleared_at >= ? AND acked_at IS NULL AND wo_id IS NULL ORDER BY cleared_at`, since), (L, at) =>
    add(at, `${L.length} alarm${s(L.length)} went back to normal without anyone stepping in`, names(L, 'title'), { tab: 'plant' })));
  safe(() => byDay(all(`SELECT wo_id, at FROM wo_notes WHERE by='Clubhouse IQ AI' AND body LIKE 'AI set priority%' AND at >= ? ORDER BY at`, sq), (L, at) =>
    add(at, `Set the priority on ${L.length} work order${s(L.length)}`, 'You can change any of them', { tab: 'work' })));
  safe(() => all(`SELECT key, done_at at, requested_by who FROM bas_commands WHERE status='done' AND requested_by IN ('Timer','Advisor') AND done_at >= ? ORDER BY done_at DESC LIMIT 20`, since).forEach(c => {
    const k = safe(() => require('./controls').ctlFor(c.key), null);
    add(c.at, c.who === 'Timer' ? 'Ended a timed change' : 'Made a change you set to automatic', k ? [k.tag, k.label].filter(Boolean).join(' ') : c.key, { tab: 'plant', view: 'controls' });
  }));
  safe(() => byDay(all(`SELECT wo_id, at FROM wo_notes WHERE body LIKE 'Opened automatically from%' AND at >= ? ORDER BY at`, sq), (L, at) =>
    add(at, `Opened ${L.length} work order${s(L.length)} from a failed check`, '', { tab: 'work' })));
  safe(() => require('./backups').list().slice(0, days).forEach(b => { const d = (/\d{4}-\d{2}-\d{2}/.exec(b.file) || [])[0]; if (d) add(d + 'T08:00:00Z', 'Made the nightly backup', '', null); }));
  return out.sort((a, b) => b.at < a.at ? -1 : 1).slice(0, 60);
}

/* ---------- timer ---------- */
function tick() {
  if (on('check')) try { const bad = checks().filter(c => c.state === 'late'); ran('check', true, bad.length ? bad.map(c => c.name).join(', ') : 'All good'); } catch (e) { ran('check', false, e.message); }
  if (on('morning') && hour() >= 6) try { morning(); } catch (e) { ran('morning', false, e.message); }
  if (holdMonthly()) try {
    const t = day(), m = plus(t.slice(0, 7) + '-01', -1).slice(0, 7), get = k => (one('SELECT value FROM settings WHERE key=?', k) || {}).value;
    if (+t.slice(8) <= 5 && hour() >= 6 && get('monthly_asked') !== m) {
      const set = (k, v) => db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
      set('monthly_asked', m); set('monthly_ready', m); set('last_monthly', m);
      ran('monthly', true, monthName(m) + ' is ready');
    }
  } catch (e) { ran('monthly', false, e.message); }
}

/* ---------- routes ---------- */
function mount(app, auth) {
  const no = (res, m) => res.status(403).json({ error: m });
  const team = (req, res, next) => req.user.role === 'staff' ? no(res, 'Not available for department staff') : next();
  const mgr = (req, res, next) => ['admin', 'manager'].includes(req.user.role) ? next() : no(res, 'Only an admin or manager can change this');
  const canSwitch = u => u.role === 'admin'; // the first step: admins only, each for their own account
  const isOn = u => canSwitch(u) && !!(one('SELECT active FROM simple_users WHERE user_id=?', u.id) || {}).active;

  app.get('/api/simple', auth, team, (req, res) => res.json({ on: isOn(req.user), can_switch: canSwitch(req.user), sort: on('sort'), house: HOUSE }));
  app.post('/api/simple', auth, team, (req, res) => {
    if (!canSwitch(req.user)) return no(res, 'The simple view is only open to admins for now');
    const v = (req.body || {}).on ? 1 : 0;
    db.prepare('INSERT INTO simple_users (user_id, active, at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET active=excluded.active, at=excluded.at').run(req.user.id, v, iso());
    res.json({ on: !!v });
  });
  app.get('/api/simple/now', auth, team, (req, res) => res.json(now()));
  app.get('/api/simple/home', auth, team, (req, res) => res.json(home(req.user)));
  app.post('/api/simple/open', auth, (req, res) => {
    const sc = String((req.body || {}).screen || '').slice(0, 40);
    if (on('counts') && /^[a-z0-9:]+$/.test(sc)) db.prepare('INSERT INTO screen_opens (day, role, screen, n) VALUES (?,?,?,1) ON CONFLICT(day, role, screen) DO UPDATE SET n=n+1').run(day(), req.user.role, sc);
    res.json({ ok: true });
  });
  app.get('/api/simple/setup', auth, team, mgr, (req, res) => {
    const since = plus(day(), -29);
    res.json({ jobs: jobs(), checks: checks(), phone: phone(), since,
      opens: all('SELECT screen, SUM(n) n, COUNT(DISTINCT day) days, GROUP_CONCAT(DISTINCT role) roles FROM screen_opens WHERE day >= ? GROUP BY screen ORDER BY n DESC', since),
      first: (one('SELECT MIN(day) d FROM screen_opens') || {}).d || null });
  });
  app.post('/api/simple/jobs/:job', auth, team, mgr, (req, res) => {
    if (!JOBS.some(j => j.job === req.params.job)) return res.status(404).json({ error: 'No such background job' });
    db.prepare('INSERT INTO bg_jobs (job, off, set_by, set_at) VALUES (?,?,?,?) ON CONFLICT(job) DO UPDATE SET off=excluded.off, set_by=excluded.set_by, set_at=excluded.set_at, ok=NULL')
      .run(req.params.job, (req.body || {}).on ? 0 : 1, req.user.name, iso());
    res.json({ jobs: jobs() });
  });
  // The report was checked. Sending it is the existing "Email the report" button.
  app.post('/api/simple/monthly/done', auth, team, mgr, (req, res) => { db.prepare(`DELETE FROM settings WHERE key='monthly_ready'`).run(); res.json({ ok: true }); });

  setTimeout(tick, 20 * 1000).unref();
  setInterval(tick, 10 * 60000).unref();
}

module.exports = { mount, on, holdMonthly, now, home, checks, phone, handled, buildMorning, tick, jobs };
