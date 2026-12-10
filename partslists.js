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

const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const HEAD = ['Date', 'Equipment', 'Building', 'Problem', 'Likely cause', 'Part', 'Spec / size to match', 'Qty', 'For', 'How sure', 'Grainger search', 'Status'];

function graingerUrl(p) {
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

function rowsFor(list) {
  return list.parts.map(p => [list.created_at.slice(0, 10), list.apt, list.building, list.report, list.top_cause,
    p.part, p.spec, p.qty, p.for, p.certainty, p.grainger, 'To check']);
}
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
async function sendToSheet(lists) {
  const cfg = saConfig();
  if (!cfg) throw Object.assign(new Error('The Google parts sheet is not set up on the server yet'), { kind: 'nosetup' });
  const tab = a1Tab(cfg.tab);
  const first = await sheetsCall(cfg, '/values/' + encodeURIComponent(tab + '!A1:A1'));
  const values = [];
  if (!first.values || !first.values.length) values.push(HEAD);
  lists.forEach(l => rowsFor(l).forEach(r => {
    const link = r[10];
    r[10] = `=HYPERLINK("${link.replace(/"/g, '""')}","Search Grainger")`;
    // Text cells: stop Sheets from reading user text as a formula.
    for (const i of [1, 2, 3, 4, 5, 6, 8, 9]) if (/^[=+\-@]/.test(String(r[i]))) r[i] = "'" + r[i];
    values.push(r);
  }));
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
  app.post('/api/dx-parts/:id/sheet', auth, async (req, res) => {
    if (['staff', 'viewer'].includes(req.user.role)) return res.status(403).json({ error: 'Your role can view parts lists but not send them' });
    const l = get(parseInt(req.params.id, 10));
    if (!l) return res.status(404).json({ error: 'Parts list not found' });
    try { res.json(await sendToSheet([l])); }
    catch (e) { res.status(e.kind === 'nosetup' ? 400 : 502).json({ error: e.message }); }
  });
}

module.exports = { mount, save, get, recent, normalize, csv, graingerUrl, rowsFor, sendToSheet, saConfig, HEAD };
