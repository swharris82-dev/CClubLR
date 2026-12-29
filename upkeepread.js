/**
 * Reads the CSV files UpKeep exports (assets, work orders) and works out what
 * each line is: the kind of thing, the building it belongs to in this app, the
 * make and model written into the name, and which equipment record it may be.
 *
 * No database here, so it is easy to test. assets.js does the saving.
 */
const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const TZ = process.env.TZ_NAME || 'America/Chicago';

/* ---------------- CSV ---------------- */
function parseCsv(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += c;
  }
  if (q) throw new Error('The file ends in the middle of a quoted value. Export it again.');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  if (!rows.length) return { head: [], rows: [] };
  const head = rows.shift().map(clean);
  return { head, rows: rows.filter(r => r.some(x => clean(x))).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] == null ? '' : r[i]]))) };
}

function fileKind(head) {
  const has = h => head.includes(h);
  if (has('Asset ID') && has('Name')) return 'assets';
  if (has('ID') && has('Work Order #') && has('Work Order Title')) return 'workorders';
  return '';
}

/* ---------------- dates ---------------- */
// UpKeep writes club wall time: 10/09/2026 12:39:29 PM. The app stores UTC.
function wallToUtc(str) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?)?$/i.exec(clean(str));
  if (!m) return '';
  let h = +(m[4] || 12); const ap = (m[7] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  const want = Date.UTC(+m[3], m[1] - 1, +m[2], h, +(m[5] || 0), +(m[6] || 0));
  if (isNaN(want)) return '';
  const wall = t => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(t)).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  };
  let t = want; for (let i = 0; i < 3; i++) t += want - wall(t);
  return new Date(t).toISOString().slice(0, 19).replace('T', ' ');
}
function dateOnly(str) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(clean(str)) || null;
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(clean(str)) ? clean(str).slice(0, 10) : '';
}
const money = s => { const n = parseFloat(String(s || '').replace(/[$,\s]/g, '')); return isFinite(n) ? n : null; };

/* ---------------- what kind of thing is it ---------------- */
const KINDS = ['HVAC and plant', 'Refrigeration and ice', 'Kitchen and bar', 'Grounds equipment', 'Vehicles and carts', 'Fitness', 'Pool',
  'Computers and AV', 'Furniture and decor', 'Floors and ceilings', 'Doors, windows and roof', 'Lighting', 'Building and site', 'Renovation projects', 'Other'];
