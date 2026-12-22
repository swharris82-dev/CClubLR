/**
 * Week view of planned work, beside club events.
 *
 * One list per day: club events (and whether work is allowed), PM coming due,
 * work orders with a due date (and who has them), vendor visits from
 * contracts, and kitchen and life safety checks. Overdue PM and work orders
 * show on today, marked late. Each building's closed hours from the PM
 * screen's club hours show as the day's work window.
 *
 * A calendar feed (.ics) of the same planned work lets anyone subscribe from
 * Google Calendar, Outlook or a phone. Its address carries a signed key, so
 * only people given the link can read it; a manager can make a new key.
 *
 *   GET /api/plan-week?start=YYYY-MM-DD&days=7
 *   GET /api/plan-week/feed     manager: the subscribe link
 *   POST /api/plan-week/feed    manager: new key (old link stops working)
 *   GET /cal/:key/planned-work.ics   the feed itself, no sign-in
 *
 * Mounted from server.js:  require('./calendar').mount(app, auth)
 */
const crypto = require('crypto');
const { db } = require('./db');

const TZ = () => process.env.TZ_NAME || 'America/Chicago';
const localDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const has = t => { try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t); } catch (e) { return false; } };

function getSetting(k, d) { try { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? r.value : d; } catch (e) { return d; } }
function setSetting(k, v) { try { db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v); } catch (e) { /* no settings table */ } }
function feedKey(reset) {
  let salt = getSetting('plan_feed_salt', '');
  if (!salt || reset) { salt = crypto.randomBytes(12).toString('hex'); setSetting('plan_feed_salt', salt); }
  return crypto.createHmac('sha256', String(process.env.JWT_SECRET || 'ciq')).update('planfeed:' + salt).digest('hex').slice(0, 32);
}
const keyOk = k => { const good = feedKey(false); return typeof k === 'string' && k.length === good.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(good)); };

function workWindows(day) {
  if (!has('shutdown_rules')) return [];
  const d = String(dow(day));
  return db.prepare('SELECT * FROM shutdown_rules WHERE active=1 ORDER BY building').all()
    .filter(r => String(r.days || '').includes(d))
    .map(r => ({ building: r.building, open: r.start_time, close: r.end_time, text: `${r.building}: work before ${hm(r.start_time)} or after ${hm(r.end_time)}` }));
}
function hm(t) { const [h, m] = String(t || '0:0').split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; const h12 = (h % 12) || 12; return m ? `${h12}:${String(m).padStart(2, '0')} ${ap}` : `${h12} ${ap}`; }

// Everything planned between two dates (inclusive), one row per item.
function items(from, to) {
  const out = [];
  if (has('pm_tasks')) db.prepare(`SELECT p.id, p.title, p.next_due d, COALESCE(NULLIF(p.building,''), u.building, '') building, u.apt FROM pm_tasks p LEFT JOIN units u ON u.id=p.unit_id
      WHERE p.active=1 AND p.next_due IS NOT NULL AND date(p.next_due) <= date(?)`).all(to)
    .forEach(p => out.push({ type: 'pm', id: p.id, title: p.title, date: p.d.slice(0, 10), building: p.building, apt: p.apt }));
  if (has('work_orders')) db.prepare(`SELECT w.id, w.title, w.due_date d, w.priority, w.assigned_to, w.status, COALESCE(NULLIF(w.building,''), u.building, '') building, u.apt FROM work_orders w LEFT JOIN units u ON u.id=w.unit_id
      WHERE w.status IN ('new','open','in_progress','on_hold') AND w.source!='pm' AND w.due_date IS NOT NULL AND date(w.due_date) <= date(?)`).all(to)
    .forEach(w => out.push({ type: 'wo', id: w.id, title: w.title, date: w.d.slice(0, 10), building: w.building, apt: w.apt, assigned_to: w.assigned_to || '', priority: w.priority, status: w.status }));
  if (has('contracts') && has('vendors')) db.prepare(`SELECT c.id, c.title, c.next_visit d, c.covers, v.name vendor FROM contracts c JOIN vendors v ON v.id=c.vendor_id
      WHERE c.active=1 AND c.next_visit IS NOT NULL AND date(c.next_visit) BETWEEN date(?) AND date(?)`).all(from, to)
    .forEach(c => out.push({ type: 'vendor', id: c.id, title: `${c.vendor}: ${c.title}`, date: c.d.slice(0, 10), building: c.covers || '' }));
  if (has('compliance_items')) db.prepare(`SELECT id, title, next_due d, area FROM compliance_items WHERE active=1 AND next_due IS NOT NULL AND date(next_due) <= date(?)`).all(to)
    .forEach(i => out.push({ type: i.area === 'Life safety' ? 'lifesafety' : 'kitchen', id: i.id, title: i.title, date: i.d.slice(0, 10), building: i.area === 'Life safety' ? '' : 'Clubhouse' }));
  return out;
}
function eventsBetween(from, to) {
  if (!has('events')) return [];
  return db.prepare(`SELECT id, title, kind, start_date, end_date, start_time, end_time, buildings, no_work FROM events WHERE date(end_date) >= date(?) AND date(start_date) <= date(?) ORDER BY start_date, start_time`).all(from, to);
}
const evHits = (e, building) => !e.no_work ? false : (!e.buildings || !building || e.buildings.split(',').map(s => s.trim().toLowerCase()).includes(String(building).toLowerCase()));

