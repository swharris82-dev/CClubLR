# Clubhouse IQ Starter

The entry-level Clubhouse IQ that any golf or country club can download, set up in a few minutes, and pay for monthly. One server holds every club, with each club's data kept apart. Clubs that want more move up to **Pro** or **Plant**, which run on the full Clubhouse IQ built at the Country Club of Little Rock (repo `CClubLR`, `main`).

| | Starter (this app) | Pro | Plant |
|---|---|---|---|
| Runs on | This server, shared by all clubs | Full Clubhouse IQ, one server per club | Same as Pro, plus the gateway PC on site |
| How a club gets it | Self-serve: Play Store or website, 30-day trial, Stripe | You set it up after an upgrade request | You set it up, survey the BAS, install the gateway |
| Price | $99/mo or $990/yr per club | $249/mo or $2,490/yr | By consultation, plus gateway install |
| Features | Buildings, equipment, work orders with photos, staff request page with QR signs, recurring PM, logo and colors, English and Spanish, 10 users, 250 assets | + AI diagnosis, plate scanner, live video, PM readings and rounds, life safety, kitchen logs, parts, vendors, capital plan, unlimited | + live central plant, AHU/FCU/zone readings and alarms, 3D map, floor plans, remote setpoints and dampers |

## The website and the app
- `/` is the public website (`public/site.html`): what it does, prices, questions, contact form. `/app` is the app. The Android app gets the app at both addresses, so it never shows prices.
- Prices are typed in `public/site.html` and in `TIERS` in `catalog.js`. Change both.
- Contact form messages go to `SALES_EMAIL` and to More > Owner console > Website inquiries.

## What's in it

- **Sign-up and trial.** A club signs up with its name, the admin's name, email and password. It gets a 30-day trial (`TRIAL_DAYS`) with no card.
- **Setup guide.** Logo upload and club colors (8 presets or custom), building checklist, equipment counts per building (tags AHU-1, AHU-2... are made automatically), and standard PM for every unit in one tap.
- **Today.** Open, urgent, new staff requests, PM overdue and due this week, finished in 30 days, equipment down.
- **Work orders.** Photos before and after, assign, start, hold, finish with what was done, hours and sign-off, notes, tracking code. Department staff see only their own requests.
- **Equipment.** By building, with search, status (running, needs attention, down), nameplate fields, open work, PM and service history.
- **PM.** Tasks every N days with a checklist. A work order opens by itself inside the lead window. Closing it rolls the next date.
- **Staff request page.** `/r/CODE` per club, no login, English and Spanish, photo, urgent flag, tracking lookup. Printable QR signs, one or one per building, using the club's logo and colors.
- **Roles.** Admin, manager, technician, department staff, view only. Checked on the server.
- **Upgrade showcase.** Every Pro and Plant feature has a **See it** link that opens that screen in the full app running in demo mode (`SHOWCASE_URL`). **Talk to us** sends you an upgrade request by email and puts it in the Owner console. Locked Pro/Plant tiles in More and on each equipment record lead to the same screen.
- **Billing.** Stripe Checkout and the Stripe customer portal, monthly and yearly, keeping whatever trial is left. When the trial ends or a card fails (after 7 days of grace), the club goes read-only: it can still see and export everything and the request page pauses.
- **Export.** CSV of equipment, work orders and PM. A full backup in the **full Clubhouse IQ's database format**, which is how a club moves up (below).
- **Owner console** (More > Owner console, for `OWNER_EMAILS`). Every club with users, assets, work orders, last sign-in and trial status. Extend a trial, comp a club, set its plan, and set the "moved to" address that shows the club a banner pointing to its new server. Upgrade requests with a Mark handled button.
- **Sample club.** "Look around a sample club" makes a private copy with made-up data, no sign-up. It can't invite, email or bill, and is deleted after 24 hours (`extras.js`).
- **Works without signal.** Screens already opened still open. New work orders, updates, notes and equipment status wait on the phone and send in order. `client_ref` stops doubles.
- **Import.** Paste rows from a spreadsheet or pick a CSV. Preview first, then add.
- **Password reset** by email. Needs `SMTP_*`; without it the screen sends people to their club admin. A password change signs out other devices.
- **Nightly copy** of the database in `/var/data/backups`, last 7 kept. It's on the same disk, so also download one now and then and keep Render's disk snapshots on.
- **App store must-haves.** In-app account and club deletion, `/privacy`, `/terms`, `/delete-account`, `/support`.

## Live services (Render, workspace "My Workspace")

| Service | Address | Plan | From |
|---|---|---|---|
| clubhouse-iq (CCLR, unchanged) | clubhouse-iq.onrender.com | Starter + disk | CClubLR `main` |
| clubhouse-iq-starter-6lgd | https://clubhouse-iq-starter-6lgd.onrender.com | Starter + 5 GB disk, about $8.25/mo | CClubLR `starter-edition` (Blueprint, auto-syncs on push) |
| clubhouse-iq-showcase | https://clubhouse-iq-showcase.onrender.com | Free (sleeps when idle, first load takes about a minute) | CClubLR `showcase`, demo mode, "Demo Country Club", scripted AI |

The showcase runs scripted AI answers (written diagnosis, equipment brief, plate reader and a full live video call) because it has no AI key. Add `GEMINI_API_KEY` to that service to switch it to the real AI. Anyone with the link would then use your Gemini quota.

