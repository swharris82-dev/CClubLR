# Google Play listing: Clubhouse IQ Starter

## Checklist before the first upload
1. Starter server live, with `SUPPORT_EMAIL` set, and `/privacy` and `/delete-account` opening.
2. Google Play developer account. Register it as an organization if you can: it avoids the 12-tester, 14-day closed test that new personal accounts must run first.
3. Upload key: on your PC, run `android/make-upload-key.bat`. It makes `upload.jks` and tells you the three GitHub secrets to add. Then GitHub > CClubLR > Actions > "Android bundle" > Run workflow (branch `starter-edition`, version code 1) and download the `.aab` from the run.
4. Play Console > Create app: name "Clubhouse IQ", default language English (US), App, Free. Accept the declarations.
5. Fill in the sections below, upload the `.aab` to Internal testing, try it on your phone, then promote it to Production.
6. Raise `versionCode` by 1 on every upload.

## Store listing
**App name:** Clubhouse IQ

**Short description (80 max):**
Work orders, equipment and preventive maintenance for golf and country clubs.

**Full description:**
Clubhouse IQ is the maintenance app for golf and country clubs, built by a facilities technician at a private club.

Put every building and piece of equipment in one place, get problems reported from anywhere on the property, and stay ahead of preventive maintenance.

SET UP IN MINUTES
• Your club's logo and colors on every screen
• Pick your buildings: clubhouse, golf shop, cart barn, pool, tennis and more
• Paste your equipment list from a spreadsheet, or count your equipment and get tags and standard PM for all of it in one step

WORK ORDERS
• Photos before and after, priority, assignment and notes
• Finish with what was done, hours and sign-off
• Every job builds the equipment's service history

STAFF REQUESTS WITH NO LOGIN
• Kitchen, golf, tennis and pool staff scan a QR sign and report a problem
• Each request gets a tracking code they can check
• Print signs with your logo for every building

PREVENTIVE MAINTENANCE
• Standard schedules for air handlers, rooftop units, boilers, chillers, cooling towers, walk-ins, ice machines, pool equipment, generators and more
• Work orders open by themselves when PM comes due

WORKS WITHOUT SIGNAL
• Open jobs, update them and write new ones in basements and attics
• Changes wait on the phone and send when you're back in range

BUILT FOR THE WHOLE CREW
• English and Spanish on every screen
• Roles for admins, managers, technicians, department staff and view-only
• Export to Excel any time

GROW INTO PRO AND PLANT
Clubs that want AI diagnosis, a life safety program, kitchen compliance logs, a capital plan, or a live central plant and BAS monitor can move up, with all their records.

Clubhouse IQ needs a club account. Start a free trial from the sign-in screen, or look around a sample club first.

**Category:** Business. **Tags:** maintenance, facilities, work orders.
**Contact email:** swharris82@gmail.com (or a business address once you have one). **Website:** https://clubhouse-iq-starter-6lgd.onrender.com **Privacy policy:** `https://clubhouse-iq-starter-6lgd.onrender.com/privacy`

**Graphics (ready in `docs/play/`):**
- App icon 512 x 512: `icon-512.png`
- Feature graphic 1024 x 500: `feature-graphic-1024x500.png`
- Phone screenshots 1082 x 1922, in this order: `phone-1-today`, `phone-2-work`, `phone-3-equip`, `phone-4-pm`, `phone-6-request`, `phone-5-upgrade`. All use the sample "Demo Country Club" with the generic crest.

## App content answers
- **Privacy policy:** `https://clubhouse-iq-starter-6lgd.onrender.com/privacy`
- **Ads:** No ads.
- **App access:** Restricted. The quickest route for the reviewer is **Look around a sample club** on the sign-in screen: no login needed. Also give a real login: on the live server, start a trial for a club named "Play Review Club", run the setup guide, and give its admin email and password. Then extend its trial 90 days from the Owner console so the reviewer never hits the paywall. Note: "Sign in with the account below. New clubs can also start a free trial from the sign-in screen."
- **Content rating:** questionnaire, category Utility/Productivity. No violence, sexual content, gambling or user-to-user chat with strangers. Expected rating: Everyone.
- **Target audience:** 18 and over.
- **News app:** No. **Government app:** No. **Financial features:** None.
- **Health:** No. **Data safety:** below.

## Data safety form
Data is encrypted in transit: **Yes.** Users can ask for deletion: **Yes** (in the app, plus `https://clubhouse-iq-starter-6lgd.onrender.com/delete-account`).

| Data type | Collected | Shared | Required? | Why |
|---|---|---|---|---|
| Personal info: Name | Yes | No | Required | App functionality, account management |
| Personal info: Email address | Yes | No | Required | Account management, app functionality |
| Personal info: Phone number | Yes (only if typed on a request) | No | Optional | App functionality |
| Photos and videos: Photos | Yes | No | Optional | App functionality (work order photos, club logo) |
| App activity: Other user-generated content | Yes | No | Required | App functionality (work orders, notes, equipment records) |

Not collected: location, contacts, financial info (Stripe handles cards on the website, not in the app), health, messages, audio, files, calendar, device IDs, web history. No data goes to advertisers or data brokers. Providers that process data for the service (hosting, email delivery) count as "service providers," not "sharing."

## Permissions in the app
- `INTERNET`, `ACCESS_NETWORK_STATE`: to reach the server and show the no-signal screen
- `CAMERA`: only when someone takes a work order photo. Asked at that moment.

## Payments
The app is free to download and sells nothing inside it. It shows no prices, no buy buttons and no links to a payment page. Clubs subscribe on the website. That's Google's "consumption-only" model. Don't add pricing or Stripe links to the Android build.
