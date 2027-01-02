# Assistant Actions API

The assistant actions layer lets an external AI agent (e.g. OpenClaw) read context and safely write back to the app through a structured, audited HTTP surface.

---

## 1. Overview

Design principles:
- **Preview before execute.** Every write is a two-step flow: preview (validates, returns human-readable summary, records audit) → execute (runs the mutation).
- **Risk levels gate confirmation.** Low-risk actions execute immediately; medium-risk require `confirmed: true`; high-risk are rejected outright.
- **All writes are audited.** Every preview and execute call writes a row to `assistant_action_audits` so Josh can review what the agent has done.
- **No finance writes, no deletes, no bulk ops.** The action surface is intentionally narrow.

---

## 2. Authentication

All endpoints accept **either** of:

1. A valid session cookie — the same session used by the web app. `auth()` is
   verified on every request; `401 Unauthorized` is returned if absent.
2. A bearer token: `Authorization: Bearer $ASSISTANT_API_SECRET`, where the
   secret is configured via the `ASSISTANT_API_SECRET` env var. The token
   resolves to the owner user (single-user app). Constant-time comparison,
   mirroring `/api/location/ingest`. If the env var is unset, bearer auth is
   unavailable and session-cookie access keeps working unchanged.

Security note: the bearer key is **owner-equivalent**. Like a logged-in
session, it bypasses viewer context — demo mode and the finance visibility gate
are not enforced on assistant routes. Treat the
secret like a password (server env only, never logged or committed). See
`docs/agent-api.md` for deploy, rotation, and MCP client setup.

---

## 3. Endpoint Reference

### `GET /api/assistant/snapshot`
Full context read — facts, signals, briefing, and user metadata. No write.

**Response shape:**
```json
{
  "facts": { "today": { ... }, "yesterday": { ... }, "week": { ... } },
  "signals": { "hasRunningTimer": true, "possiblyStaleTimer": false, ... },
  "briefing": { "currentState": "open_morning_timer_commute", "topSignals": [...], ... },
  "user": { "timezone": "America/Los_Angeles" },
  "generatedAt": "2024-06-24T16:30:00.000Z"
}
```

`facts.today.calendar.items[].done` is true when the block was marked done
**or** has at least one finished time entry linked to it
(`calendarEventId`); `workedMinutes` is that linked time. Blocks close
themselves this way without their `status` changing, so a task block's task
is never completed for you.

---

### `GET /api/assistant/capabilities`
Returns the full action registry with risk levels and descriptions.

**Response shape:**
```json
{
  "actions": [
    { "action": "stop_timer", "risk": "medium", "confirmationRequired": true, "supported": true, "description": "..." },
    ...
  ]
}
```

---

### `POST /api/assistant/actions/preview`
Validate and preview an action. **No mutation.** Records a `previewed` audit row.

**Request body:**
```json
{
  "action": "stop_timer",
  "input": { "endedAtLocal": "2024-06-24T09:15:00" },
  "source": { "actor": "openclaw", "channel": "chat", "conversationId": "abc123" }
}
```

**Success response (200):**
```json
{
  "ok": true,
  "action": "stop_timer",
  "risk": "medium",
  "requiresConfirmation": true,
  "previewText": "Stop timer: Commute\nStarted: 8:55 AM · Running for 5h 20m\nProposed end: 9:15 AM\nFinal duration: 20m",
  "normalizedInput": { "entryId": "abc", "endedAtIso": "2024-06-24T17:15:00.000Z", "note": null },
  "warnings": [],
  "auditId": "uuid"
}
```

**Error response (400):**
```json
{
  "ok": false,
  "error": "No timer is currently running",
  "auditId": "uuid"
}
```

**Ambiguity error (400):**
```json
{
  "ok": false,
  "error": "Ambiguous habit match for \"Read\" — pass the exact name: \"Read\", \"Read Bible\".",
  "candidates": [
    { "id": "h1", "name": "Read", "bucket": "reading" },
    { "id": "h2", "name": "Read Bible", "bucket": "spiritual" }
  ],
  "auditId": "uuid"
}
```

**Validation notes:**

- Every schema violation is reported, not just the first — e.g.
  `date: date must be YYYY-MM-DD (e.g. 2026-10-16); startTime: startTime must be HH:MM from 00:00 to 23:59`.
- Calendar `date`/`startTime`/`endTime` are validated strictly: impossible
  times (`24:00`) and impossible dates (`2026-02-30`) are rejected instead of
  rolling over into a different day.
- "Not found" errors name where valid ids come from, e.g.
  `Task "abc" not found — list tasks via GET /api/assistant/tasks to get a valid task id`.
- Execute always re-runs the full preview validation first; if the preview
  fails, nothing is mutated.

---

### `POST /api/assistant/actions/execute`
Execute an action. Runs the mutation, records an `executed` or `rejected` audit row.

**Request body:**
```json
{
  "action": "stop_timer",
  "input": { "endedAtLocal": "2024-06-24T09:15:00" },
  "confirmed": true,
  "source": { "actor": "openclaw" }
}
```

`confirmed: true` is required for medium-risk actions. High-risk actions always return an error.

**Success response (200):**
```json
{
  "ok": true,
  "action": "stop_timer",
  "summary": "Stopped running timer",
  "recordId": null,
  "recordType": "TimeEntry",
  "auditId": "uuid"
}
```

---

### `GET /api/assistant/actions/history`
Returns recent audit rows for the authenticated user.

**Query params:** `?limit=20` (max 100)

**Response shape:**
```json
{
  "audits": [
    {
      "id": "uuid",
      "action": "stop_timer",
      "status": "executed",
      "riskLevel": "medium",
      "confirmed": true,
      "actor": "openclaw",
      "previewText": "Stop timer: Commute\n...",
      "createdAt": "2024-06-24T16:15:00.000Z"
    }
  ],
  "count": 1
}
```

---

### `GET /api/assistant/tasks`
List tasks/do items with IDs. The snapshot only shows today's open tasks;
use this when you need IDs (e.g. `complete_task` and `update_task` require
`taskId`) or the full backlog.

**Query params:** `?includeDone=false` `?limit=100` (max 200)

**Response shape:**
```json
{
  "items": [
    {
      "id": "task_abc",
      "title": "Write the report",
      "lane": "next",
      "status": "open",
      "bucket": "today",
      "projectId": "p1",
      "projectName": "Aucosto",
      "habitId": null,
      "habitTitle": null,
      "estimatedMinutes": 30,
      "actualMinutes": null,
      "notes": "draft first",
      "completedAt": null,
      "createdAt": "2024-06-23T10:00:00.000Z",
      "updatedAt": "2024-06-24T10:00:00.000Z",
      "startOn": null,
      "dueOn": "2024-06-28",
      "repeat": null,
      "effectiveLane": "next"
    }
  ],
  "count": 1
}
```

`startOn` / `dueOn` are local days (`YYYY-MM-DD`), `repeat` is plain words
(`"every week"`, `"every 3 days"`, `"every saturday"`). `effectiveLane` is
where the task shows today: a future `startOn` makes it `upcoming` (hidden
until that day), a `startOn` that has come or a `dueOn` within 2 days (or
missed) makes it `today`, otherwise it is the stored `lane`. The snapshot's
`today.tasks.open` rows carry the same four fields plus `id`. Dates live in
the event log (`do.dates_set`), not on the task row.

### `GET /api/assistant/habits`
List habits with IDs, streaks, and today's completion state.

**Query params:** `?includeArchived=false`

**Response shape:**
```json
{
  "items": [
    {
      "id": "h1",
      "title": "Read",
      "bucket": "evening",
      "currentStreak": 5,
      "longestStreak": 12,
      "completedToday": true,
      "dueToday": true,
      "needsSaveToday": false,
      "targetLabel": "daily",
      "dayPartLabel": "Evening"
    }
  ],
  "count": 1
}
```

### `GET /api/assistant/projects`
List projects with IDs, status, open task counts, and next actions.

