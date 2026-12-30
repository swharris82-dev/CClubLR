/* Work order report as a real PDF (12/30).
   build() in woreport.js records the report as plain blocks (model); this draws
   them with PDFKit, the trend charts from the same SVG through svg-to-pdfkit.
   No browser is involved, so it fits the 512 MB server. One PDF is made at a
   time; the others wait their turn. */
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const SVGtoPDF = require('svg-to-pdfkit');

const C = { navy: '#1F3A63', blue: '#4F6F99', gold: '#9A7B32', goldLine: '#B79B5B', ink: '#1A2436', dim: '#7C8494', line: '#DDD5C3', light: '#EEE8DA', panel: '#FBF9F4', red: '#B3362D' };
const M = 44;                       // page margin, points
const FONT = 'Helvetica', BOLD = 'Helvetica-Bold', SERIF = 'Times-Roman', SERIFB = 'Times-Bold';

// The built-in PDF fonts only have the Windows-1252 letters.
const WIN = new Set([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ']);
const SWAP = { '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '≈': '~', '✓': 'OK', '✕': 'x', '×': 'x', '−': '-', '\u00A0': ' ', '\u2009': ' ', '\u202F': ' ' };
function T(s) {
  let out = '';
  for (const ch of String(s == null ? '' : s)) {
    const c = ch.codePointAt(0);
    if (ch === '\n' || (c >= 32 && c < 127) || (c >= 160 && c < 256) || WIN.has(ch)) out += ch;
    else if (SWAP[ch]) out += SWAP[ch];
    else if (c >= 0x2010 && c <= 0x2015) out += '-';
    else out += '?';
  }
  return out;
}

let CREST = null;
try { CREST = fs.readFileSync(path.join(__dirname, 'public', 'crest.png')); } catch (e) { CREST = null; }

function render(model, meta) {
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: M, bottom: M + 14, left: M, right: M }, bufferPages: true,
    info: { Title: T(meta.title || 'Work order report'), Author: T(meta.author || ''), Creator: 'Clubhouse IQ' } });
  const W = doc.page.width - 2 * M;
  const bottom = () => doc.page.height - M - 14;
  const room = h => { if (doc.y + h > bottom()) doc.addPage(); };
  const gap = n => { doc.y += n; };

  const text = (s, o = {}) => {
    doc.font(o.font || FONT).fontSize(o.size || 9.5).fillColor(o.color || C.ink);
    doc.text(T(s), o.x == null ? M : o.x, o.y == null ? doc.y : o.y, { width: o.width || W, align: o.align || 'left', lineGap: o.lineGap == null ? 1.5 : o.lineGap });
  };

  function head(b) {
    const top = doc.y;
    const tw = CREST ? W - 80 : W;
    text(b.club.toUpperCase(), { size: 7.5, color: C.blue, width: tw, lineGap: 0 });
    gap(3);
    text(b.title, { font: SERIFB, size: 22, color: C.navy, width: tw, lineGap: 0 });
    gap(1);
    text(b.mo, { font: SERIF, size: 13, color: C.gold, width: tw });
    text(b.dt, { size: 8.5, color: C.dim, width: tw });
    if (CREST) { try { doc.image(CREST, M + W - 64, top, { fit: [64, 64] }); } catch (e) { /* no crest */ } }
    doc.y = Math.max(doc.y, top + 66) + 6;
    doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(2.5).strokeColor(C.goldLine).stroke();
    gap(12);
  }

  function kpis(b) {
    const n = b.items.length || 1, g = 6, bw = (W - g * (n - 1)) / n, h = 44, y = doc.y;
    room(h);
    b.items.forEach(([v, l], i) => {
      const x = M + i * (bw + g);
      doc.roundedRect(x, y, bw, h, 3).lineWidth(0.7).fillAndStroke(C.panel, C.line);
      doc.font(SERIFB).fontSize(12.5).fillColor(C.navy).text(T(v.charAt(0).toUpperCase() + v.slice(1)), x + 7, y + 8, { width: bw - 14, height: 16, ellipsis: true, lineBreak: false });
      doc.font(FONT).fontSize(8).fillColor(C.dim).text(T(l), x + 7, y + 27, { width: bw - 14, lineBreak: false });
    });
    doc.y = y + h + 4;
  }

  function heading(b) {
    room(46);
    gap(b.ask ? 10 : 14);
    if (b.ask) { doc.rect(M, doc.y - 4, 3, 16).fill(C.goldLine); }
    text(String(b.t).toUpperCase(), { size: 7.5, color: C.blue, x: b.ask ? M + 9 : M, width: W - 9, lineGap: 0 });
    gap(3);
    if (!b.ask) { doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(0.6).strokeColor(C.line).stroke(); }
    gap(6);
  }

  function sub(b) {
    room(34);
    gap(8);
    if (b.g) { doc.rect(M, doc.y, 2.5, 12).fill(C.goldLine); text(b.t, { font: BOLD, size: 10, color: C.navy, x: M + 8, width: W - 8 }); }
    else text(b.t, { font: BOLD, size: 9, color: C.navy });
    gap(3);
  }

  function para(b) {
    for (const p of String(b.t).split(/\n{2,}/)) {
      doc.font(FONT).fontSize(9.5);
      room(Math.min(doc.heightOfString(T(p), { width: W }), 40));
      text(p);
      gap(5);
    }
  }

  function dimLine(b) { doc.font(FONT).fontSize(8.5); room(doc.heightOfString(T(b.t), { width: W }) + 4); text(b.t, { size: 8.5, color: C.dim }); gap(4); }

  function list(b) {
    for (const it of b.items) {
      doc.font(FONT).fontSize(9.5);
      const h = doc.heightOfString(T(it), { width: W - 12 });
      room(h + 3);
      const y = doc.y;
      doc.circle(M + 3, y + 5, 1.4).fill(C.ink);
      text(it, { x: M + 12, y, width: W - 12 });
      gap(3);
    }
  }

  // Simple table: widths from the longest words and lines, rows never split.
  function table(b, kvMode) {
    const head = kvMode ? null : b.head, rows = b.rows, n = (head || rows[0] || []).length;
    if (!n) return;
    const fs0 = rows.length > 60 ? 7.5 : 8.5, pad = 4;
    let widths;
    if (kvMode) widths = [W * 0.3, W * 0.7];
    else {
      doc.font(FONT).fontSize(fs0);
      const want = [], need = [];
      for (let i = 0; i < n; i++) {
        let mx = doc.font(BOLD).fontSize(7).widthOfString(T(head[i]).toUpperCase()) + 2 * pad, mn = mx;
        doc.font(FONT).fontSize(fs0);
        for (const r of rows.slice(0, 200)) {
          const cell = T(r[i] || '');
          for (const ln of cell.split('\n')) mx = Math.max(mx, Math.min(doc.widthOfString(ln), 320) + 2 * pad);
          for (const word of cell.split(/\s+/)) mn = Math.max(mn, Math.min(doc.widthOfString(word), 120) + 2 * pad);
          // Short lines such as dates and times stay on one line.
          for (const ln of cell.split('\n')) if (ln.length <= 22) mn = Math.max(mn, doc.widthOfString(ln) + 2 * pad);
        }
        want.push(mx); need.push(mn);
      }
      const sumWant = want.reduce((a, x) => a + x, 0);
      if (sumWant <= W) widths = want.map(x => x * W / sumWant);
      else {
        const sumNeed = need.reduce((a, x) => a + x, 0);
        if (sumNeed >= W) widths = need.map(x => x * W / sumNeed);
        else { const extra = W - sumNeed, spare = want.map((x, i) => Math.max(0, x - need[i])), ss = spare.reduce((a, x) => a + x, 0) || 1; widths = need.map((x, i) => x + extra * spare[i] / ss); }
      }
    }
    const xs = widths.reduce((a, w0, i) => (a.push(i ? a[i - 1] + widths[i - 1] : M), a), []);
    const right = new Set(b.right || []);
    const drawHead = () => {
      if (!head) return;
      const y = doc.y;
      doc.font(BOLD).fontSize(7).fillColor(C.dim);
      head.forEach((h, i) => doc.text(T(h).toUpperCase(), xs[i] + pad, y + 2, { width: widths[i] - 2 * pad, align: right.has(i) ? 'right' : 'left', lineBreak: false }));
      doc.y = y + 13;
      doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(0.6).strokeColor(C.line).stroke();
    };
    room(head ? 34 : 18);
    drawHead();
    for (const r of rows) {
      const cells = r.map(c => T(c == null ? '' : c));
      let h = 0;
      cells.forEach((c, i) => {
        doc.font(kvMode && i === 0 ? BOLD : FONT).fontSize(kvMode ? 9 : fs0);
        h = Math.max(h, doc.heightOfString(c || ' ', { width: widths[i] - 2 * pad, lineGap: 1 }));
      });
      h += 2 * pad - 1;
      if (doc.y + h > bottom()) { doc.addPage(); drawHead(); }
      const y = doc.y;
      cells.forEach((c, i) => {
        const [first, ...rest] = c.split('\n');
        const o = { width: widths[i] - 2 * pad, align: right.has(i) ? 'right' : 'left', lineGap: 1 };
        doc.font(kvMode && i === 0 ? BOLD : FONT).fontSize(kvMode ? 9 : fs0).fillColor(kvMode && i === 0 ? C.blue : (/^Active\b/.test(first) ? C.red : C.ink));
        doc.text(first || '', xs[i] + pad, y + pad - 1, o);
        if (rest.length) doc.font(FONT).fontSize((kvMode ? 9 : fs0) - 0.5).fillColor(C.dim).text(rest.join('\n'), o);
      });
      doc.y = y + h;
      doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(0.4).strokeColor(C.light).stroke();
    }
    gap(4);
  }

  function chart(b) {
    const ch = b.svg ? W * 170 / 680 : 0;
    room(28 + ch);
    gap(6);
    const y = doc.y;
    doc.font(BOLD).fontSize(9).fillColor(C.ink).text(T(b.t), M, y, { width: W * 0.42 });
    const y1 = doc.y;
    doc.font(FONT).fontSize(7.5).fillColor(C.dim).text(T(b.line), M + W * 0.42, y + 1, { width: W * 0.58, align: 'right' });
    doc.y = Math.max(y1, doc.y) + 2;
    if (b.svg) {
      const top = doc.y;
      try { SVGtoPDF(doc, b.svg, M, top, { width: W, height: ch, preserveAspectRatio: 'xMinYMin meet', fontCallback: () => FONT }); }
      catch (e) { text('(chart could not be drawn)', { size: 8, color: C.dim }); }
      doc.rect(M, top, W, ch).lineWidth(0.5).strokeColor(C.light).stroke();
      doc.y = top + ch + 4;
    }
  }

  function photos(b) {
    const g = 8, cw = (W - 2 * g) / 3, ih = cw * 0.75, chh = ih + 12;
    for (let r = 0; r < b.items.length; r += 3) {
      room(chh + 4);
      const y = doc.y;
      b.items.slice(r, r + 3).forEach((p, j) => {
        const x = M + j * (cw + g);
        // Photos are shrunk on the phone before upload; a very large one is left out rather than bloat the PDF.
        try { if (String(p.data).length > 3500000) throw new Error('too large'); doc.image(Buffer.from(p.data, 'base64'), x, y, { fit: [cw, ih], align: 'center', valign: 'center' }); }
        catch (e) { doc.rect(x, y, cw, ih).lineWidth(0.5).strokeColor(C.line).stroke(); }
        doc.font(FONT).fontSize(7).fillColor(C.dim).text(T(String(p.kind || '').toUpperCase()), x, y + ih + 2, { width: cw, lineBreak: false });
      });
      doc.y = y + chh + 4;
    }
  }

  function sig(b) {
    room(120);
    gap(26);
    let y = doc.y;
    if (b.image) { try { doc.image(Buffer.from(b.image, 'base64'), M, y, { fit: [220, 52] }); } catch (e) { /* no image */ } }
    y += 56; doc.y = y;
    doc.moveTo(M, y).lineTo(M + 250, y).lineWidth(0.8).strokeColor(C.ink).stroke();
    gap(4);
    text(b.name, { font: BOLD, size: 10.5, width: 250 });
    if (b.title) text(b.title, { width: 250 });
    text(b.club, { width: 250 });
    if (b.contact) text(b.contact, { size: 8.5, color: C.dim, width: 250 });
    text(b.day, { size: 8.5, color: C.dim, width: 250 });
  }

  for (const b of model) {
    switch (b.k) {
      case 'head': head(b); break;
      case 'kpis': kpis(b); break;
      case 'h': heading(b); break;
      case 'sub': sub(b); break;
      case 'p': para(b); break;
      case 'dim': dimLine(b); break;
      case 'tot': text(b.t, { font: BOLD, align: 'right' }); gap(4); break;
      case 'list': list(b); break;
      case 'kv': table(b, true); break;
      case 'table': table(b, false); break;
      case 'chart': chart(b); break;
      case 'photos': photos(b); break;
      case 'sig': sig(b); break;
    }
  }

  // Footer and page numbers on every page.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom; doc.page.margins.bottom = 0;
    doc.font(FONT).fontSize(7.5).fillColor(C.dim)
      .text(T(`${meta.foot || 'Generated by Clubhouse IQ'} · Page ${i + 1} of ${range.count}`), M, doc.page.height - M + 2, { width: W, align: 'center', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
  return doc;
}

// One at a time, so a burst of taps can't stack up memory: the report is
// gathered and drawn inside the queue, and a long line of waiting PDFs is
// turned away rather than queued.
let chain = Promise.resolve(), waiting = 0;
const MAX_WAITING = 2;
function queue(fn) {
  if (waiting >= MAX_WAITING) { const e = new Error('busy'); e.busy = true; return Promise.reject(e); }
  waiting++;
  const p = chain.then(fn, fn);
  chain = p.then(() => { waiting--; }, () => { waiting--; });
  return p;
}
function toBuffer(model, meta) {
  return new Promise((ok, no) => {
    try {
      const doc = render(model, meta), parts = [];
      doc.on('data', d => parts.push(d));
      doc.on('end', () => ok(Buffer.concat(parts)));
      doc.on('error', no);
      doc.end();
    } catch (e) { no(e); }
  });
}

module.exports = { toBuffer, render, queue };
