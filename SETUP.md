# Clubhouse IQ Setup

Equipment tracking, work history, and AI diagnostics for the Country Club of Little Rock.
Node + SQLite. One codebase, no external database to configure. Forked from Unit IQ.

## Version 2: what changed

- **New look.** Bottom navigation on phones (Work, Equipment, Diagnose, Dashboard, More), a side rail on wide screens, and a cleaner card layout everywhere. The styling lives in `public/app.css`.
- **Live video diagnosis.** On the Diagnose screen, Start live video opens the camera and microphone and connects the tech to Gemini Live. It sees the equipment, talks back out loud with captions, and already knows the open equipment's record, history, and plant status. Ending the call drafts a history entry to review and save. Code: `public/live-ui.js`, routes `/api/live/token` and `/api/live/summary` in `server.js`.
- **AI that says what is wrong.** All AI calls go through `ai.js`. It works with a Google Gemini key, an Anthropic key, or both (one backs up the other). More > Check AI connection runs a real test of each key and reports the result in plain words.
- **Backup and restore.** More > Back up data (admin) downloads the whole database as one file and can restore one. This is how the data moves to a new host.

## Move to a new Render account

1. On the old site, sign in as admin: More > Back up data > Download backup file. (If the old site cannot be reached any more, skip this and start fresh.)
2. Create the new Render account at render.com and connect GitHub to it.
3. New > Blueprint > pick `swharris82-dev/CClubLR`. Render reads `render.yaml` and sets up the service, a 1 GB disk, and the settings.
4. When it asks, paste `GEMINI_API_KEY` (from aistudio.google.com, API keys). `ANTHROPIC_API_KEY` is optional.
5. Deploy. Open the new address and create the first account. The first account is the admin.
6. More > Back up data > Restore from a backup, and pick the file from step 1. The app restarts with all the old data and the old logins.
7. More > Check AI connection. Everything should be green.
8. In Render, add `PUBLIC_URL` with the new address so QR tags and emails point at it.

The Android app has the old address built in (`android/app/build.gradle`, `APP_URL`). Change it to the new address and rebuild before handing out a new APK. The rebuilt app also asks for the microphone, which live video needs.

## Environment variables for AI

| Variable | Notes |
|---|---|
| `GEMINI_API_KEY` | Google Gemini. Runs written diagnosis, the plate reader, briefs, and is required for live video. |
| `ANTHROPIC_API_KEY` | Anthropic Claude. Optional. Runs everything except live video, and backs up Gemini if both are set. |
| `AI_PROVIDER` | Optional. `gemini` or `anthropic` to pick which goes first when both keys are set. |
| `GEMINI_MODEL`, `GEMINI_LIVE_MODEL`, `ANTHROPIC_MODEL`, `GEMINI_VOICE` | Optional overrides. Defaults: `gemini-3.8-flash`, `gemini-3.8-live`, `claude-sonnet-5-5`, `Kore`. |

Live video needs HTTPS (Render provides it) and a browser that allows camera and microphone. Calls run up to 30 minutes.

## What it does

