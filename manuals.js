/**
 * Equipment manuals.
 *
 *  - LIBRARY: the literature page on each manufacturer's own site, plus a few
 *    specific manuals for equipment the club runs (York YK chiller, Taco 1600
 *    series in-line pumps, Heatcraft unit coolers). These are only links; the
 *    app never copies the PDFs.
 *  - Saved manuals: a tech pastes the link to the exact manual for a unit once
 *    (from the maker's site) and it shows on that equipment from then on.
 *  - The diagnosis gets the list of manuals on file so it can say which one
 *    and which section to open (troubleshooting chart, fault code table).
 *
 * Mounted from server.js:  require('./manuals').mount(app, auth)
 */
const { db, getOrCreateUnit } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS unit_manuals (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id     INTEGER NOT NULL,
  title       TEXT NOT NULL,
  url         TEXT NOT NULL,
  note        TEXT DEFAULT '',
  added_by    TEXT DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(unit_id) REFERENCES units(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_um_unit ON unit_manuals(unit_id);
`);

// brand: matched against the unit's manufacturer and each registry line.
// docs: { title, url, model?: regex on model, component?: regex on component or type }
const LIBRARY = [
  { brand: /york|johnson controls/i, name: 'York (Johnson Controls)', docs: [
    { title: 'York YK chiller operation and maintenance manuals', url: 'https://docs.johnsoncontrols.com/chillers/r/YORK/en-US/YK-Mod-H-Centrifugal-Chiller-Documentation-Index/Operation-and-maintenance-manuals-for-the-YK-Mod-H-chiller', model: /\byk\b|yk/i, component: /chiller/i },
    { title: 'York YK chiller service manuals', url: 'https://docs.johnsoncontrols.com/chillers/r/YORK/en-US/YK-Mod-H-Centrifugal-Chiller-Documentation-Index/Service-manuals-for-the-YK-Mod-H-chiller', model: /\byk\b|yk/i, component: /chiller/i }
  ], note: 'The index is for YK Mod H. Older styles (E, F, G) are on the same Johnson Controls docs site; match the style letter on the nameplate.' },
  { brand: /lochinvar/i, name: 'Lochinvar', page: 'https://www.lochinvar.com/en_US/resources/product-literature' },
  { brand: /raypak/i, name: 'Raypak', page: 'https://www.raypak.com/technical-resources/documents/current-documents/boiler-and-water-heater-documents/',
    docs: [{ title: 'Raypak boiler and water heater document archive (older models)', url: 'https://www.raypak.com/technical-resources/documents/old-documents/boiler-water-heater-document-archive/' }] },
  { brand: /\bbac\b|baltimore aircoil/i, name: 'BAC (Baltimore Aircoil)', page: 'https://baltimoreaircoil.com/resources?categories=operation-and-maintenance-manuals',
    docs: [{ title: 'BAC parts and maintenance guide', url: 'https://baltimoreaircoil.com/key-resources/brochures/bac-parts-maintenance-guide' }] },
  { brand: /climatemaster/i, name: 'ClimateMaster', page: 'https://www.climatemaster.com/commercial/resources/discontinued-literature', pageTitle: 'ClimateMaster manuals for older and discontinued units' },
  { brand: /bell\s*&?\s*(and\s*)?gossett|\bb&g\b/i, name: 'Bell & Gossett', docs: [
    { title: 'Bell & Gossett Series 80 in-line pump instruction manual', url: 'https://www.xylem.com/siteassets/brand/bell-amp-gossett/resources/manual/series-80-in-line-mounted-centrifugal-pump-p81629g.pdf', model: /\b80\b|series\s*80|80-sc/i },
    { title: 'Bell & Gossett Series 80-SC installation, operation and maintenance', url: 'https://www.xylem.com/siteassets/brand/bell-amp-gossett/resources/manual/p71396c1.pdf', model: /80-?sc/i },
    { title: 'Bell & Gossett Series 60 instruction manual', url: 'https://www.xylem.com/siteassets/brand/bell-amp-gossett/resources/manual/p82893e.pdf', model: /\b60\b|series\s*60/i },
    { title: 'Bell & Gossett Series e3-4 / e3-6 IOM', url: 'https://www.xylem.com/siteassets/brand/bell-amp-gossett/resources/manual/671075217en_a_08_2020_sizea4.pdf', model: /e3-?[46]/i },
    { title: 'Bell & Gossett Circuit Setter balance valves 4 to 12 inch', url: 'https://www.xylem.com/siteassets/brand/bell-amp-gossett/resources/manual/g10047e.pdf', model: /circuit\s*setter/i, component: /valve/i }
  ] },
  { brand: /taco/i, name: 'Taco', page: 'https://www.tacocomfort.com/support/tech-support/', pageTitle: 'Taco tech support and literature',
    docs: [{ title: 'Taco 1600 Series in-line pump data', url: 'https://www.tacocomfort.com/documents/FileLibrary/1600Series_8PG_300-1.1_062920.pdf', model: /\b16\d\d\b/ }] },
  { brand: /grundfos/i, name: 'Grundfos', page: 'https://www.grundfos.com/us/support/how-to-guides/how-to-find-installation-and-operation-manuals-online', pageTitle: 'Grundfos: find the installation and operating manual by model' },
  { brand: /heatcraft/i, name: 'Heatcraft', page: 'https://www.heatcraftrpd.com/resources/literature/',
    docs: [{ title: 'Heatcraft unit cooler installation and operation manual', url: 'https://assets.heatcraftrpd.com/literature/installation-and-operation-manual/unit-coolers/current/H-IM-UC-HFC.pdf', component: /cooler|evap|walk/i }] },
  { brand: /pentair|sta-?rite/i, name: 'Pentair', page: 'https://www.pentair.com/en-us/pool-spa/education-support/download-center.html' },
  { brand: /trane|american standard/i, name: 'Trane', page: 'https://support.trane.com/hc/en-us/articles/17078326601229-Trane-Public-E-Library-CHVAC-IOMs-Install-Guides-for-General-Public', pageTitle: 'Trane public library of commercial IOMs' },
  { brand: /carrier|bryant/i, name: 'Carrier', page: 'https://www.carrier.com/commercial/en/us/literature/' },
  { brand: /baldor|\babb\b/i, name: 'Baldor / ABB', page: 'https://www.baldor.com/resources-and-support/download-center' },
  { brand: /greenheck/i, name: 'Greenheck', page: 'https://www.greenheck.com/resources/resource-library', pageTitle: 'Greenheck resource library (IOM manuals by model)',
    docs: [{ title: 'Greenheck installation and maintenance manuals, by product', url: 'https://www.greenheck.com/shop/parts/labels-and-literature/installation-and-maintenance-manuals' }] },
  { brand: /\biec\b|international environmental/i, name: 'IEC (International Environmental)', page: 'https://iec-okc.com/resources', pageTitle: 'IEC fan coil literature and IOMs' },
  { brand: /mitsubishi/i, name: 'Mitsubishi Electric', page: 'https://www.mitsubishicomfort.com/literature', pageTitle: 'Mitsubishi Electric literature (look up by model)' },
  { brand: /lennox/i, name: 'Lennox', page: 'https://www.lennox.com/commercial/resources/product-documentation', pageTitle: 'Lennox product documentation (look up by model)' }
];

function brandsFor(unit) {
  const lines = [{ mfr: unit.manufacturer || '', model: '', component: unit.system_type || '' }]
    .concat((unit.equipment || []).map(e => ({ mfr: e.manufacturer || '', model: e.model || '', component: e.component || '' })));
  const out = [], seen = new Set();
  const add = (title, url, brand, extra) => { if (seen.has(url)) return; seen.add(url); out.push(Object.assign({ title, url, brand }, extra || {})); };
  for (const L of LIBRARY) {
    const hits = lines.filter(l => L.brand.test(l.mfr));
    if (!hits.length) continue;
    for (const d of L.docs || []) {
      const fit = hits.some(l => (!d.model || d.model.test(l.model)) && (!d.component || d.component.test(l.component) || d.component.test(unit.system_type || '')));
      // A model-specific doc only shows when the model on file matches.
      if (fit) add(d.title, d.url, L.name, { specific: !!(d.model || d.component), note: L.note || '' });
    }
    if (L.page) add(L.pageTitle || `${L.name} manuals and literature`, L.page, L.name, { specific: false });
  }
  return out;
}

function savedFor(unitId) {
  return db.prepare('SELECT * FROM unit_manuals WHERE unit_id=? ORDER BY id').all(unitId);
}

// For the diagnosis prompt.
function promptBlock(unit) {
  if (!unit) return '';
  const saved = savedFor(unit.id), lib = brandsFor(unit).filter(d => d.specific);
  if (!saved.length && !lib.length) return '';
  return '\nMANUALS ON FILE FOR THIS EQUIPMENT:\n' + saved.map(m => `- ${m.title}${m.note ? ' (' + m.note + ')' : ''}`)
    .concat(lib.map(d => `- ${d.title}`)).join('\n') + '\n';
}

function cleanUrl(u) {
  try {
    const x = new URL(String(u || '').trim());
    if (x.protocol !== 'https:') return null;
    return x.toString();
  } catch (e) { return null; }
}
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const canEdit = u => !['staff', 'viewer'].includes(u.role);

function mount(app, auth) {
  app.get('/api/unit/:apt/manuals', auth, (req, res) => {
    const { unitFull } = require('./db');
    const row = db.prepare('SELECT id FROM units WHERE property_id=1 AND apt=?').get(String(req.params.apt).trim().toUpperCase());
    if (!row) return res.json({ saved: [], library: [] });
    const unit = unitFull(row.id);
    res.json({ saved: savedFor(unit.id), library: brandsFor(unit) });
  });
  app.post('/api/unit/:apt/manuals', auth, (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Your role can view manuals but not add them' });
    const b = req.body || {};
    const url = cleanUrl(b.url);
    if (!url) return res.status(400).json({ error: 'Paste a full https:// link to the manual' });
    const title = clip(b.title, 140) || new URL(url).pathname.split('/').pop() || 'Manual';
    const unit = getOrCreateUnit(req.params.apt);
    db.prepare('INSERT INTO unit_manuals (unit_id, title, url, note, added_by) VALUES (?,?,?,?,?)')
      .run(unit.id, title, url, clip(b.note, 200), req.user.name || '');
    res.json({ saved: savedFor(unit.id) });
  });
  app.delete('/api/manuals/:id', auth, (req, res) => {
    if (!canEdit(req.user)) return res.status(403).json({ error: 'Your role can view manuals but not remove them' });
    const m = db.prepare('SELECT * FROM unit_manuals WHERE id=?').get(req.params.id);
    if (!m) return res.status(404).json({ error: 'Manual not found' });
    db.prepare('DELETE FROM unit_manuals WHERE id=?').run(m.id);
    res.json({ saved: savedFor(m.unit_id) });
  });
}

module.exports = { mount, brandsFor, savedFor, promptBlock, LIBRARY, cleanUrl };
