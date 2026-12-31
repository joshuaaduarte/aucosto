#!/bin/bash
# Aucosto on a virtual iPhone, with made-up data. Never touches the live site
# or its database: everything here is pinned to this Mac. See docs/ios-simulator.md.
#
#   scripts/sim/sim.sh db              start the throwaway Postgres (made on first run)
#   scripts/sim/sim.sh web             build the site and serve it on localhost (stays in front)
#   scripts/sim/sim.sh dev             the same address with live edits, for trying things (slower pages)
#   scripts/sim/sim.sh app             build the iPhone app for the simulator, pointed at localhost
#   scripts/sim/sim.sh timer "Brush teeth" [category]   run a timer (Mini Josh does what it says)
#   scripts/sim/sim.sh timer           no timer
#   scripts/sim/sim.sh place Work      say he's at a place (nothing = home)
#   scripts/sim/sim.sh earn printer    open a step of his room (printer, woodshop, desk…)
#   scripts/sim/sim.sh stop            stop the database
set -euo pipefail
cd "$(dirname "$0")/../.."
HOME_DIR="${AUCOSTO_SIM_HOME:-$HOME/Developer/aucosto-sim-tools}"
PORT="${AUCOSTO_SIM_PORT:-3177}"
PG="$HOME_DIR/node_modules/@embedded-postgres/darwin-arm64"
DATA="$HOME_DIR/pgdata"
export DATABASE_URL="postgresql://postgres@127.0.0.1:54377/postgres" DIRECT_URL="postgresql://postgres@127.0.0.1:54377/postgres"
export AUTH_SECRET="only-for-the-local-simulator-copy" AUTH_URL="http://localhost:$PORT"
export SEED_USER_EMAIL="sim@example.com" SEED_USER_PASSWORD="simulator-only" SEED_USER_NAME="Sim Josh"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

case "${1:-}" in
db)
  if [ ! -x "$PG/native/bin/postgres" ]; then
    mkdir -p "$HOME_DIR"
    [ -f "$HOME_DIR/package.json" ] || echo '{"name":"aucosto-sim-tools","private":true,"type":"module"}' > "$HOME_DIR/package.json"
    (cd "$HOME_DIR" && npm i embedded-postgres --no-audit --no-fund)
    (cd "$PG" && node scripts/hydrate-symlinks.js)
  fi
  [ -d "$DATA" ] || "$PG/native/bin/initdb" -D "$DATA" -U postgres -A trust -E UTF8 --locale=C >/dev/null
  "$PG/native/bin/pg_ctl" -D "$DATA" status >/dev/null || "$PG/native/bin/pg_ctl" -D "$DATA" -l "$HOME_DIR/postgres.log" -o "-p 54377 -h 127.0.0.1 -k ''" -w start
  npx prisma generate >/dev/null
  npx prisma db push
  node scripts/sim/db.mjs setup
  npx tsx prisma/seed.ts
  node scripts/sim/db.mjs person
  ;;
web)
  npx prisma generate >/dev/null
  npx next build
  exec npx next start -p "$PORT" -H 127.0.0.1
  ;;
dev)
  npx prisma generate >/dev/null
  exec npx next dev -p "$PORT" -H 127.0.0.1
  ;;
app)
  npx cap sync ios
  # Only the generated (gitignored) config points at this Mac.
  node -e 'const fs=require("fs"),f="ios/App/App/capacitor.config.json",c=JSON.parse(fs.readFileSync(f));c.server.url=process.argv[1];fs.writeFileSync(f,JSON.stringify(c,null,2))' "http://localhost:$PORT/"
  xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath "$HOME_DIR/build" \
    ARCHS=arm64 CODE_SIGNING_ALLOWED=NO -quiet build
  echo "$HOME_DIR/build/Build/Products/Debug-iphonesimulator/App.app"
  ;;
timer) node scripts/sim/db.mjs timer "${2:-}" "${3:-}" ;;
place|earn) node scripts/sim/db.mjs "$1" "${2:-}" ;;
stop) "$PG/native/bin/pg_ctl" -D "$DATA" stop -m fast ;;
*) sed -n 2,16p "$0"; exit 1 ;;
esac