- **Equipment directory.** Every piece of equipment has a tag (BLR-1, CT-1, P-1, HP-CH-01) and a building (Central Plant, Clubhouse, Indoor Tennis Center, Pool Pavilion, and so on).
- **Diagnose.** Describe the problem, get ranked causes with odds, the check that confirms each one, a truck list, and a message for the staff member who reported it. Runs with the equipment's history AND the water loop status, so a heat pump lockout gets tied to a tower or pump problem when that is the real cause.
- **Record.** Equipment type, manufacturer, type-specific details (boiler certificate dates, tower fan drive, pump lead/lag), the safety device for that type (low water cutoff, vibration switch, flow switch, condensate switch), and a registry with model, serial, install date, and warranty.
- **History.** Every job, who logged it, and vendor cost avoided.
- **Work orders.** Every request and repair is a work order with a priority, due date, assignee, notes timeline, and photo. Tie one to a piece of equipment and closing it writes the job into that equipment's service history automatically. Filters for Open, New requests, Mine, PM due, and Done.
- **PM schedule.** Recurring preventive maintenance by equipment: LWCO tests, tower inspections, pump rotation, filter changes, water tests. "Load standard plan" builds the whole schedule from the equipment on file. Each task opens its own work order before it comes due, with a checklist, and closing it rolls the next due date forward.
- **PM readings, rounds, kits.** Checklist lines ending in `[unit range]` take a number at close-out; out-of-range values open a repair work order. Rounds group PM by location with printable QR tags (`/?u=TAG` opens the unit's PM). Parts kits pre-fill close-out and build a shopping list. PM can come due by days, by a yearly date, or by run hours. Shutdown PM avoids no-work event days and club hours (set under PM schedule, Club hours). See `pm2.js`. QR tags link to `PUBLIC_URL` when it is set, otherwise to the address the app was opened at, so set `PUBLIC_URL` before printing tags.
- **Staff request page.** `/request` is a no-login page any employee can open on their phone to report a problem, with building, location, urgency, and a photo. It lands in New requests. They can check status from the same phone. `/signs` prints a QR sign per building that opens the page with that building already picked.
- **Dashboard.** Open repairs, new requests, overdue work, PM on-time rate, what needs attention, opened vs closed by week, how long work has been waiting, open work by building, labor hours, and vendor cost avoided this month and year.
- **Reports.** Cost avoided by month, water loop activity, safety devices out of service, repeat problems, work by building, and warranty watch.

## Sample data

`seed.js` loads the club's buildings with a central plant (2 boilers, cooling tower, plate heat exchanger, 3 pumps, expansion tank, water treatment, controls) and heat pumps and kitchen, pool, and tennis equipment. Models, serials, and counts are placeholders. Replace them from the data plates.

## Put a demo on your phone

Deploy it to Render with demo mode on. You get a URL that works anywhere, on
any phone, with no login and no laptop.

1. Push this folder to a GitHub repo (private is fine).
2. Render → **New** → **Web Service** → connect the repo.
3. Build command `npm install` · Start command `npm start`
4. Instance type: **Free**.
5. Environment variables:
   - `DEMO_MODE` = `true`
   - `GEMINI_API_KEY` = your key
   - `JWT_SECRET` = any long random string
6. Deploy. You get a URL like `clubhouse-iq.onrender.com`.

Open it on your phone. It loads straight into the app with the sample property
already populated — no signup, nothing to type. In demo mode the app reseeds
itself on every boot, so the free tier wiping its disk doesn't matter.

**Add it to your home screen** (Share → Add to Home Screen) and it opens full
screen with no browser chrome. That's what sells it — it looks like an app, not
a website.

**One trap:** the free tier sleeps after 15 minutes idle, and a cold start takes
around 50 seconds. If you're about to show someone, pull the URL up on your
phone a minute before you walk in so it's already awake. Nothing kills a demo
like a white screen.

For the real thing later, deploy a second service with `DEMO_MODE` unset, a disk
at `/var/data`, and `DATA_DIR=/var/data`. Keep the demo and the live data
completely separate.

### Or just run it on your laptop and open it from your phone

If both are on the same wifi, run `npm start` on the laptop, find its local IP
(`ipconfig getifaddr en0` on a Mac, `hostname -I` on Linux), and open
`http://THAT-IP:3000` on your phone. Faster to set up, but only works on that
network.

## Try it without creating a login

```bash
npm install
node seed.js                                    # loads sample units
DEMO_MODE=true ANTHROPIC_API_KEY=sk-ant-... npm start
```

Open http://localhost:3000 and you're in — no signup screen, signed in
automatically as Demo Tech, with a yellow banner so nobody mistakes it for the
real thing.

`node seed.js` loads seven realistic units: building 7 with three float switches
mounted wrong (so the building-defect report has something to show), a
Mitsubishi VRF pair on the same branch controller both throwing 6607, an LG
ductless with a fouled blower wheel, and a clean Carrier split for contrast.
About $3,200 in cost avoided across eight jobs, so the Reports tab looks like a
property that's actually been worked.

It's safe to run seed.js more than once — it skips units that already have
history.

**Turn DEMO_MODE off before this touches real data.** With it on, anyone who
reaches the URL is signed in as a manager. It's for local evaluation and for
walking someone through the app, not for the field.

## Run it locally

```bash
npm install
ANTHROPIC_API_KEY=sk-ant-... npm start
```

Open http://localhost:3000. The first account created becomes the manager.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` | yes | See the AI table above. Server-side only, never exposed to the browser. |
| `JWT_SECRET` | yes in production | Any long random string. Sessions break if it changes. |
| `DATA_DIR` | on Render | Set to `/var/data` so the database survives restarts. |
| `ALLOW_SIGNUP` | optional | Set to `false` to close signups once your techs have accounts. |
| `DEMO_MODE` | optional | `true` skips the login screen entirely. Local evaluation only — never with real data. |
| `PROPERTY_NAME` | optional | Defaults to The Villa at River Pointe. |
| `PROPERTY_CITY` | optional | Defaults to Maumelle, AR. |

## Deploy to Render

1. Push this folder to a GitHub repo.
2. Render → New → **Web Service**, point it at the repo.
3. Build command: `npm install` · Start command: `npm start`
4. Add the environment variables above.
5. **Important:** Render → Disks → add a disk mounted at `/var/data`, then set
   `DATA_DIR=/var/data`. Without a disk, the free tier wipes the database on
   every restart and you lose everything.

## System type routing

The diagnostic changes based on what's actually installed, not just the symptom.
Each system type in `profiles.js` controls three things:

- **What the Unit Record asks for.** A VRF unit asks for outdoor system ID,
  branch controller and port, indoor address, and piping notes. A ceiling mount
  asks about access and secondary pan. Fields swap live when you change the type.
- **How the diagnosis reasons.** VRF guidance forbids split-system logic — no
  contactor, no run capacitor, never "top off" the charge — and pushes toward
  branch controller, transmission wiring, EEV, and address conflicts. Ceiling
  mount guidance ranks condensate first on any water complaint because overflow
  becomes a drywall claim. Split guidance orders checks cheapest-first.
- **Whether a fault code is demanded.** VRF and ductless self-report. On those,
  a Fault Code field appears on the Diagnose tab, and if you leave it blank the
  model is instructed to make retrieving the code the first step and say plainly
  that its ranking is low confidence without it.

VRF gets one extra behavior: the server passes in other VRF units in the same
building, so a fault that's really a branch controller or riser problem gets
flagged as systemic rather than diagnosed as a single bad head. That call is the
most valuable one on this equipment and the one most often missed.

To add or tune a system type, edit `profiles.js`. Nothing else needs to change —
the form fields, the prompt, and the fault-code behavior all read from it.

## Manufacturer logic

Once a system type is chosen, the Manufacturer dropdown shows only brands that
make that kind of equipment — Mitsubishi and LG on a VRF, Goodman and Carrier on
a split. Picking one loads that brand's rules into the diagnosis and shows the
tech where codes are read on that equipment.

Covered: Carrier, Bryant, Payne, Trane, American Standard, Lennox, Goodman,
Amana, Rheem, Ruud, York, Coleman, Heil/ICP, Nortek/Nordyne, Bosch, Mitsubishi
Electric, LG, Daikin, Fujitsu, Samsung, Panasonic, Toshiba-Carrier, Hitachi,
Gree, Midea, Pioneer.

Each carries its real code convention and known weak points — LG CH-codes and
blower-wheel water spray, Mitsubishi M-NET addressing and 6607 comms faults,
Goodman's pre-2015 coil warranty issue, Trane's Spine Fin coils, Lennox's
dealer-restricted parts. Rebadges are flagged so parts cross-reference correctly
(Carrier/Bryant, Trane/American Standard, Goodman/Amana, Rheem/Ruud).

Edit `manufacturers.js` to add brands or tune the rules.

## The unit brief

The panel under the nameplate is a written summary of what a tech needs to know
before opening the door. It regenerates automatically whenever the record,
equipment, or job history changes, and is cached until then so it costs nothing
to reopen a unit. "Regenerate" forces a fresh one.

If `ANTHROPIC_API_KEY` isn't set the panel hides itself rather than erroring.

## Accounts

Each tech taps "Need an account? Create one." The first account created is the
manager; everyone after is a tech. Once everyone is in, set
`ALLOW_SIGNUP=false` so nobody outside the team can register.

Every save records who did it. Unit records show last-updated-by, and each job
shows who logged it.

## Using it on the truck

Add to home screen (Share → Add to Home Screen) and it runs full screen like a
native app.

## The two habits that make this worth anything

1. **Log the cost avoided on every job.** Date, unit, what you did, what it
   would have billed contracted out. That number on the Reports tab is what you
   show a regional manager. Without it you have a tool; with it you have a
   business case.
2. **Fill in equipment install dates.** Warranty watch is the feature techs
   open the app for on their own, because it stops them buying parts that are
   already covered.

## Notes

- Data lives in `unitiq.db` in your `DATA_DIR`. Back it up periodically.
- The Export button on Reports copies everything as plain text for emailing.
- Triage costs a fraction of a cent per run through the Anthropic API.


## Optional environment variables for the request page

- `MAINT_PHONE` = the maintenance phone number. Shown on the request page when someone picks Emergency, as a tap-to-call link.
- `PUBLIC_URL` = the address staff should use, like `https://clubhouse-iq.onrender.com`. The QR signs use it. If it is not set, the signs use whatever address you opened `/signs` from.

## Accounts and roles

The first account created becomes **Admin**. After that, anyone who signs up
lands as department staff and waits until a manager turns them on in the
**Team** tab. The faster way is for a manager to add people directly in Team:
it makes a temporary password and a ready-to-send invite, and the person picks
their own password on first sign-in.

| Role | Can do |
| --- | --- |
| Admin | Everything, including adding people and changing roles |
| Manager | Everything; approves vendor invoices; adds techs and staff |
| Technician | Work orders, PM, equipment, diagnosis, parts, vendors |
| Department staff | Submit requests and follow their own |
| View only | Dashboard and reports, no changes (GM, board) |

Roles are checked on the server on every request, and changing a role or
turning an account off takes effect immediately. Set `ALLOW_SIGNUP=false` to
turn off self signup entirely.

In demo mode the yellow bar lets you switch between roles to show each view.

## Email and text alerts

Emergencies (logged by a tech, raised to emergency, or sent in from the staff
request page) go out right away. Also available: new staff requests, work
assigned to you, a morning brief, and the monthly report on the 1st. Each
person picks what they get by tapping their name at the top of the app.

Email (Gmail works):

- `SMTP_HOST` = `smtp.gmail.com`
- `SMTP_PORT` = `465`
- `SMTP_USER` = the Gmail address
- `SMTP_PASS` = a Gmail **app password** (Google Account > Security > App passwords)
- `MAIL_FROM` = optional, like `Clubhouse IQ <maintenance@yourdomain.org>`. With Gmail it must be the same Gmail address.
- `ALERT_EMAIL` = `on` to also send the automatic alert emails above. Without it,
  email is used only for work order reports (Send to Bruce, Send to Wes and Katie,
  Send a test to me) and the test alert in your own settings.

Work order reports can also send from a Microsoft 365 (Outlook) mailbox
through Microsoft Graph instead of SMTP. The club's Microsoft 365 admin
registers an app in Entra ID, gives it the Mail.Send application permission
with admin consent, and limits it to the one mailbox. Then set:

- `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` = from that app registration
- `MAIL_SENDER` = the mailbox, like `stephen.harris@cclr1902.org`

When these are set, reports go out from that mailbox and a copy lands in its
Sent Items. Microsoft 365 SMTP (`smtp.office365.com`, port `587`) also works
with the SMTP settings above while the mailbox allows SMTP sign-in, but
Microsoft is turning that off by default at the end of January 2027.

Render's paid instances can send on ports 465 and 587 (port 25 is blocked, and
free instances block all three).

