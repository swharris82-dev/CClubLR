/**
 * Asset register: everything the club wants to keep track of, in one list with
 * the equipment records the app already has.
 *
 *  - An asset that is also a piece of equipment (a chiller, a walk-in) points at
 *    its record with unit_id. History, PM and work orders stay on that record.
 *    Several assets can belong to one unit (a walk-in's box, evaporator and
 *    condensing unit). Equipment nobody has listed as an asset still shows.
 *  - Lists come in from UpKeep's CSV exports. Each line keeps its UpKeep ID, so
 *    a later export updates the same records. Anything edited in this app wins
 *    over the file.
 *  - A load shows what it will do first, makes a backup, runs as one step, and
 *    can be undone. Undo keeps anything somebody has worked on since.
 *
 * The files are read from the phone or computer and never kept on the server.
 */
const crypto = require('crypto');
const { db } = require('./db');
const { getProfile } = require('./profiles');
const R = require('./upkeepread');

const STATUS = { in_service: 'In service', needs_repair: 'Needs repair', out_of_service: 'Out of service', storage: 'In storage', retired: 'Retired' };
const OPEN = `('new','open','in_progress','on_hold')`;
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const json = (s, d) => { try { return JSON.parse(s || '') || d; } catch (e) { return d; } };
const log = (id, body, by, kind = 'change') => db.prepare('INSERT INTO asset_log (asset_id, kind, body, by) VALUES (?,?,?,?)').run(id, kind, clip(body, 2000), by || '');
const placeText = (b, p) => [p, b].filter(Boolean).join(', ') || 'no location';

/* ---------------- list ---------------- */
function register() {
  const wo = {};
  db.prepare(`SELECT asset_id a, unit_id u, COUNT(*) n FROM work_orders WHERE status IN ${OPEN} AND source != 'pm' AND (asset_id IS NOT NULL OR unit_id IS NOT NULL) GROUP BY 1, 2`).all()
    .forEach(r => { if (r.a) wo['a' + r.a] = (wo['a' + r.a] || 0) + r.n; if (r.u) wo['u' + r.u] = (wo['u' + r.u] || 0) + r.n; });
  const units = db.prepare('SELECT id, apt, building, system_type, manufacturer, system_meta FROM units ORDER BY building, apt').all();
  const byId = new Map(units.map(u => [u.id, u]));
  const linked = new Set();
  const items = db.prepare(`SELECT id, name, kind, line, make, model, serial, description, place, building, status, condition, holder, unit_id, match_state, flags_json, seen_at, upkeep_id FROM assets ORDER BY name COLLATE NOCASE, id`).all().map(a => {
    const u = a.unit_id ? byId.get(a.unit_id) : null;
    if (u) linked.add(u.id);
    return { id: a.id, name: a.name, kind: a.kind, line: a.line, make: a.make, model: a.model, serial: a.serial, note: a.description, place: a.place, building: a.building, status: a.status,
      holder: a.holder, apt: u ? u.apt : '', check: a.match_state === 'check' ? 1 : 0, flags: json(a.flags_json, []).length, seen_at: a.seen_at || '', upkeep: a.upkeep_id ? 1 : 0,
      open: Math.max(wo['a' + a.id] || 0, u ? wo['u' + u.id] || 0 : 0) };
  });
  units.filter(u => !linked.has(u.id)).forEach(u => {
    const m = json(u.system_meta, {});
    items.push({ id: 0, name: u.apt, kind: unitKind(u.system_type), line: 'item', make: /other|unknown/i.test(u.manufacturer || '') ? '' : u.manufacturer || '', model: '', serial: '', note: u.system_type || '',
      place: clip(m.serves, 120), building: u.building || '', status: '', holder: '', apt: u.apt, check: 0, flags: 0, seen_at: '', upkeep: 0, open: wo['u' + u.id] || 0, unit_only: 1 });
  });
  return items;
}
function unitKind(type) {
  const k = getProfile(type).key;
  return ['walkin', 'ice'].includes(k) ? 'Refrigeration and ice' : k === 'kitchen' ? 'Kitchen and bar' : k === 'pool' ? 'Pool' : k === 'other' ? 'Other' : 'HVAC and plant';
}

