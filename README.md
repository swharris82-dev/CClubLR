# Clubhouse IQ

**Facilities, equipment, and maintenance management for The Country Club of Little Rock.**

Clubhouse IQ is a phone-first web app (with an Android app) that puts every building, every piece of equipment, every work order, and every vendor at the club in one place. It is built around how the club actually runs: a central plant with a water-cooled chiller, cooling tower, plate heat exchanger for free cooling, and boilers, feeding chilled water and hot water to air handlers and fan coils across older buildings. Add the kitchens, a pool, indoor tennis, and the golf operation, and that's the club.

Live app: https://clubhouse-iq.onrender.com
Repository: github.com/swharris82-dev/CClubLR

---

## Why Clubhouse IQ

| Problem today | What Clubhouse IQ does |
|---|---|
| Equipment history lives in people's heads, binders, and old emails | Every asset has a record: tag, nameplate data, location, age, condition, and full service history |
| Issues get reported by phone, text, or in passing and get lost | Department staff submit requests from their phone; nothing falls through |
| Troubleshooting a plant problem means checking one unit at a time | AI diagnosis understands the central plant, so it looks across connected equipment, not just the unit that's complaining |
| Health inspections mean scrambling for temperature logs and service records | Kitchen temps, hood, grease trap, and fire suppression records are logged and printable as an inspector binder |
| PM is a checkbox, so nobody sees a chiller or air handler drifting until it fails | PM takes readings with normal ranges. A bad number opens a repair on the spot, and every reading is charted over time |
| Units are spread across attics, the boiler room, and back rooms | PM is grouped into walks by location, and a QR tag on each unit opens the PM due on it |
| A filter change stalls because the filters aren't on the shelf | Each PM carries its parts kit, and the app builds the shopping list before the work comes due |
| Replacement costs surprise the budget | A 10-year capital plan projects replacements from equipment age, condition, and inflation |
| Vendor insurance and contracts expire without anyone noticing | Insurance, W-9s, and contract renewals are tracked with alerts |
| Fire extinguishers, exit lights, AEDs, and fire doors get checked on paper, if at all | A life safety program: QR tag on every device, monthly checks on the phone, a failed check opens a work order, and a fire marshal binder prints in one tap |
| No easy way to show leadership what maintenance accomplished | A printable monthly facilities report, with an optional AI-written summary |

---

## Features

### Layout (version 3)
- Six areas: **Today**, **Work** (work orders, PM, filters, events), **Equipment** (all equipment, map, parts), **Plant**, **Safety** (life safety, kitchen), **Business** (dashboard, reports, capital plan, vendors, team). Each area shows its screens as tabs.
- **Search** (Ctrl K, or the magnifier) finds equipment by tag or room, work orders, parts, vendors, screens and actions.
- Startup: the crest over Google's flyover of the club, about 4 seconds. The same flyover runs behind the greeting on Today. The video link comes from Course IQ, which holds the Google key.

### Club Autopilot
- Matches each event to its rooms and each room to the units that serve it, then scores readiness green, yellow or red with a fix list. Looks at live readings, alarms, open repairs, overdue PM, kitchen temperatures, life safety and work booked during the event. Alerts start 48 hours ahead.
- Proposes heating and cooling times from the booking. Approving opens a work order to set them in Compass. **It never writes to the BAS.**
- While an event runs, room and unit problems go to the alert list. Afterward it reports comfort, alarms and repairs.
- Managers edit the room map on the Autopilot screen. It starts from the club's AHU sheet; confirm it in the field.

### Course IQ link
- Course IQ stays its own app (own code, data, server). The Clubhouse / Course switch opens it inside Clubhouse IQ. People signed in here go straight in (a signed one-minute pass, no shared password to set up), and Today shows a course summary.

### Today and Filters
- **Today** is the home screen: alerts that need attention, the central plant at a glance, your open work, PM due, and this month's numbers for managers, with quick buttons to scan a tag, find equipment, start a work order or open Filters.
- **Filters** lists every unit's filter change by building (OK, due soon, overdue), totals the filters to have on hand for the next 30 days, and logs a change in two taps, which closes the filter PM.