Text messages (Twilio):

- `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` (your Twilio number)

Other:

- `DIGEST_HOUR` = hour for the morning brief, Central time (default `6`)
- `PUBLIC_URL` = app address, so alerts link back into the app

Render's free tier sleeps when idle, so the morning brief can run late. The
Starter plan keeps it awake.

## Plant and BAS alarms on your phone

When the plant monitor raises an alarm (boiler in alarm, a critical air
handler or walk-in reading, a BAS point in error, or the HVAC PC gateway going
quiet), the app sends it out once it has held for 3 minutes. It sends a
"cleared" note when it goes back to normal. The same alarm will not page again
within an hour, so a flapping point does not keep buzzing.

Phone push, free and no account (ntfy):

1. Install the **ntfy** app on each phone that should get alarms.
2. Tap +, and subscribe to a long made-up topic name nobody would guess, like
   `cclr-plant-` plus 12 random letters. Anyone who knows the name can read it.
3. In Render, add `NTFY_TOPIC` = that same name.

Or Pushover (one-time app purchase per phone): `PUSHOVER_TOKEN` and
`PUSHOVER_USER`.

Texts and email: each person ticks "Text me plant and BAS alarms" under their
name. Texts need the Twilio settings above.

Other settings:

- `ALARM_LEVELS` = which levels page (default `critical`; boiler alarms,
  walk-ins, BAS errors and gateway down always page)