**Response shape:**
```json
{
  "items": [
    {
      "id": "p1",
      "name": "Aucosto",
      "status": "active",
      "openTaskCount": 3,
      "doneTaskCount": 7,
      "nextAction": "Ship the API",
      "lastWorkedAt": "2024-06-24T08:00:00.000Z",
      "daysUntilTarget": 10,
      "timeline": [{ "name": "Order parts", "start": "2024-07-01", "end": "2024-07-14" }]
    }
  ],
  "count": 1
}
```

### `GET /api/assistant/calendar`
List calendar blocks in a date range (max 90 days).

**Query params:** `?from=<ISO datetime with offset>` `?to=<ISO datetime with offset>`.
Defaults: `from` = now, `to` = from + 7 days.

**Response shape:**
```json
{
  "items": [
    {
      "id": "c1",
      "title": "Deep work",
      "kind": "block",
      "status": "confirmed",
      "startsAt": "2024-06-25T16:00:00.000Z",
      "endsAt": "2024-06-25T18:00:00.000Z",
      "allDay": false,
      "location": "Home office",
      "notes": null,
      "sourceTool": "do",
      "done": true,
      "workedMinutes": 42
    }
  ],
  "count": 1
}
```

---

### `GET /api/assistant/people-time`
Per-person time totals for a date range (max 90 days) — "who am I spending time
with?" Minutes are attributed in full to every linked person (a 60-minute
dinner with two people counts 60 minutes each).

**Query params:** `?from=<ISO datetime with offset>` `?to=<ISO datetime with offset>`.
Defaults: `to` = now, `from` = to − 7 days.

**Response shape:**
```json
{
  "items": [
    {
      "personId": "p1",
      "displayName": "Ana",
      "totalMinutes": 150,
      "entryCount": 2,
      "byCategory": [
        { "category": "eating", "minutes": 90 },
        { "category": "social", "minutes": 60 }
      ]
    }
  ],
  "count": 1
}
```

---

### `GET /api/assistant/people`, `GET /api/assistant/person`, `GET /api/assistant/gifts`

Read-only Rolodex lookups (MCP: `assistant_list_people`, `assistant_get_person`,
`assistant_list_gifts`).

- `people?q=&relationship=&limit=`: everyone with relationship, organization,
  birthday (`MM-DD`) and `daysUntilBirthday`, last contact (latest
  interaction, linked time entry or @mention), keep-in-touch cadence and
  overdue days, plus `learnedRhythmDays` (usual days between contacts, from
  3+ contact days in the last year) and `learnedNudgeDue` (no cadence set, it
  has been at least max(2 x the usual gap, 14) days, not snoozed).
- `person?id=` or `person?name=<exact display name>`: one profile with notes,
  preferences, sensitivities, gift ideas, gift-list entries, open follow-ups,
  the 20 latest interactions (`automatic: true` on rows the app added from a
  finished time entry, task or block), recent time together and relations. 404 with
  `candidates` when the name is ambiguous or unknown.
- `gifts`: gift lists per occasion with budget, planned and bought totals
  (cents) and each gift's `giftId` (for `update_gift`).

### `GET /api/assistant/reflections`
Daily mood/reflection series for a date range (max 90 days) — the data behind
mood/energy trend views and correlations like "do table-tennis days score
higher?" One row per day **that has a reflection record**; days without a
reflection are omitted (not returned as nulls).

**Query params:** `?from=<YYYY-MM-DD>` `?to=<YYYY-MM-DD>`.
Defaults: `to` = today, `from` = to − 30 days.

**Response shape:**
```json
{
  "items": [
    { "date": "2026-10-10", "mood": 4, "note": "Went well: Shipped the PR\nTired by evening" },
    { "date": "2026-10-12", "mood": 5, "note": null }
  ],
  "count": 2
}
```

The `note` combines the reflection's prose fields (`wentWell`, `carryForward`,
`freeNotes`) into a single string, or is `null` when all are empty.

---

### `POST /api/assistant/mcp`
Minimal MCP server (stateless Streamable HTTP, JSON-RPC 2.0 over POST; no
SSE). Same auth as above. Twelve tools: `assistant_snapshot`,
`assistant_capabilities`, `assistant_preview_action`,
`assistant_execute_action`, `assistant_list_tasks`, `assistant_list_habits`,
`assistant_list_projects`, `assistant_list_calendar`,
`assistant_list_people_time`, `assistant_list_planned_vs_actual`,
`assistant_list_reflections`, `assistant_action_history`.

Tool input contracts reuse the executor's zod schemas; preview/execute go
through the same risk gating and audit trail as the REST routes. See
`docs/agent-api.md` for client configuration.

---

## 4. Risk Levels and Confirmation Rules

| Risk | `confirmationRequired` | Behavior |
|------|----------------------|----------|
| `low` | `false` | Executes immediately without `confirmed` |
| `medium` | `true` | Requires `confirmed: true` in execute body |
| `high` | `true` | Always rejected — cannot execute via API |

Current risk assignments:
- `low`: `add_gift_idea`, `add_person_followup`, `add_project_blocker`, `add_project_milestone`, `add_project_question`, `add_reflection`, `add_rolodex_interaction`, `create_habit`, `create_project`, `create_rolodex_person`, `create_task`, `log_habit`, `set_project_next_action`, `tidy_tasks`, `set_season`, `set_project_links`, `set_project_timeline`, `set_project_work`, `set_job_switch`, `log_project_talk`, `save_place`, `save_trip`, `add_pick`, `answer_stop`, `add_home_list_items`, `log_wake_time`, `log_sleep`, `log_meal`, `log_drink`, `log_weight`, `lock_day_plan`, `join_activity_names`, `start_challenge`, `set_goals`, `set_low_day`, `suggest_purchase`, `suggest_purchases`
- `medium`: `archive_habit`, `update_habit`, `merge_habits`, `complete_task`, `create_calendar_block`, `delete_calendar_event`, `draft_day_from_template`, `plan_days`, `fit_tasks_into_day`, `shift_rest_of_day`, `delete_project`, `delete_time_entry`, `edit_time_entry`, `link_time_to_project`, `log_time_entries`, `log_time_entry`, `start_timer`, `stop_timer`, `swap_timer`, `update_calendar_event`, `update_project`, `update_project_plan`, `update_rolodex_person`, `update_task`
- `high`: `finance_write` (also `supported: false`)

---

## 5. Request/Response Examples

### Create task (low risk, no confirmation needed)
```
POST /api/assistant/actions/execute
{
  "action": "create_task",
  "input": {
    "title": "Spend 30 minutes on Aucosto actions",
    "projectName": "Aucosto",
    "bucket": "today"
  },
  "source": { "actor": "openclaw" }
}
```

Preview text:
```
Create task: Spend 30 minutes on Aucosto actions
Project: Aucosto
Lane: today
```

### Task dates (create_task / update_task)
Both take optional `startOn` and `dueOn` (local `YYYY-MM-DD`) and `repeat`
(`"every day"`, `"every week"`, `"every 2 weeks"`, `"every month"`,
`"every 3 days"`, `"every saturday"`; `daily`/`weekly`/`monthly` work too).
On `update_task`, `null` or `""` clears a field and an omitted field is left
alone. Titles are never parsed for agents: pass the dates explicitly.
```
{ "action": "create_task",
  "input": { "title": "Buy Texas gifts", "bucket": "next", "dueOn": "2026-12-19" } }
{ "action": "update_task", "confirmed": true,
  "input": { "taskId": "task_abc", "startOn": "2026-12-12", "repeat": "every week" } }
```
When a task with a `repeat` is completed (by any path), a fresh copy (same
title, project, habit, bucket, lane, estimate, notes) is filed with `startOn`
set to the next date, counted from the day it was done. Reopening the
original takes the copy back if nobody has touched it.

### Tidy tasks (low risk, no confirmation needed)
`tidy_tasks` runs the daily stale-task sink now (it also runs once a day from
the morning nudge cron): ready tasks untouched for 30+ days move Next → Later,
90+ days Later → Someday. Dated, repeating, habit-linked, scheduled / in
progress / waiting tasks and tasks of Now-board projects are skipped. Nothing
is deleted or completed; the hub and the Do page show "N old tasks moved to
Later." with Undo for a week. `{"preview": true}` lists the moves without
making them. The response's `details.moves` is `[{id, title, from, to}]`.
```
{ "action": "tidy_tasks", "input": { "preview": true } }
```