### Property map
- Real-scale 3D model of the grounds. The course, cart paths, drives, parking, courts, ponds and pool come from OpenStreetMap outlines in `public/grounds.json` (ODbL; the credit on the map must stay). Building shapes are simplified. Trees and cars are only drawn, and so are the fairways marked `drawn` and the line of hole 7. Ground height is not shown.
- Opens on the buildings; **Whole club** pulls back to all 18 holes. Drag sideways to turn, pinch to zoom, two fingers to move; or the buttons for top view, full screen, zoom, names, color by status and a slow turn.
- Each building has a pin: **emergency** (pulsing), **needs attention**, **open work** or **all clear**, with the open work order count, and a soft glow on the ground when it isn't clear. Names move out of each other's way.
- Tap a building or its name and the camera flies to it and opens its equipment, open work, PM and events.
- Managers use **Arrange buildings** to drag a pin to the right spot. A dashed outline means the app is guessing. A pin put on open ground gets its own building that can be turned and resized. Saved as `map_places` (meters), apart from the old drawing's `map_layout`, which is kept.
- Phones without 3D get the same map drawn flat, with the same pins. Works offline after the first visit. No map service, key or cost.

### Equipment registry
- Club-specific equipment types: boilers, cooling tower, pumps, plate heat exchanger, water treatment, air handling units, rooftop units, walk-in coolers, ice machines, commercial kitchen equipment, pool equipment
- Asset tags (AHU-1, BLR-1, CT-1, P-1, and so on)
- Manufacturer library includes the brands on site: Lochinvar, BAC, ClimateMaster, FHP, WaterFurnace, Bell & Gossett, Hoshizaki, Pentair, and more
- **Air handlers preloaded:** all 12 units from the club's AHU sheet (AHU-1 through AHU-11 in the Clubhouse and Golf Shop, plus YC-AHU-1 at the Youth Center), each with the rooms it serves and where to find it. Make, model, serial, filter, and belt sizes get filled in from the nameplate on the first walk.
  - New air handlers go on the PM schedule automatically (filters, belts, coils).
  - The sheet loads on every server start but only adds units that aren't already in the app, so edits made in the app are never overwritten.
  - The Youth Center unit is tagged YC-AHU-1 so it isn't confused with the Ballroom's AHU-1.
- **Data plate scanner:** photograph a nameplate and the model, serial, and specs fill in automatically

### Assets
- **Equipment > Assets** lists everything the club keeps track of (furniture, kitchen equipment, mowers, doors) together with the equipment records. An asset that is one of those records is tied to its tag, so history, PM and work orders stay in one place
- Search by name, make, model, serial or room; filter by building and type; status, condition, who has it, moves, and a **Seen here today** tap for walking the list
- Work orders can name an asset. Printed QR labels (AST-12) open it with the same scanner as the equipment tags
- **Load UpKeep list** (manager or admin) reads UpKeep's asset and work order CSV exports. It shows what will change first, makes a backup, keeps the UpKeep IDs so a later export updates the same records, never overwrites an edit made here, and can be undone. The files stay out of this repository

### AI diagnosis
- Describe the symptom and get a likely cause and next steps
- Plant-aware: knows that a comfort complaint can start at the chiller, boiler, cooling tower, pumps, or heat exchanger, and checks the related equipment's recent history

