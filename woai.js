/**
 * AI priority for work orders.
 *
 * A work order created without a priority the user picked ("Let AI decide",
 * or one raised from a plant/BAS alarm) gets a quick keyword guess right away
 * so it lands in the list, then the AI reads it and sets the real priority,
 * a 1-100 importance score used to order the list, and a one-line reason.
 * A priority a person picks always wins: once priority_source is 'user' the
 * AI never touches it again.
 *
 * Open work orders that have no score yet are scored in the background a few
 * at a time (score only, their priority stays as it was set).
 */
const { db } = require('./db');
const ai = require('./ai');

const PRIORITIES = ['emergency', 'high', 'normal', 'low'];
const PRIORITY_DAYS = { emergency: 0, high: 1, normal: 7, low: 30 };
const BASE_SCORE = { emergency: 90, high: 70, normal: 45, low: 20 };

function cols(t) { return db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name); }
function addCol(t, c, ddl) { if (!cols(t).includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${ddl}`); }
addCol('work_orders', 'priority_source', `priority_source TEXT DEFAULT ''`);
addCol('work_orders', 'ai_score', `ai_score INTEGER`);
addCol('work_orders', 'ai_reason', `ai_reason TEXT DEFAULT ''`);
addCol('work_orders', 'priority_hint', `priority_hint TEXT DEFAULT ''`);

const today = () => new Date().toISOString().slice(0, 10);
function addDays(n) { const d = new Date(today() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

// Fast guess so the work order sorts sensibly before the AI answers (or when
// no AI key is set on the server).
const RULES = [
  ['emergency', /\b(gas (smell|leak)|smell(s|ing)? (of )?gas|fire|smoke|sparking|arcing|flood(ing|ed)?|sewage|sewer backup|carbon monoxide|\bco alarm|no heat|no cooling|no water|electrical shock|injur|elevator (stuck|entrapment)|sprinkler (leak|discharge)|burst)\b/i],
  ['emergency', /\b(walk-?in|freezer|cooler).{0,40}\b(4[2-9]|[5-9]\d)\s*(°|deg|degrees|f)\b/i],
  ['high', /\b(leak(ing)?|not (heating|cooling|working)|won'?t (start|run|heat|cool)|tripp?(ed|ing)|lockout|locked out|alarm|fault|failed|failure|down|overheat|high (head|pressure|temp)|low (pressure|flow|water)|chiller|boiler|cooling tower|walk-?in|freezer|ice machine|dish ?machine|kitchen|event|banquet|tournament|today)\b/i],
  ['low', /\b(cosmetic|paint|touch ?up|squeak|label|whenever|someday|when you (get|have) (a )?(chance|time)|nice to have|order (a )?spare|inventory)\b/i]
];
function guess(w) {
  if (PRIORITIES.includes(w.priority_hint)) return w.priority_hint;
  const text = [w.title, w.description, w.category, w.location].join(' ');
  for (const [p, re] of RULES) if (re.test(text)) return p;
  return 'normal';
}

const busy = new Set();

function prompt(w) {
  return `You triage maintenance work orders for the facilities team at the Country Club of Little Rock, a private club with a clubhouse, kitchens and banquet rooms, indoor tennis, fitness center, pool, golf shop and course. Older buildings run on a central plant: York chiller, cooling tower, boilers, a water-source heat pump loop, and air handlers on an Alerton BAS.

Pick the priority for this work order and score how important it is.
- emergency: life safety, gas, fire, flooding, sewage, no heat or cooling in an occupied area in hard weather, central plant down, walk-in cooler/freezer out of temp (food loss), anything that stops kitchen or event service right now. Response today, now.
- high: equipment down or failing with member impact today or tomorrow, alarms that will get worse, leaks, a plant or AHU fault that is not yet a full outage, anything tied to an event soon.
- normal: real repairs that can be scheduled this week.
- low: cosmetic, convenience, spare parts, nice to have.
Score 1-100: how urgent it is compared with everything else the team could be doing. Emergencies 85-100, high 60-84, normal 30-59, low 1-29.
${w.priority_hint ? `The alarm that raised it was rated "${w.priority_hint === 'high' ? 'critical' : 'warning'}" by the BAS.\n` : ''}
Work order #${w.id}
Title: ${w.title}
Category: ${w.category || ''}
Building: ${w.building || ''}${w.location ? '\nLocation: ' + w.location : ''}${w.apt ? '\nEquipment: ' + w.apt + (w.system_type ? ' (' + w.system_type + ')' : '') : ''}
Source: ${w.source}${w.requester_dept ? ', requested by ' + w.requester_dept : ''}
Details: ${String(w.description || '').slice(0, 1500)}

Answer with JSON only: {"priority":"emergency|high|normal|low","score":1-100,"reason":"one short plain sentence a tech would understand, no dashes"}`;
}

function load(id) {
  return db.prepare(`SELECT w.*, u.apt, u.system_type FROM work_orders w LEFT JOIN units u ON u.id=w.unit_id WHERE w.id=?`).get(id);
}

/**
 * Score one work order. setPriority=true lets the AI change the priority (and
 * the due date when it was set from the priority, not picked by a person).
 */
async function rank(id, { setPriority = true, addNote, onEmergency } = {}) {
  if (busy.has(id)) return;
  busy.add(id);
  try {
    let w = load(id);
    if (!w) return;
    let pr, score, reason, by = 'AI';
    if (ai.ready()) {
      try {
        const j = await ai.askJson({ prompt: prompt(w), maxTokens: 300 });
        pr = PRIORITIES.includes(String(j.priority).toLowerCase()) ? String(j.priority).toLowerCase() : null;
        score = Math.max(1, Math.min(100, parseInt(j.score, 10) || 0)) || null;
        reason = String(j.reason || '').replace(/\s+/g, ' ').replace(/\s[–—-]\s/g, ', ').trim().slice(0, 240);
      } catch (e) { console.log(`  WO #${id} AI priority failed: ${e.message}`); }
    }
    if (!pr) { pr = guess(w); by = 'Auto'; reason = reason || 'Set from keywords in the work order (AI not available).'; }
    if (!score) score = BASE_SCORE[pr];
    // The AI may raise a work order to emergency. Only a person lowers one.
    const was = load(id);
    if (was && was.priority === 'emergency' && pr !== 'emergency') {
      reason = `Kept as an emergency. The AI rated it ${pr}: ${String(reason || 'no reason given').replace(/\.$/, '')}. A person can lower it.`.slice(0, 240);
      pr = 'emergency'; score = Math.max(score, BASE_SCORE.emergency);
    }

    w = load(id); // re-read: someone may have changed it while the AI was thinking
    if (!w) return;
    const canSet = setPriority && w.priority_source !== 'user' && !['done', 'cancelled'].includes(w.status);
    if (canSet) {
      const dueAuto = w.priority_source === 'ai_pending' && w.due_date === addDays(PRIORITY_DAYS[w.priority]) || !w.due_date;
      db.prepare(`UPDATE work_orders SET priority=?, priority_source='ai', ai_score=?, ai_reason=?${dueAuto ? ', due_date=?' : ''} WHERE id=?`)
        .run(...[pr, score, reason].concat(dueAuto ? [addDays(PRIORITY_DAYS[pr])] : []), id);
      if (addNote) addNote(id, `${by} set priority to ${pr}. ${reason}`, by === 'AI' ? 'Clubhouse IQ AI' : 'Clubhouse IQ', 'status');
      if (pr === 'emergency' && w.priority !== 'emergency' && onEmergency) onEmergency(id);
    } else {
      db.prepare(`UPDATE work_orders SET ai_score=?, ai_reason=CASE WHEN ai_reason='' OR ai_reason IS NULL THEN ? ELSE ai_reason END WHERE id=?`).run(score, reason, id);
    }
  } finally { busy.delete(id); }
}

// Score open work orders that have never been scored, a few per call, so the
// list order gets smarter without a burst of AI calls.
let lastBackfill = 0;
function backfill(n = 4) {
  if (!ai.ready() || Date.now() - lastBackfill < 20000) return;
  lastBackfill = Date.now();
  const rows = db.prepare(`SELECT id FROM work_orders WHERE status IN ('new','open','in_progress','on_hold')
    AND source != 'pm' AND ai_score IS NULL ORDER BY id DESC LIMIT ?`).all(n);
  (async () => { for (const r of rows) await rank(r.id, { setPriority: false }).catch(() => {}); })();
}

module.exports = { guess, rank, backfill, PRIORITIES, BASE_SCORE };