### Create project (low risk, no confirmation needed)
```
POST /api/assistant/actions/execute
{
  "action": "create_project",
  "input": {
    "name": "Split-Flap Display",
    "intent": "Build a working split-flap display for the office",
    "timeBudgetMinutes": 180
  },
  "source": { "actor": "openclaw" }
}
```

`status` must be one of `exploring`, `active`, `final_push`, `paused`, `done`;
`energyType` must be one of `deep`, `light`, `creative`, `admin`. Unknown
values are rejected (never silently normalized).

### Delete project (medium risk — preview shows the blast radius)
The preview lists exactly what deletion destroys: project tasks (always
permanently deleted with the project), to-do items (deleted only with
`deleteTasks: true`, otherwise kept but unlinked), and time entries (always
kept but unlinked).

### Create habit (low risk, no confirmation needed)
```
POST /api/assistant/actions/execute
{
  "action": "create_habit",
  "input": {
    "title": "Weigh-in",
    "cadence": "daily",
    "dayPart": "morning"
  },
  "source": { "actor": "openclaw" }
}
```

### Update calendar event (medium risk — preview first, then confirm)
```
POST /api/assistant/actions/preview
{
  "action": "update_calendar_event",
  "input": { "eventId": "<id-from-calendar>", "startTime": "16:00", "endTime": "17:00" },
  "source": { "actor": "openclaw" }
}
```
Then execute with `"confirmed": true`. Partial time input keeps the
event's original date; only changed fields are patched.

### Log habit (low risk)
```
POST /api/assistant/actions/execute
{
  "action": "log_habit",
  "input": { "habitName": "Meditate", "value": 1 },
  "source": { "actor": "openclaw" }
}
```

### Archive or merge habits (medium risk — preview, then confirm)
```
{ "action": "archive_habit", "input": { "habitName": "Floss" } }
{ "action": "archive_habit", "input": { "habitName": "Floss", "reopen": true } }
{ "action": "update_habit", "input": { "habitName": "10,000 steps", "title": "7,000 steps", "target": 7000 } }
{ "action": "merge_habits", "input": { "fromHabitName": "Read", "intoHabitName": "📖 Read" } }
```

- Habits are named exactly (same rules as `log_habit`), or by id with
  `habitId` / `fromHabitId` / `intoHabitId` from `GET /api/assistant/habits`.
- `archive_habit` keeps the history and hides the habit; `reopen: true` brings
  an archived one back (it looks only among archived habits).
- `update_habit` renames a habit or changes its target. The history stays, and
  past days are read against the new target.
- `merge_habits` moves every check-in, linked task and timed entry from the
  `from` habit to the `into` habit, then archives the `from` habit (never
  deletes it). The moved ids are kept on the `habit.merged` event, so the
  hub's Undo puts each row back and reopens the habit. The preview warns when
  the two habits count differently (e.g. checks vs minutes).

### Home lists, wake time, sleep, past-day habits (low risk)

```json
{ "action": "add_home_list_items", "input": { "items": "coffee, oat milk", "listName": "Shopping" } }
{ "action": "log_wake_time", "input": { "wakeTime": "06:40" } }
{ "action": "lock_day_plan", "input": { "date": "2026-12-03" } }
{ "action": "draft_day_from_template", "input": { "date": "2026-12-04" } }
{ "action": "log_sleep", "input": { "bedDate": "2026-11-29", "bedTime": "22:30", "wakeDate": "2026-11-30", "wakeTime": "06:15" } }
{ "action": "log_habit", "input": { "habitName": "Run", "date": "2026-11-29" } }
```

- `draft_day_from_template` (medium risk, needs `confirmed: true`) adds the
  usual day as tentative blocks: every block planned on at least 4 of the last
  6 matching days (workday or weekend), at its usual start, sized by learned
  durations (a block starts when the one before it usually ends). Blocks
  already on that day are skipped, so it's safe to run twice. Preview lists
  the blocks; with too little history it returns a "still learning" error.
  Undo from the hub removes the drafted blocks (any with tracked time linked
  to them stay).
- `add_home_list_items` writes to the household's shared lists. `listName` is
  optional when there is exactly one list; a wrong name returns the valid names.
- `log_habit.date` logs for a past local day (never the future). Omit for today.
- All times are app-local, 24-hour.

### Plan whole days (medium risk)

```json
{ "action": "plan_days", "input": { "preview": true } }
{ "action": "plan_days", "input": { "date": "2027-01-11", "days": 7 } }
```

Aucosto plans the day itself, by rules and with no AI call. **Use this instead
of working out a plan and writing `create_calendar_block` calls**: one call
covers up to 7 days. Then change only what the person asked for.

- **What goes on a day**, in order: the blocks planned on the last same weekday
  (else the usual workday or weekend day), what's due by the day after, goals
  still short of their weekly hours after everything planned that week (30 to
  90 min, at most two), then at most two other Today tasks.
- **What it keeps to:** 8 blocks, nothing on top of what's there, room for
  drives, 15 min after work, personal things outside weekday 8:00 to 18:30,
  nothing after winding down.
- **Left alone:** days with 3 or more blocks already, trips, days off, low days.
- Blocks are tentative. Preview's `normalizedInput.plan` (and execute's
  `details.plan`) has each block with `why`, plus `notAdded` and `notes`.
- **Undo** from the hub takes back every day the call added.

### Fit Today tasks into open time (medium risk)

```json
{ "action": "fit_tasks_into_day", "input": {} }
{ "action": "fit_tasks_into_day", "input": { "date": "2026-12-10", "taskIds": ["t1", "t2"], "preview": true } }
```

Gives Today-lane tasks that have no block that day (open, not done or
waiting) a slot in the day's open time. With `taskIds`, those tasks in that
order instead (done/waiting/already-planned ones are skipped with a warning).

- **Window:** today starts at now rounded up to the next 5 minutes (never
  before 6:00); a future date starts at its first open time after 8:00; the
  day ends at 20:30. Past dates are refused.
- **Length:** the task's `estimatedMinutes`, else its learned usual length
  (same title key as `/api/assistant/durations`), else 30 min; clamped 10–120.
- **Placement:** first fit, in order, into gaps between busy time (calendar
  blocks except cancelled/all-day, plus tracked and running time), 5 minutes
  after anything busy. Never moves existing blocks, never overlaps, at most 6.
- **Writes:** each placed task becomes a block with `sourceTool: "do"` and
  `sourceRefId` = the task id (same as scheduling a task by hand, so the task
  is marked `scheduled` and completing the block syncs back). One
  `calendar.tasks_fitted` event records the batch.
- **Preview** (`/actions/preview`, or `preview: true` on execute) shows the
  proposed times and writes nothing. Preview's `normalizedInput.blocks` and
  `normalizedInput.unplaced` (with `reason`: `no_room`, `day_over`, `limit`)
  carry the details. Execute re-plans against the day as it is then.
- **Result:** execute returns `recordId` (the batch id), `recordType:
  "TaskFit"` and `details: { placed: [{ eventId, taskId, title, startsAt,
  endsAt }], unplaced: [...] }`.
- **Undo:** the hub's "Added for you today" row removes the batch's blocks
  and puts each task's status back (blocks with tracked time stay).

### What to do right now

```http
GET /api/assistant/right-now
```

Up to 5 open tasks that fit this moment, best first, each with its `area`
(work / home / dash / personal) and `why`. Worked out by rules
(`src/lib/task-moment.ts`) from the place the phone last arrived at, the hour,
the weather, the block on now, the time left before the next one and deadlines.
`moment` says what it was based on, `waiting` counts the Today and Next tasks
set aside and why, `busy` means the plan has something else on, `windDown`
means it's late. Suggest from this list instead of picking from
`GET /api/assistant/tasks`; those rows carry `area` too. `area` on
`update_task` moves one task (`null` goes back to the rules), and
`set_project_work` with `area` moves a whole project.

### The live day: forecast and "shift the rest" (medium risk)

```http
GET /api/assistant/live-day
```
```json
{ "action": "shift_rest_of_day", "input": { "preview": true } }
{ "action": "shift_rest_of_day", "input": {} }
```