## Deploy the Starter server (Render)

1. Render > New > Blueprint > this repo, branch `starter-edition`. It reads `render.yaml`: a Starter web service with a 5 GB disk at `/var/data`.
2. Fill in the settings it asks for:

| Setting | What to put |
|---|---|
| `OWNER_EMAILS` | Your sign-in email. Sign up a club with it to get the Owner console. |
| `SALES_EMAIL` | Where new-trial and upgrade-request emails go |
| `SUPPORT_EMAIL` | Shown on the privacy, terms and help pages. Play requires a contact email. |
| `SHOWCASE_URL` | The demo server (step 4) |
| `PUBLIC_URL` | This service's own address, like `https://clubhouse-iq-starter.onrender.com` |
| `STRIPE_*`, `PRICE_LABEL_*` | Step 3 |
| `SMTP_*`, `MAIL_FROM` | Any SMTP account. Without it the app works, but invites, alerts and sales emails are skipped (temporary passwords still show on screen). |

3. **Stripe.**
   - Create a product "Clubhouse IQ Starter" with a monthly price and a yearly price. Put their `price_...` IDs in `STRIPE_PRICE_MONTHLY` and `STRIPE_PRICE_ANNUAL`, and the secret key in `STRIPE_SECRET_KEY`.
   - Add a webhook endpoint at `https://<your address>/api/stripe/webhook` with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` and `invoice.payment_failed`. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
   - Turn on the customer portal (Settings > Billing > Customer portal) so clubs can change their card and cancel.
4. **Showcase.** Make a second Render service from `CClubLR` `main` with `DEMO_MODE=true` on the free plan. Demo mode signs everyone in as a demo admin and runs the simulated plant, so it never touches real data. **Do not** point `SHOWCASE_URL` at the club's live app. The full app shows the CCLR crest and name. Get the club's OK before showing it publicly, or swap `public/crest.png` and `PROPERTY_NAME` on the showcase service.

## Moving a club up to Pro or Plant

1. The club sends a request from Upgrade. You get the email and it shows in the Owner console.
2. Stand up the club's full Clubhouse IQ server: `CClubLR/new-site-deploy-guide.md`. Set **`SITE_DATA=none`** on it so it doesn't load CCLR's air handler and filter lists. That switch is in the `pro-new-site-switch` branch of CClubLR until it's merged.
3. The club's admin downloads **More > Export > Full backup** (or you sign in to the Starter as them). On the new server, sign up the first account, then use Team > Backup > Restore with that file. The buildings, equipment, nameplates, work orders with photos and notes, PM schedule, finished work as service history, and every login and password all come over.
4. In the Owner console, set the club's plan and the "Moved to" address. Their Starter app shows a banner pointing them to the new address. Cancel their Starter subscription in Stripe and bill Pro/Plant however you've agreed.

## Android app (Google Play)

`android/` is a WebView app (`app.clubhouseiq.starter`, API 36) that opens the Starter server. It's the same shell as the CCLR app, made generic: any club signs in and the server decides what they see. It adds `ClubhouseIQ-Android` to the user agent, and the server then hides prices and Stripe in the app (see Play billing below).

- **Build:** the "Android bundle" GitHub Action builds a signed `.aab` (set the secrets listed at the top of `.github/workflows/android.yml`, and a repository variable `APP_URL`). Or locally: `cd android && gradle bundleRelease -PappUrl=https://your-address/ -PversionCode=1`.
- **Upload key:** make one once on your PC with `keytool -genkeypair -v -keystore upload.jks -alias clubhouseiq-starter -keyalg RSA -keysize 2048 -validity 10000`. Keep it and its password safe. Play App Signing holds the real signing key.
- The store listing text, data safety answers and checklist are in `docs/play-store.md`.

**Play billing.** Google requires Play's own billing for business software that's sold inside an app. This app sells nothing inside it: no prices, no buy buttons, no links to Stripe. Clubs subscribe on the website. Upgrade requests are a contact form, not a purchase. Keep it that way. If a Play review objects to the upgrade request form, hide it in the Android build the way Billing already is.

## Run it locally

```
npm install
JWT_SECRET=dev OWNER_EMAILS=you@example.com npm start      # http://localhost:3000
npm test                                                     # end-to-end API test on a throwaway database
```

## Code map

| File | What |
|---|---|
| `server.js` | Every route: sign-up, auth, club settings, buildings, equipment, work orders, PM, team, request page, upgrade, owner console |
| `db.js` | SQLite schema. Every table has `club_id`, and every query filters on it |
| `catalog.js` | Equipment types (named to match the full app), building templates, standard PM by type, the tier list and its showcase links, Starter limits |
| `billing.js` | Stripe Checkout, portal and signed webhook, with no SDK |
| `export.js` | CSV export and the backup in the full app's format |
| `mail.js` | SMTP email |
| `extras.js` | Sample club, password reset, contact form, import, nightly copy |
| `public/site.html` | The public website |
| `public/app.js`, `app.css`, `i18n.js` | The app. Spanish lives in `i18n.js`, English on the left |
| `public/request.html` | The public staff request page |
| `public/legal.html` | Privacy, terms, account deletion, support |
| `android/` | The Play Store app |
| `test/smoke.js` | Sign-up through export, including one club trying to reach another club's records |
