## CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Project

aucosto is a personal day-to-day dashboard / hub of tools. Owner (Josh) plus an optional household partner limited to Finance + Home (`docs/household.md`). External agents read/write through the **assistant surface** (`/api/assistant/*` — snapshot read + preview/execute action API + MCP endpoint, authed by session cookie or the owner-equivalent `ASSISTANT_API_SECRET` bearer (plus per-agent keys in comma-separated `ASSISTANT_API_SECRETS`), audited; see `docs/assistant-actions.md`). Keep that surface narrow — new write actions need a risk level and an audit trail, and finance writes/deletes/bulk ops stay excluded. The money actions are `suggest_purchase` and `suggest_purchases` (a statement drop, up to 60 rows, skipping rows already logged): they record suggestion events only (`src/lib/finance-suggestions.ts`, `services/finance/suggestions.ts`) that a person approves or dismisses in Money → Needs you; agents never create transactions.

**Current branch state: `main` IS the live Next.js app.** (The old CRA scaffold is history; `origin/nextjs-rewrite` is a stale remnant of the rewrite.)

**Household:** a partner can get their own login limited to Finance + Home (`docs/household.md`). Viewer context now exposes `financeUserId` / `homeUserId` scopes — **pass `financeUserId` to finance services, never `effectiveUserId`.**

**Deeper docs:** `docs/architecture.md` (per-tool file map and gotchas), `docs/lessons.md` (hard-won debugging lessons — read before touching raw SQL, migrations, mobile layout, or modals), and `docs/assistant-actions.md` (agent-facing snapshot + action API). Deployed on **Vercel** (auto-deploy from `main`); `/api/health` reports the live commit sha + DB reachability.

## Tool map — go here first

One row per tool. Every tool follows the same shape: schema → service → page/actions → widget.