One day has three layers: the plan as written (frozen once the day locks),
what was tracked, and a live forecast of the rest of today. The read returns
the forecast (also the `assistant_get_live_day` MCP tool): `behindMinutes`,
the `line` the owner sees on Today, what is `running` and its `expectedEnd`,
`nextFixed`, `atRisk`, the `changes` a shift would make, and every block with
planned and forecast times, `fixed`, `state` and `change`.

- Evidence only. The day is behind only when tracked time says so: a timer
  running past its block (usual length once learned, else planned length), or
  time tracked over a block's window. With nothing tracked the plan is assumed
  to be happening, and a past block with nothing on it is `unknown`, not missed.
- Fixed blocks never move: linked-calendar events, anything with another
  person, mass, dinner, bedtime, or whatever the owner pinned on Today.
  Flexible blocks only move later.
- Short of time before a fixed block, the least important block gives (admin
  and errands, then wrap-up, then reading/stretching; Dash and Ana are never
  shortened, nor is travel): shortened to no less than a third, else moved past
  the fixed block into whatever room is left,
  and past 21:00 it keeps its place in today's plan and gets a tentative copy
  at the same time tomorrow.
- `shift_rest_of_day` works the forecast out again at execute time, locks the
  day first (originals are kept for planned vs actual), and records one
  `calendar.day_shifted` event; Undo is on the hub. The owner sees the same
  proposal as "Shift the rest" on Today and nothing moves without that tap or
  this action.
- Standing rule for day-log threads: never move a block that has started or
  passed. Blocks still ahead may move, through this action.

### One name per activity (low risk)

```json
{ "action": "join_activity_names", "input": { "from": "Drive to Lucid", "into": "Commute to Lucid" } }
{ "action": "join_activity_names", "input": { "from": "Drive to Lucid", "undo": true } }
```

Learned durations group sessions by name, so one activity under five names
never reaches the 5-session minimum. A join makes two names share one history
(past sessions included) without renaming anything. `GET
/api/assistant/durations` lists each activity's `aliases` and
`sameNameOffers` (pairs that look alike). When filing a block or an entry,
use the existing label.

### Suggest a purchase (low risk; logs nothing)

```json
{ "action": "suggest_purchase", "input": { "amount": 42.10, "description": "Costco", "category": "Groceries", "date": "2026-11-30" } }
```

Agents still cannot write money. This records a **suggestion** (one event, no
transaction) that shows in Money → "Needs you" with **Log it** / **Dismiss**.
Balances, budgets and pace are untouched until a person approves; approving
creates the entry exactly like a typed purchase (shop rules apply, credited to
whoever approved). `category` and `date` are optional; future dates are refused.
Unanswered suggestions drop off after 30 days. `finance_write` stays unsupported.

### Statement drop: suggest many purchases (low risk; logs nothing)

```json
{ "action": "suggest_purchases", "input": { "source": "Chase statement, November", "purchases": [
  { "amount": 42.10, "description": "Costco", "date": "2026-11-12", "category": "Groceries" },
  { "amount": 6.75, "description": "Blue Bottle", "date": "2026-11-13" }
] } }
```

For a card or bank statement the owner hands to an agent. Up to 60 rows per
call; every row needs a `date`. Rows are compared with money already in the
app first: a logged purchase with the same amount within 3 days absorbs one
row ("already logged"), and an open suggestion with the same amount and day
absorbs one ("already waiting"), so sending the same statement twice adds
nothing. The preview says how many rows are new. Only the new rows become
suggestions. With four or more waiting, Money → Needs you folds them into one
row with **Log all** and **Review** (one by one). Send purchases only, not
payments, refunds or transfers.

### Undo from the hub

Everything an agent executes today shows on the hub under "Added for you
today". Rows for `create_task`, `create_calendar_block`, `log_time_entry`,
`log_habit` and `add_home_list_items` carry a one-tap Undo that removes what
was created (`archive_habit` and `merge_habits` rows also carry one, which
puts the habit back; `fit_tasks_into_day` and `draft_day_from_template`
rows remove the blocks they added, keeping any with tracked time;
`shift_rest_of_day` rows put moved blocks back) and sets the
audit row's status to `undone`. Set `source.actor`
(e.g. `"claude"`) so the row says who filed it.

### Stop timer (medium risk — preview first, then confirm)
```
POST /api/assistant/actions/preview
{
  "action": "stop_timer",
  "input": { "endedAtLocal": "2024-06-24T09:15:00" },
  "source": { "actor": "openclaw" }
}
```

Preview text:
```
Stop timer: Commute
Started: 8:55 AM · Running for 5h 20m
Proposed end: 9:15 AM
Final duration: 20m
```

The optional `entryId` must match the currently running timer's id — a
mismatch fails the preview (`entryId "x" does not match the running timer
"Commute" (id "abc") — …`) instead of stopping the wrong timer. Omit it to
stop whatever is running.

Then execute:
```
POST /api/assistant/actions/execute
{
  "action": "stop_timer",
  "input": { "endedAtLocal": "2024-06-24T09:15:00" },
  "confirmed": true,
  "source": { "actor": "openclaw" }
}
```

### Swap timer (medium risk — preview first, then confirm)

Atomically stops the currently running timer and starts a new one in a
single action, replacing the stop → find → edit → start dance. The optional
`note` is saved onto the stopped entry (e.g. what was accomplished);
`categoryName`, `habitName`, and `personNames` apply to the *new* timer.
If no timer is running, it just starts the new one and the note is ignored.
```
POST /api/assistant/actions/preview
{
  "action": "swap_timer",
  "input": {
    "title": "Deep work",
    "note": "Finished the repair dashboard",
    "categoryName": "work",
    "personNames": ["Ana"]
  },
  "source": { "actor": "openclaw" }
}
```

Preview text:
```
Stop "Commute" (running 42m) and start "Deep work" [work] · with Ana
Note saved on stopped entry: "Finished the repair dashboard"
```

Then execute with `"confirmed": true` as usual.

### Edit time entry (medium risk)
```
POST /api/assistant/actions/preview
{
  "action": "edit_time_entry",
  "input": {
    "entryId": "abc123",
    "startedAt": "2024-06-24T08:55:00.000Z",
    "endedAt": "2024-06-24T09:15:00.000Z"
  }
}
```

Preview text:
```
Edit time entry: Commute
Before: 8:55 AM–5:52 PM · 8h 56m
After: 8:55 AM–9:15 AM · 20m
```

The entry is looked up by id directly (any age — not limited to recent entries). The preview rejects an `endedAt` at or before `startedAt` and windows over 24 hours; passing no changes at all is an error, not a silent no-op.

### Delete time entry (medium risk)
```
POST /api/assistant/actions/preview
{
  "action": "delete_time_entry",
  "input": { "entryId": "abc123" }
}
```

Preview text:
```
Delete time entry: Commute
2024-06-24 8:55 AM–9:15 AM · 20m
Category: commute
Linked people (links removed): Ana
```

- Deletes exactly one **completed** time entry by id.
- Entry not found → clean error, no-op.
- A currently **running** timer is refused with an error telling the caller to
  `stop_timer` first (this also gates `execute`, which re-validates via preview).
- `TimeEntryPerson` links for the deleted entry are cleared first, so no
  orphaned people-links remain.

### Batch log time entries (medium risk)
```
POST /api/assistant/actions/preview
{
  "action": "log_time_entries",
  "input": {
    "entries": [
      { "title": "Morning run", "startedAt": "2024-06-24T13:30:00.000Z", "endedAt": "2024-06-24T14:15:00.000Z", "categoryName": "run" },
      { "title": "Deep work", "startedAt": "2024-06-24T16:00:00.000Z", "endedAt": "2024-06-24T18:30:00.000Z", "personNames": ["Ana"] }
    ]
  }
}
```

Each entry accepts the same fields as `log_time_entry` (`title`,
`startedAt`, `endedAt`, `categoryName`, `notes`, `personNames`,
`calendarEventId` / `calendarTitle`). 1–50 entries per call; an empty array
is rejected, and batches over 50 must be split into multiple calls.

