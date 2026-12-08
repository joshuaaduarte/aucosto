# Phone app use (iOS Shortcuts)

iOS doesn't let apps read Screen Time, but a Shortcuts **App** automation can
run when an app is opened or closed. Each run posts one signal to
`/api/phone/app-use`, and Aucosto pairs them into per-app sessions.

## Storage

Events only, no table: `phone.app_opened` / `phone.app_closed` (tool
`phone`), `meta = { app, at }`. `at` is the phone's time when given and within
the last day, otherwise the receive time.

- Service: `src/lib/services/phone.ts` (record with an hourly cap of 400 per type,
  recent list, summary for Settings).
- Pure pairing: `src/lib/app-usage.ts` (tested in `tests/app-usage.test.ts`):
  - a nameless `closed` ends whatever is open, so one shared "Is Closed"
    automation covers every app;
  - opening another app ends the previous one;
  - sessions with no close are capped at 2 h;
  - repeat opens of the open app are ignored.

## API

`POST /api/phone/app-use` with `{ "app": "Instagram", "action": "opened", "at"?: ISO }`
or `{ "action": "closed" }`.

Auth is a session cookie (the app's web view), or `Authorization: Bearer
$LOCATION_WEBHOOK_SECRET` for Shortcuts, which resolves to the owner. Partners
get 403. `GET` (session only) returns the Settings summary.

## Setup

Settings → Phone app use walks through it: one "Is Opened" automation per app
(body names the app) plus one "Is Closed" automation for all of them, each with
**Run Immediately**. The panel polls every 10 s while visible, so signals show
up while you set it up.

Planned: a native "Log app use" App Intent in the iPhone app
(`ios/App/App/Intents/AucostoShortcuts.swift`, which is the app's single
AppShortcutsProvider). It posts the same body using the app's device token
instead of the secret.

Known iOS quirk: since iOS 18, locking the phone can fire "Is Closed", which
is fine here because it ends the session.
