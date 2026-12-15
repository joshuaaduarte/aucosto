#!/usr/bin/env python3
"""Send the iPhone's app sessions, as synced to this Mac by Screen Time, to Aucosto.

Reads one folder only: the iPhone's App.InFocus stream in ~/Library/Biome.
Sends only the apps in APPS, as app name + start + end. Logs counts only.
Python 3.9+, standard library only. Run with --dry-run to send nothing.

Installed on Josh's Mac at ~/Library/Application Support/Aucosto/ (see README.md).
"""
import argparse
import collections
import datetime as dt
import json
import os
import re
import struct
import subprocess
import sys
import urllib.error
import urllib.request

URL = "https://aucosto.com/api/phone/screen-time"
KEYCHAIN_SERVICE = "aucosto-screen-time"
# The iPhone's peer folder under App.InFocus/remote (map peers to devices via
# ~/Library/Biome/sync/sync.db). Josh's iPhone:
IPHONE_PEER = "82DC31B8-9510-4E3B-BBA0-9B9E3EB028EF"
STREAM = os.path.expanduser(
    "~/Library/Biome/streams/restricted/App.InFocus/remote/" + IPHONE_PEER
)
LOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "screen-time-sync.log")
APPS = {
    "com.burbn.instagram": "Instagram",
    "com.google.ios.youtube": "YouTube",
    "com.zhiliaoapp.musically": "TikTok",
    "com.linkedin.LinkedIn": "LinkedIn",
    "com.chess.iphone": "Chess",
    "com.burbn.barcelona": "Threads",
}
MAX_SESSION = 6 * 3600
MAX_PER_POST = 1000
FIRST_RUN_DAYS = 35
COCOA_EPOCH = 978307200  # 2001-01-01 UTC, in Unix seconds


class SyncError(Exception):
    """A problem worth one clear line in the log."""


def log(message):
    stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with open(LOG, "a") as fh:
        fh.write("%s %s\n" % (stamp, message))
    if sys.stdout.isatty():
        print(message)


def iso(ms):
    d = dt.datetime.fromtimestamp(ms // 1000, dt.timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S") + ".%03dZ" % (ms % 1000)


def parse_iso(text):
    m = re.fullmatch(
        r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)", text
    )
    if not m:
        raise SyncError("Unexpected lastThrough from the server")
    zone = "+00:00" if m.group(3) == "Z" else m.group(3)
    whole = dt.datetime.fromisoformat(m.group(1) + zone)
    return int(whole.timestamp()) * 1000 + int(((m.group(2) or "") + "000")[:3])


# --- Biome SEGB files -------------------------------------------------------


def segb_records(data):
    """Yield the payload of every live record in a SEGB file (v1 or v2)."""
    if data[:4] == b"SEGB":  # v2: 32-byte header, 16-byte index entries at the end
        count = struct.unpack_from("<i", data, 4)[0]
        if count < 0 or 32 + 16 * count > len(data):
            raise ValueError("bad record count")
        index = sorted(
            struct.unpack_from("<iid", data, len(data) - 16 * (k + 1))
            for k in range(count)
        )
        start = 32
        for end_offset, state, _ in index:
            end = 32 + end_offset
            if state == 1:
                yield data[start + 8 : end]
            start = (end + 3) // 4 * 4
    elif data[52:56] == b"SEGB":  # v1: 56-byte header, records one after another
        data_end = struct.unpack_from("<i", data, 0)[0]
        pos = 56
        while pos + 32 <= data_end:
            length, state = struct.unpack_from("<ii", data, pos)
            if length < 0 or pos + 32 + length > len(data):
                raise ValueError("bad record length")
            if state == 1:
                yield data[pos + 32 : pos + 32 + length]
            pos = (pos + 32 + length + 7) // 8 * 8
    else:
        raise ValueError("not a SEGB file")


def varint(buf, pos):
    result = shift = 0
    while True:
        byte = buf[pos]
        pos += 1
        result |= (byte & 0x7F) << shift
        if byte < 0x80:
            return result, pos
        shift += 7


def proto_fields(buf):
    out, pos = {}, 0
    while pos < len(buf):
        key, pos = varint(buf, pos)
        wire = key & 7
        if wire == 0:
            value, pos = varint(buf, pos)
        elif wire == 1:
            value = struct.unpack_from("<d", buf, pos)[0]
            pos += 8
        elif wire == 2:
            size, pos = varint(buf, pos)
            value = buf[pos : pos + size]
            pos += size
        elif wire == 5:
            value = buf[pos : pos + 4]
            pos += 4
        else:
            raise ValueError("unknown wire type %d" % wire)
        out[key >> 3] = value
    return out