| Tool | Schema (`prisma/schema/`) | Service (`src/lib/services/`) | UI (`src/app/app/`) | Widget (`src/lib/widgets/`) | Pure helpers (`src/lib/`) |
|---|---|---|---|---|---|
| time | `time.prisma` (TimeEntry) | `time.ts` | `time/` | `time-tracker.tsx` | `time.ts`, `time-summary.ts`, `time-categories.ts` (preset category taxonomy + colors), `time-insights.ts` (windowed summaries, daily stacks, coverage, gap detection), `learned-durations.ts` (how long things really take + the "still on this?" timer rule, with data minimums; service `time-durations.ts`; push via `timer-overrun.ts` + `/api/cron/timer-check`; a timer an hour past its check with no answer stops itself at the planned end / usual length / 4-hour mark, marked "(est.)", listed in Today's "Filled in for you" with Undo — `timer-autostop.ts`, event `time.auto_stopped`; "Keep going" records `time.overrun_snoozed`), `activity-names.ts` (one name per activity: joins are `time.activity_alias_set` events folded into learned durations, "same as Commute?" offers on Today in the evening + the Time page, known-name hint while typing a block; service `activity-names.ts`, action `join_activity_names`), `day-ledger.ts` (the day strip at the top of Time: every waking minute is tracked, seen by a device (at the Mac, out at a place, on a watched phone app) or unknown; headline = share accounted for; rows log device stretches and gaps as "(est.)" entries with one tap; loader `day-ledger-data.ts`, card `time/day-strip.tsx`, agent read `/api/assistant/day-ledger`), `project-evidence.ts` (what an untracked stretch maybe was: the block planned over it, project tasks ticked off, my commits / pull requests / issue updates in linked GitHub and Linear when the keys are set; it only names a strip row and leads its choices, never adds minutes or logs by itself; loader `project-evidence-data.ts`, tool reads `listProjectMoments` in `services/project-tools.ts`), `device-activity.ts` (what the Mac job sends beyond watched apps: iPhone any-app-in-front stretches with no names and Mac front-app sessions, `phone.device_activity_synced` events via `/api/phone/screen-time` posts with `device`; gives the sleep estimate from the phone going quiet, used when Health or a check-in has no night, and "On the Mac" sittings; service `services/device-activity.ts`), `mac-memory.ts` (remembered answers for Mac time: tracked entries over Mac use teach what a stretch with those apps at that hour is called, offered first on the day strip; "Always" makes a rule per main app + part of day + weekday/weekend that logs matching stretches of finished days as "(est.)" when Today opens, unless the plan names something else; listed in "Filled in for you" with Undo, stopped under the strip; events `time.mac_*`, service `services/mac-memory.ts`, loader `mac-memory-data.ts`), `quiet-day.ts` (quiet days: no plan and only phone trips logged by 11:00 → Today drafts the day so far from the usual day + phone trips, one tap logs it, Undo; event log only `time.quiet_day_*`; service `quiet-day.ts`, hub `_components/quiet-day-card.tsx`; the midday nudge points at it and the afternoon one stays quiet) |
| finance | `finance.prisma` (FinanceConnection, FinanceAccount, FinanceGoal, FinanceTransaction, FinanceBudget, FinanceBill, FinanceBalanceSnapshot, FinanceStatementCheck, FinanceAccountPlan) | `finance/` (split: `accounts`, `connections`, `goals`, `transactions`, `planning`, `tracking` (quick-add entries, moves between accounts, card bills, catch-up balances, balance history, statement checks, projection settings), `shortcut`, `teller-sync`, `webhooks`, `shared`, re-exported via `index.ts`) | `finance/` (`?tab=` overview/spending/accounts/plan; sections under `_components/`, derive logic in `_lib/derive.ts` + `_lib/derive-tracking.ts` + `_lib/derive-salary.ts` (paychecks, one-salary budget, pots); statement check at `check/[accountId]/`; catch-up + monthly balance check-in at `catch-up/`) + `/api/finance/entries` (iPhone Shortcut) | `finance.tsx` | `money.ts`, `csv.ts`, `finance-*.ts` (`finance-entries`, `finance-pacing`, `finance-statement-match`, `finance-networth`, `finance-shortcut`, `finance-moves`, `finance-routine`, `finance-anchor`, `finance-trends`, `finance-paychecks`, `finance-freshness` (how old Money's figures are: 5 days with no entry = spending unknown, never "$X left"; balances and entries both 14+ days old = every figure is labelled "as of"), `finance-file-account` (which account a dropped bank file is from), `finance-enough` ("Enough" on Money → Plan: floor = down payment + 25× yearly spend and family support, runway = 12 months of both founders + company costs, vs today's net worth; one `finance.enough_set` event, newest wins)), `statement-import/` |
| calendar | `calendar.prisma` (CalendarItem, CalendarFeed) | `calendar.ts`, `calendar-feeds.ts` (read-only iCal feeds from Google/Outlook mirrored into CalendarItem with `sourceTool = "feed"`; lazy refresh on page view + cron; table via `scripts/create-calendar-feeds.sql`) | `calendar/` (derive logic in `_lib/derive.ts`; planned blocks drag to move / stretch (mouse, or hold then drag on touch) via `_components/use-block-drag.ts` + `dragCalendarItemAction`, math in `src/lib/block-drag.ts`, Undo toast `block-moved-toast.tsx`; the phone shows one column, plan outlines over solid actual (`DayColumn overlay`), and a tap on empty time opens a 30-min block there: "Plan a block" from now on, "Log time" before now (`TimelineLane tapCreate`); "Plan a block" offers up to 5 open, unscheduled tasks (Today lane first) as one-tap titles that link the block to the task); feeds managed in `settings/calendar-feeds-panel.tsx` | `calendar.tsx` | `ical-feed.ts` (ics parsing + recurrence expansion via ical.js, tested), `plan-baseline.ts` (a block's original window is kept as a `calendar.plan_baseline` event once it locks: started, or day locked via `lock_day_plan`), `plan-load.ts` (`dayWorkload`: "6h planned · 2h open" line on Calendar, Plan and the week card; plan screen notes: over 8 blocks, no 15-min breather after a work block, no rest planned; ended rest blocks count as done on Today), `day-template.ts` (the usual day: blocks planned on ≥4 of the last 6 matching days, drafted onto a day sized by learned durations, never on top of anything already on the day (slides ≤90 min, else "Left out …"); service `day-draft.ts`, `/app/plan` "Your usual …" card, action `draft_day_from_template`), `copy-day.ts` ("Copy a day you planned" on `/app/plan`: the last 3 planned days of the same kind, repeats ticked, one-offs not; same placement rules and Undo as the draft), `block-work.ts` (blocks close themselves: finished time linked by `calendarEventId` reads as done everywhere, derived only, never written to status; read via `listBlockWork` in `services/time-calendar.ts`), `task-fit.ts` ("Fit them in": Today tasks with no time get first-fit slots, due first, 15 min after work, never past the 8-block cap, over 2h split into chunks of ≤90 min, length = longer of estimate (+25% for work) and history; service `task-fit.ts`, hub plan card + calendar page `_components/fit-tasks-card.tsx`, action `fit_tasks_into_day`, undo via `calendar.tasks_fitted` event), `live-day.ts` (the live layer: forecast of the rest of today from tracked time, fixed vs flexible blocks, what gives first; nothing moves without a tap; service `live-day.ts` locks the day then moves blocks, one `calendar.day_shifted` event per shift for Undo; hub `_components/live-shift-line.tsx` + pins and forecast times in `today-plan-card.tsx`; read `/api/assistant/live-day`, action `shift_rest_of_day`) |
| do (tasks) | `do.prisma` (DoItem); task dates (when `startOn` / deadline `dueOn` / `repeat`) are event-log only (`do.dates_set`, newest per task wins), folded onto `DoItemSummary` with an `effectiveLane` (future when → `upcoming`) | `do/` (split: `reads`, `mutations` (repeat → next copy on completion, taken back on reopen if untouched), `dates`, `shared`, barrel `index.ts`; outside the barrel: `tidy.ts` (stale-task sink, run daily from `/api/cron/nudges` morning slot + agent `tidy_tasks`), `closeout.ts` ("Done with …?" offers from tracked time)) | `do/` (Upcoming section, date chips + snooze; `task-date-preview.tsx` reads dates off typed titles, also used by the "+" sheet) + hub `_components/tidy-tasks-*` | `do.tsx` | `do.ts`, `do-dates.ts` (title parsing, effectiveLane, labels, repeats), `do-tidy.ts` (staleMoves; `laterCapMoves`: once Later holds 15+ movable tasks the Do page offers to keep the 10 touched most recently and move the rest to Someday, recorded as an ordinary `do.tidied` batch so the usual Undo line follows; `_components/later-cap-card.tsx`), `do-closeout.ts` (entry ↔ task title matcher) |
| habits | `habits.prisma` (Habit, HabitEntry, HabitPreference — raw SQL via `scripts/create-habit-preferences.sql`: Apple Health measure, Focus/Later, "after…" cue) | `habits/` (split: `derive`, `reads`, `mutations`, `preferences` (raw SQL + `applyHealthDay` for `/api/apple-health`, see `docs/apple-health-habits.md`), `shared`, barrel `index.ts`) | `habits/` | `habits.tsx` | `habits.ts`, `habit-templates.ts` (one-tap presets, emoji-in-title icon convention), `habit-match.ts` (a finished time entry named like a habit ticks it: "Meditate (in bed)", "Wash face + weigh-in"; counted habits never; run after the response by `habit-from-time.ts` via `services/habit-time-schedule.ts`, one `habit.time_matched` event per tick so deleting the entry takes the tick back), `habit-trim.ts` (the trim offer on the Habits page from 8 active habits: keep 4, ones Apple Health can fill first, archive the rest after a preview; one `habit.trimmed` event, Undo for a week; service `habits/trim.ts`, card `habits/_components/trim-card.tsx`) |
| projects | `projects.prisma` (Project); tool links (GitHub, Linear, Vercel, Slack, Notion) are event-log only (`project.links_set`, newest per project wins); "Work project" marks are event-log only (`project.work_set`, switch on the project page, action `set_project_work`); outside conversations per week (`project.talk_*` events, rules `src/lib/project-talks.ts`, service `project-talks.ts`, card on the project page, Today row from Wednesday while short, action `log_project_talk`); the marks feed the one work-task test (`src/lib/work-tasks.ts`, loaded by `services/work-hours.ts`): every place that suggests a task keeps work tasks to weekdays 8 to 5:30 unless due | `projects.ts` + `project-tools.ts` (links + "needs you" reads) | `projects/` (+ Today's "Deadlines" For you row from `targetDate`, `src/lib/deadlines.ts`; project page Tools section + Today's project-tools For you row, read live with `GITHUB_TOKEN` / `LINEAR_API_KEY` / `VERCEL_TOKEN` via `src/lib/project-tools-api.ts`, rules in `src/lib/project-tools.ts`, action `set_project_links`) | — (no widget) | `projects.ts` (momentum reads "Behind" under half the weekly budget; `budgetPace` = honest minutes-vs-budget line on the hub + snapshot `pace`) |
| reflect | `reflect.prisma` (DailyReflection) | `reflect.ts` (⚠️ raw SQL — see "Known technical debt") | `reflect/` (+ `reflect/history/`) | — (hub `ReflectSection`) | `reflect.ts` (mood scale, dayKey, snapshot types, `isAssistantNote`: unrated note-only rows an agent left are folded under "notes from your assistant" in history, apart from his reflections) |
| rhythms | `rhythms.prisma` (RhythmSession) | `rhythms.ts` (⚠️ raw SQL — same reflect pattern; fallback `scripts/create-rhythm-table.sql`) | **no page** — hub-only contextual cards (`_components/rhythm-hub-card.tsx` + `sleep-backfill-card.tsx`); `rhythms/page.tsx` just redirects to `/app` | — (hub morning/bedtime check-in) | `rhythms.ts` (5 rhythm defs + checklists, hour→rhythm suggestion, duration fmt); `insights/rhythms.ts` (weekly consistency) |
| weekly review | — (a saved review is one `review.saved` event; meta = reviewed week, next week, up to 3 picks, note, `ship` = one thing to show someone outside that week, ticked by `review.shipped` events) | `review.ts` (event-log read/write only) | `review/` (owner-only look-back + "pick three"; `actions.ts` moves picks to the Do List's Today lane and ticks a "Weekly review" habit) | — (hub `WeeklyReviewCard`: Sat–Mon nudge, then the week's picks) | `weekly-review.ts` (week choice, time/habit/task/money roll-ups, headline, hub state — tested) |
| goals (hours budget) | — (a save is one `goals.set` event: goals, weekly minutes, the words that count, the Monday it starts; "count this activity toward X" is one `goals.counted_as` event per activity name, newest wins) | `goals.ts` (event-log read/write only) | `goals/` (owner only, `?week=last`; rows shared with the Weekly review section; "Give X one hour?" books an open slot, Undo) | — (Today For you row once the budget has started) | `life-budget.ts` (matching by words, week totals, rest days shrink the budget, a change starts on a Monday so judged weeks never move; untracked Mac time is only ever "maybe" — tested); loader `life-budget-data.ts`; agents: read `/api/assistant/goals`, action `set_goals` |
| streaks + game (weekly app streak, rest days, wins, challenges, milestones, our week) | — (a rest day is one `streak.rest_days_set` event; a 7-day challenge is `streak.challenge_started` / `streak.challenge_stopped` events; the default one is 80% of the day accounted for, scored from the day strip by `loadAccountedPct`) | `streaks.ts` (event-log read/write only); all-time show-up days via `listEventDayRows` in `events.ts` (grouped raw SQL) | hub line `_components/streak-line.tsx` + `_components/game-lines.tsx` (finished vs your usual, challenge, milestone, our week; + Ana's Home page), "Taking today off" button, Settings → Rest days, year grid + challenge history on `insights/usage`; `streak-actions.ts`; agent action `start_challenge`, snapshot `facts.today.game` | — | `app-streak.ts` (show-up days from the event log, 5-of-7 weeks, rest days, never says a streak was lost; agent writes count only when they report what the person did — tested); `game.ts` (wins vs last 4 weeks, challenges, milestones, year grid, shared week — tested); loader `game-data.ts`; habit "never miss twice" is `forgivingStreak` in `habits.ts`; `low-day.ts` (low-day mode: after a night under 6h Today offers a tiny day (shower, coffee, one 25-min block, a walk, one must-do) in For you; on, `_components/low-day-card.tsx` leads Today and the plan folds away; rest menu; events `streak.low_day_set` / `streak.low_day_step` / `streak.rest_menu_set`; action `set_low_day`, snapshot `facts.today.lowDay` — tested) |
| insights | — (reads everything) | — (queries via other services) | `insights/` (+ `insights/usage/`: is the app being used, by the owner, the partner or agents — read from the event log) | — (hub `InsightOfTheDayCard`) | `insights/` (shared buckets, trends, patterns, daily, usage — all pure + tested); `week-ledger.ts` (whole weeks of the day strip added up: tracked, Mac, places, phone apps, unknown; loader `week-ledger-data.ts`, card `insights/_components/week-ledger-card.tsx` on Insights and Weekly review, streamed) |
| rolodex (contacts) | `rolodex.prisma` (RolodexPerson, RolodexInteraction, RolodexMention, RolodexRelation); keep-in-touch cadences and gift lists are event-log only (`rolodex.keep_in_touch_set`, `rolodex.gift_saved`, `rolodex.gift_budget_set`) | `rolodex.ts` (⚠️ raw SQL) + `rolodex-mentions.ts` + `rolodex-reminders.ts` (cadences, learned rhythm, last contact, hub/push reminders) + `rolodex-gifts.ts` + `rolodex-autolink.ts` (automatic contact rows: `sourceTool "auto"`, one per person per local day, `rolodex.auto_linked` events) + `people-link-schedule.ts` (after-response hooks the time/do/calendar/rolodex services call) + `rolodex-circle.ts` (inner circle "Your people": `rolodex.circle_set` events, newest per person wins; picked at `rolodex/circle/` with a cadence each; circle leads the list, its names link without a cue, and once it exists only circle people get learned keep-in-touch nudges; rules `src/lib/rolodex-circle.ts`) + `rolodex-hidden.ts` / `rolodex-merge.ts` (contact clean-up at `rolodex/cleanup/`: suggested merges and cards to hide, applied only when approved, Undo for both; no card is ever deleted, `listPersons` leaves hidden and merged-away ones out while the phone import still recognises them; events `rolodex.hidden_set` / `rolodex.people_merged` / `rolodex.merge_undone`; rules `src/lib/rolodex-cleanup.ts`; **a new table that points at a person needs a line in `MOVES`**) | `rolodex/` (list, `new/`, `[id]/`, `[id]/edit/`, `gifts/`; `people-actions.ts`) + hub `_components/people-card.tsx` + quick capture "Met someone" | — (no widget) | `rolodex.ts` (shared types), `rolodex-reminders.ts` (birthdays read by UTC day, keep-in-touch, People card + morning-push line), `rolodex-gifts.ts`, `mention-parser.ts` (@Name / @[Full Name] / @insight parsing), `person-names.ts` (names without the @: full names anywhere, first names only after a cue; tested), `people-linking.ts` (orchestrator: finished entries / done tasks + blocks → contact rows, old @mentions resolved, `relink_people` catch-up); agent reads in `assistant-people.ts` |
| captured insights (@insight notes) | `insights-capture.prisma` (CapturedInsight, CapturedInsightPerson) | `captured-insights.ts` (⚠️ raw SQL) | — (surfaces on `time/captured-today.tsx`, rolodex person pages) | — | `mention-processor.ts` (cross-tool orchestrator: text → mentions + insights via the rolodex/captured-insights services) |
| assistant (agent surface) | — (`assistant_action_audits`, raw SQL table) | `assistant-audit.ts` | `assistant/` (snapshot control panel) + `src/app/api/assistant/*` routes | — | `assistant-snapshot.ts` (aggregates every service, no DB), `assistant-signals.ts`, `assistant-actions.ts` (action registry), `assistant-action-executor/` (zod-validated, service-delegating handlers split per tool; dispatch in `index.ts`), `assistant-execute.ts` (the one risk/confirmation gate + audit write shared by REST and MCP), `assistant-mcp.ts` |
| work (job hub) | `work.prisma` (WorkWorkspace, WorkArea, WorkProject, WorkPerson, WorkMeeting, WorkTask, WorkNote, WorkReview) — **a context layer, not a silo**: WorkTask.doItemId → DoItem, WorkMeeting.calendarItemId → CalendarItem, WorkPerson.rolodexPersonId → RolodexPerson, WorkProject.projectId → Project; reads LEFT JOIN the canonical rows. One workspace per job; a dated job switch (`work.job_switch_set` event, newest wins) decides by date which one is current | `work/` (split: `shared` ⚠️ raw SQL, `reads`, `mutations`, `integrations` — orchestrators that create/sync through the do/calendar/rolodex/projects services + cross-surface reads for /app/do chips, rolodex work context, project work chips, assistant summary — barrel `index.ts`) | `work/` (single page, `?tab=` sections: today/projects/areas/people/meetings/notes/review; forms in `_components/`; empty workspace shows `setup-section.tsx`) | `work.tsx` (today's meetings + must-do tasks) | `work.ts` (day/week keys, meeting recurrence-on-day, today task grouping, due labels, linked-status resolution, coworker-candidate filter, task-lane + calendar-window mapping), `job-switch.ts` (changing jobs on a date: old job until the new first day, then the Work page, employer cue, "Work" on a block (`placesOnDay`) and the usual day mean the new one; after the last day Today offers to move the old job's open tasks to Someday, an ordinary tidy batch with Undo; services `job-switch.ts` + `job-leftovers.ts`, action `set_job_switch`; `/app/work?job=<id>` looks back) |
| home (household lists, chores, maintenance) | `home.prisma` (HomeList, HomeListItem, HomeTask) — rows owned by the household data user | `home.ts` | `home/` (partner landing page) | `home.tsx` | `home.ts` (cadence/due labels, rotation, list-input parsing, household nudge text, `personShare`: the owner's fixed chores + a "Plan a date" chore every 2 weeks, shown at the top of Home to both people) |
| apartments (the move, under Home) | — (event log only: `home.apartment_saved`, `home.apartment_rated`, `home.move_set`, newest wins; household scope) | `apartments.ts` | `home/apartments/` (list, rate, edit, dates and must-haves; linked from Home; Today's For you row for a tour or a lease date) | — | `apartments.ts` (listing-paste parser, all-in monthly cost with the drive, must-have checks, dates back from the lease end; tested) |
| household (shared access) | `household.prisma` (Household, HouseholdMember, HouseholdInvite) | — infra: `src/lib/household.ts` (membership, invites, shadow data user; guarded reads) | `settings/household-panel.tsx`, `src/app/join/[token]/` | — | `household-access.ts` (partner path rules, invite status, finance scope cookie) — see `docs/household.md` |
| trips (trip mode) | — (event log only: `trip.saved` / `trip.removed`, newest per trip wins) | `trips.ts` | `trips/` (packing list = a Home list, plans in the destination's clock, budget vs spending, gifts) + Today's "trip" For you row from 14 days before; action `save_trip` | — | `trips.ts` (dates, days, which trip leads; tested). Trip days are rest days (`listRestDays`), `getDayDraft` stays empty, work tasks show only when due, chores don't push (`isAway`) |
| events (activity log) | `events.prisma` (Event) | `events.ts` (`recordEvent`) | — | `activity.tsx` | `event-types.ts` (label map) |
| push (notifications) | `push.prisma` (PushSubscription) | `push.ts` (subscriptions + `web-push` sends) | `settings/notifications-panel.tsx` + `/api/push` + `/api/cron/nudges` (vercel.json crons, CRON_SECRET) + `public/sw.js` (push-only SW, **no caching**) | — | — |
| whoop (integration) | `whoop.prisma` (WhoopConnection, tokens encrypted via `secrets.ts`) | `whoop.ts` (connect/status/`getWhoopMorningPrefill`) | `settings/whoop-panel.tsx` + `/api/whoop/{connect,callback,disconnect}` | — (feeds the hub morning card) | `whoop.ts` (OAuth + v2 API client), `whoop-morning.ts` (pure sleep→prefill mapping, tested) |
| health (Apple Health page) | — (day totals + nights are `health.totals_synced` events, workouts `health.synced`, typed weights `health.weight_logged`; nights also sleep sessions) | — (orchestrators `src/lib/health-confirmations.ts` (sync writes, agent day read, `logWeight`) + `src/lib/health-history.ts` (page + Today tile loader)) | `health/` (owner only; `?range=7|30|90`; "Allow in Apple Health" asks for the extra measures in place) + glance-row Health tile | — | `health-sync.ts` (what a sync carries, sleep stages, field-wise folding), `health-trends.ts` (usual, nights, sessions by week, weight 7-day average, nights estimated from the phone going quiet when Health and a log have none, two apps' copies of one workout merged, `dataSources` for the "What's coming in" card — tested); `meals.ts` (meals, water, coffee: what it was + protein / veg or fruit / ate out, never calories; `health.meal_logged` / `health.drink_logged` / `health.log_removed` events, newest per refId wins; an eating time entry counts as a meal, id `entry:<id>`; tested), store `meal-log.ts`, form `health/_components/meal-form.tsx` shared with the "+" sheet (Meal, Weight), agent actions `log_meal` / `log_drink` / `log_weight` |
| location (signals) | `location.prisma` (LocationEvent) | `location.ts` (record + `getCurrentPlace` + signals in a window) | `/api/location/ingest` (bearer `LOCATION_WEBHOOK_SECRET`, iOS Shortcuts — `docs/location-signals.md`) + hub header 📍 line | — | `location.ts` (pure current-place derivation, tested), `location-visits.ts` (arrive/leave → visits offered as one-tap time entries in the "Did these happen?" card via `visit-confirmations.ts`, tested); saved places (the circles the iPhone watches) live in the event log (`location.place_saved` / `location.place_removed`, newest per place wins; service `places.ts`, rules `places-sync.ts` + `places-map.ts`), shown and edited on the `/app/places` map (Leaflet, OSM + Esri tiles, Nominatim search) and traded both ways with the phone on every `/api/device/motion` sync (only places with `watch` on go to the phone, 18 max; others are map + plans only). Places carry an address and notes (hours, mass times). Drive estimates + plan-screen "leave by" notes: `places-travel.ts` (a block's place = its `location`, else title, else Home). Agents: read `/api/assistant/places` (no coordinates), action `save_place` (address geocoded server-side in `geocode.ts`) |

Cross-cutting pure helpers: `wall-clock.ts` (browser-side date/time → ISO conversion for forms — **mandatory** for any date+start+end form, see lessons #10).

Note the naming convention: `src/lib/<tool>.ts` = **pure helpers** (no DB, importable anywhere); `src/lib/services/<tool>.ts` = **server-only DB access**. Same basename, different layer.

Cross-tool links (all via nullable FKs with `onDelete: SetNull`, except HabitEntry which cascades):
- `DoItem.projectId` / `DoItem.habitId` — tasks belong to projects; habits spawn linked tasks.
- `TimeEntry.doItemId` / `TimeEntry.habitId` — timers started from a task or habit.
- `CalendarItem.sourceTool` / `sourceRefId` — calendar blocks created from other tools; completing a block syncs back to the linked item (`calendar/actions.ts`).

Other key entry points:
- Hub page: `src/app/app/page.tsx` (layout top to bottom: short header → `_components/glance-row.tsx` (time, habits, week streak, phone, money tiles + game caption) → plan card led by a large Now/Next block with the "behind" line inside → one `_components/for-you-list.tsx` card holding every small ask as a row that opens in place; new hub asks go in that list, not as their own card; fetches + composes; sections/icons/derive live in `_components/`, suggestion engine in `_lib/hub-prompts.ts`, today digest in `_lib/daily-digest.ts`, "data stopped arriving" card from `src/lib/data-freshness.ts` via `_components/stale-data-data.ts`).
- Shared app-level UI lives in `src/app/app/_components/` (icons, start-timer button, hub sections, **global running-timer bar**, **mobile bottom tab bar + More sheet**, **"+" quick-capture sheet** (`quick-capture.tsx`), `use-body-scroll-lock.ts`).
- App layout (`src/app/app/layout.tsx`): renders sidebar/tab bar/timer bar and a reflection badge read — **anything awaited here runs on every page; reads here must never throw** (wrapped in try/catch, keep it that way).
- Health probe: `src/app/api/health/route.ts` — live commit sha, DB reachability, reflect-table presence. First stop when production misbehaves.
- Viewer context: `src/lib/viewer-context.ts` — **read this before touching auth-adjacent code** (see below).
- Teller bank linking: `src/lib/teller.ts` (API client), `src/lib/services/finance/teller-sync.ts`, webhook at `src/app/api/teller/webhook/route.ts` (verified via `src/lib/teller-webhooks.ts`).
- Statement import: `src/lib/statement-import/` (CSV + PDF parsers; `pdf-text.ts` extracts text).
- Privacy UI: `src/app/app/privacy-panel.tsx` + `privacy-actions.ts` (finance visibility + demo workspace). The old PIN app lock was removed (2026-11) — it never actually gated pages.
- Token-authenticated routes (assistant bearer, location ingest, cron) share the constant-time `bearerMatches` in `src/lib/bearer.ts`.
- Assistant surface: `src/app/app/assistant/page.tsx` (human-readable snapshot) + `/api/assistant/{snapshot,capabilities,actions/preview,actions/execute,actions/history}` route handlers — every route re-checks `auth()` itself (the proxy matcher excludes `/api`); audit trail lives in `src/lib/services/assistant-audit.ts`. The hub's "Added for you today" card (`_components/agent-added-*.ts(x)`, undo rules in `src/lib/assistant-undo.ts`) lists today's executed agent actions and can take back the ones that created something (audit status → `undone`).
- @mention / @insight capture: `src/lib/mention-parser.ts` (pure) → `src/lib/mention-processor.ts` (orchestrator), called from time/calendar/reflect/do/projects actions; suggestions API at `src/app/api/rolodex/mention-suggestions/route.ts`.
- iPhone app: `docs/ios-app.md` — Capacitor shell (`capacitor.config.ts`, `ios/`, `native-shell/`) that loads the live site; `src/lib/native-app.ts` detects it by user agent (Google sign-in is hidden there). Apple Health in the app: `_components/native-health-sync.tsx` → `/api/apple-health/app` → `src/lib/health-confirmations.ts` (rules in `health-sync.ts`; workouts/meditation join "Did these happen?"). Ordinary PRs reach it on deploy; native changes need an Xcode build. Native pieces (lock-screen timer, widgets, answerable notifications, phone calendars + contacts, Share) talk to `/api/device/*` with a signed device token, linked by `_components/native-bridge.tsx`; see the "Native pieces" section of `docs/ios-app.md`. Phone calendar events are the read-only pseudo feed `phone` (`services/phone-calendar.ts`); month + agenda view at `/app/calendar/month`.
- Phone app use, the pause and the app lock (Instagram stays shut until the day's picked tasks are closed, the top 3 on Today when none were picked, or while a work timer runs): `docs/phone-app-use.md`; rules in `src/lib/phone-nudges.ts` and `src/lib/app-lock.ts`, event log only. Both screens lead with Mini Josh's phone mood and the minutes until he drops a step (`pause/mini-josh-state.tsx`, streamed under Suspense so the pause never waits; `phoneMood` / `nextPhoneMood` in `src/lib/mini-me.ts`). Under the fact sits one quote from `src/lib/action-quotes.ts` (action and growth quotes, themed; no recorded source shows as "Credited to"; a new one each pause today, gentle ones on a low day); the same list puts a quote on Today's Mini Josh card once he's Drifting or worse and on the low-day card (`Quote` in `@/components/ui`).
- Phone setup lives where the feature is used, not in Settings: Today's "Finish setting up your phone" card (`_components/phone-setup-card.tsx`, rules in `src/lib/phone-setup.ts`), place suggestions saved on Today, offers on Calendar / Rolodex / Time, shared bridge calls in `_components/phone-actions.ts`. **New permissions or integrations must be offered in context and show results on Today or their tool page; Settings (grouped collapsible rows with status lines, `settings/settings-row.tsx`, anchors opened by `settings-hash-opener.tsx`) is only for changing things later.**
- Mini Josh (`/app/me` + Today's `_components/mini-me-card.tsx`, owner only): a toy-style character whose mood follows the day. He lives in his room: a routine (`src/lib/mini-me-routine.ts`) puts him at a station from real life (running timer → desk / 3D printer / woodshop / bean bag; a watched app open → scrolling on his bed; 9:30 PM to 4:30 AM → asleep in the double bed), otherwise he walks a free-time loop of the stations he has, with more scrolling breaks as phone time grows. His GLB is rigged (arm/leg pivots, `prop_*` nodes) and `room-live-scene.ts` holds the poses. **`src/lib/mini-me-scenes.ts` is the one list of his places**: per scene its stations, the hub every walk passes through, camera views, what a tap on a piece does, and the movable pieces and spots; a new scene, station or movable part is one entry there plus the art. `src/lib/mini-me-footprints.json` holds the measured box of every piece (rewrite it with `node scripts/mini-me-footprints.mjs` after any art rebuild), and `tests/mini-me-scenes.test.ts` checks the list against it on every push: lanes keep clear of furniture and no arrangement the app can save puts one thing inside another or in his way (`layoutProblem`; boxes err toward saying no). Nothing may pass through anything: seats sit him on top (he hops on and off, desk chairs roll back first via a station's `pull`), sleepers lie with the body on the mattress and the head on the pillow, joined by the neck (`SLEEP_DROP` raises the head from the body), the cover comes up to the waist as a hollow `sleep_lump_*` each (only the legs are hidden; an empty side shows `sleep_flat_*`), and every layout or pose change is re-run through the clip test in project files `aucosto/mini-me/clip-test/` (Blender overlap audit of the scene + a headless walk of every pose and route). Tasks (2 parts) and habits (1 part per day) earn parts too; parts build stations (`printer`, `woodshop`, kind "station" in `SHOP_ITEMS`), and tasks/habits done after a station is built make things for the shelf over his bed (`deriveWorkshop`, `made_*` nodes); page section `me/_components/build-room.tsx`. He also changes place and clothes: the routine returns a `scene` (room, office, car, park; one GLB each, `public/mini-me/<scene>.glb`, made by `scenes.py` in project files) and an `outfit` (PJs from 8:30 PM, workout clothes for runs/stretches, else the fit picked in his closet: fits are shop items of kind "fit", the pick is a `mini.fit_worn` event, newest wins). Office = work place by location, or a work timer on a weekday 8 to 5:30 that isn't Dash; car = commute/drive timer or a location leave in the last 45 min; park = runs and walks (Arlo on dog walks). Ana lives there too (room scene only): she reads on her side of the bed by day and sleeps 9:30 PM to 6:30 AM (`anaActivity` / `ANA_LABEL` in mini-me-routine.ts, `routine.ana`; her own `ana.glb` / `ana-sleep.glb`, materials named `ana_*` so fits never recolour her, placed by `ANA_SPOT` in room-live-scene.ts; one line in the Right now card). His partner sees a read-only Mini Josh card at the top of Home (Josh chose this for accountability, phone minutes included): mood, what he's doing, watched-app minutes; `home/_components/partner-mini-josh.tsx`, streamed under Suspense, partner role only, money left out. The scene recolours clothes by material name (`FITS` in room-live-scene.ts). Phone time on watched apps sets the mood (Bright, Good, Drifting, Zoned out, Running on empty: tired, never gross); sleep, steps, meals (`health.meal_logged`, "I just ate"), a "🪥 Brush teeth" habit, focus habits missed twice and money in Needs you each add a sign in his room; one fact + one fix. Levels from things done (event-day rows), never down; unlocks change his room. Focus project + parts shop: a focus timer builds a drone (25 min off watched apps = 5 parts, a watched-app open drops it), parts buy room items and outfits, one `mini.item_bought` event each (tool `mini`, service `services/mini-me.ts`, rules `src/lib/mini-me-focus.ts`). Rules `src/lib/mini-me.ts`, moods + which room pieces show `src/lib/mini-me-look.ts` (all tested), loader `src/lib/mini-me-data.ts`. Art is made in Blender from code (scripts in project files `aucosto/mini-me/`) and lives in `public/mini-me/`: a WebP per mood and outfit for Today, a meshopt GLB per mood plus `room.glb` whose switchable pieces are named nodes; his page loads them in three.js (`me/_components/room-live-scene.ts`, dynamic import, picture fallback). How the room is drawn: `me/_components/room-picture.ts` (one off-screen picture finished with contact shadows, glow and true paint colours; falls back to the plain render on a device that can't) and `me/_components/room-surfaces.ts` (wood grain, weave, wool, plaster, grass by material name, in the shader; a new material needs a line there); the light and the backdrop follow the hour (`roomLight().time`: dawn, day, golden, night; `LIGHTS` in room-live-scene.ts). The small pictures on Today are drawn from this same room code. Page layout: room (camera starts close and follows him; chips over the room pick Him / Whole room / set views per scene / From above; pinch, the − and + buttons or ctrl+wheel zoom, drag turns it, double tap finds him, Photo saves the frame; tapping a thing in the room gets a reaction, sends him there for a short visit (same walk routes as his day, so the clip test covers them) or, on the window, flips day and night for a peek; a Rearrange chip lets the plant, lamp, telescope, stool and shoes trade spots: tap one, rings show where it fits, the new arrangement is one `mini.layout_set` event, newest wins; all in `me/_components/mini-josh-live.tsx` + the handle from `buildLiveRoom`), Mood/Parts/Level tiles, one "Right now" card (activity, one fact + fix, focus project), then a Segmented switch `me/_components/mini-tabs.tsx`: Today (vitals), Build, Closet (`build-room.tsx` `part`), Unlocks. Fixes and buying in `me/actions.ts`. No DB change.
- Your day (`/app/day` + a For you row on Today, owner only): the phone's stops, named and logged with a tap; rules `src/lib/day-stops.ts`, loader and answers `src/lib/day-recap.ts`, store `services/stops.ts` (event log, exact spots deleted after 30 days unless confirmed), agent read `GET /api/assistant/stops` (never coordinates). Stops Aucosto is sure about that go unanswered log themselves the next morning (`autoLogSureStops` in day-recap.ts, on Today's load and the morning cron; marker event `location.stops_auto_logged`) and are listed in "Filled in for you" with Undo. The phone sends stops only while its own switch is on. See the end of `docs/location-signals.md`.
- Tell Aucosto (the first in-app model call): the "+" sheet's ✨ row opens `_components/tell-panel.tsx`; a plain-words note goes to Claude (`src/lib/tell-aucosto-model.ts`, Fable 5.2 by default, `TELL_AUCOSTO_MODEL` overrides, structured output + server-side refusal fallback) and comes back as rows the owner ticks (`src/lib/tell-aucosto.ts`: schema, prompt, row rules, tested). Add runs each row through `executeGatedAction` as actor "Tell Aucosto" (time entries, habits, tasks, Home list items, purchase suggestions only), so rows are audited and undoable from Today's "Added for you today". Owner only; hidden until `ANTHROPIC_API_KEY` is set in Vercel.
- PiP mini timer: `src/components/pip-timer-widget.tsx` (Document Picture-in-Picture, desktop Chrome only), launched from the timer bar.

## Stack (all bleeding-edge — verify, don't assume)

- **Next.js 16.2** (App Router, Turbopack, React 19.2)
- **Prisma 7** (`prisma-client` generator → `src/generated/prisma/`, requires explicit driver adapter at client construction)
- **Auth.js v5 beta** (Credentials + JWT sessions; Prisma adapter present so adding OAuth later is a no-migration change)
- **Tailwind 4** (CSS-based config in `globals.css` via `@theme inline`; no `tailwind.config.*` file)
- **Supabase Postgres + `@prisma/adapter-pg`**. `DATABASE_URL` is the transaction pooler (runtime); `DIRECT_URL` is the session pooler (used only by `prisma migrate` — the transaction pooler can't run prepared statements). Both live in `.env` and are read in `prisma.config.ts`.
- **Pino** for structured JSON logging. **Vitest** for unit tests (`tests/`).

Three Next.js 16 / Prisma 7 gotchas that bit during scaffolding and will bite again:

1. `middleware.ts` is renamed to `proxy.ts`. Must export `proxy` or a default function — destructured re-exports may not be detected.
2. Prisma 7 does **not** accept `url = env("...")` in `schema.prisma`. The URL lives in `prisma.config.ts`, and the runtime client requires a driver adapter (`new PrismaClient({ adapter: new PrismaPg({ connectionString }) })`).
3. Tailwind 4 uses `@import "tailwindcss"` and `@theme inline` blocks — no JS config file to edit.

## Commands

```bash
npm run dev          # Next.js dev server (Turbopack) on :3000
npm run build        # production build (also runs type/lint checks)
npm run lint         # eslint
npm test             # vitest run — runs once
npm run test:watch   # vitest in watch mode
npm run db:migrate   # prisma migrate dev — creates/applies migrations
npm run db:generate  # prisma generate — regenerates src/generated/prisma
npm run db:seed      # tsx prisma/seed.ts — upserts the single user from SEED_USER_* env vars
npm run db:studio    # prisma studio GUI
npm run smoke        # non-destructive smoke verification
npm run smoke:demo   # destructive demo-fixture load for seeded user
npm run setup-hooks  # install the git pre-push type-check hook (run once after cloning)
```

## Pre-push hook

Run `npm run setup-hooks` once after cloning to install the git pre-push hook.
The hook runs `prisma generate && tsc --noEmit` before every push and blocks the
push on any type error — preventing bad deploys from ever reaching Vercel.

`tsx` scripts (seed, `scripts/*.ts`) do **not** auto-load `.env` — run via `tsx --env-file=.env ...`. Maintenance/diagnostic scripts live in `scripts/` — each has a header comment explaining what it does and when to run it. Notable: `check-reflect.ts` (post-migration health check), `create-reflect-table.sql` (idempotent fallback if the reflect migration is stuck), `shift-times.ts` (repair timezone-shifted timestamps, dry-run by default).

To reset the dev DB: `prisma migrate reset` (truncates the Supabase DB and replays migrations). Follow with `db:seed` to recreate the single user.

### Migration workflow (and recovery)

1. Add/edit `prisma/schema/<tool>.prisma` → `npm run db:migrate` (uses `DIRECT_URL`; also regenerates the client). **Verify it ran:** `src/generated/prisma` timestamps must change — if they didn't, the run failed before applying (see `docs/lessons.md` #1).
2. If a checked-in migration is stuck (table missing but migration recorded as pending), apply its SQL manually (psql with `DIRECT_URL`, the Supabase SQL editor, or `npx tsx --env-file=.env scripts/apply-sql.ts <file.sql>`), then `npx prisma migrate resolve --applied <migration_name>` so Prisma records it, then `npm run db:generate`.
   ⚠️ **`prisma migrate dev` currently demands a full reset** — the DB's recorded migrations diverge from `prisma/migrations/` (a migration applied remotely was never checked in). NEVER accept the reset (it truncates live data). New tables go in via idempotent SQL + `apply-sql.ts` (template: `scripts/create-push-whoop-location.sql`, named to match what `prisma migrate` would generate) followed by `npm run db:generate`.
3. Verify with the matching health-check script (`scripts/check-reflect.ts` is the template).

`DATABASE_URL` = transaction pooler (runtime; can't run prepared DDL); `DIRECT_URL` = session pooler (migrations only).

## Architecture

### Auth split (load-bearing — don't merge these)

- `src/auth.config.ts` — **edge-safe** Auth.js config. No DB, no bcrypt, no providers with secrets. Holds the `authorized`/`jwt`/`session` callbacks. Imported by `src/proxy.ts`.
- `src/auth.ts` — full config. Adds `PrismaAdapter` and the `Credentials` provider (which calls bcrypt + Prisma in `authorize`). Imported by Server Components, Server Actions, and the `/api/auth/[...nextauth]` route handler.

`proxy.ts` runs the `authorized` callback at the edge for every non-static request (matcher excludes `/api`, `_next/static`, `_next/image`, `favicon.ico`). It redirects unauthed `/app/*` requests to `/login` and bounces logged-in users away from `/login`.

`session.user.id` is set by the JWT/session callbacks and typed via `src/types/next-auth.d.ts`. Every server-side data access path filters by userId — never trust a `userId` from form data.

### Viewer context, demo mode, and finance visibility

`src/lib/viewer-context.ts` wraps `auth()` and is the entry point app pages should use for "who is looking at this". It returns `{ ownerUserId, effectiveUserId, financeVisible, isDemoMode, ... }`:

- **Demo mode**: the owner has an optional shadow "demo workspace" user (`src/lib/demo-workspace.ts`, populated by `smoke:demo`). When the `aucosto_demo_mode` cookie is set, `effectiveUserId` becomes the demo workspace's id — all services then read/write demo data. **Pass `effectiveUserId` (not the session id) to services from app code.**
- **Finance visibility**: `User.financeVisible` hides finance from nav, hub, and routes. Mutations live in `src/app/app/privacy-actions.ts`.
- **Session routes must use `effectiveUserId` too** — an API route that reads `session.user.id` directly leaks real data into demo mode.
- **Sign-in throttle**: `src/auth.ts` refuses credentials after 10 failed attempts in 15 minutes, counted from `user.login_failed` events.

`src/lib/server-action.ts` exports `withViewer(handler)` (any tool) and `withFinanceUser(handler)` (adds the `assertFinanceVisible()` privacy gate) — wrappers that resolve the viewer and translate thrown errors into `{ ok: false, error }`. Actions using the `useActionState` `{ error?: string }` contract instead call `resolveActiveUserId()` directly — don't add per-file `requireUserId()` helpers.

### Schema layout (multi-file)

The Prisma schema is **split per tool** under `prisma/schema/`: `core.prisma` holds `generator`, `datasource`, and shared models (User, Account, Session, VerificationToken); each tool gets its own file. Prisma 7 merges every `.prisma` file in the directory; `prisma.config.ts` points `schema: "prisma/schema"`. Cross-file relations work.

**Model naming**: prefix tool-owned models with the tool name (`TimeEntry`, `FinanceTransaction`). Reserves grep-ability and prevents collisions as tools multiply.

### Service layer (the chokepoint)

**Tool data access goes through `src/lib/services/<tool>.ts`, never directly through `prisma.<model>.*`** outside the service. (Exceptions: `viewer-context.ts` reads the User row, `auth.ts` does the credentials lookup, `demo-workspace.ts` manages the shadow demo user, and the health probe pings the DB — all infra, not tool data.) This is the single most important architectural rule for keeping tools decoupled. Cross-tool orchestrators (`mention-processor.ts`, `assistant-snapshot.ts`, `assistant-action-executor/`) live in `src/lib/` but compose **only service functions** — no direct prisma there either.

What lives in a service:
- Typed functions that take `userId` as first arg and call `requireCan(userId, "<tool>", "read"|"write")` at the top.
- `import "server-only"` to prevent accidental client-component import.
- Mutation functions call `recordEvent({ userId, tool, type, refId?, meta? })` after the DB write succeeds.

**Page speed:** in production every database trip costs ~10-20 ms, so a page's reads must start together (one `Promise.all`, chaining only the reads that need another's answer), never one `await` after another; Today, Time and Calendar are the templates. Hot shared reads (task list, running timer, habits, calendar range, event-log reads, viewer context) are wrapped in `memoPerRequest` (`src/lib/request-memo.ts`): repeat calls with the same arguments in one render share a query, and `recordEvent` clears the memo. Don't await slow outside calls (feeds, APIs) before rendering; use `after()`. Event reads by type also filter on the tool (`src/lib/event-tool.ts`, a test checks every `recordEvent` call agrees) so they use the `(userId, tool, at)` index; a type whose prefix isn't its tool needs a line in that map. The browser keeps a visited page for 30 seconds (`staleTimes` in `next.config.ts`), so a write must go through `revalidatePath`, `router.refresh()` or `recordEvent` (LiveRefresh picks it up) to show elsewhere. Event reads by type (`listEventsOfTypeSince`, `findLatestEvent` without a refId) asked in the same tick are sent together as a few queries (`src/lib/event-batch.ts`), so start them together and don't hand-merge them; a narrower read can take its answer from a wider one already on its way with `pendingRequestRead`. All-tool reads that don't score phone, location or health rows pass `leaveOutDevices` to `listUsageEvents`: those rows are most of the log. Don't add a `loading.tsx` under `src/app/app`: React holds a page back about 0.3 s after showing a fallback, so `_components/page-stage.tsx` keeps the old page up and shows `page-skeleton.tsx` only when the next one takes over 250 ms.

When a service grows past ~600 lines, split it into a directory with an `index.ts` barrel — `finance/`, `habits/`, and `do/` are the templates.

Why: when Tool B needs Tool A's data, it imports from `@/lib/services/<a>` — never from Prisma. Schema changes inside A don't silently break B.

### Authorization (`src/lib/auth/can.ts`)

`can(userId, tool, action)` is the single permission check. V1 returns true for any authenticated user. Services call `requireCan(...)` which asserts the userId is a string or throws `AuthorizationError`.

The `Tool` union currently covers `time`, `finance`, `calendar`, `events`, `do`, `habit`, `projects`, `reflect`, `rhythm`, `rolodex`, `insight`, `home`, `household` and the integrations — see `src/lib/auth/can.ts` for the authoritative list. New tools must be added to the union before their service can call `requireCan`; never borrow another tool's name (that's how partner-scoped permissions would leak later).

Adding partner-with-finance-read-only later is **one edit to `can.ts`** — service callsites don't change.

### Event log (`src/lib/services/events.ts`)

A single `Event` table that every tool writes to on meaningful mutations. Schema: `{ userId, tool, type, refId?, meta JSONB?, at }`. Indexed on `(userId, at)` and `(userId, tool, at)`.

- `type` convention: `"<tool>.<verb>"` — e.g. `"time.started"`, `"finance.imported"`, `"habit.logged"`.
- `refId`: id of the originating row when applicable. `meta`: small JSON for extras — not whole rows.
- `recordEvent` stamps `meta.actorUserId` (a household partner acted, via `runAsActor`) and `meta.via = "agent"` (an external agent wrote it through the assistant API with a bearer key, via `runAsAgent` in `src/lib/actor.ts`). The usage page depends on both.
- **Every new event type needs a human-readable label in `src/lib/event-types.ts`** (the activity widget renders from it; it's deliberately not server-only).

Not transactional with the originating mutation at V1 (acceptable trade-off for personal use).

### Logging (`src/lib/logger.ts`)

Pino, JSON output, ISO timestamps. `logger` is the base logger; `getRequestLogger()` returns a child logger pre-bound to the current `x-request-id` (set by `src/proxy.ts` and propagated via `next/headers`). Use the request logger from Server Components / Server Actions; the base logger is fine from services.

### Widget registry (how new tools are added)

`src/lib/widgets/index.tsx` exports `widgets: WidgetDescriptor[]` — currently calendar, time, do, habits, finance, activity. Each `Widget` is an async Server Component that resolves the viewer itself and fetches via the service layer. The hub (`src/app/app/page.tsx`) renders the registry.

Pattern for adding a new tool, e.g. `meals`:

1. Add `prisma/schema/meals.prisma` with the model(s) → `npm run db:migrate`.
2. Add `"meals"` to the `Tool` union in `src/lib/auth/can.ts`.
3. Create `src/lib/services/meals.ts` (`import "server-only"`, every fn calls `requireCan`, mutations call `recordEvent`); add event labels to `src/lib/event-types.ts`.
4. Create `src/app/app/meals/` with `page.tsx` (opens with `<PageHeader title="…">`, title = the nav label — see "Shared UI"), `actions.ts` (all `"use server"`, gated by viewer context / `auth()`, delegating DB ops to the service), and any client components.
5. Create `src/lib/widgets/meals.tsx` exporting an async Server Component using `<WidgetCard name="..." href="/app/meals">`. Read via the service.
6. Register it in `src/lib/widgets/index.tsx`. Add it to the nav model (`src/app/app/_components/nav-model.tsx`, shared by the sidebar and the phone's More sheet).
7. Add `tests/meals.test.ts` for any meaningful pure logic.

### Server Actions pattern

Each tool's mutations live in a co-located `actions.ts` with `"use server"`. Conventions:

- Always resolve the viewer first (`getViewerContext()` / `withFinanceUser` / `await auth()`) and bail if absent.
- Validate input with `zod` before delegating to the service.
- **Delegate DB writes to `src/lib/services/<tool>`** — don't touch `prisma.X` from an action.
- After writes, call `revalidatePath("/app")` AND `revalidatePath("/app/<tool>")` so both the widget and the tool page refresh.
- Forms wire up via `useActionState` with state-shaped returns (`{ error?: string }` or `{ ok: true, ... } | { ok: false, error }`).

Decision: **Server Actions stay for the UI**; future agent endpoints will be route handlers under `/api/tools/<tool>/<op>` that call the **same service functions**. The service layer is the unification point, not the HTTP surface.

### Money conventions

**Money is stored as integer minor units (cents for USD). Never `Float`.** Sign: negative = debit / outflow, positive = credit / inflow. Parsers emit cents; display layers divide by 100. `FinanceTransaction.currency` defaults to `"USD"`.

### Time / timezone

Timestamps are stored in UTC. Display-side, the **server runtime is pinned to the owner's timezone** via `src/instrumentation.ts` (sets `process.env.TZ`, default `America/Los_Angeles`, override with `APP_TIMEZONE`). This makes server-rendered `toLocaleX(...)` calls and day/week-boundary math (`startOfToday`, timeline windows, gap detection) agree with what the browser renders — without it, Vercel's UTC servers shift every displayed time. **The zone follows the owner's phone:** `_components/zone-sync.tsx` reports it (phones only, never computers), it is saved in `User.timezone` ("UTC" = home) and `applyServerZone` (`src/lib/server-zone.ts`) sets `process.env.TZ` in `getViewerContext`, `resolveAssistantAuth`, the crons and the token routes (`ensureOwnerZone`). A new entry point that does day math must do the same. Past days are read in the current zone too; date-only values are saved at noon so they don't slip a day. No date library is bundled — plain `Date` + `toLocaleX(...)` with explicit options. If formatting needs grow (e.g. multi-timezone), install `date-fns` and thread `User.timezone` through instead.

### Shared UI (one look for every page)

Presentational components in `src/components/ui/`, imported from the `@/components/ui` barrel (server-safe; `SegmentedButtons` carries its own client boundary):

- `PageHeader` — the top of every tool page: title, optional eyebrow / subtitle / `actions` / `backHref`.
- `AddButton` — the one "+ New …" button, in PageHeader `actions` (`PageAddButton` wraps it for header buttons that open a page's form).
- `Segmented` (links, URL carries the choice) / `SegmentedButtons` (in-page state) — every view switch, range picker and filter row. Style constants (`segmented*`) are exported for custom tracks like the calendar's.
- `SectionLabel` (or `sectionLabelClass` on a `<summary>`) — small uppercase group labels.
- `StatGrid` + `StatTile` — rows of number tiles (`stat*` constants for tiles with extra content, e.g. Today's glance row).
- `Card` — the standard content surface (`padding`, `tone`); `EmptyState` — what a page or section shows when empty.
- `TaskRow` + `TaskCheck` (+ `TaskMeta`, `DueChip`) — every task line: round check (`checked`; `as="span"` when the parent is the control, else a button that takes `type="submit"` / `onClick`), title (done = struck + faint), `meta` under it, `trailing` slot; `onTitleClick` / `titleHref` / `body` (inline edit), `size` md (Do List) / sm. `DueChip` is the one date look ("due Fri", overdue in --attention, start day, repeat, or a `label`). The Do List card is the reference.
- `ProjectChip` — a project named beside something else: dot + name, quiet; `id` links to the project (`linked={false}` inside a link/button), `color` = the project's own colour else `categoryColor(name)`.
- `PersonAvatar` (sm / md / lg, tint of `categoryColor(name)` + initial) and `PersonChip` (avatar sm + name, `id` links to Rolodex) — every person reference; whole-person rows use `PersonAvatar size="md"`. `PageHeader leading=` puts the lg avatar on a person page.

Rules: page title = its nav label (`nav-model.tsx`), never a live number; the eyebrow never repeats the title; one AddButton look in the header; one Segmented for views/ranges/filters; SectionLabel for small uppercase labels; StatGrid/StatTile for number tiles; no page-level narrower centred column (pages use the layout's width); text sizes from the scale 0.625 / 0.6875 / 0.75 / 0.8125 / 0.875 / 1 / 1.125 / 1.25 / 1.5 / 1.875 rem. `tests/ui-cohesion.test.ts` enforces the header + title rules and ratchets hand-written uppercase labels, off-scale sizes, hand-drawn task checks / struck titles, hand-drawn initial avatars and banned button words — lower its ceilings when you convert more, never raise them.

One word per action (button and link labels): **Undo** takes back something done (by the person, the app or an agent; never "Take back", "Put back", "Revert"); **Not now** closes an offer that may come back; **Skip** passes on one item in a list of asks; **Dismiss** discards a suggestion for good; **Hide** stops showing this kind of thing; **Close** just closes a popover or sheet. No em dashes in labels.

### Shared color palette

`src/lib/time-categories.ts` is the single color system. `categoryColor(name)` resolves preset time categories (work, reading, exercise, …), linked-tool colors (`"do"` green, `"habit"` teal, `"calendar"` rose), and stable hash-based colors for any custom string. **Everything colored uses it**: time chips/insights, calendar item dots and timeline blocks (`calendarItemColor` in calendar derive), habit cards (via `Habit.bucket`, which doubles as the color key), Do bucket pills, hub progress indicators. Don't introduce ad-hoc colors — pass a category/bucket string through `categoryColor`.

### Mobile layout system (bottom stack + touch)

Three fixed elements share the bottom of the viewport, coordinated by CSS variables in `globals.css`:

- `--mobile-tabbar-height` — 3.25rem under `lg`, 0 on desktop.
- `--timer-bar-height` — published via a `<style>` tag by the timer bar **only while it renders**, so offsets collapse when no timer runs.
- z-index ladder: tab bar **40** → timer bar **41** → (42 free; the old page FABs were removed — the tab bar's centre "+" is the one floating add button, and tool pages put a `PageAddButton` in their header) → modal backdrops **50**. New bottom-pinned elements must join this ladder and offset with `calc(var(--mobile-tabbar-height) + var(--timer-bar-height) + var(--safe-area-bottom))`.

Touch affordances: hover-revealed controls add `[@media(pointer:coarse)]:opacity-100`; `btn-icon`/`btn-ink`/`btn-ghost` grow to ≥2.5rem targets under `pointer: coarse` via `min-*` (desktop untouched); `.field` inputs are ≥1rem under 640px (iOS zoom prevention). Safe-area insets need the `viewport-fit=cover` export in `src/app/layout.tsx`. Modals: bottom sheets on mobile, centered on desktop (`.calendar-modal*`); every modal calls `useBodyScrollLock` (reference-counted) and any modal nested in an animated section should portal to `document.body` (see lessons #6).

### Error handling — degrade, don't die

The pattern, learned the hard way (two production outages — `docs/lessons.md` #2–#4):

- **Service reads that power cosmetic UI return empty on failure** (log unexpected errors via `console.error`), never throw. See `src/lib/services/reflect.ts`.
- **Missing-table guards match Prisma error codes** (`P2021`; `P2010` + 42P01 in meta), not message strings — the pg adapter rewrites messages.
- **Layout-level awaits get their own try/catch** regardless of service guarantees — `src/app/app/layout.tsx` runs on every page.
- Server actions return `{ error }` state for form errors; writes stay strict and throw.

### Known technical debt

- **Reflect service uses `$queryRaw`** (`src/lib/services/reflect.ts`): the DailyReflection model was authored in an environment that couldn't run `prisma generate`, so the generated client predates it. Once `npm run db:generate` has run with the current schema, the raw queries can be swapped for `prisma.dailyReflection.*` without changing callers. Until then: every date parameter needs an explicit `::date` cast, and **never** do parameterized date arithmetic (lessons #2).
- **Raw-SQL tables outside migrations**: rolodex, captured insights, work, time categories/people/calendar links, project board/planning, calendar category/recurrence, habit windows and the assistant audit table were created by runtime DDL that has been removed (2026-11). Their schema of record is `scripts/consolidate-runtime-ddl.sql` (applied to production 2026-11-03). **Never add request-time DDL** — new tables go in an idempotent `scripts/*.sql` file applied with `apply-sql.ts`. A fresh DB needs that file applied after the migrations. Still to do: re-baseline migrations and move these services to the typed client (lessons #11).
- `origin/nextjs-rewrite` is a stale branch.

### Per-request DB client

`src/lib/prisma.ts` is a **lazy** global singleton (dev-mode protected against HMR re-instantiation): the client is constructed on first property access, so importing the module — and therefore `next build`'s page-data collection — never requires `DATABASE_URL`. **Services** `import { prisma } from "@/lib/prisma"`; app code does not. Do not `new PrismaClient()` anywhere except in scripts where a one-shot is desired.

The Prisma client is imported from `@/generated/prisma/client` (output dir, gitignored), not from `@prisma/client`.

### Server Component time-purity caveat

ESLint enforces `react-hooks/purity` even in async Server Components — `Date.now()` / `new Date()` directly in a component body fail lint. Pattern: branch on the running state (which doesn't need "now") and only fall through to time-math on the completed-only path. See `src/lib/widgets/time-tracker.tsx`.

## Rhythms (the connective tissue, not a tool)

Rhythms have no dedicated page. They live entirely on the hub as smart,
time-of-day contextual cards (`src/app/app/_components/rhythm-hub-card.tsx`,
a `"use client"` component that gates on the **browser's** local hour):

- **Morning check-in** (05:00–10:00): log wake time → `RhythmSession` of type
  `wakeup` with `metadata.wakeTime` + carried-over `metadata.sleepMinutes` →
  morning-habit chips (`dayPart = "morning"`) → "Done with morning" ends the
  session and the card disappears for the day.
- **Bedtime check-in** (21:00–05:00): reflection nudge + "Going to bed" opens a
  `sleep` session; the morning side closes it (or the sleep-backfill card does).

Service: `startMorning` / `completeMorning` / `getTodayMorning` /
`listRhythmSessionsBetween` in `src/lib/services/rhythms.ts`. The morning wake
time also seeds the time tool's "since you woke up" gap baseline, and sleep /
morning sessions render as read-only context blocks on the calendar timeline.

## Integrations

### Whoop (implemented, activates with credentials)

OAuth connect lives at Settings → Whoop; hidden guidance shows until `WHOOP_CLIENT_ID`/`WHOOP_CLIENT_SECRET` are set (create the app at developer.whoop.com with redirect URL `<host>/api/whoop/callback`). While today's wake is uncaptured, the hub calls `getWhoopMorningPrefill()` (v2 sleep + recovery, tokens auto-refresh) and the morning card one-tap confirms Whoop's wake time, carrying its scored sleep minutes into `RhythmSession.metadata`. Editing the prefilled time drops the Whoop sleep duration on purpose. Raw Whoop records are never stored.

### Web Push (implemented)

`public/sw.js` is push-only — **never add a fetch/caching handler**. Nudges are sent by `/api/cron/nudges` (vercel.json crons — each slot has one UTC line per US offset, Pacific to Eastern, and the route sends only on the line whose local hour matches `NUDGE_LOCAL_HOURS` in `src/lib/nudge-timing.ts`; a test keeps vercel.json in sync), each skipped when the thing it nudges for already happened. iOS only delivers pushes to the installed home-screen app.

### Location signals (implemented)

Arrive/leave events at named places via `/api/location/ingest` — see `docs/location-signals.md` for the iOS Shortcuts setup. Deliberately not a tracker; keep raw coordinates out of the assistant snapshot.

## Environment

`.env` (gitignored) holds `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, the `SEED_USER_*` triplet, and (optional) Teller credentials: `TELLER_ENV`, `TELLER_APPLICATION_ID`, `TELLER_WEBHOOK_SIGNING_SECRETS`, `TELLER_CERT_PEM`, `TELLER_PRIVATE_KEY_PEM`. Linked-account access tokens are encrypted at rest using `AUTH_SECRET` (`src/lib/secrets.ts`). Changing the seed password requires re-running `npm run db:seed`.

Optional: `LOG_LEVEL` overrides the Pino level (defaults to `debug` in dev, `info` in prod). `APP_TIMEZONE` overrides the server timezone pin (defaults to `America/Los_Angeles`; set **unconditionally** in `src/instrumentation.ts` because Vercel presets `TZ=UTC`).

Sign-in: email + password always; Google when `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` are set (invite-only, see `docs/household.md`).

Integration env (all optional — each feature degrades cleanly when unset, but **production needs them in Vercel too**): `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` (Web Push), `CRON_SECRET` (authenticates `/api/cron/nudges`; Vercel sends it as the Bearer token automatically), `LOCATION_WEBHOOK_SECRET` (location ingest bearer token), `WHOOP_CLIENT_ID` / `WHOOP_CLIENT_SECRET` (Whoop OAuth).

## Tests

Vitest, `tests/` — pure-logic coverage (derive functions, parsers, summaries, webhook verification, dedup). When adding logic that can be expressed as a pure function, extract it (`_lib/derive.ts` or `src/lib/*.ts`) and test it there.

DB-backed integration tests live in `tests/integration/` and run via `npm run test:integration` (separate config `vitest.integration.config.ts`; loads `.env`, stubs `server-only`, runs serially against the dev DB with throwaway users). Currently covers finance import dedup. `npm run smoke` remains the quick non-destructive data-layer check.

## Doc lookup

Before using a Next.js feature, grep `node_modules/next/dist/docs/` first. Frequently needed:
- `01-app/01-getting-started/15-route-handlers.md`
- `01-app/01-getting-started/07-mutating-data.md` (Server Actions, async `cookies()`, `revalidatePath`, `redirect`)
- `01-app/01-getting-started/16-proxy.md` (middleware → proxy migration)
- `01-app/02-guides/authentication.md` (for Auth.js v5 specifics also check `node_modules/next-auth/`)
