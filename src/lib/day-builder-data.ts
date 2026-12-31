// Loads what the day builder needs, and writes the blocks that were kept
// (rules: src/lib/day-builder.ts). Composes services only, no prisma, and no
// AI call: the plan is worked out here from the calendar, the goals, the Do
// List and tracked time. An add is one `calendar.day_drafted` event per day,
// so Undo is the same as for every other draft (services/day-draft.ts).

import "server-only";
import {
  buildDay,
  builtSummary,
  checkBuiltRows,
  droppedKeys,
  hasPlan,
  missedKeys,
  rowsAsItems,
  goalHours,
  usualStartMinute,
  type BuilderGoal,
  type BuilderItem,
  type BuilderTask,
  type BuiltDay,
  type DraftSkips,
} from "@/lib/day-builder";
import type { TemplateSample } from "@/lib/day-template";
import { loadHealthGlance } from "@/lib/health-history";
import { placesOnDay, type JobSwitch } from "@/lib/job-switch";
import { durationKey, findDurationStat } from "@/lib/learned-durations";
import { buildBudgetWeek, makeGoalMatcher, planForWeek, weekStart, type BudgetEntry } from "@/lib/life-budget";
import { LOW_DAY_SHORT_SLEEP_MINUTES } from "@/lib/low-day";
import { isPlannableBlock, localDayKey, plannedWindow } from "@/lib/plan-baseline";
import { homeSlotNotes, nowProjectForTitle } from "@/lib/project-link";
import { createCalendarItem, listCalendarItems, listPlanBaselines } from "@/lib/services/calendar";
import { DAY_DRAFT_UNDONE_EVENT, DAY_DRAFTED_EVENT } from "@/lib/services/day-draft";
import { getDoItemSummary, listDoItems, updateDoItem } from "@/lib/services/do";
import { findLatestEvent, listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { getGoalSettings } from "@/lib/services/goals";
import { getJobSwitch } from "@/lib/services/job-switch";
import { listSavedPlaces } from "@/lib/services/places";
import { listBoardProjects, listProjectPickerOptions } from "@/lib/services/projects";
import { getLowDay, listRestDays } from "@/lib/services/streaks";
import { listEntriesBetween } from "@/lib/services/time";
import { getLearnedDurations } from "@/lib/services/time-durations";
import { listTripDays } from "@/lib/services/trips";
import { loadWorkTaskTest } from "@/lib/services/work-hours";
import { fitMinutes } from "@/lib/task-fit";
import { weekKey } from "@/lib/weekly-review";

export const AUTO_PLAN_EVENT = "calendar.auto_plan_set";
/** How many days can be planned at once. */
export const BUILD_DAYS_MAX = 7;
/** Enough history for four same weekdays and for the usual workday. */
const HISTORY_DAYS = 6 * 7 + 7;
const GOAL_HISTORY_WEEKS = 4;
const MIRRORED = new Set(["feed", "phone"]);

function startOf(date: Date, offsetDays = 0): Date {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + offsetDays);
  return day;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/** From the first day of a new job, blocks named after the old one carry the new name. */
function renameJob(title: string, change: JobSwitch | null, dayKey: string): string {
  if (!change || dayKey < change.startDay) return title;
  const old = new RegExp(`\\b${change.from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
  return title.replace(old, change.to);
}

/**
 * Build `days` days from `target`, each knowing about the ones before it.
 * With `skipPlanned`, days that already have a plan come back empty.
 * `only` limits it to some of them. Throws on failure: callers that only decorate a page catch it.
 */
export async function buildDays(
  userId: string,
  target: Date,
  options: { days?: number; now?: Date; skipPlanned?: boolean; only?: ReadonlySet<string> } = {},
): Promise<BuiltDay[]> {
  const now = options.now ?? new Date();
  const first = startOf(target);
  const count = Math.min(BUILD_DAYS_MAX, Math.max(1, options.days ?? 1));
  const targets = Array.from({ length: count }, (_, index) => startOf(first, index));
  const lastWeekEnd = startOf(weekStart(targets[count - 1]!), 7);
  const today = startOf(now);
  const historyFrom = startOf(today, -HISTORY_DAYS);
  const entriesFrom = startOf(weekStart(now), -7 * GOAL_HISTORY_WEEKS);
  const planningToday = localDayKey(first) === localDayKey(now);

  const [calendar, stats, change, restDays, tripDays, settings, entries, projects, tasks, isWork, places, drafts, lowDay, health] =
    await Promise.all([
      listCalendarItems(userId, { from: historyFrom, to: lastWeekEnd }),
      getLearnedDurations(userId, now),
      getJobSwitch(userId),
      listRestDays(userId, historyFrom),
      listTripDays(userId).then((days) => new Set(days)),
      getGoalSettings(userId),
      listEntriesBetween(userId, { from: entriesFrom, to: now }),
      listProjectPickerOptions(userId),
      listDoItems(userId),
      loadWorkTaskTest(userId),
      listSavedPlaces(userId),
      listEventsOfTypeSince(userId, DAY_DRAFTED_EVENT, historyFrom, { limit: 200 }),
      planningToday ? getLowDay(userId, localDayKey(now), now) : null,
      planningToday ? loadHealthGlance(userId, now) : null,
    ]);

  const live = calendar.filter((item) => item.status !== "cancelled" && !item.allDay);
  // Task blocks are one-offs, and days off aren't what a week looks like.
  const learnable = live.filter(
    (item) =>
      isPlannableBlock(item) &&
      item.sourceTool !== "do" &&
      !MIRRORED.has(item.sourceTool ?? "") &&
      !restDays.has(localDayKey(item.startsAt)),
  );
  const baselines = await listPlanBaselines(
    userId,
    learnable.map((item) => item.id),
  );
  const planned = learnable.map((item) => ({ title: item.title, ...plannedWindow(item, baselines.byId.get(item.id)) }));

  const items: BuilderItem[] = live
    .filter((item) => item.endsAt > today && item.sourceTool !== "rhythm")
    .map((item) => ({
      title: item.title,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      location: item.location,
      mirrored: MIRRORED.has(item.sourceTool ?? ""),
    }));
  // Time already tracked today is taken too, but it isn't a planned block.
  const trackedToday: BuilderItem[] = planningToday
    ? entries.flatMap((entry) =>
        (entry.endedAt ?? now) > today
          ? [{ title: "Tracked", startsAt: entry.startedAt, endsAt: entry.endedAt ?? now, mirrored: true }]
          : [],
      )
    : [];
  const plannedTaskIds = new Set(
    live.flatMap((item) => (item.sourceTool === "do" && item.sourceRefId && item.endsAt > now ? [item.sourceRefId] : [])),
  );

  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const thisWeek = weekStart(now);
  const budgetEntries: BudgetEntry[] = entries
    // What you do on days off (a drive with family) isn't what a goal usually looks like.
    .filter((entry) => entry.startedAt >= thisWeek || !restDays.has(localDayKey(entry.startedAt)))
    .map((entry) => ({
      label: entry.label,
      category: entry.category,
      project: entry.projectId ? (projectNames.get(entry.projectId) ?? null) : null,
      startedAt: entry.startedAt,
      endedAt: entry.endedAt,
    }));

  const keyOf = (title: string) => findDurationStat(stats, title)?.key ?? durationKey(title);
  const allSamples = planned.map((item): TemplateSample => ({ ...item, key: durationKey(item.title) }));
  const missed = missedKeys(allSamples, entries, now, keyOf);
  const dropped = droppedKeys(
    drafts.flatMap((event): DraftSkips[] => {
      const meta = (event.meta ?? {}) as Record<string, unknown>;
      const offered = strings(meta.offered);
      return offered.length > 0 ? [{ at: event.at, offered, skipped: strings(meta.skipped) }] : [];
    }),
    allSamples,
  );
  const shortNight =
    health?.sleepMinutes != null && health.sleepMinutes > 0 && health.sleepMinutes < LOW_DAY_SHORT_SLEEP_MINUTES;

  const out: BuiltDay[] = [];
  for (const day of targets) {
    const dayKey = localDayKey(day);
    if (options.only && !options.only.has(dayKey)) continue;
    const week = weekKey(day);
    const plan = planForWeek(settings.plans, week);
    const match = plan ? makeGoalMatcher(plan.goals, settings.countedAs) : () => null;
    const goalOf = (title: string) => match({ label: title });
    const budget = plan
      ? buildBudgetWeek({
          day,
          now,
          plans: settings.plans,
          countedAs: settings.countedAs,
          entries: budgetEntries,
          restDays,
          historyWeeks: GOAL_HISTORY_WEEKS,
        })
      : null;
    const goals = (budget?.goals ?? [])
      .filter((goal) => goal.status === "open")
      .map((goal): BuilderGoal => {
        const starts = budgetEntries.filter((entry) => match(entry) === goal.id).map((entry) => entry.startedAt);
        // The block has to read back as this goal, or its time wouldn't count.
        const title = goal.usual && goalOf(goal.usual) === goal.id ? goal.usual : goal.name;
        return {
          id: goal.id,
          name: goal.name,
          title,
          leftMinutes: goal.budgetMinutes - goal.minutes,
          share: goal.share,
          usualStart: usualStartMinute(starts),
          hours: goalHours([
            ...starts,
            ...allSamples.filter((item) => goalOf(item.title) === goal.id).map((item) => item.startsAt),
          ]),
        };
      });
    const dueBy = localDayKey(startOf(day, 1));
    const dayTasks = tasks
      .filter((task) => {
        if (task.status === "done" || task.status === "waiting" || plannedTaskIds.has(task.id)) return false;
        const due = Boolean(task.dueOn && task.dueOn <= dueBy);
        const started = Boolean(task.startOn && task.startOn <= dayKey);
        return due || started || task.effectiveLane === "today";
      })
      .map((task): BuilderTask => {
        const work = isWork(task);
        const stat = findDurationStat(stats, task.title);
        return {
          id: task.id,
          title: task.title,
          estimatedMinutes: task.estimatedMinutes,
          dueOn: task.dueOn,
          due: Boolean(task.dueOn && task.dueOn <= dueBy),
          work,
          workHoursOnly: work && !(task.dueOn && task.dueOn <= dayKey),
          ...fitMinutes(task.estimatedMinutes, stat?.usualMinutes ?? null, { safeMinutes: stat?.safeMinutes ?? null, work }),
        };
      });
    const samples = planned.map((item): TemplateSample => {
      const title = renameJob(item.title, change, dayKey);
      return { ...item, title, key: durationKey(title) };
    });
    const isToday = planningToday && dayKey === localDayKey(now);
    const built =
      options.skipPlanned && hasPlan(items, day)
        ? { day: dayKey, quiet: null, planned: true, rows: [], leftOut: [], notes: [] }
        : buildDay({
            day,
            now,
            samples,
            items: isToday ? [...items, ...trackedToday] : items,
            stats,
            goals,
            goalOf,
            tasks: dayTasks,
            restDays,
            tripDays,
            lowDay: isToday && Boolean(lowDay?.state.on),
            shortNight: isToday && shortNight,
            places: placesOnDay(places, change, dayKey),
            dropped,
            missed,
          });
    out.push(built);
    // The next day plans around this one.
    items.push(...rowsAsItems(built.rows));
    for (const row of built.rows) if (row.picked && row.taskId) plannedTaskIds.add(row.taskId);
  }
  return out;
}

export type BuiltRowInput = { title: string; startsAt: Date; endsAt: Date; taskId?: string };

const patternKey = (rowKey: string) => rowKey.match(/^pattern:(.*)#\d+$/)?.[1] ?? null;

/**
 * Put the kept rows on the calendar. Re-checks them against the day as it is
 * now; if something moved into the way, nothing is written.
 */
export async function addBuiltDay(
  userId: string,
  target: Date,
  rows: BuiltRowInput[],
  options: {
    /** Row keys that were offered and the ones left out, to learn from. */
    offered?: string[];
    skipped?: string[];
    /** Nobody looked at it first, so the blocks stay drafts. */
    tentative?: boolean;
    /** The evening switch did it, so Today says so and offers Undo. */
    auto?: boolean;
  } = {},
): Promise<{ day: string; added: number }> {
  const day = startOf(target);
  const dayKey = localDayKey(day);
  const [existing, projects] = await Promise.all([
    listCalendarItems(userId, { from: day, to: startOf(day, 1) }),
    listBoardProjects(userId),
  ]);
  const live = existing.filter((item) => item.status !== "cancelled" && item.sourceTool !== "rhythm");
  const problem = checkBuiltRows(rows, live.filter((item) => !item.allDay), day);
  if (problem) throw new Error(problem);
  const taken = new Set(live.flatMap((item) => (item.sourceTool === "do" && item.sourceRefId ? [item.sourceRefId] : [])));
  const tasks = new Map<string, NonNullable<Awaited<ReturnType<typeof getDoItemSummary>>>>();
  for (const id of new Set(rows.flatMap((row) => (row.taskId ? [row.taskId] : [])))) {
    const task = await getDoItemSummary(userId, id);
    if (!task || task.status === "done") throw new Error("A task in the list isn't open any more.");
    if (taken.has(id)) throw new Error(`"${task.title}" already has time that day.`);
    tasks.set(id, task);
  }

  const status = options.tentative ? "tentative" : "confirmed";
  const ids: string[] = [];
  const restore: Array<{ taskId: string; status: string }> = [];
  try {
    for (const row of rows) {
      const window = { title: row.title, startsAt: row.startsAt, endsAt: row.endsAt, kind: "block", status } as const;
      const task = row.taskId ? tasks.get(row.taskId) : undefined;
      if (task) {
        ids.push((await createCalendarItem(userId, { ...window, sourceTool: "do", sourceRefId: task.id })).id);
        if (task.status !== "scheduled" && !restore.some((entry) => entry.taskId === task.id)) {
          restore.push({ taskId: task.id, status: task.status });
          await updateDoItem(userId, task.id, { status: "scheduled" });
        }
        continue;
      }
      const project = nowProjectForTitle(row.title, projects);
      const item = await createCalendarItem(userId, {
        ...window,
        ...(project
          ? {
              notes: project.nextAction ? homeSlotNotes(project.nextAction, "").trim() : null,
              sourceTool: "project",
              sourceRefId: project.id,
            }
          : {}),
      });
      ids.push(item.id);
    }
  } finally {
    // Even when a write fails halfway, what did land can be undone.
    if (ids.length > 0) {
      const keys = (list?: string[]) => [...new Set((list ?? []).flatMap((key) => patternKey(key) ?? []))].slice(0, 40);
      await recordEvent({
        userId,
        tool: "calendar",
        type: DAY_DRAFTED_EVENT,
        refId: dayKey,
        meta: { day: dayKey, blocks: ids.length, ids, restore, offered: keys(options.offered), skipped: keys(options.skipped), auto: options.auto === true },
      });
    }
  }
  return { day: dayKey, added: ids.length };
}

/** Add a built day as it stands: its ticked rows, as drafts. */
export async function addWholeDay(userId: string, built: BuiltDay, auto = false): Promise<{ day: string; added: number }> {
  const rows = built.rows.filter((row) => row.picked);
  if (rows.length === 0) return { day: built.day, added: 0 };
  return addBuiltDay(userId, new Date(`${built.day}T12:00:00`), rows, { tentative: true, auto });
}

/** Plan every unplanned day in the next week (or only those named), as drafts. */
export async function planDays(
  userId: string,
  from: Date,
  options: { only?: ReadonlySet<string>; days?: number; now?: Date } = {},
): Promise<Array<{ day: string; added: number }>> {
  const built = await buildDays(userId, from, {
    days: options.days ?? BUILD_DAYS_MAX,
    now: options.now,
    skipPlanned: true,
    only: options.only,
  });
  const out: Array<{ day: string; added: number }> = [];
  for (const day of built) {
    const result = await addWholeDay(userId, day);
    if (result.added > 0) out.push(result);
  }
  return out;
}

// ── Tomorrow plans itself (off until switched on) ──────────────────────────

export async function getAutoPlan(userId: string): Promise<boolean> {
  try {
    const event = await findLatestEvent(userId, AUTO_PLAN_EVENT);
    return (event?.meta as { on?: unknown } | null)?.on === true;
  } catch (error) {
    console.error("[day-builder] auto plan read failed", error);
    return false;
  }
}

export async function setAutoPlan(userId: string, on: boolean): Promise<void> {
  await recordEvent({ userId, tool: "calendar", type: AUTO_PLAN_EVENT, meta: { on } });
}

/** From this hour the evening is planning tomorrow. */
export const AUTO_PLAN_HOUR = 20;

/**
 * With the switch on: from 8 PM an unplanned tomorrow is drafted, and before
 * noon an unplanned today. Once per day: a draft that was undone stays undone.
 * Runs from the evening push and from opening Today. Never throws.
 */
export async function runAutoPlan(userId: string, now: Date = new Date()): Promise<{ day: string; line: string } | null> {
  try {
    const hour = now.getHours();
    const offset = hour >= AUTO_PLAN_HOUR ? 1 : hour < 12 ? 0 : null;
    if (offset === null || !(await getAutoPlan(userId))) return null;
    const day = startOf(now, offset);
    if (await findLatestEvent(userId, DAY_DRAFTED_EVENT, localDayKey(day))) return null;
    const [built] = await buildDays(userId, day, { now, skipPlanned: true });
    if (!built || !built.rows.some((row) => row.picked)) return null;
    await addWholeDay(userId, built, true);
    return { day: built.day, line: builtSummary(built.rows.filter((row) => row.picked)) };
  } catch (error) {
    console.error("[day-builder] auto plan failed", error);
    return null;
  }
}

/** Today's or tomorrow's plan that made itself and wasn't undone, for Today. */
export async function loadAutoPlanned(
  userId: string,
  now: Date,
): Promise<{ day: string; blocks: number; tomorrow: boolean } | null> {
  try {
    for (const offset of [1, 0]) {
      const day = localDayKey(startOf(now, offset));
      const [drafted, undone] = await Promise.all([
        findLatestEvent(userId, DAY_DRAFTED_EVENT, day),
        findLatestEvent(userId, DAY_DRAFT_UNDONE_EVENT, day),
      ]);
      const meta = (drafted?.meta ?? {}) as { auto?: unknown; blocks?: unknown };
      if (!drafted || meta.auto !== true || (undone && undone.at >= drafted.at)) continue;
      return { day, blocks: Number(meta.blocks) || 0, tomorrow: offset === 1 };
    }
  } catch (error) {
    console.error("[day-builder] auto planned read failed", error);
  }
  return null;
}

/** One day's plan to offer on Today, or null when there's nothing to offer. Never throws. */
export async function loadDayOffer(userId: string, day: Date, now: Date): Promise<BuiltDay | null> {
  try {
    const [built] = await buildDays(userId, day, { now, skipPlanned: true });
    return built?.rows.some((row) => row.picked) ? built : null;
  } catch (error) {
    console.error("[day-builder] offer failed", error);
    return null;
  }
}
