/*
 * Clubhouse IQ: everything else on the BAS.
 *
 * The plant gateway's BAS scanner (gateway/ciq_bas_scan.py) walks every
 * BACnet device it can see and posts each device's objects (type, instance,
 * name, present value, units) to /api/plant/bas. This module:
 *   - keeps the latest value of every object on every device (bas_points)
 *   - knows the club's equipment (fan coils, exhaust fans, walk-ins, zones)
 *     and which BAS device each one lives on
 *   - maps device objects to roles (space temp, valve, fan status...) by
 *     object name, with manager overrides (bas_map)
 *   - writes mapped values into plant_readings so they trend and alarm
 *     like the plant points
 *
 * Device numbers come from Compass (bas-zone-findings, todo 10/29, gateway
 * notes). verify:true marks a number inferred from the numbering pattern
 * and not yet seen on its Compass page.
 */
const { db } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS bas_devices (
  dev       INTEGER PRIMARY KEY,
  name      TEXT DEFAULT '',
  model     TEXT DEFAULT '',
  vendor    TEXT DEFAULT '',
  address   TEXT DEFAULT '',
  points    INTEGER DEFAULT 0,
  last_seen TEXT
);
CREATE TABLE IF NOT EXISTS bas_points (
  dev    INTEGER NOT NULL,
  obj    TEXT NOT NULL,
  name   TEXT DEFAULT '',
  value  REAL,
  text   TEXT,
  units  TEXT DEFAULT '',
  ts     TEXT,
  PRIMARY KEY (dev, obj)
);
CREATE TABLE IF NOT EXISTS bas_map (
  eid   TEXT NOT NULL,
  role  TEXT NOT NULL,
  dev   INTEGER,
  obj   TEXT,
  by    TEXT,
  at    TEXT,
  PRIMARY KEY (eid, role)
);
-- Trend logs the scanner found on the controllers (BACnet trend-log objects)
-- and how much of each reached Clubhouse IQ's history.
CREATE TABLE IF NOT EXISTS bas_trendlogs (
  dev      INTEGER NOT NULL,
  log      TEXT NOT NULL,
  name     TEXT DEFAULT '',
  src_dev  INTEGER,
  src_obj  TEXT,
  keys     TEXT DEFAULT '',
  first_ts TEXT,
  last_ts  TEXT,
  records  INTEGER DEFAULT 0,
  added    INTEGER DEFAULT 0,
  seen     TEXT,
  PRIMARY KEY (dev, log)
);
-- Which BAS point each equipment reading has been coming from, and since
-- when (12/22). When a reading moves to another point (a better name match,
-- or a manager's pick), its own trend rows before then came from the old
-- point, so the trend shows the new point's own history for that stretch.
CREATE TABLE IF NOT EXISTS bas_role_src (
  key    TEXT PRIMARY KEY,
  dev    INTEGER,
  obj    TEXT,
  since  TEXT DEFAULT ''
);
`);

const iso = d => (d || new Date()).toISOString();
const num = v => (v == null || v === '' || isNaN(+v)) ? null : +v;
const f1 = v => v == null ? '?' : (+v).toFixed(1);
const STALE_MIN = 15;
const fanproof = require('./fanproof');
const sensors = require('./sensors');

/* ---------------- roles by kind ---------------- */
const ROLES = {
  // Fan coils (12/22): the Alerton fan coil page shows an occupied setpoint
  // with heating and cooling offsets, the heating and cooling setpoints in
  // use, unoccupied setpoints, both valves, the water to the coils, fan
  // status and speed, and discharge air. Listed in the order the sheet shows them.
  fcu: [
    ['occ', 'Occupied', ''], ['fan_cmd', 'Fan command', ''], ['fan_status', 'Fan status', ''], ['fan_fail', 'Fan failure (BAS)', ''], ['fan_speed', 'Fan speed', ''], ['dehum', 'Dehumidification', ''],
    ['space', 'Space temp', '°F'], ['space_sp', 'Occupied setpoint', '°F'], ['htg_off', 'Heating offset', '°F'], ['clg_off', 'Cooling offset', '°F'], ['htg_sp', 'Heating setpoint', '°F'], ['clg_sp', 'Cooling setpoint', '°F'],
    ['unocc_htg_sp', 'Unoccupied heating setpoint', '°F'], ['unocc_clg_sp', 'Unoccupied cooling setpoint', '°F'],
    ['sat', 'Discharge air', '°F'], ['sa_htg_sp', 'Heating supply air setpoint', '°F'], ['sa_clg_sp', 'Cooling supply air setpoint', '°F'], ['hw_vlv', 'HW valve', '%'], ['chw_vlv', 'CHW valve', '%'],
    ['hwst', 'HW supply temp', '°F'], ['chwst', 'CHW supply temp', '°F'], ['ewt', 'Coil water temp', '°F'],
    ['htg', 'Heating signal', '%'], ['clg', 'Cooling signal', '%'], ['rh', 'Space humidity', '%']
  ],
  ef: [['cmd', 'Fan command', ''], ['status', 'Fan status', ''], ['fail', 'Fan failure (BAS)', ''], ['temp', 'Room temp', '°F']],
  ref: [['temp', 'Box temp', '°F'], ['sp', 'Setpoint', '°F']],
  zone: [
    ['occ', 'Occupied', ''], ['space_sp', 'Space setpoint', '°F'], ['space', 'Space temp', '°F'],
    ['sat', 'Supply air', '°F'], ['damper', 'Damper (% hot)', '%'], ['htg', 'Heating signal', '%'], ['clg', 'Cooling signal', '%']
  ]
};
ROLES.other = ROLES.zone;
// Boilers. Heating plant and domestic hot water live on the VLX (120); the
// Commons Raypak on the HWS controller (201110) and the VERSA (202001).
// Matched by point description; a manager can fix any role on the sheet.
// The building heat boilers are Boilers 3 and 4; Boilers 1 and 2 are the
// domestic hot water boilers (Compass pages, 11/14). The saved keys stay b1
// and b2 for the first and second unit of each pair; only the number shown and
// the number looked for in the BAS names differ. Change HEAT_UNITS if that is
// ever corrected.
const HEAT_UNITS = [3, 4], DHW_UNITS = [1, 2];
const BLR = (n, no = n) => [[`b${n}_cmd`, `Boiler ${no} request`, ''], [`b${n}_status`, `Boiler ${no} status`, ''], [`b${n}_fire`, `Boiler ${no} firing rate`, '%'], [`b${n}_alarm`, `Boiler ${no} alarm`, '']];
ROLES.hwplant = [['hws', 'HW supply', '°F'], ['hwr', 'HW return', '°F'], ['hws_sp', 'HW supply setpoint', '°F'], ['hw_pump', 'HW pump', ''], ['oat', 'Outside air', '°F'], ...BLR(1, HEAT_UNITS[0]), ...BLR(2, HEAT_UNITS[1])];
ROLES.dhw = [['tank', 'Tank temp', '°F'], ['tank_sp', 'Tank setpoint', '°F'], ['lead', 'Lead boiler', ''], ['recirc', 'Recirc pump', ''], ...BLR(1, DHW_UNITS[0]), ...BLR(2, DHW_UNITS[1])];
ROLES.raypak = [['sys_supply', 'System supply', '°F'], ['sys_sp', 'Supply target', '°F'], ['bldg_supply', 'To building', '°F'], ['bldg_return', 'From building', '°F'],
  ['blr_hws', 'Boiler outlet', '°F'], ['blr_hwr', 'Boiler inlet', '°F'], ['flow', 'Boiler flow', 'gpm'], ['pump', 'Boiler pump', ''], ['fire', 'Firing rate', '%'], ['err', 'Error code', ''], ['cycles', 'Cycle count', '']];
/* Deck words (12/14). Multizone AZ60 points name the decks many ways: Hot
   Deck, HD, HDT, Htg Deck, Heating Deck; Cold Deck, CD, CDT, Clg Deck,
   Cooling Deck. */
const HOT_DECK = /hot\s*d(ec)?k|\bh\.?d\.?\b|\bhdt\b|\bhds\b|(heat(ing)?|htg|warm)\s*d(ec)?k/i;
const COLD_DECK = /cold\s*d(ec)?k|\bc\.?d\.?\b|\bcdt\b|\bcds\b|(cool(ing)?|clg)\s*d(ec)?k|cld\s*d(ec)?k/i;
/* Discharge air (12/15). Alerton zone and fan coil controllers name it many
   ways: Discharge Air Temp, Disch Air, Dis Air Temp, DA-T, DA Temp, DAT, SA
   Temp, SAT, Supply Air, Supply Temp, Leaving Air, LAT. Deck, water, mixed,
   outside and return temps are left out so they never land on a zone. */
const SAT_RE = /\b(supply|discharge|disch|dis|leaving|lvg)[\s._-]*(air)?[\s._-]*(t\b|tmp|temp)|\b(supply|discharge|disch)[\s._-]*air\b|\b(sat|dat|lat)\b|\b[sd]\.?a\.?[\s._-]*t(e?mp)?\b/i;
const SAT_NOT = new RegExp(`${HOT_DECK.source}|${COLD_DECK.source}|water|\\bhw|\\bchw|mixed|\\bmat\\b|outside|outdoor|\\boat\\b|return|\\brat\\b|refrig|suction|press|static|\\bfan\\b|alarm|valve|vlv|damper|dmpr|flow|cfm|humid|\\brh\\b`, 'i');
// Name patterns. Order matters: setpoints are claimed before the temps they resemble.
const NOT_VALUE = /set\s*point|stpt|\bsp\b|offset|limit|alarm|\bhi\b|\blo\b|min|max|delay|reset|deadband|runtime|run time|hours/i;
/* Fan coil and zone names (12/22). Patterns can be a list tried in order
   (the most specific name first), `prefer` lists object types best first
   (a sensor AI before a value AV, a valve AO before an AV), and `range` is
   what an auto-matched point has to read to be believed, so a limit, an
   offset or a dehumidification setting that only shares words with a
   reading is passed over. A manager's pick on the sheet is never second-guessed. */
const SPW = '(set\\s*point|stpt|\\bsp\\b|setpt|\\bspt\\b)';
const SP_JUNK = /unocc|un-occ|\bunoc|night|setback|limit|offset|alarm|attained|bias|demand|deadband|dead band|differential|diff\b|dehum|reset|stage|override|delay|timer|after\s*hours|\bhi\b|\blo\b|high|low|min(imum)?\b|max(imum)?\b|humid|\brh\b|supply|discharge|\bsat\b|\bdat\b|\bsa\b|\bda\b|deck|water|valve|vlv|economi|\bco2\b|pressure|signal/i;
const HTG = '(htg|heat(ing)?|warm)', CLG = '(clg|cool(ing)?)';
const spPat = w => [
  new RegExp(`(active|actual|current|eff(ective)?|present|working)\\s*${w}\\s*${SPW}|${w}\\s*${SPW}\\s*\\(?(active|actual|current|eff(ective)?|in use)`, 'i'),
  new RegExp(`^\\s*occ(upied)?\\s*${w}\\s*${SPW}\\s*$`, 'i'),
  new RegExp(`^\\s*${w}\\s*${SPW}\\s*$`, 'i'),
  new RegExp(`${w}\\s*${SPW}|${SPW}\\s*${w}`, 'i')];
const unoccPat = w => [new RegExp(`(unocc(upied)?|un-occ|\\bunoc|night|setback|nsb).*${w}.*${SPW}|${w}.*${SPW}.*(unocc|night|setback)|(unocc(upied)?|night|setback).*${SPW}.*${w}`, 'i')];
const UNOCC_JUNK = /limit|offset|alarm|attained|bias|differential|dehum|\bhi\b|\blo\b|high|low|min(imum)?\b|max(imum)?\b/i;
const VLV_JUNK = /status|feedback|\bfb\b|alarm|request|\breq\b|max(imum)?\b|min(imum)?\b|limit|stroke|time|dehum|override|\bman(ual)?\b|enable|position limit|end switch/i;
const WATER_JUNK = /set\s*point|stpt|\bsp\b|limit|alarm|offset|valve|vlv|return|\bhwr\b|\bchwr\b|dhw|domestic|differential|reset|delta|\bdt\b/i;
/* Fan proof (12/30). Controllers name the status input many ways: Supply Fan
   Status, SF-STS, SF_S, Fan Proof, Airflow Switch, Current Switch. A command
   echoed as a status is not proof, so names with "command" are left out. */
const FAN_PROOF_RE = /(fan|\bs\.?f)[\s._-]*\d*[\s._-]*(status|sts|stat\b|s\b|proof|proven|proving|feedback|fb\b)|air\s*flow[\s._-]*(status|switch|sw\b|proof|proven|proving)|current[\s._-]*(switch|sw\b)/i;
const FAN_PROOF_NOT = /alarm|fail|fault|delay|speed|hours|runtime|run time|cmd|command|enable|reset|exh|return|relief|\bef\b|\brf\b|pump/i;
// The controller's own "fan failed to prove" point (FCU-4: BV 26, Supply Fan Status Failure).
const FAN_FAIL_RE = /(fan|\bs\.?f[\s._-]).*(fail|fault|alarm|not proven)/i;
const FAN_FAIL_NOT = /delay|reset|enable|disable|limit|time|count|hours|speed|ack|inhibit|exh|return|relief|\bef\b|\brf\b|pump|cmd|command/i;
const PAT = {
  occ: { re: [/^\s*(occ(upied)?|occupancy)\s*(status|state|mode)?\s*$/i, /\bocc(upied|upancy)?\b|command mode|system mode|occ(upancy)? mode/i], types: ['BV', 'BI', 'MSV'], prefer: ['BI', 'BV', 'MSV'],
    not: /set\s*point|stpt|offset|\bsp\b|override|bypass|after\s*hours|timer|time\b|alarm|limit|enable|sensor|button|\bpb\b|unocc/i },
  fan_cmd: { re: /fan.*(cmd|command|start|enable|s\/s)|\bsf\b.*(cmd|c\/s)/i, types: ['BO', 'BV'], prefer: ['BO', 'BV'], not: /speed|alarm|delay|fail|override|enable.*(in-?room|wall|occupant)/i },
  fan_status: { re: [/fan.*(status|sts|proof|proven|proving)|\bsf\b.*(sts|status)/i, FAN_PROOF_RE], types: ['BI', 'BV'], prefer: ['BI', 'BV'], not: FAN_PROOF_NOT },
  fan_fail: { re: FAN_FAIL_RE, types: ['BI', 'BV'], prefer: ['BV', 'BI'], not: FAN_FAIL_NOT },
  fan_speed: { re: [/fan\s*speed\s*(cmd|command|output|out\b|signal|%|level|select(ion)?)?\s*$/i, /fan\s*speed|speed\s*(cmd|command|output|signal)|\bfan\s*(%|output|signal)/i], types: ['AO', 'MSV', 'MSO', 'AV'], prefer: ['AO', 'MSO', 'MSV', 'AV'],
    not: /control|enable|allow|limit|min(imum)?\b|max(imum)?\b|alarm|occupant|in-?room|wall|setting|delay|time/i },
  // Running in dehumidification: both valves open at once (cool to wring out water, reheat with HW).
  dehum: { re: [/^\s*(running in )?dehum(idif(y|ication|ying))?\s*(mode|status|active|on)?\s*$/i, /dehum(idif(y|ication|ying))?/i], types: ['BV', 'BI', 'BO'], prefer: ['BI', 'BV', 'BO'],
    not: /enable|allow|available|set\s*point|stpt|\bsp\b|limit|offset|max(imum)?\b|min(imum)?\b|alarm|lockout|delay/i },
  cmd: { re: /(cmd|command|start|enable|s\/s)/i, types: ['BO', 'BV'], prefer: ['BO', 'BV'], not: /alarm|fail|fault|delay|status|proof|proven|hours|runtime|reset|sched/i },
  status: { re: /(status|sts|proof|proven|proving|current\s*sw)/i, types: ['BI', 'BV'], prefer: ['BI', 'BV'], not: /alarm|fail|fault|delay|cmd|command|hours|runtime|reset|sched|occ/i },
  fail: { re: /fail|fault|alarm/i, types: ['BI', 'BV'], prefer: ['BV', 'BI'], not: /delay|reset|enable|disable|limit|time|count|hours|ack|inhibit|temp|cmd|command/i },
  htg_sp: { re: spPat(HTG), types: ['AV', 'AI'], prefer: ['AV', 'AI'], not: SP_JUNK, range: [45, 95] },
  clg_sp: { re: spPat(CLG), types: ['AV', 'AI'], prefer: ['AV', 'AI'], not: SP_JUNK, range: [45, 95] },
  unocc_htg_sp: { re: unoccPat(HTG), types: ['AV'], not: UNOCC_JUNK, range: [40, 95] },
  unocc_clg_sp: { re: unoccPat(CLG), types: ['AV'], not: UNOCC_JUNK, range: [55, 100] },
  // The occupied (base) setpoint. Not an unoccupied, heating, cooling, limit or offset point.
  space_sp: { re: [/^\s*(occ(upied)?|space|zone|zn|room)\s*(temp(erature)?\s*)?(set\s*point|stpt|sp|setpt)\s*$/i, /\b(occ(upied)?|space|zone|zn|room|eff(ective)?|active)\b.*(set\s*point|stpt|\bsp\b|setpt)/i, /^\s*(set\s*point|stpt|setpt)\s*$/i],
    types: ['AV'], not: new RegExp(`${SP_JUNK.source}|${HTG}|${CLG}`, 'i'), range: [50, 90] },
  sp: { re: /set\s*point|stpt|\bsp\b/i, types: ['AV'] },
  // Alerton fan coils: heating setpoint = occupied setpoint - heating offset, cooling = + cooling offset.
  htg_off: { re: /^\s*(htg|heat(ing)?)\s*(set\s*point\s*|stpt\s*|sp\s*)?offset\s*$/i, types: ['AV'], range: [0, 10] },
  clg_off: { re: /^\s*(clg|cool(ing)?)\s*(set\s*point\s*|stpt\s*|sp\s*)?offset\s*$/i, types: ['AV'], range: [0, 10] },
  space: { re: [/^\s*(space|zone|room)\s*(air\s*)?temp(erature)?\s*$/i, /space\s*t|zone\s*t|room\s*t|\bspace\b|\bznt\b|wall sensor/i], types: ['AI', 'AV'], prefer: ['AI', 'AV'], value: true,
    not: /outside|outdoor|supply|discharge|water|pipe|unocc|bias|attained|humid|\brh\b|co2|signal|control|demand/i },
  sat: { re: SAT_RE, types: ['AI', 'AV'], prefer: ['AI', 'AV'], value: true, not: SAT_NOT },
  temp: { re: /temp|freezer|cooler|\bbox\b/i, types: ['AI', 'AV'], value: true },
  // Supply (discharge) air targets the fan coil works to: "Heating SA Stpt", "Cooling SA Stpt".
  sa_htg_sp: { re: /(htg|heat(ing)?)\s*(sa|da|supply(\s*air)?|discharge(\s*air)?|disch)\s*(temp\s*)?(set\s*point|stpt|\bsp\b|setpt)/i, types: ['AV', 'AI'], prefer: ['AV', 'AI'], not: /limit|offset|alarm|attained|max|min|reset/i, range: [50, 180] },
  sa_clg_sp: { re: /(clg|cool(ing)?)\s*(sa|da|supply(\s*air)?|discharge(\s*air)?|disch)\s*(temp\s*)?(set\s*point|stpt|\bsp\b|setpt)/i, types: ['AV', 'AI'], prefer: ['AV', 'AI'], not: /limit|offset|alarm|attained|max|min|reset/i, range: [35, 80] },
  // Valve outputs: the AO that drives the actuator first; an AV only when there is no AO.
  chw_vlv: { re: [/(chw|\bcw\b|chilled|cool(ing)?|clg).*(valve|vlv)/i, /^\s*(clg|cool(ing)?)\s*(output|out|cmd|command|signal|%)\s*$/i], types: ['AO', 'AV'], prefer: ['AO', 'AV'], not: VLV_JUNK, range: [-1, 101] },
  hw_vlv: { re: [/(hw|hot water|heat(ing)?|htg|reheat).*(valve|vlv)/i, /^\s*(htg|heat(ing)?)\s*(output|out|cmd|command|signal|%)\s*$/i], types: ['AO', 'AV'], prefer: ['AO', 'AV'], not: VLV_JUNK, range: [-1, 101] },
  // Water to the coils, when the fan coil controller carries a pipe sensor or the plant value.
  hwst: { re: [/^\s*(hot water|hw|hhw)\s*(temp(erature)?)?\s*$/i, /\b(hw|hot water|heating water|htg water|hhw)\s*(supply|sup|entering|ent|in(let)?)\s*(water\s*)?(temp|t\b|tmp)?/i, /\bhwst?\b|\bhhws\b|\b(hw|hot water)\s*temp/i], types: ['AI', 'AV'], prefer: ['AI', 'AV'], not: new RegExp(`${WATER_JUNK.source}|chw|chill|cool|clg|cond`, 'i'), range: [50, 220] },
  chwst: { re: [/^\s*(chilled water|chw|cw)\s*(temp(erature)?)?\s*$/i, /\b(chw|chilled water|cooling water|clg water)\s*(supply|sup|entering|ent|in(let)?)\s*(water\s*)?(temp|t\b|tmp)?/i, /\bchwst?\b|\b(chw|chilled water)\s*temp/i], types: ['AI', 'AV'], prefer: ['AI', 'AV'], not: new RegExp(`${WATER_JUNK.source}|cond|tower`, 'i'), range: [25, 95] },
  // Two-pipe units: one changeover or pipe sensor on the coil.
  ewt: { re: /pipe\s*temp|changeover\s*(temp|sensor)?|entering\s*water|\bewt\b|coil\s*water|supply\s*water\s*temp|water\s*temp/i, types: ['AI', 'AV'], prefer: ['AI', 'AV'], not: WATER_JUNK, range: [25, 220] },
  rh: { re: /humid|\brh\b/i, types: ['AI', 'AV'], prefer: ['AI', 'AV'], value: true, not: /set\s*point|stpt|\bsp\b|limit|offset|restore|alarm|high|low|display|dehum/i },
  damper: { re: /damper|dmpr/i, types: ['AO', 'AV'], not: /min(imum)?\b|max(imum)?\b|vent|set\s*point|stpt|\bsp\b|limit|feedback|\bfb\b|alarm|desired/i },
  htg: { re: /(heat(ing)?|htg).*(signal|demand|%|loop|pid|output)/i, types: ['AV'], not: /valve|vlv|alarm|limit|max|min|attained|offset|stage/i, range: [-1, 101] },
  clg: { re: /(cool(ing)?|clg).*(signal|demand|%|loop|pid|output)/i, types: ['AV'], not: /valve|vlv|alarm|limit|max|min|attained|offset|stage/i, range: [-1, 101] },
  // heating plant (names must not say DHW/domestic/tank; equipment filter handles that)
  hws: { re: /(hw|hot water|heating water|blr|boiler)\s*(sys(tem)?\s*)?(supply|sup|hws)|\bhws\b|supply water t/i, types: ['AI', 'AV'], value: true },
  hwr: { re: /(hw|hot water|heating water|blr|boiler)\s*(sys(tem)?\s*)?(return|ret|hwr)|\bhwr\b|return water t/i, types: ['AI', 'AV'], value: true },
  hws_sp: { re: /(hw|hot water|hws|supply).*(set\s*point|stpt|\bsp\b)|reset.*(target|effective)/i, types: ['AV'] },
  hw_pump: { re: /(hwp|hw pump|hot water pump|heating pump|system pump|circ(ulating)? pump|blr pump|boiler pump)(?!.*(alarm|fail|runtime|hours))/i, types: ['BO', 'BV', 'BI', 'MSV'] },
  oat: { re: /outside air t|outdoor air t|\boat\b|\bosa\b|outdoor temp|outside temp/i, types: ['AI', 'AV'], value: true },
  tank: { re: /tank|storage|dhw (supply|temp)|domestic.*(temp|supply)/i, types: ['AI', 'AV'], value: true },
  tank_sp: { re: /(tank|dhw|domestic|call).*(set\s*point|stpt|\bsp\b)/i, types: ['AV'] },
  lead: { re: /\blead\b(?!.*(time|delay|hours))/i, types: ['MSV', 'BV', 'AV', 'BO'] },
  recirc: { re: /recirc|circulat/i, types: ['BO', 'BV', 'BI', 'MSV'] },
  // Commons Raypak VERSA IC (dev 202001, through its BACnet gateway) and the HWS controller (dev 201110).
  // The VERSA names its points SUPPLY / TARGET / OUTLET / INLET / FIRE RATE / ACTIVE ERROR, often shortened.
  sys_supply: { re: /(system|sys)\.?\s*(supply|sup\b|hws)(?!.*(set|\bsp\b|stpt|target))|^supply( temp(erature)?)?$/i, types: ['AI', 'AV'], value: true },
  sys_sp: { re: /target( temp(erature)?)?|(system|sys)\.?\s*(supply|sup\b).*(set|\bsp\b|stpt)|^supply\s*(set\s*point|sp|stpt)$/i, types: ['AV', 'AI'] },
  bldg_supply: { re: /to (bldg|building|commons)|(bldg|building|commons)\.?\s*(supply|sup\b|hws)|^(hw|hot water|heating water)\s*(supply|sup\b)|\bhws\b/i, types: ['AI', 'AV'], value: true, not: /boil|blr|lead|outlet|set|\bsp\b|stpt/i },
  // HWS controller (201110) graphic says "From building"; its point may just be named HW return / HWR.
  bldg_return: { re: /from (bldg|building|commons)|(bldg|building|commons)\.?\s*(return|ret\b|hwr)|(system|sys)\.?\s*(return|ret\b|hwr)|^(hw|hot water|heating water)\s*(return|ret\b)|\bhwr\b/i, types: ['AI', 'AV'], value: true, not: /boil|blr|lead|inlet/i },
  blr_hws: { re: /(boiler|blr|boil)\.?\s*(hws|supply|outlet|out\b)|lead blr outlet|^outlet( temp(erature)?)?$|\boutlet temp/i, types: ['AI', 'AV'], value: true },
  blr_hwr: { re: /(boiler|blr|boil)\.?\s*(hwr|return|inlet|in\b)|lead blr inlet|^inlet( temp(erature)?)?$|\binlet temp/i, types: ['AI', 'AV'], value: true },
  flow: { re: /flow(?!.*(switch|sw\b|status|error|override))/i, types: ['AI', 'AV'], value: true },
  pump: { re: /(boiler|blr|boil).*(pump|circ)(?!.*(runtime|hours|speed|delay))/i, types: ['BO', 'BV', 'BI', 'MSV', 'AV', 'AI'] },
  fire: { re: /mod(ulation)?\s*(rate|%|level)?$|mod(ulation)?\s*rate|firing( rate)?|fire\s*(rate|%)|burner\s*(rate|output|%)/i, types: ['AI', 'AV'] },
  // VERSA lifetime ignition cycles (signed 16-bit, rolls over negative); read as a counter.
  cycles: { re: /cycles?\b|cycle count/i, types: ['AI', 'AV'], not: /history|runtime|hours|pump|per\b/i },
  err: { re: /(error|alarm|fault) code|active (error|fault)|boiler alarm|lockout|^error$/i, types: ['AI', 'AV', 'MSV', 'MSI'], not: /history|\d\s*$/i }
};
/* One boiler's points, by the number the BAS gives it. A pump is named after
   its boiler ("Boiler 1 Pump Status"), so pump points never stand for the
   boiler itself. Names that only say "HW Boiler 1" count for the first heating
   boiler, but a plain "Boiler 1" belongs to domestic hot water. */
const NOT_BOILER = /pump|\bp-?\d|circ|hwp/i;
function boilerPats(no, heatNo) {
  const q = k => `(boiler|blr|b)[\\s#-]*0?${k}\\b`, H = '(?=.*(\\bhw\\b|hhw|heating))';
  const mk = (f, types, not) => ({ re: [new RegExp(f(q(no)), 'i'), ...(heatNo ? [new RegExp('^' + H + '.*(' + f(q(heatNo)) + ')', 'i')] : [])], types, not: not ? new RegExp(NOT_BOILER.source + '|' + not, 'i') : NOT_BOILER });
  return {
    cmd: mk(B => `${B}.*(req|request|enable|cmd|command|start|call)|(req|request|enable|cmd|call).*${B}`, ['BO', 'BV']),
    status: mk(B => `${B}.*(status|sts|firing|\\bon\\b|proof|run|flame)|(status|firing|flame).*${B}`, ['BI', 'BV', 'MSV'], 'alarm|fail|runtime|hours'),
    fire: mk(B => `${B}.*(fire|firing|mod|rate|%|signal|output)`, ['AO', 'AV', 'AI'], 'hours|runtime|temp'),
    alarm: mk(B => `${B}.*(alarm|fault|fail|lockout|trip)`, ['BI', 'BV', 'MSV', 'AV'])
  };
}
const BPAT = {};
[['hwplant', HEAT_UNITS, true], ['dhw', DHW_UNITS, false]].forEach(([kind, units, heat]) => units.forEach((no, i) => {
  for (const [k, p] of Object.entries(boilerPats(no, heat ? i + 1 : 0))) (BPAT[kind] = BPAT[kind] || {})[`b${i + 1}_${k}`] = p;
}));

/* ---------------- the club's BAS equipment ---------------- */
const ZONE_NAMES = {
  101002: 'Library (AHU-2 zone 2)', 101004: 'AHU-2 zone 4 (master)', 101003: 'AHU-2 zone 3 (slave)',
  101014: 'AHU-3 zone 4 (master)', 101015: 'AHU-3 zone 5 (slave)',
  101021: 'AHU-4 zone 1', 101022: 'Centennial Lounge and Hall B (AHU-4 zone 2)', 101023: "President's Lounge (AHU-4 zone 3, master)",
  101024: 'AHU-4 zone 4 (slave to 4-3)', 101025: 'Employee Breakroom (AHU-4 zone 5)',
  101033: "Men's Locker Room (AHU-5 zone 3)", 101034: 'Ladies Card Room (AHU-5 zone 4, confirm)', 101035: "Men's Grill (AHU-5 zone 5, slave to 10-1)",
  101036: 'Ladies Mixed Grill (AHU-5 zone 6)', 101037: 'Hall Lower Level (AHU-5 zone 7)', 101038: "Men's Mixed Grill (AHU-5 zone 8, slave to 10-2)",
  101041: "Men's Grill (AHU-10 zone 1, master)", 101042: "Men's Mixed Grill (AHU-10 zone 2, master)"
};
const fcu = (n, dev, name, building, verify) => ({ id: `fcu.${dev}`, kind: 'fcu', dev, tag: `FCU-${n}`, name, building, verify: !!verify });
const EQUIP = [
  fcu(1, 201081, 'Youth Center', 'Family & Teen Center', true),
  fcu(2, 201082, 'Laundry', 'Fitness Center', true),
  fcu(3, 201083, 'Pool Side Cafe', 'Pool Pavilion', true),
  fcu(4, 201084, 'Pastry', 'Clubhouse'),
  fcu(5, 201085, 'Commons Entry', 'Fitness Center', true),
  fcu(6, 201086, 'West Studio', 'Fitness Center'),
  fcu(7, 201087, 'Main Gym', 'Fitness Center'),
  fcu(8, 201088, 'Gym Office', 'Fitness Center'),
  fcu(9, 201089, 'Gym North Studio', 'Fitness Center', true),
  Object.assign(fcu(10, 101090, 'Pool Kitchen', 'Pool Pavilion', true), { alt: 201090 }),
  fcu(11, 101091, 'Main Grill Kitchen', 'Clubhouse'),
  fcu(12, 101092, 'Main Grill Kitchen', 'Clubhouse', true),
  fcu(13, 101093, 'Main Grill Kitchen', 'Clubhouse'),
  // Exhaust fans. EF-7 to EF-11 share the New Wing controller 201099; the
  // rest are found by name on whatever device carries them.
  { id: 'ef.201099-7', kind: 'ef', dev: 201099, match: /\bEF[\s-]*0?7\b/i, tag: 'EF-7', name: "Men's Locker Room", building: 'Clubhouse' },
  { id: 'ef.201099-8', kind: 'ef', dev: 201099, match: /\bEF[\s-]*0?8\b/i, tag: 'EF-8', name: 'New wing exhaust', building: 'Clubhouse' },
  { id: 'ef.201099-9', kind: 'ef', dev: 201099, match: /\bEF[\s-]*0?9\b/i, tag: 'EF-9', name: 'Restrooms', building: 'Clubhouse' },
  { id: 'ef.201099-10', kind: 'ef', dev: 201099, match: /\bEF[\s-]*10\b/i, tag: 'EF-10', name: 'New wing exhaust', building: 'Clubhouse' },
  { id: 'ef.201099-11', kind: 'ef', dev: 201099, match: /\bEF[\s-]*11\b/i, tag: 'EF-11', name: 'New wing exhaust', building: 'Clubhouse' },
  { id: 'ef.any-5', kind: 'ef', dev: null, match: /\bEF[\s-]*0?5\b/i, tag: 'EF-5', name: 'Restrooms (attic, Greenheck SQ-130)', building: 'Clubhouse' },
  { id: 'ef.any-6', kind: 'ef', dev: null, match: /\bEF[\s-]*0?6\b/i, tag: 'EF-6', name: 'Exhaust', building: 'Clubhouse' },
  { id: 'ef.any-12', kind: 'ef', dev: null, match: /\bEF[\s-]*12\b|dryer/i, tag: 'EF-12', name: 'Dryer booster', building: 'Fitness Center' },
  { id: 'ef.120-mech', kind: 'ef', dev: 120, tag: 'EF-MR', name: 'Mechanical room exhaust', building: 'Central Plant', fixed: { temp: 'AI 2009', cmd: 'BO 2009' } },
  // Refrigeration temps that ride on AHU controllers (Compass walk-in display).
  { id: 'ref.101105-8', kind: 'ref', dev: 101105, tag: 'WI-FRZ', name: 'Lower level walk-in freezer', building: 'Clubhouse', fixed: { temp: 'AI 8' }, hi: 10 },
  { id: 'ref.101105-9', kind: 'ref', dev: 101105, tag: 'WI-CLR', name: 'Lower level walk-in cooler', building: 'Clubhouse', fixed: { temp: 'AI 9' }, hi: 41 },
  { id: 'ref.101105-10', kind: 'ref', dev: 101105, tag: 'WI-BEER', name: 'Beer cooler', building: 'Clubhouse', fixed: { temp: 'AI 10' }, hi: 41 },
  { id: 'ref.101107-8', kind: 'ref', dev: 101107, tag: 'REF-2', name: 'Main kitchen refrigerator ("Freezer 2" on the BAS)', building: 'Clubhouse', fixed: { temp: 'AI 8' }, hi: 41 },
  // Zones with known device numbers. Other zone controllers show up from the scan.
  { id: 'zone.101031', kind: 'zone', dev: 101031, ahu: 101105, tag: 'Z-5-1', name: 'Vegetable Prep (AHU-5 zone 1)', building: 'Clubhouse' },
  { id: 'zone.101032', kind: 'zone', dev: 101032, ahu: 101105, tag: 'Z-5-2', name: "Ladies' Locker Room (AHU-5 zone 2)", building: 'Clubhouse' },
  // Multizone zone controllers, numbered by the AHU they hang on. Device ranges
  // match the Global Controller schedule zones (AHU-2 1 to 8, AHU-3 9 to 13,
  // AHU-4 14 to 18, AHU-5 19 to 26, AHU-10 32 to 33). Room names come later
  // from the Compass Quickview; rename on the floor plan meanwhile.
  // These are every zone controller in the Compass device table (BACtalk
  // tblDevices, MS/TP net 101). Names from the Main and Lower Level
  // Quickviews (10/12 and 10/28) where known; (M) master, (S) slave.
  ...[[101102, 'AHU-2', 2, 101001, 8], [101103, 'AHU-3', 3, 101011, 5], [101104, 'AHU-4', 4, 101021, 5], [101105, 'AHU-5', 5, 101031, 8], [101110, 'AHU-10', 10, 101041, 2]]
    .flatMap(([ahu, at, an, d0, n]) => Array.from({ length: n }, (_, i) => d0 + i).filter(d => d !== 101031 && d !== 101032)
      .map(d => ({ id: `zone.${d}`, kind: 'zone', dev: d, ahu, tag: `Z-${an}-${d - d0 + 1}`, name: ZONE_NAMES[d] || `${at} zone ${d - d0 + 1}`, building: 'Clubhouse' }))),
  // Boilers
  { id: 'blr.heat', kind: 'hwplant', devs: [120, 201110], only: /hw|hot water|heating|boiler|blr|\bb[\s-]?[1-4]\b|pump|outside|outdoor|\boat\b|reset/i, exclude: /dhw|domestic|tank|water heater|storage|recirc|commons|versa|lead blr/i, tag: 'HW plant', name: `Heating boilers ${HEAT_UNITS.join(' and ')}`, building: 'Central Plant' },
  { id: 'dhw', kind: 'dhw', devs: [120, 201110], only: /dhw|domestic|tank|water heater|storage|recirc/i, also: { dev: 120, re: /\b(boiler|blr|b)[\s#-]*0?[12]\b/i, not: /\bhw\b|hhw|heating|commons|raypak|versa/i }, tag: 'DHW', name: `Domestic hot water (Boilers ${DHW_UNITS.join(' and ')}, tank)`, building: 'Clubhouse' },
  { id: 'blr.commons', kind: 'raypak', devs: [202001, 201110], exclude: /dhw|domestic|tank|history|runtime/i, tag: 'B-C1', name: 'Commons Raypak (Mech 101)', building: 'Commons' }
];
// Devices the plant monitor already reads point by point; the scanner skips
// their bulk object lists. AHU controllers are read by ahu.<dev> mapping.
const PLANT_DEVS = new Set([120, 5001, 505002]);
const AHU_DEVS = new Set([101101, 101102, 101103, 101104, 101105, 101106, 101107, 101109, 101110, 101111, 201101]);

/* AHU point names on the Alerton AZ60 pages -> plant.js ahu.<dev>.<key>.
   Hot deck roles are claimed first, and the cold deck / supply patterns skip
   anything that says hot deck, so a "Hot Deck Supply Air Temp" can no longer
   land on the cold deck and leave the hot deck blank. */
const SP_WORD = /set\s*point|stpt|\bsp\b|\bspt\b|setpt/i;
const AHU_PAT = [
  ['occ', /^\s*occ(upied|upancy)?\s*(status|state)?\s*$/i, ['BV', 'BI']], // the plain status before anything that only mentions it
  ['occ', /^(?!.*(set\s*point|stpt|offset|force)).*(\bocc(upied)?\b|system mode)/i, ['BV', 'BI', 'MSV']],
  ['fan_cmd', /^(?!.*(alarm|fail|delay|hours|runtime)).*(supply fan.*(cmd|command|start|enable|s\/s)|\bsf\b.*(cmd|enable|s\/s)|^\s*(supply fan|sf)\s*$)/i, ['BO', 'BV']],
  ['fan_status', /^(?!.*(cmd|command|alarm|fail|delay|hours|runtime|exh|return|\bef\b|\brf\b)).*(supply fan.*(status|sts|proof|proven)|\bsf\b.*(sts|status|proof)|\bsfs\b|^\s*fan (status|proof))/i, ['BI', 'BV']],
  ['fan_status', FAN_PROOF_RE, ['BI'], false, FAN_PROOF_NOT],
  ['fan_status', FAN_PROOF_RE, ['BV'], false, FAN_PROOF_NOT],
  ['fan_fail', FAN_FAIL_RE, ['BI', 'BV'], false, FAN_FAIL_NOT],
  ['hd_sp', new RegExp(`(${HOT_DECK.source}).*(${SP_WORD.source})|(${SP_WORD.source}).*(${HOT_DECK.source})`, 'i'), ['AV'], false, /reset|limit|\bhi\b|\blo\b|warm\s*up|warmup|manual|startup/i],
  ['cd_sp', new RegExp(`(${COLD_DECK.source}).*(${SP_WORD.source})|(${SP_WORD.source}).*(${COLD_DECK.source})|(supply|discharge|\bsa\b|\bda\b).*(${SP_WORD.source})|clg.*sat.*sp|current supply temp.*\\bsp\\b`, 'i'), ['AV'], false, new RegExp(`${HOT_DECK.source}|reset|limit|\\bhi\\b|\\blo\\b|warm\\s*up|warmup|manual|startup|low limit`, 'i')],
  ['hd', new RegExp(`${HOT_DECK.source}`, 'i'), ['AI', 'AV'], true],
  ['cd', new RegExp(`${COLD_DECK.source}|supply\\s*(air\\s*)?t(emp)?\\b|discharge\\s*(air\\s*)?t(emp)?\\b|\\bsat\\b|\\bdat\\b`, 'i'), ['AI', 'AV'], true, HOT_DECK],
  ['mat', /mixed air(?!.*(low limit|limit))|\bmat\b|\bma\s*t(emp)?\b/i, ['AI', 'AV'], true],
  ['chw_vlv', /^(?!.*(status|feedback|\bfb\b|alarm|request|\breq\b)).*(chw|chilled|cool(ing)?|clg).*(valve|vlv)/i, ['AO', 'AV']],
  ['hw_vlv', /^(?!.*(status|feedback|\bfb\b|alarm|request|\breq\b)).*(hw|hot water|heat(ing)?|htg|reheat).*(valve|vlv)/i, ['AO', 'AV']],
  ['oa_min', /(oa|osa|outside air|damper).*(min(imum)?\b|min pos)|min(imum)?\s*(oa|osa|outside air|damper|pos)/i, ['AV']],
  ['oa_dmp', /^(?!.*(min(imum)?\b|max(imum)?\b|\blimit|speed|stroke|time|alarm)).*((oa|osa|outside air|fresh air|econ(omizer)?|mixed air).*(damper|dmpr|dmp)|^\s*econ(omizer)?\s*(output|signal|%)?\s*$)/i, ['AO', 'AV']],
  ['chw_req', /chilled water req|chw req|needs chilled|cooling req/i, ['BV', 'BI']],
  ['hw_req', /hot water req|hw req|heating req/i, ['BV', 'BI']],
  ['oat', /outside air t|outdoor air t|\boat\b|\bosa\s*t(emp)?\b|^\s*(oa|osa|outdoor|outside)\s*(temp)?\s*$/i, ['AI', 'AV'], true],
  ['space', /space\s*t|return air t|\brat\b|\bra\s*t(emp)?\b/i, ['AI', 'AV'], true],
  ['sf_hours', /(sf|fan).*(runtime|run time|hours)/i, ['AV']],
  ['filter_dp', /filter.*(dp|press|diff)/i, ['AI', 'AV']],
  ['clg_sig', /(highest|max)?\s*cool(ing)?\s*(signal|demand|request %)/i, ['AV', 'AI']],
  ['htg_sig', /(highest|max)?\s*heat(ing)?\s*(signal|demand|request %)/i, ['AV', 'AI']]
];

/* ---------------- discovered devices -> equipment ---------------- */
function guessKind(dev, name, pts) {
  const n = (name || '').toLowerCase();
  if (/fcu|fan coil/.test(n)) return 'fcu';
  if (/\bef\b|exhaust/.test(n)) return 'ef';
  if (/freez|cooler|walk/.test(n)) return 'ref';
  if (pts.some(p => /damper/i.test(p.name)) && pts.some(p => /space|zone|room/i.test(p.name))) return 'zone';
  return 'other';
}
function allEquip() {
  const known = new Set(EQUIP.flatMap(e => e.devs ? e.devs : e.dev ? [e.dev] : []));
  const devs = db.prepare('SELECT * FROM bas_devices ORDER BY dev').all(), seen = new Set(devs.map(d => d.dev));
  // A unit whose number was a guess (alt) uses the other number once only that one answers.
  const out = EQUIP.map(e => e.alt && seen.has(e.alt) && !seen.has(e.dev) ? Object.assign({}, e, { dev: e.alt, verify: false }) : e);
  out.forEach(e => { if (e.alt && e.dev === e.alt) known.add(e.alt); });
  for (const d of devs) {
    if (known.has(d.dev) || PLANT_DEVS.has(d.dev) || AHU_DEVS.has(d.dev)) continue;
    const pts = db.prepare('SELECT obj, name FROM bas_points WHERE dev=?').all(d.dev);
    const kind = guessKind(d.dev, d.name, pts);
    out.push({ id: `dev.${d.dev}`, kind, dev: d.dev, tag: d.name || `Dev ${d.dev}`, name: d.model || 'Found on the BAS', building: '', discovered: true });
  }
  return out;
}

/* ---------------- mapping ---------------- */
function mapEquip(e, ptsByDev, overrides) {
  const roles = (ROLES[e.kind] || ROLES.other).map(r => r[0]);
  const m = {};
  const ov = overrides[e.id] || {};
  for (const role of roles) if (ov[role]) m[role] = ov[role];
  if (e.fixed) for (const [role, obj] of Object.entries(e.fixed)) if (!m[role]) m[role] = { dev: e.dev, obj };
  // candidate objects
  let cands = [];
  if (e.devs) for (const d of e.devs) cands.push(...(ptsByDev[d] || []).map(p => Object.assign({ dev: d }, p)));
  else if (e.dev != null) cands = (ptsByDev[e.dev] || []).map(p => Object.assign({ dev: e.dev }, p));
  const al = e.also; // names that belong here on one controller only
  if (e.only) cands = cands.filter(p => e.only.test(p.name) || (al && p.dev === al.dev && al.re.test(p.name) && !al.not.test(p.name)));
  if (e.exclude) cands = cands.filter(p => !e.exclude.test(p.name));
  else if (e.match) for (const [d, pts] of Object.entries(ptsByDev)) for (const p of pts) if (e.match.test(p.name)) cands.push(Object.assign({ dev: +d }, p));
  if (e.match && e.dev != null) cands = cands.filter(p => e.match.test(p.name));
  if (e.fixed && !e.match && Object.keys(e.fixed).length) cands = []; // fixed-object entries don't guess
  const used = new Set(Object.values(m).map(x => x.dev + ':' + x.obj));
  for (const role of roles) {
    if (m[role]) continue;
    const pat = (BPAT[e.kind] || {})[role] || PAT[role]; if (!pat) continue;
    const hit = pickPoint(pat, cands, used);
    if (hit) { m[role] = { dev: hit.dev, obj: hit.obj, auto: true }; used.add(hit.dev + ':' + hit.obj); }
  }
  return m;
}
/* One role's point among the candidates: each name pattern in turn (most
   specific first), and within it the preferred object types first. A point
   whose value is outside the role's believable range is passed over. */
function pickPoint(pat, cands, used) {
  const res = Array.isArray(pat.re) ? pat.re : [pat.re];
  const order = pat.prefer || [null];
  const inRange = p => !pat.range || p.value == null || (p.value >= pat.range[0] && p.value <= pat.range[1]);
  for (const re of res) for (const ty of order) {
    const hit = cands.find(p => {
      const t = p.obj.split(' ')[0];
      return !used.has(p.dev + ':' + p.obj) && pat.types.includes(t) && (ty == null || t === ty) && re.test(p.name || '') &&
        !(pat.not && pat.not.test(p.name || '')) && !(pat.value && NOT_VALUE.test(p.name || '')) && inRange(p);
    });
    if (hit) return hit;
  }
  return null;
}
function mapAhu(dev, pts) {
  const m = {}, used = new Set();
  for (const [key, re, types, isVal, not] of AHU_PAT) {
    if (m[key]) continue; // a more specific name already matched
    const hit = pts.find(p => !used.has(p.obj) && types.includes(p.obj.split(' ')[0]) && re.test(p.name) && !(not && not.test(p.name)) && !(isVal && NOT_VALUE.test(p.name)));
    if (hit) { m[key] = hit.obj; used.add(hit.obj); }
  }
  return m;
}
function overridesAll() {
  const o = {};
  for (const r of db.prepare('SELECT * FROM bas_map').all()) (o[r.eid] = o[r.eid] || {})[r.role] = r.obj ? { dev: r.dev, obj: r.obj, manual: true } : null;
  return o;
}

/* ---------------- ingest ---------------- */
const OBJ_RE = /^(AI|AO|AV|BI|BO|BV|MSV|MSI|MSO)\s+\d+$/;
function ingest(body) {
  const devices = Array.isArray(body.devices) ? body.devices : [];
  if (!devices.length || devices.length > 300) throw new Error('Send 1 to 300 devices');
  const now = iso();
  const tsOf = t => t && !isNaN(Date.parse(t)) ? iso(new Date(t)) : now;
  const upDev = db.prepare(`INSERT INTO bas_devices (dev, name, model, vendor, address, points, last_seen) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(dev) DO UPDATE SET name=COALESCE(NULLIF(excluded.name,''),name), model=COALESCE(NULLIF(excluded.model,''),model),
    vendor=COALESCE(NULLIF(excluded.vendor,''),vendor), address=COALESCE(NULLIF(excluded.address,''),address), points=excluded.points, last_seen=excluded.last_seen`);
  const upPt = db.prepare(`INSERT INTO bas_points (dev, obj, name, value, text, units, ts) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(dev, obj) DO UPDATE SET name=COALESCE(NULLIF(excluded.name,''),name), value=excluded.value, text=excluded.text,
    units=COALESCE(NULLIF(excluded.units,''),units), ts=excluded.ts`);
  let n = 0;
  const touched = new Set();
  db.transaction(() => {
    for (const d of devices) {
      const dev = parseInt(d.dev, 10); if (!(dev >= 0 && dev < 4194303)) continue;
      const pts = Array.isArray(d.points) ? d.points.slice(0, 5000) : [];
      const t = tsOf(d.ts || body.ts);
      for (const p of pts) {
        const [obj, name, value, units] = Array.isArray(p) ? p : [p.obj, p.name, p.value, p.units];
        if (!OBJ_RE.test(String(obj || ''))) continue;
        const v = typeof value === 'boolean' ? (value ? 1 : 0) : num(value);
        const txt = v == null && value != null ? String(value).slice(0, 60) : null;
        upPt.run(dev, String(obj), String(name || '').slice(0, 80), v, txt, String(units || '').slice(0, 24), t); n++;
      }
      const cnt = db.prepare('SELECT COUNT(*) c FROM bas_points WHERE dev=?').get(dev).c;
      upDev.run(dev, String(d.name || '').slice(0, 80), String(d.model || '').slice(0, 80), String(d.vendor || '').slice(0, 60), String(d.address || '').slice(0, 60), cnt, t);
      touched.add(dev);
    }
  })();
  const mapped = writeReadings(touched) + writeHotWater(touched);
  return { devices: touched.size, points: n, readings: mapped };
}

/* Heating hot water and boilers for the Plant drawing: the plant gateway has
   no boiler points, so the HW plant equipment (blr.heat, mapped by name or by
   a manager) feeds the plant keys. Gateway readings win when they are fresh. */
const HW_KEYS = { hws: 'hws', hwr: 'hwr', hw_pump: 'hw_pump', b1_fire: 'boiler1_fire', b2_fire: 'boiler2_fire',
  b1_status: 'boiler1_on', b2_status: 'boiler2_on', b1_alarm: 'boiler1_err', b2_alarm: 'boiler2_err' };
const HW_KEY_SET = new Set(Object.values(HW_KEYS));
function hwMap(byDev) {
  byDev = byDev || pointsByDev();
  const e = EQUIP.find(x => x.id === 'blr.heat'), m = mapEquip(e, byDev, overridesAll()), out = {};
  for (const [role, key] of Object.entries(HW_KEYS)) {
    const r = m[role]; if (!r) continue;
    const p = (byDev[r.dev] || []).find(x => x.obj === r.obj); if (!p || p.value == null) continue;
    out[key] = { dev: r.dev, obj: r.obj, name: p.name, value: p.value, ts: p.ts };
  }
  // boiler fire: with no firing-rate point, a running status shows as 60%
  return out;
}
function writeHotWater(touched) {
  const e = EQUIP.find(x => x.id === 'blr.heat');
  if (![...touched].some(d => e.devs.includes(d))) return 0;
  const m = hwMap(pointsByDev());
  const last = db.prepare('SELECT ts, text FROM plant_readings WHERE key=? ORDER BY ts DESC LIMIT 1');
  const ins = db.prepare('INSERT INTO plant_readings (ts, key, value, text) VALUES (?,?,?,?)');
  const fresh = Date.now() - 15 * 60000;
  let n = 0;
  for (const [key, r] of Object.entries(m)) {
    const prev = last.get(key);
    if (prev && prev.text !== 'bas' && Date.parse(prev.ts) > fresh) continue; // gateway owns it
    ins.run(r.ts || iso(), key, r.value, 'bas'); n++;
  }
  return n;
}
function pointsByDev(devs) {
  const out = {};
  const rows = devs ? db.prepare(`SELECT * FROM bas_points WHERE dev IN (${[...devs].map(() => '?').join(',')})`).all(...devs) : db.prepare('SELECT * FROM bas_points').all();
  for (const r of rows) (out[r.dev] = out[r.dev] || []).push(r);
  return out;
}
const RPK_DEVS = [202001, 201110];
const rpkKey = (dev, obj) => `rpk.${dev}.${String(obj).replace(/\s+/g, '_')}`;
const ptKey = (dev, obj) => `pt.${dev}.${String(obj).replace(/\s+/g, '_')}`;
const ptKeyFor = (dev, obj) => (RPK_DEVS.includes(+dev) ? rpkKey : ptKey)(dev, obj);
/* Values the HVAC PC read directly (after a change), between scans. */
function directReads(list) {
  const up = db.prepare('UPDATE bas_points SET value=?, ts=? WHERE dev=? AND obj=?');
  const ins = db.prepare('INSERT INTO plant_readings (ts, key, value, text) VALUES (?,?,?,?)');
  db.transaction(() => { for (const r of list) {
    const v = num(r && r.value), dev = parseInt(r && r.device, 10), obj = String((r && r.object) || ''); if (v == null || !OBJ_RE.test(obj)) continue;
    const t = iso(); if (!up.run(v, t, dev, obj).changes) continue;
    const k = ptKeyFor(dev, obj); PT_LAST.set(k, { v, t: Date.parse(t) }); ins.run(t, k, v, null);
  } })();
}
const PT_LAST = new Map();
const ROLE_SRC = new Map();
let roleSrcLoaded = false;
function roleSrc(key) {
  if (!roleSrcLoaded) { roleSrcLoaded = true; for (const r of db.prepare('SELECT * FROM bas_role_src').all()) ROLE_SRC.set(r.key, r); }
  return ROLE_SRC.get(key) || null;
}
// Called before a reading's new row is written. On the first sight of a key,
// its history is kept when the newest stored value matches the point now
// mapped (same point as before); otherwise its history starts now.
/* The name matching used for fan coils and zones before 12/22, kept only to
   tell which readings move to another point with the new matching. */
const LEGACY = {
  roles: { fcu: ['occ', 'fan_cmd', 'fan_status', 'space_sp', 'space', 'sat', 'chw_vlv', 'hw_vlv', 'rh'], zone: ['occ', 'space_sp', 'space', 'sat', 'damper', 'htg', 'clg'] },
  pat: {
    occ: { re: /\bocc(upied|upancy)?\b|command mode|system mode/i, types: ['BV', 'BI', 'MSV'], not: /set\s*point|stpt|offset|\bsp\b/i },
    fan_cmd: { re: /fan.*(cmd|command|start|enable|s\/s)|\bsf\b.*(cmd|c\/s)/i, types: ['BO', 'BV'] },
    fan_status: { re: /fan.*(status|sts|proof|proven)|\bsf\b.*(sts|status)/i, types: ['BI', 'BV'] },
    space_sp: { re: /(space|zone|room|occ|eff|active).*(set\s*point|stpt|\bsp\b)|^(set\s*point|stpt)$/i, types: ['AV'] },
    space: { re: /space\s*t|zone\s*t|room\s*t|\bspace\b|\bznt\b|wall sensor/i, types: ['AI', 'AV'], value: true },
    sat: { re: SAT_RE, types: ['AI', 'AV'], value: true, not: SAT_NOT },
    chw_vlv: { re: /(chw|chilled|cool(ing)?|clg).*(valve|vlv)/i, types: ['AO', 'AV'] },
    hw_vlv: { re: /(hw|hot water|heat(ing)?|htg|reheat).*(valve|vlv)/i, types: ['AO', 'AV'] },
    rh: { re: /humid|\brh\b/i, types: ['AI', 'AV'], value: true },
    damper: { re: /damper|dmpr/i, types: ['AO', 'AV'], not: /min(imum)?\b|max(imum)?\b|vent|set\s*point|stpt|\bsp\b|limit|feedback|\bfb\b|alarm|desired/i },
    htg: { re: /(heat(ing)?|htg).*(signal|demand|%)/i, types: ['AV'] },
    clg: { re: /(cool(ing)?|clg).*(signal|demand|%)/i, types: ['AV'] }
  }
};
let LEGACY_CACHE = null;
// undefined: the reading did not exist before 12/22; null: it had no point.
function legacyPick(key) {
  const m = key.match(/^((fcu|zone)\.\d+)\.(\w+)$/); if (!m) return undefined;
  const roles = LEGACY.roles[m[2]]; if (!roles.includes(m[3])) return undefined;
  if (!LEGACY_CACHE || Date.now() - LEGACY_CACHE.t > 60e3) LEGACY_CACHE = { t: Date.now(), map: {} };
  if (!(m[1] in LEGACY_CACHE.map)) {
    const e = EQUIP.find(x => x.id === m[1]); const out = {};
    if (e) {
      const ov = overridesAll()[e.id] || {}, pts = (pointsByDev([e.dev])[e.dev] || []).map(p => Object.assign({ dev: e.dev }, p)), used = new Set();
      for (const r of roles) if (ov[r]) { out[r] = ov[r]; used.add(ov[r].dev + ':' + ov[r].obj); }
      for (const r of roles) {
        if (out[r]) continue; const pat = LEGACY.pat[r];
        const hit = pts.find(p => !used.has(p.dev + ':' + p.obj) && pat.types.includes(p.obj.split(' ')[0]) && pat.re.test(p.name) && !(pat.not && pat.not.test(p.name)) && !(pat.value && NOT_VALUE.test(p.name)));
        if (hit) { out[r] = { dev: hit.dev, obj: hit.obj }; used.add(hit.dev + ':' + hit.obj); }
      }
    }
    LEGACY_CACHE.map[m[1]] = out;
  }
  return LEGACY_CACHE.map[m[1]][m[3]] || null;
}
function noteSrc(key, ref) {
  const s = roleSrc(key);
  if (s && s.dev === ref.dev && s.obj === ref.obj) return;
  let since = iso();
  if (!s) {
    // First sight since 12/22: the history is the point's own when the
    // matching used before 12/22 picked the same point.
    const was = legacyPick(key);
    if (was === undefined || (was && was.dev === ref.dev && was.obj === ref.obj)) since = '';
  }
  const r = { key, dev: ref.dev, obj: ref.obj, since };
  db.prepare(`INSERT INTO bas_role_src (key, dev, obj, since) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET dev=excluded.dev, obj=excluded.obj, since=excluded.since`).run(key, ref.dev, ref.obj, since);
  ROLE_SRC.set(key, r);
}
// Copy mapped values into plant_readings (trends + alarms).
function writeReadings(touched) {
  if (!touched.size) return 0;
  const byDev = pointsByDev();
  const ov = overridesAll();
  const ins = db.prepare('INSERT INTO plant_readings (ts, key, value, text) VALUES (?,?,?,?)');
  let n = 0;
  db.transaction(() => {
    for (const e of allEquip()) {
      const m = mapEquip(e, byDev, ov);
      for (const [role, ref] of Object.entries(m)) {
        if (!ref || !touched.has(ref.dev)) continue;
        const p = (byDev[ref.dev] || []).find(x => x.obj === ref.obj); if (!p || p.value == null) continue;
        if (e.kind === 'fcu' || e.kind === 'zone') noteSrc(`${e.id}.${role}`, ref);
        ins.run(p.ts || iso(), `${e.id}.${role}`, ...sensors.store(`${e.id}.${role}`, p.value)); n++;
      }
    }
    for (const dev of touched) {
      if (!AHU_DEVS.has(dev)) continue;
      const pts = byDev[dev] || [], am = mapAhu(dev, pts), o = ov['ahu.' + dev] || {};
      for (const key of new Set([...Object.keys(am), ...Object.keys(o)])) {
        if (o[key] === null) continue;
        const use = o[key] ? o[key].obj : am[key];
        const p = pts.find(x => x.obj === use); if (!p || p.value == null) continue;
        ins.run(p.ts || iso(), `ahu.${dev}.${key}`, ...sensors.store(`ahu.${dev}.${key}`, p.value)); n++;
      }
    }
    // Every other controller: every numeric point, kept when it moves (analog
    // over a small deadband, any binary change) and at least every 30 minutes,
    // so any point on any device can be trended without storing each scan.
    for (const dev of touched) {
      if (RPK_DEVS.includes(dev)) continue;
      for (const p of byDev[dev] || []) {
        const v = num(p.value); if (v == null) continue;
        const k = ptKey(dev, p.obj), last = PT_LAST.get(k), t = Date.parse(p.ts || iso()) || Date.now();
        // 12/22: 735k rows a day filled the disk; store on a real change, at least hourly.
        const bin = /^(BI|BO|BV|MSV|MSI|MSO)\b/.test(p.obj), db = bin ? 0 : Math.max(0.5, Math.abs(v) * 0.02);
        if (last && Math.abs(v - last.v) <= db && t - last.t < 60 * 60000) continue;
        PT_LAST.set(k, { v, t }); ins.run(p.ts || iso(), k, v, null); n++;
      }
    }
    // Commons Raypak: every numeric point on the VERSA and the HWS controller, so
    // any of them can be trended on Plant > Commons Raypak.
    for (const dev of RPK_DEVS) {
      if (!touched.has(dev)) continue;
      // Same rule as other points (12/21: every point every scan filled the 1 GB disk):
      // kept when it moves past a small deadband, any binary change, and at least every 15 min.
      for (const p of byDev[dev] || []) {
        const v = num(p.value); if (v == null) continue;
        const k = rpkKey(dev, p.obj), last = PT_LAST.get(k), t = Date.parse(p.ts || iso()) || Date.now();
        const bin = /^(BI|BO|BV|MSV|MSI|MSO)\b/.test(p.obj), db = bin ? 0 : Math.max(0.1, Math.abs(v) * 0.003);
        if (last && Math.abs(v - last.v) <= db && t - last.t < 15 * 60000) continue;
        PT_LAST.set(k, { v, t }); ins.run(p.ts || iso(), k, v, null); n++;
      }
    }
  })();
  return n;
}

/* ---------------- BAS trend logs (12/11) ----------------
   The scanner's "trends" mode reads the trend-log buffers kept in the
   controllers (BACnet ReadRange) and posts them here. Each log is matched to
   the equipment role (and HW plant key) of the point it records, and its
   records fill the history only where Clubhouse IQ has no reading of its own
   within half a scan of that time, so a log can be sent again safely. */
const HIST_DAYS = 90;
function historyKeys() {
  const byDev = pointsByDev(), ov = overridesAll(), out = {};
  const add = (dev, obj, key) => { if (dev == null || !obj) return; (out[dev + ':' + obj] = out[dev + ':' + obj] || new Set()).add(key); };
  for (const e of allEquip()) {
    const m = mapEquip(e, byDev, ov);
    for (const [role, r] of Object.entries(m)) if (r) add(r.dev, r.obj, `${e.id}.${role}`);
    if (e.id === 'blr.heat') for (const [role, key] of Object.entries(HW_KEYS)) if (m[role]) add(m[role].dev, m[role].obj, key);
  }
  for (const dev of AHU_DEVS) {
    const pts = byDev[dev] || [], am = mapAhu(dev, pts), o = ov['ahu.' + dev] || {};
    for (const key of new Set([...Object.keys(am), ...Object.keys(o)])) {
      if (o[key] === null) continue;
      add(dev, o[key] ? o[key].obj : am[key], `ahu.${dev}.${key}`);
    }
  }
  for (const dev of RPK_DEVS) for (const p of byDev[dev] || []) add(dev, p.obj, rpkKey(dev, p.obj));
  for (const [dev, pts] of Object.entries(byDev)) if (!RPK_DEVS.includes(+dev)) for (const p of pts) add(+dev, p.obj, ptKey(+dev, p.obj));
  return out;
}
function ingestHistory(body) {
  const logs = Array.isArray(body && body.logs) ? body.logs.slice(0, 500) : [];
  const keysFor = historyKeys();
  const now = Date.now(), oldest = now - HIST_DAYS * 864e5;
  const near = db.prepare('SELECT 1 FROM plant_readings WHERE key=? AND ts>=? AND ts<=? LIMIT 1');
  const ins = db.prepare('INSERT INTO plant_readings (ts, key, value, text) VALUES (?,?,?,?)');
  const upLog = db.prepare(`INSERT INTO bas_trendlogs (dev, log, name, src_dev, src_obj, keys, first_ts, last_ts, records, added, seen) VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(dev, log) DO UPDATE SET name=excluded.name, src_dev=excluded.src_dev, src_obj=excluded.src_obj, keys=excluded.keys,
      first_ts=CASE WHEN bas_trendlogs.first_ts IS NULL OR excluded.first_ts < bas_trendlogs.first_ts THEN excluded.first_ts ELSE bas_trendlogs.first_ts END,
      last_ts=CASE WHEN bas_trendlogs.last_ts IS NULL OR excluded.last_ts > bas_trendlogs.last_ts THEN excluded.last_ts ELSE bas_trendlogs.last_ts END,
      records=excluded.records, added=bas_trendlogs.added+excluded.added, seen=excluded.seen`);
  const out = { logs: 0, matched: 0, records: 0, added: 0, unmatched: [] };
  db.transaction(() => {
    for (const L of logs) {
      const dev = parseInt(L.dev, 10), log = String(L.log || '').slice(0, 24);
      if (!Number.isFinite(dev) || !log) continue;
      const sdev = L.src_dev != null && Number.isFinite(parseInt(L.src_dev, 10)) ? parseInt(L.src_dev, 10) : dev;
      const sobj = String(L.src_obj || '').slice(0, 24);
      const keys = [...(keysFor[sdev + ':' + sobj] || [])].filter(k => validKey(k) || k.startsWith('ahu.') || HW_KEY_SET.has(k));
      const gap = Math.max(60, Math.min(900, parseInt(L.interval, 10) || 300)) * 500; // half the log interval, in ms
      let first = null, last = null, n = 0, added = 0;
      for (const rec of Array.isArray(L.records) ? L.records : []) {
        if (!Array.isArray(rec)) continue;
        const t = Date.parse(rec[0]), v = num(rec[1]);
        if (!Number.isFinite(t) || v == null || !Number.isFinite(v) || t < oldest || t > now + 600e3) continue;
        n++;
        const ts = new Date(t).toISOString();
        if (!first || ts < first) first = ts; if (!last || ts > last) last = ts;
        for (const k of keys) {
          if (near.get(k, new Date(t - gap).toISOString(), new Date(t + gap).toISOString())) continue;
          ins.run(ts, k, v, 'trend'); added++;
        }
      }
      upLog.run(dev, log, String(L.name || '').slice(0, 80), sdev, sobj, keys.join(','), first, last, n, added, iso());
      out.logs++; out.records += n; out.added += added;
      if (keys.length) out.matched++; else out.unmatched.push(`${dev} ${log} ${String(L.name || '').slice(0, 40)} (logs ${sdev} ${sobj})`);
    }
  })();
  out.unmatched = out.unmatched.slice(0, 60);
  try { require('./trendlog').redo(logs, keysFor); } catch (e) { /* hourly history catches up later */ }
  return out;
}
// What history the controllers' trend logs gave each key, for the trend panels.
function trendlogSummary() {
  return db.prepare('SELECT dev, log, name, src_dev, src_obj, keys, first_ts, last_ts, records, added, seen FROM bas_trendlogs ORDER BY dev, log').all();
}

/* ---------------- views ---------------- */
const KEY_RE = /^(fcu|ef|ref|zone|dev|blr|rpk|pt|ahu)\.[\w-]+\.\w+$|^dhw\.\w+$/;
function validKey(k) { return KEY_RE.test(k); }
/* Calculated discharge air for a multizone zone (12/15). A multizone zone
   damper mixes the air handler's hot deck and cold deck, and the BAS shows it
   as % hot, so the air leaving into the zone is about
   cold deck + (hot deck - cold deck) x damper / 100. Used only where the
   zone controller has no discharge air sensor of its own, and always marked
   as calculated. All three readings must be within 20 minutes of each other. */
const CALC_SKEW = 20 * 60000;
const tempOk = t => t != null && t > 20 && t < 160;
function satCalc(e, v) {
  if (!e || e.kind !== 'zone' || !e.ahu) return null;
  const d = v[`${e.id}.damper`], hd = v[`ahu.${e.ahu}.hd`], cd = v[`ahu.${e.ahu}.cd`];
  if (!d || !hd || !cd) return null;
  const dv = num(d.value), h = num(hd.value), c = num(cd.value);
  if (dv == null || dv < 0 || dv > 100 || !tempOk(h) || !tempOk(c)) return null;
  const ts = [d.ts, hd.ts, cd.ts].map(t => Date.parse(t)).filter(Number.isFinite);
  if (ts.length < 3 || Math.max(...ts) - Math.min(...ts) > CALC_SKEW) return null;
  return { value: Math.round((c + (h - c) * dv / 100) * 10) / 10, ts: new Date(Math.min(...ts)).toISOString() };
}
// The same, over time, for the trend charts: bucket averages of the damper
// joined to the newest hot and cold deck bucket at or before it (within 20 min).
function satCalcSeries(dev, since, until, bucket) {
  const e = allEquip().find(x => x.id === `zone.${dev}`);
  if (!e || !e.ahu) return [];
  const q = db.prepare(`SELECT (CAST(strftime('%s', ts) AS INTEGER) / ${bucket}) * ${bucket} b, AVG(value) v
    FROM plant_readings WHERE key=? AND ts>=? AND ts<=? AND value>-100 GROUP BY b ORDER BY b`);
  const from = iso(new Date(Date.parse(since) - CALC_SKEW));
  const dmp = q.all(`${e.id}.damper`, since, until), hd = q.all(`ahu.${e.ahu}.hd`, from, until), cd = q.all(`ahu.${e.ahu}.cd`, from, until);
  if (!dmp.length || !hd.length || !cd.length) return [];
  const at = (rows, b) => { let lo = 0, hi = rows.length - 1, r = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (rows[m].b <= b) { r = rows[m]; lo = m + 1; } else hi = m - 1; } return r && b - r.b <= CALC_SKEW / 1000 ? r.v : null; };
  const out = [];
  for (const r of dmp) {
    const h = at(hd, r.b), c = at(cd, r.b);
    if (r.v < 0 || r.v > 100 || !tempOk(h) || !tempOk(c)) continue;
    out.push([r.b * 1000, Math.round((c + (h - c) * r.v / 100) * 10) / 10]);
  }
  return out;
}
function equipment(v) {
  v = v || {};
  const out = allEquip().map(e => {
    const roles = ROLES[e.kind] || ROLES.other, x = {}; let ts = '';
    roles.forEach(([r]) => { const rd = v[`${e.id}.${r}`]; x[r] = rd ? num(rd.value) : null; if (rd && rd.ts > ts) ts = rd.ts; });
    if (e.kind === 'ef') fanproof.dropOld(x, r => (v[`${e.id}.${r}`] || {}).ts, ts, fanproof.EF_ROLES);
    if (e.kind === 'fcu') fanproof.dropOld(x, r => (v[`${e.id}.${r}`] || {}).ts, ts);
    // An unplugged or missing sensor is not a temperature (sensors.js).
    const bad = e.kind === 'fcu' || e.kind === 'zone' || e.kind === 'other' ? sensors.clean(e.id, x, v) : null;
    // Discharge air: the unit's own sensor when one is mapped, else the calculated mix.
    let sat_src = null, sat_ts = null, sp_calc = false;
    // Fan coils with no heating or cooling setpoint point of their own: worked
    // out from the occupied setpoint and the offsets, as the controller does.
    if (e.kind === 'fcu' && x.space_sp != null && (x.htg_sp == null || x.clg_sp == null)) {
      if (x.htg_sp == null && x.htg_off != null) { x.htg_sp = Math.round((x.space_sp - x.htg_off) * 10) / 10; sp_calc = true; }
      if (x.clg_sp == null && x.clg_off != null) { x.clg_sp = Math.round((x.space_sp + x.clg_off) * 10) / 10; sp_calc = true; }
    }
    if (e.kind === 'fcu' || e.kind === 'zone') {
      const rd = v[`${e.id}.sat`];
      if (x.sat != null) { sat_src = 'sensor'; sat_ts = rd ? rd.ts : null; }
      else { const c = satCalc(e, v); if (c) { x.sat_calc = c.value; sat_src = 'calc'; sat_ts = c.ts; } }
    }
    return { id: e.id, kind: e.kind, ahu: e.ahu || null, dev: e.dev != null ? e.dev : (e.devs ? e.devs[0] : null), devs: e.devs || null, tag: e.tag, name: e.name, building: e.building, verify: !!e.verify, discovered: !!e.discovered, hi: e.hi || null, values: x, ts: ts || null, sat_src, sat_ts, sp_calc, bad: bad || undefined };
  });
  // A slave zone follows its master: no sensor of its own, so the master's room is its room.
  const by = Object.fromEntries(out.map(e => [e.id, e]));
  for (const e of out) { const m = by[sensors.masterId(e.id)]; if (m) e.follows = { id: m.id, tag: m.tag, name: m.name, space: m.values.space, space_sp: m.values.space_sp, ts: m.ts }; }
  return out;
}
/* Supply air far too hot for a closed HW valve: over 95°F, 15°F over the
   room, and 10°F over the unit's own heating supply setpoint when it has
   one, with the HW valve at 5% or less for the last 15 minutes. */
function hwLeak(e, x) {
  if (x.hw_vlv == null || x.hw_vlv > 5 || x.sat == null || x.sat <= 95 || x.dehum >= 1 || x.fan_cmd === 0) return false;
  if (x.sat < 20 || x.sat > 200) return false; // a failed sensor, not air
  if (x.space != null && x.sat - x.space < 15) return false;
  if (x.sa_htg_sp != null && x.sat < x.sa_htg_sp + 10) return false;
  const since = iso(new Date(Date.now() - 15 * 60000));
  const r = db.prepare('SELECT COUNT(*) n, MAX(value) mx, MIN(ts) t0 FROM plant_readings WHERE key=? AND ts>=?').get(`${e.id}.hw_vlv`, since);
  return !!(r && r.n >= 2 && r.mx <= 5 && Date.now() - Date.parse(r.t0) >= 9 * 60000);
}
/* Raypak short cycling. Prefer the VERSA's cycle counter (change over the last
   hour, 16-bit rollover handled). Without it, count off-to-on edges in the
   firing rate, which at the 5-minute scan only catches the slower cycles. */
const CYCLE_MAX = 6;
function raypakCycles(id) {
  const since = iso(new Date(Date.now() - 3600e3));
  const rows = k => db.prepare('SELECT ts, value FROM plant_readings WHERE key=? AND ts>=? AND value IS NOT NULL ORDER BY ts').all(`${id}.${k}`, since);
  let peak = null; for (const r of rows('blr_hws')) if (peak == null || r.value > peak) peak = r.value;
  const cy = rows('cycles');
  if (cy.length >= 2 && Date.parse(cy[cy.length - 1].ts) - Date.parse(cy[0].ts) >= 40 * 60000) {
    let d = Math.round(cy[cy.length - 1].value - cy[0].value);
    if (d < 0) d += 65536;
    if (d >= 0 && d < 1000) return { n: Math.round(d * 3600e3 / (Date.parse(cy[cy.length - 1].ts) - Date.parse(cy[0].ts))), src: 'counter', peak };
  }
  const fr = rows('fire'); let n = 0, prev = null, last = '';
  for (const r of fr) { if (r.ts === last) continue; last = r.ts; const on = r.value > 2; if (prev === false && on) n++; prev = on; }
  return fr.length >= 6 ? { n, src: 'fire', peak } : null;
}
function hits(v) {
  const out = [], now = Date.now();
  for (const e of equipment(v)) {
    if (!e.ts || now - Date.parse(e.ts) > STALE_MIN * 60000) continue;
    const x = e.values, add = (r, level, title, detail, persist) => out.push({ id: `${e.id}.${r}`, level, eq: e.tag, title, detail, persist: persist || 0 });
    const sensorBad = t => t != null && (t < 10 || t > 120);
    if (e.kind === 'fcu' || e.kind === 'zone') {
      if (e.kind === 'fcu') fanproof.hits(x, e.tag, e.name, 'fcu').forEach(h => out.push({ id: `${e.id}.${h.r}`, level: h.level, eq: e.tag, title: h.title, detail: h.detail, persist: h.persist }));
      const sh = sensors.hit(e.id, e.tag, e.name, v); if (sh) out.push(sh);
      // A slave runs on its master's room and setpoint, so only the master can be off setpoint.
      if (x.space != null && x.occ !== 0 && !e.follows) {
        // Against the heating and cooling setpoints in use when the unit has them, else the one setpoint.
        const band = x.htg_sp != null && x.clg_sp != null && x.htg_sp <= x.clg_sp ? [x.htg_sp, x.clg_sp, 4] : x.space_sp != null ? [x.space_sp, x.space_sp, 5] : null;
        if (band && (x.space - band[1] > band[2] || band[0] - x.space > band[2])) {
          const over = x.space > band[1], d = over ? x.space - band[1] : band[0] - x.space;
          add('temp', 'warn', `${e.tag} space ${Math.round(d)}°F ${over ? 'over' : 'under'} setpoint`, `${e.name}: ${f1(x.space)}°F against ${band[0] === band[1] ? f1(band[0]) + '°F' : (over ? 'cooling setpoint ' + f1(band[1]) : 'heating setpoint ' + f1(band[0])) + '°F'}.`, 10);
        }
      }
      if (x.chw_vlv >= 95 && x.sat != null && x.sat > 62 && x.fan_status !== 0 && !(x.dehum >= 1) && !(x.hw_vlv > 20)) add('nocool', 'warn', `${e.tag} CHW valve wide open, supply ${f1(x.sat)}°F`, x.chwst != null && x.chwst > 60 ? `${e.name}. Chilled water reaching the unit is ${f1(x.chwst)}°F, so there is no cooling to give: check the chiller or PHX and the CHW pump.` : `${e.name}. The coil isn't cooling: check CHW flow, isolation valves, actuator, or an override holding the valve.`, 10);
      // Hot air with the HW valve closed (12/22, FCU-2: 123°F supply, HW 0%, CW 99%):
      // hot water is getting through a valve that reads shut. Only once the
      // valve has read closed for 15 minutes, so a coil still cooling down
      // after the valve closes is left alone.
      if (e.kind === 'fcu' && hwLeak(e, x)) add('hwleak', 'warn', `${e.tag} supply air ${f1(x.sat)}°F with the HW valve closed`,
        `${e.name}. The HW valve reads ${Math.round(x.hw_vlv)}%${x.chw_vlv != null ? ` and the CW valve ${Math.round(x.chw_vlv)}%` : ''}${x.sa_htg_sp != null ? `, heating supply setpoint ${f1(x.sa_htg_sp)}°F` : ''}${x.space != null ? `, room ${f1(x.space)}°F` : ''}. Hot water is getting through: the HW valve may be passing or stuck open, its actuator may not be closing, or it is held open by hand. Feel the HW return at the coil; hot means flow. Also check the supply air sensor.`);
      if (e.kind === 'fcu' && x.hw_vlv >= 95 && x.sat != null && x.sat < 75 && x.fan_status !== 0 && x.occ !== 0 && !(x.dehum >= 1) && !(x.chw_vlv > 20)) add('noheat', 'warn', `${e.tag} HW valve wide open, supply ${f1(x.sat)}°F`, x.hwst != null && x.hwst < 100 ? `${e.name}. Heating water reaching the unit is ${f1(x.hwst)}°F: check the boilers and the HW pump.` : `${e.name}. The coil isn't heating: check HW flow, isolation valves, the actuator, air in the coil, or an override holding the valve.`, 10);
    }
    if (e.kind === 'hwplant' || e.kind === 'dhw') for (const n of [1, 2]) {
      if (x[`b${n}_alarm`] >= 1) add(`b${n}alarm`, 'warn', `${e.kind === 'dhw' ? 'DHW boiler' : 'Heating boiler'} ${(e.kind === 'dhw' ? DHW_UNITS : HEAT_UNITS)[n - 1]} in alarm`, `${e.name}. Read the code on the boiler's own display before resetting it.`);
    }
    if (e.kind === 'dhw' && x.tank != null && x.tank > 20 && x.tank < 110) add('tank', 'critical', `DHW tank at ${f1(x.tank)}°F`, 'Domestic hot water is below 110°F. Check that a boiler is firing and the lead boiler is not locked out.');
    if (e.kind === 'raypak' && x.err >= 1 && !(x.fire > 2)) add('err', 'critical', `Commons Raypak error ${Math.round(x.err)}`, `Boiler holding off with error ${Math.round(x.err)}${x.flow != null ? `, flow ${f1(x.flow)} gpm` : ''}. Error 59 on this boiler was a flow error (broken pump coupler, Nov 14).`);
    if (e.kind === 'raypak') { const c = raypakCycles(e.id); const lim = c && c.src === 'counter' ? CYCLE_MAX : 3; if (c && c.n > lim) add('cycling', 'warn', `${e.tag} short cycling: ${c.n} ${c.src === 'counter' ? 'cycles' : 'starts seen'} in the last hour`,
      `${e.name}. ${c.src === 'counter' ? 'The VERSA cycle counter shows' : 'Firing rate samples show'} more than ${lim} burner starts an hour${c.peak != null ? `; boiler outlet peaked at ${f1(c.peak)}°F` : ''}. Check boiler flow and outlet minus inlet while firing (over 25-30°F is low flow), whether it modulates down before shutting off, and the on/off differential.`); }
    if (e.kind === 'ef') fanproof.hits(fanproof.efView(x), e.tag, e.name, 'ef').forEach(h => out.push({ id: `${e.id}.${h.r}`, level: 'warn', eq: e.tag, title: h.title, detail: h.detail, persist: h.persist }));
    if (e.kind === 'ref' && x.temp != null && e.hi != null) {
      if (sensorBad(x.temp) && x.temp > 120) add('sensor', 'warn', `${e.tag} sensor reads ${f1(x.temp)}°F`, `${e.name}. Check the sensor.`);
      else if (x.temp > e.hi + 10) add('hot', 'critical', `${e.tag} at ${f1(x.temp)}°F`, `${e.name} is ${Math.round(x.temp - e.hi)}°F over its ${e.hi}°F limit. Check the box and move product if it's real.`);
      else if (x.temp > e.hi) add('hot', 'warn', `${e.tag} at ${f1(x.temp)}°F`, `${e.name} is over its ${e.hi}°F limit. Could be defrost; check again in 30 minutes.`);
    }
  }
  return out;
}

/* ---------------- routes ---------------- */
function mount(app, auth, { keyOk, evaluate, prune }) {
  const canSee = req => req.user.role !== 'staff';
  const isMgr = req => ['admin', 'manager'].includes(req.user.role);

  app.post('/api/plant/bas/history', (req, res) => {
    if (!keyOk(req)) return res.status(401).json({ error: 'Bad or missing plant key' });
    try { const r = ingestHistory(req.body || {}); res.json(Object.assign({ ok: true }, r)); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
  app.get('/api/plant/bas/trendlogs', auth, (req, res) => {
    if (!canSee(req)) return res.status(403).json({ error: 'Not available for department staff' });
    res.json({ logs: trendlogSummary() });
  });
  app.post('/api/plant/bas', (req, res) => {
    if (!keyOk(req)) return res.status(401).json({ error: 'Bad or missing plant key' });
    try { const r = ingest(req.body || {}); require('./watchdog').seen('scanner'); evaluate(); prune(); res.json(Object.assign({ ok: true }, r)); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
  app.get('/api/plant/bas', auth, (req, res) => {
    if (!canSee(req)) return res.status(403).json({ error: 'Not available for department staff' });
    const devs = db.prepare('SELECT * FROM bas_devices ORDER BY dev').all();
    res.json({ devices: devs, roles: ROLES, known: EQUIP.map(e => ({ id: e.id, dev: e.dev, tag: e.tag, verify: !!e.verify })) });
  });
  app.get('/api/plant/bas/:dev', auth, (req, res) => {
    if (!canSee(req)) return res.status(403).json({ error: 'Not available for department staff' });
    const dev = parseInt(req.params.dev, 10);
    res.json({ device: db.prepare('SELECT * FROM bas_devices WHERE dev=?').get(dev) || null,
      points: db.prepare('SELECT obj, name, value, text, units, ts FROM bas_points WHERE dev=? ORDER BY obj').all(dev) });
  });
  // Air handler point check (12/14): for each AHU, which roles found a point,
  // which are missing, and the points that look like a deck, damper or valve
  // but were not used, so a manager can see why a reading is blank.
  app.get('/api/plant/ahu-audit', auth, (req, res) => {
    if (!canSee(req)) return res.status(403).json({ error: 'Not available for department staff' });
    let AH = []; try { AH = require('./plant').AHUS; } catch (e) {}
    let ctl = []; try { ctl = require('./controls').ahuControls(); } catch (e) {}
    const byDev = pointsByDev(), ov = overridesAll();
    const want = mz => ['fan_cmd', 'fan_status', 'cd', 'cd_sp', 'mat', 'chw_vlv', 'oa_dmp', 'oa_min', 'space'].concat(mz ? ['hd', 'hd_sp', 'hw_vlv'] : []);
    const LOOKS = /deck|supply|discharge|damper|dmpr|valve|vlv|mixed|\bsat\b|\bdat\b|\bmat\b|econ|fan|\bsf|status|proof|proven|air\s*flow|current\s*sw/i;
    const out = AH.map(a => {
      const pts = byDev[a.dev] || [], am = mapAhu(a.dev, pts), o = ov['ahu.' + a.dev] || {}, roles = {};
      for (const k of new Set([...Object.keys(am), ...Object.keys(o)])) {
        if (o[k] === null) continue; const obj = o[k] ? o[k].obj : am[k], p = pts.find(x => x.obj === obj);
        roles[k] = p ? { obj, name: p.name, value: p.value, ts: p.ts, manual: !!o[k] } : null;
      }
      const used = new Set(Object.values(roles).filter(Boolean).map(r => r.obj));
      const dev = db.prepare('SELECT name, last_seen, points FROM bas_devices WHERE dev=?').get(a.dev) || null;
      return { dev: a.dev, tag: a.tag, name: a.name, mz: !!a.mz, device: dev, points: pts.length, roles,
        missing: want(a.mz).filter(k => !roles[k]),
        unused: pts.filter(p => !used.has(p.obj) && LOOKS.test(p.name || '')).map(p => ({ obj: p.obj, name: p.name, value: p.value })).slice(0, 40),
        controls: ctl.filter(c => c.ahu === a.dev).map(c => ({ role: c.role, label: c.label, obj: c.obj, point: c.point, manual: c.manual, current: c.current })) };
    });
    let gw = null; try { gw = require('./controls').gatewayStatus ? require('./controls').gatewayStatus() : null; } catch (e) {}
    res.json({ ahus: out, gateway: gw });
  });
  // Fan coil point check (12/22): for every fan coil, which reading came from
  // which BAS point, which readings found none, readings whose value doesn't
  // look right for what they are, and the unused points that look like a
  // setpoint, temperature, valve or fan, so a wrong or blank reading can be
  // fixed on the unit's sheet. Also flags a controller whose own name points
  // to a different fan coil number.
  app.get('/api/plant/fcu-audit', auth, (req, res) => {
    if (!canSee(req)) return res.status(403).json({ error: 'Not available for department staff' });
    const byDev = pointsByDev(), ov = overridesAll();
    const LOOKS = /set\s*point|stpt|\bsp\b|temp|valve|vlv|fan|\bsf|status|proof|proven|current\s*sw|air\s*flow|water|occ|mode|speed|humid|\brh\b|discharge|supply|output|signal|demand/i;
    const ODD = { '°F': [30, 120], '%': [-1, 101] };
    const out = allEquip().filter(e => e.kind === 'fcu').map(e => {
      const m = mapEquip(e, byDev, ov), pts = byDev[e.dev] || [], roles = {}, odd = [];
      for (const [k, label, u] of ROLES.fcu) {
        const r = m[k]; if (!r) continue;
        const p = pts.find(x => x.obj === r.obj) || (byDev[r.dev] || []).find(x => x.obj === r.obj);
        roles[k] = { obj: r.obj, dev: r.dev, name: p ? p.name : '', value: p ? p.value : null, ts: p ? p.ts : null, manual: !!r.manual };
        const lim = (PAT[k] && PAT[k].range) || ODD[u];
        if (p && p.value != null && lim && k !== 'space' && (p.value < lim[0] || p.value > lim[1])) odd.push(k);
        if (k === 'space' && p && p.value != null && (p.value < 10 || p.value > 120)) odd.push(k);
      }
      const used = new Set(Object.values(roles).map(r => r.dev + ':' + r.obj));
      const dv = db.prepare('SELECT name, model, last_seen, points FROM bas_devices WHERE dev=?').get(e.dev) || null;
      const n = (e.tag.match(/\d+/) || [])[0], dn = dv && dv.name ? (dv.name.match(/fcu[\s#-]*0?(\d+)/i) || [])[1] : null;
      if (roles.htg_sp && roles.clg_sp && roles.htg_sp.value != null && roles.clg_sp.value != null && roles.htg_sp.value > roles.clg_sp.value) odd.push('htg_sp', 'clg_sp');
      return { id: e.id, tag: e.tag, name: e.name, dev: e.dev, verify: !!e.verify, device: dv, points: pts.length,
        name_mismatch: !!(n && dn && n !== dn), roles, odd: [...new Set(odd)],
        missing: ROLES.fcu.map(r => r[0]).filter(k => !roles[k]),
        unused: pts.filter(p => !used.has(e.dev + ':' + p.obj) && LOOKS.test(p.name || '')).map(p => ({ obj: p.obj, name: p.name, value: p.value, units: p.units })).slice(0, 60) };
    });
    res.json({ fcus: out, roles: ROLES.fcu });
  });
  // Commons Raypak: every point on both of its controllers, unfiltered, with
  // the trend key for each and which point feeds each role.
  app.get('/api/plant/raypak', auth, (req, res) => {
    if (!canSee(req)) return res.status(403).json({ error: 'Not available for department staff' });
    const byDev = pointsByDev(RPK_DEVS), e = allEquip().find(x => x.id === 'blr.commons');
    const map = e ? mapEquip(e, pointsByDev(), overridesAll()) : {};
    const devs = db.prepare(`SELECT dev, name, model FROM bas_devices WHERE dev IN (${RPK_DEVS.join(',')})`).all();
    const points = [];
    for (const dev of RPK_DEVS) for (const p of byDev[dev] || []) points.push({ dev, obj: p.obj, name: p.name, value: p.value, text: p.text, units: p.units, ts: p.ts, key: rpkKey(dev, p.obj) });
    res.json({ devices: devs, points, map, roles: ROLES.raypak });
  });
  // Points for one piece of equipment, with which object feeds each role.
  app.get('/api/plant/equip/:id', auth, (req, res) => {
    if (!canSee(req)) return res.status(403).json({ error: 'Not available for department staff' });
    const id = String(req.params.id);
    const ov = overridesAll();
    if (id.startsWith('ahu.')) {
      const dev = parseInt(id.slice(4), 10), pts = db.prepare('SELECT obj, name, value, text, units, ts FROM bas_points WHERE dev=? ORDER BY obj').all(dev);
      const am = mapAhu(dev, pts), o = ov[id] || {}, map = {};
      Object.keys(am).forEach(k => map[k] = { dev, obj: am[k], auto: true });
      Object.entries(o).forEach(([k, r]) => { if (r) map[k] = r; });
      return res.json({ id, map, points: pts.map(p => Object.assign({ dev }, p)) });
    }
    const e = allEquip().find(x => x.id === id); if (!e) return res.status(404).json({ error: 'Not found' });
    const byDev = pointsByDev();
    const map = mapEquip(e, byDev, ov);
    let pts = [];
    if (e.devs) for (const d of e.devs) pts.push(...(byDev[d] || []).map(p => Object.assign({ dev: d }, p)));
    else if (e.dev != null) pts = (byDev[e.dev] || []).map(p => Object.assign({ dev: e.dev }, p));
    else for (const r of Object.values(map)) if (r) { const p = (byDev[r.dev] || []).find(x => x.obj === r.obj); if (p) pts.push(Object.assign({ dev: r.dev }, p)); }
    if (e.only || e.exclude) pts = pts.filter(p => ((!e.only || e.only.test(p.name)) && (!e.exclude || !e.exclude.test(p.name))) || Object.values(map).some(r => r && r.dev === p.dev && r.obj === p.obj));
    if (e.dev != null && e.match) pts = pts.filter(p => e.match.test(p.name) || Object.values(map).some(r => r && r.obj === p.obj));
    if (e.fixed && e.dev === 120 && e.kind !== 'ef') pts = pts.filter(p => Object.values(e.fixed).includes(p.obj));
    // Exhaust fans (12/30): the controller names many points generically, so
    // matching on "EF-9" can find nothing. List a whole controller and let a
    // manager choose which one, or the fan could never be mapped by hand.
    if (e.kind === 'ef') {
      const used = Object.values(map).filter(Boolean), on = (r, p) => r.dev === p.dev && r.obj === p.obj;
      const dev = parseInt(req.query.dev, 10) || (used[0] && used[0].dev) || e.dev || 201099;
      const all = Object.entries(byDev).flatMap(([d, l]) => l.map(p => Object.assign({}, p, { dev: +d })));
      const hint = p => (e.match && e.match.test(p.name || '') ? 0 : /exh|\bef\b|ef[-_ ]?\d|fan/i.test(p.name || '') ? 1 : 2);
      const mine = all.filter(p => used.some(r => on(r, p)));
      const rest = all.filter(p => p.dev === dev && /^(BI|BO|BV|AI)\b/.test(p.obj) && !mine.includes(p)).sort((a, b) => hint(a) - hint(b));
      const names = Object.fromEntries(db.prepare('SELECT dev, name FROM bas_devices').all().map(d => [d.dev, d.name]));
      return res.json({ id, map, roles: ROLES.ef, dev, points: mine.concat(rest).slice(0, 1500),
        devices: Object.keys(byDev).map(Number).sort((a, b) => a - b).map(d => ({ dev: d, name: names[d] || '' })) });
    }
    res.json({ id, map, roles: ROLES[e.kind] || ROLES.other, points: pts.slice(0, 400) });
  });
  app.post('/api/plant/bas/map', auth, (req, res) => {
    if (!isMgr(req)) return res.status(403).json({ error: 'Managers and admins only' });
    const { eid, role, dev, obj } = req.body || {};
    if (!/^[\w.-]+$/.test(String(eid || '')) || !/^\w+$/.test(String(role || ''))) return res.status(400).json({ error: 'Bad equipment or role' });
    if (obj === undefined) db.prepare('DELETE FROM bas_map WHERE eid=? AND role=?').run(eid, role);
    else {
      if (obj !== null && !OBJ_RE.test(String(obj))) return res.status(400).json({ error: 'Object must look like AI 8' });
      db.prepare(`INSERT INTO bas_map (eid, role, dev, obj, by, at) VALUES (?,?,?,?,?,?)
        ON CONFLICT(eid, role) DO UPDATE SET dev=excluded.dev, obj=excluded.obj, by=excluded.by, at=excluded.at`)
        .run(eid, role, dev == null ? null : parseInt(dev, 10), obj, req.user.name || '', iso());
    }
    writeReadings(new Set(db.prepare('SELECT dev FROM bas_devices').all().map(r => r.dev)));
    res.json({ ok: true });
  });
}

module.exports = { mount, ptKeyFor, directReads, roleSrc, legacyPick, ptKey, pickPoint, PAT, satCalc, satCalcSeries, ingestHistory, trendlogSummary, equipment, hits, validKey, ROLES, EQUIP, ingest, hwMap, pointsByDev, allEquip, mapEquip, overridesAll, mapAhu, AHU_DEVS };
