// Showcase mode: the full Clubhouse IQ with a made-up club's name and crest,
// for prospects (the Starter app's "See it" links). Turn on with
// SHOWCASE_BRAND=1, always together with DEMO_MODE=true. Off by default, so
// the club's own server is unchanged.
const fs = require('fs');
const path = require('path');
const NAME = process.env.SHOWCASE_NAME || 'Demo Country Club';
const CITY = process.env.SHOWCASE_CITY || 'Springfield, USA';
const SWAPS = [
  [/Country Club of Little Rock/g, NAME],
  [/Little Rock, AR/g, CITY],
  [/Little Rock, Arkansas/g, CITY],
  [/Little Rock/g, 'Springfield'],
  [/\bCCLR\b/g, 'DCC'],
  [/cclr1902\.org/g, 'democlub.example'],
  [/Bruce Trott/g, 'Pat Rivera'],
  [/for Bruce or the GM/g, 'for the director or the GM'],
  [/for Bruce and the GM/g, 'for the director and the GM'],
  [/for Bruce/g, 'for the director'],
  [/para Bruce/g, 'para el director'],
  [/Bruce/g, 'the director'],
  [/Stephen Harris/g, 'Alex Morgan']
];
const swap = s => SWAPS.reduce((t, [a, b]) => t.replace(a, b), s);

function mount(app) {
  if (process.env.SHOWCASE_BRAND !== '1') return false;
  const pub = path.join(__dirname, 'public');
  const mockAi = require('./showcase-ai').mount(app);
  // No Google flyover of the real course.
  app.get('/api/public/flyover', (req, res) => res.json({ state: 'OFF', url: null }));
  app.get('/crest.png', (req, res) => res.sendFile(path.join(__dirname, 'showcase', 'crest.png')));
  // Every JSON answer and every page or script goes out with the demo name.
  app.use((req, res, next) => {
    const json = res.json.bind(res);
    res.json = body => {
      if (mockAi && req.path === '/api/config' && body && typeof body === 'object') body = Object.assign({}, body, { ai: true, live: true });
      try { return json(JSON.parse(swap(JSON.stringify(body)))); } catch (e) { return json(body); }
    };
    if (req.method === 'GET' && /\.(html|js)$|\/$/.test(req.path) && !req.path.startsWith('/api/')) {
      const f = path.join(pub, req.path.endsWith('/') ? req.path + 'index.html' : req.path);
      if (f.startsWith(pub) && fs.existsSync(f) && fs.statSync(f).isFile()) {
        res.type(path.extname(f)).set('Cache-Control', 'no-cache');
        let out = swap(fs.readFileSync(f, 'utf8'));
        if (mockAi && /index\.html$/.test(f)) out = out.replace('</head>', '<script src="/showcase-live.js"></script>\n</head>');
        return res.send(out);
      }
    }
    next();
  });
  console.log(`  Showcase branding on: ${NAME}`);
  return true;
}
module.exports = { mount, swap };