**All-or-nothing validation:** every entry is validated before any are
written — one bad entry rejects the whole batch, with per-entry errors
carrying the index and title (`entries[1] "Deep work": End time must be
after start time.`). People/calendar resolution is the same warn-and-skip
as `log_time_entry`, with warnings prefixed by the entry index (`[1] ...`)
so the confirmer sees exactly which entry each warning belongs to.

Preview text:
```
Log 2 time entries (3h 15m total)
[0] "Morning run" · 6:30 AM–7:15 AM · 45m · run
[1] "Deep work" · 9:00 AM–11:30 AM · 2h 30m · with Ana
```

Execute writes the entries in order and returns per-entry results (`entries`
on the execute result: `{ index, title, recordId }` per entry, with `error`
set instead of `recordId` for any write that failed mid-batch — nothing is
silently dropped). Use `log_time_entries` instead of N `log_time_entry`
calls when backfilling a day.

### Linking people to time entries (medium risk)

`start_timer`, `swap_timer`, `log_time_entry`, `log_time_entries`, and `edit_time_entry` accept an
optional `personNames` array of Rolodex display names. Names resolve
exact-first, then single fuzzy match; unknown or ambiguous names produce a
warning and are skipped — the action never fails and never guesses.

- On `start_timer` / `swap_timer` / `log_time_entry`, resolved people are
  linked to the new entry (`swap_timer` links them to the newly started timer,
  not the stopped one).
- On `edit_time_entry`, `personNames` uses **replace semantics**: the provided
  list becomes the full linked set. Pass `[]` to clear links; omit the field
  to leave links untouched.
```
POST /api/assistant/actions/preview
{
  "action": "log_time_entry",
  "input": {
    "title": "Tennis",
    "startedAt": "2024-06-24T18:00:00.000Z",
    "endedAt": "2024-06-24T19:30:00.000Z",
    "personNames": ["Ana", "Cecil"]
  }
}
```

Preview text:
```
Log time entry "Tennis"
6:00 PM–7:30 PM · 1h 30m · with Ana, Cecil
```

Links live in the `TimeEntryPerson` join table (many-to-many: one entry can
involve several people). Query them via `GET /api/assistant/people-time` or
the `assistant_list_people_time` MCP tool.

### Counting time toward projects (medium risk)

A project's momentum, weekly hours and "last worked" read only time entries
with a project attached, so every time path links one:

- `start_timer`, `swap_timer`, `log_time_entry`, `log_time_entries` (per entry)
  and `edit_time_entry` accept `projectName` (exact name; a miss warns and
  saves without a project, never guesses).
- With no `projectName`, the time service infers one: the linked task's
  project, else a category that is exactly an open project's name
  (`categoryName: "Dash"` → the Dash project). Done/archived projects never
  pick up time by inference.
- `create_calendar_block` accepts `location` (put a saved place name there so the plan screen can check the drive) and `projectName`: the block becomes a project
  block (`sourceTool: "project"`, a home slot), and any entry linked to it —
  by `calendarEventId`, `calendarTitle`, or a "Did these happen?" confirm —
  counts toward that project.
- `link_time_to_project` (`projectName`/`projectId`, `categoryName`, optional
  `since` YYYY-MM-DD, default 90 days ago) backfills: every entry under that
  category with no project yet is linked. The preview shows the count and
  minutes; entries already on another project are left alone.
- `set_season` (`name`, `start`, `end` as YYYY-MM-DD, low risk) sets the
  projects season, the stretch the three Now projects are chosen for. The
  latest one wins; the board and hub show it, and the wrap-up screen
  (`/app/projects/season`) opens in its last three days.
- `log_project_talk` (`projectName`/`projectId`, `who`, optional `learned`, optional `perWeek` 0 to 10; low risk) logs an outside conversation for a project; `perWeek` sets the weekly goal and only when the person asks
- `set_project_timeline` (`projectName`/`projectId`, `stages`: up to 8 of `{ name, start, end }` as YYYY-MM-DD, both days included; low risk) sets the bars on Projects → Timeline. It replaces the whole list, so read the project's `timeline` from `GET /api/assistant/projects` first; `[]` clears it.
- `set_project_work` (`projectName`/`projectId`, `area` work / home / dash / personal, or the older `work` true/false; low risk) says which area its tasks belong to. One task is moved with `update_task` and `area`.
- `set_job_switch` (`to`, `lastDay`, `startDay` as YYYY-MM-DD, optional `from`, or `clear: true`; low risk; only from what the person said) dates a change of jobs. Nothing moves until `startDay`; from then the Work page, the employer cue for work tasks and "Work" on a block mean the new job. The latest wins; `clear` works only before `startDay`.
- `save_place` (`name`; for a new place `address` (looked up server-side) or `latitude`+`longitude`; optional `notes` (hours, mass times, schedules), `watch` (iPhone watches it, 18 max, default false for new), `radius` 100–400, `startsLabel`; same name updates, and an update never moves the pin unless you pass latitude+longitude (a changed address is stored as text only); low risk)
- `log_meal` (`text`; optional `date` + `time`, default now, up to 14 days back; `meal` breakfast / lunch / dinner / snack; `protein`, `vegOrFruit`, `ateOut`, read from the words when left out; `id` + `time` changes a meal already logged; never calories; undoable from Today; low risk)
- `log_drink` (`drink` water / coffee, optional `date` + `time`; one per glass or cup; undoable; low risk)
- `log_weight` (`pounds`, for today; low risk)
- `answer_stop` (`id` from `GET /api/assistant/stops`, `answer` confirm / skip / undo, optional `name`; only from what the person said; confirm with name Home marks the stop home and logs nothing; undo takes back a wrong answer and deletes its time entry; low risk)
  marks a project as work or not, saved as a `project.work_set` event (newest
  wins; set it back to undo). Work tasks are only suggested in working hours
  (weekdays 8 to 5:30) unless due today or overdue, on Today, the Do widget,
  Time, Calendar, Fit tasks, the pause screen, the app lock picks and the low
  day must-do. Without a mark, a task counts as work when it's bucketed
  "work", linked from the Work hub, in a Work hub project (linked or same
  name), names the employer (the Work hub workspace name) or Jira in its title,
  or has no project and says so in its notes (rules in `src/lib/work-tasks.ts`).
  Task rows from `GET /api/assistant/tasks` carry `isWork`.
- `set_project_links` (`projectName`/`projectId`, any of `github` owner/repo
  or URL, `linear` linear.app team or project URL, `vercel` team/project or
  URL, `slack` channel URL, `notion` page URL; low risk) links a project to its
  outside tools. Fields left out keep their link; `""` clears one. Saved as a
  `project.links_set` event. The project page shows one-tap buttons, and with
  `GITHUB_TOKEN` / `LINEAR_API_KEY` / `VERCEL_TOKEN` set in the environment,
  Today's For you list shows what waits on you (review requests, overdue or
  cycle Linear issues, a failed production deploy). Rules in
  `src/lib/project-tools.ts`, live reads in `src/lib/project-tools-api.ts`.

A project's next step (`nextAction` in lists and the snapshot) is its stored
step unless that names a Do List task already done; otherwise the first open
linked Do List task (Today → Next → Later → Someday, waiting last).

`stop_timer`'s `note` is saved on the stopped entry.

### Linking calendar blocks to time entries (medium risk)

`start_timer`, `log_time_entry`, and `log_time_entries` (per entry) accept an optional `calendarEventId`
(explicit calendar block id — a virtual recurrence-occurrence id like
`parentId::2026-10-15T14:00:00.000Z` also works and resolves to the parent row)
or `calendarTitle` (fuzzy-matched against **today's** calendar blocks: an exact
title (case-insensitive) wins; a single close match warns and skips with a
suggestion instead of linking; unknown/ambiguous names warn and skip — never
fail, never guess). The event must exist and belong to the user; an unknown id
warns and skips rather than failing the action (the warning points at
`GET /api/assistant/calendar` for valid ids). An explicit id always wins over
a title. The link is stored as the backing `CalendarItem` id in
`TimeEntry.calendarEventId`; deleting the calendar event clears the link
(`ON DELETE SET NULL`) without touching the entry.

