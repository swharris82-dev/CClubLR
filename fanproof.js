/**
 * Fan proof, server side. Same states as public/fan-proof.js.
 *
 *   proven    the status input reads on
 *   failed    commanded on with status off, or the BAS's own fan failure
 *             point is active without a status that says otherwise
 *   off       not commanded and not running
 *   unproven  called to run, but no status point says it is
 *   none      nothing to go on
 */
const FAN_ROLES = ['fan_cmd', 'fan_status', 'fan_fail'];
const LAG_MS = 20 * 60000;

function state(x) {
  x = x || {};
  if (x.fan_status != null && x.fan_status >= 1) return 'proven';
  if (x.fan_fail != null && x.fan_fail >= 1) return 'failed';
  if (x.fan_status != null) return x.fan_cmd != null && x.fan_cmd >= 1 ? 'failed' : 'off';
  if (x.fan_cmd != null) return x.fan_cmd >= 1 ? 'unproven' : 'off';
  return x.occ != null && x.occ >= 1 ? 'unproven' : 'none';
}

/* The newest value of a reading is kept even after its point stops reporting
   or is unmapped. An old "on" must not keep proving a fan, so a fan reading
   more than 20 minutes behind the rest of the unit is treated as missing. */
function dropOld(x, tsOf, unitTs, roles) {
  const t = Date.parse(unitTs || '');
  if (!Number.isFinite(t)) return x;
  for (const r of roles || FAN_ROLES) {
    const s = Date.parse(tsOf(r) || '');
    if (x[r] != null && !(t - s <= LAG_MS)) x[r] = null;
  }
  return x;
}

/* Alarms. The scan is a snapshot every 5 minutes, and a fan takes up to a
   minute to prove after it starts, so "commanded on, status off" has to
   hold through a second scan (6 minutes). The BAS failure point already has
   its own delay and alarms at once. */
function hits(x, tag, name, kind) {
  const out = [], s = state(x), what = kind === 'ahu' ? 'supply fan' : 'fan';
  if (s === 'failed') {
    const bas = x.fan_fail >= 1;
    out.push(Object.assign({ r: 'fan', level: 'critical', title: `${tag} ${what} not proven`,
      detail: `${name}. ${bas ? 'The BAS fan failure point is active' : 'Commanded on, but the fan status is off'}. The fan is not running, or its status switch is bad.` }, bas ? {} : { persist: 6 }));
  } else if (x.fan_status === 0 && x.occ >= 1) {
    const vlv = Math.max(x.chw_vlv || 0, x.hw_vlv || 0);
    if (kind === 'ahu')
      out.push({ r: 'fanoff', level: 'warn', persist: 15, title: `${tag} supply fan off while occupied`,
        detail: `${name}. The unit is occupied and the fan status is off${x.fan_cmd === 0 ? '. The fan is not commanded on' : ''}.` });
    // Fan coils may cycle the fan, so only when a valve is open with no air moving.
    else if (vlv >= 20)
      out.push({ r: 'fanoff', level: 'warn', persist: 15, title: `${tag} fan off with a valve open`,
        detail: `${name}. Occupied, valve at ${Math.round(vlv)}%, fan status off${x.fan_cmd === 0 ? ' and the fan is not commanded on' : ''}.` });
  }
  return out;
}

// Exhaust fans name the same three readings cmd, status and fail.
const EF_ROLES = ['cmd', 'status', 'fail'];
const efView = x => ({ fan_cmd: x.cmd, fan_status: x.status, fan_fail: x.fail });

module.exports = { EF_ROLES, efView, state, dropOld, hits, FAN_ROLES };
