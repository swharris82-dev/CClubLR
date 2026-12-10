/**
 * Voice notes into work orders.
 *
 * The phone records a short note ("AHU-3 in the Grill Room is blowing warm,
 * looks like the chilled water valve, need a new actuator, today please").
 * Gemini listens to it and returns the work order fields: title, equipment
 * tag, building, location, category, priority, details and any parts named.
 * The app fills the new work order form with them; nothing is saved until
 * the person taps Create. Typed text works the same way when there is no
 * microphone. Spanish notes come back in Spanish when the app is in Spanish.
 *
 * Needs the Google Gemini key (Anthropic cannot listen to audio; typed text
 * works with either). Env: VOICE_MAX_SEC (default 120).
 *
 * Mounted from server.js:  require('./wovoice').mount(app, auth)
 */
const ai = require('./ai');
const langs = require('./langs');
const { db } = require('./db');

const CATEGORIES = ['HVAC', 'Boiler', 'Cooling tower', 'Water treatment', 'Plumbing', 'Electrical', 'Refrigeration', 'Kitchen', 'Pool', 'Building', 'Grounds', 'PM', 'General'];
const PRIORITIES = ['emergency', 'high', 'normal', 'low'];
const AUDIO = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/aac', 'audio/x-m4a', 'audio/3gpp'];
const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);

function tagList() {
  return db.prepare("SELECT apt, building FROM units WHERE property_id=1 ORDER BY apt LIMIT 900").all();
}

function bestTag(said, tags) {
  const n = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const want = n(said);
  if (!want) return null;
  return tags.find(t => n(t.apt) === want) || tags.find(t => n(t.apt).replace(/^([A-Z]+)0+/, '$1') === want.replace(/^([A-Z]+)0+/, '$1')) || null;
}

function mount(app, auth) {
  app.post('/api/wo-voice', auth, async (req, res) => {
    const b = req.body || {};
    const text = clip(b.text, 3000);
    let audio = null;
    if (b.audio) {
      if (typeof b.audio !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(b.audio)) return res.status(400).json({ error: 'The recording did not come through. Try again.' });
      if (b.audio.length > 9000000) return res.status(400).json({ error: 'That recording is too long. Keep it under two minutes.' });
      const mime = String(b.mime || '').split(';')[0].toLowerCase();
      audio = { mime: AUDIO.includes(mime) ? mime : 'audio/webm', data: b.audio };
    }
    if (!audio && !text) return res.status(400).json({ error: 'Record or type the problem first' });
    const tags = tagList();
    const staff = req.user.role === 'staff';
    const prompt = `You turn a maintenance worker's ${audio ? 'voice note' : 'note'} at the Country Club of Little Rock into a work order. ${audio ? 'Listen to the recording.' : ''}
${text ? 'Typed note: "' + text + '"\n' : ''}
Equipment tags in the app (use one only if the note clearly names it, matching how a person would say it, like "A H U three" for AHU-3):
${tags.map(t => t.apt).join(', ')}

Respond with ONLY a JSON object:
{
  "transcript": "what was said, word for word, cleaned of ums",
  "title": "short work order title, under 70 characters, like 'AHU-3 blowing warm air in the Grill Room'",
  "apt": "the equipment tag from the list, or empty",
  "building": "building named, or empty",
  "location": "room or area named, or empty",
  "category": one of ${JSON.stringify(CATEGORIES)},
  "priority": "emergency" | "high" | "normal" | "low" | "auto" (use auto unless the person said how urgent it is),
  "description": "the details in plain sentences, keeping every fact the person gave",
  "parts": ["parts or tools the person said are needed"]
}
Never add facts the person did not say. Never use em dashes.` + langs.aiNote(req);
    try {
      const out = await ai.askJson({ prompt, maxTokens: 1500, files: audio ? [audio] : undefined });
      const tag = bestTag(out.apt, tags);
      const parts = (Array.isArray(out.parts) ? out.parts : []).map(p => clip(p, 80)).filter(Boolean).slice(0, 12);
      let description = clip(out.description, 3000);
      if (parts.length) description += (description ? '\n\n' : '') + 'Parts mentioned: ' + parts.join(', ') + '.';
      res.json({
        draft: {
          transcript: clip(out.transcript, 3000), title: clip(out.title, 160), apt: staff ? '' : (tag ? tag.apt : ''),
          building: clip(out.building, 80) || (tag && tag.building) || '', location: clip(out.location, 120),
          category: CATEGORIES.includes(out.category) ? out.category : 'General',
          priority: PRIORITIES.includes(out.priority) ? out.priority : 'auto', description, parts
        }
      });
    } catch (e) {
      const msg = audio && e.kind === 'nofile' ? 'Voice notes need the Google Gemini key working on the server. You can type the note instead.' : e.message;
      res.status(e.kind === 'nokey' ? 503 : 502).json({ error: msg });
    }
  });
}

module.exports = { mount, bestTag };
