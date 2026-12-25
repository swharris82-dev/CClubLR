/**
 * Weather for the club from the National Weather Service (api.weather.gov).
 * Free, no key. NWS asks every app to send a User-Agent that names it.
 *
 * What it does:
 *  - Pulls the 7-day forecast, the next 48 hours by the hour, and any active
 *    NWS alerts for the club's spot (env CLUB_LAT / CLUB_LON).
 *  - Turns that into plain warnings tied to the club's equipment: freezes
 *    (cooling tower, PHX-1, backflows, pool), heat (chiller, tower, walk-ins,
 *    ice machines), and early start times on cold mornings and hot days.
 *  - Feeds the dashboard, the alert list, the AI diagnosis (outside weather),
 *    and one heads-up per weather event by push, text or email (ops.js).
 *
 * Off switch: WEATHER_OFF=true.
 * Mounted from server.js:  require('./weather').mount(app, auth)
 */

// Country Club of Little Rock, 4200 Country Club Blvd. NWS forecasts on a
// 2.5 km grid, so a spot on the grounds is close enough.
const LAT = parseFloat(process.env.CLUB_LAT || '34.7700');
const LON = parseFloat(process.env.CLUB_LON || '-92.3200');
const UA = process.env.WEATHER_USER_AGENT || 'ClubhouseIQ/1.0 (club facilities app)';
const OFF = String(process.env.WEATHER_OFF || '').toLowerCase() === 'true';
const TZ = process.env.TZ_NAME || 'America/Chicago';
// Nearest NWS observation station, for checking the BAS outside air sensor.
// KLIT is Little Rock Clinton National Airport, about 6 miles from the club.
const STATION = String(process.env.NWS_STATION || 'KLIT').toUpperCase().replace(/[^A-Z0-9]/g, '');
const FRESH_MS = 30 * 60 * 1000;

let cache = null;        // last good result
let points = null;       // NWS gridpoint URLs, looked up once
let inflight = null;
let lastError = '';

