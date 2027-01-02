/*
 * Plant Advisor (12/27): watches the plant, proposes changes, and can make a
 * short list of small ones by itself.
 *
 * Every 5 minutes each strategy looks at live values, the trend log, the
 * forecast and who is holding what, and gives zero or more items:
 *   change  one BAS change ready to send (approve, dismiss, or automatic)
 *   check   something for a person to look at (turns into a work order)
 *
 * Each strategy is Off, Suggest or Automatic. Everything starts on Suggest.
 * Only strategies marked auto can run alone, and only when an admin turns
 * that on. An automatic change still needs all of:
 *   - remote control on, the HVAC PC checking in, Advisor not paused
 *   - readings under 15 minutes old, no open critical alarm on that unit
 *   - no change by a person on the same point in the last 24 hours
 *   - one step per point every 2 hours, 12 automatic changes a day in all
 * An hour after any change it compares the room and the unit with before. An
 * automatic change that made things worse is put back and that point is left
 * alone for 2 days.
 *
 * 1/2: every suggestion also says what it helps, how sure it is and why, what
 * to check in order, how long it has been going on, how often it came back, and
 * how the same kind of change turned out here before. All of it comes from the
 * app's own readings and decisions; nothing is shown in dollars, because the
 * club's energy rates are not in the app.
 */
const { db } = require('./db');
const HOUR = 3600e3, TZ = process.env.TZ_NAME || 'America/Chicago';

db.exec(`
CREATE TABLE IF NOT EXISTS adv_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sig TEXT NOT NULL, strategy TEXT NOT NULL, kind TEXT NOT NULL, unit TEXT DEFAULT '',
  title TEXT NOT NULL, why TEXT DEFAULT '', facts TEXT DEFAULT '[]', expect TEXT DEFAULT '',
  ctl_key TEXT, action TEXT, value REAL, prev REAL, watch TEXT, level TEXT DEFAULT 'info', trend TEXT,
  status TEXT NOT NULL DEFAULT 'open', mode TEXT, decided_by TEXT, cmd_id INTEGER, wo_id INTEGER,
  before TEXT, outcome TEXT, review_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, decided_at TEXT, snooze_until TEXT);
CREATE INDEX IF NOT EXISTS idx_adv_open ON adv_items(status, sig);
CREATE TABLE IF NOT EXISTS adv_modes (strategy TEXT PRIMARY KEY, mode TEXT, by TEXT, at TEXT);
`);

