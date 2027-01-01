# Per-tool architecture reference

Every tool follows the same shape: **schema → service → page/actions →
widget**. `CLAUDE.md` covers the global rules; this file is the per-tool
map. Paths are relative to repo root.

---

## Hub (`/app`)

The daily command center, composed from every other tool.

- **Page:** `src/app/app/page.tsx` — fetches in one `Promise.all`, derives,
  renders by part of day (`dayMoment`, `_lib/today-moment.ts`: morning, day,
  evening): date line → a running block's `TodayPlanCard` → **Now slot**
  (`pickNowCards` in `_lib/hub-now.ts`: sleep while asleep; sleep + morning
  check-in; reflection then "going to bed" in the evening; otherwise
  `FocusModuleCard` when there is no plan) → `TodayPlanCard` (plan blocks +
  today's calendar events as one timeline, `buildTodayTimeline`) →
  `GlanceRow` → `ForYouList` (`arrangeForYou`: four rows that fit the hour,
  the rest folded) → Mini Josh →
  `HubMore`
  (`<details>`: reflection strip, sleep card, projects, quick actions,
  decision prompts, connections, workspace).
- **Navigation:** `_components/nav-model.tsx` is the one tool list (groups:
  Day / Life / Household / Work and people) shared by the sidebar and the
  phone's More sheet. Finance is labelled "Money" in the UI; the Assistant
  panel is linked from Settings and the command palette, not the nav.
- **Derives:** `_components/hub-derive.ts` (focus module, top actions,
  connections), `_lib/daily-digest.ts` (stat tiles — exposes
  `progress`/`subtle` per line), `_lib/hub-prompts.ts` (decision prompts).
  All pure and tested.
- **Gotchas:** the page tolerates a missing user (`userId ?` branch). The
  digest's finance tile collapses entirely at $0 spend. Insight-of-the-day
  rotates deterministically by day-of-year through eligible candidates
  (`src/lib/insights/daily.ts`).

## Time (`/app/time`)

- **Schema:** `TimeEntry` (label, category, optional `doItemId`/`habitId`
  links, optional `notes`, startedAt/endedAt — `endedAt: null` = running).
- **Service:** `src/lib/services/time.ts` — start (auto-stops previous),
  stop, list (recent includes linked task/habit titles), range reads,
  `createPastEntry` (backfill), `updateEntry` (edit incl. task link/notes).
- **Page:** `page.tsx` + `start-form.tsx` (custom start + quick-start
  chips), `running-card.tsx` (live timer, describe-row, switch panel,
  stop/reflect flows), `quick-start-chips.tsx` (one-tap starts: calendar
  now/next, tasks, habits, preset categories), `gap-backfill-card.tsx`
  (untracked-gap prompt; leads with one-tap fills from
  `src/lib/gap-suggestions.ts` — plan block / kept going / usual at this
  hour — via `quickFillGap` + `undoQuickFill`), `entry-editor.tsx` (add/edit modal — exported
  `EntryModal` is reused by the calendar timeline), `entry-row.tsx`
  (two-step delete + note indicator), `insights-section.tsx`.
- **Pure libs:** `src/lib/time.ts` (formatting, day/week starts),
  `src/lib/time-summary.ts`, `src/lib/time-categories.ts` (preset taxonomy
  + colors), `src/lib/time-insights.ts` (windowed summaries, daily stacks,
  coverage, gap detection, recent labels).
- **Gotchas:** starting a timer never navigates — the global timer bar
  (`_components/running-timer-bar.tsx` + `timer-bar-client.tsx`, rendered
  from the app layout) is the persistent UI. The bar hides itself on
  `/app/time`. Entry add/edit times convert client-side (see lessons #10).

## Do — tasks (`/app/do`)

- **Schema:** `DoItem` (lane today/next/later/someday, status, estimate/
  actual minutes, optional `projectId`/`habitId`).
- **Service:** `src/lib/services/do/` (reads/mutations/shared + barrel).
  `DoItemSummary` adds trackedMinutes (from linked TimeEntries),
  scheduledMinutes (from calendar blocks with `sourceRefId`), and
  `effectiveActualMinutes`.
- **Page:** `page.tsx` (metrics, estimation sparkline, lanes — later/
  someday/done render as collapsed `<details>`), `do-item-card.tsx`
  (start timer, Schedule button when unscheduled, completion modal,
  two-step delete, inline edit `<details>`), `schedule-modal.tsx`
  (creates a linked calendar block + flips status to scheduled).
- **Gotchas:** completing a calendar block sourced from a task marks the
  task done (sync lives in `calendar/actions.ts`). Estimation accuracy
  ("Learning") needs both estimate and actual minutes recorded.

## Calendar (`/app/calendar`)

- **Schema:** `CalendarItem` (kind, status, startsAt/endsAt, allDay,
  `sourceTool`/`sourceRefId` for blocks created from tasks/habits).
- **Service:** `src/lib/services/calendar.ts` — has the canonical
  missing-table guard pattern (P2021).
- **Page:** `page.tsx` (takes `?day=YYYY-MM-DD` for timeline navigation),
  `_lib/derive.ts` (buckets, signals, gap suggestions, `calendarItemColor`),
  `_lib/timeline.ts` (pure plan-vs-actual layout: window expansion, lane
  layout with 22-minute visual minimum and Google-Calendar-style sub-columns
  for overlaps — tested), `_components/day-timeline.tsx` (+ nav header),
  `_components/timeline-block.tsx` (tappable blocks: tracked → entry modal,
  planned → block editor, running → /app/time),
  `_components/timeline-now-line.tsx` (client-clock now line),
  `quick-add-modal.tsx` (FAB-driven block creation with task/habit/gap
  suggestions).
- **Gotchas:** the timeline's now-line is client-rendered (server time goes
  stale); all blocks/lines that overlay others need `pointer-events-none`
  unless interactive. Color language: task blocks = `categoryColor("do")`,
  habit = `"habit"`, native = `"calendar"`.

## Habits (`/app/habits`)

- **Schema:** `Habit` (dayPart, cadence, goalUnit check/count/minutes,
  targetCount, defaultDurationMinutes, fallbackTitle/rescuePrompt,
  archivedAt) + `HabitEntry` (mode full/fallback/recovery, quantity,
  loggedAt). Emoji icons live **in the title** (zero schema cost) —
  `splitLeadingEmoji` in `src/lib/habit-templates.ts` extracts them.
- **Service:** `src/lib/services/habits/` — `derive.ts` is the heart
  (~430 lines): due-ness per cadence, streaks (current/kept-alive/longest),
  30d rates (already 0–100, do NOT multiply by 100 again), `recentDays`
  window, progress that **includes linked TimeEntries for minutes habits**
  (timer minutes auto-credit). Mutations include `logHabitProgress`,
  `removeTodayHabitEntries` (undo), `startTimerForHabit`. A finished time
  entry whose name is a habit ticks it by itself (`src/lib/habit-match.ts`,
  `src/lib/habit-from-time.ts`); deleting the entry takes the tick back.
- **Page:** `page.tsx` ("N of M today" header, pending grouped by day part,
  done-today chips — tappable via `DoneHabitChip`, not-due + archived
  collapsed, template picker as the empty state), `habit-card.tsx` (compact
  card: one-tap log by goal type — ✓ Done / +1 counter (bulk "Log…" when
  target > 20) / ▶ start timer; streak hero; opens
  `_components/habit-detail-modal.tsx`: stats, 7-day mini calendar, Today
  row with Add more / two-step Undo, edit form, archive/delete),
  `create-form.tsx` (title + when + track-by; the rest behind More
  options), `_components/template-picker.tsx` (one-tap presets from
  `src/lib/habit-templates.ts`).
- **Gotchas:** `bucket` doubles as the color key via `categoryColor`. The
  `habit-pop` CSS utility re-animates keyed elements on progress change.

## Projects (`/app/projects`)

- **Schema:** `Project`; tasks link via `DoItem.projectId` (SetNull).
  Planning fields (`goal`, `why_it_matters`, `open_questions`, `blockers`,
  `plan_notes`) added via raw SQL ensure (`src/lib/services/project-planning.ts`);
  `nextMilestone`, `nextAction`, `targetDate` already existed in the Prisma schema.
- **Service:** `src/lib/services/projects.ts` — `ProjectSummary` rolls up
  linked-task counts, tracked/scheduled minutes, health flags.
  `deleteProject` takes `{ deleteTasks }` (the delete dialog offers both).
  `src/lib/services/project-planning.ts` — `getProjectPlan`, `updateProjectPlan`,
  array helpers (`addProjectQuestion/Blocker`, `removeProjectQuestion/Blocker`),
  `listProjectPlanSummaries` (feeds assistant snapshot).
- **UI:** `page.tsx`, `create-form.tsx`, `edit-form.tsx`,
  `delete-project-button.tsx` (choice dialog), `project-planning-forms.tsx`
  (task + schedule-block creation), `_components/project-plan-section.tsx`
  (inline-editable planning section on detail page — goal, next action banner,
  milestone, blockers, open questions, notes).
- **Actions:** `plan-actions.ts` — update/add/remove planning field actions.

## Rolodex (`/app/rolodex`)

Contact relationship manager. No Prisma-generated client — uses raw SQL
(tables: `RolodexPerson`, `RolodexInteraction`, `RolodexMention`,
`RolodexRelation`).

- **Schema:** `prisma/schema/rolodex.prisma` (for future `prisma migrate`);
  tables created by `scripts/consolidate-runtime-ddl.sql`.
- **Service:** `src/lib/services/rolodex.ts` — full CRUD for persons;
  interaction log (title, body, follow-up flag/date); @mention tracking;
  `findPersonByName` (case-insensitive includes across displayName/firstName/
  lastName/aliases); snapshot helpers: `getUpcomingBirthdays` (30d window),
  `getDueFollowUps`, `getRecentlyMentioned`, `listUnresolvedMentions`.
- **UI:** `page.tsx` (list + search + relationship-type filter; birthday
  countdown chips), `new/page.tsx` (create form via `useActionState`),
  `[id]/page.tsx` (detail: notes, follow-ups, gift ideas, interaction
  timeline), `[id]/edit/page.tsx` + `_edit-form.tsx` (edit person + inline
  log-interaction panel).
- **Actions:** `actions.ts` — `createPersonAction`, `updatePersonAction`,
  `addInteractionAction`, `resolveMentionAction`.
- **Assistant integration:** snapshot includes upcoming birthdays, due
  follow-ups, recently mentioned persons, unresolved @mention count.
  Action executor handles `create_rolodex_person`, `update_rolodex_person`,
  `add_rolodex_interaction`, `add_person_followup`, `add_gift_idea`.

## Captured insights (@insight notes)

Cross-tool note capture: typing `@insight <text>` (and `@Name` mentions) in
time entry notes, calendar descriptions, reflections, task notes, or project
plans files the span into a queryable store linked to Rolodex people.

- **Schema:** `prisma/schema/insights-capture.prisma` (`CapturedInsight`,
  `CapturedInsightPerson`); tables via `scripts/consolidate-runtime-ddl.sql`.
- **Service:** `src/lib/services/captured-insights.ts` (raw SQL; tool key
  `"insight"` in `can.ts`). Re-saving a source record replaces its insights
  (`deleteInsightsForSource` → `createInsight`) so edits don't duplicate.
- **Pipeline:** `src/lib/mention-parser.ts` (pure regex extraction, tested)
  → `src/lib/mention-processor.ts` (orchestrator: resolves @Names against
  the Rolodex, creates/updates interactions, files insights, links them to
  the people mentioned alongside). Called fire-and-forget from the source
  tools' actions — a parse failure must never break a save.
- **Surfaces:** `time/captured-today.tsx`, Rolodex person detail
  (`[id]/_insights-section.tsx`), assistant snapshot (recent insights).

## Assistant (agent surface)

Read + audited-write HTTP surface for an external agent, plus a
human-readable control panel at `/app/assistant`. Full API reference:
`docs/assistant-actions.md`.

- **Snapshot:** `src/lib/assistant-snapshot.ts` aggregates every service
  (no direct DB) into facts; `assistant-signals.ts` derives binary flags,
  drift risk, and briefing seeds (pure, tested).
- **Actions:** `src/lib/assistant-actions.ts` (registry with risk levels)
  + `assistant-action-executor/` (zod-validated handlers that delegate
  to services, one file per tool, dispatch tables in `index.ts`). Preview →
  execute two-step; medium risk requires `confirmed: true` (asserted by the
  agent, not a human approval); high risk rejected; no finance writes or
  deletes. REST and MCP both execute through `assistant-execute.ts`, the
  single gate + audit write — don't re-implement the checks per surface.
- **Audit:** `src/lib/services/assistant-audit.ts` — every preview/execute
  writes `assistant_action_audits` (created by `scripts/consolidate-runtime-ddl.sql`).
- **Routes:** `/api/assistant/{snapshot,capabilities,actions/preview,
  actions/execute,actions/history}` — each one re-checks `auth()` (the
  proxy matcher excludes `/api`, so routes are their own gate).

## Finance (`/app/finance`)

Visibility-gated by `User.financeVisible` (check `context.financeVisible`
before fetching; `withFinanceUser` wraps actions). Money is **integer
cents**, negative = outflow. Service split under
`src/lib/services/finance/`; Teller bank sync in `src/lib/teller.ts` +
webhook route; CSV/PDF statement import under `src/lib/statement-import/`.

Built around **manual day-to-day entry, confirmed by monthly statements**
(the household can't link banks). The page is four `?tab=` sections:
Overview (pace card as the headline, "Needs you" list from
`_lib/needs-you.ts`, recent entries, net worth + savings tiles), Spending
(entry list with day totals, category trends as a bar list on phones,
forecast + patterns collapsed, iPhone Shortcut setup), Accounts (card
bills, net worth history, statement checks, balances), Plan (paychecks,
one-salary budget, pots, weekly money check-in at `#money-date`, spending
money, category limits, bills, projection, goals). Logging happens in the
"+" quick-capture sheet (`?add=1` opens it); `/app/finance/sort` files
unsorted entries one card at a time (`src/lib/finance-sort.ts`). View model: `_lib/derive.ts` (older dashboard) +
`_lib/derive-tracking.ts` (tracking).

- **Entries** (`src/lib/finance-entries.ts`, service `tracking.ts`): quick
  add writes a `FinanceTransaction` with `postedStatus = "pending"`; a
  finished statement check sets `"reconciled"` (locked except category);
  `null` = imported, treated as confirmed. Who logged it rides in `raw` as
  `{"aucosto":1,"by":…}` — no new columns on existing tables.
- **Pacing** (`src/lib/finance-pacing.ts`): fixed bills / occasional
  (yearly, quarterly) / flexible. The flexible monthly number is a
  `FinanceBudget` row with category `"Flexible"`; weekly allowance =
  what's left at week start spread over the remaining days.
- **Statement check** (`src/lib/finance-statement-match.ts`,
  `check/[accountId]/`): same amount within 5 days = match; similar name
  within 30% = near miss; balances must add up or get a labelled
  adjustment.
- **Net worth / projection** (`src/lib/finance-networth.ts`):
  `FinanceBalanceSnapshot` rows (every balance update + statement check)
  rebuild month-ends; `FinanceAccountPlan` holds monthly contribution +
  yearly rate per account. Tables come from
  `scripts/create-finance-tracking.sql`; reads degrade until it runs.
- **Moves** (`src/lib/finance-moves.ts`, `addMove`): money between two of
  your own accounts (card payment, savings, brokerage) is two rows sharing a
  pair id in `raw` (`via: "move"`), external ids `move:<pair>:out|in`, with
  "Transfer to/from …" descriptions so `classifyTransaction` files them as
  transfers (never spending or income). Deleting one side deletes both. The
  entry list shows a move once, on its leaving row.
- **Card bills / catch-up** (`src/lib/finance-routine.ts`): card bills come
  from `FinanceAccount.statementBalanceCents` + `dueDate`; "Paid" records a
  move from the first checking account and rolls the due date a month.
  "Safe in checking" = last checking balance + pending manual entries logged
  since − card statements and bills due within 14 days. `/app/finance/catch-up`
  updates many balances at once (`catchUpBalances`; `?only=invest` = monthly
  check-in with added-vs-growth split) and can mark older pending entries
  `"cleared"`. Savings rate = moves into savings/investment/retirement + the
  401k plan's monthly contribution, over logged income + that contribution.
  Entries never change typed account balances; only balance updates and
  statement checks do.
- **Anchors / history** (`src/lib/finance-anchor.ts`): a typed balance is the
  truth as of `balanceUpdatedAt`. Linked rows dated before it (or same day,
  entered before it) are history: they rebuild past balances by walking back
  from each account's earliest snapshot (`rebuiltBalancePoints` →
  `netWorthHistory({ rebuilt })`). Rows after it are live: "about $X now" =
  balance + their effect (`estimateBalance`, also used for safe-in-checking).
  CSVs with a running balance column (Chase checking) are checked against the
  typed balance walked back to the file's last day on import.
- **Imports / undo** (`src/lib/finance-import-batches.ts`): CSV/PDF rows are
  `syncSource = "csv"`. Picking the source account on upload sets
  `financeAccountId`, fills a missing account column with its name, and flips
  a credit-card file that's >60% positive (Amex-style). "Past imports" groups
  imported rows by `createdAt` (one insert per import; >60s gap = new import)
  and `deleteImportBatch` removes only that window's imported rows.
- **Custom categories** (`normalizeCategory` / `spendCategoryChoices` in
  `src/lib/finance-categories.ts`): any typed name is kept (trimmed, ≤40
  chars, built-in spelling when it matches). Choices = built-ins + used
  custom ones. Unknown names fall back to keyword rules only in reports.
- **Trends + forecast** (`src/lib/finance-trends.ts`): `categoryTrends` (per
  category per month) and `forecastNextMonth` (bills' monthly equivalent +
  repeating charges not covered by a bill + 3-month category averages,
  pot-funded purchases excluded).
- **Paychecks / one-salary budget** (`src/lib/finance-paychecks.ts`,
  `_lib/derive-salary.ts`): paychecks are FinanceBudget rows under the
  reserved key `__pay__:<live|invest>:<name>` (per-check take-home; monthly =
  ×26/12). `listBudgets` hides every `__` key. `salaryBudget` checks a
  typical month against the live-on pay (50/30/20: needs = Housing,
  Groceries, Bills & Utilities, Insurance, Transport, Health, Pets), flags a
  dip into the invest pay, notes third-paycheck months, and suggests category
  limits (wants trimmed first). Paychecks are recognized by amount (±3%).
- **Pots** (set-aside money) are FinanceGoal rows: `currentAmountCents` is
  what's set aside ("Set aside" increments it). A purchase tagged
  `raw.pot = <goalId>` (`setEntryPot`) was paid from that pot: it decrements
  the pot and stays out of pacing, the forecast and this month's spending;
  edits/deletes keep the pot in step. With no savings account, pot money is
  subtracted from safe-in-checking.
- **Shortcut** (`/api/finance/entries`, `src/lib/finance-shortcut.ts`):
  personal HMAC keys versioned by the latest
  `finance.shortcut_key_created` event — see `docs/finance-shortcut.md`.
- **Nudge:** the evening cron adds "Anything to log today?" for spaces
  with hand-logged entries in the last 30 days and none today.

## Reflect (`/app/reflect`)

- **Schema:** `DailyReflection` — one row per user per local day: four 1–5
  ratings (mood/energy/productivity/day), three prose fields, JSONB
  `contextSnapshot` captured at save time.
- **Service:** `src/lib/services/reflect.ts` — ⚠️ **raw SQL** (see
  CLAUDE.md "known technical debt"). Reads degrade to empty on ANY error;
  `buildReflectionSnapshot` composes tracked minutes, entry notes, tasks
  completed, and habit progress from the other services.
- **UI:** `page.tsx` (context card + mood-dot strip),
  Today's "How was Friday?" row (`_components/yesterday-mood.tsx`, five faces),
  `reflection-form.tsx` (emoji 1–5 scales, pre-filled when today exists),
  `history/page.tsx` (mood-edged expandable rows).
- **Pure lib:** `src/lib/reflect.ts` (MOOD_SCALE, dayKey, snapshot types).
- **Hub/nav hooks:** `ReflectSection` (7 mood dots + 6pm nudge /
  "Reflected ✓"), More-tab badge dot while today is unreflected (layout
  fetches `getReflection` — inside try/catch, keep it that way).

## Insights (`/app/insights`)

- **Pure lib:** `src/lib/insights/` — `shared.ts` (ranges, week/day
  bucketing, rolling averages), `trends.ts` (time allocation, wellbeing
  with 7-day rolling, habit consistency, estimation accuracy with trend
  labels, plan-vs-actual, spend), `patterns.ts` (six correlation findings
  from `DayFacts`), `daily.ts` (insight-of-the-day rotation + tool-page
  sparklines). All tested in `tests/insights.test.ts`.
- **Page:** `page.tsx` (`?range=7d|30d|90d|1y|all`, range-filtered
  queries), `_components/charts.tsx` (hand-rolled SVG/CSS primitives:
  Sparkline, MiniBars, StackedColumns, SimpleColumns),
  `_components/wellbeing-chart.tsx` (client, togglable series).
- **Mini-trends embedded elsewhere:** time page 8-week sparkline, do page
  estimation sparkline, habit-card 30d bar, calendar plan→tracked 7d bar,
  reflect-page mood dots.
- **Gotchas:** charts are deliberately dependency-free. Every section has a
  not-enough-data state; pattern findings have minimum sample thresholds.

## Cross-cutting components (`src/app/app/_components/`)

- Page building blocks (`PageHeader`, `AddButton`, `Segmented`, `SectionLabel`, `StatGrid`/`StatTile`, `Card`, `EmptyState`) live in `src/components/ui/` (barrel `@/components/ui`); rules in CLAUDE.md "Shared UI", enforced by `tests/ui-cohesion.test.ts`.
- `running-timer-bar.tsx` / `timer-bar-client.tsx` — global timer bar
  (layout-rendered; publishes `--timer-bar-height` while visible).
- `mobile-tab-bar.tsx` — bottom tabs (Today/Do/**+**/Calendar/More; partners get Home/Finance/+/Me) + More sheet
- `quick-capture.tsx` + `quick-capture-actions.ts` — the "+" sheet. Opens on a chooser of everything the viewer can add, filtered by the tools they can see (`visibleTools` in `nav-model.tsx`, so a household partner only gets Money + Home entries): log money with a number pad, add to a shared list, mark a chore done, start tracking a chore, add a task, add a calendar event, start a timer, mark a habit done, reflect on today, note something about a Rolodex person, and add a Work note (shown only once Work has an area or project). Each entry reuses its tool's own server action. The top row suggests entries from the current page, the hour (reflection in the evening, habits in the morning) and the person's recent picks (localStorage). The chooser's type-anything box guesses money / list / task (`guessCapture`) and opens that form prefilled; nothing saves until you confirm. Opened by the centre tab (press and hold reopens the last kind, `openLastQuickCapture`), the sidebar's New button, the `N` key, or `openQuickCapture(mode)` (skips the chooser). Tool pages no longer float their own "+": Calendar, Habits and Projects put a `PageAddButton` (`page-add-button.tsx`) in their header, which opens the page's full form through `usePageAdd`. Data loads when it opens, not per page. Pure helpers (keypad, category emoji/colour, `CAPTURE_ENTRIES`, `captureEntries`, `suggestCaptureModes`) in `src/lib/quick-capture.ts`; new entries are added there and get a panel in `quick-capture.tsx`
  (Habits/Projects/Finance/Insights/Reflect/Settings, theme, sign-out).
- `use-body-scroll-lock.ts` — reference-counted body scroll lock; every
  modal uses it.
- `start-timer-button.tsx` — shared "start timer from X" (no navigation).
- `insight-of-the-day.tsx`, `reflect-section.tsx` — hub cards.