function full(id) {
  const a = db.prepare('SELECT * FROM assets WHERE id=?').get(id);
  if (!a) return null;
  const uk = json(a.uk_json, null);
  a.flags = json(a.flags_json, []);
  a.matches = a.match_state === 'check' ? json(a.match_json, {}).check || [] : [];
  a.matches_more = a.match_state === 'check' ? json(a.match_json, {}).more || 0 : 0;
  a.match_why = a.match_state === 'linked' ? (json(a.match_json, {}).sure || {}).why || '' : '';
  a.uk_name = uk && R.clean(uk.raw_name) !== a.name ? R.clean(uk.raw_name) : '';
  a.uk_extra = uk ? uk.extra || '' : '';
  delete a.uk_json; delete a.match_json; delete a.flags_json;
  a.log = db.prepare('SELECT kind, body, by, at FROM asset_log WHERE asset_id=? ORDER BY id DESC LIMIT 60').all(id);
  a.workorders = db.prepare(`SELECT id, title, status, priority, due_date, created_at, completed_at, upkeep_no FROM work_orders
    WHERE asset_id=? OR (? IS NOT NULL AND unit_id=? AND source != 'pm') ORDER BY CASE WHEN status IN ${OPEN} THEN 0 ELSE 1 END, id DESC LIMIT 25`).all(id, a.unit_id, a.unit_id);
  if (a.unit_id) {
    const u = db.prepare('SELECT id, apt, building, system_type, manufacturer FROM units WHERE id=?').get(a.unit_id);
    a.unit = u ? Object.assign(u, {
      jobs: db.prepare('SELECT COUNT(*) c FROM jobs WHERE unit_id=?').get(u.id).c,
      last_job: db.prepare('SELECT MAX(date(job_date)) d FROM jobs WHERE unit_id=?').get(u.id).d,
      next_pm: db.prepare('SELECT title, next_due FROM pm_tasks WHERE unit_id=? AND active=1 ORDER BY date(next_due) LIMIT 1').get(u.id) || null,
      others: db.prepare('SELECT id, name FROM assets WHERE unit_id=? AND id<>?').all(u.id, id)
    }) : null;
  }
  return a;
}

/* ---------------- edits ---------------- */
const TEXT = { name: 160, kind: 60, make: 80, model: 80, serial: 80, description: 300, place: 120, building: 80, holder: 80, notes: 4000 };
const LABEL = { name: 'Name', kind: 'Type', make: 'Make', model: 'Model', serial: 'Serial', description: 'Description', holder: 'With', purchase_date: 'Bought', purchase_price: 'Price paid', warranty_until: 'Warranty ends', replace_cost: 'Replacement cost', condition: 'Condition', line: 'Entry' };
function readBody(b) {
  const o = {};
  Object.keys(TEXT).forEach(k => { if (b[k] !== undefined) o[k] = clip(b[k], TEXT[k]); });
  ['purchase_date', 'warranty_until'].forEach(k => { if (b[k] !== undefined) o[k] = isDate(b[k]) ? b[k] : ''; });
  ['purchase_price', 'replace_cost'].forEach(k => { if (b[k] !== undefined) { const n = parseFloat(b[k]); o[k] = isFinite(n) && n >= 0 ? n : null; } });
  if (b.condition !== undefined) { const n = parseInt(b.condition, 10); o.condition = n >= 1 && n <= 5 ? n : null; }
  if (b.status !== undefined && STATUS[b.status]) o.status = b.status;
  if (b.line !== undefined) o.line = b.line === 'project' ? 'project' : 'item';
  if (o.kind !== undefined && !R.KINDS.includes(o.kind)) o.kind = 'Other';
  return o;
}
function save(a, o, by) {
  const ch = Object.keys(o).filter(k => String(o[k] == null ? '' : o[k]) !== String(a[k] == null ? '' : a[k]));
  if (!ch.length) return;
  db.prepare(`UPDATE assets SET ${ch.map(k => k + '=?').join(', ')}, updated_by=?, updated_at=datetime('now') WHERE id=?`).run(...ch.map(k => o[k]), by, a.id);
  const say = [];
  if (ch.includes('place') || ch.includes('building')) say.push(`Moved from ${placeText(a.building, a.place)} to ${placeText(o.building !== undefined ? o.building : a.building, o.place !== undefined ? o.place : a.place)}`);
  if (ch.includes('status')) say.push(`${STATUS[a.status] || a.status} to ${STATUS[o.status].toLowerCase()}`);
  if (ch.includes('holder')) say.push(o.holder ? `Now with ${o.holder}` : `Returned by ${a.holder}`);
  if (ch.includes('notes')) say.push('Notes changed');
  ch.filter(k => LABEL[k] && k !== 'holder').forEach(k => say.push(`${LABEL[k]}: ${o[k] == null || o[k] === '' ? 'cleared' : o[k]}`));
  if (o.place && a.flags_json) {
    const left = json(a.flags_json, []).filter(f => !/^No location/.test(f));
    db.prepare('UPDATE assets SET flags_json=? WHERE id=?').run(left.length ? JSON.stringify(left) : '', a.id);
  }
  log(a.id, say.join('. ') + '.', by, ch.includes('place') || ch.includes('building') ? 'move' : 'change');
}

/* ---------------- loading files ---------------- */
const A_FIELDS = ['name', 'kind', 'line', 'make', 'model', 'serial', 'description', 'place', 'building', 'status', 'purchase_date', 'purchase_price', 'warranty_until'];
const W_FIELDS = ['title', 'description', 'category', 'priority', 'status', 'building', 'location', 'requested_by', 'assigned_to', 'due_date'];
const same = (x, y) => String(x == null ? '' : x) === String(y == null ? '' : y);

function readFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > 4) throw new Error('Pick the asset export, the work order export, or both');
  const out = { assets: null, workorders: null, names: [], bad: [] };
  for (const f of files) {
    const name = clip(f && f.name, 120) || 'file';
    if (!f || typeof f.text !== 'string' || f.text.length > 8e6) throw new Error(`${name} could not be read`);
    let c; try { c = R.parseCsv(f.text); } catch (e) { throw new Error(`${name}: ${e.message}`); }
    const kind = R.fileKind(c.head);
    if (!kind) throw new Error(`${name} is not an UpKeep asset or work order export. In UpKeep, open Assets or Work Orders and choose Export to CSV.`);
    if (out[kind]) throw new Error('Two files of the same kind were picked. Load one at a time.');
    out[kind] = c.rows; out.names.push(name);
  }
  return out;
}

/* Works out everything a load would do, without changing anything. */
function plan(files) {
  const f = readFiles(files), P = { names: f.names, assets: null, wos: null };
  const have = db.prepare('SELECT * FROM assets').all();
  const byUk = new Map(have.filter(a => a.upkeep_id).map(a => [a.upkeep_id, a]));

  let incoming = [];
  if (f.assets) {
    const seen = new Set(), rows = [], skipped = [];
    f.assets.forEach((r, i) => {
      const a = R.readAsset(r);
      if (!a.upkeep_id || !a.name) return skipped.push({ line: i + 2, name: a.name || '(no name)', why: a.upkeep_id ? 'no name' : 'no UpKeep ID' });
      if (seen.has(a.upkeep_id)) return skipped.push({ line: i + 2, name: a.name, why: 'same UpKeep ID as an earlier line' });
      seen.add(a.upkeep_id); rows.push(a);
    });
    incoming = rows;
    flag(rows);
    const units = db.prepare('SELECT id, apt, building, system_type, manufacturer, system_meta, notes FROM units').all();
    const eq = db.prepare('SELECT unit_id, component, manufacturer, model, serial FROM equipment').all();
    const facts = units.map(u => R.unitFacts(Object.assign(u, { equipment: eq.filter(e => e.unit_id === u.id) }), getProfile(u.system_type).key));
    const match = R.matchUnits(rows, facts), used = new Set(), byHand = have.filter(x => !x.upkeep_id);
    P.assets = { total: f.assets.length, skipped, rows: rows.map(a => {
      const cur = byUk.get(a.upkeep_id), m = match.get(a.upkeep_id) || null;
      if (!cur) {
        // Something typed into this app by hand before the list was loaded.
        const mine = byHand.filter(x => !used.has(x.id) && ((a.serial && R.tight(x.serial) === R.tight(a.serial)) || (R.norm(x.name) === R.norm(a.name) && x.building === a.building && R.norm(x.place) === R.norm(a.place))));
        if (mine.length === 1 && rows.filter(x => R.norm(x.name) === R.norm(a.name) && x.building === a.building && x.place === a.place).length === 1) { used.add(mine[0].id); return { a, cur: mine[0], act: 'attach', m }; }
        return { a, act: 'new', m };
      }
      const was = json(cur.uk_json, {}), set = {}, kept = [];
      A_FIELDS.forEach(k => { if (same(a[k], was[k])) return; if (same(cur[k], was[k])) set[k] = a[k]; else kept.push(k); });
      const changed = A_FIELDS.some(k => !same(a[k], was[k]));
      return { a, cur, act: Object.keys(set).length || changed ? 'update' : 'same', set, kept, m };
    }) };
    P.assets.gone = have.filter(x => x.upkeep_id && !seen.has(x.upkeep_id)).map(x => ({ id: x.id, name: x.name }));
  }

  if (f.workorders) {
    const wHave = db.prepare('SELECT * FROM work_orders').all();
    const wUk = new Map(wHave.filter(w => w.upkeep_id).map(w => [w.upkeep_id, w]));
    const openMine = wHave.filter(w => !w.upkeep_id && w.source !== 'pm' && ['new', 'open', 'in_progress', 'on_hold'].includes(w.status));
    // Names an asset by what the export says, so it has to be the only one there.
    const pool = incoming.length ? incoming.map(a => ({ key: a.upkeep_id, name: a.raw_name, place: a.place }))
      : have.filter(a => a.upkeep_id).map(a => ({ key: a.upkeep_id, name: json(a.uk_json, {}).raw_name || a.name, place: json(a.uk_json, {}).place || a.place }));
    const seen = new Set(), skipped = [], rows = [];
    f.workorders.forEach((r, i) => {
      const w = R.readWo(r);
      const bad = !w.upkeep_id ? 'no UpKeep ID' : !w.title ? 'no title' : seen.has(w.upkeep_id) ? 'same UpKeep ID as an earlier line' : '';
      if (bad) return skipped.push({ line: i + 2, name: w.title || '(no title)', why: bad });
      seen.add(w.upkeep_id);
      const cur = wUk.get(w.upkeep_id);
      if (!cur && (!w.status || w.status === 'done' || w.archived)) return skipped.push({ line: i + 2, name: w.title, why: w.archived ? 'archived in UpKeep' : w.status ? 'already finished in UpKeep' : 'status "' + w.uk_status + '" is not one this app knows' });
      w.location = w.place;
      let asset = null, assetWhy = '';
      if (w.asset_name) {
        const hit = pool.filter(p => R.norm(p.name) === R.norm(w.asset_name)), at = hit.filter(p => p.place === w.uk_place);
        const one = at.length === 1 ? at[0] : hit.length === 1 ? hit[0] : null;
        if (one) asset = one.key; else assetWhy = hit.length ? `${hit.length} assets have the name ${w.asset_name}` : `no asset is named ${w.asset_name}`;
      }
      if (cur) {
        const was = json(cur.uk_json, {}), set = {}, kept = [];
        W_FIELDS.forEach(k => { if (same(w[k], was[k])) return; if (same(cur[k], was[k])) set[k] = w[k]; else kept.push(k); });
        if (set.status === 'done') { delete set.status; kept.push('finished in UpKeep'); }
        return rows.push({ w, cur, act: Object.keys(set).length || kept.length ? 'update' : 'same', set, kept, asset, assetWhy });
      }
      const twin = openMine.filter(x => R.norm(x.title) === R.norm(w.title) && (!x.building || !w.building || x.building === w.building));
      if (twin.length === 1 && !rows.some(x => x.cur === twin[0])) return rows.push({ w, cur: twin[0], act: 'attach', asset, assetWhy });
      const near = openMine.filter(x => alike(x, w)).slice(0, 3).map(x => ({ id: x.id, title: x.title }));
      rows.push({ w, act: 'new', asset, assetWhy, near });
    });
    P.wos = { total: f.workorders.length, rows, skipped,
      gone: wHave.filter(x => x.upkeep_id && !seen.has(x.upkeep_id) && !['done', 'cancelled'].includes(x.status)).map(x => ({ id: x.id, no: x.upkeep_no, name: x.title })) };
  }
  return P;
}