- `ALARM_DELAY_MIN` = minutes an alarm must hold before it pages (default `3`)
- `ALARM_REPEAT_MIN` = quiet time for the same alarm (default `60`)
- `ALARM_CLEAR_NOTICE` = `false` to skip the "cleared" push
- `NTFY_SERVER` / `NTFY_TOKEN` = only if you run your own ntfy server

## Weather

The dashboard shows the National Weather Service forecast for the club, with
freeze, hard freeze and heat warnings and the plant steps for each. Warnings
also go to phone push once each, and to anyone who ticks "Text me freeze and
heat warnings". The diagnosis sees the outside weather too. No key needed.

- `CLUB_LAT` / `CLUB_LON` = forecast spot (defaults to the club)
- `WEATHER_PUSH` = `false` to keep weather off the phone push
- `WEATHER_OFF` = `true` to turn weather off

## Manuals

Each equipment record has a Manuals panel. It lists the manufacturer's own
literature page for the brand on file (and a specific manual when the model
matches, like the York YK chiller or Taco 1600 pumps). Techs can paste the link
to the exact manual for a unit once and it stays there. The diagnosis is told
which manuals are on file so it can say which one to open.

## Parts lists and Google Sheets

Every diagnosis now gives a parts list (part, spec to match, quantity, which
cause it fixes) with a Grainger search link for each. Nothing is ordered. From
the diagnosis or the Parts tab: Copy for Google Sheets, Download CSV, or, once
set up, Send to Google Sheet.

