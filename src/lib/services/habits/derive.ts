// Summary derivation: day/week windows, progress, streaks, display ordering,
// and the HabitSummary shape. Pure math over already-fetched rows — no DB.

import "server-only";

import type { DoLane } from "@/lib/do";
import {
  type HabitDayPart,
  type HabitGoalUnit,
  HABIT_DAY_PART_LABELS,
  type StreakSlot,
  forgivingStreak,
  formatHabitQuantity,
  habitStrength,
  parseHabitDays,
} from "@/lib/habits";
import type { Habit, HabitEntry, TimeEntry } from "@/generated/prisma/client";
import type { HabitEntryMode, HabitWithRelations } from "./shared";
import type { HealthMetric } from "@/lib/health-habits";

export type HabitSummary = Habit & {
  entriesToday: number;
  trackedMinutesToday: number;
  progressToday: number;
  completedToday: boolean;
  progressThisWeek: number;
  completedThisWeek: boolean;
  dueToday: boolean;
  currentStreak: number;
  keptAliveStreak: number;
  longestStreak: number;
  /** Missed the last scheduled day (or week): doing it now keeps the streak. */
  streakAtRisk: boolean;
  completionRate30d: number;
  keptAliveRate30d: number;
  fallbackLoggedToday: boolean;
  recoveryLoggedToday: boolean;
  keptAliveToday: boolean;
  needsSaveToday: boolean;
  salvageLabel: string | null;
  recentDays: Array<{
    dateKey: string;
    label: string;
    completed: boolean;
    due: boolean;
    keptAlive: boolean;
    mode: HabitEntryMode | null;
    progress: number;
  }>;
  cadenceLabel: string;
  targetLabel: string;
  dayPartLabel: string;
  /**
   * This-week adherence for the card chip: how many scheduled days the habit
   * actually ran, out of how many it was due, and the average local
   * start-of-day clock minutes across the days it ran (null if none yet).
   */
  weekAdherence: {
    ranDays: number;
    dueDays: number;
    avgStartMinutes: number | null;
  };
  /** 0–100 smoothed strength (see habitStrength) — forgiving, unlike streaks. */
  strength: number;
  /** From HabitPreference (null until set / before the table exists). */
  healthMetric: HealthMetric | null;
  focus: "focus" | "later" | null;
  cue: string | null;
};

export type HabitTaskSummary = HabitSummary & {
  taskLane: DoLane;
};

function startOfDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfDay(date: Date) {
  const next = startOfDay(date);
  next.setDate(next.getDate() + 1);
  return next;
}

function startOfWeek(date: Date) {
  const next = startOfDay(date);
  const day = next.getDay();
  const diff = (day + 6) % 7;
  next.setDate(next.getDate() - diff);
  return next;
}

function endOfWeek(date: Date) {
  const next = startOfWeek(date);
  next.setDate(next.getDate() + 7);
  return next;
}