// Same building and most of the title's words in common: worth a look, not a match.
const STOP = new Set(['the', 'and', 'not', 'for', 'with', 'from', 'work', 'working', 'broken', 'fix', 'needs', 'room']);
const words = s => new Set(R.norm(s).split(' ').filter(x => x.length > 2 && !STOP.has(x)).map(x => x.replace(/s$/, '')));
function alike(x, w) {
  if (x.building && w.building && x.building !== w.building) return false;
  const a = words(x.title + ' ' + (x.location || '')), b = words(w.title);
  if (!a.size || !b.size) return false;
  let n = 0; b.forEach(t => { if (a.has(t)) n++; });
  return n >= 2 && n / b.size >= 0.6;
}

// Things on the list that look off. They load anyway, marked for a look.
function flag(rows) {
  const by = {}; rows.forEach(a => { a.flags = []; (by[R.norm(a.name)] = by[R.norm(a.name)] || []).push(a); });
  rows.forEach(a => {
    if (!a.place) a.flags.push('No location on the UpKeep list');
    const twins = by[R.norm(a.name)].filter(x => x !== a);
    if (!a.place && twins.length) a.flags.push(twins.some(x => x.place) ? `Same name as one at ${twins.find(x => x.place).place}. It may be listed twice` : 'Listed twice with the same name and no location');
  });
}

