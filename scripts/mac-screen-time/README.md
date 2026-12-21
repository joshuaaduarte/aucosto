# Mac Screen Time sync

Sends the iPhone's real app sessions (synced to the Mac by Screen Time → Share
Across Devices) to `POST /api/phone/screen-time`. Background and server side:
`docs/phone-app-use.md` → "Screen Time from the Mac".

Install (on the Mac):

1. Copy `screen-time-sync.py` and the plist to `~/Library/Application Support/Aucosto/`;
   replace `__HOME__` in the plist with your home folder.
2. Store the assistant key: `security add-generic-password -a "$USER" -s aucosto-screen-time -w`.
3. Full Disk Access for the Python the plist runs
   (`/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework/Versions/3.9/Resources/Python.app`).
4. `python3 screen-time-sync.py --dry-run` to check, then
   `cp com.aucosto.screen-time-sync.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.aucosto.screen-time-sync.plist`.

`IPHONE_PEER` is the iPhone's folder under `App.InFocus/remote/`; a new phone
means a new peer id. The log keeps counts only.

## What it sends (updated 2026-12-21)

Besides the watched iPhone apps, the job now sends two more things, each
resuming from its own mark (`devices` in the GET answer):

- **When the iPhone had any app in front**, as start + end with no app names.
  Aucosto uses the long quiet stretch overnight as a sleep estimate on nights
  Apple Health sent none.
- **Which app was in front on this Mac** (`App.InFocus/local`), as a short app
  name + start + end. No window titles, no web addresses. Aucosto shows it as
  "On the Mac" on the Time page's day strip, where one tap logs it.

To update an installed copy, replace
`~/Library/Application Support/Aucosto/screen-time-sync.py` with this folder's
file. `--dry-run` prints what would be sent, including the Mac's top apps.
The first run sends up to 35 days of each.