function parseReminderMinutes(reminderTime: string | null | undefined) {
  if (!reminderTime) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(reminderTime.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function minutesSinceMidnight(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}

function normalizeDayPart(value: string | null | undefined): HabitDayPart {
  if (value === "morning" || value === "day" || value === "evening") return value;
  return "anytime";
}

function currentDayPart(now: Date): HabitDayPart {
  const hour = now.getHours();
  if (hour >= 4 && hour < 11) return "morning";
  if (hour >= 11 && hour < 17) return "day";
  if (hour >= 17 && hour < 24) return "evening";
  return "anytime";
}

function dayPartPriority(dayPart: HabitDayPart, now: Date) {
  const current = currentDayPart(now);
  const priorities: Record<HabitDayPart, HabitDayPart[]> = {
    morning: ["morning", "day", "anytime", "evening"],
    day: ["day", "anytime", "evening", "morning"],
    evening: ["evening", "anytime", "day", "morning"],
    anytime: ["anytime", "morning", "day", "evening"],
  };
  return priorities[current].indexOf(dayPart);
}

function compareReminderUrgency(a: HabitSummary, b: HabitSummary, now: Date) {
  const nowMinutes = minutesSinceMidnight(now);
  const aReminder = parseReminderMinutes(a.reminderTime);
  const bReminder = parseReminderMinutes(b.reminderTime);

  if (aReminder !== null && bReminder !== null) {
    const aDistance = Math.abs(aReminder - nowMinutes);
    const bDistance = Math.abs(bReminder - nowMinutes);
    if (aDistance !== bDistance) return aDistance - bDistance;
    if (aReminder !== bReminder) return aReminder - bReminder;
    return 0;
  }

  if (aReminder !== null) return -1;
  if (bReminder !== null) return 1;
  return 0;
}

export function compareHabitDisplayOrder(a: HabitSummary, b: HabitSummary, now: Date) {
  if (a.archivedAt && !b.archivedAt) return 1;
  if (!a.archivedAt && b.archivedAt) return -1;
  if (a.needsSaveToday !== b.needsSaveToday) return a.needsSaveToday ? -1 : 1;
  if (a.completedToday !== b.completedToday) return a.completedToday ? 1 : -1;
  if (a.dueToday !== b.dueToday) return a.dueToday ? -1 : 1;

  const aDayPart = normalizeDayPart(a.dayPart);
  const bDayPart = normalizeDayPart(b.dayPart);
  const aDayPartPriority = dayPartPriority(aDayPart, now);
  const bDayPartPriority = dayPartPriority(bDayPart, now);
  if (aDayPartPriority !== bDayPartPriority) return aDayPartPriority - bDayPartPriority;

  const reminderUrgency = compareReminderUrgency(a, b, now);
  if (reminderUrgency !== 0) return reminderUrgency;

  if (a.keptAliveToday !== b.keptAliveToday) return a.keptAliveToday ? 1 : -1;
  return b.updatedAt.getTime() - a.updatedAt.getTime();
}

function minutesFromEntries(entries: TimeEntry[]) {
  return entries.reduce((total, entry) => {
    if (!entry.endedAt) return total;
    return total + Math.max(0, Math.round((entry.endedAt.getTime() - entry.startedAt.getTime()) / 60000));
  }, 0);
}

function isDueOnDate(habit: Pick<Habit, "cadence" | "daysOfWeek">, date: Date) {
  switch (habit.cadence) {
    case "daily":
      return true;
    case "weekdays":
      return ![0, 6].includes(date.getDay());
    case "weekly":
      return true;
    case "custom":
      return parseHabitDays(habit.daysOfWeek).includes(date.getDay());
    default:
      return true;
  }
}

function fullEntries(entries: HabitEntry[]) {
  return entries.filter((entry) => entry.mode !== "fallback" && entry.mode !== "recovery");
}

function progressForWindow(
  habit: Pick<Habit, "goalUnit">,
  entries: HabitEntry[],
  timeEntries: TimeEntry[],
) {
  const manual = fullEntries(entries).reduce((sum, entry) => sum + entry.quantity, 0);
  if (habit.goalUnit === "minutes") {
    return Math.max(manual, minutesFromEntries(timeEntries));
  }
  return manual;
}

function progressForRange(
  habit: Pick<Habit, "goalUnit">,
  entries: HabitEntry[],
  timeEntries: TimeEntry[],
  start: Date,
  end: Date,
) {
  return progressForWindow(
    habit,
    entries.filter((entry) => entry.loggedAt >= start && entry.loggedAt < end),
    timeEntries.filter((entry) => entry.startedAt >= start && entry.startedAt < end),
  );
}

function buildDailyWindows(now: Date, count: number) {
  return Array.from({ length: count }, (_, index) => {
    const day = startOfDay(now);
    day.setDate(day.getDate() - (count - 1 - index));
    return day;
  });
}

function modeForWindow(entries: HabitEntry[], completed: boolean): HabitEntryMode | null {
  if (completed) return "full";
  if (entries.some((entry) => entry.mode === "recovery")) return "recovery";
  if (entries.some((entry) => entry.mode === "fallback")) return "fallback";
  return null;
}

function keptAliveForWindow(habit: HabitWithRelations, start: Date, end: Date) {
  const entries = habit.entries.filter((entry) => entry.loggedAt >= start && entry.loggedAt < end);
  const timeEntries = habit.timeEntries.filter((entry) => entry.startedAt >= start && entry.startedAt < end);
  const progress = progressForWindow(habit, entries, timeEntries);
  const completed = progress >= habit.targetCount;
  const keptAlive = completed || entries.some((entry) => entry.mode === "fallback" || entry.mode === "recovery");
  return { completed, keptAlive, mode: modeForWindow(entries, completed) };
}

function localDayKey(date: Date) {
  return date.toLocaleDateString("en-CA");
}

/**
 * Scheduled slots, oldest first, for the forgiving streak: due days for
 * daily-style habits (60 days back), weeks for weekly ones (a year back).
 * `hitFor` decides what counts — a full hit, or "kept alive" by the minimum.
 */
function streakSlots(
  habit: HabitWithRelations,
  now: Date,
  restDays: ReadonlySet<string>,
  hitFor: (start: Date, end: Date) => boolean,
): StreakSlot[] {
  if (habit.cadence === "weekly") {
    const slots: StreakSlot[] = [];
    for (let i = 52; i >= 0; i -= 1) {
      const weekStart = startOfWeek(now);
      weekStart.setDate(weekStart.getDate() - i * 7);
      const weekEnd = endOfWeek(weekStart);
      if (hitFor(weekStart, weekEnd)) {
        slots.push("hit");
        continue;
      }
      if (i === 0) {
        slots.push("open");
        continue;
      }
      let allRest = true;
      for (let d = 0; d < 7 && allRest; d += 1) {
        const day = new Date(weekStart);
        day.setDate(day.getDate() + d);
        allRest = restDays.has(localDayKey(day));
      }
      slots.push(allRest ? "rest" : "miss");
    }
    return slots;
  }

  const todayKey = localDayKey(now);
  return buildDailyWindows(now, 60)
    .filter((date) => isDueOnDate(habit, date))
    .map((day): StreakSlot => {
      if (hitFor(day, endOfDay(day))) return "hit";
      const key = localDayKey(day);
      if (key === todayKey) return "open";
      return restDays.has(key) ? "rest" : "miss";
    });
}

function streakForHabit(habit: HabitWithRelations, now: Date, restDays: ReadonlySet<string>) {
  const result = forgivingStreak(
    streakSlots(habit, now, restDays, (start, end) => keptAliveForWindow(habit, start, end).completed),
  );
  return { currentStreak: result.current, longestStreak: result.longest, streakAtRisk: result.atRisk };
}

function keptAliveStreakForHabit(
  habit: HabitWithRelations,
  now: Date,
  restDays: ReadonlySet<string>,
) {
  return forgivingStreak(
    streakSlots(habit, now, restDays, (start, end) => keptAliveForWindow(habit, start, end).keptAlive),
  ).current;
}

/**
 * This-week adherence: across the seven days of the current week, how many
 * scheduled days the habit ran (had a full entry or any tracked time) and the
 * average local start time on those days. Future days count toward `dueDays`
 * but never as ran. The server runtime is TZ-pinned, so getHours/getMinutes
 * read local wall-clock time.
 */
function weekAdherenceForHabit(habit: HabitWithRelations, now: Date) {
  const weekStart = startOfWeek(now);
  let dueDays = 0;
  let ranDays = 0;
  const startMinutes: number[] = [];

  for (let offset = 0; offset < 7; offset += 1) {
    const day = new Date(weekStart);
    day.setDate(day.getDate() + offset);
    if (!isDueOnDate(habit, day)) continue;
    dueDays += 1;

    const dayEnd = endOfDay(day);
    const dayFullEntries = fullEntries(habit.entries).filter(
      (entry) => entry.loggedAt >= day && entry.loggedAt < dayEnd,
    );
    const dayTimeEntries = habit.timeEntries.filter(
      (entry) => entry.startedAt >= day && entry.startedAt < dayEnd,
    );
    if (dayFullEntries.length === 0 && dayTimeEntries.length === 0) continue;

    ranDays += 1;
    // Earliest signal that day — prefer tracked-time starts (when it actually
    // happened), fall back to manual log timestamps.
    const stamps = [
      ...dayTimeEntries.map((entry) => entry.startedAt),
      ...dayFullEntries.map((entry) => entry.loggedAt),
    ];
    const earliest = stamps.reduce((best, current) =>
      current < best ? current : best,
    );
    startMinutes.push(earliest.getHours() * 60 + earliest.getMinutes());
  }

  const avgStartMinutes =
    startMinutes.length > 0
      ? Math.round(
          startMinutes.reduce((sum, value) => sum + value, 0) /
            startMinutes.length,
        )
      : null;

  return { ranDays, dueDays, avgStartMinutes };
}

const STRENGTH_LOOKBACK_DAYS = 120;

/**
 * Slot values for habitStrength, oldest first, from the later of the habit's
 * creation and the lookback window. The current day/week only counts once it
 * has progress, so an unfinished today never drags the score down.
 */
function strengthForHabit(habit: HabitWithRelations, now: Date): number {
  const floor = startOfDay(now);
  floor.setDate(floor.getDate() - STRENGTH_LOOKBACK_DAYS);
  const created = startOfDay(habit.createdAt);
  const begin = created > floor ? created : floor;
  const target = Math.max(1, habit.targetCount);
  const slotValue = (start: Date, end: Date, isCurrent: boolean): number | null => {
    const entries = habit.entries.filter((entry) => entry.loggedAt >= start && entry.loggedAt < end);
    const timeEntries = habit.timeEntries.filter((entry) => entry.startedAt >= start && entry.startedAt < end);
    const progress = progressForWindow(habit, entries, timeEntries);
    const keptAlive = entries.some((entry) => entry.mode === "fallback" || entry.mode === "recovery");
    const value = Math.max(Math.min(1, progress / target), keptAlive ? 0.5 : 0);
    if (isCurrent && value === 0) return null;
    return value;
  };

  const slots: number[] = [];
  if (habit.cadence === "weekly") {
    const thisWeek = startOfWeek(now);
    const cursor = startOfWeek(begin);
    while (cursor <= thisWeek) {
      const value = slotValue(new Date(cursor), endOfWeek(cursor), cursor.getTime() === thisWeek.getTime());
      if (value !== null) slots.push(value);
      cursor.setDate(cursor.getDate() + 7);
    }
    return habitStrength(slots, 1);
  }

  const today = startOfDay(now);
  const cursor = new Date(begin);
  while (cursor <= today) {
    if (isDueOnDate(habit, cursor)) {
      const value = slotValue(new Date(cursor), endOfDay(cursor), cursor.getTime() === today.getTime());
      if (value !== null) slots.push(value);
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  const perWeek =
    habit.cadence === "weekdays" ? 5 : habit.cadence === "custom" ? parseHabitDays(habit.daysOfWeek).length || 7 : 7;
  return habitStrength(slots, perWeek);
}

export function summarizeHabit(
  habit: HabitWithRelations,
  now: Date,
  /** Local day keys the person marked as rest days (see services/streaks). */
  restDays: ReadonlySet<string> = new Set(),
): HabitSummary {
  const todayStart = startOfDay(now);
  const tomorrow = endOfDay(now);
  const weekStart = startOfWeek(now);
  const weekEnd = endOfWeek(now);
  const todayEntries = habit.entries.filter((entry) => entry.loggedAt >= todayStart && entry.loggedAt < tomorrow);
  const todayTimeEntries = habit.timeEntries.filter((entry) => entry.startedAt >= todayStart && entry.startedAt < tomorrow);
  const entriesToday = fullEntries(todayEntries).reduce((sum, entry) => sum + entry.quantity, 0);
  const trackedMinutesToday = minutesFromEntries(todayTimeEntries);
  const progressToday = progressForWindow(habit, todayEntries, todayTimeEntries);
  const progressThisWeek = progressForRange(habit, habit.entries, habit.timeEntries, weekStart, weekEnd);
  const dueToday = isDueOnDate(habit, now);
  const completedToday = progressToday >= habit.targetCount;
  const completedThisWeek = progressThisWeek >= habit.targetCount;
  const { currentStreak, longestStreak, streakAtRisk } = streakForHabit(habit, now, restDays);
  const keptAliveStreak = keptAliveStreakForHabit(habit, now, restDays);
  const fallbackLoggedToday = todayEntries.some((entry) => entry.mode === "fallback");
  const recoveryLoggedToday = todayEntries.some((entry) => entry.mode === "recovery");
  const keptAliveToday = completedToday || fallbackLoggedToday || recoveryLoggedToday;
  const needsSaveToday = dueToday && !completedToday && !keptAliveToday;

  const recentDays = buildDailyWindows(now, 14).map((day) => {
    const nextDay = endOfDay(day);
    const due = isDueOnDate(habit, day);
    const entries = habit.entries.filter((entry) => entry.loggedAt >= day && entry.loggedAt < nextDay);
    const timeEntries = habit.timeEntries.filter((entry) => entry.startedAt >= day && entry.startedAt < nextDay);
    const progress = progressForWindow(habit, entries, timeEntries);
    const completed = due ? progress >= habit.targetCount : progress > 0;
    const keptAlive = due ? completed || entries.some((entry) => entry.mode === "fallback" || entry.mode === "recovery") : completed;
    return {
      dateKey: day.toISOString().slice(0, 10),
      label: day.toLocaleDateString([], { weekday: "short" }).slice(0, 2),
      due,
      progress,
      completed,
      keptAlive,
      mode: modeForWindow(entries, completed),
    };
  });

  const last30Due = buildDailyWindows(now, 30).filter((day) => isDueOnDate(habit, day));
  const completedCount = last30Due.filter((day) => {
    const nextDay = endOfDay(day);
    const entries = habit.entries.filter((entry) => entry.loggedAt >= day && entry.loggedAt < nextDay);
    const timeEntries = habit.timeEntries.filter((entry) => entry.startedAt >= day && entry.startedAt < nextDay);
    const progress = progressForWindow(habit, entries, timeEntries);
    return progress >= habit.targetCount;
  }).length;
  const keptAliveCount = last30Due.filter((day) => {
    const nextDay = endOfDay(day);
    const entries = habit.entries.filter((entry) => entry.loggedAt >= day && entry.loggedAt < nextDay);
    const timeEntries = habit.timeEntries.filter((entry) => entry.startedAt >= day && entry.startedAt < nextDay);
    const progress = progressForWindow(habit, entries, timeEntries);
    return progress >= habit.targetCount || entries.some((entry) => entry.mode === "fallback" || entry.mode === "recovery");
  }).length;

  return {
    ...habit,
    entriesToday,
    trackedMinutesToday,
    progressToday,
    completedToday,
    progressThisWeek,
    completedThisWeek,
    dueToday,
    currentStreak,
    keptAliveStreak,
    longestStreak,
    streakAtRisk,
    completionRate30d: last30Due.length > 0 ? Math.round((completedCount / last30Due.length) * 100) : 0,
    keptAliveRate30d: last30Due.length > 0 ? Math.round((keptAliveCount / last30Due.length) * 100) : 0,
    fallbackLoggedToday,
    recoveryLoggedToday,
    keptAliveToday,
    needsSaveToday,
    salvageLabel: habit.fallbackTitle ?? (habit.rescuePrompt ? "Run recovery" : null),
    weekAdherence: weekAdherenceForHabit(habit, now),
    strength: strengthForHabit(habit, now),
    healthMetric: null,
    focus: null,
    cue: null,
    recentDays,
    dayPartLabel: HABIT_DAY_PART_LABELS[normalizeDayPart(habit.dayPart)],
    cadenceLabel:
      habit.cadence === "custom"
        ? parseHabitDays(habit.daysOfWeek)
            .map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day])
            .join(" · ")
        : habit.cadence === "weekdays"
          ? "Mon-Fri"
          : habit.cadence === "weekly"
            ? "Weekly"
            : "Daily",
    targetLabel:
      habit.goalUnit === "check"
        ? habit.targetCount === 1
          ? "Complete once"
          : `${habit.targetCount} checks`
        : habit.goalUnit === "count"
          ? `${habit.targetCount.toLocaleString("en-US")} ${habit.cadence === "weekly" ? "a week" : "a day"}`
          : `${formatHabitQuantity(habit.targetCount, habit.goalUnit as HabitGoalUnit)} target`,
  };
}

export function resolveHabitTaskLane(habit: HabitSummary): DoLane | null {
  if (habit.archivedAt) return null;
  if (habit.cadence === "weekly") {
    if (habit.completedThisWeek || habit.keptAliveToday) return null;
    return habit.dueToday ? "today" : "next";
  }
  if (!habit.dueToday || habit.completedToday || habit.keptAliveToday) return null;
  return "today";
}

function groupByDay<T>(rows: T[], at: (row: T) => Date): Map<string, T[]> {
  const byDay = new Map<string, T[]>();
  for (const row of rows) {
    const key = localDayKey(at(row));
    byDay.set(key, [...(byDay.get(key) ?? []), row]);
  }
  return byDay;
}

/**
 * Every daily-style habit's days from `from` through today, by local day: due
 * and done or not. A habit counts from the day it was created until the day it
 * was archived, so past days keep the habits they had. Weekly habits are left
 * out: they aren't owed on any one day.
 */
export function habitDays(
  habits: HabitWithRelations[],
  from: Date,
  now: Date,
): Map<string, Array<{ id: string; title: string; done: boolean }>> {
  const byDay = new Map<string, Array<{ id: string; title: string; done: boolean }>>();
  const days: Date[] = [];
  for (let day = startOfDay(from); day <= now; day = endOfDay(day)) days.push(day);
  for (const habit of habits) {
    if (habit.cadence === "weekly") continue;
    const entries = groupByDay(habit.entries, (entry) => entry.loggedAt);
    const timeEntries = groupByDay(habit.timeEntries, (entry) => entry.startedAt);
    const created = localDayKey(habit.createdAt);
    const archived = habit.archivedAt ? localDayKey(habit.archivedAt) : null;
    for (const day of days) {
      const key = localDayKey(day);
      const done = progressForWindow(habit, entries.get(key) ?? [], timeEntries.get(key) ?? []) >= habit.targetCount;
      const due = key >= created && (archived === null || key < archived) && isDueOnDate(habit, day);
      if (!done && !due) continue;
      byDay.set(key, [...(byDay.get(key) ?? []), { id: habit.id, title: habit.title, done }]);
    }
  }
  return byDay;
}
