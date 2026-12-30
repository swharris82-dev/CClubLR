/**
 * Work order reports for administration (12/22).
 *
 * Every work order has a "Generate report" button. The report pulls together:
 *   - the report type: work done, status update, outside contractor request,
 *     or parts and equipment request, each with its own sections
 *   - a summary and a request or recommendation (typed, or drafted by AI)
 *   - the work order itself: details, notes, parts, hours, photos
 *   - system information for the equipment it is about: the equipment record,
 *     components, recent service history, the BAS points (nodes) on its
 *     controllers with their current values, and alarms in the window
 *   - trend charts for the points that matter to this work, picked
 *     automatically from the equipment it names, plus any points added by hand
 *   - the signature block of the person who made it (drawn once, kept)
 *
 * After it is made, it can be printed or saved as a PDF, downloaded, or
 * emailed to Bruce, or to Wes and Katie (addresses kept in settings, a
 * manager can change them). Email uses the same SMTP settings as the rest of
 * the app (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM), or Microsoft 365
 * through Graph when MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and MAIL_SENDER
 * are set (see graphSend). Alert emails
 * elsewhere in the app stay off unless ALERT_EMAIL=on. Nothing is
 * sent unless someone presses a Send button.
 *
 * Only the choices are stored (wo_reports.opts_json); the report itself is
 * rebuilt from the data each time it is opened, so the disk does not grow.
 *
 *   GET  /api/workorders/:id/report/setup     types, suggested points, defaults
 *   POST /api/workorders/:id/report/draft     AI summary and request text
 *   POST /api/workorders/:id/report           make a report, returns its HTML
 *   GET  /api/workorders/:id/reports          reports made for this work order
 *   GET  /api/wo-reports/:rid                 one report's HTML
 *   POST /api/wo-reports/:rid/send            email it (to: bruce | admin)
 *   GET  /api/wo-report/points?q=             search any point to add
 *   GET  /api/me/report-signature             my saved signature block
 *   PUT  /api/me/report-signature
 *   PUT  /api/wo-report/recipients            managers: change the addresses
 *
 * Read only toward the BAS, like the rest of the plant code.
 */
const { db } = require('./db');
const plant = require('./plant');
const bas = require('./bas');