const RULES = [
  ['Renovation projects', /^(renovation|tuckpoint)\b/i],
  ['Refrigeration and ice', /^(refrigerator|freezer|walk-?in|evaporator|ice\b|ice &|glass chiller|kegerator|merchandiser|(condensing unit,? .*walk-?in)|avantco)|^hoshizaki|walk-in (cooler|freezer|beer)/i],
  ['HVAC and plant', /^(air handling|condensing unit|chiller|cooling tower|boiler|mini split|package unit|make ?up air|swamp cooler|exhaust fan(?! system)|heater|vfd|motor & pump|storage tank|domestic water heater|water heater|rooftop)/i],
  ['Pool', /^(pool cover|diving board|lifeguard|chemical controller|ultraviolet|resurface$)/i],
  ['Kitchen and bar', /^(oven|range|fryer|griddle|dishwasher|glass ?washer|mixer|meat slicer|disposal|booster heater|exhaust hood|exhaust fan system|custom hot line|dough|plate warmer|steakhouse|tilt skillet|vacuum sealer|warming|charbroiler|pizza oven|rotisserie|steamer|coffee|beverage machine|chafing|portable (bar|grill)|vulcan|.*margarita machine)/i],
  ['Computers and AV', /^(computer equipment|audio visual|security system)/i],
  ['Fitness', /^(aerobic|strength|reformer|blood pressure)/i],
  ['Vehicles and carts', /^(vehicle|trailer|forklift)/i],
  ['Grounds equipment', /^(mower|aerifer|blower|bunker rake|chipper|greens roller|loader|material handler|sod cutter|sprayer|spreader|sweeper|tamper|tractor|trencher|grinder|mechanic's lift|power washer|tire changing|hydraulic hose|string machine|equipment wash|chemical mixing|fuel|satellite controller|subsurface|bag storage)/i],
  ['Floors and ceilings', /^(flooring|acoustical)/i],
  ['Lighting', /^light fixture/i],
  ['Doors, windows and roof', /^(door|window(?! treatment)|nana wall|roof|overhead door|pocket door|moveable partition|siding|awning)/i],
  ['Furniture and decor', /^(furniture|window treatment|cabinetry|locker|mirror|retail display|pool table|shuffleboard|clock|ceiling fan)/i],
  ['Building and site', /^(asphalt|bridge|bunkers|cart path|greens,|tees|concrete|deck|fence|gate operator|laser level|resurface|windscreen|bubble|generator|elevator|water station)/i],
  ['Kitchen and bar', /^laundry equipment/i]
];
function kindOf(name) {
  if (/^laundry equipment/i.test(name)) return 'Building and site';
  for (const [k, re] of RULES) if (re.test(name)) return k;
  return 'Other';
}
// Lines written as future work (reseal the lot, refinish a floor) rather than
// a thing you can walk up to. They came from a replacement budget list.
const PROJECT = /\b(renovation|refurbish\w*|refinish|re-?decking|placeholder|on-?going|overlay|seal coat|resurface|laser level|reuphol\w*|tuckpoint|full replacement|phased replacement|fabric replacement|cushion replacement|hardwood replacement|computer replacement)\b/i;
const lineOf = name => PROJECT.test(name) ? 'project' : 'item';

/* ---------------- where is it ---------------- */
// UpKeep location names to the buildings this app already uses.
const PLACES = [
  [/teen center/i, 'Family & Teen Center'], [/the commons/i, 'Commons'],
  [/^(golf - course)/i, 'Grounds / Course'], [/cart barn/i, 'Cart Barn'],
  [/^golf\b/i, 'Golf Shop'], [/^gcm\b/i, 'Maintenance Shop'],
  [/poolside caf|pool kitchen|^aquatics/i, 'Pool Pavilion'], [/^fitness/i, 'Fitness Center'],
  [/^racquets|tennis/i, 'Indoor Tennis Center'], [/^site\b/i, 'Grounds / Course'],
  [/^ch\b|clubhouse/i, 'Clubhouse']
];
function buildingOf(place, name) {
  if (/\bbubble\b/i.test(name || '')) return 'Tennis Dome';
  for (const [re, b] of PLACES) if (re.test(place || '')) return b;
  return '';
}

/* ---------------- make and model from the name ---------------- */
const MAKES = [
  'Aaon', 'Accurate Tech', 'AgriMetal', 'Alto-Shaam', 'Amana', 'Amerikooler', 'Astra', 'Avantco', 'B&C Technologies', 'Babolat', 'BAC', 'Baldor', 'Bell & Gossett',
  'Beverage-Air', 'Blodgett', 'Bobcat', 'Bosch', 'Buffalo Turbine', 'Cambro', 'CaptiveAire', 'Carrier', 'Carter Hoffmann', 'Caterpillar', 'Champion Tuff Grills',
  'Chevrolet', 'Cleveland', 'Club Car', 'CMA', 'Continental', 'CPG', 'Culitek', 'Cushman', 'Daikin', 'Dakota', 'Datto/Kaseya', 'Delfield', 'Dell', 'Detroit',
  'Ditch Witch', 'E-Z-GO', 'Electrolux', 'Eleiko', 'Elkay', 'Everest', 'EVO', 'Exmark', 'Foley', 'Ford', 'Freemotion', 'Frymaster', 'Fujitsu', 'Garland', 'Generac',
  'Goodman', 'Greenheck', 'Grista', 'Grundfos', 'Hayward', 'Hobart', 'Honeywell', 'Hoshizaki', 'Hubbell', 'Husqvarna', 'Imperial', 'Jackson', 'Jacobsen', 'John Deere',
  'Kawneer', 'Kolpak', 'Komatsu', 'Krowne', 'Kubota', 'Landa', 'Larkin', 'Lely', 'Lennox', 'LG', 'Liebert', 'Life Fitness', 'Lochinvar', 'Manitowoc', 'Marley', 'Matrix',
  'Maximum Controls', 'Maytag', 'Metro', 'Mitsubishi', 'Montague', 'NCR', 'Nespresso', 'Noble', 'Nu-Vu', 'Olathe', 'Omcan', 'Pentair', 'Perlick', 'Precor', 'Ranger',
  'Rational', 'Raypak', 'Rheem', 'Russell', 'Ryan', 'Salsco', 'Salvajor', 'Samsung', 'Scotsman', 'Smithco', 'Southbend', 'Speck', 'Speed Queen', 'Stihl',
  'Structure Fitness', 'Taco', 'Technogym', 'Toro', 'Trane', 'Traulsen', 'Tru Turf', 'True', 'Turbo Air', 'Vacmaster', 'Ventrac', 'Victory', 'Vollrath', 'Vulcan',
  'Wacker', 'Watchguard', 'Wells', 'Whirlpool', 'Wood Stone', 'Yamaha', 'York'
];
const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function makeOf(name) {
  for (const m of MAKES) if (new RegExp('(^|[\\s,(])' + rx(m) + '($|[\\s,)])', /^(True|BAC|Ford|Wells|LG|Matrix|Victory|Imperial|Continental|EVO|Rational|Ranger|Noble|Metro|Detroit)$/.test(m) ? '' : 'i').test(name)) return m;
  return '';
}
// Only takes something that looks like a model number: letters and digits
// together, five or more characters. Never a size, a year or a count.
const NOT_MODEL = /^(\d+(lb|ton|hp|kw|gal|tap|x\d+)s?|\d+-(tap|well|face|light|lamp|piece)|\d{4})$/i;
function modelOf(name) {
  const tokens = clean(name).split(/[\s,()]+/).filter(t => /[a-z]/i.test(t) && /\d/.test(t) && t.replace(/[^a-z0-9]/gi, '').length >= 5 && /^[A-Za-z0-9/.-]+$/.test(t) && !NOT_MODEL.test(t));
  return tokens.length ? tokens[tokens.length - 1].toUpperCase() : '';
}

const displayName = raw => clean(String(raw || '').replace(/\*\*/g, '').replace(/[`\u200b]+/g, '')).replace(/\s*,\s*/g, ', ').replace(/[,\s]+$/, '');
const norm = s => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const tight = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function readAsset(r) {
  const name = displayName(r['Name']), place = clean(r['Location Name']);
  const st = clean(r['Status']).toLowerCase();
  const warn = [];
  const life = parseFloat(r['Useful Life (number)']);
  return {
    upkeep_id: clean(r['Asset ID']), raw_name: String(r['Name'] || ''), name, kind: kindOf(name), line: lineOf(name),
    make: clean(r['Manufacturer Name']) || makeOf(name), model: clean(r['Model']) || modelOf(name), serial: clean(r['Serial Number']),
    description: [clean(r['Description']), clean(r['Additional Information'])].filter(Boolean).join('. '),
    place, building: buildingOf(place, name),
    status: !st || st === 'operational' ? 'in_service' : /not|down|out|non/.test(st) ? 'out_of_service' : 'in_service', status_raw: clean(r['Status']),
    purchase_date: dateOnly(r['Purchase Date']), purchase_price: money(r['Purchase Price']), warranty_until: dateOnly(r['Warranty Expiration Date']),
    extra: [['Barcode', r['Barcode']], ['Category', r['Category']], ['Area', r['Area']], ['Parent asset', r['Parent Asset Name']], ['Parts', r['Parts Names']], ['Vendor', r['Vendor Assigned Names']],
      ['Useful life', life ? life + ' ' + clean(r['Useful Life (unit)']) : '']].filter(x => clean(x[1])).map(x => `${x[0]}: ${clean(x[1])}`).join('\n'),
    created: wallToUtc(r['Created At']), warn
  };
}

/* ---------------- work orders ---------------- */
const PRI = { high: 'high', medium: 'normal', low: 'low', none: 'normal', '': 'normal' };
const STAT = { open: 'open', 'in progress': 'in_progress', 'on hold': 'on_hold', complete: 'done', completed: 'done' };
const CAT = [
  ['Refrigeration', /\b(ice machine|refrigerator|freezer|cooler)\b/i], ['Kitchen', /\b(mixer|oven|fryer|soft serve|kitchen aid|dish)\b/i],
  ['Grounds', /\b(courts?|fence)\b/i], ['Electrical', /\b(outlet|electrical|lights?|picture light|fans?)\b/i],
  ['Plumbing', /\b(showers?|soap|steam|water damage|leak(s|ing)?)\b/i], ['Building', /\b(door|tile|ceiling|paint|flashing|windows?|hinge|entry)\b/i]
];
// Words in a request that say where it is, for when the location is blank or
// only names the department of the person who sent it.
const HINTS = [
  [/\b(ladies|men'?s|gentlemen'?s?) (locker|restroom|room)|locker ?room|steam room|showers?\b|parlor|garden room|mixed grill|skyline|north patio|centennial/i, 'Clubhouse'],
  [/pickleball|tennis court/i, 'Indoor Tennis Center']
];
function readWo(r) {
  const title = clean(r['Work Order Title']).slice(0, 160).trim(), desc = String(r['Work Order Description'] || '').trim().slice(0, 4000).trim();
  const text = (title + ' ' + desc).replace(/[\u2018\u2019]/g, "'");
  const place = clean(r['Location Name']).slice(0, 120).trim();
  let building = buildingOf(place, ''), placeNote = '';
  const hint = (HINTS.find(h => h[0].test(text)) || [])[1] || '';
  if (hint && (!place || /^gcm$/i.test(place)) && hint !== building) {
    placeNote = place ? `UpKeep lists the location as ${place}, but the text describes the ${hint.toLowerCase()}, so it is filed there.` : `UpKeep has no location. Filed under ${hint} from the wording.`;
    building = hint;
  }
  const ukCat = clean(r['Category']);
  const cat = /^electrical$/i.test(ukCat) ? 'Electrical' : ((CAT.find(c => c[1].test(title)) || CAT.find(c => c[1].test(text)) || [])[0] || 'General');
  const status = STAT[clean(r['Status']).toLowerCase()] || '';
  return {
    upkeep_id: clean(r['ID']), no: clean(r['Work Order #']), title, description: desc, category: cat, uk_category: ukCat,
    priority: PRI[clean(r['Priority']).toLowerCase()] || 'normal', uk_priority: clean(r['Priority']), status, uk_status: clean(r['Status']),
    building, place: placeNote && /^gcm$/i.test(place) ? '' : place, uk_place: place, place_note: placeNote, asset_name: clean(r['Asset Name']),
    requested_by: clean(r['Requested By']).slice(0, 80).trim(), created_by: clean(r['Created By']), assigned_to: clean(r['Assigned To']).slice(0, 80).trim(),
    due_date: dateOnly(r['Due Date']) || null, created_at: wallToUtc(r['Created On']), updated_at: wallToUtc(r['Updated On']),
    archived: /^yes$/i.test(clean(r['Archived Status']))
  };
}

/* ---------------- is it one of our equipment records ---------------- */
const FAM = [
  ['walkin', /walk-?in (cooler|freezer|beer)|^walk-?in\b/i], ['ice', /^ice (machine|&)|^hoshizaki/i], ['chiller', /^chiller\b/i], ['tower', /^cooling tower/i],
  ['dhw', /water heater/i], ['boiler', /^boiler/i], ['pump', /^motor & pump/i], ['package', /^package unit/i], ['ductless', /^mini split/i],
  ['mau', /^make ?up air/i], ['exhaust', /^exhaust (fan|hood)/i], ['air', /^(air handling unit|condensing unit)/i]
];
const UNIT_FAM = { chiller: 'chiller', tower: 'tower', boiler: 'boiler', dhw: 'dhw', pump: 'pump', package: 'package', ductless: 'ductless', walkin: 'walkin', ice: 'ice', ahu: 'air', split: 'air' };
const famOf = name => (FAM.find(f => f[1].test(name)) || [])[0] || '';
const tonsOf = s => { const m = /(\d+(?:\.\d+)?)\s*-?\s*ton\b/i.exec(s || ''); return m ? +m[1] : null; };
// 048 in CBA25UH-048 is 48,000 Btu/h, 4 tons.
function tonsFromModel(s) {
  const m = /(?:^|[^0-9])(018|024|030|036|042|048|060|090|120|360)(?![0-9])/.exec(String(s || ''));
  return m ? (+m[1] >= 90 ? +m[1] / 12 : +m[1] / 12) : null;
}
function unitFacts(u, profileKey) {
  let meta = {}; try { meta = typeof u.system_meta === 'string' ? JSON.parse(u.system_meta || '{}') || {} : u.system_meta || {}; } catch (e) {}
  const eq = u.equipment || [];
  const sample = /SAMPLE DATA/.test(u.notes || '');
  const text = [u.apt, u.notes, meta.model, meta.serves, meta.location, ...eq.map(e => e.component + ' ' + e.model)].filter(Boolean).join(' ');
  let fam = UNIT_FAM[profileKey] || '';
  if (/\bMAU\b|MUA|make-?up air/i.test(u.apt)) fam = 'mau';
  else if (/^(HOOD )?(EXHAUST|EF)\b/i.test(u.apt)) fam = 'exhaust';
  const makes = [u.manufacturer, ...eq.map(e => e.manufacturer), makeOf(text)].map(clean).filter(m => m && !/other|unknown|verify|\d/i.test(m));
  return { id: u.id, apt: u.apt, type: u.system_type, building: u.building || '', serves: meta.serves || '', fam, sample, makes: sample ? [] : makes,
    serials: eq.map(e => tight(e.serial)).filter(s => s.length >= 5 && !/^SAMPLE/.test(s)), models: tight(text), box: boxOf(`${u.apt} ${meta.box || ''} ${meta.serves || ''}`), tons: tonsOf(text) || tonsFromModel(text) };
}
// A freezer is never the cooler next to it.
const boxOf = s => /beer/i.test(s) ? 'beer' : /freezer/i.test(s) ? 'freezer' : /cooler/i.test(s) ? 'cooler' : '';
// The main building goes by three names in the app.
const site = b => ['Central Plant', 'Commons', 'Clubhouse'].includes(b) ? 'Clubhouse' : b;
const sameMake = (a, b) => { const x = tight(a), y = tight(b); return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x)); };

/* Compares every asset with every equipment record. Returns, per upkeep_id:
   { sure: unit, why } or { check: [{unit, why}] }. "Sure" needs a serial or
   model number in common, or the only chiller or cooling tower on both sides
   with no difference in make. Anything softer goes to a person. */
function matchUnits(assets, units) {
  const out = new Map();
  const count = (list, f) => list.filter(f).length;
  assets.forEach(a => {
    const fam = famOf(a.name); if (!fam && !a.serial) return;
    const tons = tonsOf(a.name), sure = [], maybe = [];
    units.forEach(u => {
      if (a.serial && tight(a.serial).length >= 5 && u.serials.includes(tight(a.serial))) return sure.push({ u, why: 'same serial number' });
      if (!fam || u.fam !== fam) return;
      const mk = a.make && u.makes.length ? u.makes.some(m => sameMake(m, a.make)) : null;
      if (mk === false) return;
      const why = []; let score = 0;
      if (a.model && tight(a.model).length >= 6 && u.models.includes(tight(a.model))) { sure.push({ u, why: 'same model number' }); return; }
      if (mk) { why.push('same make'); score += 3; }
      if (tons && u.tons) { if (Math.abs(tons - u.tons) > 0.6) return; why.push('same size'); score += 3; }
      if (fam === 'walkin' && boxOf(a.name) && u.box && boxOf(a.name) !== u.box) return;
      if (a.building && u.building && site(a.building) === site(u.building)) { why.push('same building'); score += 1; }
      // In another building only the same make and size together are worth asking about.
      else if (a.building && u.building && score < 6) return;
      if (['chiller', 'tower'].includes(fam) && count(assets, x => famOf(x.name) === fam) === 1 && count(units, x => x.fam === fam) === 1) { sure.push({ u, why: 'the only one on both lists' }); return; }
      if (fam === 'air' && score < 3) return;
      if (!why.length) why.push('same kind of equipment');
      maybe.push({ u, why: why.join(', '), score });
    });
    const pick = x => ({ unit_id: x.u.id, apt: x.u.apt, type: x.u.type || '', building: x.u.building, serves: x.u.serves, why: x.why });
    if (sure.length === 1) out.set(a.upkeep_id, { sure: pick(sure[0]) });
    else {
      const list = sure.concat(maybe.sort((x, y) => y.score - x.score));
      if (list.length) out.set(a.upkeep_id, { check: list.slice(0, 6).map(pick), more: Math.max(0, list.length - 6) });
    }
  });
  return out;
}

module.exports = { parseCsv, fileKind, wallToUtc, readAsset, readWo, matchUnits, unitFacts, kindOf, lineOf, buildingOf, makeOf, modelOf, displayName, norm, tight, clean, KINDS };
