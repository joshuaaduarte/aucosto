// Read-gap list endpoints for the assistant (external agent) API surface.
// The snapshot covers today/yesterday/week only; agents need full lists with
// IDs (e.g. complete_task/update_task require a taskId). Each fetcher is a
// thin wrapper over the existing service reads — no new data-access logic.
// Serializers are pure and shape rows for JSON output.

import type { TimelineStage } from "@/lib/project-timeline";
import { listProjectTimelines } from "@/lib/services/project-timeline";
import "server-only";

import { z } from "zod";

import { listDoItems, type DoItemSummary } from "@/lib/services/do";
import { loadRightNow } from "@/lib/right-now";
import { loadAreaTest, loadWorkTaskTest } from "@/lib/services/work-hours";
import { listHabits, type HabitSummary } from "@/lib/services/habits";
import { listBoardProjects, type BoardProjectCard } from "@/lib/services/projects";
import {
  listCalendarItems,
  listPlanBaselines,
  backingCalendarItemId,
  type CalendarOccurrence,
} from "@/lib/services/calendar";
import {
  personTimeSummary,
  type PersonTimeSummary,
} from "@/lib/services/time-people";
import {
  listBlockWork,
  listEntriesForCalendarEvents,
  localDayBounds,
} from "@/lib/services/time-calendar";
import { isBlockClosed, type BlockWork } from "@/lib/block-work";
import {
  listReflectionsBetween,
  type DailyReflectionRecord,
} from "@/lib/services/reflect";
import { dayKey } from "@/lib/reflect";
import { plannedWindow } from "@/lib/plan-baseline";
import {
  DURATION_MINIMUMS,
  findDurationStat,
  type DurationStat,
} from "@/lib/learned-durations";
import { getLearnedDurations } from "@/lib/services/time-durations";
import { getActivityJoinSuggestions } from "@/lib/services/activity-names";
import { getLiveDay } from "@/lib/services/live-day";
import { liveLine } from "@/lib/live-day";

// ── Query schemas ───────────────────────────────────────────────────────────

const booleanQuery = z.preprocess(
  (v) => v === "true" || v === true,
  z.boolean(),
);