db.exec(`
CREATE TABLE IF NOT EXISTS wo_reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  wo_id       INTEGER NOT NULL,
  type        TEXT NOT NULL DEFAULT 'work',
  opts_json   TEXT NOT NULL DEFAULT '{}',
  created_by  TEXT DEFAULT '',
  created_by_id INTEGER,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  sent_to     TEXT DEFAULT '',
  sent_at     TEXT,
  send_error  TEXT
);
CREATE INDEX IF NOT EXISTS idx_wor_wo ON wo_reports(wo_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

const TZ = process.env.TZ_NAME || 'America/Chicago';
const iso = d => (d || new Date()).toISOString();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const escH = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const crypto = require('crypto');
const PDF_TTL = 15 * 60 * 1000;
const pdfSig = body => crypto.createHmac('sha256', 'wo-pdf:' + (process.env.JWT_SECRET || '')).update(String(body)).digest('base64url');
const PDF_CACHE = new Map();
const pdfName = (wo, rid) => `WO-${wo}-report-${rid}.pdf`;
// Table cells are built as HTML; the PDF wants the words.
const plainText = h => String(h == null ? '' : h).replace(/<br\s*\/?>|<\/div>|<div[^>]*>|<\/li>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
const num = v => (v == null || v === '' || isNaN(+v)) ? null : +v;
const r1 = v => v == null ? null : Math.round(v * 10) / 10;
const money = n => '$' + Math.round(+n || 0).toLocaleString('en-US');
function getSetting(k, d = null) { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? r.value : d; }
function setSetting(k, v) { db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v == null ? null : String(v)); }
const clubName = () => { try { return (db.prepare('SELECT name FROM properties WHERE id=1').get() || {}).name || 'Country Club of Little Rock'; } catch (e) { return 'Country Club of Little Rock'; } };
// SQLite datetime('now') has no zone; it is UTC.
const toMs = t => { if (!t) return NaN; const s = String(t); return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z'); };
function fmtWhen(t, withYear) {
  const ms = typeof t === 'number' ? t : toMs(t); if (!isFinite(ms)) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: withYear ? 'numeric' : undefined, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
}
function fmtDay(t) {
  const ms = typeof t === 'number' ? t : toMs(t); if (!isFinite(ms)) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(ms));
}

/* ---------------- report types ---------------- */
const TYPES = {
  work: { label: 'Report on work done', title: 'Work Report', ask: 'Recommendation' },
  status: { label: 'Status update, work still open', title: 'Work Status Update', ask: 'Next steps and anything needed' },
  vendor: { label: 'Outside contractor or vendor request', title: 'Outside Contractor Request', ask: 'Approval requested' },
  parts: { label: 'Parts or equipment request', title: 'Parts and Equipment Request', ask: 'Approval requested' }
};
function defaultType(w) {
  if (w.status === 'done') return 'work';
  if (w.vendor_id) return 'vendor';
  return 'status';
}

/* ---------------- recipients ---------------- */
const DEFAULT_TO = {
  bruce: 'Bruce Prock <bruce.prock@cclr1902.org>',
  admin: 'Wes Hardin <wes.hardin@cclr1902.org>, Katie Davis <katie.davis@cclr1902.org>'
};
const TO_LABEL = { bruce: 'Bruce', admin: 'Wes and Katie' };
function recipients() {
  return {
    bruce: getSetting('report_to_bruce') || process.env.REPORT_TO_BRUCE || DEFAULT_TO.bruce,
    admin: getSetting('report_to_admin') || process.env.REPORT_TO_ADMIN || DEFAULT_TO.admin
  };
}
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;
function parseAddrs(s) {
  return String(s || '').split(/[,;]/).map(x => x.trim()).filter(Boolean).map(x => {
    const m = /^(.*?)<([^>]+)>$/.exec(x);
    const email = (m ? m[2] : x).trim(), name = m ? m[1].trim().replace(/^"|"$/g, '') : '';
    return EMAIL_RE.test(email) ? { name, email } : null;
  });
}
const addrText = list => list.map(a => a.name ? `${a.name} <${a.email}>` : a.email).join(', ');

/* ---------------- mail ---------------- */
let mailer = null;
const smtpReady = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
function getMailer() {
  if (!smtpReady()) return null;
  if (mailer) return mailer;
  const nodemailer = require('nodemailer');
  const port = parseInt(process.env.SMTP_PORT || '465', 10);
  mailer = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
  return mailer;
}
/* Microsoft 365 (12/30): send from the club mailbox through Microsoft Graph.
   Needs an app registration in the club's Microsoft 365 (Entra ID) with the
   Mail.Send application permission, limited by the club's admin to this one
   mailbox. Settings on the server:
     MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET   from the app registration
     MAIL_SENDER                                    the mailbox, e.g. stephen.harris@cclr1902.org
   When these are set they are used instead of SMTP. A copy lands in that
   mailbox's Sent Items. Graph takes up to about 4 MB per message. */
const graphReady = () => !!(process.env.MS_TENANT_ID && process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET && EMAIL_RE.test(process.env.MAIL_SENDER || ''));
const mailReady = () => graphReady() || smtpReady();
let graphTok = null;
async function graphToken() {
  if (graphTok && graphTok.exp > Date.now() + 60000) return graphTok.t;
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(process.env.MS_TENANT_ID)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.MS_CLIENT_ID, client_secret: process.env.MS_CLIENT_SECRET, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error(j.error_description || j.error || ('token ' + r.status)), { graph: 'token', status: r.status, gcode: j.error });
  graphTok = { t: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 };
  return graphTok.t;
}
const GRAPH_MAX = 3400000; // base64 bytes of attachments; the request limit is 4 MB
async function graphSend({ to, cc, subject, html, attachments }) {
  const sender = process.env.MAIL_SENDER;
  const b64 = a => Buffer.isBuffer(a.content) ? a.content.toString('base64') : Buffer.from(String(a.content), 'utf8').toString('base64');
  let list = attachments.map(a => ({ a, data: b64(a) }));
  const dropped = [];
  const total = () => list.reduce((n, x) => n + x.data.length, 0) + Buffer.byteLength(html);
  // Too big for one message: photos go first, then chart pictures.
  for (const test of [x => /photo/.test(x.a.filename), x => /^trend-/.test(x.a.filename)]) {
    while (total() > GRAPH_MAX) { const i = list.findIndex(test); if (i < 0) break; dropped.push(list[i].a.filename); list.splice(i, 1); }
  }
  const msg = {
    subject, body: { contentType: 'HTML', content: html },
    toRecipients: to.map(x => ({ emailAddress: { address: x.email, name: x.name || undefined } })),
    ccRecipients: (cc || []).map(x => ({ emailAddress: { address: x.email, name: x.name || undefined } })),
    attachments: list.map(({ a, data }) => Object.assign({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.filename, contentType: a.contentType || (/\.png$/i.test(a.filename) ? 'image/png' : /\.jpe?g$/i.test(a.filename) ? 'image/jpeg' : 'application/octet-stream'), contentBytes: data },
      a.cid ? { contentId: a.cid, isInline: true } : {}))
  };
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + await graphToken(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: msg, saveToSentItems: true })
  });
  if (r.status !== 202) {
    const j = await r.json().catch(() => ({}));
    const er = (j && j.error) || {};
    throw Object.assign(new Error(er.message || ('Graph ' + r.status)), { graph: 'send', status: r.status, gcode: er.code });
  }
  return { dropped };
}
// One way out for reports: Microsoft 365 when set up, else SMTP.
async function deliver({ to, cc, replyTo, from, subject, html, text, attachments }) {
  if (graphReady()) return Object.assign({ via: 'outlook', from: process.env.MAIL_SENDER }, await graphSend({ to, cc, subject, html, attachments }));
  await getMailer().sendMail({ from, to: addrText(to), cc: cc && cc.length ? addrText(cc) : undefined, replyTo: replyTo || undefined, subject, html, text, attachments });
  return { via: 'smtp', from: process.env.SMTP_USER, dropped: [] };
}
// Plain words for the usual mail server answers.
function mailError(e) {
  const m = String(e && e.message || ''), code = e && (e.responseCode || e.code);
  if (e && e.graph === 'token')
    return 'Microsoft 365 turned down the app sign-in. Check MS_TENANT_ID, MS_CLIENT_ID and MS_CLIENT_SECRET on Render; the client secret may have expired.';
  if (e && e.graph === 'send' && (e.status === 401 || e.status === 403 || /AccessDenied|Authorization/i.test(e.gcode || '')))
    return 'Microsoft 365 did not let the app send from ' + (process.env.MAIL_SENDER || 'that mailbox') + '. The club\'s Microsoft 365 admin needs to grant the Mail.Send permission (admin consent) and allow this mailbox.';
  if (e && e.graph === 'send' && (e.status === 404 || /MailboxNotEnabled|ResourceNotFound|ErrorInvalidUser/i.test(e.gcode || '')))
    return 'Microsoft 365 could not find the mailbox ' + (process.env.MAIL_SENDER || '') + '. Check MAIL_SENDER on Render.';
  if (e && e.graph === 'send' && (e.status === 413 || /TooLarge|Size/i.test(e.gcode || '')))
    return 'The report is too big for one Microsoft 365 message. Untick photos and send again.';
  if (/SmtpClientAuthentication is disabled|5\.7\.139|5\.7\.57|basic authentication is disabled/i.test(m))
    return 'Microsoft 365 has SMTP sign-in turned off for this mailbox. Use the Microsoft 365 app settings (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_SENDER) instead, or ask the club\'s admin to allow SMTP sign-in.';
  if (code === 535 || /535|Username and Password not accepted|BadCredentials|Invalid login/i.test(m))
    return 'The mail server turned down the sign-in. Check SMTP_USER and SMTP_PASS on Render. For Gmail, SMTP_PASS must be an app password, not your normal password.';
  if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND|ESOCKET|ECONNECTION/i.test(String(code) + m))
    return 'The app could not reach the mail server. Check SMTP_HOST and SMTP_PORT on Render (Gmail: smtp.gmail.com and 465).';
  return clip(m, 200);
}
function logSend(ref, to, subject, ok, error) {
  try {
    db.prepare('INSERT INTO alert_log (kind, ref, channel, sent_to, subject, ok, error) VALUES (?,?,?,?,?,?,?)')
      .run('wo_report', String(ref || ''), 'email', clip(to, 300), clip(subject, 200), ok ? 1 : 0, error ? clip(error, 300) : null);
  } catch (e) { /* the log is extra */ }
}

/* ---------------- signature ---------------- */
function sigFor(user) {
  let s = {};
  try { s = JSON.parse(getSetting('report_sig:' + user.id) || '{}') || {}; } catch (e) { s = {}; }
  return {
    name: s.name || user.name || '', title: s.title || 'Senior Facilities Technician',
    phone: s.phone || user.phone || '', email: s.email || user.email || '',
    image: typeof s.image === 'string' ? s.image : '', saved: !!s.saved
  };
}
const B64 = /^[A-Za-z0-9+/=]+$/;

/* ---------------- which equipment the work order is about ---------------- */
const tagRe = tag => {
  const parts = String(tag).toUpperCase().match(/[A-Z]+|\d+/g); if (!parts) return null;
  return new RegExp('\\b' + parts.map(p => /^\d+$/.test(p) ? '0?' + p : p).join('[\\s#._-]*') + '\\b', 'i');
};
const PLANT_GROUPS = {
  chiller: { tag: 'CH-1', name: 'York chiller', re: /chiller|\byork\b|\bch[\s-]?0?1\b|compressor (trip|fault)|surge/i, keys: ['lchwt', 'echwt', 'chw_sp', 'chw_gpm', 'evap_psi', 'cond_psi', 'fla_pct', 'ecwt', 'lcwt', 'comp_running', 'starts', 'chws', 'chwr', 'chw_pump', 'oa_db'], devs: [5001] },
  tower: { tag: 'CT-1', name: 'Cooling tower and condenser water', re: /cooling tower|\btower\b|\bct[\s-]?0?1\b|condenser water|\bcw pump/i, keys: ['tower_signal', 'tower_hz', 'ecwt', 'lcwt', 'cw_pump', 'oa_wb', 'oa_db'], devs: [505002] },
  phx: { tag: 'PHX-1', name: 'Plate heat exchanger (free cooling)', re: /\bphx|plate (and frame )?(heat )?exchanger|free cooling/i, keys: ['phx_on', 'phx_chw_in', 'phx_chw_out', 'chws', 'chwr', 'chw_gpm', 'oa_wb'], devs: [] },
  chw: { tag: 'CHW loop', name: 'Building chilled water loop', re: /chilled water|\bchw\b/i, keys: ['chws', 'chwr', 'chw_gpm', 'chw_pump', 'lchwt', 'echwt'], devs: [] },
  heat: { tag: 'HW plant', name: 'Heating boilers B-1 and B-2', re: /boiler|heating water|hot water (pump|supply|return|loop|plant)|\bhw (pump|supply|return|loop|plant)|\bhws\b|\bhwr\b|\bblr\b|\bb[\s-]?[12]\b|no heat/i, not: /domestic|\bdhw\b|water heater|raypak|commons/i, keys: ['hws', 'hwr', 'hw_gpm', 'hw_pump', 'boiler1_on', 'boiler2_on', 'boiler1_fire', 'boiler2_fire', 'boiler1_err', 'boiler2_err', 'oa_db'], equip: 'blr.heat', devs: [] },
  walkin: { tag: 'Walk-in', name: 'Walk-in cooler (water-cooled)', re: /walk-?in cooler/i, keys: ['walkin_temp', 'cw_pump', 'ecwt'], devs: [] }
};
const EQUIP_WORDS = [
  [/domestic|\bdhw\b|water heater|hot water tank/i, 'dhw'],
  [/raypak|versa|commons boiler/i, 'blr.commons'],
  [/walk-?in freezer|lower level freezer/i, 'ref.101105-8'],
  [/walk-?in cooler|lower level cooler/i, 'ref.101105-9'],
  [/beer cooler|bar cooler/i, 'ref.101105-10'],
  [/kitchen refrigerator|freezer 2/i, 'ref.101107-8']
];

function woText(w) {
  const notes = db.prepare('SELECT body FROM wo_notes WHERE wo_id=? ORDER BY id').all(w.id).map(n => n.body);
  return [w.apt, w.title, w.description, w.location, w.resolution, ...notes].filter(Boolean).join(' \n ');
}
function linkedAlarms(w) {
  try { return db.prepare('SELECT * FROM plant_alarms WHERE wo_id=? ORDER BY started_at').all(w.id); } catch (e) { return []; }
}

// Returns groups: { id, kind, tag, name, keys[], devs[], equip (bas entry or null), ahu (dev or null) }
function relevant(w) {
  const text = woText(w);
  const head = [w.apt, w.title, w.description, w.location].filter(Boolean).join(' ');
  const groups = [], seen = new Set();
  const add = g => { if (!seen.has(g.id)) { seen.add(g.id); groups.push(g); } };
  const equipAll = (() => { try { return bas.allEquip(); } catch (e) { return []; } })();
  const ahuGroup = a => ({ id: 'ahu.' + a.dev, kind: 'ahu', tag: a.tag, name: a.name, building: a.building, ahu: a.dev, devs: [a.dev], keys: plant.AHU_PTS.map(p => `ahu.${a.dev}.${p.key}`) });
  const equipGroup = e => {
    const roles = (bas.ROLES[e.kind] || bas.ROLES.other || []).map(r => `${e.id}.${r[0]}`);
    if ((e.kind === 'zone' || e.kind === 'fcu') && e.ahu) roles.push(`ahu.${e.ahu}.hd`, `ahu.${e.ahu}.cd`);
    if (e.kind === 'zone' && e.ahu) roles.push(`zone.${e.dev}.sat_calc`);
    return { id: e.id, kind: e.kind, tag: e.tag, name: e.name, building: e.building || '', equip: e, ahu: e.ahu || null, devs: e.devs || (e.dev != null ? [e.dev] : []), keys: roles };
  };
  /* 12/30: what the work order is about comes from the most specific place
     that names something, in this order: the linked equipment, the title, the
     description and location, and only then the notes. A note that mentions
     other units (a comparison, a recommendation) no longer brings them in, and
     once the work order names air handlers, anything on another air handler
     (its zones, its alarms, its deck points) is left out. */
  const tiers = [w.apt || '', w.title || '', [w.description, w.location].filter(Boolean).join(' '), text];
  const zr = /\bAHU[\s-]*0?(\d{1,2})[\s,]*zone[\s#-]*(\d{1,2})\b/gi;
  const zonesIn = s => { const out = []; let zm; zr.lastIndex = 0; while ((zm = zr.exec(s))) { const e = equipAll.find(x => x.tag === `Z-${+zm[1]}-${+zm[2]}`); if (e) out.push(e); } return out; };
  const equipTagIn = s => equipAll.filter(e => {
    if (!e.tag || e.discovered) return false;
    const re = /^[A-Z]{1,4}-[A-Z0-9]+(-\d+)?$/i.test(e.tag) ? tagRe(e.tag) : null;
    return !!(re && re.test(s));
  });
  const ahusIn = s => plant.AHUS.filter(a => { const re = tagRe(a.tag); return re && re.test(s); });
  // The first tier that names an air handler, zone or tagged BAS unit sets the scope.
  let scopeAhus = [], zoneHits = [], tagHits = [];
  for (const t of tiers) {
    const ah = ahusIn(t), zs = zonesIn(t), eq = equipTagIn(t);
    if (ah.length || zs.length || eq.length) { scopeAhus = ah; zoneHits = zs; tagHits = eq; break; }
  }
  // An air handler named through one of its zones counts as named.
  const ahuDevs = new Set(scopeAhus.map(a => a.dev));
  zoneHits.forEach(e => { if (e.ahu) ahuDevs.add(e.ahu); });
  tagHits.forEach(e => { if (e.ahu) ahuDevs.add(e.ahu); });
  const inScope = dev => !ahuDevs.size || dev == null || ahuDevs.has(dev);

  // 1. Alarms tied to this work order, unless they are on another air handler.
  for (const a of linkedAlarms(w)) {
    let keys = [];
    try { keys = require('./alarmdetail').keysFor(a); } catch (e) { keys = []; }
    const m = /^ahu\.(\d+)\./.exec(a.rule || '');
    if (m) { const h = plant.AHUS.find(x => String(x.dev) === m[1]); if (h) { if (inScope(h.dev)) add(ahuGroup(h)); continue; } }
    const e = equipAll.find(x => String(a.rule || '').startsWith(x.id + '.'));
    if (e) { if (inScope(e.ahu)) add(equipGroup(e)); continue; }
    const pg = Object.entries(PLANT_GROUPS).find(([, g]) => keys.length && keys.every(k => g.keys.includes(k)));
    if (keys.length) add({ id: 'alarm.' + a.id, kind: 'plant', tag: a.equipment || 'Plant', name: a.title, building: 'Central Plant', devs: pg ? pg[1].devs : [], keys });
  }
  // 2. Air handlers, zones and tagged BAS units from the scope tier.
  scopeAhus.forEach(a => add(ahuGroup(a)));
  zoneHits.forEach(e => add(equipGroup(e)));
  tagHits.forEach(e => add(equipGroup(e)));
  // 3. BAS equipment by name in the title and description, on the same air handler.
  for (const e of equipAll) {
    if (!e.tag || e.discovered || !inScope(e.ahu)) continue;
    const nm = String(e.name || '').replace(/\(.*?\)/g, '').replace(/"/g, '').trim();
    if (nm.length >= 9 && !/^AHU-\d+ zone \d+$/i.test(nm) && head.toLowerCase().includes(nm.toLowerCase())) add(equipGroup(e));
  }
  for (const [re, id] of EQUIP_WORDS) if (re.test(head)) { const e = equipAll.find(x => x.id === id); if (e && inScope(e.ahu)) add(equipGroup(e)); }
  // 4. Central plant by word.
  for (const [id, g] of Object.entries(PLANT_GROUPS)) {
    if (!g.re.test(head) || (g.not && g.not.test(head))) continue;
    const e = g.equip ? equipAll.find(x => x.id === g.equip) : null;
    if (e) { const eg = equipGroup(e); eg.keys = g.keys.concat(eg.keys); add(eg); }
    else add({ id: 'plant.' + id, kind: 'plant', tag: g.tag, name: g.name, building: 'Central Plant', devs: g.devs, keys: g.keys.slice() });
  }
  // Last check: nothing on another air handler, and no deck points of one.
  const out = groups.filter(g => inScope(g.ahu)).map(g => ahuDevs.size ? Object.assign({}, g, { keys: g.keys.filter(k => { const m = /^ahu\.(\d+)\./.exec(k); return !m || ahuDevs.has(+m[1]); }) }) : g);
  // Outside air helps read almost any HVAC trend.
  if (out.some(g => ['ahu', 'zone', 'fcu', 'plant', 'hwplant', 'raypak', 'dhw', 'ef'].includes(g.kind)) && !out.some(g => g.keys.includes('oa_db')))
    out.push({ id: 'plant.oa', kind: 'weather', tag: 'Weather', name: 'Outside air', building: '', devs: [], keys: ['oa_db'] });
  out.scope = [...ahuDevs];
  return out;
}
// Is this alarm on an air handler (or a zone or unit on one) outside the work order's scope?
function alarmOffScope(a, scope) {
  if (!scope || !scope.length) return false;
  const rule = String(a.rule || '');
  let m = /^ahu\.(\d+)\./.exec(rule);
  if (m) return !scope.includes(+m[1]);
  const e = safeEquip().find(x => rule.startsWith(x.id + '.'));
  if (e && e.ahu) return !scope.includes(e.ahu);
  const h = plant.AHUS.find(x => String(x.tag).toUpperCase() === String(a.equipment || '').toUpperCase());
  return !!(h && !scope.includes(h.dev));
}

/* ---------------- point labels ---------------- */
function pointLabel(key) {
  const p = plant.POINTS.find(x => x.key === key);
  if (p) return { label: p.label, units: p.units, tag: '' };
  let m = /^ahu\.(\d+)\.(.+)$/.exec(key);
  if (m) {
    const a = plant.AHUS.find(x => String(x.dev) === m[1]), pt = plant.AHU_PTS.find(x => x.key === m[2]);
    if (pt) return { label: pt.label, units: pt.units, tag: a ? a.tag : 'AHU ' + m[1] };
  }
  m = /^zone\.(\d+)\.sat_calc$/.exec(key);
  if (m) { const e = safeEquip().find(x => x.id === 'zone.' + m[1]); return { label: 'Discharge air (calculated from damper and decks)', units: '°F', tag: e ? e.tag : 'Zone ' + m[1] }; }
  m = /^(pt|rpk)\.(\d+)\.(.+)$/.exec(key);
  if (m) {
    const obj = m[3].replace(/_/g, ' ');
    const r = db.prepare('SELECT name, units FROM bas_points WHERE dev=? AND obj=?').get(+m[2], obj);
    return { label: r && r.name ? r.name : obj, units: r ? (r.units || '') : '', tag: 'Dev ' + m[2] + ' ' + obj };
  }
  m = /^(.+)\.([^.]+)$/.exec(key);
  if (m) {
    const e = safeEquip().find(x => x.id === m[1]);
    const role = e ? (bas.ROLES[e.kind] || bas.ROLES.other || []).find(x => x[0] === m[2]) : null;
    if (role) return { label: role[1], units: role[2] || '', tag: e.tag || '' };
  }
  return { label: key, units: '', tag: '' };
}
let EQ_CACHE = null, EQ_AT = 0;
function safeEquip() { if (!EQ_CACHE || Date.now() - EQ_AT > 60000) { try { EQ_CACHE = bas.allEquip(); } catch (e) { EQ_CACHE = []; } EQ_AT = Date.now(); } return EQ_CACHE; }
const validKey = k => /^[\w.-]{2,80}$/.test(k) && (plant.POINTS.some(p => p.key === k) || /^ahu\.\d+\.\w+$/.test(k) || /^zone\.\d+\.sat_calc$/.test(k) || bas.validKey(k));

/* ---------------- window and trend data ---------------- */
const KEEP_EVERY_POINT_DAYS = 14;
function defaultWindow(w) {
  const opened = toMs(w.created_at), closed = toMs(w.completed_at);
  let end = isFinite(closed) ? Math.min(Date.now(), closed + 2 * 3600e3) : Date.now();
  let start = (isFinite(opened) ? opened : end) - 24 * 3600e3;
  if (end - start < 24 * 3600e3) start = end - 24 * 3600e3;
  if (end - start > KEEP_EVERY_POINT_DAYS * 86400e3) start = end - KEEP_EVERY_POINT_DAYS * 86400e3;
  return { start: iso(new Date(start)), end: iso(new Date(end)) };
}
function cleanWindow(w, o) {
  const d = defaultWindow(w);
  let s = Date.parse(o && o.start), e = Date.parse(o && o.end);
  if (!isFinite(s)) s = Date.parse(d.start);
  if (!isFinite(e)) e = Date.parse(d.end);
  e = Math.min(e, Date.now());
  if (e - s < 3600e3) s = e - 3600e3;
  if (e - s > 90 * 86400e3) s = e - 90 * 86400e3;
  return { start: iso(new Date(s)), end: iso(new Date(e)) };
}
const isBinaryKey = (k, st) => /(_on|_cmd|_status|_pump|occ|comp_running|fan_cmd|fan_status|fan_fail|_req|recirc|lead|_alarm|_err)$/.test(k) || (st && st.n > 2 && st.min >= 0 && st.max <= 1 && Number.isInteger(st.min) && Number.isInteger(st.max));
function stats(key, win) {
  if (/^zone\.\d+\.sat_calc$/.test(key)) {
    const s = bas.satCalcSeries(+key.split('.')[1], win.start, win.end, 300).map(p => p[1]);
    if (!s.length) return { n: 0 };
    return { n: s.length, min: Math.min(...s), max: Math.max(...s), avg: s.reduce((a, b) => a + b, 0) / s.length, first: s[0], last: s[s.length - 1] };
  }
  const r = db.prepare('SELECT COUNT(*) n, MIN(value) min, MAX(value) max, AVG(value) avg FROM plant_readings WHERE key=? AND ts>=? AND ts<=? AND value IS NOT NULL').get(key, win.start, win.end);
  if (!r || !r.n) return { n: 0 };
  const f = db.prepare('SELECT value FROM plant_readings WHERE key=? AND ts>=? AND ts<=? AND value IS NOT NULL ORDER BY ts LIMIT 1').get(key, win.start, win.end);
  const l = db.prepare('SELECT value FROM plant_readings WHERE key=? AND ts>=? AND ts<=? AND value IS NOT NULL ORDER BY ts DESC LIMIT 1').get(key, win.start, win.end);
  return { n: r.n, min: r.min, max: r.max, avg: r.avg, first: f ? f.value : null, last: l ? l.value : null };
}
// How much a point moved, so the report leads with the points that tell the story.
function significance(key, st, units) {
  if (!st.n) return 0;
  const range = st.max - st.min;
  if (isBinaryKey(key, st)) return range > 0 ? 2 : 0.5;
  const u = String(units || '');
  const scale = /%/.test(u) ? 20 : /°/.test(u) ? 6 : /psi/.test(u) ? 10 : /gpm/.test(u) ? 20 : /hz/i.test(u) ? 10 : Math.max(1, Math.abs(st.avg) * 0.15);
  return Math.min(3, range / scale) + 0.5;
}
function series(key, win) {
  const span = (Date.parse(win.end) - Date.parse(win.start)) / 1000;
  const bucket = Math.max(300, Math.ceil(span / 220 / 300) * 300);
  if (/^zone\.\d+\.sat_calc$/.test(key)) return bas.satCalcSeries(+key.split('.')[1], win.start, win.end, bucket);
  return db.prepare(`SELECT (CAST(strftime('%s', ts) AS INTEGER) / ${bucket}) * ${bucket} b, AVG(value) v
      FROM plant_readings WHERE key=? AND ts>=? AND ts<=? AND value IS NOT NULL GROUP BY b ORDER BY b`)
    .all(key, win.start, win.end).map(r => [r.b * 1000, Math.round(r.v * 100) / 100]);
}

function suggestions(w, win) {
  const groups = relevant(w);
  const alarmKeys = new Set();
  for (const a of linkedAlarms(w)) { try { require('./alarmdetail').keysFor(a).forEach(k => alarmKeys.add(k)); } catch (e) { /* none */ } }
  const out = [], seen = new Set();
  for (const g of groups) for (const k of g.keys) {
    if (seen.has(k) || !validKey(k)) continue; seen.add(k);
    const L = pointLabel(k), st = stats(k, win);
    const sig = significance(k, st, L.units) + (alarmKeys.has(k) ? 2 : 0);
    out.push({ key: k, label: L.label, units: L.units, tag: L.tag || g.tag, group: g.tag + (g.name && g.name !== g.tag ? ' · ' + g.name : ''), n: st.n, min: r1(st.min), max: r1(st.max), avg: r1(st.avg), score: Math.round(sig * 10) / 10 });
  }
  // With data first, most movement first; the top ones are picked by default.
  const ranked = out.filter(p => p.n > 0).sort((a, b) => b.score - a.score);
  ranked.forEach((p, i) => { p.pick = i < 14 && p.score >= 0.5; });
  return { groups: groups.map(g => ({ id: g.id, tag: g.tag, name: g.name, kind: g.kind })), points: ranked.concat(out.filter(p => !p.n)) };
}

/* ---------------- system information ---------------- */
function unitInfo(w) {
  if (!w.unit_id) return null;
  const u = db.prepare('SELECT * FROM units WHERE id=?').get(w.unit_id);
  if (!u) return null;
  let meta = {};
  try { meta = JSON.parse(u.system_meta || '{}') || {}; } catch (e) { meta = {}; }
  const comps = db.prepare('SELECT component, manufacturer, model, serial, install_date, warranty_years, refrigerant FROM equipment WHERE unit_id=? ORDER BY id').all(u.id);
  const jobs = db.prepare('SELECT job_date, reported, diagnosis, work_performed, parts_used, hours, logged_by FROM jobs WHERE unit_id=? ORDER BY job_date DESC, id DESC LIMIT 6').all(u.id);
  return { unit: u, meta, comps, jobs };
}
function equipPoints(g) {
  // The BAS points (nodes) on the controllers this equipment lives on.
  const byDev = {};
  for (const dev of g.devs || []) {
    if (dev === 120 && !(g.equip && (g.equip.only || g.equip.fixed))) continue; // the plant controller carries hundreds of unrelated points
    let pts = db.prepare('SELECT obj, name, value, text, units, ts FROM bas_points WHERE dev=? ORDER BY obj').all(dev);
    const e = g.equip;
    if (e && e.only) pts = pts.filter(p => e.only.test(p.name));
    if (e && e.exclude) pts = pts.filter(p => !e.exclude.test(p.name));
    if (e && e.match && e.dev != null) pts = pts.filter(p => e.match.test(p.name));
    if (e && e.fixed && dev === 120) pts = pts.filter(p => Object.values(e.fixed).includes(p.obj));
    if (pts.length) byDev[dev] = pts.slice(0, 150);
  }
  return byDev;
}
function latestFor(keys) {
  const q = db.prepare('SELECT value, text, ts FROM plant_latest WHERE key=?');
  return keys.map(k => { const r = q.get(k); return r ? Object.assign({ key: k }, pointLabel(k), r) : null; }).filter(Boolean);
}
function alarmsIn(win, groups, w) {
  let rows = [];
  try { rows = db.prepare('SELECT id, rule, level, equipment, title, detail, started_at, cleared_at, acked_by, wo_id FROM plant_alarms WHERE (started_at<=? AND (cleared_at IS NULL OR cleared_at>=?)) OR wo_id=? ORDER BY started_at').all(win.end, win.start, w.id); } catch (e) { return []; }
  const ids = new Set(groups.map(g => g.id)), tags = new Set(groups.map(g => String(g.tag || '').toUpperCase()));
  // A central plant alarm belongs in the report when the points it is about are among the
  // report's points (outside air alone doesn't count, every plant alarm uses it). Before
  // 12/30 any plant alarm came in once a plant group matched, and none when the boilers or
  // Raypak were matched as BAS equipment.
  const ptKeys = new Set(groups.flatMap(g => g.keys).filter(k => k !== 'oa_db' && k !== 'oa_wb'));
  const plantAlarmFits = a => {
    if (/^(ahu|zone|fcu|ef|ref|dev|wd)\./.test(a.rule || '')) return false;
    let keys = [];
    try { keys = require('./alarmdetail').keysFor(a); } catch (e) { keys = []; }
    return keys.some(k => ptKeys.has(k));
  };
  return rows.filter(a => !alarmOffScope(a, groups.scope)).filter(a => a.wo_id === w.id || [...ids].some(id => String(a.rule || '').startsWith(id + '.')) || tags.has(String(a.equipment || '').toUpperCase()) ||
    plantAlarmFits(a));
}
/* Repeats (12/30). The BAS opens a new alarm row each time an alarm clears
   and comes back, so one flapping alarm could fill the report (and the old
   40-row cut could push other alarms out). The report now shows each alarm
   on each unit once: same rule and same equipment is the same alarm. A
   different alarm, a different unit or a different level stays its own line,
   and a line with any occurrence still open says so. */
const LEVEL_RANK = { critical: 0, warn: 1, warning: 1, info: 2 };
function condenseAlarms(rows, win) {
  const g = new Map();
  const t0 = Date.parse(win.start), t1 = Date.parse(win.end);
  for (const a of rows) {
    const k = [a.rule || a.title, String(a.equipment || '').toUpperCase(), a.level || ''].join('|');
    let x = g.get(k);
    if (!x) g.set(k, x = { rule: a.rule, equipment: a.equipment || '', level: a.level, title: a.title, detail: a.detail, count: 0, first: a.started_at, last: a.started_at, last_cleared: null, active: false, active_since: null, minutes: 0, wo: false, acked_by: null });
    x.count++;
    if (a.started_at < x.first) x.first = a.started_at;
    if (a.started_at >= x.last) { x.last = a.started_at; x.title = a.title; x.detail = a.detail || x.detail; }
    if (!a.cleared_at) { x.active = true; if (!x.active_since || a.started_at < x.active_since) x.active_since = a.started_at; }
    else if (!x.last_cleared || a.cleared_at > x.last_cleared) x.last_cleared = a.cleared_at;
    const s = Math.max(Date.parse(a.started_at), t0), e = Math.min(a.cleared_at ? Date.parse(a.cleared_at) : Date.now(), t1);
    if (isFinite(s) && isFinite(e) && e > s) x.minutes += (e - s) / 60000;
    if (a.wo_id) x.wo = true;
    if (a.acked_by) x.acked_by = a.acked_by;
  }
  return [...g.values()].sort((a, b) => (b.active - a.active) || ((LEVEL_RANK[a.level] ?? 3) - (LEVEL_RANK[b.level] ?? 3)) || (b.count - a.count) || (a.first < b.first ? -1 : 1));
}
const durText = m => m < 1 ? 'under a minute' : m < 90 ? Math.round(m) + ' min' : m < 48 * 60 ? (Math.round(m / 6) / 10) + ' hr' : (Math.round(m / 144) / 10) + ' days';

/* ---------------- chart (SVG, works in print and in the saved file) ---------------- */
function chartSvg(key, L, data, win, marks, idx) {
  const W = 680, H = 170, pl = 46, pr = 12, pt = 10, pb = 26;
  const t0 = Date.parse(win.start), t1 = Date.parse(win.end);
  const bin = isBinaryKey(key, { n: data.length, min: Math.min(...data.map(d => d[1])), max: Math.max(...data.map(d => d[1])) });
  let lo = Math.min(...data.map(d => d[1])), hi = Math.max(...data.map(d => d[1]));
  if (bin) { lo = 0; hi = 1; }
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08; if (!bin) { lo -= pad; hi += pad; }
  const X = t => pl + (t - t0) / (t1 - t0) * (W - pl - pr), Y = v => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
  let path = '';
  data.forEach(([t, v], i) => {
    const x = X(t).toFixed(1), y = Y(v).toFixed(1);
    if (i && t - data[i - 1][0] > 3 * 3600e3) path += `M${x},${y}`;
    else if (bin && i) path += `H${x}V${y}`;
    else path += (i ? 'L' : 'M') + `${x},${y}`;
  });
  const fmtV = v => bin ? (v >= 0.5 ? 'On' : 'Off') : (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  const ticks = bin ? [0, 1] : [lo + pad, (lo + hi) / 2, hi - pad];
  const tTicks = [t0, (t0 + t1) / 2, t1];
  let s = `<svg xmlns="http://www.w3.org/2000/svg" class="ch" data-i="${idx}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, Helvetica, sans-serif" font-size="10">`;
  s += `<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`;
  for (const v of ticks) s += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#EEE8DA"/><text x="${pl - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" fill="#7C8494">${escH(fmtV(v))}</text>`;
  tTicks.forEach((t, i) => s += `<text x="${X(t).toFixed(1)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}" fill="#7C8494">${escH(fmtWhen(t))}</text>`);
  for (const m of marks) if (m.t >= t0 && m.t <= t1) s += `<line x1="${X(m.t).toFixed(1)}" x2="${X(m.t).toFixed(1)}" y1="${pt}" y2="${H - pb}" stroke="${m.color}" stroke-dasharray="4 3"/><text x="${(X(m.t) + 3).toFixed(1)}" y="${pt + 9}" fill="${m.color}">${escH(m.label)}</text>`;
  s += `<line x1="${pl}" x2="${pl}" y1="${pt}" y2="${H - pb}" stroke="#DDD5C3"/><line x1="${pl}" x2="${W - pr}" y1="${H - pb}" y2="${H - pb}" stroke="#DDD5C3"/>`;
  s += `<path d="${path}" fill="none" stroke="#1F3A63" stroke-width="1.8" stroke-linejoin="round"/>`;
  s += `<text x="${W - pr}" y="${pt + 9}" text-anchor="end" fill="#4F6F99">${escH(L.units || (bin ? 'on / off' : ''))}</text></svg>`;
  return s;
}