### Work orders
- Create, assign, and close work orders by building and equipment
- Before and after photos
- Signature sign-off on completion
- Parts used are deducted from inventory automatically
- AI sets the priority from what was written (a person's pick always wins), with a one-line reason
- **Speak it** or **Type a quick note** fills in the form from a voice note or a sentence
- **Generate report** on every work order: a report for administration (work done, status update, outside contractor request, or parts request) with trends, system information, BAS points, notes, photos and a signature. Send it to Bruce or to Wes and Katie (needs the SMTP settings), print it, or download it

### Preventive maintenance
The PM schedule has five views: **Schedule**, **Rounds**, **Parts**, **Scorecard**, and **Club hours**.

- **Standard plan:** one tap builds PM for every piece of equipment on file, by type: chiller daily log, monthly check, and annual service; tower inspection and spring startup; boiler LWCO tests and fall combustion test; pump inspection and lead/lag rotation; PHX-1 free cooling test; air handler filters, belts, and semiannual PM; fan coils, walk-ins, ice machines, pool, water treatment, and BAS review
- **Readings, not just checkboxes:** a checklist step can take a number with a normal range (cold deck 50 to 60°F, filter pressure drop under 1.0 in. w.c., chilled water leaving 42 to 50°F). A reading outside the range opens a high-priority repair work order by itself
- **Trends:** every reading is saved and charted on the equipment record against its normal band, with a flag when a value is drifting
- **Rounds:** open PM grouped into walks by location (Clubhouse attic right side, attic left side, boiler room), in stop order, with the parts to pull before you go
- **QR tags:** print a tag for every unit. Scan it with the in-app scanner or the phone camera and the PM due on that unit opens
- **Parts kits:** each PM can carry the parts it uses. The kit pre-fills the close-out form, and the Parts view adds up everything due in the next 14 to 90 days against what's on the shelf, grouped by vendor, ready to copy as an order. Filter and belt kits can be set up in one tap from the sizes typed on each record
- **Three ways to come due:** every so many days, the same date every year (tower startup in March, boiler service in September, free cooling test in October), or by run hours on the meter with a day limit as a backstop
- **Shutdown windows:** PM that needs a unit off is moved off no-work event days and tells you the hours it can come down, based on each building's club hours
- **Scorecard:** PM on-time rate, planned work vs. repairs (by count and hours), readings out of range and the repairs they caught, overdue PM, and a six-month trend. The same numbers go on the dashboard and in the monthly report

### Parts and inventory
- Stock levels for filters, belts, chemicals, and common parts
- Reorder list grouped by vendor

### Vendors and contracts
- Vendor directory with insurance and W-9 tracking
- Contract renewal alerts
- Invoices require manager approval

### Kitchen compliance
- AM and PM temperature logging for coolers and freezers
- An out-of-range reading automatically opens a maintenance work order
- Tracks scheduled services: hood cleaning, grease trap, fire suppression
- One-tap printable inspector binder

### Life safety program
Everything the fire marshal, the state elevator inspector, and the insurance carrier ask about, in one place.

- **Devices:** fire extinguishers, emergency lights and exit signs, AEDs, fire doors, sprinkler risers, the fire alarm panel, the generator, and elevators. Each gets a tag (FE-CH-01, EL-CH-03, AED-FC-01, ELV-CH-1) and a QR label. Add a whole floor at once with **How many**.
- **In-house checks with pass/fail and readings:**
  - Extinguishers: monthly (NFPA 10)
  - Emergency lights and exit signs: monthly 30-second test and annual 90-minute test (NFPA 101)
  - AEDs: monthly readiness, with pad and battery expiration dates
  - Fire doors: monthly walk (NFPA 80)
  - Sprinkler risers: monthly, with supply and system pressure readings (NFPA 25)
  - Fire alarm panel: monthly, with battery age (NFPA 72)
  - Generator: weekly inspection and monthly 30-minute load run with run time, load, and hour meter (NFPA 110)
  - Elevators: monthly owner check, including the emergency phone and firefighter recall
- **A failed item opens a work order** and marks the device out of service until it passes a check.
- **Contractor inspections and certificates:** fire alarm annual, sprinkler quarterly/annual/5-year, fire line backflow, extinguisher annual service, fire door annual, generator load bank and transfer switch, elevator state inspection and certificate, contractor visits, Category 1 and Category 5 tests, AED program review. Each has its own schedule and history.
- **Alerts:** devices out of service, checks due, inspections past due, AED pads or batteries, panel batteries, and the elevator certificate coming up for renewal.
- **Scan a QR tag** on any device and the check that's due opens. Works offline; checks upload when the signal comes back.

### Life safety reports
A report builder with presets and options. Every report carries the club crest and the club's print style, and prints or saves as PDF.

| Preset | What it is |
|---|---|
| Fire Marshal Binder | Crest cover page with contents, summary, contractor inspections, every device, deficiencies and fixes, expiring items, history, sign-off. Each section starts a new page for a 3-ring binder |
| Program Summary | One report for the Director of Facilities or the GM |
| Deficiencies and Corrective Actions | Every failed check, its work order, and whether it has passed since |
| Inspections Due | A printable walk list with a box to tick |
| Device Inventory | Every device with tag, location, details, and status |
| Inspection History | Every check logged in the period, with readings |
| Paper Log Sheets | Monthly sign-off sheets, one page per building, a box for each month. Checks already logged print in the boxes, or leave them blank |
| AED Readiness / Elevator Compliance | Focused reports for those programs |

Options: report title, date range (30 days, 90 days, 12 months, this year), device types, buildings, sections to include, group by building or device type, coming-due window, log sheet year, page breaks for binders, prepared-by name, and notes printed on the report. The monthly facilities report also gets a life safety block.

### Events calendar
- Club events alongside PM, work orders, and vendor visits
- Conflict detection (for example, a vendor visit scheduled during a tournament)
- Optional import of an existing calendar feed (.ics)
- **Week of planned work:** each day's events, PM, work orders, vendor visits, kitchen and life safety items, with late and during-an-event items marked. Managers can subscribe to it from a phone calendar

### Capital planning
- 10-year replacement forecast based on age, condition, and inflation
- Useful for budget meetings and board requests

### Alerts and reports
- Email and text alerts for critical issues
- Plant and BAS alarms to phones by push (ntfy or Pushover), text or email
- Weather forecast with freeze and heat warnings and plant steps
- Printable monthly facilities report with optional AI summary

### Works offline
- Keeps working in a mechanical room or basement with no signal
- Changes are queued on the phone and sync when the connection returns

### English and Spanish
- Every screen works in English or Spanish, and in Vietnamese, Chinese, Korean, Portuguese, French, Haitian Creole or Tagalog. Tap the 🌐 button in the menu footer (or under the sign-in box) and pick a language. Languages other than English and Spanish are translated by AI the first time someone picks them. The choice is saved on that phone.
- Phones set to Spanish open in Spanish automatically.
- The staff request page has an English/Spanish button, so kitchen, housekeeping, and grounds staff can report problems in Spanish.
- AI diagnosis and the equipment brief come back in Spanish when the app is in Spanish. Tags, model and serial numbers, fault codes, and part numbers stay as printed.
- What people type (work order titles, notes, equipment names, building names) is shown as typed. Emails, texts, and the monthly report stay in English.
- The Spanish words live in `public/es.js`. To fix or add a translation, add a line there: English on the left, Spanish on the right.

### Central plant monitor
- Plant on the bottom bar. A live drawing of the plant: cooling tower and fan, York YK chiller with its OptiView status, CW and CHW pumps, PHX-1, the clubhouse loop, and the water-cooled walk-in. Pipes are colored by water temperature and show flow when the pump runs.
- Alarms open and clear on their own: chiller shutdown (with the York panel message), short cycling, walk-in above 41°F, tower VFD not following the BAS, condenser water too cold, low chilled water delta T, PHX-1 on with no cooling, and the gateway going quiet. Each alarm lists what to check and turns into a work order with one tap. Active alarms also show on the dashboard alert list.
- Readings, 4-hour trends, and a York fault lookup summarized from the service and operation manuals.
- Air handlers: AHU-1 to AHU-7, AHU-9 to AHU-11 and the Commons DOAS, each with a live drawing (OA damper, filter, spinning supply fan, hot and cold decks on the multizones) and a card showing mixed air, deck or supply temperature, valves and damper. Tap one for its full picture, output bars, readings (fan runtime, filter drop, CHW request), a 4-hour trend, its equipment record, and a one-tap work order.
- Air handler alarms: supply fan commanded on but not running, heating and cooling at the same time, CHW valve wide open but not making the deck or supply temperature (with the plant CHW supply shown next to it), hot deck far over setpoint (the HW override seen on AHU-2), and the outside air damper closed while occupied. Each lists what to check from the 11/13 findings.
- Fan coils (FCU-1 to FCU-13), exhaust fans (EF-5 to EF-12 and the mechanical room fan), walk-ins and the kitchen refrigerator, and zone boxes, each with its own animated drawing, readings, 4-hour trend and one-tap work order. Alarms: fan commanded on but not running, failed space sensors (like FCU-13's -148°F), coils wide open but not cooling, rooms far off setpoint, boxes over their limit, and fan coil supply air hot with the HW valve closed (a passing valve or stuck actuator).
- BAS, then All points: every controller the BAS scanner finds, with every point and its live value. Managers can fix which point feeds which reading if the automatic match by name is wrong.
- The BAS scanner (`gateway/ciq_bas_scan.py`, installed with `gateway/install_bas_scan.bat`) runs beside the plant gateway, sweeps the MS/TP trunks through the VLX, reads every object's name, value and units every 5 minutes, and posts to `/api/plant/bas`. Read only.
- Data comes from a read-only BACnet gateway on the BAS network that posts to `/api/plant/ingest` with the `X-Plant-Key` header (`PLANT_INGEST_KEY`). The Gateway tab shows the point list, the BACnet object for each, and the last reading.
- Controls: setpoints, pumps, valves, dampers and air handler overrides can be changed from the app. Each change needs a reason, goes through the BAS Control task on the HVAC PC (`gateway/ciq_bas_control.py`) only while a manager has Remote control turned on, and is logged with who, when and why, with a one-tap put-back. This is the only path that writes to the BAS.
- Demo mode: with no gateway connected, the screen runs a simulation of the club's plant with ten scenarios taken from real events (flow switch trips, low temperature short cycling, the tower drive ignoring the BAS, low delta T, the walk-in losing condenser water, the walk-in freezer warming, PHX-1 with no flow, the kitchen AHU fan failing, a boiler no-flow lockout). The demo air handlers start from the 11/13 findings on AHU-2 and AHU-5. Work orders made from demo alarms are marked as simulated.

### Android app
- Installs like any other app
- Camera and gallery access for photos and data plate scans
- Tap-to-call, email, and text links open the phone's own apps
- Reports can be printed or saved as PDF from inside the app

---

## User roles

| Role | Can do |
|---|---|
| **Admin** | Everything, including adding users and setting roles |
| **Manager** | Everything a technician does, plus approve invoices, add people, arrange the map, set club hours, change report recipients, turn remote control on and map BAS points |
| **Technician** | Work orders (create, assign, accept, close, reports), PM, readings, hour meters, kits, equipment records, diagnosis, inventory, vendors, plant controls |
| **Department staff** | Submit requests and log kitchen temperatures (kitchen, tennis, golf, pool staff) |
| **View-only** | See status, PM scorecard, and reports, change nothing |

Permissions are enforced on the server, not just hidden in the screen.

---

## How-to guide

### First login
1. Open https://clubhouse-iq.onrender.com or the Android app.
2. Sign in with the email and temporary password your admin gave you.
3. Set your own password when prompted.

### Add a user (admin)
1. Open the **Team** tab.
2. Tap **+ Add a person**, enter name and email, pick a role, and tap **Create account**.
3. Send the temporary password with **Copy invite**, **Email it** or **Text it**.

### Remove a user (admin or manager)
1. Open the **Team** tab and tap the person.
2. Tap **Remove from team** (or **Decline signup** for a new signup) and confirm.
3. Their sign-in is deleted. Work orders and logs they touched keep their name, and any open work assigned to them goes back to unassigned. To pause someone instead, uncheck **Account is on**.

### Fill in an air handler from its nameplate
1. Open the unit (for example, AHU-2) from the building list.
2. Tap **Scan data plate** and photograph the nameplate.
3. Add the filter size and count and the belt number, then save.

### Add equipment
1. Open **Equipment**, type the new tag (for example, AHU-12) and tap **Open**. A tag that doesn't exist yet creates a new record, so check the spelling.
2. Under **Location, type and details**, set the building, type and manufacturer, then **Save record**.
3. Under **Equipment registry**, tap **Scan data plate** and photograph the nameplate. Check the fields that filled in and tap **Add equipment** to save the component.

### Report a problem (any staff)
1. Tap **+ Submit a request** in the app, or open the request page (`/request`) with no sign-in.
2. Pick the building, say where exactly and what's wrong, and how urgent it is. Add a photo.
3. Tap **Send to maintenance**. Maintenance is notified.

### Diagnose an issue (technician)
1. Open the equipment record and tap **Diagnose**.
2. Describe the symptom (for example, "AHU-4 zones running warm, chilled water valve 100% open").
3. Review the suggested causes. If it points to the plant, check the linked chiller, boiler, tower, or pump records it lists.

### Work a work order
1. Open the work order and tap **Start work**.
2. Add a **before** photo.
3. Log parts used (inventory updates on its own).
4. Add an **after** photo, notes, and get a signature.
5. Tap **Complete**.

### Close out a PM with readings
1. Open the PM work order and tap **Complete**.
2. Enter each reading. A value outside the normal range turns red before you save.
3. Check off the other steps. Parts from the kit are already filled in; change them if you used something different.
4. Tap **Mark complete**. Any out-of-range reading opens its own repair work order, and the next PM is scheduled.

### Add a reading to a PM checklist
End the checklist line with the unit and range in brackets:
- `Cold deck temp [°F 50-60]` takes a reading with a normal range
- `Filter pressure drop [in. w.c. max 1.0]` has an upper limit only (use `min` for a lower limit)
- `Blower motor amps [A]` takes a reading with no range

### Walk a PM round
1. Open **Work**, then **PM schedule**, then **Rounds**.
2. Pick the window (due now, 7, 14, or 30 days).
3. Pull the parts listed for the walk, then work the stops in order.
4. At each unit, tap **Scan a tag** and photograph its QR tag, or tap the task in the list.

### Print QR tags
1. Open **Rounds** and tap **Print QR tags** for every unit, or **Tags** on one walk.
2. Tap **Print or save PDF**. Laminate them and mount each one where the unit is serviced.

### Order parts for upcoming PM
1. Open **PM schedule**, then **Parts**.
2. The first time, tap **Set up kits from records**. It reads the filter size and count and the belt size on each record and lists any units still missing them.
3. Pick the window and tap **Copy order list** to paste into an email or text to the vendor.

### Log an hour meter
1. Open the equipment record and scroll to **Readings and run hours**.
2. Enter the meter reading and tap **Log**. If the meter was replaced, check **Meter was reset or replaced** first.
3. Run-hour PM on that unit comes due when its hours run out.

### Set club hours (manager)
1. Open **PM schedule**, then **Club hours**.
2. Add or edit each building's open days and hours. Shutdown PM is planned outside them.
3. Use **When can it come down?** to see the next clear days for a building.

### Log kitchen temperatures
1. Open the menu, then **Kitchen**.
2. Under **Temperature log**, enter the reading for each unit and tap **Log reading**.
3. If a reading is out of range, the app asks what you did and opens a work order.

### Print the inspector binder
1. Open **Kitchen** and, under **Inspector binder**, tap **Last 30 days** or **Last 90 days**.
2. Tap **Print or save PDF**.

### Do a life safety check
1. Scan the QR tag on the device, or open the menu, then **Life safety**, and tap the device.
2. Tap **Pass** or **Fail** on each line and enter any readings.
3. If you replaced pads, a battery, or had the extinguisher serviced, update the date on the same screen.
4. Tap **Save check**. A fail opens a work order on its own.

### Print the fire marshal binder or paper log sheets
1. Open **Life safety**, then **Reports**.
2. Tap **Fire marshal binder** or **Paper log sheets**, or pick a report and set the options.
3. Tap **Build report**, then **Print or save PDF**.

### Run the monthly report (manager)
1. Open **Reports**, then **Monthly facilities report**.
2. Pick the month and tap **Open report**.
3. Tap **Write summary** if you want a written AI overview.
4. Use Share, then Print, to save a PDF, or tap **Email to managers** (needs email set up).

### Working without signal
Keep working as normal. A banner shows you're offline. Your changes save on the phone and upload when you reconnect. Don't log out while offline or queued changes are lost.

---

## Setup (for developers)

**Stack:** Node.js server, single-page web front end, hosted on Render with a persistent disk. Android app is a WebView wrapper (`org.cclr.clubhouseiq`).

### Main files
| File | What it does |
|---|---|
| `server.js` | Server, login, equipment records, AI diagnosis |
| `profiles.js` | Equipment types and the AI diagnosis rules for each |
| `workorders.js` | Work orders, PM schedule, standard PM plan, staff requests, dashboard |
| `pm2.js` | PM readings, rounds and QR tags, parts kits, triggers, shutdown windows, scorecard |
| `ops.js` | Users, parts, vendors, alerts, monthly report |
| `round2.js` | Map, kitchen compliance, events, capital plan, photos, signatures |
| `ahus.js` | The club's 12 air handlers from the AHU sheet |
| `weather.js` | NWS forecast, freeze and heat warnings |
| `manuals.js` | Manufacturer manual links per equipment |
| `partslists.js` | Parts lists from diagnoses, CSV and Google Sheets |
| `lifesafety.js` | Life safety devices, checks, contractor inspections, alerts, and the report builder |
| `public/` | The app screens (`index.html`, `ops-ui.js`, `round2-ui.js`, `pm-ui.js`, `ls-ui.js`) |

### Run locally
```bash
git clone https://github.com/swharris82-dev/CClubLR.git
cd CClubLR
npm install
npm start
```

### Environment variables
| Variable | Purpose |
|---|---|
| `DATA_DIR` | Where data is stored (`/data` on Render) |
| `JWT_SECRET` | Signs login tokens |
| `ANTHROPIC_API_KEY` | AI diagnosis, data plate scanning, report summaries |
| `GEMINI_API_KEY` | Gemini AI features |
| `PROPERTY_NAME` / `PROPERTY_CITY` | Branding |
| `DEMO_MODE` | Loads sample data when on |
| SMTP settings | Email alerts |
| Twilio settings | Text alerts |
| `NTFY_TOPIC` or `PUSHOVER_TOKEN` + `PUSHOVER_USER` | Phone push for plant alarms and weather |
| `GOOGLE_SA_JSON`, `PARTS_SHEET_ID`, `PARTS_SHEET_TAB` | Send diagnosis parts lists to Google Sheets |
| `CLUB_LAT` / `CLUB_LON` | Weather forecast spot (defaults to the club) |

See `SETUP.md` for the full list and step-by-step configuration.

### Deploy on Render
- Build: `npm install`
- Start: `npm start`
- Plan: Starter (the free tier sleeps and loses data)
- Disk: mount at `/data`, 1 GB

### Android build
Targets Android 16 (API 36), which Google Play requires for new apps and updates.

Signed release build (needs the Android SDK with platform 36 and build-tools 36):
```
cd android
CIQ_KEYSTORE=/path/to/clubhouseiq-upload.jks CIQ_KEYSTORE_PASS=... gradle bundleRelease
```
The file to upload to Play is `android/app/build/outputs/bundle/release/app-release.aab`. Raise `versionCode` in `android/app/build.gradle` before every upload.

`clubhouseiq-upload.jks` is the upload key (alias `clubhouseiq`). Turn on Play App Signing when you create the app, so Google holds the real signing key and a lost upload key can be reset through Play support. Never commit the keystore or its password.

### Native apps (Android and iPhone)
The apps add what a browser can't do, which is also what the app stores look for:
- **NFC equipment tags.** Stick an NTAG213/215/216 tag on each unit. In the app, open the equipment and tap **Write NFC tag**. Tapping the tag later opens that equipment, even with the app closed. Tags hold the same link as the QR tags (`/?u=TAG`).
- **Push alerts.** Plant alarms and emergencies (urgent channel / Time Sensitive on iPhone), new requests, and work assigned to you. Turn on under My account, This phone.
- **Offline.** My account, Download for offline saves every equipment record and the open work. The app also refreshes it twice a day.
- **Widgets.** Open work, PM due today, plant status. Android home screen; iPhone home and lock screen.
- **On-device reading.** Record screen, **Read plate on phone** and **Scan barcode**. Works with no signal.
- **Fingerprint / Face ID lock**, **share a photo into a work order** from the Photos app, and **shortcuts** (long-press the icon; on iPhone also Siri: "Log a work order in Clubhouse IQ").

Server settings (Render, Environment):

| Setting | For |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Android push. Firebase console > Project settings > Service accounts > Generate new private key. Paste the JSON on one line. |
| `APNS_KEY`, `APNS_KEY_ID`, `APPLE_TEAM_ID` | iPhone push and tag links. See `docs/app-stores.md`. |
| `ANDROID_CERT_SHA256` | Android tag links open the app without asking. Play Console > Setup > App signing > SHA-256 (app signing key, then upload key, comma separated). |

Android push also needs `android/app/google-services.json` (Firebase console > Add app > Android, package `org.cclr.clubhouseiq`). Without it the app builds and runs, just without push.

Both phone apps are built by GitHub Actions (`.github/workflows/`). Store setup is in `docs/app-stores.md`.

### Google Play listing links
- Privacy policy: `https://clubhouse-iq.onrender.com/privacy.html`
- Account deletion: `https://clubhouse-iq.onrender.com/delete-account.html` (signed-in users can also use My account, Request account deletion; admins handle requests under My account)

---

## Roadmap
- Google Play release
- Pull hour meters and readings straight from the Alerton BAS instead of typing them
- Club-owned domain

---

Built by Stephen Harris for The Country Club of Little Rock.