async function getJson(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/geo+json' }, signal: ctl.signal });
    if (!r.ok) throw new Error(`NWS ${r.status} on ${new URL(url).pathname}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

const fmtDay = iso => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(new Date(iso));
const fmtWhen = iso => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric' }).format(new Date(iso));
const localDate = iso => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const qv = q => (q && typeof q === 'object') ? q.value : (q == null ? null : q);

// NWS heat index (Rothfusz with the low-humidity and high-humidity fixes), °F.
function heatIndex(t, rh) {
  if (t == null || rh == null) return t;
  if (t < 80) return 0.5 * (t + 61 + (t - 68) * 1.2 + rh * 0.094);
  let hi = -42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 0.00683783 * t * t
    - 0.05481717 * rh * rh + 0.00122874 * t * t * rh + 0.00085282 * t * rh * rh - 0.00000199 * t * t * rh * rh;
  if (rh < 13 && t <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
  if (rh > 85 && t <= 87) hi += ((rh - 85) / 10) * ((87 - t) / 5);
  return hi;
}

// Plain checklists, by the club's equipment. Kept short so they fit a phone.
const FREEZE_STEPS = [
  'Cooling tower: basin heater on, or drain the basin and exposed makeup and overflow lines if the tower is down for the season',
  'PHX-1 and condenser water: keep water moving or drain any piping that sits outside',
  'Backflow preventers, irrigation and hose bibs: insulate, cover or drain',
  'Pool: run the circulation pump through the night (freeze protection on)',
  'Boilers and HW pump: confirm the lead boiler is enabled and hot water supply is holding',
  'Air handlers: check outside air dampers close and freezestats are set before the cold hits the coils'
];
const HARD_FREEZE_STEPS = [
  'Walk the attics and the plant for heat trace that is off or tripped',
  'Leave a trickle running on any line that has frozen before',
  'Outdoor condensing units on the walk-ins and ice machines: check head pressure control'
];
const HEAT_STEPS = [
  'Chiller and tower: clean the tower strainer, check basin level and makeup, and watch condenser approach',
  'Walk-ins and ice machines: clean the air-cooled condenser coils and check the boxes hold temperature',
  'Kitchen: check hood exhaust and makeup air before service',
  'Event rooms: pre-cool the Ballroom and dining rooms in the morning before the afternoon peak'
];

function analyze(forecast, hourly, alerts) {
  const now = Date.now();
  const hours = (hourly || []).filter(h => Date.parse(h.endTime) > now).slice(0, 48).map(h => ({
    t: h.startTime, temp: h.temperature, rh: qv(h.relativeHumidity), pop: qv(h.probabilityOfPrecipitation),
    wind: h.windSpeed, short: h.shortForecast
  }));
  const periods = (forecast || []).slice(0, 14).map(p => ({
    name: p.name, start: p.startTime, day: p.isDaytime, temp: p.temperature, pop: qv(p.probabilityOfPrecipitation),
    wind: [p.windSpeed, p.windDirection].filter(Boolean).join(' '), short: p.shortForecast, detail: p.detailedForecast
  }));

  // Lows and highs over the next 3 days, from the 12-hour periods (they reach
  // further than the 48 hourly values).
  const soon = periods.filter(p => Date.parse(p.start) < now + 72 * 3600e3);
  const nights = soon.filter(p => !p.day);
  const days = soon.filter(p => p.day);
  const minNight = nights.reduce((m, p) => (m == null || p.temp < m.temp) ? p : m, null);
  const maxDay = days.reduce((m, p) => (m == null || p.temp > m.temp) ? p : m, null);
  const freezeHours = hours.filter(h => h.temp <= 32);
  const coldest = hours.reduce((m, h) => (m == null || h.temp < m.temp) ? h : m, null);
  const hottest = hours.reduce((m, h) => {
    const hi = heatIndex(h.temp, h.rh);
    return (m == null || hi > m.hi) ? Object.assign({ hi }, h) : m;
  }, null);

  const warnings = [];
  const low = Math.min(minNight ? minNight.temp : 99, coldest ? coldest.temp : 99);
  if (low <= 32) {
    const hard = low <= 25 || freezeHours.length >= 8;
    const when = minNight ? `${minNight.name} low ${minNight.temp}°F` : `${coldest.temp}°F ${fmtWhen(coldest.t)}`;
    const first = freezeHours[0];
    warnings.push({
      key: `${hard ? 'hardfreeze' : 'freeze'}:${localDate(minNight ? minNight.start : coldest.t)}`,
      kind: hard ? 'hardfreeze' : 'freeze', level: hard ? 'critical' : 'warn',
      title: hard ? `Hard freeze coming: ${when}` : `Freeze coming: ${when}`,
      detail: (first ? `At or below 32°F from about ${fmtWhen(first.t)}` + (freezeHours.length ? `, ${freezeHours.length} of the next 48 hours.` : '.') : 'Below freezing in the next 3 days.'),
      steps: hard ? FREEZE_STEPS.concat(HARD_FREEZE_STEPS) : FREEZE_STEPS
    });
  } else if (low <= 36) {
    warnings.push({
      key: `nearfreeze:${localDate(minNight ? minNight.start : coldest.t)}`, kind: 'nearfreeze', level: 'info',
      title: `Near freezing: ${minNight ? minNight.name + ' low ' + minNight.temp + '°F' : coldest.temp + '°F'}`,
      detail: 'Frost possible on the course and in low spots. Check the tower basin heater and pool freeze protection are set.',
      steps: FREEZE_STEPS.slice(0, 1).concat(FREEZE_STEPS.slice(3, 4))
    });
  }
  const high = Math.max(maxDay ? maxDay.temp : -99, hottest ? hottest.temp : -99);
  const hi = hottest ? Math.round(hottest.hi) : null;
  if (high >= 95 || (hi != null && hi >= 103)) {
    const severe = high >= 100 || (hi != null && hi >= 108);
    warnings.push({
      key: `heat:${localDate(maxDay ? maxDay.start : hottest.t)}`, kind: 'heat', level: severe ? 'critical' : 'warn',
      title: `Heat coming: ${maxDay ? maxDay.name + ' high ' + maxDay.temp + '°F' : hottest.temp + '°F'}` + (hi && hi > high ? `, feels like ${hi}°F` : ''),
      detail: 'The chiller and tower run hardest and air-cooled refrigeration loses capacity.',
      steps: HEAT_STEPS
    });
  }

  // Start-up hints for the next morning or afternoon.
  const tips = [];
  const nextNight = nights[0], nextDay = days[0];
  if (nextNight && nextNight.temp <= 35)
    tips.push(`Cold start: ${nextNight.name} low ${nextNight.temp}°F. Start the hot water plant and air handlers about an hour before opening so rooms are warm on time.`);
  if (nextDay && nextDay.temp >= 92)
    tips.push(`Hot afternoon: ${nextDay.name} high ${nextDay.temp}°F. Start cooling early and pre-cool event rooms before lunch.`);
  if (days.length >= 2 && Math.abs(days[1].temp - days[0].temp) >= 15)
    tips.push(`Big swing: ${days[0].name} ${days[0].temp}°F, then ${days[1].name} ${days[1].temp}°F. Expect comfort calls while the plant catches up.`);

  const nws = (alerts || []).map(f => f.properties || {}).filter(p => p.event).map(p => ({
    event: p.event, severity: p.severity, headline: p.headline || p.event,
    onset: p.onset || p.effective, ends: p.ends || p.expires, instruction: (p.instruction || '').slice(0, 600),
    description: (p.description || '').slice(0, 1200)
  }));
  nws.forEach(a => {
    const big = /extreme|severe/i.test(a.severity || '') || /warning/i.test(a.event);
    warnings.unshift({
      key: `nws:${a.event}:${(a.onset || '').slice(0, 13)}`, kind: 'nws', level: big ? 'critical' : 'warn',
      title: `NWS: ${a.event}`, detail: a.headline, steps: []
    });
  });

  return { hours, periods, warnings, tips, nws, low: low === 99 ? null : low, high: high === -99 ? null : high };
}

async function refresh(force) {
  if (OFF) return null;
  if (!force && cache && Date.now() - cache.fetchedAt < FRESH_MS) return cache;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      if (!points) {
        const p = await getJson(`https://api.weather.gov/points/${LAT.toFixed(4)},${LON.toFixed(4)}`);
        const pr = p.properties || {};
        if (!pr.forecast) throw new Error('NWS did not return a forecast for this spot');
        const rl = (pr.relativeLocation || {}).properties || {};
        points = { forecast: pr.forecast, hourly: pr.forecastHourly, place: [rl.city, rl.state].filter(Boolean).join(', ') };
      }
      const [f, h, a] = await Promise.all([
        getJson(points.forecast),
        points.hourly ? getJson(points.hourly).catch(() => null) : null,
        getJson(`https://api.weather.gov/alerts/active?point=${LAT.toFixed(4)},${LON.toFixed(4)}`).catch(() => null)
      ]);
      const out = analyze((f.properties || {}).periods, h && (h.properties || {}).periods, a && a.features);
      cache = Object.assign(out, { place: points.place, updated: (f.properties || {}).updateTime || (f.properties || {}).updated || null, fetchedAt: Date.now() });
      lastError = '';
      return cache;
    } catch (e) {
      lastError = e.name === 'AbortError' ? 'NWS did not answer in time' : e.message;
      return cache;
    } finally { inflight = null; }
  })();
  return inflight;
}

