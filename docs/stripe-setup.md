# Stripe setup for Clubhouse IQ Starter

Account: Harris Services LLC (live mode).

## Done (Dec 5, 2026)
| Item | ID |
|---|---|
| Product: Clubhouse IQ Starter | prod_VktrnEHcPWOfol |
| Starter $99/month | price_1UjO3IBnOFHuu4xG64VEUqkt (set as STRIPE_PRICE_MONTHLY on Render) |
| Starter $990/year | price_1UjO3OBnOFHuu4xGxnNXFEFp (set as STRIPE_PRICE_ANNUAL on Render) |
| Product: Clubhouse IQ Pro | prod_Vktr81TVK1W6ot |
| Pro $249/month | price_1UjO3OBnOFHuu4xGUWKyQJ6U (for invoicing Pro clubs) |
| Pro $2,490/year | price_1UjO3TBnOFHuu4xGW2gVxlEu |
| Webhook to the Starter server, 5 events | we_1UjO3aBnOFHuu4xGBpjLAVaK |
| Customer portal: cancel at period end, card, invoices, switch monthly/yearly | bpc_1UjO3hBnOFHuu4xGtkgQNgMt |

Plant has no fixed price. Quote it after the consultation and bill with a Stripe invoice. Put the gateway install on the same invoice as a one-time line.

## Still to do (yours)
1. **Activate the account.** dashboard.stripe.com > Activate payments. Stripe needs: business type, a representative (name, date of birth), product description, website, support phone, statement descriptor, and a bank account for payouts.
   - Website: https://clubhouse-iq-starter-6lgd.onrender.com
   - Product description: "Subscription software for golf and country club maintenance: work orders, equipment and preventive maintenance."
   - Statement descriptor: CLUBHOUSE IQ
2. **Two secret values into Render.** Render > clubhouse-iq-starter-6lgd > Environment > Edit:
   - `STRIPE_SECRET_KEY`: Stripe > Developers > API keys > Secret key (`sk_live_...`)
   - `STRIPE_WEBHOOK_SECRET`: Stripe > Developers > Webhooks > the Clubhouse IQ endpoint > Signing secret > Reveal (`whsec_...`)
   - Then Save, rebuild, and deploy.
3. **Test.** Start a trial on the website, open More > Billing as the admin, subscribe with your own card, check the club shows Active, then refund yourself in Stripe.
