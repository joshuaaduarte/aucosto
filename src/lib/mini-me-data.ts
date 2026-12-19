// Loads everything Mini Josh reads, then hands it to the pure rules in
// src/lib/mini-me.ts. Composes services only (no prisma here). Every read
// degrades on its own: a broken source reads as "nothing arrived", and the
// whole loader returns null rather than throw, so Today never breaks over him.

import "server-only";
import { appUseTotals } from "@/lib/app-usage";
import { loadHealthGlance } from "@/lib/health-history";
import { HEALTH_BLOCK_LOGGED_EVENT, HEALTH_MEAL_LOGGED_EVENT } from "@/lib/health-confirmations";
import { streakDayKey } from "@/lib/app-streak";
import {
  deriveMiniMe,
  isTeethHabitTitle,
  missedTwiceInARow,
  pointsFromRows,
  type MiniMeInput,
  type MiniMeView,
} from "@/lib/mini-me";
import { DEFAULT_WATCHED_APPS } from "@/lib/phone-nudges";
import { listCompletedDoItemsSince } from "@/lib/services/do";
import { findLatestEvent, listEventDayRows, listEventsOfTypeSince } from "@/lib/services/events";
import { listOpenPurchaseSuggestions } from "@/lib/services/finance/suggestions";
import { listHabits, type HabitSummary } from "@/lib/services/habits";
import { getPhoneWatchSettings, listPhoneSessionsSince } from "@/lib/services/phone";
import { getLowDay } from "@/lib/services/streaks";
import { listEntriesBetween } from "@/lib/services/time";

export type MiniMeContext = {
  userId: string;
  financeUserId: string | null;
  financeVisible: boolean;
};

const EXERCISE = /exercise|workout|run|gym|walk|swim|bike|ride|lift|yoga|train/i;

async function safe<T>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    console.error(`[mini-me] ${label} failed`, error);
    return fallback;
  }
}

export async function loadMiniMeInput(ctx: MiniMeContext, now: Date = new Date()): Promise<MiniMeInput> {
  const { userId } = ctx;
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const lateStart = new Date(todayStart);
  lateStart.setHours(21, 0, 0, 0);

  const [sessions, watch, entries, done, glance, blocks, mealsToday, lastMeal, habits, waiting, lowDay, rows] =
    await Promise.all([
      safe("phone", () => listPhoneSessionsSince(userId, todayStart, now), []),
      safe("watch", () => getPhoneWatchSettings(userId), null),
      safe("time", () => listEntriesBetween(userId, { from: todayStart, to: now }), []),
      safe("tasks", () => listCompletedDoItemsSince(userId, todayStart), []),
      safe("health", () => loadHealthGlance(userId, now), null),
      safe("workouts", () => listEventsOfTypeSince(userId, HEALTH_BLOCK_LOGGED_EVENT, todayStart, { limit: 10 }), []),
      safe("meals", () => listEventsOfTypeSince(userId, HEALTH_MEAL_LOGGED_EVENT, todayStart, { limit: 20 }), []),
      safe("last meal", () => findLatestEvent(userId, HEALTH_MEAL_LOGGED_EVENT), null),
      safe("habits", () => listHabits(userId), [] as HabitSummary[]),
      ctx.financeVisible && ctx.financeUserId
        ? safe("money", () => listOpenPurchaseSuggestions(ctx.financeUserId as string, now).then((list) => list.length), null)
        : Promise.resolve(null),
      safe("low day", () => getLowDay(userId, streakDayKey(now), now).then((view) => view.state.on), false),
      safe("points", () => listEventDayRows([userId]), []),
    ]);

  // Phone: only the watched apps count.
  const watchedNames = new Set(
    (watch ? [...watch.nudge, ...watch.pause, ...watch.lock] : [...DEFAULT_WATCHED_APPS]).map((app) =>
      app.toLowerCase(),
    ),
  );
  if (watchedNames.size === 0) for (const app of DEFAULT_WATCHED_APPS) watchedNames.add(app.toLowerCase());
  const watched = sessions.filter((session) => watchedNames.has(session.app.toLowerCase()));
  const totals = appUseTotals(watched, todayStart, now);
  const minutes = totals.reduce((sum, total) => sum + total.minutes, 0);
  const late = now > lateStart ? appUseTotals(watched, lateStart, now).reduce((sum, t) => sum + t.minutes, 0) : 0;
  const top = [...totals].sort((a, b) => b.minutes - a.minutes)[0] ?? null;

  // Real tracked time today (a running timer counts up to now).
  const trackedMinutes = entries.reduce((sum, entry) => {
    const start = Math.max(entry.startedAt.getTime(), todayStart.getTime());
    const end = (entry.endedAt ?? now).getTime();
    return end > start ? sum + (end - start) / 60_000 : sum;
  }, 0);

  const workoutToday =
    blocks.length > 0 ||
    entries.some((entry) => EXERCISE.test(`${entry.category ?? ""} ${entry.label}`) && entry.endedAt !== null);

  const active = habits.filter((habit) => !habit.archivedAt);
  const teethHabit = active.find((habit) => isTeethHabitTitle(habit.title)) ?? null;
  const focus = active.filter((habit) => habit.focus === "focus" && habit !== teethHabit);
  const watchedHabits = focus.length > 0 ? focus : active.filter((h) => h.cadence === "daily" && h !== teethHabit);
  const todayKey = streakDayKey(now);
  const habitsMissedTwice = watchedHabits
    .filter((habit) => missedTwiceInARow(habit.recentDays, todayKey))
    .map((habit) => habit.title.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ""));

  return {
    now,
    phone: sessions.length > 0 ? { minutes, lateMinutes: late, topApp: top?.app ?? null } : null,
    trackedMinutesToday: trackedMinutes,
    tasksDoneToday: done.length,
    sleepMinutes: glance?.sleepMinutes ?? null,
    stepsToday: glance?.stepsToday ?? null,
    workoutToday,
    meals: {
      today: mealsToday.length,
      lastAt: lastMeal?.at ?? null,
      everLogged: lastMeal !== null,
    },
    teeth: teethHabit ? { habitId: teethHabit.id, doneToday: teethHabit.completedToday } : null,
    habitsMissedTwice,
    moneyWaiting: waiting,
    lowDay,
    points: pointsFromRows(rows),
  };
}

/** Mini Josh for Today and his page. Null on any failure. */
export async function loadMiniMe(ctx: MiniMeContext, now: Date = new Date()): Promise<MiniMeView | null> {
  try {
    return deriveMiniMe(await loadMiniMeInput(ctx, now));
  } catch (error) {
    console.error("[mini-me] load failed", error);
    return null;
  }
}
