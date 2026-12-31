#!/bin/bash
# Film the simulator and lay the frames out: film.sh <udid> <name> <seconds> [crop x y w h]
# Writes <name>.mov and <name>.png to $OUT (default: a temp folder).
set -euo pipefail
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
OUT="${OUT:-${TMPDIR:-/tmp}/aucosto-sim}"; mkdir -p "$OUT"
HERE="$(cd "$(dirname "$0")" && pwd)"
STRIP="${AUCOSTO_SIM_HOME:-$HOME/Developer/aucosto-sim-tools}/strip"
if [ ! -x "$STRIP" ] || [ "$HERE/strip.swift" -nt "$STRIP" ]; then
  W=$(mktemp -d); cp "$HERE/strip.swift" "$W/main.swift"; xcrun swiftc -O "$W/main.swift" -o "$STRIP"
fi
U=$1; N=$2; T=$3; shift 3
xcrun simctl io "$U" recordVideo --codec=h264 --force "$OUT/$N.mov" >/dev/null 2>&1 & P=$!
sleep "$(echo "$T + 1.5" | bc)"; kill -INT $P; wait $P || true
"$STRIP" "$OUT/$N.mov" "$OUT/$N.png" 0.3 "${STEP:-0.4}" "${COUNT:-8}" "${COLS:-4}" ${@:-0.05 0.3 0.9 0.41}
