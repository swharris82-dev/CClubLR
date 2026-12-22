/**
 * Parts lists from AI diagnoses.
 *
 * Every diagnosis that names parts is saved here with the equipment, the
 * complaint and the likely cause. From the diagnosis screen or the Parts tab
 * a tech can:
 *   - open a Grainger search for each part (links only; nothing is ordered),
 *   - copy the list and paste it straight into Google Sheets,
 *   - download it as a CSV,
 *   - send it to the club's parts sheet in Google Sheets, once that is set up.
 *
 * Google Sheets setup (off until all three are set in Render):
 *   GOOGLE_SA_JSON   the whole JSON key file of a Google Cloud service account
 *   PARTS_SHEET_ID   the long id in the sheet's link (/spreadsheets/d/<id>/edit)
 *   PARTS_SHEET_TAB  the tab name (default "Parts")
 * Share the sheet with the service account's email as an Editor.
 *
 * Running parts sheet: each part carries a status (Needed, Ordered, Received,
 * Not needed), the work order number, the account to charge (PARTS_ACCOUNT
 * is the default) and who it was ordered from. Changing any of them updates
 * that part's row in the sheet in place, found by the Row key column, so the
 * sheet stays one running list instead of growing a new row per change.
 *
 * Mounted from server.js:  require('./partslists').mount(app, auth)
 */