/* Latest reading at the NWS station (hourly, sometimes more often). */
let obsCache = null, obsAt = 0, obsInflight = null;
async function observation(force) {
  if (OFF || !STATION) return null;
  if (!force && obsAt && Date.now() - obsAt < 20 * 60 * 1000) return obsCache;
  if (obsInflight) return obsInflight;
  obsInflight = (async () => {
    try {
      const o = await getJson(`https://api.weather.gov/stations/${STATION}/observations/latest`);
      const p = o.properties || {};
      const c = qv(p.temperature);
      obsAt = Date.now();
      if (c == null || !p.timestamp) return obsCache;
      obsCache = { station: STATION, name: p.stationName || STATION, temp_f: Math.round((c * 9 / 5 + 32) * 10) / 10, at: p.timestamp };
      return obsCache;
    } catch (e) { obsAt = Date.now(); return obsCache; } finally { obsInflight = null; }
  })();
  return obsInflight;
}
function obsView() { if (!OFF && (!obsAt || Date.now() - obsAt > 20 * 60 * 1000)) observation().catch(() => {}); return obsCache; }
function _setObs(o) { obsCache = o; obsAt = o ? Date.now() : 0; }

function view() {
  if (OFF) return { off: true };
  if (!cache) return { ok: false, error: lastError || 'Weather not loaded yet' };
  return {
    ok: true, place: cache.place, updated: cache.updated, fetched_at: new Date(cache.fetchedAt).toISOString(),
    stale: Date.now() - cache.fetchedAt > 3 * FRESH_MS, error: lastError || null,
    now: cache.hours[0] || null, periods: cache.periods, hours: cache.hours,
    warnings: cache.warnings, tips: cache.tips, nws: cache.nws, lat: LAT, lon: LON
  };
}

/* Dashboard alert list hook (ops.js). Uses the cached forecast only. */
function alerts(user) {
  if (!cache || !user || user.role === 'staff') return [];
  return cache.warnings.filter(w => w.level !== 'info').map(w => ({
    level: w.level === 'critical' ? 'critical' : 'warn', kind: 'weather', title: w.title, detail: w.detail, go: { tab: 'today' }
  }));
}

/* One line for the AI diagnosis prompt. */
function promptLine() {
  if (!cache) return '';
  const n = cache.hours[0];
  const parts = [];
  if (n) parts.push(`now about ${n.temp}°F${n.rh != null ? ', ' + Math.round(n.rh) + '% humidity' : ''}, ${n.short}`);
  if (cache.low != null) parts.push(`3-day low ${cache.low}°F`);
  if (cache.high != null) parts.push(`3-day high ${cache.high}°F`);
  const w = cache.warnings.filter(x => x.level !== 'info').map(x => x.title);
  return `\nOUTSIDE WEATHER AT THE CLUB (NWS forecast): ${parts.join('; ')}.${w.length ? ' Warnings: ' + w.join('; ') + '.' : ''} Weigh weather when it explains the complaint (freezing coils, tower icing, heat load, humidity).\n`;
}

function mount(app, auth) {
  app.get('/api/weather', auth, async (req, res) => {
    if (OFF) return res.json({ off: true });
    await refresh(req.query.refresh === '1');
    res.json(view());
  });
  if (!OFF) setTimeout(() => refresh().catch(() => {}), 20 * 1000);
}

module.exports = { mount, refresh, view, alerts, promptLine, analyze, heatIndex, FRESH_MS, observation, obsView, _setObs, STATION };
