# Testing on a virtual iPhone

The real iPhone app, in Xcode's simulator, against a copy of the site running
on this Mac with a made-up account. Nothing here reaches aucosto.com or its
database (`scripts/sim/db.mjs` refuses any database but its own).

```bash
scripts/sim/sim.sh db      # throwaway Postgres on 127.0.0.1:54377 (made on first run)
scripts/sim/sim.sh web     # production build, served on localhost:3177 (leave running)
scripts/sim/sim.sh app     # builds App.app for the simulator; prints its path
```

Install and open the printed `App.app` on a simulator. The made-up sign-in is
`SEED_USER_*` at the top of `sim.sh`. Rebuild `app` only for native changes;
rerun `web` for site changes.

- `sim.sh timer "Brush teeth"` starts a timer; Mini Josh does what it says
  (words in `mini-me-routine.ts`). An open page follows within 10 seconds.
- `sim.sh dev` serves the same address with live edits, quicker for trying things.
- `sim.sh place Work` puts him at the office (`place` = home); `sim.sh earn printer`
  opens a step of his room.
- `film.sh <udid> <name> <seconds>` films the screen and lays the frames out in
  one picture. `COUNT`, `STEP` and `COLS` set the frames; `OUT` the folder.
- Let typed text land before the next tap: the simulator runs a little behind.
- The Mac has to stay awake with its lid open: asleep, filming hangs.

**It shows:** layout, the notch and keyboard, the app shell, taps, WebKit
drawing, motions. **It can't show:** real speed, heat or battery (it runs on
the Mac's chip). The build is unsigned, so anything that needs entitlements
(HealthKit, the app group the widgets share) isn't covered, nor are Screen Time
or Instagram opening its pause. Those still need the phone.