/* ---------------- build the report ---------------- */
function woForReport(id) {
  const w = db.prepare(`SELECT w.*, u.apt, u.system_type, v.name vendor_name, v.phone vendor_phone, v.email vendor_email
    FROM work_orders w LEFT JOIN units u ON u.id=w.unit_id LEFT JOIN vendors v ON v.id=w.vendor_id WHERE w.id=?`).get(id);
  if (!w) return null;
  w.notes = db.prepare('SELECT kind, body, by, at FROM wo_notes WHERE wo_id=? ORDER BY id').all(id);
  try { w.parts = db.prepare(`SELECT t.qty, t.unit_cost, p.name, p.uom FROM part_txns t JOIN parts p ON p.id=t.part_id WHERE t.wo_id=? AND t.kind='use' ORDER BY t.id`).all(id); } catch (e) { w.parts = []; }
  try { w.photos = db.prepare('SELECT id, kind, by, at FROM wo_photos WHERE wo_id=? ORDER BY id').all(id); } catch (e) { w.photos = []; }
  return w;
}
function partsPrefill(w) {
  const items = [];
  try {
    for (const l of db.prepare('SELECT parts_json FROM dx_parts_lists WHERE wo_id=? ORDER BY id DESC LIMIT 3').all(w.id)) {
      for (const p of JSON.parse(l.parts_json || '[]')) {
        if (!p || !p.part || p.status === 'received' || p.status === 'skip' || p.certainty === 'tool') continue;
        items.push({ item: clip(p.part + (p.spec ? ', ' + p.spec : ''), 200), qty: p.qty || 1, cost: '', source: '' });
      }
    }
  } catch (e) { /* no lists */ }
  return items.slice(0, 20);
}