function summary(P) {
  const o = { files: P.names, assets: null, wos: null };
  const c = (rows, k) => rows.filter(r => r.act === k).length;
  if (P.assets) {
    const r = P.assets.rows, nm = x => ({ name: x.a.name, place: x.a.place });
    const settled = x => x.cur && (x.cur.unit_id || ['separate', 'linked'].includes(x.cur.match_state));
    o.assets = { total: P.assets.total, add: c(r, 'new'), attach: c(r, 'attach'), update: c(r, 'update'), same: c(r, 'same'), skipped: P.assets.skipped, gone: P.assets.gone,
      projects: r.filter(x => x.a.line === 'project').length, no_place: r.filter(x => !x.a.place).length,
      kept: r.filter(x => x.kept && x.kept.length).map(x => ({ name: x.a.name, fields: x.kept })),
      linked: r.filter(x => !settled(x) && x.m && x.m.sure).map(x => Object.assign(nm(x), { apt: x.m.sure.apt, why: x.m.sure.why })),
      check: r.filter(x => !settled(x) && x.m && x.m.check).map(x => Object.assign(nm(x), { units: x.m.check.map(u => u.apt), more: x.m.more })),
      flags: r.filter(x => x.a.flags.length).map(x => Object.assign(nm(x), { flags: x.a.flags })),
      units_left: db.prepare('SELECT COUNT(*) c FROM units').get().c };
  }
  if (P.wos) {
    const r = P.wos.rows;
    o.wos = { total: P.wos.total, add: c(r, 'new'), attach: c(r, 'attach'), update: c(r, 'update'), same: c(r, 'same'), skipped: P.wos.skipped, gone: P.wos.gone,
      by_status: r.reduce((m, x) => { m[x.w.status] = (m[x.w.status] || 0) + 1; return m; }, {}),
      with_asset: r.filter(x => x.asset).length,
      attached: r.filter(x => x.act === 'attach').map(x => ({ no: x.w.no, title: x.w.title, id: x.cur.id })),
      check: r.filter(x => (x.near && x.near.length) || x.assetWhy).map(x => ({ no: x.w.no, title: x.w.title, near: x.near || [], why: x.assetWhy })),
      placed: r.filter(x => x.w.place_note).map(x => ({ no: x.w.no, title: x.w.title, note: x.w.place_note })),
      no_place: r.filter(x => !x.w.building).map(x => ({ no: x.w.no, title: x.w.title })),
      kept: r.filter(x => x.kept && x.kept.length).map(x => ({ no: x.w.no, id: x.cur.id, fields: x.kept })) };
  }
  // Changes when the files or the app's own records change in between.
  o.sig = crypto.createHash('sha256').update(JSON.stringify([o, P.assets && P.assets.rows.map(x => [x.act, x.a, x.set]), P.wos && P.wos.rows.map(x => [x.act, x.w, x.set, x.asset])])).digest('hex').slice(0, 24);
  return o;
}