To set up Send to Google Sheet:

1. In Google Cloud, make a project, turn on the **Google Sheets API**, make a
   **service account**, and download its JSON key.
2. Make the parts sheet in Google Sheets and share it with the service
   account's email as an Editor.
3. In Render add `GOOGLE_SA_JSON` = the whole JSON key file,
   `PARTS_SHEET_ID` = the long id in the sheet link
   (`/spreadsheets/d/<id>/edit`), and `PARTS_SHEET_TAB` if the tab is not
   named `Parts`.

## Map, kitchen logs, events, capital plan, photos, offline

- **Map tab:** the club's buildings colored by status (emergency, needs
  attention, open work, all clear). Tap one for its equipment, open work, PM,
  and events. A manager can tap **Arrange buildings** to drag them to match
  the real grounds; the layout saves for everyone.
- **Kitchen tab:** cooler, freezer, and dish machine temperature log (AM and PM),
  with an out-of-range reading opening a maintenance work order on its own.
  Scheduled kitchen service (hood cleaning, grease trap, ice machine, fire
  suppression, backflow, pest control) with due dates, and a printable
  inspector binder. Kitchen staff accounts see this tab and can log temps.
- **Events (Work tab):** tournaments, weddings, and member events. Any PM,
  repair, vendor visit, or kitchen service due during an event in the same
  building gets flagged. A manager can link the club's calendar feed (.ics
  link from Google Calendar, Outlook, or club software) so events import on
  their own.
- **Capital tab:** every piece of equipment's age against its expected life,
  the replacement year and cost, and a 10-year budget by year with inflation.
  Enter real install years, quotes, and condition to firm it up. Prints as a
  budget report.
- **Photos and sign-off:** before and after photos on any work order, and a
  signature with the name of whoever accepted the work when it is closed.
- **Offline:** add the app to the home screen. It opens and shows the last
  loaded data with no signal, and notes, completions, temps, stock use, and
  new work orders made offline send automatically when the phone reconnects.
