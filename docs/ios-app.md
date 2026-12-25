# The iPhone app

Aucosto's iPhone app is a native shell (Capacitor 8, Swift Package Manager)
that opens the live site at `https://aucosto.com/app`. Merging a PR reaches the
app as soon as Vercel deploys it. A new Xcode build is only needed when the
native side changes (plugins, icon, `Info.plist`, entitlements) or every 90
days, when a TestFlight build expires.

| Piece | Where |
| --- | --- |
| Shell config (bundle id `com.aucosto.app`, start URL, user agent) | `capacitor.config.ts` |
| Local pages the shell ships with (fallback index, offline screen) | `native-shell/` |
| Xcode project | `ios/App/App.xcodeproj` (SPM package in `ios/App/CapApp-SPM`) |
| HealthKit + push entitlements | `ios/App/App/App.entitlements` |
| Privacy wording, encryption answer, portrait-only | `ios/App/App/Info.plist` |
| "Is this request from the app?" | `src/lib/native-app.ts` (user agent contains `AucostoApp/`) |

## Behaviour inside the app

- Links to other sites open in Safari. Capacitor (iOS) treats any URL that
  doesn't start with `server.url` as external, so `server.url` is the bare
  origin `https://aucosto.com/` and `appStartPath: "app"` opens the hub. Never
  put a path in `server.url`: the redirect to `/login` would leave the app and
  show the offline page.
- Google sign-in is hidden on `/login` and `/join/*`: Google blocks sign-in in
  app web views. Use email + password (Settings → Sign-in sets one).
- Web push (`public/sw.js`) does not work inside the app; native push (APNs)
  comes in a later PR.
- No connection → `native-shell/offline.html` with a "Try again" button.
  Capacitor shows it on any failed load, so `LoadFailureFilter.swift` sits in
  front: a load cancelled by a newer one (the pause page over the first load)
  is ignored, and a connection dropped in the background is retried once.

## Apple Health (in the app)

`src/app/app/_components/native-health-sync.tsx` (mounted in the app layout,
inert in browsers) uses `@capgo/capacitor-health` (reading lives in
`apple-health-read.ts`) to read the last 2 days of sleep (with stages),
workouts, mindful sessions, steps and exercise minutes, on open and when
the app returns to the front (at most every 20 min). Once the person taps
"Allow in Apple Health" on the Health page (`/app/health`), it also reads
active and resting calories, distance, flights, resting heart rate, breathing
rate, HRV, weight and workout calories/distance; that tap reads 30 days so the
page's trends start full (flag in localStorage `aucosto.healthSync.extended`).
All of it is JS served by the site: no native rebuild needed. It posts them to
`/api/apple-health/app` with the signed-in session, so each person's data lands
on their own account (partners get 403). Rules in `src/lib/health-sync.ts`
(tested), writes in `src/lib/health-confirmations.ts`:

- Health-linked habits fill in (same `applyHealthDay` as the Shortcut).
- The night's sleep (asleep stages merged, 3h+) becomes a sleep session unless
  one already overlaps it.