export const tasksQuerySchema = z.object({
  includeDone: booleanQuery.default(false),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type TasksQuery = z.infer<typeof tasksQuerySchema>;

export const habitsQuerySchema = z.object({
  includeArchived: booleanQuery.default(false),
});
export type HabitsQuery = z.infer<typeof habitsQuerySchema>;

export const projectsQuerySchema = z.object({});
export type ProjectsQuery = z.infer<typeof projectsQuerySchema>;

const MAX_CALENDAR_RANGE_DAYS = 90;

export const calendarQuerySchema = z
  .object({
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .transform(({ from, to }) => {
    const now = new Date();
    const fromDate = from ? new Date(from) : now;
    const toDate = to
      ? new Date(to)
      : new Date(fromDate.getTime() + 7 * 24 * 60 * 60 * 1000);
    return { from: fromDate, to: toDate };
  })
  .refine(({ from, to }) => to.getTime() > from.getTime(), {
    message: '"to" must be after "from"',
  })
  .refine(
    ({ from, to }) =>
      to.getTime() - from.getTime() <=
      MAX_CALENDAR_RANGE_DAYS * 24 * 60 * 60 * 1000,
    { message: `Date range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days` },
  );
export type CalendarQuery = z.infer<typeof calendarQuerySchema>;

// ── Row shapes ──────────────────────────────────────────────────────────────

export interface AssistantTaskRow {
  id: string;
  title: string;
  lane: string;
  status: string;
  bucket: string | null;
  projectId: string | null;
  projectName: string | null;
  habitId: string | null;
  habitTitle: string | null;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  notes: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Local "YYYY-MM-DD" it shows in Today (hidden under Upcoming before). */
  startOn: string | null;
  /** Deadline "YYYY-MM-DD"; within 2 days (or missed) puts it in Today. */
  dueOn: string | null;
  /** "every week", "every 3 days"…: done → a fresh copy waits for its next day. */
  repeat: string | null;
  /** Where it shows today: today | next | later | someday | upcoming. */
  effectiveLane: string;
  /** A job task: only suggest it in working hours unless due (src/lib/work-tasks.ts). */
  isWork?: boolean;
  /** work | home | dash | personal (src/lib/task-areas.ts). */
  area?: string;
}

export interface AssistantHabitRow {
  id: string;
  title: string;
  bucket: string;
  currentStreak: number;
  longestStreak: number;
  completedToday: boolean;
  dueToday: boolean;
  needsSaveToday: boolean;
  targetLabel: string;
  dayPartLabel: string;
}

export interface AssistantProjectRow {
  id: string;
  name: string;
  status: string;
  openTaskCount: number;
  doneTaskCount: number;
  nextAction: string | null;
  lastWorkedAt: string | null;
  daysUntilTarget: number | null;
  /** Dated stages on Projects → Timeline; empty when none are set. */
  timeline: TimelineStage[];
}

export interface AssistantCalendarRow {
  id: string;
  title: string;
  kind: string;
  status: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  location: string | null;
  notes: string | null;
  sourceTool: string | null;
  /** Marked done, or worked: finished time is linked to it (derived). */
  done: boolean;
  /** Finished time linked to the block, in minutes. */
  workedMinutes: number;
}

// ── Serializers (pure) ──────────────────────────────────────────────────────

const iso = (d: Date | null | undefined): string | null =>
  d ? d.toISOString() : null;

export function serializeTask(item: DoItemSummary): AssistantTaskRow {
  return {
    id: item.id,
    title: item.title,
    lane: item.lane,
    status: item.status,
    bucket: item.bucket ?? null,
    projectId: item.projectId ?? null,
    projectName: item.projectName ?? null,
    habitId: item.habitId ?? null,
    habitTitle: item.habitTitle ?? null,
    estimatedMinutes: item.estimatedMinutes ?? null,
    actualMinutes: item.actualMinutes ?? null,
    notes: item.notes ?? null,
    completedAt: iso(item.completedAt),
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
    startOn: item.startOn ?? null,
    dueOn: item.dueOn ?? null,
    repeat: item.repeat ?? null,
    effectiveLane: item.effectiveLane ?? item.lane,
  };
}

export function serializeHabit(habit: HabitSummary): AssistantHabitRow {
  return {
    id: habit.id,
    title: habit.title,
    bucket: habit.bucket ?? "general",
    currentStreak: habit.currentStreak,
    longestStreak: habit.longestStreak,
    completedToday: habit.completedToday,
    dueToday: habit.dueToday,
    needsSaveToday: habit.needsSaveToday,
    targetLabel: habit.targetLabel,
    dayPartLabel: habit.dayPartLabel,
  };
}

export function serializeProject(project: BoardProjectCard, timeline: TimelineStage[] = []): AssistantProjectRow {
  return {
    id: project.id,
    name: project.name,
    status: project.status,
    openTaskCount: project.openTaskCount,
    doneTaskCount: project.doneTaskCount,
    nextAction: project.nextAction ?? null,
    lastWorkedAt: iso(project.lastWorkedAt),
    daysUntilTarget: project.daysUntilTarget ?? null,
    timeline,
  };
}

export function serializeCalendarItem(
  item: CalendarOccurrence,
  work?: BlockWork,
): AssistantCalendarRow {
  return {
    id: item.id,
    title: item.title,
    kind: item.kind,
    status: item.status,
    startsAt: item.startsAt.toISOString(),
    endsAt: item.endsAt.toISOString(),
    allDay: item.allDay,
    location: item.location ?? null,
    notes: item.notes ?? null,
    sourceTool: item.sourceTool ?? null,
    done: isBlockClosed(item.status, work),
    workedMinutes: work?.workedMinutes ?? 0,
  };
}

// ── Fetchers ────────────────────────────────────────────────────────────────

export async function fetchAssistantTasks(
  userId: string,
  query: TasksQuery,
): Promise<{ items: AssistantTaskRow[]; count: number }> {
  const [items, isWork, areaOf] = await Promise.all([
    listDoItems(userId, {
      includeDone: query.includeDone,
      limit: query.limit,
    }),
    loadWorkTaskTest(userId),
    loadAreaTest(userId),
  ]);
  return {
    items: items.map((item) => ({ ...serializeTask(item), isWork: isWork(item), area: areaOf(item) })),
    count: items.length,
  };
}

/** What to do right now, by rules (src/lib/task-moment.ts). No coordinates. */
export async function fetchAssistantRightNow(userId: string) {
  const { picks, line, waiting, busy, windDown } = await loadRightNow(userId, new Date(), 5);
  return {
    moment: line || null,
    waiting,
    busy,
    windDown,
    picks: picks.map(({ item, area, why }) => ({ id: item.id, title: item.title, area, why, dueOn: item.dueOn, projectName: item.projectName })),
  };
}

export async function fetchAssistantHabits(
  userId: string,
  query: HabitsQuery,
): Promise<{ items: AssistantHabitRow[]; count: number }> {
  const habits = await listHabits(userId, {
    includeArchived: query.includeArchived,
  });
  return { items: habits.map(serializeHabit), count: habits.length };
}

export async function fetchAssistantProjects(
  userId: string,
): Promise<{ items: AssistantProjectRow[]; count: number }> {
  const [projects, timelines] = await Promise.all([listBoardProjects(userId), listProjectTimelines(userId)]);
  return { items: projects.map((project) => serializeProject(project, timelines.get(project.id))), count: projects.length };
}

export async function fetchAssistantCalendar(
  userId: string,
  query: CalendarQuery,
): Promise<{ items: AssistantCalendarRow[]; count: number }> {
  const items = await listCalendarItems(userId, {
    from: query.from,
    to: query.to,
  });
  const work = await listBlockWork(userId, items);
  return {
    items: items.map((item) => serializeCalendarItem(item, work.get(item.id))),
    count: items.length,
  };
}

const MAX_PEOPLE_TIME_RANGE_DAYS = 90;

export const peopleTimeQuerySchema = z
  .object({
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .transform(({ from, to }) => {
    const now = new Date();
    const toDate = to ? new Date(to) : now;
    const fromDate = from
      ? new Date(from)
      : new Date(toDate.getTime() - 7 * 24 * 60 * 60 * 1000);
    return { from: fromDate, to: toDate };
  })
  .refine(({ from, to }) => to.getTime() > from.getTime(), {
    message: '"to" must be after "from"',
  })
  .refine(
    ({ from, to }) =>
      to.getTime() - from.getTime() <=
      MAX_PEOPLE_TIME_RANGE_DAYS * 24 * 60 * 60 * 1000,
    { message: `Date range cannot exceed ${MAX_PEOPLE_TIME_RANGE_DAYS} days` },
  );
export type PeopleTimeQuery = z.infer<typeof peopleTimeQuerySchema>;

export interface AssistantPersonTimeRow {
  personId: string;
  displayName: string;
  totalMinutes: number;
  entryCount: number;
  byCategory: { category: string; minutes: number }[];
}

function serializePersonTime(s: PersonTimeSummary): AssistantPersonTimeRow {
  return {
    personId: s.personId,
    displayName: s.displayName,
    totalMinutes: s.totalMinutes,
    entryCount: s.entryCount,
    byCategory: s.byCategory,
  };
}

export async function fetchAssistantPeopleTime(
  userId: string,
  query: PeopleTimeQuery,
): Promise<{ items: AssistantPersonTimeRow[]; count: number }> {
  const summaries = await personTimeSummary(userId, {
    from: query.from,
    to: query.to,
  });
  return { items: summaries.map(serializePersonTime), count: summaries.length };
}

// ── Planned vs actual ───────────────────────────────────────────────────────

export const plannedVsActualQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
});
export type PlannedVsActualQuery = z.infer<typeof plannedVsActualQuerySchema>;

export interface PlannedVsActualActualEntry {
  entryId: string;
  title: string;
  actualStart: string;
  actualEnd: string | null;
}

export interface PlannedVsActualBlock {
  eventId: string;
  title: string;
  /**
   * The plan as it was: once a block locks (it started, or the day was locked
   * with lock_day_plan), moving it later doesn't change these.
   */
  plannedStart: string;
  plannedEnd: string;
  plannedMinutes: number;
  /** Where the block sits now, when it was moved after it locked. */
  movedTo: { start: string; end: string } | null;
  /** The block was deleted after it locked (kept so the plan stays honest). */
  removed: boolean;
  /**
   * How long blocks with this name really take (median of real sessions), or
   * null while still learning (fewer than 5 real sessions).
   */
  usualMinutes: number | null;
  actualEntries: PlannedVsActualActualEntry[];
  /** Sum of linked *completed* entry durations (running entries are listed but excluded). */
  actualMinutes: number;
  /** actualMinutes − plannedMinutes (negative = under plan). */
  deltaMinutes: number;
  /**
   * First linked entry's start minus the block's planned start, in minutes
   * (positive = started late). Null when no entries are linked.
   */
  startDriftMinutes: number | null;
}

function roundMinutes(ms: number): number {
  return Math.round(ms / 60000);
}

/**
 * Per-block planned-vs-actual for a calendar day. Blocks with no linked
 * entries still appear (with empty actuals) so gaps are visible. Entries link
 * via TimeEntry.calendarEventId (see time-calendar service); recurring
 * occurrences match on their parent row id.
 */
export async function fetchAssistantPlannedVsActual(
  userId: string,
  query: PlannedVsActualQuery,
): Promise<{
  date: string;
  blocks: PlannedVsActualBlock[];
  count: number;
}> {
  const dayParam = query.date ?? localDatePartFor(new Date());
  const [y, m, d] = dayParam.split("-").map(Number);
  const { from, to } = localDayBounds(new Date(y!, m! - 1, d!));
  const blocks = (await listCalendarItems(userId, { from, to })).filter(
    (block) => block.status !== "cancelled",
  );
  const baselines = await listPlanBaselines(
    userId,
    blocks.map((block) => block.id),
    { from, to },
  );

  const backingIds = [...new Set(blocks.map((b) => backingCalendarItemId(b.id)))];
  const [linked, durations] = await Promise.all([
    listEntriesForCalendarEvents(userId, backingIds),
    getLearnedDurations(userId),
  ]);
  const usualFor = (title: string) => findDurationStat(durations, title)?.usualMinutes ?? null;
  const byEvent = new Map<string, typeof linked>();
  for (const row of linked) {
    const key = row.calendarEventId ?? "";
    const list = byEvent.get(key) ?? [];
    list.push(row);
    byEvent.set(key, list);
  }

  const out: PlannedVsActualBlock[] = blocks.map((block) => {
    const entries = (byEvent.get(backingCalendarItemId(block.id)) ?? []).map(
      (e) => ({
        entryId: e.id,
        title: e.label,
        actualStart: e.startedAt.toISOString(),
        actualEnd: e.endedAt ? e.endedAt.toISOString() : null,
      }),
    );
    const actualMinutes = entries.reduce(
      (sum, e) =>
        e.actualEnd
          ? sum +
            roundMinutes(
              new Date(e.actualEnd).getTime() - new Date(e.actualStart).getTime(),
            )
          : sum,
      0,
    );
    const planned = plannedWindow(block, baselines.byId.get(block.id));
    const plannedMinutes = roundMinutes(
      planned.endsAt.getTime() - planned.startsAt.getTime(),
    );
    const first = entries[0];
    const startDriftMinutes = first
      ? roundMinutes(
          new Date(first.actualStart).getTime() - planned.startsAt.getTime(),
        )
      : null;
    return {
      eventId: block.id,
      title: block.title,
      plannedStart: planned.startsAt.toISOString(),
      plannedEnd: planned.endsAt.toISOString(),
      plannedMinutes,
      movedTo: planned.moved
        ? { start: block.startsAt.toISOString(), end: block.endsAt.toISOString() }
        : null,
      removed: false,
      usualMinutes: usualFor(block.title),
      actualEntries: entries,
      actualMinutes,
      deltaMinutes: actualMinutes - plannedMinutes,
      startDriftMinutes,
    };
  });

  for (const gone of baselines.removed) {
    const plannedMinutes = roundMinutes(gone.endsAt.getTime() - gone.startsAt.getTime());
    out.push({
      eventId: gone.itemId,
      title: gone.title,
      plannedStart: gone.startsAt.toISOString(),
      plannedEnd: gone.endsAt.toISOString(),
      plannedMinutes,
      movedTo: null,
      removed: true,
      usualMinutes: usualFor(gone.title),
      actualEntries: [],
      actualMinutes: 0,
      deltaMinutes: -plannedMinutes,
      startDriftMinutes: null,
    });
  }
  out.sort((a, b) => a.plannedStart.localeCompare(b.plannedStart));

  return { date: dayParam, blocks: out, count: out.length };
}

function localDatePartFor(d: Date): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${day}`;
}
// ── Reflections trend ───────────────────────────────────────────────────────

const MAX_REFLECTIONS_RANGE_DAYS = 90;
const DEFAULT_REFLECTIONS_RANGE_DAYS = 30;

function isValidDateKey(value: string): boolean {
  const parts = value.split("-").map(Number);
  if (parts.length !== 3) return false;
  const [year, month, day] = parts;
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return false;
  }
  // Round-trip through a real calendar: rejects 2026-13-40, 2026-02-30, …
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/** Shift a YYYY-MM-DD key by whole days, staying on UTC midnight. */
function shiftDateKey(key: string, days: number): string {
  const dt = new Date(`${key}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Whole days between two YYYY-MM-DD keys (to − from). */
function daysBetweenKeys(from: string, to: string): number {
  const fromMs = Date.parse(`${from}T00:00:00.000Z`);
  const toMs = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000));
}

const dateKeyString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine(isValidDateKey, "not a real calendar date");

export const reflectionsQuerySchema = z
  .object({
    from: dateKeyString.optional(),
    to: dateKeyString.optional(),
  })
  .transform(({ from, to }) => {
    // dayKey uses the server's pinned (owner) timezone, matching the
    // date-key semantics of the DailyReflection rows.
    const toKey = to ?? dayKey(new Date());
    const fromKey = from ?? shiftDateKey(toKey, -DEFAULT_REFLECTIONS_RANGE_DAYS);
    return { from: fromKey, to: toKey };
  })
  .refine(({ from, to }) => to >= from, {
    message: '"to" must be on or after "from"',
  })
  .refine(
    ({ from, to }) =>
      daysBetweenKeys(from, to) <= MAX_REFLECTIONS_RANGE_DAYS,
    { message: `Date range cannot exceed ${MAX_REFLECTIONS_RANGE_DAYS} days` },
  );
export type ReflectionsQuery = z.infer<typeof reflectionsQuerySchema>;

export interface AssistantReflectionRow {
  date: string;
  mood: number | null;
  note: string | null;
}

export function serializeReflection(
  record: DailyReflectionRecord,
): AssistantReflectionRow {
  const parts: string[] = [];
  if (record.wentWell?.trim()) {
    parts.push(`Went well: ${record.wentWell.trim()}`);
  }
  if (record.carryForward?.trim()) {
    parts.push(`Carry forward: ${record.carryForward.trim()}`);
  }
  if (record.freeNotes?.trim()) {
    parts.push(record.freeNotes.trim());
  }
  return {
    date: record.dateKey,
    mood: record.mood ?? null,
    note: parts.length > 0 ? parts.join("\n") : null,
  };
}

export async function fetchAssistantReflections(
  userId: string,
  query: ReflectionsQuery,
): Promise<{ items: AssistantReflectionRow[]; count: number }> {
  const records = await listReflectionsBetween(userId, {
    fromKey: query.from,
    toKey: query.to,
  });
  return { items: records.map(serializeReflection), count: records.length };
}

// ── Learned durations ───────────────────────────────────────────────────────

export interface AssistantDurations {
  /** Real sessions needed before each number takes effect. */
  minimums: typeof DURATION_MINIMUMS;
  rules: string[];
  durations: Array<Omit<DurationStat, "lastAt"> & { lastAt: string }>;
  /** Names that look like one activity; join them with join_activity_names. */
  sameNameOffers: Array<{ from: string; into: string }>;
}

/** How long things really take, per block name (newest first). */
export async function fetchAssistantDurations(userId: string): Promise<AssistantDurations> {
  const stats = await getLearnedDurations(userId, new Date(), { fresh: true });
  const offers = await getActivityJoinSuggestions(userId, new Date(), 10);
  return {
    sameNameOffers: offers.map((offer) => ({ from: offer.fromLabel, into: offer.intoLabel })),
    minimums: DURATION_MINIMUMS,
    rules: [
      "Blocks share a history when their names match after dropping anything in parentheses, anything after a colon, and a trailing 'work'/'session'/'block'/'time' (so 'Dash work (evening)' and 'Dash: PR reviews' are both 'dash').",
      "usualMinutes (median) appears after 5 real sessions; plan with it instead of a guess. safeMinutes (80th percentile) appears after 10; use it before fixed commitments.",
      "A running timer is questioned at planned length + 15 min, or at 1.25x usualMinutes once historyAlertReady (8 sessions), whichever is first.",
      "Names joined with join_activity_names share one history: each row's aliases lists the other names folded into it. File new blocks under the existing label so the history keeps growing.",
      "Not counted: entries with '(est.)' in notes (except '(est.) from iPhone', which the phone timed), one-tap 'happened as planned' confirmations, sessions under 5 min, over 3x the plan (or 8h unplanned), older than 90 days.",
    ],
    durations: stats.map((stat) => ({ ...stat, lastAt: stat.lastAt.toISOString() })),
  };
}

// ── The live day ────────────────────────────────────────────────────────────

export interface AssistantLiveDay {
  rules: string[];
  /** How far the next flexible block has slipped, from tracked time. */
  behindMinutes: number;
  /** The same line the owner sees on Today, or null when on plan. */
  line: { headline: string; detail: string | null } | null;
  /** Whether the owner is being offered "Shift the rest" right now. */
  offeredOnToday: boolean;
  running: { label: string; eventId: string | null; expectedEnd: string } | null;
  nextFixed: { eventId: string; title: string; startsAt: string } | null;
  atRisk: Array<{ eventId: string; title: string; startsAt: string; lateMinutes: number }>;
  /** What shift_rest_of_day would change right now. */
  changes: Array<{
    eventId: string;
    title: string;
    kind: "shift" | "shorten" | "tomorrow";
    from: { startsAt: string; endsAt: string };
    to: { startsAt: string; endsAt: string };
  }>;
  blocks: Array<{
    eventId: string;
    title: string;
    fixed: boolean;
    state: "done" | "in_progress" | "ahead" | "unknown" | "deferred";
    plannedStart: string;
    plannedEnd: string;
    forecastStart: string;
    forecastEnd: string;
    change: "none" | "shift" | "shorten" | "tomorrow";
  }>;
}

const liveClock = (date: Date) =>
  date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** The rest of today as the app forecasts it (read only). */
export async function fetchAssistantLiveDay(userId: string): Promise<AssistantLiveDay> {
  const view = await getLiveDay(userId, new Date(), { formatTime: liveClock });
  const { day } = view;
  const line = day.changes.length > 0 || day.atRisk.length > 0 ? liveLine(day, liveClock) : null;
  const window = (value: { startsAt: Date; endsAt: Date }) => ({
    startsAt: value.startsAt.toISOString(),
    endsAt: value.endsAt.toISOString(),
  });
  return {
    rules: [
      "Evidence only: the day is behind only when tracked time says so (a timer running past its block, or time tracked over a block). With nothing tracked, the plan is assumed to be happening.",
      "state unknown = a past block with nothing tracked on it. It is not a miss; do not count it either way.",
      "Fixed blocks never move. Flexible blocks only move later. Lengths use usualMinutes once learned, else the planned length.",
      "Apply with shift_rest_of_day (the owner can also tap Shift the rest on Today). Never move a block that has started or passed; blocks still ahead may move because the day is locked first and originals are kept.",
    ],
    behindMinutes: day.behindMinutes,
    line: line ? { headline: line.headline, detail: line.detail } : null,
    offeredOnToday: view.offer,
    running: day.current
      ? {
          label: day.current.label,
          eventId: day.current.blockId,
          expectedEnd: day.current.expectedEnd.toISOString(),
        }
      : null,
    nextFixed: day.nextFixed
      ? {
          eventId: day.nextFixed.id,
          title: day.nextFixed.title,
          startsAt: day.nextFixed.startsAt.toISOString(),
        }
      : null,
    atRisk: day.atRisk.map((risk) => ({
      eventId: risk.id,
      title: risk.title,
      startsAt: risk.startsAt.toISOString(),
      lateMinutes: risk.lateMinutes,
    })),
    changes: day.changes.map((change) => ({
      eventId: change.id,
      title: change.title,
      kind: change.kind,
      from: window(change.from),
      to: window(change.to),
    })),
    blocks: day.rows.map((row) => ({
      eventId: row.id,
      title: row.title,
      fixed: row.fixed,
      state: row.state,
      plannedStart: row.plannedStart.toISOString(),
      plannedEnd: row.plannedEnd.toISOString(),
      forecastStart: row.forecastStart.toISOString(),
      forecastEnd: row.forecastEnd.toISOString(),
      change: row.change,
    })),
  };
}
