# Stripe setup for Clubhouse IQ Starter

Account: Harris Services LLC. The Stripe connector in Claude only has read access, so these steps are yours (about 15 minutes). Or reconnect Stripe in Claude with write access and ask Claude to do steps 2 and 3.

## 1. Activate the account (required before any club can pay)
dashboard.stripe.com > Activate payments. Stripe still needs: business type, a representative (name, date of birth), product description, website, support phone, statement descriptor, and a bank account for payouts.
- Website: https://clubhouse-iq-starter-6lgd.onrender.com
- Product description: "Subscription software for golf and country club maintenance: work orders, equipment and preventive maintenance."
- Statement descriptor: CLUBHOUSE IQ

## 2. Products and prices (Product catalog > Add product)
| Product | Price | Billing |
|---|---|---|
| Clubhouse IQ Starter | $99.00 | Monthly, recurring |
| Clubhouse IQ Starter | $990.00 | Yearly, recurring (add as a second price on the same product) |
| Clubhouse IQ Pro | $249.00 and $2,490.00 | Monthly and yearly. For invoicing Pro clubs, not used by the Starter app |

Plant has no fixed price. Quote it after the consultation and bill it with a Stripe invoice. The gateway install can go on the same invoice as a one-time line.

Copy the two Starter price IDs (start with `price_`).

## 3. Webhook (Developers > Webhooks > Add endpoint)
- URL: `https://clubhouse-iq-starter-6lgd.onrender.com/api/stripe/webhook`
- Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`
- Copy its signing secret (starts with `whsec_`).

## 4. Customer portal
Settings > Billing > Customer portal: turn on cancel subscription, update payment method, view invoices, and switching between the monthly and yearly Starter prices.

## 5. Put the values into Render
Render > clubhouse-iq-starter-6lgd > Environment > edit, then Save and deploy:
- `STRIPE_SECRET_KEY`: Developers > API keys > Secret key (`sk_live_...`)
- `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL`: the two Starter price IDs
- `STRIPE_WEBHOOK_SECRET`: the `whsec_...` value

Then test: start a trial on the website, open More > Billing as the admin, subscribe with a real card, check the club shows Active, and refund yourself in Stripe.