**Auto-suggestion (never auto-applied):** when no link is given, the preview
also returns `suggestedCalendarLink: { eventId, title }` — when `start_timer`
fires within 15 minutes of a block's start, or when a `log_time_entry` window
overlaps a block's time range. It appears as a dedicated field on the preview
and execute responses (and in `normalizedInput`), so the assistant can show it
and confirm. Nothing is linked without an explicit `calendarEventId` /
`calendarTitle` in a confirmed action.

```json
{
  "action": "log_time_entry",
  "input": {
    "title": "Gym",
    "startedAt": "2024-06-24T18:00:00.000Z",
    "endedAt": "2024-06-24T19:00:00.000Z",
    "calendarTitle": "gym"
  }
}
```
→ preview includes `"suggestedCalendarLink": { "eventId": "abc123", "title": "Gym" }` when the window overlaps the Gym block.

### A day's time entries

```http
GET /api/assistant/time-entries?date=2026-12-08
```
(date defaults to today, server-local.) Every entry that overlaps the day:
`{ id, label, category, startedAt, endedAt, running, notes, calendarEventId, startedBy, fromPhone }`.
`startedBy` says what began a timer that no tap in the app began: `"arrival"`
(reaching a saved place) or `"phone_button"` (widget, lock screen, Siri), else null.
`fromPhone: true` marks entries the iPhone app logged by itself from its motion
record (drives; note "(est.) from iPhone"). **Read this before logging a
commute, a dog walk or a timer stop from a message**: if the phone already
logged it, correct that entry (`edit_time_entry`) instead of adding another.
The phone's times beat memory for *when* the person moved; the person's words
win on *what* they were doing.

### Apple Health for a day

```http
GET /api/assistant/health?date=YYYY-MM-DD
```
One local day of Apple Health as the iPhone app sent it (defaults to today;
also `facts.today.health` in the snapshot and the `assistant_get_health` MCP
tool): `{ date, lastSyncAt, sleep: { bedAt, wakeAt, inBedMinutes,
asleepMinutes, stages: { deep, rem, core } | null, source:
"apple_health"|"logged"|"phone_estimate" } | null, steps, exerciseMinutes, activeCalories,
restingCalories, distanceMeters, flights, restingHeartRate, respiratoryRate,
hrvMs, weightKg, foodCalories, waterMl, meals: [{ id, at, meal, text, protein,
vegOrFruit, ateOut, source: "logged"|"time" }], drinks: { water, coffee,
lastCoffeeAt }, sessions: [{ id, kind: "workout"|"mindful", label, startsAt,
endsAt, minutes, energyKcal, distanceMeters, status:
"logged"|"skipped"|"offered" }] }`. The calorie, distance, heart and weight
fields stay null until the person taps "Allow in Apple Health" on the Health
page in the app (2026-12-14); `weightKg` also takes weights typed on that page.
The same numbers over time are on `/app/health` (owner only). `sleep` is the
sleep that ended on that day; the app logs it by itself from Health, so **read
this before asking when the person woke or calling `log_sleep` /
`log_wake_time`**. The phone only sends when the app is opened: a null next to
an old (or null) `lastSyncAt` means "not synced yet", never "did not happen".
`phone_estimate` sleep is read from the phone going quiet because nobody
reported the night: if the person tells you their real times, still log them.
A meal with `source: "time"` is an eating time entry counted as a meal; add what
it was with `log_meal` and that `id`. `foodCalories` / `waterMl` stay null unless
another food app writes to Apple Health.
Steps and exercise minutes are kept from the first sync after this endpoint
shipped; earlier days read null.

### Drives and walks the phone saw

```http
GET /api/assistant/trips
```
Drives, walks, runs and bike rides the iPhone app read from the phone's motion
history since the start of yesterday that aren't logged as time yet:
`{ trips: [{ id, kind: "drive"|"walk"|"ride", label, category, startsAt, endsAt, minutes, estimated: true }] }`.
Labels are guesses ("Drive", "Drive to Gym", "Walk Arlo"); times come from
Core Motion and are estimates. Drives are normally logged by the app itself as
soon as it sees them (and a timer left running is stopped at the minute the
drive began), so what waits here is mostly walks, plus drives that run across
an entry that is already finished. Logging one from the app takes its minutes
out of any entry that was running across it.

The same response answers "did the phone see it?": `lastSync` is the last
motion sync (`{ at, segments, newestSegmentEnd, drivingMinutes24h,
walkingMinutes24h, trips, newTrips }`, null until the phone syncs after this
shipped) and `seen` lists every trip since the start of yesterday with
`status: "logged"|"skipped"|"open"`. An old `lastSync.at` means the app has not
been opened; a fresh one with `drivingMinutes24h: 0` means the phone itself
recorded no driving; driving minutes with no matching trip in `seen` means the
rules dropped it. Say which of those it is before logging a drive by hand.

### Places and drive times

```http
GET /api/assistant/places
```
`{ places: [{ id, name, address, notes, watched, startsLabel }], drives: [{ from, to, minutes, miles }], jobSwitch: { from, to, lastDay, startDay } | null }`.
`jobSwitch` says which job "Work" means on a day: `from` until `startDay`, then `to`.
Every saved place (the Places map), with notes such as opening hours or a mass
schedule, and an estimated drive between every pair (straight-line distance with
a detour factor, rounded up to 5 minutes; not live traffic). No coordinates.
When planning a day, leave the drive between blocks at different places: the
plan screen flags back-to-back blocks without room for it, reading a block's
place from its `location` (else its title) and treating a block that names no
place as Home. Put the place name in a block's `location` so it can tell.
Save or update places with `save_place`.

### Stops (where the day went)

```
GET /api/assistant/day-ledger?date=2026-12-21
```
(date defaults to today.) The day as one strip: `{ date, known, headline, awakeFrom, awakeTo, awakeMinutes, accountedPct, trackedPct, minutes: { tracked, mac, place, phone, unknown }, sleepEstimate, drafts, gaps, segments }`.
`accountedPct` is tracked time plus what a device saw (at the Mac, out at a place, on a watched phone app) as a share of the waking day; `drafts` are device stretches nothing tracked covers and `gaps` are stretches nothing knows about, both longest first, so a wrap-up can ask about the three biggest gaps instead of the whole day. `sleepEstimate` (source `device_quiet_estimate`) is last night from the phone going quiet, present only when no sleep or wake was logged; treat it as an estimate. Each draft and gap carries `maybe`: up to two guesses `{ label, why }` from the plan, finished tasks and linked project tools (ask about them, never log them as fact). `known: false` until anything is seen that day. Read-only.

```http
GET /api/assistant/stops?date=2026-12-13
```
(date defaults to today.) The stops the iPhone noticed that day:
`{ date, summary: { places, outMinutes, miles, asks, sure }, stops: [{ id, name, guess, confidence, activity, status, arrivedAt, leftAt, leftAtEstimated, minutes }] }`.
`guess: true` means the person hasn't confirmed it: say "looks like", and don't
log it for them. `status` is `home` / `here` / `tracked` (time already covers
it) / `logged` / `skipped` / `ask`. No coordinates or addresses. Empty when the
phone isn't sending stops, or past 30 days. Read-only; the person answers at
`/app/day`.

### Planned vs actual

```http
GET /api/assistant/planned-vs-actual?date=2024-06-24
```
(date defaults to today, server-local). For each calendar block that day:
planned window, linked time entries (id, title, actual start/end), and deltas:

- `plannedMinutes` — rounded planned block duration
- `actualMinutes` — sum of linked **completed** entry durations (running
  entries are listed with `actualEnd: null` but excluded from the sum)
- `deltaMinutes` = `actualMinutes − plannedMinutes` (negative = under plan)
- `startDriftMinutes` — first linked entry's start minus the block's planned
  start, in minutes (positive = started late; `null` when nothing is linked)

Blocks with no linked entries still appear (empty `actualEntries`) so gaps are
visible. Also available as the `assistant_list_planned_vs_actual` MCP tool.

