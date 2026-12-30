/**
 * Ranked faults and ASHRAE Guideline 36 air handler checks.
 *
 * rank(alarms): adds a 0 to 10 score for comfort, energy and equipment risk to
 * each open alarm (the way Clockworks ranks faults) and sorts the list so the
 * one that costs the club most comes first. "confirmed" marks a fault that
 * has held past FAULT_CONFIRM_MIN (default 10 minutes); a fault younger than
 * that ranks lower, which keeps a passing blip from jumping the queue.
 *
 * ahuChecks(...): extra air handler checks from Guideline 36 section 5.16.14
 * (AFDD), using the points the BAS already gives for AHU-1 to AHU-11 and
 * DOAS-1. Each must hold for 15 minutes (30 for the economizer one) before it
 * becomes an alarm, so a damper or valve moving through a change is ignored.
 *   g36matlo   mixed air colder than both outside and return air (sensor or damper)
 *   g36mathi   mixed air warmer than both outside and return air
 *   g36chwleak air leaving the cooling coil colder than mixed air with the CHW valve shut
 *   g36hwleak  air leaving the coil warmer than mixed air with the HW valve shut (single path only)
 *   g36econhot outside air damper held open in hot weather while cooling
 *   g36noecon  chilled water cooling while outside air alone could do it
 * AHU_NO_ECON=AHU-1,AHU-5 skips the economizer checks on units with a fixed
 * outside air damper.
 */

// [comfort, energy, equipment risk], 0 to 10.
const SCORES = {
  trip: [8, 2, 9], short: [3, 4, 7], walkin: [3, 3, 10], tower: [3, 5, 5], coldcw: [2, 3, 6], lowdt: [3, 6, 3],
  phx: [8, 4, 4], boiler: [9, 3, 7], stale: [0, 0, 8],
  'wd.gateway': [0, 0, 7], 'wd.scanner': [0, 0, 6], 'wd.control': [0, 0, 4], 'wd.stuck': [3, 4, 5],
  // air handlers (ahu.<dev>.<rule>)
  fan: [9, 1, 8], fanoff: [7, 2, 3], offline: [8, 1, 8], fight: [3, 9, 3], nocool: [8, 3, 4], hothd: [5, 6, 2], nooa: [6, 2, 2],
  g36matlo: [2, 4, 5], g36mathi: [2, 4, 4], g36chwleak: [3, 7, 3], g36hwleak: [4, 8, 3], g36econhot: [4, 7, 2], g36noecon: [0, 6, 1],
  // equipment off the BAS scanner (fcu./ef./ref./zone./dev.<id>.<rule>)
  'ref.': [3, 3, 9],
  // weather tied to the plant (plantwx.js)
  'frz.hw': [2, 1, 9], 'frz.boil': [6, 1, 7], 'frz.oa': [3, 1, 10], 'frz.cw': [0, 1, 8]
};
const WHY = ['comfort', 'energy', 'equipment'];

function scoresFor(a) {
  const rule = String(a.rule || '');
  if (SCORES[rule]) return SCORES[rule];
  if (rule.startsWith('wd.stuck.')) return SCORES['wd.stuck'];
  const tail = rule.split('.').pop();
  if (/^ahu\./.test(rule) && SCORES[tail]) return SCORES[tail];
  if (/^ref\./.test(rule)) return SCORES['ref.'];
  return a.level === 'critical' ? [7, 3, 7] : [4, 3, 3];
}

function rank(alarms) {
  const confirmMin = Math.max(0, parseFloat(process.env.FAULT_CONFIRM_MIN || '10'));
  const now = Date.now();
  return (alarms || []).map(a => {
    const [c, e, q] = scoresFor(a);
    const top = Math.max(c, e, q);
    // The worst of the three counts most; the other two break ties.
    let score = top * 0.8 + ((c + e + q - top) / 2) * 0.2;
    if (a.level === 'critical') score += 1;
    score = Math.min(10, score);
    const ageMin = (now - Date.parse(a.started_at)) / 60000;
    const confirmed = ageMin >= confirmMin;
    if (!confirmed) score = score * 0.6;
    if (a.acked_at) score = score * 0.85;
    const main = WHY[[c, e, q].indexOf(top)];
    return Object.assign({}, a, { score: Math.round(score * 10) / 10, comfort: c, energy: e, risk: q, main, confirmed });
  }).sort((x, y) => y.score - x.score || String(y.started_at).localeCompare(String(x.started_at)));
}

