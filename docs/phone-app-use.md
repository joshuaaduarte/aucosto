# Phone app use (iOS Shortcuts)

iOS doesn't let apps read Screen Time, but a Shortcuts **App** automation can
run when an app is opened or closed. Each run posts one signal to
`/api/phone/app-use`, and Aucosto pairs them into per-app sessions.

## Storage

Events only, no table: `phone.app_opened` / `phone.app_closed` (tool
`phone`), `meta = { app, at }`. `at` is the phone's time when given and within
the last day, otherwise the receive time.

- Service: `src/lib/services/phone.ts` (record with an hourly cap of 400 per type,
  recent list, summary for the setup panel).
- Pure pairing: `src/lib/app-usage.ts` (tested in `tests/app-usage.test.ts`):
  - a nameless `closed` ends whatever is open, so one shared "Is Closed"
    automation covers every app;
  - opening another app ends the previous one;
  - a session with no close (the phone was locked, or the next signal is another app opening much later) counts at most 15 min (`APP_USE_GUESS_MINUTES`): iOS has no "phone locked" automation. A real close is trusted up to 2 h;
  - repeat opens of the open app are ignored.

## API

`POST /api/phone/app-use` with `{ "app": "Instagram", "action": "opened", "at"?: ISO }`
or `{ "action": "closed" }`.