const jwt = require('jsonwebtoken');
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS dx_parts_lists (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id      INTEGER,
  apt          TEXT DEFAULT '',
  building     TEXT DEFAULT '',
  report       TEXT DEFAULT '',
  top_cause    TEXT DEFAULT '',
  priority     TEXT DEFAULT '',
  parts_json   TEXT NOT NULL DEFAULT '[]',
  created_by   TEXT DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  sheet_sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_dxp_created ON dx_parts_lists(created_at);
`);
{
  const have = db.prepare('PRAGMA table_info(dx_parts_lists)').all().map(c => c.name);
  if (!have.includes('wo_id')) db.exec('ALTER TABLE dx_parts_lists ADD COLUMN wo_id INTEGER');
}

const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const HEAD = ['Date', 'Equipment', 'Building', 'Problem', 'Likely cause', 'Part', 'Spec / size to match', 'Qty', 'For', 'How sure', 'Grainger search', 'Status', 'Work order', 'Account', 'Ordered from / PO', 'Row key', 'Grainger item #', 'Mfr part #'];
const STATUS = { '': 'To check', needed: 'Needed', ordered: 'Ordered', received: 'Received', skip: 'Not needed' };
const defAccount = () => clip(process.env.PARTS_ACCOUNT, 60);

const partNo = (s, n) => clip(s, n).replace(/[^A-Za-z0-9\-./ ]/g, '').trim();
function graingerUrl(p) {
  // A known Grainger item number or manufacturer part number finds the exact
  // part; otherwise search by name and spec.
  if (p.grainger_item) return 'https://www.grainger.com/search?searchQuery=' + encodeURIComponent(p.grainger_item);
  if (p.mfr_part) return 'https://www.grainger.com/search?searchQuery=' + encodeURIComponent(p.mfr_part);
  // Add the spec only when it reads like a size or rating (has a number and is short), so the search stays useful.
  const spec = p.spec && /\d/.test(p.spec) && p.spec.length <= 40 ? p.spec : '';
  const q = clip([p.part, spec].filter(Boolean).join(' '), 120);
  return 'https://www.grainger.com/search?searchQuery=' + encodeURIComponent(q);
}

// Takes the AI's parts (or the older truck_list strings) and returns a clean list.
function normalize(t) {
  const raw = Array.isArray(t && t.parts) && t.parts.length ? t.parts
    : (Array.isArray(t && t.truck_list) ? t.truck_list.map(x => ({ part: x })) : []);
  return raw.slice(0, 40).map(p => typeof p === 'string' ? { part: p } : p).filter(p => p && p.part).map(p => {
    const o = {
      part: clip(p.part, 120), spec: clip(p.spec, 160), qty: Math.max(1, Math.min(999, parseInt(p.qty, 10) || 1)),
      for: clip(p.for, 120), certainty: /^(likely|maybe|tool|stock)$/i.test(p.certainty || '') ? String(p.certainty).toLowerCase() : ''
    };
    const mp = partNo(p.mfr_part, 40);
    if (mp && /\d/.test(mp)) { o.mfr_part = mp; o.mfr_part_source = clip(p.mfr_part_source, 80); }
    o.grainger = graingerUrl(o);
    return o;
  });
}

function save(unit, report, t, user) {
  const parts = normalize(t);
  if (!parts.length) return null;
  const top = (t.causes || [])[0];
  const info = db.prepare(`INSERT INTO dx_parts_lists (unit_id, apt, building, report, top_cause, priority, parts_json, created_by)
    VALUES (?,?,?,?,?,?,?,?)`).run(unit ? unit.id : null, unit ? unit.apt : '', unit ? (unit.building || '') : '',
    clip(report, 500), top ? clip(top.cause + (top.odds ? ' (' + top.odds + ')' : ''), 200) : '', clip(t.priority, 20), JSON.stringify(parts), user ? user.name || '' : '');
  return info.lastInsertRowid;
}

function get(id) {
  const r = db.prepare('SELECT * FROM dx_parts_lists WHERE id=?').get(id);
  if (!r) return null;
  try { r.parts = JSON.parse(r.parts_json || '[]'); } catch (e) { r.parts = []; }
  delete r.parts_json;
  return r;
}
function recent(days, limit) {
  return db.prepare(`SELECT id FROM dx_parts_lists WHERE date(created_at) >= date('now', ?) ORDER BY id DESC LIMIT ?`)
    .all(`-${Math.max(1, Math.min(365, days || 30))} days`, Math.max(1, Math.min(500, limit || 50))).map(r => get(r.id));
}

function rowFor(list, p, i) {
  const wo = p.wo_id || list.wo_id;
  return [list.created_at.slice(0, 10), list.apt, list.building, list.report, list.top_cause,
    p.part, p.spec, p.qty, p.for, p.certainty, p.grainger, STATUS[p.status || ''] || 'To check',
    wo ? '#' + wo : '', p.account || defAccount(), p.vendor || '', list.id + '-' + i, p.grainger_item || '', p.mfr_part || ''];
}
function rowsFor(list) { return list.parts.map((p, i) => rowFor(list, p, i)); }
function csvCell(v) {
  let s = String(v == null ? '' : v);
  if (/^[=+\-@]/.test(s)) s = "'" + s;           // keep spreadsheet apps from running it as a formula
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csv(lists) {
  const lines = [HEAD.map(csvCell).join(',')];
  lists.forEach(l => rowsFor(l).forEach(r => lines.push(r.map(csvCell).join(','))));
  return lines.join('\r\n') + '\r\n';
}

/* ---------- Google Sheets (service account) ---------- */
function saConfig() {
  const raw = process.env.GOOGLE_SA_JSON || '';
  if (!raw || !process.env.PARTS_SHEET_ID) return null;
  try {
    const j = JSON.parse(raw);
    if (!j.client_email || !j.private_key) return null;
    return { email: j.client_email, key: j.private_key.replace(/\\n/g, '\n'), sheet: process.env.PARTS_SHEET_ID, tab: process.env.PARTS_SHEET_TAB || 'Parts' };
  } catch (e) { return null; }
}
let token = null;
async function accessToken(cfg) {
  if (token && token.exp > Date.now() + 60000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign({ iss: cfg.email, scope: 'https://www.googleapis.com/auth/spreadsheets', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 },
    cfg.key, { algorithm: 'RS256' });
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('Google sign-in for the parts sheet failed: ' + (j.error_description || j.error || r.status));
  token = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return token.value;
}
function a1Tab(tab) { return "'" + String(tab).replace(/'/g, "''") + "'"; }
async function sheetsCall(cfg, path, opt) {
  const t = await accessToken(cfg);
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(cfg.sheet) + path,
    Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, (opt || {}).headers || {}) }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = (j.error && j.error.message) || ('HTTP ' + r.status);
    if (r.status === 403) throw new Error('Google says the app cannot edit that sheet. Share it with ' + cfg.email + ' as an Editor. (' + m + ')');
    if (r.status === 400 && /Unable to parse range/i.test(m)) throw new Error(`The sheet has no tab named "${cfg.tab}". Add the tab or set PARTS_SHEET_TAB.`);
    throw new Error('Google Sheets: ' + m);
  }
  return j;
}
function sheetRow(r) {
  r = r.slice();
  const link = r[10];
  r[10] = `=HYPERLINK("${String(link).replace(/"/g, '""')}","Search Grainger")`;
  // Text cells: stop Sheets from reading user text as a formula.
  for (const i of [1, 2, 3, 4, 5, 6, 8, 9, 12, 13, 14, 16, 17]) if (/^[=+\-@]/.test(String(r[i]))) r[i] = "'" + r[i];
  return r;
}
// Rewrite one list's rows where they already are in the sheet (by Row key);
// rows not found are added at the bottom.
// Sheets started before the part-number columns get their two new headers.
async function headerFix(cfg, tab) {
  const h = await sheetsCall(cfg, '/values/' + encodeURIComponent(tab + '!Q1:R1'));
  if (h.values && h.values[0] && h.values[0][0]) return;
  const a = await sheetsCall(cfg, '/values/' + encodeURIComponent(tab + '!A1:A1'));
  if (!a.values || !a.values.length || a.values[0][0] !== HEAD[0]) return;   // no header row of ours
  await sheetsCall(cfg, '/values/' + encodeURIComponent(tab + '!Q1:R1') + '?valueInputOption=RAW', { method: 'PUT', body: JSON.stringify({ values: [HEAD.slice(16)] }) });
}
async function updateSheet(list) {
  const cfg = saConfig();
  if (!cfg || !list.sheet_sent_at) return { skipped: true };
  const tab = a1Tab(cfg.tab);
  const keys = await sheetsCall(cfg, '/values/' + encodeURIComponent(tab + '!P1:P'));
  const at = {};
  (keys.values || []).forEach((v, i) => { if (v && v[0]) at[v[0]] = i + 1; });
  const data = [], missing = [];
  await headerFix(cfg, tab);
  rowsFor(list).forEach(r => { const n = at[r[15]]; if (n) data.push({ range: `${tab}!A${n}:R${n}`, values: [sheetRow(r)] }); else missing.push(sheetRow(r)); });
  if (data.length) await sheetsCall(cfg, '/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }) });
  if (missing.length) await sheetsCall(cfg, '/values/' + encodeURIComponent(tab + '!A1') + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS', { method: 'POST', body: JSON.stringify({ values: missing }) });
  return { updated: data.length, added: missing.length };
}
function openParts(days) {
  const out = [];
  for (const l of recent(days || 120, 500)) l.parts.forEach((p, i) => {
    if (p.status === 'received' || p.status === 'skip') return;
    out.push(Object.assign({ list_id: l.id, index: i, apt: l.apt, building: l.building, created_at: l.created_at, wo_id: p.wo_id || l.wo_id || null }, p));
  });
  return out;
}

async function sendToSheet(lists) {
  const cfg = saConfig();
  if (!cfg) throw Object.assign(new Error('The Google parts sheet is not set up on the server yet'), { kind: 'nosetup' });
  const tab = a1Tab(cfg.tab);
  const first = await sheetsCall(cfg, '/values/' + encodeURIComponent(tab + '!A1:A1'));
  const values = [];
  if (!first.values || !first.values.length) values.push(HEAD); else await headerFix(cfg, tab);
  lists.forEach(l => rowsFor(l).forEach(r => values.push(sheetRow(r))));
  const out = await sheetsCall(cfg, '/values/' + encodeURIComponent(tab + '!A1') + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
    { method: 'POST', body: JSON.stringify({ values }) });
  const mark = db.prepare(`UPDATE dx_parts_lists SET sheet_sent_at=datetime('now') WHERE id=?`);
  lists.forEach(l => mark.run(l.id));
  return { rows: values.length, range: (out.updates || {}).updatedRange || '', url: `https://docs.google.com/spreadsheets/d/${cfg.sheet}/edit` };
}

const canSee = u => u && u.role !== 'staff';

function mount(app, auth) {
  app.get('/api/dx-parts/status', auth, (req, res) => {
    const cfg = saConfig();
    res.json({ sheet: !!cfg, service_email: cfg ? cfg.email : null, tab: cfg ? cfg.tab : null,
      sheet_url: cfg ? `https://docs.google.com/spreadsheets/d/${cfg.sheet}/edit` : null,
      half_set: !cfg && !!(process.env.GOOGLE_SA_JSON || process.env.PARTS_SHEET_ID) });
  });
  app.get('/api/dx-parts', auth, (req, res) => {
    if (!canSee(req.user)) return res.status(403).json({ error: 'Not available for department staff' });
    res.json({ lists: recent(parseInt(req.query.days, 10) || 30, 60) });
  });
  // CSV of one list, or every list from the last N days.
  app.get('/api/dx-parts.csv', auth, (req, res) => {
    if (!canSee(req.user)) return res.status(403).json({ error: 'Not available for department staff' });
    const lists = req.query.id ? [get(parseInt(req.query.id, 10))].filter(Boolean) : recent(parseInt(req.query.days, 10) || 30, 500);
    const name = req.query.id ? `parts-list-${parseInt(req.query.id, 10)}.csv` : `diagnosis-parts-${new Date().toISOString().slice(0, 10)}.csv`;
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${name}"`);
    res.send('﻿' + csv(lists));
  });
  // The running list: every part not yet received, newest first.
  app.get('/api/dx-parts/open', auth, (req, res) => {
    if (!canSee(req.user)) return res.status(403).json({ error: 'Not available for department staff' });
    res.json({ parts: openParts(parseInt(req.query.days, 10) || 120), statuses: STATUS, account: defAccount() });
  });
  // Change one part (status, work order, account, vendor) or, with index
  // "all", the work order for the whole list.
  app.put('/api/dx-parts/:id/parts/:i', auth, async (req, res) => {
    if (['staff', 'viewer'].includes(req.user.role)) return res.status(403).json({ error: 'Your role can view parts lists but not change them' });
    const id = parseInt(req.params.id, 10);
    const l = get(id);
    if (!l) return res.status(404).json({ error: 'Parts list not found' });
    const b = req.body || {};
    const wo = b.wo_id === '' || b.wo_id === null ? null : parseInt(b.wo_id, 10);
    if (req.params.i === 'all') {
      if (b.wo_id !== undefined) db.prepare('UPDATE dx_parts_lists SET wo_id=? WHERE id=?').run(wo > 0 ? wo : null, id);
    } else {
      const i = parseInt(req.params.i, 10);
      const p = l.parts[i];
      if (!p) return res.status(404).json({ error: 'Part not found' });
      if (b.status !== undefined) { if (!(b.status in STATUS)) return res.status(400).json({ error: 'Unknown status' }); p.status = b.status; }
      if (b.wo_id !== undefined) p.wo_id = wo > 0 ? wo : null;
      if (b.account !== undefined) p.account = clip(b.account, 60);
      if (b.vendor !== undefined) p.vendor = clip(b.vendor, 80);
      if (b.grainger_item !== undefined) p.grainger_item = partNo(b.grainger_item, 20).replace(/[\s./]/g, '');
      if (b.mfr_part !== undefined) { p.mfr_part = partNo(b.mfr_part, 40); p.mfr_part_source = p.mfr_part ? 'Entered by ' + (req.user.name || 'staff') : ''; }
      if (b.grainger_item !== undefined || b.mfr_part !== undefined) p.grainger = graingerUrl(p);
      p.updated_by = req.user.name || ''; p.updated_at = new Date().toISOString();
      db.prepare('UPDATE dx_parts_lists SET parts_json=? WHERE id=?').run(JSON.stringify(l.parts), id);
    }
    const n = get(id);
    let sheet = null;
    try { sheet = await updateSheet(n); } catch (e) { sheet = { error: e.message }; }
    res.json({ list: n, sheet });
  });
  app.post('/api/dx-parts/:id/sheet', auth, async (req, res) => {
    if (['staff', 'viewer'].includes(req.user.role)) return res.status(403).json({ error: 'Your role can view parts lists but not send them' });
    const l = get(parseInt(req.params.id, 10));
    if (!l) return res.status(404).json({ error: 'Parts list not found' });
    try {
      if (l.sheet_sent_at) { const u = await updateSheet(l); const cfg = saConfig(); return res.json({ rows: u.updated + u.added, updated: u.updated, added: u.added, url: cfg ? `https://docs.google.com/spreadsheets/d/${cfg.sheet}/edit` : null }); }
      res.json(await sendToSheet([l]));
    }
    catch (e) { res.status(e.kind === 'nosetup' ? 400 : 502).json({ error: e.message }); }
  });
}

module.exports = { mount, save, get, recent, normalize, csv, graingerUrl, rowsFor, sendToSheet, updateSheet, openParts, saConfig, HEAD, STATUS };