function apply(P, by, backup) {
  const S = summary(P);
  const run = db.transaction(() => {
    const imp = db.prepare('INSERT INTO asset_imports (by, files, backup) VALUES (?,?,?)').run(by, P.names.join(', '), backup || '').lastInsertRowid;
    const mark = db.prepare('INSERT INTO asset_import_rows (import_id, tbl, row_id, action, before_json, after_json) VALUES (?,?,?,?,?,?)');
    const getA = db.prepare('SELECT * FROM assets WHERE id=?');
    const woAfter = id => JSON.stringify({ updated_at: db.prepare('SELECT updated_at FROM work_orders WHERE id=?').get(id).updated_at, note: lastNote(id) });
    if (P.assets) P.assets.rows.forEach(x => {
      const a = x.a, uk = JSON.stringify(Object.assign(Object.fromEntries(A_FIELDS.map(k => [k, a[k]])), { raw_name: a.raw_name, extra: a.extra }));
      const m = x.m || {}, st = m.sure ? 'linked' : m.check ? 'check' : '', unit = m.sure ? m.sure.unit_id : null;
      if (x.act === 'new') {
        const id = db.prepare(`INSERT INTO assets (upkeep_id, source, ${A_FIELDS.join(', ')}, unit_id, match_state, match_json, flags_json, uk_json, import_id, created_by, created_at)
          VALUES (?,'upkeep',${A_FIELDS.map(() => '?').join(',')},?,?,?,?,?,?,?,?)`)
          .run(a.upkeep_id, ...A_FIELDS.map(k => a[k]), unit, st, st ? JSON.stringify(m) : '', a.flags.length ? JSON.stringify(a.flags) : '', uk, imp, 'UpKeep', a.created || now()).lastInsertRowid;
        mark.run(imp, 'assets', id, 'new', '', '');
        return;
      }
      const before = x.cur, set = x.act === 'attach' ? {} : Object.assign({}, x.set);
      if (x.act === 'attach') A_FIELDS.forEach(k => { if ((before[k] == null || before[k] === '') && a[k]) set[k] = a[k]; });
      if (!before.unit_id && !['separate', 'linked'].includes(before.match_state) && st) Object.assign(set, { match_state: st, match_json: JSON.stringify(m), unit_id: unit });
      if (x.act === 'same' && !Object.keys(set).some(k => !same(set[k], before[k]))) return;
      Object.assign(set, { uk_json: uk, upkeep_id: a.upkeep_id });
      const ks = Object.keys(set);
      db.prepare(`UPDATE assets SET ${ks.map(k => k + '=?').join(', ')} WHERE id=?`).run(...ks.map(k => set[k]), before.id);
      const said = ks.filter(k => A_FIELDS.includes(k));
      if (said.length) log(before.id, 'Updated from UpKeep: ' + said.join(', ') + '.', by, 'import');
      mark.run(imp, 'assets', before.id, 'upd', JSON.stringify(before), JSON.stringify(getA.get(before.id)));
    });
    if (P.wos) P.wos.rows.forEach(x => {
      const w = x.w, uk = JSON.stringify(Object.fromEntries(W_FIELDS.map(k => [k, w[k]])));
      const as = x.asset ? db.prepare('SELECT id, unit_id FROM assets WHERE upkeep_id=?').get(x.asset) : null;
      if (x.act === 'new') {
        const id = db.prepare(`INSERT INTO work_orders (unit_id, asset_id, building, location, title, description, category, priority, priority_source, status, source, requested_by, assigned_to, due_date,
            created_by, created_at, updated_at, started_at, alerted_at, upkeep_id, upkeep_no, uk_json) VALUES (?,?,?,?,?,?,?,?,'user',?,'upkeep',?,?,?,?,?,?,?,datetime('now'),?,?,?)`)
          .run(as ? as.unit_id : null, as ? as.id : null, w.building, clip(w.location, 120), clip(w.title, 160), clip(w.description, 4000), w.category, w.priority, w.status, clip(w.requested_by, 80), clip(w.assigned_to, 80), w.due_date,
            clip(w.created_by, 80) || 'UpKeep', w.created_at || now(), w.updated_at || w.created_at || now(), w.status === 'in_progress' ? (w.updated_at || w.created_at || now()) : null, w.upkeep_id, w.no, uk).lastInsertRowid;
        const said = [`From UpKeep work order #${w.no}`, w.uk_priority ? `priority ${w.uk_priority.toLowerCase()}` : '', w.uk_category && !/^none$/i.test(w.uk_category) ? `category ${w.uk_category.toLowerCase()}` : ''].filter(Boolean).join(', ') + '.';
        note(id, [said, w.place_note, x.assetWhy ? 'Asset not linked: ' + x.assetWhy + '.' : '', x.near && x.near.length ? 'May be the same job as ' + x.near.map(n => '#' + n.id + ' ' + n.title).join('; ') + '.' : ''].filter(Boolean).join(' '), by);
        mark.run(imp, 'work_orders', id, 'new', '', woAfter(id));
        return;
      }
      if (x.act === 'same' && (!as || x.cur.asset_id)) return;
      const before = x.cur, set = Object.assign({}, x.act === 'update' ? x.set : {}, { upkeep_id: w.upkeep_id, upkeep_no: w.no, uk_json: uk });
      if (as && !before.asset_id) { set.asset_id = as.id; if (as.unit_id && !before.unit_id) set.unit_id = as.unit_id; }
      const ks = Object.keys(set);
      db.prepare(`UPDATE work_orders SET ${ks.map(k => k + '=?').join(', ')}, updated_at=datetime('now') WHERE id=?`).run(...ks.map(k => set[k]), before.id);
      const said = ks.filter(k => W_FIELDS.includes(k));
      note(before.id, x.act === 'attach' ? `Same as UpKeep work order #${w.no}. Not added again.` : `UpKeep #${w.no}: ${said.length ? 'updated ' + said.join(', ') + '. ' : ''}${(x.kept || []).includes('finished in UpKeep') ? 'Marked complete in UpKeep. Close it here if the work is done.' : ''}`.trim(), by);
      mark.run(imp, 'work_orders', before.id, 'upd', JSON.stringify(before), woAfter(before.id));
    });
    const counts = { assets: S.assets && pick(S.assets), wos: S.wos && pick(S.wos) };
    db.prepare('UPDATE asset_imports SET counts_json=? WHERE id=?').run(JSON.stringify(counts), imp);
    return imp;
  });
  return { id: run(), summary: S };
}
const pick = s => ({ total: s.total, add: s.add, attach: s.attach, update: s.update, same: s.same, skipped: s.skipped.length, linked: s.linked ? s.linked.length : undefined, check: s.check.length });
const note = (wo, body, by) => db.prepare("INSERT INTO wo_notes (wo_id, kind, body, by) VALUES (?,'status',?,?)").run(wo, body, by || '');

const lastNote = wo => db.prepare('SELECT COALESCE(MAX(id),0) m FROM wo_notes WHERE wo_id=?').get(wo).m;