const f1 = v => v == null ? '?' : (+v).toFixed(1);
const num = v => (v == null || v === '' || isNaN(+v)) ? null : +v;

function ahuChecks(v, AHUS, ahuValues, plant) {
  const out = [];
  const oat = plant ? num(plant.oa_db) : null;
  const noEcon = new Set(String(process.env.AHU_NO_ECON || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean));
  for (const a of AHUS) {
    const { x, ts } = ahuValues(v, a);
    if (!ts || Date.now() - Date.parse(ts) > 10 * 60000) continue;
    const on = x.fan_status != null ? x.fan_status >= 1 : x.fan_cmd != null && x.fan_cmd >= 1;
    if (!on) continue;
    const add = (r, title, detail, persist) => out.push({ id: `ahu.${a.dev}.${r}`, level: 'warn', eq: a.tag, title, detail, persist: persist || 15 });
    const mat = x.mat, rat = x.space, sat = x.cd, E = 2;   // sensor tolerance, °F, per Guideline 36 defaults
    if (mat != null && rat != null && oat != null) {
      if (mat + E < Math.min(rat - E, oat - E))
        add('g36matlo', `${a.tag} mixed air colder than outside and return air`,
          `Mixed air ${f1(mat)}°F, return/space ${f1(rat)}°F, outside ${f1(oat)}°F. Mixed air can't be colder than both. A sensor is off, or the mixed air sensor sits in a cold spot.`);
      if (mat - E > Math.max(rat + E, oat + E))
        add('g36mathi', `${a.tag} mixed air warmer than outside and return air`,
          `Mixed air ${f1(mat)}°F, return/space ${f1(rat)}°F, outside ${f1(oat)}°F. Mixed air can't be warmer than both. Check the mixed air sensor and for a preheat coil running.`);
    }
    if (mat != null && sat != null) {
      if (x.chw_vlv != null && x.chw_vlv <= 2 && sat < mat - 2 * E)
        add('g36chwleak', `${a.tag} cooling with the CHW valve shut`,
          `${a.mz ? 'Cold deck' : 'Supply air'} ${f1(sat)}°F, mixed air ${f1(mat)}°F, CHW valve ${Math.round(x.chw_vlv)}%. Air drops ${Math.round(mat - sat)}°F across a coil that should be off: the CHW valve is passing or the sensor is off.`);
      if (!a.mz && x.hw_vlv != null && x.hw_vlv <= 2 && sat > mat + 2 * E + 1)
        add('g36hwleak', `${a.tag} heating with the HW valve shut`,
          `Supply air ${f1(sat)}°F, mixed air ${f1(mat)}°F, HW valve ${Math.round(x.hw_vlv)}%. Air picks up ${Math.round(sat - mat)}°F with the heating valve closed: the HW valve is passing. It wastes boiler gas and chilled water fighting it.`);
    }
    if (!noEcon.has(a.tag) && x.oa_dmp != null && oat != null) {
      const minPos = x.oa_min != null ? x.oa_min : 15;
      if (rat != null && oat > rat + E && oat > 70 && x.oa_dmp > minPos + 20 && (x.chw_vlv || 0) > 10)
        add('g36econhot', `${a.tag} outside air damper open in hot weather`,
          `Outside ${f1(oat)}°F is warmer than return ${f1(rat)}°F, but the OA damper is at ${Math.round(x.oa_dmp)}% (minimum ${Math.round(minPos)}%) while the CHW valve is at ${Math.round(x.chw_vlv)}%. The coil is cooling outside air it doesn't need.`);
      if (x.occ === 1 && x.cd_sp != null && oat < x.cd_sp - 5 && oat > 35 && (x.chw_vlv || 0) > 25 && x.oa_dmp <= minPos + 5)
        add('g36noecon', `${a.tag} using chilled water when outside air could cool`,
          `Outside ${f1(oat)}°F against a ${a.mz ? 'cold deck' : 'supply'} setpoint of ${f1(x.cd_sp)}°F, but the OA damper sits at ${Math.round(x.oa_dmp)}% and the CHW valve at ${Math.round(x.chw_vlv)}%. Economizer is not opening. If this unit has a fixed damper, add it to AHU_NO_ECON.`, 30);
    }
  }
  return out;
}

module.exports = { rank, ahuChecks, scoresFor, SCORES };
