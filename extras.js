// What a public, paid app needs around the core: a sample club anyone can try,
// password reset, the website's contact form, equipment import, and a nightly
// copy of the database.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const bcrypt = require('bcryptjs');
const { db, DATA_DIR } = require('./db');
const mail = require('./mail');
const { EQUIPMENT_TYPES, LIMITS } = require('./catalog');
const DEMO_HOURS = 24, DEMO_MAX = 300;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

/* ---------------- sample club ---------------- */
// Each visitor gets a private copy. It is deleted after 24 hours.
const SAMPLE = {
  buildings: ['Clubhouse', 'Central Plant', 'Golf Shop', 'Pool House', 'Tennis Center', 'Maintenance Shop'],
  assets: [ // type, building, name, make, model, installed, location, status
    ['Air handling unit (AHU)', 'Clubhouse', 'Ballroom air handler', 'Trane', 'M-Series', '2009-05-01', 'Attic, east side', 'attention'],
    ['Air handling unit (AHU)', 'Clubhouse', 'Dining room air handler', 'Trane', 'M-Series', '2009-05-01', 'Attic, west side', 'ok'],
    ['Walk-in cooler / freezer', 'Clubhouse', 'Main kitchen walk-in', 'Kolpak', '', '2018-03-12', 'Main kitchen', 'ok'],
    ['Ice machine', 'Clubhouse', 'Grill ice machine', 'Hoshizaki', '', '2020-06-01', 'Grill bar', 'ok'],
    ['Exhaust fan', 'Clubhouse', 'Kitchen hood fan', 'Greenheck', '', '2017-09-20', 'Roof', 'ok'],
    ['Chiller', 'Central Plant', 'Chiller 1', 'York', '', '2012-04-10', 'Mechanical room', 'ok'],
    ['Boiler (loop heat)', 'Central Plant', 'Heating boiler 1', 'Raypak', '', '2016-10-01', 'Mechanical room', 'ok'],
    ['Boiler (loop heat)', 'Central Plant', 'Heating boiler 2', 'Raypak', '', '2016-10-01', 'Mechanical room', 'down'],
    ['Cooling tower / fluid cooler', 'Central Plant', 'Cooling tower', 'Marley', '', '2012-04-10', 'Behind plant', 'ok'],
    ['Loop / condenser pump', 'Central Plant', 'Hot water pump 1', 'Taco', '', '2016-10-01', 'Mechanical room', 'ok'],
    ['Split system / air handler', 'Golf Shop', 'Golf shop split', 'Carrier', '', '2019-05-15', 'Behind counter', 'ok'],
    ['Pool equipment', 'Pool House', 'Pool pump and filter', 'Pentair', '', '2015-04-01', 'Pump room', 'ok'],
    ['Rooftop / package unit', 'Tennis Center', 'Indoor courts unit', 'Trane', '', '2014-08-01', 'Roof, north', 'ok'],
    ['Generator', 'Maintenance Shop', 'Emergency generator', 'Kohler', '', '2010-11-01', 'Pad behind shop', 'ok']
  ],
  work: [ // title, asset name, priority, status, source, requested by, assigned, days ago, description
    ['Boiler 2 locked out on flame failure', 'Heating boiler 2', 'emergency', 'in_progress', 'tech', 'Alex Morgan', 'tech', 0, 'Reset once, came back and dropped out again. Boiler 1 is carrying the load.'],
    ['Ballroom warm during lunch', 'Ballroom air handler', 'high', 'open', 'request', 'Dana, banquets', '', 0, 'Wedding Saturday at 5. It was 77 in there today.'],
    ['Ice machine making small cubes', 'Grill ice machine', 'normal', 'open', 'request', 'Chef Luis', '', 1, ''],
    ['Pool pump noisy at startup', 'Pool pump and filter', 'normal', 'on_hold', 'tech', 'Alex Morgan', 'tech', 3, 'Seal kit ordered.'],
    ['Light out over cart staging', '', 'low', 'open', 'request', 'Golf shop', '', 2, 'Second pole from the door.']
  ],
  done: [
    ['Kitchen walk-in running warm', 'Main kitchen walk-in', 6, 'Cleaned condenser coil and replaced the fan motor. Box back to 36.', 2.5],
    ['Dining room belt squeal', 'Dining room air handler', 12, 'Replaced belt, checked sheave alignment.', 1],
    ['Hot water pump leaking', 'Hot water pump 1', 19, 'Replaced mechanical seal. No leak after 24 hours.', 3]
  ]
};
function makeDemo(h, lang) {
  const { createAsset, addStandardPm, trackCode, newCode } = h;
  const now = Date.now(), at = d => new Date(now - d * 864e5 - 36e5).toISOString().slice(0, 19).replace('T', ' ');
  return db.transaction(() => {
    let code; do { code = newCode(6); } while (db.prepare('SELECT 1 FROM clubs WHERE req_code=?').get(code));
    const cid = db.prepare(`INSERT INTO clubs (name, city, trial_ends, req_code, setup_done, demo, color1, color2) VALUES ('Fox Hollow Country Club','Sample club',?,?,1,1,'#17325C','#B8963E')`)
      .run(new Date(now + DEMO_HOURS * 36e5).toISOString(), code).lastInsertRowid;
    const add = (name, role) => db.prepare('INSERT INTO users (club_id,email,name,password_hash,role,lang,last_login) VALUES (?,?,?,?,?,?,?)')
      .run(cid, crypto.randomBytes(9).toString('hex') + '@sample.invalid', name, '!', role, lang === 'es' ? 'es' : 'en', at(0)).lastInsertRowid;
    const me = add('Alex Morgan', 'admin'), tech = add('Sam Rivera', 'tech');
    const B = {}, A = {};
    SAMPLE.buildings.forEach((n, i) => { B[n] = db.prepare('INSERT INTO buildings (club_id,name,sort) VALUES (?,?,?)').run(cid, n, i).lastInsertRowid; });
    for (const [type, b, name, manufacturer, model, install_date, location, status] of SAMPLE.assets) {
      const a = createAsset(cid, { type, building_id: B[b], name, manufacturer, model, install_date, location });
      db.prepare('UPDATE assets SET status=? WHERE id=?').run(status, a.id); A[name] = a; addStandardPm(cid, a.id);
    }
    const ins = db.prepare(`INSERT INTO work_orders (club_id, asset_id, building_id, title, description, priority, status, source, requested_by, assigned_to, track_code, created_by, created_at, completed_at, resolution, hours, signed_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const [title, asset, pri, st, src, by, asg, ago, desc] of [...SAMPLE.work].reverse()) {
      const a = A[asset]; ins.run(cid, a ? a.id : null, a ? a.building_id : B['Golf Shop'], title, desc, pri, st, src, by, asg ? tech : null, trackCode(), 'sample', at(ago), null, '', 0, '');
    }
    for (const [title, asset, ago, res, hrs] of SAMPLE.done) {
      const a = A[asset]; ins.run(cid, a.id, a.building_id, title, '', 'normal', 'done', 'tech', 'Sam Rivera', tech, trackCode(), 'sample', at(ago + 1), new Date(now - ago * 864e5).toISOString(), res, hrs, 'Sam Rivera');
    }
    return me;
  })();
}
function sweep() {
  db.prepare(`DELETE FROM clubs WHERE demo=1 AND trial_ends < ?`).run(new Date().toISOString());
  db.prepare(`DELETE FROM password_resets WHERE expires < ?`).run(new Date().toISOString());
}

/* ---------------- nightly copy ---------------- */
// Seven dated copies next to the live database. They cover a mistake or a bad
// release. Losing the disk itself is covered by the host's own disk snapshots.
async function backup() {
  const dir = path.join(DATA_DIR, 'backups'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `starter-${new Date().toISOString().slice(0, 10)}.db`);
  if (fs.existsSync(file)) return file;
  const old = () => fs.readdirSync(dir).filter(f => /^starter-\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
  const need = fs.statSync(path.join(DATA_DIR, 'starter.db')).size * 2;
  const st = fs.statfsSync(DATA_DIR);
  if (st.bavail * st.bsize < need) { console.log('  backup skipped: the disk is nearly full'); mail.send(process.env.SALES_EMAIL, 'Clubhouse IQ: disk nearly full', 'The nightly database copy was skipped because the disk is nearly full. Make the disk bigger in Render.'); return null; }
  await db.backup(file + '.tmp'); fs.renameSync(file + '.tmp', file);
  old().slice(0, -7).forEach(f => fs.unlinkSync(path.join(dir, f)));
  return file;
}

/* ---------------- equipment import ---------------- */
function parseCsv(text) {
  text = String(text).replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/)[0] || '', sep = ['\t', ';', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell.replace(/\r$/, '')); rows.push(row);
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(Boolean));
}
const HEADS = {
  tag: /^(tag|asset( ?(id|tag|no|#|number))?|unit( ?(id|no|#|number))?|equipment ?(id|no|#|tag)|id)$/, name: /^(name|description|equipment|equipment name|asset name|unit name)$/,
  type: /^(type|category|equipment type|asset type|class)$/, building: /^(building|bldg|property|site|facility)$/, location: /^(location|room|area|where|floor|space)$/,
  manufacturer: /^(manufacturer|make|mfr|mfg|brand)$/, model: /^(model|model ?(no|#|number)\.?)$/, serial: /^(serial|s\/n|sn|serial ?(no|#|number)\.?)$/,
  install_date: /^(installed|install ?date|install ?year|date installed|year|year installed)$/, notes: /^(notes?|comments?|remarks)$/
};
const GUESS = [[/cooling tower|fluid cooler/, 'Cooling tower / fluid cooler'], [/chiller/, 'Chiller'], [/water heater|\bwh[- ]?\d/, 'Water heater'], [/boiler|\bblr/, 'Boiler (loop heat)'],
  [/vrf|vrv/, 'VRF / VRV'], [/mini.?split|ductless/, 'Ductless mini-split'], [/fan ?coil|\bfcu/, 'Fan coil unit (hot / chilled water)'], [/heat pump/, 'Water-source heat pump'],
  [/roof ?top|\brtu|package/, 'Rooftop / package unit'], [/split|condens(er|ing) unit|furnace/, 'Split system / air handler'], [/air ?hand|\bahu?[- ]?\d|\bahu\b/, 'Air handling unit (AHU)'],
  [/exhaust|\bef[- ]?\d/, 'Exhaust fan'], [/\bice\b/, 'Ice machine'], [/walk.?in|cooler|freezer/, 'Walk-in cooler / freezer'], [/pool|spa/, 'Pool equipment'], [/generator|genset/, 'Generator'],
  [/elevator|\blift\b/, 'Elevator / lift'], [/irrigation|well pump/, 'Irrigation / well pump'], [/pump/, 'Loop / condenser pump'], [/panel|switchgear|transfer switch/, 'Electrical panel / switchgear'],
  [/backflow|plumbing/, 'Plumbing fixture / backflow'], [/oven|fryer|range|dish|kitchen|hood/, 'Kitchen equipment'], [/\bbas\b|controls?\b/, 'Building controls / BAS']];
function typeOf(...words) {
  const exact = EQUIPMENT_TYPES.find(t => t.name.toLowerCase() === String(words[0] || '').toLowerCase()); if (exact) return exact.name;
  for (const w of words) { const s = String(w || '').toLowerCase(); const g = s && GUESS.find(([re]) => re.test(s)); if (g) return g[1]; }
  return 'Other';
}
function dateOf(s) {
  s = String(s || '').trim(); let m;
  if (/^\d{4}$/.test(s)) return s + '-01-01';
  if ((m = /^(\d{4})-(\d\d?)-(\d\d?)/.exec(s))) return `${m[1]}-${m[2].padStart(2, 0)}-${m[3].padStart(2, 0)}`;
  if ((m = /^(\d\d?)\/(\d\d?)\/(\d{2}|\d{4})$/.exec(s))) return `${m[3].length === 2 ? (+m[3] > 50 ? '19' : '20') + m[3] : m[3]}-${m[1].padStart(2, 0)}-${m[2].padStart(2, 0)}`;
  return '';
}
function readList(text) {
  const rows = parseCsv(text); if (rows.length < 2) throw new Error('The list needs a row of column names and at least one unit');
  const cols = rows[0].map(h => { const s = h.toLowerCase().replace(/[_\s]+/g, ' ').trim(); return Object.keys(HEADS).find(k => HEADS[k].test(s)) || null; });
  if (!cols.includes('tag') && !cols.includes('name')) throw new Error('No Tag or Name column found. The first row has to be column names.');
  return { ignored: rows[0].filter((h, i) => h && !cols[i]), items: rows.slice(1).map(r => {
    const o = {}; cols.forEach((k, i) => { if (k && r[i] && !o[k]) o[k] = r[i]; });
    o.type = typeOf(o.type, o.name, o.tag); o.install_date = dateOf(o.install_date); return o;
  }).filter(o => o.tag || o.name) };
}

function mount(app, h) {
  const { auth, need, isMgr, limit, clean, sign, pubUser, baseUrl, owner, SALES_EMAIL, createAsset, addStandardPm } = h;

  app.post('/api/demo', limit(10, 3600e3), (req, res) => {
    if (db.prepare('SELECT COUNT(*) c FROM clubs WHERE demo=1').get().c >= DEMO_MAX) return res.status(503).json({ error: 'The sample club is busy. Try again in an hour, or start a free trial.' });
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(makeDemo(h, (req.body || {}).lang));
    res.json({ token: sign(u), user: pubUser(u) });
  });

  // Same answer whether or not the email has an account.
  app.post('/api/forgot', limit(6, 3600e3), (req, res) => {
    if (!mail.ready()) return res.json({ emailed: false });
    const u = db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(clean((req.body || {}).email, 200).toLowerCase());
    if (u) {
      const token = crypto.randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM password_resets WHERE user_id=?').run(u.id);
      db.prepare('INSERT INTO password_resets (token_hash, user_id, expires) VALUES (?,?,?)').run(sha(token), u.id, new Date(Date.now() + 36e5).toISOString());
      mail.send(u.email, 'Reset your Clubhouse IQ password', `Open this link within one hour to pick a new password:\n\n${baseUrl(req)}/app#reset/${token}\n\nIf you didn't ask for this, ignore it. Your password hasn't changed.`);
    }
    res.json({ emailed: true });
  });
  app.post('/api/reset', limit(20, 3600e3), (req, res) => {
    const { token, password } = req.body || {};
    if (String(password || '').length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    const r = db.prepare('SELECT * FROM password_resets WHERE token_hash=? AND expires > ?').get(sha(String(token || '')), new Date().toISOString());
    if (!r) return res.status(400).json({ error: 'That link has expired or was already used. Ask for a new one.' });
    db.prepare('UPDATE users SET password_hash=?, must_change=0, token_v=token_v+1 WHERE id=?').run(bcrypt.hashSync(String(password), 10), r.user_id);
    db.prepare('DELETE FROM password_resets WHERE user_id=?').run(r.user_id);
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(r.user_id);
    res.json({ token: sign(u), user: pubUser(u) });
  });

  app.post('/api/lead', limit(6, 3600e3), (req, res) => {
    const b = req.body || {}; if (b.website) return res.json({ ok: true }); // honeypot
    const name = clean(b.name, 120), club = clean(b.club, 160), email = clean(b.email, 200).toLowerCase();
    if (!name || !club || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Add your name, club and a working email' });
    const plan = ['starter', 'pro', 'plant'].includes(b.plan) ? b.plan : '';
    db.prepare('INSERT INTO leads (name, club, email, phone, plan, note) VALUES (?,?,?,?,?,?)').run(name, club, email, clean(b.phone, 40), plan, clean(b.note, 2000));
    mail.send(SALES_EMAIL, `Website inquiry: ${club.replace(/[\r\n]+/g, ' ')}`, `${name} <${email}>${b.phone ? ', ' + clean(b.phone, 40) : ''}\nClub: ${club}\nInterested in: ${plan || 'not sure'}\n\n${clean(b.note, 2000)}`);
    res.json({ ok: true });
  });
  app.get('/api/owner/leads', auth, owner, (req, res) => res.json({ leads: db.prepare('SELECT * FROM leads ORDER BY id DESC LIMIT 200').all() }));
  app.put('/api/owner/leads/:id', auth, owner, (req, res) => { db.prepare(`UPDATE leads SET status='done' WHERE id=?`).run(+req.params.id); res.json({ ok: true }); });

  // Without "go" this only shows what would be added.
  app.post('/api/assets/import', auth, need(isMgr), (req, res) => {
    const b = req.body || {}, cid = req.cid; let list;
    try { list = readList(b.csv || ''); } catch (e) { return res.status(400).json({ error: e.message }); }
    const have = new Set(db.prepare('SELECT tag FROM assets WHERE club_id=?').all(cid).map(r => r.tag)), seen = new Set(), add = [], dup = [];
    for (const o of list.items) { const k = clean(o.tag, 30).toUpperCase(); if (k && (have.has(k) || seen.has(k))) { dup.push(k); continue; } if (k) seen.add(k); add.push(o); }
    const blds = new Map(db.prepare('SELECT id, name FROM buildings WHERE club_id=?').all(cid).map(r => [r.name.toLowerCase(), r.id]));
    const fresh = [...new Map(add.map(o => clean(o.building, 80)).filter(n => n && !blds.has(n.toLowerCase())).map(n => [n.toLowerCase(), n])).values()];
    if (have.size + add.length > LIMITS.assets) return res.status(400).json({ error: `That would make ${have.size + add.length} units. Starter holds ${LIMITS.assets}.`, upgrade: 'pro' });
    if (blds.size + fresh.length > LIMITS.buildings) return res.status(400).json({ error: `That would make ${blds.size + fresh.length} buildings. Starter holds ${LIMITS.buildings}.`, upgrade: 'pro' });
    const out = { count: add.length, duplicates: dup, new_buildings: fresh, ignored: list.ignored, sample: add.slice(0, 5).map(o => ({ tag: o.tag || '', name: o.name || '', type: o.type, building: o.building || '' })) };
    if (!b.go) return res.json(out);
    db.transaction(() => {
      fresh.forEach((n, i) => blds.set(n.toLowerCase(), db.prepare('INSERT INTO buildings (club_id, name, sort) VALUES (?,?,?)').run(cid, n, blds.size + i).lastInsertRowid));
      // Listed tags first, so automatic tags never take one that's in the list.
      for (const o of [...add.filter(o => o.tag), ...add.filter(o => !o.tag)]) {
        const a = createAsset(cid, Object.assign({}, o, { building_id: blds.get(clean(o.building, 80).toLowerCase()) || null }));
        if (b.pm) addStandardPm(cid, a.id);
      }
    })();
    res.json(Object.assign(out, { added: add.length }));
  });

  setInterval(sweep, 900e3).unref();
  const nightly = () => backup().catch(e => console.log('  backup failed: ' + e.message));
  setTimeout(nightly, 60e3).unref(); setInterval(nightly, 6 * 3600e3).unref();
}
module.exports = { mount, backup, sweep, readList };