const STRATEGIES = {
  holds: { name: 'Forgotten overrides', what: 'Outputs held by hand for more than a day, in the app or in Compass.' },
  fight: { name: 'Heating and cooling together', what: 'Both valves open for hours on one air handler.' },
  sat: { name: 'Supply air reset', auto: true, what: 'Moves a single-zone air handler\'s supply setpoint 1°F at a time between 54 and 60°F to match the load.' },
  chw: { name: 'Chilled water reset', auto: true, what: 'Moves the chilled water setpoint 1°F at a time between 44 and 48°F to match how open the valves are.' },
  freeze: { name: 'Freeze protection', auto: true, what: 'Releases outside air dampers held open when a freeze is forecast.' },
  tower: { name: 'Condenser water', what: 'Keeps cold condenser water from tripping the York.' },
  freshair: { name: 'Fresh air', what: 'Occupied units with a 0% outside air minimum.' },
  setpoint: { name: 'Room setpoints', what: 'Rooms set outside 68 to 74°F.' },
  odd: { name: 'Off or on at the wrong time', what: 'A fan that is off when it normally runs, or running all night.' },
  ahead: { name: 'Forecast warnings', what: 'A room, walk-in or loop headed past its limit in the next 12 hours.' },
  drift: { name: 'Slow changes', what: 'Walk-ins and filters getting worse week over week.' }
};
/* What each kind helps (first one counts most), and what to check, in order. */
const ABOUT = {
  freeze: { helps: ['freeze', 'equipment'], check: ['Make sure the damper is not held for a repair.', 'After the change, see that the damper really moves.', 'Look at the coil and mixed air temperature tonight.'] },
  tower: { helps: ['equipment', 'cooling'], check: ['See if the tower bypass valve is stuck open to the tower.', 'Check that the fan slows when it is released.'] },
  ahead: { helps: ['comfort'], check: ['Open the forecast and see when it starts to move.', 'Look for what changes at that hour: a schedule, a delivery, or heavy use.', 'If it happens most days, fix the cause before the hour it starts.'] },
  odd: { helps: ['comfort', 'equipment'], check: ['Look at its schedule in Compass, holidays included.', 'If the fan is called on and not running, check the disconnect, overload, belt and motor.', 'If it tripped on a freezestat or safety, find out why before the reset.'] },
  fight: { helps: ['energy', 'comfort'], check: ['See if the unit is drying the air on purpose.', 'With the hot water valve closed, check if the pipe after it still gets hot. That is a leaking valve.', 'Compare the supply air sensor with a handheld thermometer.'] },
  holds: { helps: ['energy', 'equipment'], check: ['Ask who held it and if the repair is done.', 'Release it, then see that it follows its program.'] },
  freshair: { helps: ['air', 'comfort'], check: ['Find the design number on the mechanical drawings.', 'See that the damper opens when the minimum is raised.'] },
  setpoint: { helps: ['energy', 'comfort'], check: ['Ask the people in the room if they want it this way.', 'If they do, dismiss this and say so. It stays quiet for 90 days.'] },
  sat: { helps: ['energy'], check: ['Watch the room for an hour. The app does this too.', 'If the room gets humid, put it back.'] },
  chw: { helps: ['energy', 'cooling'], check: ['Watch room humidity for the next hour.', 'If a cooling valve goes wide open, put it back.'] },
  drift: { helps: ['equipment'], check: ['Clean the condenser coil.', 'Check door gaskets, the evaporator fan and frost.'] }
};
const CHECK_BOX = ['See if the door is left open or a warm delivery goes in at that hour.', 'Check door gaskets, the evaporator fan and frost on the coil.', 'Move the food if it gets there, and log the reading.'];
const CHECK_TANK = ['See if the water heater is firing and keeping up.', 'Look for a big draw at that hour, like dishes or laundry.', 'Check the recirculation pump.'];
const FILTERS = ['Make sure the right size is on the shelf.', 'Change them at the next round and log it.'];
/* How sure, in three steps, and what it rests on. Set by how direct the evidence is, never guessed. */
function surety(k, i) {
  const S = (level, why) => ({ sure: level, sure_why: why });
  if (i.sure) return S(i.sure, i.sure_why);
  switch (k) {
    case 'holds': return S('high', 'Read straight from the controller.');
    case 'tower': return S('high', 'Read straight from the chiller.');
    case 'fight': return S('high', 'Both valves read open for two hours.');
    case 'freeze': return S('high', 'The hold is read from the controller. The low is the weather service forecast.');
    case 'freshair': return S('medium', 'The 0% is read from the controller. The right number for this unit is on the drawings.');
    case 'setpoint': return S('medium', 'The setpoint is read from the controller. It may be set this way on purpose.');
    case 'sat': return S('medium', 'Based on two hours of readings. People and weather can change it.');
    case 'chw': return S('medium', 'Based on an hour of valve positions across the building.');
    default: return S('medium', 'Based on how it usually runs.');
  }
}
const getS = k => { const r = db.prepare('SELECT v FROM bas_ctl_state WHERE k=?').get(k); return r ? r.v : null; };
const setS = (k, v) => db.prepare('INSERT INTO bas_ctl_state (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));
for (const c of ['more TEXT', 'why_not TEXT']) try { db.exec(`ALTER TABLE adv_items ADD COLUMN ${c}`); } catch (e) { /* already there */ }
const modes = () => { const m = Object.fromEntries(Object.keys(STRATEGIES).map(k => [k, 'suggest'])); db.prepare('SELECT * FROM adv_modes').all().forEach(r => { if (m[r.strategy]) m[r.strategy] = r.mode; }); return m; };
const iso = t => new Date(t == null ? Date.now() : t).toISOString();
const f1 = v => v == null ? '?' : (Math.round(v * 10) / 10).toString();
const hourNow = () => +new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date());
const clock = t => new Date(t).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric' });
const ago = t => { const h = (Date.now() - Date.parse(t)) / HOUR; return h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`; };
const fresh = (ts, min) => !!ts && Date.now() - Date.parse(ts) < (min || 15) * 60000;

function avg(key, hours) { // time-weighted enough: readings every scan
  const r = db.prepare('SELECT AVG(value) a, MIN(value) lo, MAX(value) hi, COUNT(*) n FROM plant_readings WHERE key=? AND ts>=? AND value IS NOT NULL').get(key, iso(Date.now() - hours * HOUR));
  return r && r.n >= 3 ? r : null;
}
function gather() {
  const st = require('./plant').status(), ctl = require('./controls'), v = {};
  st.points.forEach(p => { if (p.ts && fresh(p.ts)) v[p.key] = p.value; });
  let wx = {}; try { wx = require('./weather').view(); } catch (e) { /* none */ }
  const low = wx.ok && !wx.stale ? (wx.hours || []).filter(h => Date.parse(h.t) < Date.now() + 24 * HOUR).reduce((m, h) => m == null || h.temp < m.temp ? h : m, null) : null;
  // One pass over the controls; looking each one up again costs a full point read.
  const ahuC = ctl.ahuControls(), zones = ctl.zoneControls(), byKey = {}, byRef = {}, P = require('./points');
  for (const c of [...ctl.CATALOG, ...ahuC, ...zones, ...ctl.zoneDampers()]) { byKey[c.key] = c; const m = ctl.mapped(c), id = m.device + ':' + m.object; if (m.object && !byRef[id]) byRef[id] = c; }
  const find = key => { const r = P.refOf(key); return r ? byRef[r.dev + ':' + r.obj] || P.control(key) : byKey[key] || null; };
  return { st, v, ctl, low, find, zones, ahuC, ahus: st.ahus.filter(a => fresh(a.ts)), equip: st.equip.filter(e => fresh(e.ts)) };
}
const c1 = (C, dev, role) => C.ahuC.find(c => c.ahu === dev && c.role === role && c.obj && c.current && fresh(c.current.ts));
const on = x => x.fan_status != null ? x.fan_status >= 1 : x.fan_cmd >= 1;

/* ---------- strategies ---------- */
const RUN = {
  holds(C) {
    const out = [], seen = new Set(), prio = {};
    db.prepare('SELECT * FROM bas_prio').all().forEach(p => { prio[p.dev + ':' + p.obj] = p; });
    const timed = new Set(db.prepare('SELECT key FROM bas_holds').all().map(h => h.key)), P = require('./points');
    for (const l of db.prepare(`SELECT * FROM bas_commands WHERE id IN (SELECT MAX(id) FROM bas_commands WHERE status='done' GROUP BY key)`).all()) {
      if (l.action !== 'write' || l.priority !== 8 || timed.has(l.key)) continue;
      const id = l.device + ':' + l.object; seen.add(id);
      if (Date.now() - Date.parse(l.done_at) < 24 * HOUR || (prio[id] && prio[id].checked > l.done_at && prio[id].level !== 8)) continue;
      const c = C.find(l.key); if (!c) continue;
      const n = nm(c);
      out.push({ sig: 'hold:' + id, unit: c.tag || '', title: `Release ${n}`, why: `${l.requested_by} held it ${c.kind === 'bin' ? (l.value ? 'on' : 'off') : `at ${f1(l.value)}${c.units}`} ${ago(l.done_at)} ago and it is still held.`,
        facts: [`Reason given: ${l.reason}`], expect: 'The BAS program takes it back.', key: l.key, action: 'release', level: 'warn', trend: trendOf(l.key, c), watch: watchOf(C, c) });
    }
    const names = P.devNames();
    for (const h of P.held()) {
      const id = h.dev + ':' + h.obj; if (seen.has(id) || Date.now() - Date.parse(h.since) < 24 * HOUR || out.length >= 12) continue;
      const c = C.find(P.keyOf(h.dev, h.obj)), n = c ? nm(c) : `${h.name || h.obj} on ${names[h.dev] || h.dev}`;
      out.push({ sig: 'hold:' + id, unit: (c && c.tag) || '', title: c ? `Release ${n}` : `Held by hand: ${n}`, why: `Someone is holding it at ${f1(h.value)} at priority 8, outside this app. First seen ${ago(h.since)} ago.`,
        facts: [`${h.dev} ${h.obj}`, 'Make sure it is not held for a repair before you release it.'], expect: 'The BAS program takes it back.', key: c ? c.key : null, action: 'release', level: 'warn', trend: trendOf(c ? c.key : P.keyOf(h.dev, h.obj), c), watch: c ? watchOf(C, c) : null });
    }
    return out;
  },
  fight(C) {
    return C.ahus.filter(a => !a.mz && on(a.values)).map(a => {
      const h = avg(`ahu.${a.dev}.hw_vlv`, 2), k = avg(`ahu.${a.dev}.chw_vlv`, 2); if (!h || !k || h.lo < 30 || k.lo < 30) return null;
      const held = db.prepare('SELECT obj FROM bas_prio WHERE dev=? AND level=8').all(a.dev).map(r => r.obj), hc = ['hw_vlv', 'chw_vlv'].map(r => C.ahuC.find(c => c.ahu === a.dev && c.role === r)).find(c => c && held.includes(c.obj));
      return { sig: 'fight:' + a.dev, unit: a.tag, title: hc ? `Release ${nm(hc)}` : `${a.tag} is heating and cooling at the same time`, why: `For 2 hours the hot water valve averaged ${Math.round(h.a)}% and the chilled water valve ${Math.round(k.a)}%.`,
        facts: hc ? [`${hc.label} is held by hand.`] : ['Neither valve is held. Look for a leaking valve, a bad supply sensor, or dehumidifying.'], key: hc ? hc.key : null, action: 'release', expect: hc ? 'The program picks one or the other.' : '', level: 'warn', trend: `ahu.${a.dev}.hw_vlv,ahu.${a.dev}.chw_vlv`, watch: { space: `ahu.${a.dev}.space` } };
    }).filter(Boolean);
  },
  sat(C) {
    const out = [], humid = C.v.oa_wb != null && C.v.oa_wb > 60;
    for (const a of C.ahus) {
      if (a.mz || a.dev === 201101 || !on(a.values) || a.values.occ === 0) continue;
      const c = c1(C, a.dev, 'cd_sp'), k = avg(`ahu.${a.dev}.chw_vlv`, 2), s = avg(`ahu.${a.dev}.space`, 2); if (!c || !k || !s || a.values.cd == null) continue;
      const sp = c.current.value; let to = null, why = '';
      if (k.hi <= 30 && k.a <= 15 && s.a <= 73 && sp < 60 && !humid) { to = Math.max(54, sp + 1); why = `The cooling valve has averaged ${Math.round(k.a)}% for 2 hours with the space at ${f1(s.a)}°F, so it is making colder air than it needs.`; }
      else if (s.a >= 75 && a.values.cd - sp < 2 && sp > 54) { to = Math.min(60, sp - 1); why = `The space has averaged ${f1(s.a)}°F for 2 hours and supply air is at its setpoint, so it needs colder air.`; }
      if (to == null || Math.abs(to - sp) < 0.4 || Math.abs(to - sp) > 1.5) continue;
      out.push({ sig: 'sat:' + a.dev, unit: a.tag, title: `${a.tag} ${a.name}: supply air ${f1(sp)} to ${f1(to)}°F`, why, facts: [`Supply air now ${f1(a.values.cd)}°F`, `Outside wet bulb ${f1(C.v.oa_wb)}°F`], expect: to > sp ? 'Less chilled water and less reheat.' : 'The space comes down.', key: c.key, action: 'write', value: to, prev: sp,
        trend: `ahu.${a.dev}.cd,ahu.${a.dev}.space,ahu.${a.dev}.chw_vlv`, watch: { space: `ahu.${a.dev}.space`, dir: to > sp ? 'warm' : 'cool' } });
    }
    return out;
  },
  chw(C) {
    const c = C.ctl.CATALOG.find(x => x.key === 'chw_sp'), sp = C.ctl.currentOf(c); if (C.v.comp_running !== 1 || !C.ctl.mapped(c).object || sp == null || sp < 42 || sp > 50) return [];
    const V = C.ahus.filter(a => on(a.values)).map(a => [a.tag, avg(`ahu.${a.dev}.chw_vlv`, 1)]).concat(C.equip.filter(e => e.kind === 'fcu' && e.values.fan_cmd !== 0).map(e => [e.tag, avg(`${e.id}.chw_vlv`, 1)])).filter(x => x[1]);
    if (V.length < 5) return [];
    const wide = V.filter(x => x[1].a >= 90), most = V.reduce((m, x) => x[1].a > m[1].a ? x : m), rh = Math.max(0, ...C.equip.filter(e => e.values.rh != null && e.values.rh <= 100).map(e => e.values.rh));
    let to = null, why = '';
    if (most[1].a < 75 && rh < 60 && sp < 48) { to = Math.max(44, sp + 1); why = `No cooling valve is more than ${Math.round(most[1].a)}% open (${most[0]}), so warmer water would still carry the load.`; }
    else if (wide.length >= 3 && sp > 44 && C.v.lchwt != null && C.v.lchwt - sp < 1.5) { to = Math.min(48, sp - 1); why = `${wide.length} cooling valves are wide open: ${wide.slice(0, 5).map(x => x[0]).join(', ')}.`; }
    return to == null || Math.abs(to - sp) < 0.4 || Math.abs(to - sp) > 1.5 ? [] : [{ sig: 'chw', unit: 'Chiller', title: `Chilled water setpoint ${f1(sp)} to ${f1(to)}°F`, why, facts: [`Highest room humidity ${Math.round(rh)}%`, `Leaving water now ${f1(C.v.lchwt)}°F`], expect: to > sp ? 'The chiller works less for the same cooling.' : 'More cooling at the coils.', key: 'chw_sp', action: 'write', value: to, prev: sp, trend: 'lchwt,chwr,fla_pct', watch: { rooms: true } }];
  },
  freeze(C) {
    if (!C.low || C.low.temp > 32) return [];
    const out = [];
    for (const a of C.ahus) {
      const c = C.ahuC.find(x => x.ahu === a.dev && x.role === 'oa_dmp' && x.obj); if (!c || !(a.values.oa_dmp >= 40)) continue;
      const p = db.prepare('SELECT level FROM bas_prio WHERE dev=? AND obj=? AND checked>?').get(c.dev, c.obj, iso(Date.now() - 6 * HOUR)), l = db.prepare(`SELECT action, priority FROM bas_commands WHERE key=? AND status='done' ORDER BY id DESC LIMIT 1`).get(c.key);
      if (!(p ? p.level === 8 : l && l.action === 'write' && l.priority === 8)) continue;
      out.push({ sig: 'freeze:' + a.dev, unit: a.tag, title: `Release ${nm(c)} before the freeze`, why: `It is held at ${Math.round(a.values.oa_dmp)}% and the forecast low is ${Math.round(C.low.temp)}°F around ${clock(C.low.t)}.`, facts: ['A damper held open in a freeze can freeze the coils.'], expect: 'The low limit and freezestat logic can close it.', key: c.key, action: 'release', level: 'critical', trend: `ahu.${a.dev}.oa_dmp,ahu.${a.dev}.mat`, until: Date.parse(C.low.t), watch: { space: `ahu.${a.dev}.space` } });
    }
    const hp = C.ctl.CATALOG.find(x => x.key === 'hw_pump');
    if (C.v.hw_pump === 0) { const m = C.ctl.mapped(hp).object; out.push({ sig: 'freeze:hwp', unit: 'HW plant', title: 'Start the hot water pump before the freeze', why: `The pump is off and the forecast low is ${Math.round(C.low.temp)}°F around ${clock(C.low.t)}.`, facts: ['Moving water is what keeps coils from freezing.'], expect: 'Water moves through every coil on the loop.', key: m ? 'hw_pump' : null, action: 'write', value: 1, prev: 0, level: 'critical', trend: 'hws,hwr' }); }
    return out;
  },
  tower(C) {
    if (C.v.comp_running !== 1 || C.v.ecwt == null || C.v.ecwt >= 58) return [];
    const l = db.prepare(`SELECT * FROM bas_commands WHERE key='tower_fan_sig' AND status='done' ORDER BY id DESC LIMIT 1`).get(), base = { sig: 'tower', unit: 'Tower', facts: [`Outside wet bulb ${f1(C.v.oa_wb)}°F`], level: 'warn', trend: 'ecwt,tower_signal,tower_hz' }, why = `Condenser water to the chiller is ${f1(C.v.ecwt)}°F. Under about 55°F the York trips on low evaporator pressure.`;
    if (l && l.action === 'write') return [Object.assign(base, { title: 'Release the tower fan speed', why: `${why} The fan is held at ${Math.round(l.value)}%.`, key: 'tower_fan_sig', action: 'release', expect: 'The tower loop slows the fan.' })];
    const c = C.ctl.CATALOG.find(x => x.key === 'tower_min'), sp = C.ctl.currentOf(c);
    if (C.ctl.mapped(c).object && sp != null && sp < 65) return [Object.assign(base, { title: `Minimum condenser water ${f1(sp)} to 65°F`, why, key: 'tower_min', action: 'write', value: 65, prev: sp, expect: 'The fan backs off sooner.' })];
    return [Object.assign(base, { kind: 'check', title: 'Condenser water is getting too cold', why, facts: base.facts.concat('Check the tower bypass valve and fan speed.') })];
  },
  freshair(C) {
    return C.ahus.filter(a => on(a.values) && a.values.occ === 1).map(a => {
      const c = c1(C, a.dev, 'oa_min'); if (!c || c.current.value >= 1) return null;
      return { sig: 'oa:' + a.dev, unit: a.tag, title: `${a.tag} ${a.name}: outside air minimum 0 to 15%`, why: 'The unit is occupied and its fresh air minimum is 0%.', facts: ['15% is a starting point. The design number is on the mechanical drawings.', `Outside air ${f1(C.v.oa_db)}°F`], expect: 'Fresh air while people are in the space. Uses some heating and cooling.', key: c.key, action: 'write', value: 15, prev: c.current.value, trend: `ahu.${a.dev}.oa_dmp,ahu.${a.dev}.mat`, watch: { space: `ahu.${a.dev}.space` } };
    }).filter(Boolean);
  },
  setpoint(C) {
    return C.zones.filter(z => z.obj && z.sp != null && fresh(z.ts) && !/kitchen|laundry|pastry|cafe|prep|locker/i.test(z.label) && (z.sp > 74 || z.sp < 68)).slice(0, 10).map(z => {
      const to = z.sp > 74 ? 74 : 68, act = z.sp > 74 ? 'heat' : 'cool';
      return { sig: 'sp:' + z.zone, unit: z.tag, title: `${z.label.replace(/ setpoint$/, '')}: setpoint ${f1(z.sp)} to ${to}°F`, why: `It is set outside the usual 68 to 74°F, so it asks for extra ${act}ing.`, facts: [`Room now ${f1(z.space)}°F`, 'Dismiss this if the room is meant to be this way.'], expect: `Less ${act}ing.`, key: z.key, action: 'write', value: to, prev: z.sp, trend: `${z.zone}.space`, watch: { space: `${z.zone}.space` } };
    });
  },
  odd(C) {
    const tl = require('./trendlog'), h = hourNow(), out = [], units = C.ahus.map(a => ({ id: 'ahu.' + a.dev, tag: a.tag, name: a.name, x: a.values })).concat(C.equip.filter(e => e.kind === 'fcu').map(e => ({ id: e.id, tag: e.tag, name: e.name, x: e.values })));
    const hod = t => +new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)), night = [];
    for (const u of units) {
      const k = u.x.fan_status != null ? 'fan_status' : u.x.fan_cmd != null ? 'fan_cmd' : null; if (!k) continue;
      const H = tl.hourly(`${u.id}.${k}`, Date.now() - 8 * 24 * HOUR, Date.now() - 3 * HOUR); if (H.length < 72) continue;
      const same = H.filter(r => hod(r[0]) === h), usual = same.length >= 3 ? same.reduce((s, r) => s + r[1], 0) / same.length : null, off = avg(`${u.id}.${k}`, 0.5);
      if (usual != null && usual >= 0.9 && off && off.hi === 0) {
        const held = u.id.startsWith('ahu.') && C.ahuC.find(c => c.ahu === +u.id.slice(4) && c.role === 'fan_cmd'), l = held && db.prepare(`SELECT * FROM bas_commands WHERE key=? AND status='done' ORDER BY id DESC LIMIT 1`).get(held.key), mine = l && l.action === 'write' && l.value === 0;
        out.push({ sig: 'off:' + u.id, unit: u.tag, title: `${u.tag} ${u.name} is off and normally runs now`, why: `It ran at this hour on ${same.filter(r => r[1] > 0.5).length} of the last ${same.length} days.`,
          sure: u.x.fan_cmd === 1 ? 'high' : 'medium', sure_why: u.x.fan_cmd === 1 ? 'The fan is called on and its status reads off. The status switch itself could be bad.' : `Based on its habit at this hour over ${same.length} days. A schedule change or a holiday would look the same.`,
          facts: [u.x.occ === 0 ? 'The BAS has it unoccupied, so look at its schedule, a holiday, or a manual unoccupied.' : u.x.occ >= 1 ? 'The BAS has it occupied, so it should be running.' : 'Occupancy is not mapped for this unit.', u.x.fan_cmd === 1 ? 'The fan is commanded on but not proven: check the disconnect, overload, belt and motor.' : u.x.fan_cmd === 0 ? 'The fan is not commanded on.' : '', mine ? `${l.requested_by} held it off in the app: ${l.reason}` : '', u.x.space != null ? `Space ${f1(u.x.space)}°F` : ''].filter(Boolean),
          key: mine ? held.key : null, action: 'release', expect: mine ? 'The schedule takes the fan back.' : '', level: 'warn', trend: `${u.id}.${k},${u.id}.space` });
      }
      const n = H.filter(r => r[0] > Date.now() - 80 * HOUR && [1, 2, 3].includes(hod(r[0]))); if (n.length >= 8 && n.every(r => r[1] > 0.95)) night.push(u);
    }
    if (night.length) out.push({ sig: 'night', kind: 'check', unit: '', title: `${night.length} unit${night.length > 1 ? 's' : ''} ran from 1 to 4 AM every night for 3 nights`, why: night.slice(0, 14).map(u => u.tag).join(', ') + (night.length > 14 ? ' and more' : '') + '.', sure: 'medium', sure_why: 'The run hours are measured. Some may be on purpose.', facts: ['Check each one\'s schedule in Compass. Kitchens, locker rooms and freeze nights can be on purpose.'] });
    return out;
  },
  ahead() {
    return require('./forecast').all().filter(t => t.warn && t.warn.likely).slice(0, 10).map(t => {
      const c = t.warn.chance, full = t.name.toLowerCase().startsWith(t.tag.toLowerCase()) ? t.name : `${t.tag} ${t.name}`, food = t.kind === 'box', tank = t.kind === 'tank';
      return { sig: 'ahead:' + t.key, kind: 'check', unit: t.tag, level: food || tank ? 'warn' : 'info', title: `${full} may reach ${f1(t.warn.value)}°F by ${clock(t.warn.at)}`,
        why: `${f1(t.now)}°F now. That would be ${t.warn.side} ${t.warn.name}.`,
        sure: c != null && c >= 0.9 && t.tests >= 60 ? 'high' : 'medium', sure_why: `The 6-hour forecast missed by ${t.miss}°F on average over ${t.tests} past tests.${t.weather ? '' : ' There is no weather forecast right now, so yesterday\'s outside air was used.'}`,
        facts: [], chance: c, until: t.warn.at, helps: food ? ['food', 'equipment'] : tank ? ['hotwater'] : ['comfort'], check: food ? CHECK_BOX : tank ? CHECK_TANK : null, trend: t.key };
    });
  },
  drift(C) {
    const tl = require('./trendlog'), out = [], mean = a => a.reduce((s, r) => s + r.a, 0) / a.length;
    for (const e of C.equip.filter(e => e.kind === 'ref')) {
      const D = tl.daily(`${e.id}.temp`, 35).filter(r => r.n >= 18), a = D.slice(-7), b = D.slice(0, -7); if (a.length < 6 || b.length < 10) continue;
      const m = mean(b), sd = Math.sqrt(b.reduce((s, r) => s + (r.a - m) ** 2, 0) / b.length), d = mean(a) - m;
      if (d > 1.5 && d > 2 * sd) out.push({ sig: 'drift:' + e.id, kind: 'check', unit: e.tag, level: 'warn', title: `${e.name} is running ${f1(d)}°F warmer than last month`, why: `${f1(mean(a))}°F this week against ${f1(m)}°F over the ${b.length} days before.`, sure: d > 3 * sd ? 'high' : 'medium', sure_why: `Two averages of daily readings. Its normal day to day swing is ${f1(sd)}°F.`, helps: ['food', 'equipment'], facts: ['Worth finding before it becomes a failure.'], trend: `${e.id}.temp` });
    }
    for (const a of C.ahus) {
      const D = tl.daily(`ahu.${a.dev}.filter_dp`, 28).filter(r => r.n >= 12); if (D.length < 14 || D[D.length - 1].a < 0.1) continue;
      const n = D.length, mx = (n - 1) / 2, my = mean(D), sl = D.reduce((s, r, i) => s + (i - mx) * (r.a - my), 0) / D.reduce((s, r, i) => s + (i - mx) ** 2, 0), left = sl > 0.003 ? (1 - D[n - 1].a) / sl : null;
      if (left != null && left < 21) out.push({ sig: 'filter:' + a.dev, kind: 'check', unit: a.tag, title: `${a.tag} filters reach 1.0 in. in about ${Math.max(0, Math.round(left))} days`, why: `Pressure drop is ${D[n - 1].a.toFixed(2)} in. and climbing ${(sl * 7).toFixed(2)} in. a week.`, sure: 'medium', sure_why: `A straight line through ${n} days of readings.`, helps: ['equipment', 'energy'], check: FILTERS, facts: [], trend: `ahu.${a.dev}.filter_dp` });
    }
    return out;
  }
};
const nm = c => `${c.tag && !String(c.label).startsWith(c.tag) ? c.tag + ' ' : ''}${c.label}`;
// The held point's own trend, when the app reads it under a name.
const trendOf = (key, c) => c && c.ahu && ['oa_dmp', 'chw_vlv', 'hw_vlv', 'fan_cmd'].includes(c.role) ? `ahu.${c.ahu}.${c.role === 'fan_cmd' ? 'fan_status' : c.role},ahu.${c.ahu}.space` : c && c.zdmp ? `${c.zdmp}.damper,${c.zdmp}.space` : null;
const watchOf = (C, c) => c.ahu ? { space: `ahu.${c.ahu}.space` } : c.zdmp ? { space: `${c.zdmp}.space` } : c.pt ? (C.equip.find(e => e.dev === c.dev && (e.kind === 'fcu' || e.kind === 'zone')) ? { space: C.equip.find(e => e.dev === c.dev).id + '.space' } : null) : null;

/* ---------- the loop ---------- */
let lastRun = { at: null, live: false, errors: [] }, working = false;
function evaluate() {
  if (working) return; working = true;
  try {
    review();
    const C = gather(), M = modes(), now = iso(), found = new Map(), errors = [];
    if (!C.st.live && !C.ahus.length && !C.equip.length) { lastRun = { at: now, live: false, errors: [] }; return; } // no live data: leave the list as it was
    const failed = new Set();
    for (const [k, fn] of Object.entries(RUN)) {
      if (M[k] === 'off') continue;
      try { for (const i of fn(C)) found.set(i.sig, Object.assign({ kind: i.key ? 'change' : 'check', level: 'info', facts: [] }, i, { strategy: k })); }
      catch (e) { failed.add(k); errors.push(`${STRATEGIES[k].name}: ${e.message}`); console.log('Advisor ' + k + ': ' + e.message); }
    }
    // The same change for two reasons is one suggestion: keep the more serious one and add the other reason to it.
    const same = new Map(), rank = { critical: 0, warn: 1, info: 2 };
    for (const i of [...found.values()].sort((a, b) => rank[a.level] - rank[b.level])) {
      if (!i.key) continue; const id = i.key + '|' + i.action + '|' + (i.action === 'release' ? '' : i.value), first = same.get(id);
      if (!first) { same.set(id, i); continue; }
      first.facts = [...new Set(first.facts.concat(i.why, i.facts))]; found.delete(i.sig);
    }
    db.transaction(() => {
      for (const o of db.prepare(`SELECT id, sig, strategy FROM adv_items WHERE status='open'`).all()) if (!found.has(o.sig) && !failed.has(o.strategy)) db.prepare(`UPDATE adv_items SET status='cleared', updated_at=? WHERE id=?`).run(now, o.id);
      for (const i of found.values()) {
        if (db.prepare(`SELECT 1 FROM adv_items WHERE sig=? AND (status='applied' OR snooze_until>?) LIMIT 1`).get(i.sig, now)) { db.prepare(`UPDATE adv_items SET status='cleared', updated_at=? WHERE sig=? AND status='open'`).run(now, i.sig); continue; }
        const row = [i.strategy, i.kind, i.unit || '', i.title, i.why || '', JSON.stringify(i.facts), i.expect || '', i.key || null, i.key ? i.action : null, i.value == null ? null : i.value, i.prev == null ? null : i.prev, i.watch ? JSON.stringify(i.watch) : null, i.level, i.trend || null, JSON.stringify(Object.assign({ helps: i.helps || ABOUT[i.strategy].helps, check: i.check || ABOUT[i.strategy].check, chance: i.chance == null ? null : i.chance, until: i.until || null }, surety(i.strategy, i))), now];
        const o = db.prepare(`SELECT id FROM adv_items WHERE sig=? AND status='open'`).get(i.sig);
        if (o) db.prepare('UPDATE adv_items SET strategy=?, kind=?, unit=?, title=?, why=?, facts=?, expect=?, ctl_key=?, action=?, value=?, prev=?, watch=?, level=?, trend=?, more=?, updated_at=? WHERE id=?').run(...row, o.id);
        else db.prepare('INSERT INTO adv_items (strategy, kind, unit, title, why, facts, expect, ctl_key, action, value, prev, watch, level, trend, more, updated_at, sig, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...row, i.sig, now);
      }
    })();
    for (const o of db.prepare(`SELECT * FROM adv_items WHERE status='open' AND kind='change'`).all()) {
      if (M[o.strategy] !== 'auto' || !STRATEGIES[o.strategy].auto || !found.has(o.sig) || o.ctl_key === 'hw_pump') continue;
      if (autoBlock(o)) continue;
      try { apply(o, { id: 0, name: 'Advisor' }, 'auto'); } catch (e) { console.log('Advisor could not apply: ' + e.message); }
    }
    lastRun = { at: now, live: true, errors };
  } catch (e) { lastRun = { at: iso(), live: false, errors: [e.message] }; console.log('Advisor: ' + e.message); } finally { working = false; }
}
/* Why an automatic change has to wait, or '' when it can go. */
function autoBlock(o) {
  if (getS('adv_paused') === '1') return 'Advisor is paused';
  const g = require('./controls').gatewayStatus();
  if (!g.enabled) return 'Remote control is off'; if (!g.online) return 'The HVAC PC is not checking in'; if (!g.writes_allowed) return 'Writes are off on the HVAC PC';
  if (db.prepare('SELECT 1 FROM bas_holds WHERE key=?').get(o.ctl_key)) return 'Someone set a timed change on this point';
  if (o.action !== 'release' && db.prepare('SELECT 1 FROM bas_commands WHERE key=? AND requested_by_id<>0 AND created_at>?').get(o.ctl_key, iso(Date.now() - 24 * HOUR))) return 'A person changed this point in the last 24 hours';
  if (db.prepare('SELECT 1 FROM bas_commands WHERE key=? AND created_at>?').get(o.ctl_key, iso(Date.now() - 2 * HOUR))) return 'It was changed in the last 2 hours';
  if (o.unit && db.prepare(`SELECT 1 FROM plant_alarms WHERE cleared_at IS NULL AND level='critical' AND (equipment=? OR equipment LIKE ?)`).get(o.unit, o.unit + ' %') && o.strategy !== 'freeze') return `${o.unit} has a critical alarm`;
  if (db.prepare(`SELECT COUNT(*) n FROM adv_items WHERE mode='auto' AND decided_at>?`).get(iso(Date.now() - 24 * HOUR)).n >= 12) return 'It has made 12 changes in the last day';
  return '';
}
function readWatch(w) {
  if (!w) return {};
  const g = k => { const r = db.prepare('SELECT value, ts FROM plant_latest WHERE key=?').get(k); return r && fresh(r.ts, 20) ? r.value : null; };
  if (w.rooms) { const e = require('./plant').status().equip.filter(e => (e.kind === 'fcu' || e.kind === 'zone') && fresh(e.ts, 20) && e.values.space != null && e.values.space_sp != null && e.values.occ !== 0); return { off: e.filter(x => Math.abs(x.values.space - x.values.space_sp) > 3).length, n: e.length }; }
  return { space: g(w.space) };
}
function apply(o, by, mode, value) {
  const v = value == null ? o.value : value;
  const r = require('./controls').request(o.ctl_key, { action: o.action, value: v, reason: `Advisor: ${o.title}`.slice(0, 200) }, by);
  db.prepare(`UPDATE adv_items SET status='applied', mode=?, decided_by=?, decided_at=?, updated_at=?, cmd_id=?, value=?, prev=?, before=?, review_at=? WHERE id=?`)
    .run(mode, by.name, iso(), iso(), r.id, o.action === 'write' ? r.value : null, r.prev, JSON.stringify(readWatch(o.watch && JSON.parse(o.watch))), iso(Date.now() + HOUR), o.id);
  return r;
}
// Degrees outside 68 to 74. A big move toward that range is the change working, not a problem.
const offComfort = t => Math.max(68 - t, t - 74, 0);
/* How each change turned out, an hour later. */
function review() {
  const now = iso(), end = (o, status, text, snooze) => db.prepare('UPDATE adv_items SET status=?, outcome=?, updated_at=?, snooze_until=? WHERE id=?').run(status, text, now, snooze ? iso(Date.now() + snooze * HOUR) : null, o.id);
  for (const o of db.prepare(`SELECT * FROM adv_items WHERE status='applied'`).all()) {
    const c = db.prepare('SELECT * FROM bas_commands WHERE id=?').get(o.cmd_id);
    if (!c || ['failed', 'expired', 'cancelled'].includes(c.status)) { end(o, 'failed', c ? c.result : 'The change was not found', 4); continue; }
    if (c.status !== 'done' || o.review_at > now) continue;
    if (/higher priority/i.test(c.result || '')) { end(o, 'done', c.result, 48); continue; }
    const later = db.prepare(`SELECT 1 FROM bas_commands WHERE key=? AND id>? AND status IN ('done','sent','pending')`).get(o.ctl_key, o.cmd_id);
    const w = o.watch ? JSON.parse(o.watch) : null, a = JSON.parse(o.before || '{}'), b = readWatch(w); let bad = false, text = 'Written and holding.';
    if (w && w.rooms && b.n) { bad = b.off - (a.off || 0) >= 2; text = `Rooms more than 3°F off setpoint: ${a.off} before, ${b.off} after.`; }
    else if (a.space != null && b.space != null) { const d = b.space - a.space; bad = w.dir === 'warm' ? d > 1.5 && b.space > 73 : w.dir === 'cool' ? d < -2 && b.space < 69 : Math.abs(d) > 3 && offComfort(b.space) > offComfort(a.space); text = `Space ${f1(a.space)}°F before, ${f1(b.space)}°F after an hour.`; }
    const al = o.unit && db.prepare(`SELECT title FROM plant_alarms WHERE started_at>? AND cleared_at IS NULL AND (equipment=? OR equipment LIKE ?) LIMIT 1`).get(c.done_at, o.unit, o.unit + ' %'); if (al) { bad = true; text += ` New alarm: ${al.title}.`; }
    if (!bad || later) { end(o, 'done', text, o.strategy === 'sat' || o.strategy === 'chw' ? 0 : 1); continue; }
    if (o.mode === 'auto' && o.action === 'write' && o.prev != null) {
      try { require('./controls').request(o.ctl_key, { action: 'write', value: o.prev, reason: 'Advisor put it back: ' + text }, { id: 0, name: 'Advisor' }); end(o, 'reverted', text + ' Put back.', 48); }
      catch (e) { end(o, 'done', `${text} It got worse and could not be put back: ${e.message}`, 48); }
    } else end(o, 'worse', text + ' It got worse. Think about putting it back.', 48);
  }
}

/* ---------- screens ---------- */
const jp = s => { try { return JSON.parse(s || '{}') || {}; } catch (e) { return {}; } };
const out = o => { const x = Object.assign({}, o, jp(o.more), { facts: JSON.parse(o.facts || '[]'), watch: undefined, before: undefined, more: undefined }), m = String(o.outcome || '').match(/(-?[\d.]+)°F before, (-?[\d.]+)°F after/); if (m) x.result = [+m[1], +m[2]]; return x; };
/* How each kind of change turned out here over the last 90 days. */
function records() {
  const R = {}, r = k => R[k] = R[k] || { done: 0, worse: 0, wo: 0, no: 0 };
  for (const x of db.prepare(`SELECT strategy, status, COUNT(*) n FROM adv_items WHERE status IN ('done','worse','reverted','wo','dismissed') AND decided_at>? GROUP BY strategy, status`).all(iso(Date.now() - 90 * 24 * HOUR)))
    r(x.strategy)[x.status === 'done' ? 'done' : x.status === 'wo' ? 'wo' : x.status === 'dismissed' ? 'no' : 'worse'] += x.n;
  return R;
}
// What matters first inside one level.
const WEIGHT = { freeze: 0, food: 1, hotwater: 2, comfort: 3, air: 3, equipment: 4, cooling: 4, energy: 5 };
function view(user) {
  const M = modes(), ctl = require('./controls'), g = ctl.gatewayStatus(), order = { critical: 0, warn: 1, info: 2 };
  const need = [['chw_sp', 'chw'], ['tower_min', 'tower'], ['hw_pump', 'freeze']].filter(([k, s]) => M[s] !== 'off' && !ctl.mapped(ctl.CATALOG.find(c => c.key === k)).object).map(([k, s]) => ({ key: k, label: ctl.CATALOG.find(c => c.key === k).label, strategy: STRATEGIES[s].name }));
  const R = records(), g30 = iso(Date.now() - 30 * 24 * HOUR), back = db.prepare(`SELECT COUNT(DISTINCT substr(created_at,1,10)) n FROM adv_items WHERE sig=? AND substr(created_at,1,10)<>substr(?,1,10) AND created_at>?`), T = { done: 0, worse: 0, wo: 0, no: 0 }, w = o => WEIGHT[(o.helps || [])[0]] == null ? 6 : WEIGHT[o.helps[0]];
  Object.values(R).forEach(x => Object.keys(T).forEach(k => { T[k] += x[k]; }));
  return { record: T, paused: getS('adv_paused') === '1', paused_by: getS('adv_paused_by'), last: lastRun, gateway: { enabled: g.enabled, online: g.online, writes_allowed: g.writes_allowed, point_capable: g.point_capable, version: g.version },
    strategies: Object.entries(STRATEGIES).map(([k, s]) => ({ key: k, name: s.name, what: s.what, auto: !!s.auto, mode: M[k], helps: ABOUT[k].helps, record: R[k] || null,
      // Worked every time so far: worth asking if it may do this one alone.
      earned: !!s.auto && M[k] === 'suggest' && user.role === 'admin' && !!R[k] && R[k].done >= 5 && !R[k].worse })),
    open: db.prepare(`SELECT * FROM adv_items WHERE status='open'`).all().map(o => Object.assign(out(o), { back: back.get(o.sig, o.created_at, g30).n, waiting: o.kind === 'change' && M[o.strategy] === 'auto' ? (o.ctl_key === 'hw_pump' ? 'Pumps always wait for a person' : autoBlock(o)) : '' })).sort((a, b) => order[a.level] - order[b.level] || w(a) - w(b) || (a.kind === 'change' ? 0 : 1) - (b.kind === 'change' ? 0 : 1) || a.id - b.id),
    history: db.prepare(`SELECT a.*, c.status cmd_status, c.result cmd_result FROM adv_items a LEFT JOIN bas_commands c ON c.id=a.cmd_id WHERE a.status NOT IN ('open','cleared') ORDER BY a.decided_at DESC LIMIT 40`).all().map(out),
    need, can: { decide: ['admin', 'manager', 'tech'].includes(user.role), auto: user.role === 'admin', set: ['admin', 'manager'].includes(user.role) } };
}
function alerts(user) {
  if (!user || !['admin', 'manager', 'tech'].includes(user.role)) return [];
  const n = db.prepare(`SELECT COUNT(*) n FROM adv_items WHERE status='open' AND level IN ('critical','warn')`).get().n, w = db.prepare(`SELECT title FROM adv_items WHERE status='worse' AND decided_at>? LIMIT 1`).get(iso(Date.now() - 24 * HOUR));
  const a = []; if (n) a.push({ level: 'info', kind: 'advisor', title: `Plant Advisor has ${n} thing${n > 1 ? 's' : ''} to look at`, detail: 'Plant, Advisor', go: null }); if (w) a.push({ level: 'warn', kind: 'advisor', title: 'A change made things worse', detail: w.title, go: null }); return a;
}
function mount(app, auth) {
  setTimeout(evaluate, 5 * 60000).unref(); setInterval(evaluate, 5 * 60000).unref();
  const no = (res, m) => res.status(403).json({ error: m }), work = r => ['admin', 'manager', 'tech'].includes(r.user.role), mgr = r => ['admin', 'manager'].includes(r.user.role);
  const item = req => db.prepare('SELECT * FROM adv_items WHERE id=?').get(req.params.id);
  app.get('/api/plant/advisor', auth, (req, res) => req.user.role === 'staff' ? no(res, 'Not available for department staff') : res.json(view(req.user)));
  app.post('/api/plant/advisor/check', auth, (req, res) => { if (!work(req)) return no(res, 'Your role can view this but not change it'); if (!lastRun.at || Date.now() - Date.parse(lastRun.at) > 20000) evaluate(); res.json(view(req.user)); });
  app.post('/api/plant/advisor/pause', auth, (req, res) => { if (!mgr(req)) return no(res, 'Only an admin or manager can pause the Advisor'); setS('adv_paused', (req.body || {}).paused ? '1' : '0'); setS('adv_paused_by', req.user.name); res.json(view(req.user)); });
  app.post('/api/plant/advisor/mode', auth, (req, res) => {
    const { strategy, mode } = req.body || {}, s = Object.prototype.hasOwnProperty.call(STRATEGIES, String(strategy)) && STRATEGIES[strategy];
    if (!s || !['off', 'suggest', 'auto'].includes(mode)) return res.status(400).json({ error: 'Pick Off, Suggest or Automatic' });
    if (!mgr(req)) return no(res, 'Only an admin or manager can change this');
    if (mode === 'auto' && !s.auto) return res.status(400).json({ error: 'This one always waits for a person' });
    if (mode === 'auto' && req.user.role !== 'admin') return no(res, 'Only an admin can turn on Automatic');
    db.prepare('INSERT INTO adv_modes (strategy, mode, by, at) VALUES (?,?,?,?) ON CONFLICT(strategy) DO UPDATE SET mode=excluded.mode, by=excluded.by, at=excluded.at').run(strategy, mode, req.user.name, iso());
    if (mode === 'off') db.prepare(`UPDATE adv_items SET status='cleared', updated_at=? WHERE strategy=? AND status='open'`).run(iso(), strategy);
    res.json(view(req.user));
  });
  app.post('/api/plant/advisor/:id/approve', auth, (req, res) => {
    if (!work(req)) return no(res, 'Your role can view this but not change it');
    const o = item(req); if (!o || o.status !== 'open' || o.kind !== 'change') return res.status(409).json({ error: 'This suggestion is no longer open' });
    if (Date.now() - Date.parse(o.updated_at) > 20 * 60000) return res.status(409).json({ error: 'The readings behind this are old. Wait for the plant to report again.' });
    const ctl = require('./controls'), c = ctl.ctlFor(o.ctl_key), cur = c && ctl.currentOf(c);
    if (o.action === 'write' && c && c.kind !== 'bin' && o.prev != null && cur != null && Math.abs(cur - o.prev) > c.step) { evaluate(); return res.status(409).json({ error: `It has changed to ${f1(cur)} since this was suggested. The list has been refreshed.` }); }
    try { apply(o, { id: req.user.id, name: req.user.name }, 'approved'); res.json(view(req.user)); } catch (e) { if (!e.status) throw e; res.status(e.status).json({ error: e.message }); }
  });
  app.post('/api/plant/advisor/:id/dismiss', auth, (req, res) => {
    if (!work(req)) return no(res, 'Your role can view this but not change it');
    const o = item(req); if (!o || o.status !== 'open') return res.status(409).json({ error: 'This suggestion is no longer open' });
    const b = req.body || {}, W = { purpose: ['On purpose', 90], handled: ['Already taken care of', 7], wrong: ['Not right', 30], later: ['Not now', 7] }[b.reason];
    const days = W ? W[1] : Math.min(90, Math.max(1, parseInt(b.days, 10) || 7));
    db.prepare(`UPDATE adv_items SET status='dismissed', decided_by=?, decided_at=?, updated_at=?, outcome=?, why_not=?, snooze_until=? WHERE id=?`).run(req.user.name, iso(), iso(), `${W ? W[0] + '. ' : ''}Hidden for ${days} day${days > 1 ? 's' : ''}`, W ? b.reason : null, iso(Date.now() + days * 24 * HOUR), o.id);
    res.json(view(req.user));
  });
  app.post('/api/plant/advisor/:id/wo', auth, (req, res) => {
    if (!work(req)) return no(res, 'Your role can view this but not change it');
    const o = item(req); if (!o || o.status !== 'open') return res.status(409).json({ error: 'This suggestion is no longer open' });
    const R = require('./worepeat'), key = 'adv:' + o.sig, have = R.openFor(key); // still open from last time
    const id = db.transaction(() => {
      const w = have ? have.id : db.prepare(`INSERT INTO work_orders (building, location, title, description, category, priority, status, source, created_by) VALUES (?,?,?,?,?,?,?,?,?)`)
        .run('Clubhouse', o.unit || '', o.title.slice(0, 160), [o.why, ...JSON.parse(o.facts || '[]'), ...(jp(o.more).check || []).map((c, i) => `${i ? '' : 'What to check:\n'}${i + 1}. ${c}`), 'From Plant Advisor.'].filter(Boolean).join('\n'), 'HVAC', o.level === 'critical' ? 'high' : 'normal', 'open', 'manual', req.user.name).lastInsertRowid;
      R.addKey(key, w);
      db.prepare(`UPDATE adv_items SET status='wo', decided_by=?, decided_at=?, updated_at=?, wo_id=?, outcome=?, snooze_until=? WHERE id=?`).run(req.user.name, iso(), iso(), w, `Work order #${w}`, iso(Date.now() + 7 * 24 * HOUR), o.id); return w;
    })();
    res.json(Object.assign(view(req.user), { wo_id: id, existing: !!have }));
  });
}
module.exports = { mount, evaluate, review, view, alerts, modes, STRATEGIES, autoBlock };