/* Puts back what a load changed. Records somebody has worked on since are kept. */
function undo(id, by) {
  const imp = db.prepare('SELECT * FROM asset_imports WHERE id=?').get(id);
  if (!imp || imp.undone_at) throw new Error('That load has already been undone');
  if (db.prepare('SELECT 1 FROM asset_imports WHERE id>? AND undone_at IS NULL').get(id)) throw new Error('Undo the newest load first');
  const out = { assets_removed: 0, assets_restored: 0, assets_kept: 0, wos_removed: 0, wos_restored: 0, wos_kept: 0 };
  db.transaction(() => {
    const rows = db.prepare('SELECT * FROM asset_import_rows WHERE import_id=?').all(id);
    const cols = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
    const restore = (t, r) => { const b = json(r.before_json, {}), ks = cols(t).filter(k => k !== 'id' && k in b); db.prepare(`UPDATE ${t} SET ${ks.map(k => k + '=?').join(', ')} WHERE id=?`).run(...ks.map(k => b[k]), r.row_id); };
    rows.filter(r => r.tbl === 'work_orders').forEach(r => {
      const w = db.prepare('SELECT * FROM work_orders WHERE id=?').get(r.row_id); if (!w) return;
      const was = json(r.after_json, {});
      const touched = w.updated_at !== was.updated_at || lastNote(w.id) !== was.note
        || (r.action === 'new' && db.prepare('SELECT COUNT(*) c FROM wo_photos WHERE wo_id=?').get(w.id).c > 0);
      if (touched) { out.wos_kept++; return; }
      if (r.action === 'new') { db.prepare('DELETE FROM wo_notes WHERE wo_id=?').run(w.id); db.prepare('DELETE FROM work_orders WHERE id=?').run(w.id); out.wos_removed++; }
      else { restore('work_orders', r); note(w.id, 'UpKeep load undone.', by); out.wos_restored++; }
    });
    rows.filter(r => r.tbl === 'assets').forEach(r => {
      const a = db.prepare('SELECT * FROM assets WHERE id=?').get(r.row_id); if (!a) return;
      if (r.action === 'new') {
        if (a.updated_at || a.seen_at || db.prepare('SELECT 1 FROM work_orders WHERE asset_id=?').get(a.id)) { out.assets_kept++; return; }
        db.prepare('DELETE FROM asset_log WHERE asset_id=?').run(a.id); db.prepare('DELETE FROM assets WHERE id=?').run(a.id); out.assets_removed++;
      } else if (a.updated_at !== json(r.after_json, {}).updated_at) out.assets_kept++;
      else { restore('assets', r); log(a.id, 'UpKeep load undone.', by, 'import'); out.assets_restored++; }
    });
    db.prepare(`UPDATE asset_imports SET undone_at=datetime('now'), undone_by=? WHERE id=?`).run(by, id);
  })();
  return out;
}

/* ---------------- export ---------------- */
function csv() {
  // A leading = + - @ would run as a formula when the file is opened in Excel.
  const q = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = ['App ID', 'UpKeep ID', 'Name', 'Type', 'Make', 'Model', 'Serial', 'Building', 'Location', 'Status', 'With', 'Equipment tag', 'Condition (1 to 5)', 'Bought', 'Price paid', 'Warranty ends', 'Replacement cost', 'Last seen', 'Description', 'Notes'];
  const rows = db.prepare('SELECT a.*, u.apt FROM assets a LEFT JOIN units u ON u.id=a.unit_id ORDER BY a.building, a.place, a.name').all()
    .map(a => [a.id, a.upkeep_id, a.name, a.kind, a.make, a.model, a.serial, a.building, a.place, STATUS[a.status] || a.status, a.holder, a.apt, a.condition, a.purchase_date, a.purchase_price, a.warranty_until, a.replace_cost, (a.seen_at || '').slice(0, 10), a.description, a.notes]);
  return '\uFEFF' + [head, ...rows].map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}

