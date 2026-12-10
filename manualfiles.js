/**
 * Manual PDFs uploaded to equipment, read by the AI during diagnosis.
 *
 * A tech or manager uploads the PDF on the equipment record. It is saved
 * under DATA_DIR/manuals and tagged with the unit's manufacturer and model,
 * so one upload serves every unit of the same model (24 identical fan coils
 * need one manual). On a diagnosis the app attaches up to two matching PDFs
 * (MANUAL_AI_MB, 15 MB together) to the AI request and asks for the page
 * each step came from. The result shows "Manual, page 14" links that open
 * the PDF at that page.
 *
 * PDF links carry a signed token good for 12 hours, because a browser tab
 * opening a PDF cannot send the app's sign-in header.
 *
 * Env: MANUAL_MAX_MB (upload size, default 30), MANUAL_AI_MB (default 15),
 * MANUAL_AI_OFF=true stops attaching PDFs to diagnoses.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { db, getOrCreateUnit, unitFull } = require('./db');

const DIR = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'manuals');
try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { /* made on first upload */ }

db.exec(`
CREATE TABLE IF NOT EXISTS manual_files (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id      INTEGER,
  manufacturer TEXT DEFAULT '',
  model        TEXT DEFAULT '',
  title        TEXT NOT NULL,
  file         TEXT NOT NULL,
  bytes        INTEGER DEFAULT 0,
  added_by     TEXT DEFAULT '',
  added_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const canEdit = u => !['staff', 'viewer'].includes(u.role);
const MAX_MB = () => Math.max(1, parseFloat(process.env.MANUAL_MAX_MB || '30'));
const AI_MB = () => Math.max(1, parseFloat(process.env.MANUAL_AI_MB || '15'));
const secret = () => process.env.JWT_SECRET || 'dev';
const sign = s => crypto.createHmac('sha256', secret()).update(s).digest('base64url').slice(0, 32);

// The unit's manufacturer and model, from the unit or its equipment list.
function makeModel(unit) {
  if (!unit) return { manufacturer: '', model: '' };
  const eq = (unit.equipment || []).find(e => e.model) || {};
  return { manufacturer: clip(unit.manufacturer || eq.manufacturer, 80), model: clip(eq.model || unit.model, 80) };
}

function link(f) {
  const e = Date.now() + 12 * 3600e3;
  const name = encodeURIComponent(f.title.replace(/[^\w .-]/g, '').slice(0, 60) || 'manual') + '.pdf';
  return `/manual-files/${f.id}/${name}?e=${e}&t=${sign('mf:' + f.id + ':' + e)}`;
}

// Files for this unit: its own, then other units of the same model.
function forUnit(unit) {
  if (!unit) return [];
  const { manufacturer, model } = makeModel(unit);
  const all = db.prepare('SELECT * FROM manual_files ORDER BY id DESC').all();
  const m = norm(model);
  const own = all.filter(f => f.unit_id === unit.id);
  const same = m.length >= 3 ? all.filter(f => f.unit_id !== unit.id && norm(f.model) === m && (!manufacturer || !f.manufacturer || norm(f.manufacturer) === norm(manufacturer))) : [];
  return own.map(f => Object.assign({ shared: false }, f)).concat(same.map(f => Object.assign({ shared: true }, f)));
}
const shape = f => ({ id: f.id, title: f.title, manufacturer: f.manufacturer, model: f.model, bytes: f.bytes, added_by: f.added_by, added_at: f.added_at, shared: !!f.shared, url: link(f) });

// For the AI: up to two PDFs within the size budget, as base64.
function aiFiles(unit) {
  if (String(process.env.MANUAL_AI_OFF || '').toLowerCase() === 'true') return [];
  const budget = AI_MB() * 1048576;
  let used = 0;
  const out = [];
  for (const f of forUnit(unit)) {
    if (out.length >= 2 || used + f.bytes > budget) continue;
    try {
      const data = fs.readFileSync(path.join(DIR, f.file)).toString('base64');
      used += f.bytes;
      out.push({ id: f.id, title: f.title, mime: 'application/pdf', data, name: f.title, url: link(f) });
    } catch (e) { /* file missing on disk */ }
  }
  return out;
}

function promptBlock(files) {
  if (!files.length) return '';
  return '\nMANUAL PDFS ATTACHED TO THIS REQUEST (read them; they are the manufacturer\'s own instructions for this model):\n' +
    files.map((f, i) => `[${i + 1}] ${f.title}`).join('\n') +
    '\nWhen a cause, check, fault code meaning or safety step comes from one of these PDFs, add it to manual_refs with the manual number, the PDF page number (the page count from the first page of the file, not the printed page label), and a short plain summary of what that page says. Only cite pages you actually read.\n';
}

// Clean up the AI's citations and turn them into links.
function refs(parsed, files) {
  const list = Array.isArray(parsed.manual_refs) ? parsed.manual_refs : [];
  return list.map(r => {
    const f = files[(parseInt(r.manual, 10) || 1) - 1];
    const page = parseInt(r.page, 10);
    if (!f || !(page > 0) || page > 5000) return null;
    return { manual: f.title, page, says: clip(r.says, 300), url: f.url + '#page=' + page };
  }).filter(Boolean).slice(0, 8);
}

function mount(app, auth) {
  app.get('/api/unit/:apt/manual-files', auth, (req, res) => {
    const row = db.prepare('SELECT id FROM units WHERE property_id=1 AND apt=?').get(String(req.params.apt).trim().toUpperCase());
    if (!row) return res.json({ files: [], max_mb: MAX_MB() });
    const unit = unitFull(row.id);
    res.json({ files: forUnit(unit).map(shape), model: makeModel(unit), max_mb: MAX_MB() });
  });
  app.post('/api/unit/:apt/manual-files', auth, express.raw({ type: 'application/pdf', limit: MAX_MB() + 'mb' }), (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Your role can view manuals but not add them' });
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 100) return res.status(400).json({ error: 'No PDF came through. Pick the file again.' });
    if (buf.slice(0, 5).toString('latin1') !== '%PDF-') return res.status(400).json({ error: 'That file is not a PDF' });
    const unit = unitFull(getOrCreateUnit(req.params.apt).id);
    const mm = makeModel(unit);
    const title = clip(req.query.title, 140) || 'Manual';
    const file = crypto.randomBytes(12).toString('hex') + '.pdf';
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, file), buf);
    db.prepare('INSERT INTO manual_files (unit_id, manufacturer, model, title, file, bytes, added_by) VALUES (?,?,?,?,?,?,?)')
      .run(unit.id, mm.manufacturer, mm.model, title, file, buf.length, req.user.name || '');
    res.json({ files: forUnit(unit).map(shape), model: mm });
  });
  app.delete('/api/manual-files/:id', auth, (req, res) => {
    const f = db.prepare('SELECT * FROM manual_files WHERE id=?').get(req.params.id);
    if (!f) return res.status(404).json({ error: 'Not found' });
    if (!['admin', 'manager'].includes(req.user.role) && f.added_by !== req.user.name) return res.status(403).json({ error: 'Only a manager or the person who added it can remove a manual' });
    db.prepare('DELETE FROM manual_files WHERE id=?').run(f.id);
    try { fs.unlinkSync(path.join(DIR, f.file)); } catch (e) { /* already gone */ }
    res.json({ ok: true });
  });
  // The PDF itself, by signed link.
  app.get('/manual-files/:id/:name', (req, res) => {
    const id = parseInt(req.params.id, 10), e = parseInt(req.query.e, 10), t = String(req.query.t || '');
    const good = sign('mf:' + id + ':' + e);
    if (!(e > Date.now()) || t.length !== good.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(good)))
      return res.status(403).send('This manual link has run out. Open the manual again from the equipment record.');
    const f = db.prepare('SELECT * FROM manual_files WHERE id=?').get(id);
    if (!f) return res.status(404).send('Manual not found');
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=3600', 'X-Robots-Tag': 'noindex' });
    res.sendFile(path.join(DIR, f.file));
  });
}

module.exports = { mount, forUnit, aiFiles, promptBlock, refs, makeModel };