function week(start, n) {
  const today = localDate();
  const end = addDays(start, n - 1);
  const all = items(start, end), evs = eventsBetween(start, end);
  const days = [];
  for (let i = 0; i < n; i++) {
    const d = addDays(start, i);
    const dayEvents = evs.filter(e => e.start_date <= d && e.end_date >= d);
    const its = all.filter(x => x.date === d || (d === today && x.date < today && x.type !== 'vendor'))
      .map(x => Object.assign({}, x, { late: x.date < today, clash: dayEvents.some(e => evHits(e, x.building)) }));
    if (d < today) its.forEach(x => { x.late = false; });
    its.sort((a, b) => (b.late - a.late) || (b.clash - a.clash) || a.type.localeCompare(b.type) || String(a.title).localeCompare(String(b.title)));
    days.push({ date: d, today: d === today, events: dayEvents, items: d < today ? its.filter(x => x.date === d) : its, windows: workWindows(d) });
  }
  return { start, end, today, days };
}

/* ---------------- ics feed ---------------- */
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); }
const LABEL = { pm: 'PM', wo: 'Work order', vendor: 'Vendor visit', kitchen: 'Kitchen check', lifesafety: 'Life safety' };
function ics() {
  const today = localDate(), from = addDays(today, -7), to = addDays(today, 90);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Clubhouse IQ//Planned work//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Clubhouse IQ planned work', 'X-WR-TIMEZONE:' + TZ(), 'REFRESH-INTERVAL;VALUE=DURATION:PT6H'];
  for (const x of items(from, to)) {
    if (x.date < from) continue;              // long-overdue items stay in the app, not the calendar
    const d = x.date.replace(/-/g, ''), d2 = addDays(x.date, 1).replace(/-/g, '');
    const where = [x.apt, x.building].filter(Boolean).join(', ');
    L.push('BEGIN:VEVENT', `UID:ciq-${x.type}-${x.id}-${d}@clubhouseiq`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${d2}`,
      fold('SUMMARY:' + icsEsc(`${LABEL[x.type] || x.type}: ${x.title}`)),
      ...(where ? [fold('LOCATION:' + icsEsc(where))] : []),
      ...(x.assigned_to ? [fold('DESCRIPTION:' + icsEsc('Assigned to ' + x.assigned_to))] : []),
      'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.join('\r\n') + '\r\n';
}

function feedUrl(req) {
  const base = String(process.env.PUBLIC_URL || '').replace(/\/+$/, '') || `${String(req.get('x-forwarded-proto') || req.protocol).split(',')[0].trim()}://${req.get('host')}`;
  return `${base}/cal/${feedKey(false)}/planned-work.ics`;
}

function mount(app, auth) {
  app.get('/api/plan-week', auth, (req, res) => {
    if (req.user.role === 'staff') return res.status(403).json({ error: 'Not available for department staff' });
    const n = Math.min(35, Math.max(1, parseInt(req.query.days, 10) || 7));
    let start = isDate(req.query.start) ? req.query.start : null;
    if (!start) { const t = localDate(); start = addDays(t, -((dow(t) + 6) % 7)); }   // Monday of this week
    res.json(week(start, n));
  });
  app.get('/api/plan-week/feed', auth, (req, res) => {
    if (!['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ error: 'Only a manager can get the calendar link' });
    res.json({ url: feedUrl(req) });
  });
  app.post('/api/plan-week/feed', auth, (req, res) => {
    if (!['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ error: 'Only a manager can change the calendar link' });
    feedKey(true);
    res.json({ url: feedUrl(req) });
  });
  app.get('/cal/:key/planned-work.ics', (req, res) => {
    if (!keyOk(req.params.key)) return res.status(404).send('Not found');
    res.set('Content-Type', 'text/calendar; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    res.send(ics());
  });
}

module.exports = { mount, week, items, ics, feedKey, keyOk, workWindows };