- Workouts (10+ min) and meditation (5+ min) are recorded in one
  `health.synced` event and offered in "Did these happen?" ("· from Apple
  Health"); confirming logs a time entry. Nothing is logged as time without a
  tap.

The Health page (`src/app/app/health/`, loader `src/lib/health-history.ts`,
rules `src/lib/health-trends.ts`) shows sleep, movement, energy, body and
sessions over 7/30/90 days against the person's own usual; Today's glance row
has a Health tile. Oura reaches Aucosto only through Apple Health (no Oura
scores or HRV).

Read-only: the app never writes to Health. No background sync yet: it runs
when the app is opened, so the Shortcut can stay as a nightly backup.

## Drives and walks (motion history)

iOS records Core Motion activity (driving, walking, running, cycling) all the
time and keeps about a week of it, so the app doesn't need to run in the
background. On open and when it returns to the front (at most every 20 min),
`syncPhoneMotion` in `src/lib/native/bridge.ts` calls the bridge's
`readMotion` (`ios/App/App/Native/PhoneMotion.swift`, which collapses samples
into activity runs and drops stillness) for the last 2 days and posts the runs
to `/api/motion/app` (session auth, partners 403). The first read shows the
Motion & Fitness sheet (`NSMotionUsageDescription`). No location leaves the
phone.

Rules in `src/lib/motion-trips.ts` (tested): confident runs merge across short
pauses (drive 6 min, walk 3 min); drives ≥5 min, walks/rides ≥8 min; a walk
within 15 min of a drive is the walk to the car and is dropped; a standalone
10–90 min walk from home (or from an unknown place) is guessed "Walk Arlo"
(category Arlo); mostly-running walks are "Run". A drive followed by an
arrive signal is "Drive to <place>". Trips are recorded as
`location.motion_synced` events (no table) by `src/lib/motion-confirmations.ts`.

**Catch-up (no tap).** For trips seen for the first time, `planCatchUp`
decides what changes by itself: a timer still running when a drive began stops
at the minute the drive began (the forgotten timer); a timer that *is* the trip
(named like it, or started as it began) stops when the trip, or its last leg,
ended; a drive nothing accounts for is logged with the note "(est.) from
iPhone", under the planned block's name and linked to it when one matches
("Commute" within 30 min), so the plan stays put and the actual is real. Each
change is a `location.auto_stopped` / `location.auto_logged` event shown in the
hub's and Time page's "Filled in for you" card with Undo (a stopped timer
goes back to running via `resumeEntry`, unless the entry changed since).
Finished entries are never changed by the catch-up.

**Ask (one tap).** Walks, rides, and drives that run across a finished entry
wait in "Did these happen?" marked "from your phone (est.)". Tracked time only
hides a trip when it is about the trip (`entryCovers`: named like it, about its
size, or a timer started for it), so a two-hour "Dash" across a dog walk still
offers the walk. "Log it" takes the trip's minutes out of whatever ran across
it (`carveTripOut`: a running timer pauses for the trip, a finished entry is
split around it) and names/links it by the planned block when one matches. A
walk near a still-unanswered planned block folds into that block's row with
the phone's times. Agents read pending trips at `GET /api/assistant/trips` and
the day's entries (with `fromPhone`) at `GET /api/assistant/time-entries`.


## Saved places (arrive / leave)

The Places page (`/app/places`; what the phone adds is
`places/_components/phone-places-panel.tsx`) saves a spot under a name ("Home", "Office"), with an optional "when I arrive
with nothing planned, start…". `ios/App/App/Native/PhonePlaces.swift` keeps the
places in the phone's UserDefaults (coordinates never leave the phone) and
monitors them as circular regions: needs **Always** location (asked as While
Using, then Always), at most 18 places, and iOS relaunches the app in the
background on a crossing. No `location` background mode is used.

On a crossing (and on app open once places exist, via the bridge's
`syncPlaces`) the phone posts `{segments, crossings, places}` to
`/api/device/motion` with the device token. Crossings queue on the phone until
the server has them. `src/lib/place-timers.ts` then runs one catch-up:

1. crossings become location signals (the same rows iOS Shortcuts write), so a
   drive is "Drive to Office" and a walk that left a saved Home is a *sure*
   Arlo walk;
2. the motion catch-up runs. A drive followed by an arrival counts as over at
   once (no 10-minute settle). A sure walk acts like a drive: the forgotten
   timer stops when the walk began, "Walk Arlo" is logged, and the card offers
   **Resume** (same timer again from the minute the walk ended);
3. leaving a place stops only the timer that arriving there started;
4. the latest arrival within 3 hours starts the planned block under way or due
   within 20 minutes (linked to it), else the place's default; Home starts
   nothing; nothing starts while a timer runs or once you've begun something
   yourself. The start is backdated to the arrival (or to the end of the drive
   that brought you). Because the motion record lags a few minutes, an arrival
   is looked at again on later syncs and starts at most once
   (`location.auto_started`, `meta.arrivalAt`).

**Suggested places.** With Always location the phone also monitors visits
(`CLVisit`: stays anywhere) and keeps the last 45 days in UserDefaults. The
Places panel reads them through the bridge (`placeVisits`) and
`src/lib/place-suggestions.ts` (pure, tested) groups stays within 150 m: the
spot with ≥3 night hours (midnight–5) is "Home", the weekday 9–5 spot with ≥2 h
is "Work" (starts "Work"), and any other spot seen on 2 days or 3 times is
offered under a name from Apple's geocoder (`describePlace`). Add saves it with
`savePlaceAt`; "Not now" is remembered in the web view's storage. Today shows
one line when there is something to add (`place-suggestions-nudge.tsx`). Stays
and coordinates never reach the server unless "Send my stops for Your day" is
on (`stopsStatus` / `setStopsSharing`; see `docs/location-signals.md`). iOS only reports visits from when the
permission is granted, so suggestions need a day or two.

The phone shows one passive notification with what changed; everything is in
"Filled in for you" with Undo. A lock-screen timer for an auto-start needs
push-to-start (paid team): a Live Activity can't be started from a background
location wake.

**Gotcha:** never resolve a promise to the Capacitor plugin object. The proxy
answers `then`, so the await never settles (this silently stopped the app-open
sync until #73).

## Build and ship (on the Mac)

```bash
npm install
npm run ios:sync     # copies native-shell/ + config into ios/, resolves plugins
npm run ios:open     # opens Xcode
```

In Xcode: App target → Signing & Capabilities → Team = your developer account,
"Automatically manage signing" on. HealthKit and Push Notifications are
already listed.

- Run on your phone: plug it in, pick it at the top, press Run (the phone
  needs Settings → Privacy & Security → Developer Mode).
- TestFlight: destination "Any iOS Device (arm64)" → Product → Archive →
  Distribute App → App Store Connect → Upload. Bump **Build** (General tab)
  for every upload; bump **Version** for user-visible releases.
- Testers: App Store Connect → the app → TestFlight → Internal Testing group
  "Household". Internal testers need no Apple review.

`ios/App/App/public` and `ios/App/App/capacitor.config.json` are generated by
`ios:sync` and ignored by git, so run it after every pull.

## Native pieces: lock-screen timer, widgets, notifications, calendars, people

Everything below needs the **paid Apple team** (App Groups and push don't work
on a free Personal Team) and a Mac build after
`ruby scripts/ios/add-native-targets.rb` (idempotent: deployment target 17.0,
adds the `AucostoWidgets` and `AucostoShare` extensions and the
`App/Native` + `Shared` sources).

**Linking.** `_components/native-bridge.tsx` (web view, app only) calls
`POST /api/device/link` once with the session and hands the signed device
token (`src/lib/device-token.ts`, `adt1.<payload>.<hmac>` keyed from
`AUTH_SECRET`) to the app's `AucostoBridge` plugin, which keeps it in the
shared keychain group. Widgets, App Intents, the Live Activity buttons and the
Share extension call `/api/device/*` with it (`src/lib/device-auth.ts`;
revoked by removing the `device:<id>` row, Settings → Linked phones → Sign out).
No new tables: devices and push tokens are `PushSubscription` rows with
endpoint prefixes `device:`, `apns:`, `la-start:` and `la:` (Web Push rows are
`https://…`).

| Route | What |
|---|---|
| `GET /api/device/today` | what widgets show (`src/lib/device-today.ts`) |
| `POST /api/device/timer` | Start / Stop / Next / Toggle, with the tap time `at` (offline taps replay late) |
| `POST /api/device/action` | tick task / habit / Home item, notification answers (snooze, confirm, draft tomorrow) |
| `POST /api/device/register` | APNs, Live Activity push-to-start and per-activity tokens |
| `POST/DELETE /api/device/calendar` | phone calendars in (pseudo feed `phone`, read-only like an iCal feed), Aucosto's blocks out to an "Aucosto" calendar |
| `POST /api/device/reminders` | the phone's "Aucosto" Reminders list (Siri) into the Do List; answers with the reminders to tick off (rules `src/lib/phone-reminders.ts`). Dated or alerting ones stay on the phone so iOS still alerts; finishing one in either app finishes both. Runs when the app opens |
| `POST /api/device/contacts` | contacts → Rolodex (`dryRun` first; fills gaps, never overwrites) |
| `POST /api/device/share` | Share sheet → task, note on today, or a line on a person |
| `GET/DELETE /api/device/devices` | linked phones; sign one out |

**Apple push.** Set in Vercel (Production): `APNS_KEY_ID`, `APNS_TEAM_ID`,
`APNS_PRIVATE_KEY` (the .p8 file's contents) and optionally `APNS_BUNDLE_ID`
(default `com.aucosto.app`). Without them every native push is skipped and the
app still refreshes itself on open. `src/lib/apns.ts` signs the JWT and sends
over HTTP/2; `services/devices.ts` sends alerts, background refreshes and Live
Activity updates. Nudges go to both Web Push and the app
(`services/push.ts`), with notification categories `TIMER_OVERRUN`,
`CONFIRM_EVENTS` and `PLAN_TOMORROW` so they can be answered from the lock
screen.

**Lock-screen timer.** Any timer change (`services/time.ts`) schedules
`services/timer-surfaces.ts` after the response: it updates the matching Live
Activity, ends others, and push-starts one on phones not showing it.
`Text(.timer)` counts on the phone by itself; the stale date is the block's
planned end, which turns the view to "over". Live Activities last 8 hours.

**Widgets.** Timer (small + lock screen), Today (blocks, tasks, habits, ticked
in place), Next up (lock screen), Start (one tap starts an activity you
usually do around now; `quickStarts` from `pickQuickStarts` in
`src/lib/native-timer.ts`: the last 21 days of hand-timed entries, ones near
this time of day count more, one-offs left out once there are repeats; a
timer started by name reuses that name's last category via
`categoryForLabel`), Phone time (lock screen: watched-app minutes and the
Instagram lock, `phone` in the feed), Money and Home (Ana). The Earn-it tasks
lead the Today widget's task list. Refresh budget: iOS allows roughly 40-70
refreshes a day, so `TodayProvider` fetches every 30 minutes from 4 AM to
10 PM and not overnight, and lays out entries at each block start/end and the
timer's planned end so the widgets change on time without a fetch. Taps and
the app opening reload straight away. On a free Personal Team build (no App
Group) the app and the widgets keep separate caches and nothing is pushed, so
a change made on the web shows at the next 30-minute fetch.

**Meetings → people.** Confirming a linked or phone meeting in "Did these
happen?" adds "Meeting: <title>" to each attendee matched by email or full
name (`src/lib/meeting-people.ts`). Attendees are kept on the event's
`With:` notes line.

**Offline.** `native-shell/offline.html` shows the last saved "today" and
queues Start / Stop with the tap time; the widgets and lock screen show the
tap at once (`TodayPayload.afterOfflineTimerTap`).
