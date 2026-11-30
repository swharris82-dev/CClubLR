/*
 * More languages for Clubhouse IQ.
 *
 * Spanish is translated by hand in public/es.js. The other languages are made
 * from that same list of English words and phrases: the first time anyone
 * picks a language, the server has the club's AI translate the list in
 * batches and keeps the result in the database. After that it is instant
 * for everyone, and only new phrases added in later updates get translated.
 *
 *   GET  /api/i18n            the languages offered
 *   GET  /api/i18n/:lang      the word list for one language (starts or
 *                             continues the translation when it is missing)
 *   POST /api/i18n/:lang/redo admin: throw away one language and translate again
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { db } = require('./db');
const ai = require('./ai');

const LANGS = {
  es: { name: 'Español', en: 'Spanish', ai: 'Latin American Spanish', live: 'es-US' },
  vi: { name: 'Tiếng Việt', en: 'Vietnamese', ai: 'Vietnamese', live: 'vi-VN' },
  zh: { name: '中文', en: 'Chinese', ai: 'Simplified Chinese (Mandarin)', live: 'cmn-CN' },
  ko: { name: '한국어', en: 'Korean', ai: 'Korean', live: 'ko-KR' },
  pt: { name: 'Português', en: 'Portuguese', ai: 'Brazilian Portuguese', live: 'pt-BR' },
  fr: { name: 'Français', en: 'French', ai: 'French', live: 'fr-FR' },
  ht: { name: 'Kreyòl ayisyen', en: 'Haitian Creole', ai: 'Haitian Creole', live: '' },
  tl: { name: 'Tagalog', en: 'Tagalog', ai: 'Tagalog (Filipino)', live: '' }
};
const MADE = Object.keys(LANGS).filter(k => k !== 'es');

db.exec(`CREATE TABLE IF NOT EXISTS i18n_dict (lang TEXT PRIMARY KEY, dict TEXT, updated_at TEXT, error TEXT);`);

// The English phrases: every key of the hand-made Spanish table.
let SOURCE = null, SOURCE_MTIME = 0;
function source() {
  const f = path.join(__dirname, 'public', 'es.js');
  const m = fs.statSync(f).mtimeMs;
  if (!SOURCE || m !== SOURCE_MTIME) {
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(f, 'utf8'), sandbox, { timeout: 2000 });
    SOURCE = Object.keys(sandbox.window.ES_DICT || {});
    SOURCE_MTIME = m;
  }
  return SOURCE;
}

function load(lang) {
  const r = db.prepare('SELECT dict, error, updated_at FROM i18n_dict WHERE lang=?').get(lang);
  let d = {};
  try { d = r && r.dict ? JSON.parse(r.dict) : {}; } catch (e) {}
  return { dict: d, error: r ? r.error : null, at: r ? r.updated_at : null };
}
function save(lang, dict, error) {
  db.prepare(`INSERT INTO i18n_dict (lang, dict, updated_at, error) VALUES (?,?,?,?)
    ON CONFLICT(lang) DO UPDATE SET dict=excluded.dict, updated_at=excluded.updated_at, error=excluded.error`)
    .run(lang, JSON.stringify(dict), new Date().toISOString(), error || null);
}

const RUNNING = new Map();
const BATCH = 90;

function prompt(lang, list) {
  const L = LANGS[lang];
  return `You are translating the screens of a facilities maintenance app used by the maintenance, kitchen and front desk staff at a country club in the United States. Translate each English string into ${L.ai}.

Rules:
- Plain words a maintenance crew uses on the job. Short, like on a phone screen. Keep the same tone and length as the English where you can.
- Keep exactly as written: asset tags, model numbers, units (°F, psi, gpm, Hz, %, in. wc, MBH), abbreviations of equipment (AHU, FCU, CHW, HW, BAS, PHX, PM, OA, FLA, VFD, MERV), brand names (York, Alerton, Raypak, OptiView, Gemini), and anything in {curly braces}.
- Keep punctuation, the "·" separator, leading and trailing spaces, and the case style: if the English is ALL CAPS, the translation is all caps where the script allows it.
- Trade terms the crew says in English anyway (chiller, breaker, contactor) may stay in English.
- Return only JSON: an object whose keys are the English strings exactly as given and whose values are the translations. Include every string.

Strings:
${JSON.stringify(list)}`;
}

async function run(lang) {
  if (RUNNING.has(lang)) return RUNNING.get(lang);
  const job = (async () => {
    const src = source();
    let { dict } = load(lang);
    const todo = src.filter(k => !(k in dict));
    for (let i = 0; i < todo.length; i += BATCH) {
      const list = todo.slice(i, i + BATCH);
      let out = null;
      for (let tries = 0; tries < 2 && !out; tries++) {
        try { out = await ai.askJson({ prompt: prompt(lang, list), json: true, maxTokens: 8000 }); }
        catch (e) { if (tries) { save(lang, dict, e.message); throw e; } }
      }
      list.forEach(k => { const v = out && out[k]; if (typeof v === 'string' && v.trim()) dict[k] = v; });
      // a string the model skipped is kept in English so the job can finish
      list.forEach(k => { if (!(k in dict)) dict[k] = k; });
      save(lang, dict, null);
    }
    return dict;
  })().finally(() => RUNNING.delete(lang));
  RUNNING.set(lang, job);
  job.catch(e => console.log(`  Translation to ${lang} stopped: ${e.message}`));
  return job;
}

function langOf(req) {
  const l = String(req.get('x-lang') || '').toLowerCase().slice(0, 2);
  return LANGS[l] ? l : 'en';
}
// Added to AI prompts so diagnoses and briefs come back in the reader's language.
function aiNote(req) {
  const l = langOf(req);
  if (l === 'en') return '';
  const L = LANGS[l];
  return `\n\nLANGUAGE: The person reading this has the app set to ${L.en}. Write every piece of human-readable text in clear, plain ${L.ai} that a maintenance crew would use. Keep JSON keys, enum values (like priority), asset tags, model and serial numbers, fault codes, part numbers, and units exactly as they are. Common trade terms the crew says in English on the job (breaker, contactor, capacitor, chiller) may stay in English in parentheses after the translated word.`;
}

function mount(app, auth) {
  app.get('/api/i18n', (req, res) => {
    res.json({ langs: Object.entries(LANGS).map(([code, l]) => ({ code, name: l.name, en: l.en })) });
  });
  app.get('/api/i18n/:lang', (req, res) => {
    const lang = String(req.params.lang).toLowerCase();
    if (!MADE.includes(lang)) return res.status(404).json({ error: 'That language is not offered.' });
    const src = source(), cur = load(lang);
    const have = src.filter(k => k in cur.dict).length;
    const done = have >= src.length;
    let error = cur.error;
    if (!done) {
      if (!ai.ready()) error = 'Translating needs the AI connection. A manager can add GEMINI_API_KEY in the hosting settings.';
      else run(lang).catch(() => {});
    }
    res.set('Cache-Control', 'no-store');
    res.json({ lang, total: src.length, have, done, running: RUNNING.has(lang), error, dict: cur.dict, updated_at: cur.at });
  });
  app.post('/api/i18n/:lang/redo', auth, (req, res) => {
    const lang = String(req.params.lang).toLowerCase();
    if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
    if (!MADE.includes(lang)) return res.status(404).json({ error: 'That language is not offered.' });
    if (RUNNING.has(lang)) return res.status(409).json({ error: 'That language is being translated right now.' });
    save(lang, {}, null);
    if (ai.ready()) run(lang).catch(() => {});
    res.json({ ok: true });
  });
}

module.exports = { mount, LANGS, langOf, aiNote };