Auth is a session cookie (the app's web view), or `Authorization: Bearer
$LOCATION_WEBHOOK_SECRET` for Shortcuts, which resolves to the owner. Partners
get 403. `GET` (session only) returns the setup panel's summary.

## Setup

Time → Phone → Set up walks through it: one "Is Opened" automation per app
(body names the app) plus one "Is Closed" automation for all of them, each with
**Run Immediately**. The panel polls every 10 s while visible, so signals show
up while you set it up.

With the iPhone app installed, use its ready-made tiles instead of "Get
Contents of URL": **Log Instagram opened** (one per `TrackedApp` case: Instagram,
YouTube, TikTok, LinkedIn, X, Reddit, Facebook, Snapchat, Threads, Netflix) and
**Log app closed** for the shared close automation. They need no fields, post
with the app's device token (no secret in Shortcuts), and offline runs are sent
later with their time. Intents live in `ios/App/Shared/AucostoIntents.swift`
and are listed in `ios/App/App/Native/AucostoShortcuts.swift` (the app's single
AppShortcutsProvider). If an automation keeps asking which app (its App field was left on "Ask Each
Time"), use the field-less actions instead: **Log Instagram opened (no
questions)**, and the same for YouTube, TikTok and Threads (not tiles, found
by searching "Aucosto" in the action list). For any other app, the full **Log app use** action takes a
typed App + Event; it is deliberately not a tile, because a tile can't carry
those fields (it sent `{action: "opened"}` with no app and was rejected).

Rejected signals are logged as `app-use signal rejected` with the reason.

Known iOS quirk: since iOS 18, locking the phone can fire "Is Closed", which
is fine here because it ends the session.

## Where it shows

- Time → Phone → Set up: setup, the latest signals, today's minutes per app.
- Time page, **Phone today** card: minutes per app, and how much of it happened
  while a timer ran, per entry ("12m on the phone during Dash (Instagram)").
  Pure math: `phoneDaySummary` in `src/lib/app-usage.ts`; read via
  `getPhoneDaySummary` in `src/lib/services/phone.ts`. Hidden until the first
  signal arrives.
- Assistant snapshot: `facts.today.phone` (same numbers) for the evening wrap-up.

## Nudges: the 10-minute alert and the pause

Josh asked for blunter nudges (2026-12-13). Pure rules in `src/lib/phone-nudges.ts`
(tested in `tests/phone-nudges.test.ts`); reads in `src/lib/services/phone.ts`.

- **Watched apps** default to Instagram, TikTok, YouTube, LinkedIn and Chess for both switches. A saved choice records the defaults it was made against (`known`), so an app added to the defaults later is switched on for people who saved before it existed.
  Changed on the Time page's Phone card ("Interrupt me on the iPhone"), stored
  as the newest `phone.watch_set` event `{ nudge: string[], pause: string[], lock: string[] }`.
- **The alert.** The `opened` reply carries `nudges`: local notifications at 10,
  25 and 45 min ("10 min on Instagram" / "2h 20m on Instagram today. Planned
  now: Dash."). The iPhone app schedules them (`AppUseNudges` in
  `ios/App/Shared/AucostoIntents.swift`); the next `closed` cancels them. Local
  notifications, so they work on the free team without push. Needs
  notification permission (Today's phone setup card asks).
- **The pause** (the one sec approach): the reply's `pause: true` makes the
  intent bring Aucosto forward over the app (iOS 26+ `supportedModes` with
  `.foreground(.dynamic)` + `continueInForeground(alwaysConfirm: false)`) and
  open `/app/pause?app=…`, a full screen with no menus (`pause/pause-frame.tsx`):
  Mini Josh's face in a ring that fills with the wait, today's minutes in that
  app, how the last pick went, and one task that's been waiting
  (`pickPutOffTask`) with **Do 5 min** (starts a timer on it). **Don't open**
  is the big button and ends on a short closing screen. After a wait of 5 s
  plus 5 s per open today, up to 30 (`pauseWaitSeconds`), opening means picking
  **5, 10 or 15 minutes**: that is the pass, the "Your 5 minutes are up"
  notification fires when it's over (sent with the next `opened` reply, no
  phone change), and the next pause says "picked 5 min, stayed 22m". Rules in
  `src/lib/pause-screen.ts`. From 9 PM to 4:30 AM the button is **Go to bed
  instead** and no task is offered; a day off offers one only when it is due
  that day. No guilt copy on purpose. Answers are
  `phone.pause_answered { app, choice, minutes? }`; a chosen video keeps the
  old 15-minute pass. Leaving the screen starts the wait over. Each pause the
  server asks for is a `phone.pause_shown` event. Signals older than 2 min
  (offline replays) get neither.
- **The phone's day starts at 4 AM** (`phoneDayStart` in `src/lib/app-usage.ts`,
  Josh 2026-12-25): scrolling past midnight belongs to the night before, so a
  morning starts at zero. Used by every "today" figure for phone time (pause,
  lock, Today, Time, the 7-day bars, alerts, widgets, the snapshot) and by Mini
  Josh's mood, whose tracked time and tasks follow the same day. The day strip
  and the calendar still draw sessions at their real times.
- **The headline** on Today (top of the page), in the evening check-in and in
  the snapshot (`facts.today.phone.headline`, `topApp`, `opens`, `pauses`):
  the app with the most minutes, times opened (sessions started), and how that
  compares with the same time of day over the last week (needs 3 days of
  history). Opens are app opens from the automations, not iPhone pickups,
  which never leave Screen Time.
- The Time page also shows the last 7 days as bars (minutes and opens).

### What the pause rests on

Josh (2026-12-25) wants advice and limits to come from research. Read as
abstracts and summaries, not full papers:

- **"Don't open" is the biggest button.** one sec, PNAS 2023 (280 people, 6
  weeks; <https://pmc.ncbi.nlm.nih.gov/articles/PMC9974409/>): 36% of opens
  were dismissed. In its follow-up experiment the dismiss option had the
  strongest effect, the delay helped too, the message alone did nothing.
- **A wait first.** LocknType, CHI 2019 (40 people, 3 weeks;
  <https://doi.org/10.1145/3290605.3300927>): a pause with one button cut app
  use 13%; more effort cut more, up to 47%.
- **Pick minutes, then a reminder.** Wellspent, TU Delft
  (<https://repository.tudelft.nl/record/uuid:73274ac2-cd88-446f-9657-5eaba8e2d7bc>):
  reminders when a session passed the person's own limit cut the worst app by
  about 29 min a day.
- **Bed instead of a task at night.** PLOS ONE 2020 (38 people, 4 weeks;
  <https://pmc.ncbi.nlm.nih.gov/articles/PMC7010281/>): no phone for 30 min
  before bed helped people fall asleep faster and sleep longer. Small trials,
  mixed results elsewhere.
- **Not from research, just our choices:** 5 to 30 s of wait, the 5/10/15
  options, the 20 earned minutes, 4 AM as the start of the day, Mini Josh's
  mood steps. The quote is there because Josh likes it.

## The app lock: Earn it and Focus lock

Josh asked for Instagram to stay shut until tasks are closed (2026-12-14).
Rules are pure in `src/lib/app-lock.ts` (tested in `tests/app-lock.test.ts`),
reads and writes in `src/lib/services/app-lock.ts`, joined with the phone's
sessions by `getAppLock` in `services/phone.ts`. Instagram only for now
(`LOCKABLE_APPS`); switched on or off beside "Pause first" on the Time page
(`lock` in `phone.watch_set`, on by default).

- **Earn it.** From 6 PM, Today's "For you" list asks for tomorrow's 1 to 3
  tasks (a morning with none picked can still pick today's). Until they are
  closed, the `opened` reply says pause and `/app/pause` shows the locked
  screen: the tasks, no "Open" button. Closing them earns 20 minutes in the
  app; every other task closed that day earns 10 more. Minutes are spent by
  time in the app, not by the clock, and going over never builds a debt. After
  under 6 h of sleep, one closed task is enough.
- **Focus lock.** While a work or Dash timer runs (`isFocusTimer`), the app is
  locked even with minutes earned. The screen can stop a forgotten timer.
- **Emergency unlock.** A 60-second wait, then 15 minutes. Recorded and shown
  in the evening check-in and the snapshot.
- **No tasks picked** (2026-12-21): the top of the Today list stands in, up to
  three, due ones first. Waiting and habit tasks are left out, and work tasks
  count only when due that very day. They are chosen once, at the first read
  after 4 AM, and kept for the day (`phone.lock_tasks_auto`), so closing one
  doesn't pull the next one in. Until 4 AM the evening's lock carries on. A pick always wins, and until 6 PM Today's
  lock row can swap them once. A rest day, or nothing on Today, means the
  normal pause. A failed read also falls back to the pause.
- While minutes are earned or an emergency unlock runs, the app opens without
  the pause, and the last alert fires when that time is up.
- Events: `phone.lock_tasks_set` (refId = day, newest per day wins) and
  `phone.lock_emergency`. `phone.pause_shown` carries `locked: true` for the
  locked screen, which is left out of "skipped X of Y at the pause".
- Snapshot: `facts.today.phone.lock` (`fromTodayList` when nothing was
  picked), with `pickedForTomorrow`.

It is a gate, not a block: swiping back, the website, or switching off the
automation all get past it, and an already open app isn't closed when minutes
run out. A real block needs Apple's Family Controls, which needs the paid
developer account. The rules here would drive it unchanged.

## Screen Time from the Mac (accurate minutes, no paid account)

The iPhone's own Screen Time record syncs to the Mac when **Share Across
Devices** is on in Screen Time on both. On macOS 14+ it lives in
`~/Library/Biome/streams/restricted/App.InFocus/remote/<iphone-peer>/` (SEGB
files of protobuf records: field 6 bundle id, field 4 time in seconds since
2001, field 3 = 1 open / 0 close; use record times, not file mtimes). Reading
it needs Full Disk Access for whatever runs the reader. Apple doesn't document
it, so an OS update can break it; the paid Screen Time API is the long-term fix.

A launchd job on the Mac (`scripts/mac-screen-time/`) posts watched-app
sessions to `POST /api/phone/screen-time` (assistant bearer or
`LOCATION_WEBHOOK_SECRET`): `{ from, through, apps, sessions: [{ app, start, end }] }`.
`GET` returns `{ lastThrough }` so the job resumes where it left off. Each post
is one `phone.screen_time_synced` event.

Reads go through `listPhoneSessionsSince` (services/phone.ts): inside the
window the Mac has read for an app, its sessions replace the Shortcuts ones
(`mergeMacSessions` in `src/lib/app-usage.ts`); after it (the sync lags about
an hour) the Shortcuts signals still count. The "is opened" automation stays
for the pause and the 10-minute alert, which must happen live.

## Quotes

Josh asked (2026-12-21) for action and growth quotes when he's getting
distracted. The list is `src/lib/action-quotes.ts` (pure, tested in
`tests/action-quotes.test.ts`): each quote has a credit, an optional source and
themes (start, focus, discipline, growth, courage, body, build, faith, gentle).
Most credits were written from memory, not looked up, so a quote with no
recorded source shows as "Credited to ..."; add a source only when you know it. Shown on the pause and lock screens (a new one per
answered pause today, gentle ones on a low day), on Today's Mini Josh card
from Drifting down (changes hourly, hidden during a focus build) and on the
low-day card. Rendered by `Quote` from `@/components/ui`.

## Something better to watch or read

Josh asked (2026-12-29) for things to watch and read when he's tempted to
scroll. `src/lib/better-picks.ts` (pure, tested) holds a starter set of short
videos and articles chosen from his goals, projects and Someday list, plus the
rules; what he adds, finishes or hides is `pick.*` events
(`services/better-picks.ts`). The pause and the task lock offer one, with
"Another one" going round four; never after 9 PM and never while a work timer
runs. Taking one counts as not opening the app
(`phone.pause_answered { choice: "skip", pickId }`). A video plays at
`/app/picks/[id]` in YouTube's own embedded player, so there is no feed beside
it, and the page covers the player when the video ends, before the "watch
next" tiles. Articles open in the browser. The list lives at `/app/picks`
("Watch and read" in the menu); agents read `/api/assistant/picks` and add
with `add_pick`.

## Getting to the right pause, fast

Opening a watched app runs the automation, the phone asks the server, Aucosto
comes forward, then the pause page has to load. Two things went wrong there
(Josh, 2026-12-29): it was slow, and after YouTube it sometimes showed the old
page, so Instagram had to be opened again. The page left open could take over
from the new load: a redraw after a deploy reloads the old address, a pause
left for 5+ minutes sent itself to Today, and iOS throwing the page away makes
Capacitor reload whatever was showing.

- `src/lib/pause-handoff.ts` (tested) + `_components/pause-watcher.tsx`, iPhone
  app only: on every return the page asks `GET /api/phone/pause-next` whether a
  pause from the last minute is unanswered, and goes there itself if the app's
  own load hasn't landed in 2.5 s. Until that's settled nothing else may redraw
  or move the page (`_components/pause-check.ts`).
- Leaving a pause covers it (`pause/pause-cover.tsx`), so coming back never
  flashes the last app's question; the cover names the new app at once.
- The app calls `window.aucostoOpen("/app/pause?app=…")` and only does a full
  load when the page doesn't answer in 0.35 s. A cold launch starts on the
  pause. A page iOS threw away comes back on the page last asked for
  (`AppViewController.swift`, `LoadFailureFilter.swift`). Needs an Xcode build;
  builds from before 2026-12-29 rely on the 2.5 s check.
- The page's own reads go first; Mini Josh loads after them, and the phone
  syncs wait 4 s when a pause is showing.