**The plan is kept.** A block locks once its start time passes, or when the day
is locked with `lock_day_plan` (the morning "go"; confirming the hub's plan
card does it too). Moving or deleting a locked block after that records its
original window as a `calendar.plan_baseline` event, and this endpoint reports
the original: `plannedStart`/`plannedEnd`/`plannedMinutes` are the plan as it
was, `movedTo` is where the block sits now (null when it never moved), and
blocks deleted after locking still appear with `removed: true`. Never move
blocks to match what happened — log time entries linked to them instead.
`usualMinutes` is how long blocks with this name really take (null while
learning). Guessed entries should carry `(est.)` in their notes so they don't
count as measurements.

### Learned durations

```http
GET /api/assistant/durations
```
Per block name: `measured` real sessions, `status` (`learning`/`ready`),
`usualMinutes` (median, after 5 sessions), `safeMinutes` (80th percentile,
after 10), `plannedMinutes`, `overPlanPct`, and `historyAlertReady` (8
sessions), plus `aliases` (names joined into it) and top-level
`sameNameOffers`. Entries the phone timed (`(est.) from iPhone`) count as
real sessions. The response includes the minimums and the counting rules. Also
the `assistant_list_durations` MCP tool. The snapshot's
`facts.today.time.runningTimer` carries the same timer rule: `checkAt`,
`checkReason` (`plan`/`history`/`fallback`), `plannedMinutes`, `usualMinutes`
and `overdue`.

```json
{
  "date": "2024-06-24",
  "blocks": [
    {
      "eventId": "abc123",
      "title": "Gym",
      "plannedStart": "2024-06-24T18:00:00.000Z",
      "plannedEnd": "2024-06-24T19:00:00.000Z",
      "plannedMinutes": 60,
      "actualEntries": [
        {
          "entryId": "e1",
          "title": "Gym",
          "actualStart": "2024-06-24T18:05:00.000Z",
          "actualEnd": "2024-06-24T18:50:00.000Z"
        }
      ],
      "actualMinutes": 45,
      "deltaMinutes": -15,
      "startDriftMinutes": 5
    }
  ],
  "count": 1
}
```

---

## 6. Stale Timer Repair — End-to-End Example

OpenClaw detects `signals.possiblyStaleTimer = true` in the snapshot. The running timer is `Commute`, started at 8:55 AM, and it's now 2:15 PM (5h 20m elapsed, threshold for commute is 90 min).

**Step 1 — Read snapshot**
```
GET /api/assistant/snapshot
→ signals.possiblyStaleTimer: true
→ facts.today.time.runningTimer.title: "Commute"
→ facts.today.time.runningTimer.elapsedMinutes: 320
```

**Step 2 — Preview stop**
```
POST /api/assistant/actions/preview
{
  "action": "stop_timer",
  "input": { "endedAtLocal": "2024-06-24T09:15:00" }
}
→ previewText: "Stop timer: Commute\nStarted: 8:55 AM · Running for 5h 20m\nProposed end: 9:15 AM\nFinal duration: 20m"
→ risk: "medium", requiresConfirmation: true
```

**Step 3 — Show preview to Josh, get confirmation**

**Step 4 — Execute**
```
POST /api/assistant/actions/execute
{
  "action": "stop_timer",
  "input": { "endedAtLocal": "2024-06-24T09:15:00" },
  "confirmed": true
}
→ summary: "Stopped running timer"
```

---

## 7. Ambiguity Error Handling

Every name lookup across actions follows one policy — **exact wins, never
guess**:

- **Exact (case-insensitive) match** → used, no warning.
- **Single close (substring) match** → never picked silently.
- **Zero or ambiguous matches** → never guessed.

What "never picked silently" means depends on whether the name is required:

**Required names** (`log_habit` → `habitName`, `update_project` and the
project-planning actions → `projectName`, Rolodex actions → `personName`)
fail the preview with `ok: false` and a `candidates` array:

- single close match → `No habit exactly matching "morn" — did you mean "Morning Run"? Pass the exact name and retry.` (candidate included)
- ambiguous → `Ambiguous habit match for "read" — pass the exact name: "Read Books", "Read Bible".`
- no match → `No habit found matching "zzz". Known habits: "Morning Run", "Read". List habits via GET /api/assistant/habits.`

**Optional names** (`personNames`, `projectName` on `create_task` /
`update_task`, `habitName` on `start_timer` / `swap_timer`, `calendarTitle`,
`categoryName`) warn-and-skip: the preview stays `ok: true`, the link is left
out, and `warnings` explains what happened plus the suggestion, e.g.
`"morn" is close to "Morning Run" but not an exact match — not linked. Timer will start without a habit link. Pass the exact name to link it.`

**Categories** (`categoryName` on `start_timer`, `swap_timer`,
`log_time_entry`, `edit_time_entry`) resolve against your time categories: an
exact match normalizes to the stored name (`"deep work"` → `"Deep Work"`); a
close or ambiguous match is not set (warning explains); a name matching
nothing is saved as-is — categories are free text, so this creates a new one —
with a warning naming the existing categories.

**0 matches:**
```json
{
  "ok": false,
  "error": "No habit found matching 'Meditate'",
  "candidates": []
}
```

**1 close match (never auto-picked):**
```json
{
  "ok": false,
  "error": "No exact project match for \"split\" — did you mean \"Split-Flap Display\"? Retry with the exact project name, or pass projectId to pick one.",
  "candidates": [{ "id": "p1", "name": "Split-Flap Display" }]
}
```

**2+ matches:**
```json
{
  "ok": false,
  "error": "Ambiguous habit match for \"Read\" — pass the exact name: \"Read\", \"Read Bible\".",
  "candidates": [
    { "id": "h1", "name": "Read", "bucket": "reading" },
    { "id": "h2", "name": "Read Bible", "bucket": "spiritual" }
  ]
}
```

The agent should show the candidates to Josh and ask for disambiguation, then retry with the exact name or ID.

Applies to: `log_habit` (habitName), `update_project` / `delete_project` /
`update_project_plan` / `add_project_milestone` / `add_project_question` /
`add_project_blocker` / `set_project_next_action` (projectName, or projectId),
and the Rolodex actions below (personName). Every project action accepts an
explicit `projectId`, which wins over `projectName` when both are given.

**Validation errors** name every offending field and what's wrong with it:
```json
{
  "ok": false,
  "error": "Invalid input: \"status\": status must be one of: exploring, active, final_push, paused, done; \"targetDate\": targetDate must be YYYY-MM-DD"
}
```

---

## 8. Rolodex & @mention Actions

### Rolodex assistant actions (via `/api/assistant/actions`)

| Action | Risk | Description |
|--------|------|-------------|
| `create_rolodex_person` | low | Create a new Rolodex contact. Warns (does not block) if a contact with the same display name already exists, pointing at `update_rolodex_person` instead. `birthday` must be `YYYY-MM-DD`. |
| `update_rolodex_person` | medium | Update a contact's details (confirmation required). Fails with "No changes specified" when nothing is passed. |
| `add_rolodex_interaction` | low | Log an interaction with a contact. `followUpDate` must be `YYYY-MM-DD`. |
| `add_person_followup` | low | Add a follow-up reminder for a contact. `followUpDate` must be `YYYY-MM-DD`. |
| `add_gift_idea` | low | Add a gift idea for a contact. Warns if the idea is already saved for them. |
| `set_keep_in_touch` | low | `{ personName, days }`: how often to be in touch (1-365 days); `days: null` turns it off. Stored as a `rolodex.keep_in_touch_set` event. Overdue people show in People on Today and in `snapshot.facts.rolodex.keepInTouchDue`. |
| `relink_people` | medium | `{ days?: 1-120 (default 30), preview?: boolean }`: catch-up for automatic contact (below). Scans finished time entries, done blocks and completed tasks in the window, links the people they name, and resolves unresolved @mentions that now match exactly one person. `preview: true` (or the preview endpoint) reports counts and names without writing. Idempotent: sources already linked, or whose row was removed, are skipped. Result `details`: `{ scanned: { timeEntries, tasks, blocks }, links, people, mentionsResolved, mentionNames }`. |
| `add_gift_to_list` | low | `{ occasion, personName, idea, priceCents? }`: add a gift to an occasion's list. Warns when it starts a new list or duplicates a gift. |
| `update_gift` | low | `{ giftId, status?: "idea" \| "bought", priceCents?, idea? }`. Marking bought logs no money: use `suggest_purchase` so a person approves it. |