function cleanOpts(w, b) {
  b = b || {};
  const type = TYPES[b.type] ? b.type : defaultType(w);
  const keys = (Array.isArray(b.keys) ? b.keys : []).map(String).filter(validKey);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 30).map(x => ({
    item: clip(x && x.item, 200), qty: Math.max(0, Math.min(9999, parseFloat(x && x.qty) || 0)) || 1,
    cost: num(x && x.cost) == null ? null : Math.max(0, +x.cost), source: clip(x && x.source, 120)
  })).filter(x => x.item);
  return {
    type, win: cleanWindow(w, b.window || {}), keys: [...new Set(keys)].slice(0, 30),
    manual_keys: (Array.isArray(b.manual_keys) ? b.manual_keys : []).map(String).filter(k => keys.includes(k)).slice(0, 30),
    summary: clip(b.summary, 4000), ask: clip(b.ask, 3000),
    vendor: { name: clip(b.vendor && b.vendor.name, 120) || w.vendor_name || '', contact: clip(b.vendor && b.vendor.contact, 160), scope: clip(b.vendor && b.vendor.scope, 3000), why: clip(b.vendor && b.vendor.why, 2000), when: clip(b.vendor && b.vendor.when, 200), quote: num(b.vendor && b.vendor.quote) },
    items, why: clip(b.why, 2000),
    include_points: b.include_points !== false, include_photos: b.include_photos !== false, include_history: b.include_history !== false
  };
}