def read_events():
    """All (time in Unix ms, bundle id, opened?) events, oldest first."""
    try:
        names = sorted(os.listdir(STREAM))
    except PermissionError:
        raise SyncError("No Full Disk Access: macOS blocked the Screen Time folder")
    except FileNotFoundError:
        raise SyncError("The iPhone's Screen Time folder is not on this Mac")
    seen, events = set(), []
    for name in names:
        path = os.path.join(STREAM, name)
        if not os.path.isfile(path) or os.path.getsize(path) == 0:
            continue
        with open(path, "rb") as fh:
            data = fh.read()
        # Any unreadable file stops the run: a partial read would under-report.
        try:
            for payload in segb_records(data):
                f = proto_fields(payload)
                if not isinstance(f.get(6), bytes) or not isinstance(f.get(4), float):
                    continue
                if payload in seen:
                    continue
                seen.add(payload)
                ms = int((f[4] + COCOA_EPOCH) * 1000)
                events.append((ms, f[6].decode("utf-8", "replace"), f.get(3) == 1))
        except (ValueError, IndexError, struct.error) as err:
            raise SyncError("Could not decode a Screen Time file: %s" % err)
    if not events:
        raise SyncError("No iPhone records found")
    events.sort(key=lambda e: e[0])  # stable: same-time events keep file order
    return events


def build_sessions(events):
    """Pair opens with closes. One app is in front at a time."""
    sessions, current, start, too_long = [], None, 0, 0

    def finish(end):
        nonlocal too_long
        if current in APPS and end > start:
            if end - start > MAX_SESSION * 1000:
                too_long += 1
            else:
                sessions.append((start, end, APPS[current]))

    for ms, bundle, opened in events:
        if opened:
            if bundle == current:
                continue
            if current is not None:
                finish(ms)  # no close was recorded: it ended when the next app opened
            current, start = bundle, ms
        elif bundle == current:
            finish(ms)
            current = None
    # An app still open at the end is left out; a later run sends it once it closes.
    return sessions, too_long


# --- Server -----------------------------------------------------------------


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect, so the key can't be forwarded to another host."""

    def redirect_request(self, *args, **kwargs):
        return None


def read_key():
    found = subprocess.run(
        ["/usr/bin/security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"],
        capture_output=True,
        text=True,
    )
    return found.stdout.strip() if found.returncode == 0 else ""


def call(key, body=None):
    request = urllib.request.Request(
        URL,
        data=None if body is None else json.dumps(body).encode(),
        headers={
            "Authorization": "Bearer " + key,
            "Content-Type": "application/json",
            "User-Agent": "aucosto-screen-time-sync/1",
        },
    )
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=30) as reply:
            return json.loads(reply.read() or b"{}")
    except urllib.error.HTTPError as err:
        raise SyncError("Aucosto answered HTTP %d" % err.code)
    except (urllib.error.URLError, OSError, ValueError) as err:
        raise SyncError("Could not reach Aucosto: %s" % getattr(err, "reason", err))


def batches(sessions, start, through):
    """Split into posts whose from/through windows follow on without overlapping."""
    while len(sessions) > MAX_PER_POST:
        chunk, sessions = sessions[:MAX_PER_POST], sessions[MAX_PER_POST:]
        yield start, chunk[-1][1], chunk
        start = chunk[-1][1]
    yield start, through, sessions


# --- Main -------------------------------------------------------------------


def run(dry_run):
    key = read_key()
    if not key and not dry_run:
        raise SyncError(
            "No key in the Keychain. In Terminal, run: "
            'security add-generic-password -a "$USER" -s %s -w' % KEYCHAIN_SERVICE
        )
    events = read_events()
    through = events[-1][0]
    last = call(key).get("lastThrough") if key else None
    if last:
        start = parse_iso(last)
    else:
        # Never claim days from before the Mac has any iPhone records.
        now = int(dt.datetime.now().timestamp() * 1000)
        start = max(now - FIRST_RUN_DAYS * 86400 * 1000, events[0][0])

    sessions, too_long = build_sessions(events)
    sessions = [s for s in sessions if s[1] > start]
    counts = collections.Counter(app for _, _, app in sessions)

    if dry_run:
        print("DRY RUN, nothing sent")
        if not key:
            print("no key in the Keychain yet, so this assumes a first run")
        print("from    ", iso(start))
        print("through ", iso(through))
        print("sessions", len(sessions), {a: counts[a] for a in APPS.values()})
        print("dropped for being over 6 hours (all time):", too_long)
        print("posts   ", len(list(batches(sessions, start, through))) if through > start else 0)
        print("newest 5:")
        for s, e, app in sessions[-5:]:
            local = [dt.datetime.fromtimestamp(x / 1000).strftime("%m-%d %H:%M:%S") for x in (s, e)]
            print("  %-10s %s to %s" % (app, local[0], local[1]))
        return

    if through <= start:
        log("Nothing new from the iPhone")
        return
    for frm, to, chunk in batches(sessions, start, through):
        call(
            key,
            {
                "from": iso(frm),
                "through": iso(to),
                "apps": list(APPS.values()),
                "sessions": [{"app": a, "start": iso(s), "end": iso(e)} for s, e, a in chunk],
            },
        )
        log("Sent %d sessions, through %s" % (len(chunk), iso(to)))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="show what would be sent")
    args = parser.parse_args()
    try:
        run(args.dry_run)
    except SyncError as err:
        if args.dry_run:
            print("Error:", err)
        else:
            log("Error: %s" % err)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
