// Stripe subscriptions for Starter, with no Stripe SDK: plain HTTPS calls.
// Checkout and the customer portal run on the website only. The Android app
// never shows prices or a buy button (Google Play billing rules).
//
// Settings (Render environment):
//   STRIPE_SECRET_KEY       sk_live_... or sk_test_...
//   STRIPE_PRICE_MONTHLY    price_... for Starter monthly
//   STRIPE_PRICE_ANNUAL     price_... for Starter annual (optional)
//   STRIPE_WEBHOOK_SECRET   whsec_... from the webhook endpoint
//   PUBLIC_URL              https://your-starter-address (for return links)
const crypto = require('crypto');
const { db } = require('./db');
const KEY = process.env.STRIPE_SECRET_KEY || '';
const PRICES = { month: process.env.STRIPE_PRICE_MONTHLY || '', year: process.env.STRIPE_PRICE_ANNUAL || '' };
const WH = process.env.STRIPE_WEBHOOK_SECRET || '';

function form(obj, pre = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = pre ? `${pre}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out); else out.push(encodeURIComponent(key) + '=' + encodeURIComponent(v));
  }
  return out.join('&');
}
async function stripe(method, path, body) {
  const r = await fetch('https://api.stripe.com/v1' + path, { method,
    headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body: body ? form(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || 'Stripe error');
  return j;
}
const ready = () => !!(KEY && PRICES.month);
const base = req => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

function mapStatus(s) {
  if (s === 'active') return 'active';
  if (s === 'trialing') return 'trialing';
  if (s === 'past_due' || s === 'unpaid' || s === 'incomplete') return 'past_due';
  return 'canceled';
}
function applySub(sub, clubId) {
  const id = clubId || (sub.metadata && +sub.metadata.club_id) ||
    (db.prepare('SELECT id FROM clubs WHERE stripe_customer=?').get(sub.customer) || {}).id;
  if (!id) return;
  const item = sub.items && sub.items.data && sub.items.data[0];
  const interval = item && item.price && item.price.recurring ? item.price.recurring.interval : '';
  const end = sub.current_period_end || (item && item.current_period_end);
  db.prepare('UPDATE clubs SET stripe_customer=?, stripe_sub=?, status=?, billing_interval=?, period_end=?, trial_ends=COALESCE(?, trial_ends) WHERE id=?')
    .run(sub.customer, sub.id, mapStatus(sub.status), interval, end ? new Date(end * 1000).toISOString() : null,
      sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null, id);
}

function mount(app, auth, adminOnly, { isAppShell }) {
  app.get('/api/billing', auth, (req, res) => {
    const c = req.club;
    res.json({ ready: ready(), annual: !!PRICES.year, inApp: !isAppShell(req), status: c.status, interval: c.billing_interval,
      period_end: c.period_end, has_customer: !!c.stripe_customer, comped: !!c.comped,
      price_label: { month: process.env.PRICE_LABEL_MONTHLY || '', year: process.env.PRICE_LABEL_ANNUAL || '' } });
  });
  app.post('/api/billing/checkout', auth, adminOnly, async (req, res) => {
    if (isAppShell(req)) return res.status(400).json({ error: 'Manage the subscription on the website.' });
    if (!ready()) return res.status(400).json({ error: 'Billing is not set up on this server yet.' });
    const c = req.club, interval = req.body && req.body.interval === 'year' && PRICES.year ? 'year' : 'month';
    try {
      let cust = c.stripe_customer;
      if (!cust) {
        cust = (await stripe('POST', '/customers', { name: c.name, email: req.user.email, metadata: { club_id: c.id } })).id;
        db.prepare('UPDATE clubs SET stripe_customer=? WHERE id=?').run(cust, c.id);
      }
      // Keep whatever is left of the free trial. Stripe needs a trial end at
      // least 48 hours out, so a nearly-used trial just bills now.
      const left = c.status === 'trialing' && c.trial_ends ? Math.floor(new Date(c.trial_ends).getTime() / 1000) : 0;
      const sub = { metadata: { club_id: c.id } };
      if (left > Date.now() / 1000 + 172800) sub.trial_end = left;
      const s = await stripe('POST', '/checkout/sessions', {
        mode: 'subscription', customer: cust, client_reference_id: c.id, line_items: [{ price: PRICES[interval], quantity: 1 }],
        subscription_data: sub, allow_promotion_codes: 'true', billing_address_collection: 'auto',
        success_url: base(req) + '/app#billing?ok=1', cancel_url: base(req) + '/app#billing'
      });
      res.json({ url: s.url });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  app.post('/api/billing/portal', auth, adminOnly, async (req, res) => {
    if (isAppShell(req)) return res.status(400).json({ error: 'Manage the subscription on the website.' });
    if (!req.club.stripe_customer) return res.status(400).json({ error: 'No subscription yet' });
    try { res.json({ url: (await stripe('POST', '/billing_portal/sessions', { customer: req.club.stripe_customer, return_url: base(req) + '/app#billing' })).url }); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });
}

// Stripe signs each event: header "t=...,v1=..." over "t.body" with the secret.
async function webhook(req, res) {
  const raw = req.body instanceof Buffer ? req.body.toString('utf8') : '';
  const sig = String(req.get('stripe-signature') || '');
  const t = (/t=(\d+)/.exec(sig) || [])[1];
  const v1s = [...sig.matchAll(/v1=([0-9a-f]+)/g)].map(m => m[1]);
  if (!WH || !t || !v1s.length) return res.status(400).send('no signature');
  const want = crypto.createHmac('sha256', WH).update(`${t}.${raw}`).digest('hex');
  const ok = v1s.some(v => v.length === want.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(want)));
  if (!ok || Math.abs(Date.now() / 1000 - +t) > 600) return res.status(400).send('bad signature');
  let ev; try { ev = JSON.parse(raw); } catch (e) { return res.status(400).send('bad json'); }
  try {
    const o = ev.data && ev.data.object;
    if (ev.type === 'checkout.session.completed' && o.subscription) {
      const cid = +o.client_reference_id;
      if (cid) db.prepare('UPDATE clubs SET stripe_customer=?, stripe_sub=? WHERE id=?').run(o.customer, o.subscription, cid);
      if (KEY) applySub(await stripe('GET', '/subscriptions/' + o.subscription), cid);
    } else if (/^customer\.subscription\.(created|updated|deleted)$/.test(ev.type)) {
      applySub(o);
    } else if (ev.type === 'invoice.payment_failed' && o.customer) {
      db.prepare(`UPDATE clubs SET status='past_due' WHERE stripe_customer=? AND status='active'`).run(o.customer);
    }
  } catch (e) { console.log('  webhook error: ' + e.message); return res.status(500).send('error'); }
  res.json({ received: true });
}

async function cancel(club) { if (KEY && club.stripe_sub) await stripe('DELETE', '/subscriptions/' + club.stripe_sub); }

module.exports = { mount, webhook, ready, cancel, applySub };
