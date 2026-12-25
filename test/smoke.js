// End-to-end check of the API on a throwaway database.
const os = require('os'), fs = require('fs'), path = require('path'), crypto = require('crypto');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ciqs-'));
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'; process.env.OWNER_EMAILS = 'pat@pv.com'; process.env.PUBLIC_URL = 'https://ciq.example';
// Catch outgoing mail instead of sending it.
const mail = require('../mail'), sent = []; mail.ready = () => true; mail.send = (to, subject, text) => sent.push({ to, subject, text });
const { app } = require('../server');
const assert = require('assert');
const srv = app.listen(0); const B = `http://127.0.0.1:${srv.address().port}`;
let T = '';
async function api(m, p, body, tok = T, hdr = {}) {
  const r = await fetch(B + p, { method: m, headers: Object.assign({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, hdr), body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || ''; return { s: r.status, j: ct.includes('json') ? await r.json() : await r.text() };
}
(async () => {
  let r = await api('POST', '/api/signup', { club: 'Pine Valley Club', city: 'Austin, TX', name: 'Pat Admin', email: 'pat@pv.com', password: 'password1' });
  assert.equal(r.s, 200, JSON.stringify(r.j)); T = r.j.token;
  r = await api('GET', '/api/me'); assert.equal(r.j.club.access, 'full'); assert.equal(r.j.club.trial_days_left, 30);
  const code = r.j.club.req_code;
  r = await api('PUT', '/api/club', { color1: '#0B4D2C', color2: '#C9A227', setup_done: true }); assert.equal(r.j.club.color1, '#0B4D2C');
  await api('POST', '/api/buildings', { names: ['Clubhouse', 'Golf Shop', 'Cart Barn'] });
  r = await api('GET', '/api/buildings'); assert.equal(r.j.buildings.length, 3); const ch = r.j.buildings.find(b => b.name === 'Clubhouse').id;
  r = await api('POST', '/api/setup/quick', { items: [{ building: ch, type: 'Air handling unit (AHU)', count: 3 }, { building: ch, type: 'Ice machine', count: 1 }], pm: true });
  assert.equal(r.j.made, 4); assert.equal(r.j.pms, 7);
  r = await api('GET', '/api/assets'); assert.deepEqual(r.j.assets.map(a => a.tag).sort(), ['AHU-1', 'AHU-2', 'AHU-3', 'ICE-1']);
  const ahu = r.j.assets.find(a => a.tag === 'AHU-1').id;
  r = await api('PUT', '/api/assets/' + ahu, { manufacturer: 'Trane', model: 'MCCA', serial: 'X1', install_date: '2012-05-01' }); assert.equal(r.s, 200);
  // PM due now opens a work order; closing it rolls the date
  r = await api('POST', '/api/pm', { asset_id: ahu, title: 'Coil clean', freq_days: 30, next_due: '2020-01-01' }); assert.equal(r.s, 200);
  r = await api('GET', '/api/work'); const pmwo = r.j.work.find(w => w.title === 'Coil clean'); assert(pmwo, 'PM work order opened');
  r = await api('PUT', '/api/work/' + pmwo.id, { status: 'done', resolution: 'Cleaned', hours: 1.5 }); assert.equal(r.j.wo.status, 'done');
  r = await api('GET', '/api/pm'); const p = r.j.pm.find(x => x.title === 'Coil clean'); assert(p.next_due > r.j.today, 'rolled forward');
  // Team, staff request, roles
  r = await api('POST', '/api/team', { name: 'Sam Tech', email: 'sam@pv.com', role: 'tech' }); assert(r.j.temp);
  r = await api('POST', '/api/login', { email: 'sam@pv.com', password: r.j.temp }); const ST = r.j.token; assert(r.j.user.must_change);
  r = await api('GET', '/api/team', null, ST); assert.equal(r.s, 403);
  r = await api('POST', '/api/work', { title: 'Leak in mens room', building_id: ch, priority: 'high' }, ST); assert.equal(r.j.wo.assignee, 'Sam Tech');
  // Public request page
  r = await api('GET', '/api/public/club/' + code, null, ''); assert.equal(r.j.name, 'Pine Valley Club'); assert.equal(r.j.buildings.length, 3);
  r = await api('POST', '/api/public/request/' + code, { name: 'Chef Ana', title: 'Walk-in warm', building_id: ch }, ''); const track = r.j.track; assert(track);
  r = await api('GET', `/api/public/track/${code}/${track}`, null, ''); assert.equal(r.j.status, 'open');
  // Tenancy: a second club can't see the first
  r = await api('POST', '/api/signup', { club: 'Other CC', name: 'O', email: 'o@o.com', password: 'password1' }); const OT = r.j.token;
  r = await api('GET', '/api/assets', null, OT); assert.equal(r.j.assets.length, 0);
  r = await api('GET', '/api/assets/' + ahu, null, OT); assert.equal(r.s, 404);
  r = await api('PUT', '/api/work/' + pmwo.id, { status: 'open' }, OT); assert.equal(r.s, 404);
  // Today
  r = await api('GET', '/api/today'); assert(r.j.open >= 2 && r.j.assets === 4 && r.j.done_30 === 1, JSON.stringify(r.j));
  // Trial expiry -> read-only, but export still works
  const { db } = require('../db');
  db.prepare(`UPDATE clubs SET trial_ends=datetime('now','-1 day') WHERE name='Pine Valley Club'`).run();
  r = await api('POST', '/api/work', { title: 'x' }); assert.equal(r.s, 402);
  r = await api('GET', '/api/work'); assert.equal(r.s, 200);
  r = await api('POST', '/api/public/request/' + code, { name: 'A', title: 'B' }, ''); assert.equal(r.s, 403);
  // Stripe webhook turns it back on
  const cid = db.prepare(`SELECT id FROM clubs WHERE name='Pine Valley Club'`).get().id;
  const ev = JSON.stringify({ type: 'customer.subscription.updated', data: { object: { id: 'sub_1', customer: 'cus_1', status: 'active', metadata: { club_id: String(cid) },
    current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, items: { data: [{ price: { recurring: { interval: 'month' } } }] } } } });
  const t = Math.floor(Date.now() / 1000), sig = crypto.createHmac('sha256', 'whsec_test').update(`${t}.${ev}`).digest('hex');
  let w = await fetch(B + '/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}`, 'content-type': 'application/json' }, body: ev });
  assert.equal(w.status, 200);
  w = await fetch(B + '/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${'0'.repeat(64)}` }, body: ev }); assert.equal(w.status, 400);
  r = await api('GET', '/api/me'); assert.equal(r.j.club.access, 'full'); assert.equal(r.j.club.status, 'active');
  // Android shell hides billing
  r = await api('GET', '/api/billing', null, T, { 'User-Agent': 'Mozilla/5.0 ClubhouseIQ-Android/1.0' }); assert.equal(r.j.inApp, false);
  r = await api('POST', '/api/upgrade', { tier: 'plant', note: 'We have a Trane chiller plant' }); assert.equal(r.s, 200);
  // Pro export
  const ex = await fetch(B + '/api/export/pro', { headers: { Authorization: 'Bearer ' + T } }); assert.equal(ex.status, 200);
  const buf = Buffer.from(await ex.arrayBuffer()); assert.equal(buf.slice(0, 15).toString(), 'SQLite format 3');
  const out = path.join(process.env.DATA_DIR, 'export.db'); fs.writeFileSync(out, buf);
  const X = new (require('better-sqlite3'))(out, { readonly: true });
  assert.equal(X.prepare('SELECT COUNT(*) c FROM units').get().c, 4); assert.equal(X.prepare('SELECT COUNT(*) c FROM users').get().c, 2);
  assert.equal(X.prepare('SELECT COUNT(*) c FROM jobs').get().c, 1); X.close();
  console.log('export file:', out);
  r = await api('GET', '/api/export/csv/assets'); assert(r.j.startsWith('tag,name,type'));
  // A resend from a phone with bad signal makes one work order and one note
  r = await api('POST', '/api/work', { title: 'Offline job', client_ref: 'abc' }); const off = r.j.wo.id;
  r = await api('POST', '/api/work', { title: 'Offline job', client_ref: 'abc' }); assert.equal(r.j.wo.id, off);
  for (let i = 0; i < 2; i++) await api('POST', `/api/work/${off}/notes`, { body: 'hi', client_ref: 'n1' });
  r = await api('GET', '/api/work/' + off); assert.equal(r.j.wo.notes.length, 1);
  // Import: preview changes nothing, go adds, tags in use are skipped, quotes and dates read right
  const list = 'Tag,Description,Type,Building,Make,Year Installed,Vendor\nAHU-1,Dupe,,Clubhouse,,,\nRTU-9,"Grill, north side",,Grill House,Trane,2015,x\n,Pool heater boiler,,Clubhouse,Raypak,3/4/2019,\n';
  r = await api('POST', '/api/assets/import', { csv: list }); assert.equal(r.j.count, 2, JSON.stringify(r.j)); assert.deepEqual(r.j.duplicates, ['AHU-1']); assert.deepEqual(r.j.new_buildings, ['Grill House']); assert.deepEqual(r.j.ignored, ['Vendor']);
  r = await api('GET', '/api/assets'); assert.equal(r.j.assets.length, 4);
  r = await api('POST', '/api/assets/import', { csv: list, go: true, pm: true }); assert.equal(r.j.added, 2);
  r = await api('GET', '/api/assets'); const rtu = r.j.assets.find(a => a.tag === 'RTU-9'); assert.equal(rtu.type, 'Rooftop / package unit'); assert.equal(rtu.name, 'Grill, north side'); assert.equal(rtu.building, 'Grill House');
  r = await api('POST', '/api/assets/import', { csv: 'foo,bar\n1,2' }); assert.equal(r.s, 400);
  r = await api('POST', '/api/assets/import', { csv: list }, ST); assert.equal(r.s, 403, 'techs cannot import');
  // Sample club: private, seeded, limited, swept
  r = await api('POST', '/api/demo', {}, ''); const D1 = r.j.token; r = await api('POST', '/api/demo', {}, ''); const D2 = r.j.token;
  const n0 = sent.length;
  r = await api('POST', '/api/work', { title: 'Mine', priority: 'emergency' }, D1); assert.equal(r.s, 200); assert.equal(sent.length, n0, 'sample club never emails');
  r = await api('GET', '/api/work', null, D2); assert(r.j.work.length >= 5 && !r.j.work.some(w => w.title === 'Mine'));
  r = await api('GET', '/api/today', null, D2); assert.equal(r.j.done_30, 3); assert.equal(r.j.down.length, 1);
  for (const p of ['/api/team', '/api/upgrade', '/api/billing/checkout', '/api/account/delete']) { r = await api('POST', p, { name: 'x', email: 'x@x.com' }, D1); assert.equal(r.s, 403, p); }
  r = await api('GET', '/api/owner/clubs'); assert(!r.j.clubs.some(c => c.name === 'Fox Hollow Country Club'));
  db.prepare(`UPDATE clubs SET trial_ends='2020-01-01T00:00:00Z' WHERE demo=1`).run(); require('../extras').sweep();
  r = await api('GET', '/api/me', null, D1); assert.equal(r.s, 401); r = await api('GET', '/api/me'); assert.equal(r.s, 200, 'real clubs survive the sweep');
  // Password reset: same answer for strangers, link uses our address, works once, signs out old sessions
  const n1 = sent.length; r = await api('POST', '/api/forgot', { email: 'nobody@x.com' }, ''); assert.deepEqual(r.j, { emailed: true }); assert.equal(sent.length, n1);
  r = await api('POST', '/api/forgot', { email: 'sam@pv.com' }, '', { 'X-Forwarded-Host': 'evil.com' }); assert.deepEqual(r.j, { emailed: true });
  const token = /https:\/\/ciq\.example\/app#reset\/(\S+)/.exec(sent.at(-1).text)[1];
  r = await api('POST', '/api/reset', { token, password: 'short' }, ''); assert.equal(r.s, 400);
  r = await api('POST', '/api/reset', { token, password: 'brandnew99' }, ''); assert.equal(r.s, 200); const ST2 = r.j.token;
  r = await api('POST', '/api/reset', { token, password: 'brandnew99' }, ''); assert.equal(r.s, 400);
  r = await api('GET', '/api/work', null, ST); assert.equal(r.s, 401); r = await api('GET', '/api/work', null, ST2); assert.equal(r.s, 200);
  r = await api('POST', '/api/me/password', { current: 'password1', next: 'password2' }); const old = T; T = r.j.token;
  r = await api('GET', '/api/me', null, old); assert.equal(r.s, 401); r = await api('GET', '/api/me'); assert.equal(r.s, 200);
  // Website, contact form, and no prices in the Android app
  r = await api('POST', '/api/lead', { name: 'Lee', club: 'Oak CC', email: 'lee@oak.com', plan: 'plant' }, ''); assert.equal(r.s, 200); assert(/Oak CC/.test(sent.at(-1).subject));
  r = await api('POST', '/api/lead', { name: 'Lee' }, ''); assert.equal(r.s, 400);
  r = await api('GET', '/api/owner/leads'); assert.equal(r.j.leads.length, 1); r = await api('GET', '/api/owner/leads', null, ST2); assert.equal(r.s, 403);
  r = await api('GET', '/', null, ''); assert(/\$99/.test(r.j) && /https:\/\/ciq\.example\//.test(r.j) && !/\{\{/.test(r.j));
  r = await api('GET', '/', null, '', { 'User-Agent': 'x ClubhouseIQ-Android/1.0' }); assert(!/\$99/.test(r.j) && /app\.js/.test(r.j));
  r = await api('GET', '/app', null, ''); assert(/app\.js/.test(r.j)); r = await api('GET', '/robots.txt', null, ''); assert(/Sitemap/.test(r.j));
  // Nightly copy opens and has the clubs in it
  const bf = await require('../extras').backup(); const K = new (require('better-sqlite3'))(bf, { readonly: true }); assert(K.prepare('SELECT COUNT(*) c FROM clubs').get().c >= 2); K.close();
  // Account deletion
  r = await api('POST', '/api/account/delete', { password: 'password1' }, OT); assert.equal(r.j.deleted, 'club');
  console.log('ALL SMOKE TESTS PASSED'); srv.close(); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