Person matching follows the same never-guess rules as projects (see §7):
exact display-name match wins; a single close match returns a "did you mean"
suggestion; zero matches point at `create_rolodex_person`; ambiguous matches
list candidates.

### Automatic contact (names without the @)

When something has happened, the people it names get a Rolodex row on their
own; no @ needed. Triggers: a time entry finishes (stop, swap, `log_time_entry`,
`log_time_entries`, `edit_time_entry` with an end, "Did these happen?"), a task
is completed, or a block is marked done. The entry's label and notes are read,
plus the title and notes of a block it is linked to. Planned blocks and open
tasks create nothing. Rules (pure, `src/lib/person-names.ts`):

- A full name (two or more words) matches anywhere, any case.
- A first name or nickname matches only capitalised and right after a cue
  (`with`, `w/`, `call`, `text`, `email`, `meet`/`met`/`meeting`, `see`/`saw`,
  `visit`, `1:1`, `catch up with`, `FaceTime`), including lists after a cue
  ("with Ana and Troy"). Possessives ("Ana's birthday") never count.
- A name must point to exactly one person; with a shared first name, the one
  with contact history wins only if exactly one has history.
- @mentions are left to the mention processor (they now also run for records
  the assistant writes).

Rows are `RolodexInteraction` with `sourceTool: "auto"` and `sourceRecordId`
= the local day: at most one per person per day, later sources append a
`From "<title>"` line. `occurredAt` is when it happened. Each linked source
records a `rolodex.auto_linked` event (`refId` like `time:<id>`), so it never
links the same person twice, even after the person removed the row (Remove on
the person page). In the snapshot, `keepInTouchDue` rows carry
`learned: true` when they come from the learned rhythm instead of a set
cadence (`cadenceDays` is then the usual gap).

### Unresolved mentions in the snapshot

The snapshot (`GET /api/assistant/snapshot`) includes a `rolodex` key when the user has the Rolodex feature:

```json
{
  "rolodex": {
    "unresolvedMentionCount": 3,
    "unresolvedMentions": [
      { "id": "m1", "mentionedName": "Ana", "sourceTool": "reflection", "createdAt": "..." }
    ]
  }
}
```

### `resolve_person_mention` action

Resolves an unresolved `@mention` by linking it to an existing Rolodex person.

**Input:**
```json
{
  "action": "resolve_person_mention",
  "input": {
    "mentionId": "m1",
    "personId": "p_abc"
  }
}
```

**Ambiguity handling**: if the agent encounters an `@mention` in a note and wants to resolve it without a `mentionId`, it should search for the person by name via `find_person` (if available) or ask Josh for disambiguation before proceeding.

### Handling unresolved mentions

When the snapshot shows `unresolvedMentionCount > 0`, the agent may:
1. Show Josh the unresolved mentions list
2. For each mention, propose matching existing contacts or suggest creating new ones
3. Call `resolve_person_mention` with confirmed `mentionId` + `personId`

If a mention matches 0 or 2+ existing contacts, treat it as ambiguous — do not auto-resolve.

---

## 9. What's Explicitly NOT Supported

- **Finance writes** — `finance_write` is in the registry as `supported: false`, `risk: "high"`. Any attempt returns a 400.
- **Deletes** — `delete_project`, `delete_calendar_event`, and
  `delete_time_entry` are supported (all medium risk, confirmation required).
  No `delete_task`, etc.
- **Bulk operations** — no "complete all tasks in lane" or "delete all today's entries."
- **Task lookup by name** — `complete_task` and `update_task` require a `taskId`. There is no name-based task lookup (task names are non-unique).
- **Running timer edits by name** — `edit_time_entry` requires an `entryId`. Use the snapshot to find the running timer's ID first.

## 7-day challenges (`start_challenge`)

Start one only when the owner asks ("start a bed-by-9 challenge"). Input:
one of `habitName` (exact habit), `accountedFor: true` (days with 80% of the
waking day accounted for on the day strip; today counts once it's over) or
`showUp: true` (days showing up in the app), plus `target` days out of 7 (3–7, default 7). It starts today and ends
six days later; one runs at a time and a new one replaces the running one.
`{ "stop": true }` ends the running challenge. Progress is read in the
snapshot at `facts.today.game` (`wins`, `challenge`, `challengeDoneToday`,
`milestone`) — the same lines Today shows. A missed challenge is never worded
as a failure; don't add that wording in replies either.

Green days are at `facts.today.dayScore` (`done`, `total`, `green`, `left`,
`greenDaysThisWeek`): the day's habits plus one sitting of 30+ minutes of
Dash or a workout, green at 70%. A day can be filled in until the end of the
next day, then it is locked. Logging what the owner did (`log_habit`, time entries)
moves it; never log something they didn't say to turn a day green.

Agent writes that record what the owner *did* (`time.logged/started/stopped/
resumed`, `habit.logged`, `reflect.saved`, `rhythm.*`, `do.completed`) count
toward the weekly app streak and "finished this week"; planning writes don't.

## Why Aucosto says that (research)

`GET /api/assistant/research` returns every piece of advice Aucosto gives with what it rests on: `{ basis, advice: [{ id, area, rule, basis, found, limits, sources }] }`; `?id=steps` for one. `basis` is `strong`, `mixed`, `yours` (the owner's own data) or `thumb` (a default nobody has tested). When you recommend something or adjust a plan, use an entry's `found` and say how strong it is; never present a `thumb` number as science. If the advice isn't in the list, look it up and name the source, or say it's a guess.

## Goals and their weekly hours (`set_goals`)

`GET /api/assistant/goals?date=YYYY-MM-DD` (any day of the week, default today) returns `{ set, headline, week, goals }`: each goal's tracked minutes against the week's budget, `maybeMinutes` (at the Mac, not logged, never counted), what counted (`activities`), and `other`, tracked time that counted toward no goal. `judged: false` means the goals haven't started yet: report hours, not a verdict.

```json
{ "action": "set_goals", "input": { "goals": [{ "name": "Get in great shape", "hours": 5, "words": ["gym", "run"] }], "startsWeek": "2027-01-04" } }
```

Hours are the owner's to set: use numbers they gave or agreed to. A listed name updates that goal and leaves the others alone; `replace: true` drops the rest. A change starts on a Monday, so weeks already judged keep their hours.

## Low days (`set_low_day`)

A low day is a deliberately tiny day: shower, coffee, one 25-minute block, a walk, and one must-do. Finishing that list counts as a full day, and Today shows it instead of the plan (the plan folds away). Today offers one after a night under 6 hours; agents switch it when the owner agrees.

```json
{ "action": "set_low_day", "input": { "on": true } }
{ "action": "set_low_day", "input": { "step": "coffee", "done": true } }
```

Steps: `shower`, `coffee`, `block`, `walk`. Read state from `facts.today.lowDay` (`on`, `stepsDone`, `complete`). Project rows also carry `pace`, an honest line against the weekly budget ("Behind: 42m of 7h this week, about 3h by now").

## Trips (`save_trip`)

`{ "name": "Texas", "startOn": "2026-12-21", "endOn": "2027-01-03", "zone": "America/Chicago", "budgetDollars": 1500 }` saves a trip; the same name updates it and `remove: true` deletes it. While it is on, its days count as rest days, the usual day isn't drafted, work tasks are suggested only when due, and household chores don't push. The packing list is the Home list "Pack: <name>" (start it on the Trips page, then use `add_home_list_items`). The app's clock follows the owner's phone by itself; `zone` only sets the clock the Trips page shows plans in.

## Watch and read (`add_pick`)

`{ "title": "How a split-flap display works", "url": "https://www.youtube.com/watch?v=UAQJJAQSg_g", "by": "scottbez1", "minutes": 4, "topic": "making" }` puts something on the list the pause screen offers instead of a feed. Open the link first and give its real length. `GET /api/assistant/picks` lists every pick with `state` (`open`, `finished`, `hidden`); hidden ones say what he doesn't want more of. The same link is never added twice (a finished or hidden one comes back instead). Undo is on Today's "Added for you today".
