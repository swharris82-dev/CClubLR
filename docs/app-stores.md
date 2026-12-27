# Clubhouse IQ on Google Play and the App Store: employees only

This is the Country Club of Little Rock's own app (`org.cclr.clubhouseiq`). It is separate from Clubhouse IQ Starter, the public product (`app.clubhouseiq.starter`).

| | Android | iPhone |
| --- | --- | --- |
| How it's kept to employees | Internal testing track: only email addresses on the list can install, 100 at most | TestFlight first (invited emails), then an **unlisted** App Store app: not in search, opens only from a link |
| Google or Apple review | Usually none on this track | Yes |
| Who can sign in | Accounts an admin made or approved | Same |

Anyone who gets the App Store link can install the app, but sees only a sign-in screen. The account approval is the lock. Consider setting `ALLOW_SIGNUP=false` in Render so only admins create accounts.

## Before either store
1. **Written OK from the club** to use its name and crest, and a decision on whose developer accounts these are. Both stores ask for the right to use the brand. Apple may ask for proof.
2. **The release branch live** on clubhouse-iq.onrender.com. The privacy policy, account deletion page and AI permission screen are part of it.
3. **A reviewer login:** Team > Add a person, role **View only**, with a password made for this alone. Turn it off after approval. It can read club records and can't change anything. Never give a reviewer a technician login: that role can change the BAS.

## Google Play
1. Developer account at play.google.com/console ($25 once). An organization account needs the club's D-U-N-S number.
2. GitHub > CClubLR > Settings > Secrets and variables > Actions. Add:
   - `CCLR_KEYSTORE_B64`: the original upload key as text. On Windows: `certutil -encodehex -f clubhouseiq-upload.jks key.txt 0x40000001`, then paste what's in key.txt.
   - `CCLR_KEYSTORE_PASS`: its password.
3. Actions > **Android app** > Run workflow > check **signed**. Download `clubhouse-iq-play`. The `.aab` is for Google.
4. Play Console > Create app: "Clubhouse IQ", English (US), App, Free.
5. Test and release > Testing > Internal testing > Create release, upload the `.aab`. On Testers, add an email list of staff Google accounts, then send them the opt-in link.
6. Phones with an older copy that didn't come from Google Play may need it uninstalled first.

Phone alerts (optional): make a Firebase project, add Android app `org.cclr.clubhouseiq`, put `google-services.json` in the `GOOGLE_SERVICES_JSON` secret and the service account JSON in Render as `FIREBASE_SERVICE_ACCOUNT`.

Tag links that open the app: copy the SHA-256 from Play Console > App integrity into Render as `ANDROID_CERT_SHA256`.

## App Store
1. Apple Developer Program ($99 a year). An organization account needs a D-U-N-S number and shows the club's name as the seller. An individual account shows the person's name.
2. App Store Connect > Users and Access > Integrations > App Store Connect API: make a **Team key** with the **Admin** role. Download the `.p8` (one chance).
3. GitHub secrets: `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (all the text in the .p8).
4. developer.apple.com > Identifiers. Make the App Group `group.org.cclr.clubhouseiq` and three App IDs, each with that group:
   - `org.cclr.clubhouseiq`: also Push Notifications, NFC Tag Reading, Associated Domains, Time Sensitive Notifications
   - `org.cclr.clubhouseiq.widget`
   - `org.cclr.clubhouseiq.share`
5. App Store Connect > Apps > New App: iOS, "Clubhouse IQ CCLR" (names must be unique), bundle ID `org.cclr.clubhouseiq`, SKU `cclr-ciq`.
6. Actions > **iPhone app** > Run workflow > check **upload**. The build shows up in TestFlight.
7. TestFlight: add your staff, install, and try it on a real iPhone. Builds stop working after 90 days.
8. Fill in the listing below, set the release to **manual**, and submit for review with the review notes.
9. Right after submitting, send the unlisted request: developer.apple.com/contact/request/unlisted-app. Apple declines requests for apps that aren't submitted yet. Release only once Pricing and Availability says Unlisted.

Phone alerts: Keys > + > Apple Push Notifications service. In Render set `APNS_KEY`, `APNS_KEY_ID`, `APPLE_TEAM_ID`. The Team ID also turns on tag links.

## Listing text (both stores)
- **Name:** Clubhouse IQ (Apple: Clubhouse IQ CCLR)
- **Subtitle / short description:** Maintenance app for CCLR staff
- **Category:** Business
- **Keywords (Apple):** maintenance,work orders,facilities,equipment,HVAC,inspections
- **Privacy policy:** https://clubhouse-iq.onrender.com/privacy.html
- **Account deletion:** https://clubhouse-iq.onrender.com/delete-account.html
- **Support:** needs a page or address the club agrees to
- **Description:**

> Clubhouse IQ is the maintenance app for employees of the Country Club of Little Rock. A club account is required.
>
> Track work orders, equipment history and preventive maintenance. Tap an NFC tag to open a machine's record. See the central plant and its alarms. Run life safety and kitchen checks. Keep records on the phone for mechanical rooms with no signal. English and Spanish.

## Review notes for Apple
> This app is for employees of one organization, the Country Club of Little Rock, on their own phones. It is intended for **unlisted distribution**, and we are submitting the unlisted app request.
>
> Sign in with the demo account above. It is view-only because the app can control live building equipment. New accounts need approval from a club administrator.
>
> Native features: NFC equipment tags, alerts for plant alarms, offline records, home and lock screen widgets, on-device nameplate and barcode reading, Face ID lock, photo sharing into work orders, and Siri shortcuts.
>
> AI: before any personal data goes to a third-party AI service, the app shows what is sent and to whom (Google Gemini or Anthropic Claude) and asks permission. It can be turned off under My account.

Attach a short screen recording from a real iPhone of an NFC scan and a work order, since the view-only account can't create one.

## App Privacy answers (Apple)
Collected, linked to the person, app functionality only, no tracking: name, email address, phone number, photos or videos, audio data, other user content, user ID, device ID (alert token). Nothing else.

## Google Data safety
Apps only on the internal testing track are exempt. If it ever moves to production, use the Apple answers above. Encrypted in transit: yes. Deletion can be requested: yes.

## Age rating
No to every content question. Business tool, 4+ / Everyone.