function build(wid, o, user, ctx = {}) {
  const w = woForReport(wid);
  if (!w) return null;
  const T = TYPES[o.type] || TYPES.work;
  const groups = relevant(w);
  const ui = unitInfo(w);
  const sig = sigFor(user);
  const win = o.win;
  const marks = [];
  if (isFinite(toMs(w.created_at))) marks.push({ t: toMs(w.created_at), label: 'Opened', color: '#9A7B32' });
  if (isFinite(toMs(w.completed_at))) marks.push({ t: toMs(w.completed_at), label: 'Closed', color: '#2F7A50' });
  const charts = [];
  o.keys.forEach(k => {
    const L = pointLabel(k), data = series(k, win), st = stats(k, win);
    if (!data.length) { charts.push({ key: k, L, st, svg: '' }); return; }
    charts.push({ key: k, L, st, svg: chartSvg(k, L, data, win, marks, charts.length) });
  });
  const alarms = alarmsIn(win, groups, w);
  // M is the same report as plain blocks, for the PDF (woreport-pdf.js). Blocks made
  // for a section come before its sec() call, so the heading is put in front of them.
  const M = []; let pend = 0;
  const sec = (title, body) => { if (!body) { M.length = pend; return ''; } M.splice(pend, 0, { k: 'h', t: title }); pend = M.length; return `<div class="eb">${escH(title)}</div>${body}`; };
  const kv = rows => { const rr = rows.filter(r => r[1] !== '' && r[1] != null); if (rr.length) M.push({ k: 'kv', rows: rr.map(r => [String(r[0]), r[2] ? plainText(r[1]) : String(r[1])]) }); return `<table class="kv">${rr.map(r => `<tr><th>${escH(r[0])}</th><td>${r[2] ? r[1] : escH(r[1])}</td></tr>`).join('')}</table>`; };
  const table = (head, rows, right = []) => { if (!rows.length) return ''; M.push({ k: 'table', head, rows: rows.map(r => r.map(plainText)), right }); return `<table><tr>${head.map((h, i) => `<th${right.includes(i) ? ' class="r"' : ''}>${escH(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map((c, i) => `<td${right.includes(i) ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table>`; };
  const para = s => { if (!s) return ''; M.push({ k: 'p', t: String(s) }); return `<div class="txt">${escH(s).replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>').replace(/^/, '<p>') + '</p>'}</div>`; };
  const sub = (t, g) => { M.push({ k: 'sub', t, g: !!g }); return `<div class="sub${g ? ' g' : ''}">${escH(t)}</div>`; };
  const dim = t => { M.push({ k: 'dim', t }); return `<p class="dim">${escH(t)}</p>`; };
  const fmtVal = (v, u, k) => v == null ? '' : (k && isBinaryKey(k, null) && (v === 0 || v === 1) ? (v ? 'On' : 'Off') : (r1(v) + (u ? ' ' + u : '')));
  const where = [w.building, w.location].filter(Boolean).join(' · ');
  const statusLabel = { new: 'Received', open: 'Scheduled', in_progress: 'In progress', on_hold: 'On hold', done: 'Completed', cancelled: 'Closed' }[w.status] || w.status;

  let b = `<div class="hd"><div><div class="club">${escH(clubName())} · Facilities</div><h1>${escH(T.title)}</h1>
    <div class="mo">Work order #${w.id}: ${escH(w.title)}</div><div class="dt">${escH(fmtDay(Date.now()))} · Prepared by ${escH(sig.name)}${sig.title ? ', ' + escH(sig.title) : ''}</div></div>
    ${ctx.crest ? `<img src="${escH(ctx.crest)}" alt="">` : ''}</div>`;
  M.push({ k: 'head', club: clubName() + ' · Facilities', title: T.title, mo: `Work order #${w.id}: ${w.title}`, dt: `${fmtDay(Date.now())} · Prepared by ${sig.name}${sig.title ? ', ' + sig.title : ''}` });

  // At a glance
  const kpis = { k: 'kpis', items: [] }; M.push(kpis); pend = M.length;
  const K = (n, l) => { kpis.items.push([String(n), l]); return `<div class="k"><div class="n">${escH(n)}</div><div class="l">${escH(l)}</div></div>`; };
  const itemsTotal = o.items.reduce((a, x) => a + (x.cost != null ? x.cost * x.qty : 0), 0);
  b += `<div class="kp">${K(statusLabel, 'Status')}${K(w.priority || 'normal', 'Priority')}${K(w.apt || (groups[0] ? groups[0].tag : '') || (w.building || 'General'), 'Equipment')}${
    o.type === 'parts' ? K(itemsTotal ? money(itemsTotal) : 'TBD', 'Estimated cost') :
    o.type === 'vendor' ? K(o.vendor.quote ? money(o.vendor.quote) : 'TBD', 'Quote') :
    K(w.hours ? w.hours + ' hr' : '—', 'In-house hours')}</div>`;

  b += sec('Summary', para(o.summary));

  if (o.type === 'work') {
    b += sec('Work performed', para(w.resolution || 'Not closed out yet.') + kv([
      ['Hours', w.hours ? w.hours + ' hr' : ''], ['Vendor cost avoided', w.cost_avoided ? money(w.cost_avoided) : ''],
      ['Completed', w.completed_at ? fmtWhen(w.completed_at, true) : ''], ['Signed off by', w.signed_by || '']]));
  }
  if (o.type === 'status') {
    const last = w.notes.filter(n => n.kind !== 'status').slice(-3);
    b += sec('Where it stands', kv([['Status', statusLabel], ['Assigned to', w.assigned_to || ''], ['Due', w.due_date || ''], ['Started', w.started_at ? fmtWhen(w.started_at, true) : '']]) +
      (last.length ? (M.push({ k: 'list', items: last.map(n => `${n.body} (${n.by || ''}, ${fmtWhen(n.at)})`) }), `<ul class="flags">${last.map(n => `<li>${escH(n.body)} <span class="dim">(${escH(n.by || '')}, ${escH(fmtWhen(n.at))})</span></li>`).join('')}</ul>`) : ''));
  }
  if (o.type === 'vendor') {
    b += sec('Outside work requested', kv([
      ['Recommended contractor', o.vendor.name], ['Contact', o.vendor.contact || [w.vendor_phone, w.vendor_email].filter(Boolean).join(' · ')],
      ['Quote', o.vendor.quote ? money(o.vendor.quote) : ''], ['Timing', o.vendor.when]]) +
      (o.vendor.scope ? `${sub('Scope of work for the contractor')}${para(o.vendor.scope)}` : '') +
      (o.vendor.why ? `${sub('Why this needs outside help')}${para(o.vendor.why)}` : ''));
  }
  if (o.type === 'parts') {
    b += sec('Parts and equipment requested', table(['Item', 'Qty', 'Est. each', 'Est. total', 'Source'],
      o.items.map(x => [escH(x.item), escH(x.qty), x.cost != null ? money(x.cost) : '', x.cost != null ? money(x.cost * x.qty) : '', escH(x.source)]), [1, 2, 3]) +
      (itemsTotal ? (M.push({ k: 'tot', t: `Estimated total: ${money(itemsTotal)}` }), `<p class="tot">Estimated total: <b>${money(itemsTotal)}</b></p>`) : '') +
      (o.why ? `${sub('Why it is needed')}${para(o.why)}` : ''));
  }
  if (o.ask) { const pp = para(o.ask); M.splice(pend, 0, { k: 'h', t: T.ask, ask: true }); pend = M.length; b += `<div class="ask"><div class="eb">${escH(T.ask)}</div>${pp}</div>`; }

  // Work order details
  b += sec('Work order', kv([
    ['Number', '#' + w.id], ['Title', w.title], ['Where', where], ['Equipment', w.apt ? w.apt + (w.system_type ? ' · ' + w.system_type : '') : ''],
    ['Category', w.category || ''], ['Priority', w.priority || ''], ['Status', statusLabel], ['Source', w.source === 'request' ? 'Staff request' + (w.requested_by ? ' from ' + w.requested_by + (w.requester_dept ? ', ' + w.requester_dept : '') : '') : w.source === 'pm' ? 'Preventive maintenance' : 'Maintenance'],
    ['Opened', fmtWhen(w.created_at, true) + (w.created_by && w.source !== 'request' ? ' by ' + w.created_by : '')], ['Assigned to', w.assigned_to || ''],
    ['Due', w.due_date || ''], ['Closed', w.completed_at ? fmtWhen(w.completed_at, true) : ''], ['Vendor on file', w.vendor_name || '']]) +
    (w.description ? `${sub('Description')}${para(w.description)}` : '') +
    (w.parts.length ? sub('Parts used from stock') + table(['Part', 'Qty', 'Cost'], w.parts.map(p => [escH(p.name), escH(+p.qty + ' ' + (p.uom || '')), p.unit_cost ? money(p.unit_cost * p.qty) : '']), [1, 2]) : ''));

  // System information
  let sys = '';
  if (ui) {
    const u = ui.unit, metaRows = Object.entries(ui.meta || {}).filter(([, v]) => v !== '' && v != null && typeof v !== 'object' && typeof v !== 'boolean').slice(0, 14);
    sys += kv([['Equipment tag', u.apt], ['Building', u.building || ''], ['System type', u.system_type || ''], ['Manufacturer', u.manufacturer || ''],
      ...metaRows.map(([k, v]) => [k.replace(/_/g, ' '), String(v)]), ['Notes', u.notes || '']]);
    if (ui.comps.length) sys += sub('Components') + table(['Component', 'Make', 'Model', 'Serial', 'Installed', 'Refrigerant'],
      ui.comps.map(c => [escH(c.component), escH(c.manufacturer), escH(c.model), escH(c.serial), escH(c.install_date), escH(c.refrigerant)]));
    if (o.include_history && ui.jobs.length) sys += sub(`Recent service history on ${u.apt}`) + table(['Date', 'Reported', 'Work done', 'Hrs'],
      ui.jobs.map(j => [escH(j.job_date), escH(clip(j.reported || j.diagnosis, 160)), escH(clip(j.work_performed, 240)) + (j.parts_used ? `<div class="dim">Parts: ${escH(clip(j.parts_used, 160))}</div>` : ''), escH(j.hours || '')]), [3]);
  }
  for (const g of groups) {
    const live = latestFor(g.keys.filter(k => !/sat_calc$/.test(k)));
    let gb = ''; const gStart = M.length;
    if (live.length) gb += table(['Point', 'Value now', 'Updated'], live.map(r => [escH(r.label), escH(r.text || fmtVal(r.value, r.units, r.key)), escH(fmtWhen(r.ts))]), [1]);
    if (o.include_points) {
      const byDev = equipPoints(g);
      for (const [dev, pts] of Object.entries(byDev)) {
        const d = db.prepare('SELECT name, model FROM bas_devices WHERE dev=?').get(+dev) || {};
        gb += sub(`BAS points on controller ${dev}${d.name ? ' (' + d.name + ')' : ''}${pts.length >= 150 ? ', first 150' : ''}`) +
          table(['Object', 'Name', 'Value', 'Updated'], pts.map(p => [escH(p.obj), escH(p.name), escH(p.text || (p.value == null ? '' : r1(p.value) + (p.units ? ' ' + p.units : ''))), escH(fmtWhen(p.ts))]), [2], 'pts');
      }
    }
    if (gb) { const gt = `${g.tag}${g.name && g.name !== g.tag ? ' · ' + g.name : ''}${g.building ? ' · ' + g.building : ''}`; M.splice(gStart, 0, { k: 'sub', t: gt, g: true }); sys += `<div class="sub g">${escH(gt)}</div>${gb}`; }
  }
  b += sec('Equipment and system information', sys || dim('No equipment record or BAS points are linked to this work order. Add an equipment tag to the work order to include them.'));

  if (alarms.length) {
    const groups = condenseAlarms(alarms, win), shown = groups.slice(0, 25);
    const head = dim(`${alarms.length} alarm${alarms.length > 1 ? 's' : ''}${groups.length < alarms.length ? `, ${groups.length} different` : ''}. Repeats of the same alarm on the same unit are counted on one line.`);
    b += sec('BAS alarms during this period', head + table(['Alarm', 'Times', 'First', 'Last', 'Now'],
      shown.map(x => [`<b>${escH(x.title)}</b>${x.equipment && !String(x.title).toUpperCase().includes(String(x.equipment).toUpperCase()) ? ' · ' + escH(x.equipment) : ''} <span class="dim">(${escH(x.level)})</span>${x.detail ? `<div class="dim">${escH(clip(x.detail, 160))}</div>` : ''}`,
        escH(x.count) + (x.count > 1 ? `<div class="dim">${escH(durText(x.minutes))} in all</div>` : `<div class="dim">${escH(durText(x.minutes))}</div>`),
        escH(fmtWhen(x.first)), escH(x.count > 1 ? fmtWhen(x.last) : ''),
        x.active ? `<b style="color:#B3362D">Active</b><div class="dim">since ${escH(fmtWhen(x.active_since))}</div>` : `Cleared<div class="dim">${escH(fmtWhen(x.last_cleared))}</div>`]), [1]) +
      (groups.length > shown.length ? dim(`${groups.length - shown.length} more alarm${groups.length - shown.length > 1 ? 's' : ''} not listed, each seen less often.`) : ''));
  }

  // Trends
  if (charts.length) {
    let tb = dim(`${fmtWhen(win.start, true)} to ${fmtWhen(win.end, true)} (Central time). Dashed lines mark when the work order was opened and closed.`);
    charts.forEach((c, i) => {
      const st = c.st, u = c.L.units, bin = isBinaryKey(c.key, st);
      const line = st.n ? (bin ? `Start ${fmtVal(st.first, '', c.key) || '?'}, end ${fmtVal(st.last, '', c.key) || '?'}, on ${Math.round((st.avg || 0) * 100)}% of the time` :
        `Low ${fmtVal(st.min, u)} · Avg ${fmtVal(st.avg, u)} · High ${fmtVal(st.max, u)} · Start ${fmtVal(st.first, u)} · End ${fmtVal(st.last, u)}`) : 'No readings stored for this period.';
      M.push({ k: 'chart', t: (c.L.tag ? c.L.tag + ' ' : '') + c.L.label, line, svg: c.svg || '' });
      tb += `<div class="tr"><div class="trh"><b>${escH((c.L.tag ? c.L.tag + ' ' : '') + c.L.label)}</b><span>${escH(line)}</span></div>${
        c.svg ? (ctx.email ? (ctx.cids && ctx.cids[i] ? `<img src="cid:${ctx.cids[i]}" width="680" style="width:100%;max-width:680px" alt="">` : '') : c.svg) : ''}</div>`;
    });
    b += sec('Trend logs', tb);
  }

  // Activity
  if (w.notes.length) b += sec('Work order activity and notes', table(['When', 'Who', 'Note'], w.notes.map(n => [escH(fmtWhen(n.at)), escH(n.by || ''), escH(n.body)])));

  if (w.photos.length) {
    if (o.include_photos && !ctx.email && ctx.photos !== false) {
      const ph = db.prepare('SELECT id, kind, data FROM wo_photos WHERE wo_id=? ORDER BY id LIMIT 6').all(w.id);
      M.push({ k: 'photos', items: ph.map(p => ({ data: p.data, kind: p.kind })) });
      b += sec('Photos', `<div class="ph">${ph.map(p => `<figure><img src="data:image/jpeg;base64,${p.data}" alt=""><figcaption>${escH(p.kind)}</figcaption></figure>`).join('')}</div>`);
    } else if (o.include_photos && ctx.email) b += sec('Photos', `<p class="dim">${w.photos.length > 6 ? 'The first 6 of ' + w.photos.length : w.photos.length} photo${w.photos.length > 1 ? 's are' : ' is'} attached.</p>`);
  }

  // Signature
  const sigImg = sig.image ? (ctx.email ? (ctx.sigCid ? `<img src="cid:${ctx.sigCid}" alt="Signature" style="height:60px">` : '') : `<img src="data:image/png;base64,${sig.image}" alt="Signature">`) : '';
  b += `<div class="sig">${sigImg ? `<div class="sigimg">${sigImg}</div>` : '<div class="sigline"></div>'}
    <div class="sn">${escH(sig.name)}</div>${sig.title ? `<div>${escH(sig.title)}</div>` : ''}<div>${escH(clubName())}</div>
    ${[sig.phone, sig.email].filter(Boolean).length ? `<div class="dim">${escH([sig.phone, sig.email].filter(Boolean).join(' · '))}</div>` : ''}
    <div class="dim">${escH(fmtDay(Date.now()))}</div></div>`;
  M.push({ k: 'sig', image: sig.image || '', name: sig.name, title: sig.title || '', club: clubName(), contact: [sig.phone, sig.email].filter(Boolean).join(' · '), day: fmtDay(Date.now()) });
  const foot = `Generated by Clubhouse IQ · Report ${ctx.rid ? '#' + ctx.rid + ' ' : ''}for work order #${w.id}`;
  b += `<div class="ft">Generated by Clubhouse IQ · Report ${ctx.rid ? '#' + ctx.rid + ' ' : ''}for work order #${w.id}</div>`;

  const css = `
*{box-sizing:border-box}body{margin:0;background:#F3EFE5;font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1A2436;font-size:13px;line-height:1.45}
.page{max-width:820px;margin:0 auto;background:#fff;padding:28px 30px 40px}
.hd{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #B79B5B;padding-bottom:12px;margin-bottom:14px}
.hd img{height:64px}.club{font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#4F6F99}
h1{font-family:Georgia,serif;font-size:27px;margin:4px 0 2px;color:#1F3A63}.mo{font-family:Georgia,serif;font-size:16px;color:#9A7B32}.dt{font-size:12px;color:#7C8494;margin-top:3px}
.eb{font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#4F6F99;margin:22px 0 8px;border-bottom:1px solid #DDD5C3;padding-bottom:4px}
.sub{font-weight:bold;font-size:12px;margin:14px 0 5px;color:#1F3A63}.sub.g{font-size:13px;border-left:3px solid #B79B5B;padding-left:7px}
.kp{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.k{border:1px solid #DDD5C3;border-radius:4px;padding:9px;background:#FBF9F4}
.k .n{font-family:Georgia,serif;font-size:17px;font-weight:bold;color:#1F3A63;text-transform:capitalize}.k .l{font-size:11px;color:#7C8494}
table{width:100%;border-collapse:collapse;margin-bottom:4px}th{text-align:left;font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#7C8494;border-bottom:1px solid #DDD5C3;padding:4px 6px;vertical-align:top}
td{border-bottom:1px solid #EEE8DA;padding:5px 6px;vertical-align:top}.r{text-align:right;white-space:nowrap}
table.kv th{width:30%;text-transform:none;letter-spacing:0;font-size:12px;color:#4F6F99;border-bottom:1px solid #EEE8DA;font-weight:600}
.dim{color:#7C8494;font-size:12px}.txt p{margin:0 0 8px}.tot{text-align:right;margin:6px 0}
.ask{background:#FBF9F4;border-left:3px solid #B79B5B;padding:2px 14px 6px;margin-top:16px}.ask .eb{border:0;margin-top:10px}
.flags{margin:6px 0 0;padding-left:18px}.flags li{margin-bottom:5px}
.tr{margin:10px 0 14px;break-inside:avoid}.trh{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:3px}.trh span{color:#7C8494;font-size:11px}
.tr svg{width:100%;height:auto;border:1px solid #EEE8DA;border-radius:3px}
.ph{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.ph figure{margin:0}.ph img{width:100%;border-radius:3px;border:1px solid #DDD5C3}.ph figcaption{font-size:10px;color:#7C8494;text-transform:uppercase}
.sig{margin-top:34px;max-width:340px;break-inside:avoid}.sig .sigimg img{height:64px;max-width:300px}.sigline{border-bottom:1px solid #1A2436;height:46px;margin-bottom:4px}.sn{font-weight:bold;font-size:14px;border-top:1px solid #1A2436;padding-top:4px}
.ft{margin-top:26px;font-size:10px;color:#7C8494;text-align:center}
@media(max-width:640px){.page{padding:18px 14px}.kp{grid-template-columns:1fr 1fr}h1{font-size:22px}}
@media print{body{background:#fff}.page{padding:0;max-width:none}.eb{break-after:avoid}tr{break-inside:avoid}}`;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escH(T.title)} · Work order #${w.id}</title><style>${css}</style></head><body><div class="page">${b}</div></body></html>`;
  return { html, w, T, charts, sig, model: M, foot };
}

/* ---------------- AI draft ---------------- */
async function draft(w, o) {
  const ai = require('./ai');
  if (!ai.ready()) throw Object.assign(new Error('AI writing needs GEMINI_API_KEY or ANTHROPIC_API_KEY set on the server. You can type the summary yourself.'), { kind: 'nokey' });
  const ui = unitInfo(w);
  const trendFacts = o.keys.slice(0, 16).map(k => { const L = pointLabel(k), st = stats(k, o.win); return st.n ? `${L.tag ? L.tag + ' ' : ''}${L.label}: low ${r1(st.min)}, avg ${r1(st.avg)}, high ${r1(st.max)}, start ${r1(st.first)}, end ${r1(st.last)} ${L.units}` : null; }).filter(Boolean);
  const alarms = condenseAlarms(alarmsIn(o.win, relevant(w), w), o.win).slice(0, 25).map(x => `${x.title}${x.equipment ? ' on ' + x.equipment : ''} (${x.level}): ${x.count === 1 ? 'once, ' + fmtWhen(x.first) : x.count + ' times, first ' + fmtWhen(x.first) + ', last ' + fmtWhen(x.last)}, ${x.active ? 'still active' : 'cleared'}`);
  const T = TYPES[o.type];
  const facts = {
    report_type: T.label, work_order: { id: w.id, title: w.title, description: w.description, where: [w.building, w.location].filter(Boolean).join(', '), equipment: w.apt || '', status: w.status, priority: w.priority, opened: w.created_at, closed: w.completed_at, hours: w.hours, cost_avoided: w.cost_avoided, resolution: w.resolution, vendor: w.vendor_name || '' },
    notes: w.notes.map(n => `${n.at} ${n.by}: ${n.body}`).slice(-25),
    equipment_record: ui ? { tag: ui.unit.apt, type: ui.unit.system_type, manufacturer: ui.unit.manufacturer, recent_service: ui.jobs.slice(0, 4).map(j => `${j.job_date}: ${clip(j.work_performed || j.diagnosis, 160)}`) } : null,
    trends: trendFacts, alarms, parts_requested: o.items, vendor_request: o.type === 'vendor' ? o.vendor : undefined
  };
  const askLine = { work: 'a short recommendation to administration, if any follow-up, monitoring or capital planning is worth raising (or say no further action is needed)', status: 'what happens next and anything needed from administration', vendor: 'exactly what approval is requested from administration, to bring in the outside contractor', parts: 'exactly what purchase approval is requested from administration' }[o.type];
  const prompt = `You help the facilities technician at ${clubName()}, a private club in Little Rock, write a report on a work order for the club's administration (the Director of Facilities and the general manager). The readers are not technicians.

Report type: ${T.label}.
Facts as JSON:
${JSON.stringify(facts)}

Return JSON only: {"summary": "...", "ask": "...", "scope": "...", "why": "..."}
- summary: 1 or 2 short paragraphs in plain language, first person as the technician. What the problem was, what the trend data and alarms show (cite only real numbers from the facts), what was done or found, and where it stands. No headings, no bullet points.
- ask: 1 to 3 sentences: ${askLine}.
- scope: ${o.type === 'vendor' ? 'the scope of work for the outside contractor, a few plain sentences.' : 'empty string.'}
- why: ${o.type === 'vendor' ? 'why this needs outside help rather than in-house work, 1 or 2 sentences.' : o.type === 'parts' ? 'why these parts or equipment are needed, 1 or 2 sentences.' : 'empty string.'}
Rules: only use facts given; if something is unknown, leave it out. No em dashes. Direct and plain. Under 220 words in total.`;
  const out = await ai.askJson({ prompt, maxTokens: 1800 });
  const fix = s => clip(String(s || '').replace(/\s*[—–]\s*/g, ', '), 4000);
  return { summary: fix(out.summary), ask: fix(out.ask), scope: fix(out.scope), why: fix(out.why) };
}

/* ---------------- routes ---------------- */
function mount(app, auth) {
  const canMake = req => !['staff', 'viewer'].includes(req.user.role);
  const isMgr = req => ['admin', 'manager'].includes(req.user.role);
  const origin = req => (process.env.PUBLIC_URL || '').replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
  const woOr404 = (req, res) => {
    if (!canMake(req)) { res.status(403).json({ error: 'Reports are for the maintenance team and managers' }); return null; }
    const w = woForReport(parseInt(req.params.id, 10));
    if (!w) { res.status(404).json({ error: 'Work order not found' }); return null; }
    return w;
  };
  const fullUser = req => db.prepare('SELECT id, name, email, role, phone FROM users WHERE id=?').get(req.user.id) || req.user;

  app.get('/api/workorders/:id/report/setup', auth, (req, res) => {
    const w = woOr404(req, res); if (!w) return;
    const win = defaultWindow(w);
    const s = suggestions(w, win);
    const sig = sigFor(fullUser(req));
    const to = recipients();
    const reports = db.prepare('SELECT id, type, created_by, created_at, sent_to, sent_at FROM wo_reports WHERE wo_id=? ORDER BY id DESC LIMIT 10').all(w.id);
    let last = null;
    const lr = db.prepare('SELECT opts_json FROM wo_reports WHERE wo_id=? ORDER BY id DESC LIMIT 1').get(w.id);
    if (lr) { try { last = JSON.parse(lr.opts_json); } catch (e) { last = null; } }
    // Points picked by hand last time come back with their names.
    // Only points added by hand last time come back; automatic picks are made fresh,
    // so a report made before a fix doesn't carry another unit's points forward.
    if (last && Array.isArray(last.manual_keys)) for (const k of last.manual_keys) {
      if (!validKey(k) || s.points.some(p => p.key === k)) continue;
      const L = pointLabel(k), st = stats(k, win);
      s.points.push({ key: k, label: L.label, units: L.units, tag: L.tag, group: 'Added by hand', n: st.n, min: r1(st.min), max: r1(st.max), avg: r1(st.avg), score: 0 });
    }
    res.json({
      types: Object.entries(TYPES).map(([id, t]) => ({ id, label: t.label, title: t.title, ask: t.ask })),
      type: defaultType(w), window: win, groups: s.groups, points: s.points,
      vendor: { name: w.vendor_name || '', contact: [w.vendor_phone, w.vendor_email].filter(Boolean).join(' · ') },
      items: partsPrefill(w), photos: w.photos.length, has_unit: !!w.unit_id,
      signature: { name: sig.name, title: sig.title, phone: sig.phone, email: sig.email, has_image: !!sig.image, saved: sig.saved },
      recipients: { bruce: to.bruce, admin: to.admin }, can_edit_recipients: isMgr(req),
      email_ready: mailReady(), email_via: graphReady() ? 'outlook' : smtpReady() ? 'smtp' : '', email_from: graphReady() ? process.env.MAIL_SENDER : smtpReady() ? process.env.SMTP_USER : '', ai_ready: (() => { try { return require('./ai').ready(); } catch (e) { return false; } })(),
      reports, last
    });
  });

  app.get('/api/wo-report/points', auth, (req, res) => {
    if (!canMake(req)) return res.status(403).json({ error: 'Not available' });
    const q = clip(req.query.q, 60).toLowerCase();
    if (q.length < 2) return res.json({ points: [] });
    const out = [];
    const push = (key, label, units, tag) => { if (out.length < 40 && (label + ' ' + tag + ' ' + key).toLowerCase().includes(q)) out.push({ key, label, units, tag }); };
    plant.POINTS.forEach(p => push(p.key, p.label, p.units, 'Plant'));
    plant.AHUS.forEach(a => plant.AHU_PTS.forEach(p => push(`ahu.${a.dev}.${p.key}`, p.label, p.units, a.tag)));
    for (const e of safeEquip()) for (const r of (bas.ROLES[e.kind] || bas.ROLES.other || [])) push(`${e.id}.${r[0]}`, r[1], r[2] || '', e.tag || '');
    if (out.length < 40) {
      const like = '%' + q.replace(/[%_]/g, '') + '%';
      for (const p of db.prepare('SELECT dev, obj, name, units FROM bas_points WHERE lower(name) LIKE ? OR lower(obj) LIKE ? LIMIT 40').all(like, like)) {
        const key = (p.dev === 202001 || p.dev === 201110 ? 'rpk.' : 'pt.') + p.dev + '.' + String(p.obj).replace(/\s+/g, '_');
        if (out.length < 40 && validKey(key)) out.push({ key, label: p.name || p.obj, units: p.units || '', tag: 'Dev ' + p.dev + ' ' + p.obj });
      }
    }
    res.json({ points: out });
  });

  app.post('/api/workorders/:id/report/draft', auth, async (req, res) => {
    const w = woOr404(req, res); if (!w) return;
    try { res.json(await draft(w, cleanOpts(w, req.body))); }
    catch (e) { res.status(e.kind === 'nokey' ? 503 : 502).json({ error: e.message }); }
  });

  app.post('/api/workorders/:id/report', auth, (req, res) => {
    const w = woOr404(req, res); if (!w) return;
    const o = cleanOpts(w, req.body);
    const info = db.prepare('INSERT INTO wo_reports (wo_id, type, opts_json, created_by, created_by_id) VALUES (?,?,?,?,?)')
      .run(w.id, o.type, JSON.stringify(o), clip(req.user.name, 80), req.user.id);
    const rid = info.lastInsertRowid;
    const r = build(w.id, o, fullUser(req), { crest: origin(req) + '/crest.png', rid });
    res.json({ id: rid, html: r.html, title: `${r.T.title} · Work order #${w.id}`, charts: r.charts.filter(c => c.svg).length });
  });

  app.get('/api/workorders/:id/reports', auth, (req, res) => {
    const w = woOr404(req, res); if (!w) return;
    res.json({ reports: db.prepare('SELECT id, type, created_by, created_at, sent_to, sent_at, send_error FROM wo_reports WHERE wo_id=? ORDER BY id DESC').all(w.id) });
  });

  const reportOr404 = (req, res) => {
    if (!canMake(req)) { res.status(403).json({ error: 'Reports are for the maintenance team and managers' }); return null; }
    const r = db.prepare('SELECT * FROM wo_reports WHERE id=?').get(parseInt(req.params.rid, 10));
    if (!r) { res.status(404).json({ error: 'Report not found' }); return null; }
    try { r.opts = JSON.parse(r.opts_json); } catch (e) { r.opts = {}; }
    const w = woForReport(r.wo_id); if (!w) { res.status(404).json({ error: 'Work order not found' }); return null; }
    r.opts = Object.assign(cleanOpts(w, {}), r.opts);
    // The signature is the maker's, whoever opens it.
    r.maker = db.prepare('SELECT id, name, email, role, phone FROM users WHERE id=?').get(r.created_by_id) || { id: r.created_by_id, name: r.created_by, email: '' };
    return r;
  };

  app.get('/api/wo-reports/:rid', auth, (req, res) => {
    const r = reportOr404(req, res); if (!r) return;
    const out = build(r.wo_id, r.opts, r.maker, { crest: origin(req) + '/crest.png', rid: r.id });
    res.json({ id: r.id, wo_id: r.wo_id, type: r.type, html: out.html, title: `${out.T.title} · Work order #${r.wo_id}`, sent_to: r.sent_to, sent_at: r.sent_at });
  });

  /* PDF of a report through a short-lived link (12/30). The link carries no
     sign-in, so it is signed for one report and one person and dies after 15
     minutes; a sign-out everywhere or a role change ends it sooner. A plain
     link works where pop-ups and page-made files don't (iPhone Home Screen
     icon, the iPhone app's report window, any browser's PDF viewer). */
  app.post('/api/wo-reports/:rid/pdf-link', auth, (req, res) => {
    const r = reportOr404(req, res); if (!r) return;
    const u = db.prepare('SELECT session_no FROM users WHERE id=?').get(req.user.id) || {};
    const exp = Date.now() + PDF_TTL;
    const body = `${r.id}.${exp}.${req.user.id}.${u.session_no || 0}`;
    const token = Buffer.from(body).toString('base64url') + '.' + pdfSig(body);
    res.json({ url: `/wo-pdf/${token}/${pdfName(r.wo_id, r.id)}`, expires: exp, name: pdfName(r.wo_id, r.id) });
  });

  app.get('/wo-pdf/:token/:name', async (req, res) => {
    res.set({ 'Cache-Control': 'no-store, private', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
    const bad = msg => res.status(410).type('html').send(`<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:-apple-system,Arial,sans-serif;padding:24px;color:#1A2436"><h2 style="color:#1F3A63">Clubhouse IQ</h2><p>${escH(msg)}</p></body>`);
    const [b64, mac] = String(req.params.token).split('.');
    let body = '';
    try { body = Buffer.from(b64 || '', 'base64url').toString(); } catch (e) { body = ''; }
    const want = pdfSig(body);
    if (!body || !mac || mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return bad('This report link is not valid.');
    const [rid, exp, uid, sn] = body.split('.').map(Number);
    if (!(exp > Date.now())) return bad('This report link has expired. Go back to the report in Clubhouse IQ and tap Download or Print again.');
    const u = db.prepare('SELECT id, role, active, session_no FROM users WHERE id=?').get(uid);
    if (!u || !u.active || (u.session_no || 0) !== sn || ['staff', 'viewer'].includes(u.role)) return bad('This report link no longer works. Sign in to Clubhouse IQ and open the report again.');
    const r = db.prepare('SELECT * FROM wo_reports WHERE id=?').get(rid);
    if (!r) return bad('That report was not found.');
    let o = {}; try { o = JSON.parse(r.opts_json); } catch (e) { o = {}; }
    const w = woForReport(r.wo_id); if (!w) return bad('That work order was not found.');
    o = Object.assign(cleanOpts(w, {}), o);
    const maker = db.prepare('SELECT id, name, email, role, phone FROM users WHERE id=?').get(r.created_by_id) || { id: r.created_by_id, name: r.created_by, email: '' };
    try {
      // The phone fetches the PDF ahead of a tap and again when the link opens: a copy made in the last 90 seconds is reused.
      const hit = PDF_CACHE.get(r.id);
      let buf = hit && Date.now() - hit.at < 90000 ? hit.buf : null;
      if (!buf) {
        const P = require('./woreport-pdf');
        buf = await P.queue(() => { const out = build(r.wo_id, o, maker, { rid: r.id }); return P.toBuffer(out.model, { title: `${out.T.title} · Work order #${r.wo_id}`, author: out.sig.name, foot: out.foot }); });
        PDF_CACHE.delete(r.id); if (buf.length < 5e6) PDF_CACHE.set(r.id, { at: Date.now(), buf });
        while (PDF_CACHE.size > 3) PDF_CACHE.delete(PDF_CACHE.keys().next().value);
      }
      res.set({ 'Content-Type': 'application/pdf', 'Content-Length': buf.length, 'Content-Disposition': `inline; filename="${pdfName(r.wo_id, r.id)}"` });
      res.end(buf);
    } catch (e) {
      if (e.busy) { res.set('Retry-After', '5'); return res.status(503).type('html').send('<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:-apple-system,Arial,sans-serif;padding:24px"><p>Clubhouse IQ is making other PDFs right now. Go back and try again in a few seconds.</p></body>'); }
      console.error('[woreport] pdf', e.message);
      bad('The PDF could not be made: ' + clip(e.message, 160));
    }
  });

  app.post('/api/wo-reports/:rid/send', auth, async (req, res) => {
    const r = reportOr404(req, res); if (!r) return;
    const b = req.body || {};
    const which = b.to === 'admin' ? 'admin' : b.to === 'bruce' ? 'bruce' : b.to === 'me' ? 'me' : null;
    if (!which) return res.status(400).json({ error: 'Pick who gets it' });
    if (!mailReady()) return res.status(400).json({ error: 'Email is not set up on the server yet. Use Download or Print and attach it to an email yourself.', nosetup: true });
    // A test goes only to the person pressing the button.
    const me = fullUser(req), test = which === 'me';
    const myAddr = EMAIL_RE.test(me.email || '') ? me.email : (EMAIL_RE.test(sigFor(me).email || '') ? sigFor(me).email : '');
    if (test && !myAddr) return res.status(400).json({ error: 'Your account has no email address to send a test to' });
    const to = test ? [{ name: me.name || '', email: myAddr }] : parseAddrs(recipients()[which]).filter(Boolean);
    if (!to.length) return res.status(400).json({ error: 'No valid address saved for ' + TO_LABEL[which] });
    // Chart pictures come from the browser (email apps do not show SVG).
    const pngs = (Array.isArray(b.charts) ? b.charts : []).slice(0, 30).map(s => typeof s === 'string' && s.length < 1500000 && B64.test(s) ? s : null);
    const cids = pngs.map((p, i) => p ? `chart${i}.${r.id}@clubhouseiq` : null);
    const sig = sigFor(r.maker);
    const sigCid = sig.image ? `sig.${r.id}@clubhouseiq` : null;
    const emailOut = build(r.wo_id, r.opts, r.maker, { email: true, cids, sigCid, rid: r.id });
    const fileOut = build(r.wo_id, r.opts, r.maker, { crest: origin(req) + '/crest.png', rid: r.id });
    const attachments = [];
    pngs.forEach((p, i) => { if (p) attachments.push({ filename: `trend-${i + 1}.png`, content: Buffer.from(p, 'base64'), cid: cids[i], contentDisposition: 'inline' }); });
    if (sigCid) attachments.push({ filename: 'signature.png', content: Buffer.from(sig.image, 'base64'), cid: sigCid, contentDisposition: 'inline' });
    const fname = `WO-${r.wo_id}-${emailOut.T.title.replace(/[^A-Za-z]+/g, '-').replace(/-+$/, '')}-${new Date().toISOString().slice(0, 10)}.html`;
    attachments.push({ filename: fname, content: fileOut.html, contentType: 'text/html; charset=utf-8' });
    if (r.opts.include_photos) {
      for (const p of db.prepare('SELECT id, kind, data FROM wo_photos WHERE wo_id=? ORDER BY id LIMIT 6').all(r.wo_id))
        attachments.push({ filename: `WO-${r.wo_id}-photo-${p.id}-${p.kind}.jpg`, content: Buffer.from(p.data, 'base64'), contentType: 'image/jpeg' });
    }
    const subject = `${test ? 'TEST: ' : ''}${emailOut.T.title}: WO #${r.wo_id} ${clip(emailOut.w.title, 90)}`;
    const maker = r.maker || {};
    const reply = EMAIL_RE.test(maker.email || '') ? maker.email : (EMAIL_RE.test(sig.email || '') ? sig.email : null);
    const text = `${emailOut.T.title} for work order #${r.wo_id}: ${emailOut.w.title}\n\n${r.opts.summary || ''}\n\n${r.opts.ask ? TYPES[r.opts.type].ask + ': ' + r.opts.ask + '\n\n' : ''}The full report with trend charts is attached (${fname}).\n\n${sig.name}${sig.title ? '\n' + sig.title : ''}\n${clubName()}`;
    try {
      // From the club mailbox (Microsoft 365) the copy is in Sent Items, so no cc to yourself.
      const ccMe = !test && !graphReady() && reply && !to.some(a => a.email.toLowerCase() === reply.toLowerCase());
      const sent = await deliver({
        from: process.env.MAIL_FROM || `${sig.name || 'Clubhouse IQ'} via Clubhouse IQ <${process.env.SMTP_USER}>`,
        to, cc: ccMe ? [{ email: reply }] : [], replyTo: reply, subject, html: emailOut.html, text, attachments
      });
      const sentTo = addrText(to);
      if (!test) {
        db.prepare('UPDATE wo_reports SET sent_to=?, sent_at=?, send_error=NULL WHERE id=?').run(clip((r.sent_to ? r.sent_to + '; ' : '') + sentTo, 600), iso(), r.id);
        db.prepare(`INSERT INTO wo_notes (wo_id, kind, body, by) VALUES (?, 'status', ?, ?)`).run(r.wo_id, `Emailed report #${r.id} to ${to.map(a => a.name || a.email).join(' and ')}.`, req.user.name || '');
      }
      logSend(r.id, sentTo, subject, true);
      res.json({ ok: true, test, sent_to: sentTo, cc: ccMe ? reply : null, via: sent.via, from: sent.from, left_out: sent.dropped });
    } catch (e) {
      if (!test) db.prepare('UPDATE wo_reports SET send_error=? WHERE id=?').run(clip(e.message, 300), r.id);
      logSend(r.id, addrText(to), subject, false, e.message);
      res.status(502).json({ error: 'The email did not go out. ' + mailError(e) });
    }
  });

  app.get('/api/me/report-signature', auth, (req, res) => {
    const s = sigFor(fullUser(req));
    res.json(s);
  });
  app.put('/api/me/report-signature', auth, (req, res) => {
    if (!canMake(req)) return res.status(403).json({ error: 'Not available' });
    const b = req.body || {};
    const cur = sigFor(fullUser(req));
    let image = cur.image;
    if (b.image === null || b.image === '') image = '';
    else if (typeof b.image === 'string') { if (b.image.length > 300000 || !B64.test(b.image)) return res.status(400).json({ error: 'That signature could not be saved' }); image = b.image; }
    const s = { name: clip(b.name, 80) || cur.name, title: clip(b.title, 100), phone: clip(b.phone, 40), email: clip(b.email, 120), image, saved: true };
    setSetting('report_sig:' + req.user.id, JSON.stringify(s));
    res.json(Object.assign({}, s, { has_image: !!s.image, image: undefined }));
  });

  app.put('/api/wo-report/recipients', auth, (req, res) => {
    if (!isMgr(req)) return res.status(403).json({ error: 'Only a manager can change who reports go to' });
    const b = req.body || {}, out = {};
    for (const k of ['bruce', 'admin']) {
      if (b[k] == null) continue;
      const list = parseAddrs(b[k]);
      if (!list.length || list.some(x => !x)) return res.status(400).json({ error: `Check the addresses for ${TO_LABEL[k]}` });
      setSetting('report_to_' + k, addrText(list)); out[k] = addrText(list);
    }
    res.json(Object.assign(recipients(), out));
  });
}

module.exports = { mount, build, relevant, suggestions, cleanOpts, defaultWindow, recipients, TYPES };