/* ---------------- routes ---------------- */
function mount(app, auth) {
  const mgr = (req, res, next) => ['admin', 'manager'].includes(req.user.role) ? next() : res.status(403).json({ error: 'Only a manager can load or undo a list' });
  const one = (req, res) => { const a = db.prepare('SELECT * FROM assets WHERE id=?').get(parseInt(req.params.id, 10) || 0); if (!a) res.status(404).json({ error: 'That asset is not on file' }); return a; };
  const err = (res, e) => res.status(400).json({ error: e.message });
  let busy = false;

  app.get('/api/assets', auth, (req, res) => {
    const last = db.prepare('SELECT id, at, by FROM asset_imports WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1').get() || null;
    res.json({ assets: register(), kinds: R.KINDS, status: STATUS, last });
  });
  app.get('/api/assets/export.csv', auth, (req, res) => {
    res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', 'attachment; filename="club-assets.csv"'); res.send(csv());
  });
  app.get('/api/assets/imports', auth, mgr, (req, res) =>
    res.json({ imports: db.prepare('SELECT id, at, by, files, counts_json, backup, undone_at, undone_by FROM asset_imports ORDER BY id DESC LIMIT 20').all().map(r => { r.counts = json(r.counts_json, {}); delete r.counts_json; return r; }) }));
  app.post('/api/assets/import/preview', auth, mgr, (req, res) => { try { res.json(summary(plan((req.body || {}).files))); } catch (e) { err(res, e); } });
  app.post('/api/assets/import', auth, mgr, async (req, res) => {
    if (busy) return res.status(409).json({ error: 'A load is already running' });
    busy = true;
    try {
      const b = req.body || {};
      if (summary(plan(b.files)).sig !== b.sig) return res.status(409).json({ error: 'Something changed since you looked. Check the numbers again.', again: true });
      let backup = '';
      if (process.env.DEMO_MODE !== 'true') {
        try { backup = await require('./backups').make(); }
        catch (e) { return res.status(500).json({ error: 'Nothing was loaded, because the backup failed: ' + e.message }); }
      }
      const P = plan(b.files); // read again: the backup takes a moment
      const r = apply(P, req.user.name, backup);
      const s = r.summary, line = (n, x) => x ? `${n} ${x.total} in file, ${x.add} added, ${x.attach} matched to existing, ${x.update} updated, ${x.same} unchanged, ${x.skipped.length} skipped` : '';
      console.log(`  [asset load] #${r.id}. ${[line('Assets', s.assets), line('Work orders', s.wos)].filter(Boolean).join('. ')}. Backup ${backup || 'none'}.`);
      if (s.assets) console.log(`  [asset load] tied to equipment ${s.assets.linked.length}, to check ${s.assets.check.length}. On file now: ${db.prepare('SELECT COUNT(*) c FROM assets').get().c} assets, ${db.prepare('SELECT COUNT(*) c FROM work_orders WHERE upkeep_id IS NOT NULL').get().c} UpKeep work orders.`);
      res.json({ id: r.id, backup, summary: s });
    } catch (e) { err(res, e); } finally { busy = false; }
  });
  app.post('/api/assets/imports/:id/undo', auth, mgr, (req, res) => {
    try { const r = undo(parseInt(req.params.id, 10) || 0, req.user.name); console.log('  [asset load] undone: ' + JSON.stringify(r)); res.json(r); } catch (e) { err(res, e); }
  });

  app.post('/api/assets', auth, (req, res) => {
    const o = readBody(req.body || {});
    if (!o.name) return res.status(400).json({ error: 'Give it a name' });
    if (!o.kind) o.kind = R.kindOf(o.name);
    const ks = Object.keys(o);
    const id = db.prepare(`INSERT INTO assets (${ks.join(', ')}, created_by) VALUES (${ks.map(() => '?').join(',')},?)`).run(...ks.map(k => o[k]), req.user.name).lastInsertRowid;
    log(id, 'Added.', req.user.name);
    res.json({ asset: full(id) });
  });
  app.get('/api/assets/:id', auth, (req, res) => { const a = one(req, res); if (a) res.json({ asset: full(a.id) }); });
  app.put('/api/assets/:id', auth, (req, res) => {
    const a = one(req, res); if (!a) return;
    const o = readBody(req.body || {});
    if (o.name === '') return res.status(400).json({ error: 'Give it a name' });
    db.transaction(() => save(a, o, req.user.name))();
    res.json({ asset: full(a.id) });
  });
  app.post('/api/assets/:id/seen', auth, (req, res) => {
    const a = one(req, res); if (!a) return;
    db.prepare(`UPDATE assets SET seen_at=datetime('now'), seen_by=?, flags_json=CASE WHEN place='' THEN flags_json ELSE '' END WHERE id=?`).run(req.user.name, a.id);
    log(a.id, `Seen at ${placeText(a.building, a.place)}.`, req.user.name, 'seen');
    res.json({ asset: full(a.id) });
  });
  app.post('/api/assets/:id/note', auth, (req, res) => {
    const a = one(req, res); if (!a) return;
    const body = clip((req.body || {}).body, 2000);
    if (!body) return res.status(400).json({ error: 'Write a note first' });
    log(a.id, body, req.user.name, 'note');
    db.prepare(`UPDATE assets SET updated_by=?, updated_at=datetime('now') WHERE id=?`).run(req.user.name, a.id);
    res.json({ asset: full(a.id) });
  });
  // { apt: 'AHU-3' } ties it to that record. { apt: '' } keeps it on its own.
  app.post('/api/assets/:id/link', auth, (req, res) => {
    const a = one(req, res); if (!a) return;
    const tag = clip((req.body || {}).apt, 60).toUpperCase();
    const u = tag ? db.prepare('SELECT id, apt FROM units WHERE apt=?').get(tag) : null;
    if (tag && !u) return res.status(400).json({ error: `No equipment tagged ${tag}` });
    db.transaction(() => {
      db.prepare(`UPDATE assets SET unit_id=?, match_state=?, match_json='', updated_by=?, updated_at=datetime('now') WHERE id=?`).run(u ? u.id : null, u ? 'linked' : 'separate', req.user.name, a.id);
      // Its open work orders follow it to the equipment record.
      if (u) db.prepare(`UPDATE work_orders SET unit_id=? WHERE asset_id=? AND unit_id IS NULL AND status IN ${OPEN}`).run(u.id, a.id);
      log(a.id, u ? `Tied to equipment ${u.apt}.` : 'Kept separate from the equipment records.', req.user.name);
    })();
    res.json({ asset: full(a.id) });
  });
}

module.exports = { mount, plan, summary, apply, undo, register, full, csv, STATUS };
