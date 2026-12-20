# Location signals

By default aucosto doesn't track your location (the one exception, "Your day",
is a switch; see the end). It receives **arrive/leave signals at
named places** from iOS Shortcuts geofence automations — the useful primitive
is "arrived at the gym", not a coordinate trail. Signals power the hub's
"📍 At Gym since 6:12pm" line and land in the event log.

## How it works

- `POST /api/location/ingest`, authenticated with a bearer token
  (`LOCATION_WEBHOOK_SECRET` in `.env` — also set it in Vercel).
- Body: `{ "place": "Gym", "kind": "arrive" | "leave" }`, optional
  `latitude`, `longitude`, `occurredAt` (ISO 8601).
- Events are stored in `LocationEvent` (per-user), surfaced via
  `getCurrentPlace()` — the latest fresh `arrive` wins; a `leave` or an
  arrival older than 18h means "no known place".
- Raw coordinates are deliberately **excluded from the assistant snapshot**.

## iOS Shortcuts setup (one automation per place per direction)

1. Shortcuts app → **Automation** → **+** → **When I arrive** (or "When I
   leave") → choose the location → **Run Immediately**.
2. Action: **Get Contents of URL**
   - URL: `https://<your-vercel-domain>/api/location/ingest`
   - Method: `POST`
   - Headers: `Authorization` = `Bearer <LOCATION_WEBHOOK_SECRET>`,
     `Content-Type` = `application/json`
   - Request Body (JSON): `{"place": "Gym", "kind": "arrive"}`
3. Repeat for `leave`, and for each place you care about (Home, Office, Gym…).

Test from a terminal:

```bash
curl -X POST https://<host>/api/location/ingest \
  -H "Authorization: Bearer $LOCATION_WEBHOOK_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"place":"Gym","kind":"arrive"}'
```

## Visits become draft time blocks

An `arrive` followed by a `leave` at the same place (or an arrival somewhere
else, when the exit was missed) is a **visit**. Visits of 15 minutes to 14
hours that ended since yesterday morning show up in the hub's and the Time
page's "Did these happen?" card, marked "from your location". **Log it**
creates a time entry with the place as its label and a guessed category (Gym →
exercise, Office → work, Car → commute, Costco → errands); **Skip** is
remembered. A visit is left out when it was at Home, when tracked time already
covers half of it, or when a calendar event overlaps it (the event is offered
instead). Rules: `src/lib/location-visits.ts`.

## Other phone triggers (same endpoint, no code)

"Place" is just a name, so any iOS automation with an on and an off can draft
time the same way. Send `arrive` when it starts and `leave` when it ends:

| Automation trigger | `place` to send |
| --- | --- |
| CarPlay connects / disconnects | `Car` |
| Work Focus turns on / off | `Deep work` |
| A reading app is opened / closed | `Reading` |
| A workout starts / ends on Apple Watch | `Workout` |

Each becomes a one-tap draft block, e.g. "Car, 8:10–8:38 AM".

## Ideas wired for later

- Suggest starting an Exercise timer when a `location.arrived` event for the
  gym lands (hub prompt engine already reads the event log).
- Tag time entries with the place they happened at.

## Places map and rooms (2026-12-20)

Saved places are kept in Aucosto (event log) and shown on the map at
`/app/places`: add one by address search, "Use where I am" or tapping the map,
then set its size (100–400 m). The iPhone app sends its list on every sync and
takes Aucosto's back (`src/lib/places-sync.ts`).

A phone's location tells buildings apart, not rooms: iOS fires region
crossings 100–200 m past the edge, worse indoors. For room-level spots (couch,
desk, bed), put an NFC sticker there and make a Shortcuts personal automation
("When NFC tag is scanned", Run Immediately) that POSTs
`{"place":"Couch","kind":"arrive"}` to `/api/location/ingest` as above.

## Your day: every stop, named (2026-12-20)

`/app/day` draws the day from the stays iOS notices (CLVisit), saved place or
not, and turns each into a time entry with one tap. Off until it's turned on in
the iPhone app (Today, `/app/day`, or Settings → This iPhone → Places);
while off, unsaved stays never leave the phone.

1. **Phone** (`PhonePlaces.swift`): for each stay outside a saved place, asks
   Apple Maps what's within 150 m (`MKLocalPointsOfInterestRequest`) and sends
   `stops` with the `/api/device/motion` sync: the last 4 days, 30 the first
   time. Needs no Mac and no open app; iOS wakes the app for each stay.
2. **Store** (`services/stops.ts`): event log only, one `location.stop_seen`
   row per stop. Exact spots are really deleted after 30 days unless the stop
   was confirmed (the answer keeps its spot: that is the memory); the nudges cron
   sees to it even when the phone has stopped sending. "Erase my stops" deletes all of it, and
   the phone resending recent days does not bring it back.
3. **Guess** (`src/lib/day-stops.ts`, pure, tested): clean up iOS's raw stays
   (it repeats them, overlaps them, and can miss a departure by days), then
   saved place, else nearby businesses ranked by distance, hour and length of
   stay, with past answers, card charges and the calendar as evidence. It says
   how sure it is: sure / likely / ask.
4. **Answer** (`src/lib/day-recap.ts`): Yes / another name / Something else /
   Skip, all with Undo. Only the part of a stop no entry covers is logged. A
   planned block at that time is logged as that block. Two visits to the same
   new place offer it for the Places map.

What it can't know: what you did at home, and which of two neighbouring shops
it was without other evidence. Agents read stops without coordinates
(`GET /api/assistant/stops`).
