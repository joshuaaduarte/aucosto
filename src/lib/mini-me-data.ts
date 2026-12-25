// Loads everything Mini Josh reads, then hands it to the pure rules in
// src/lib/mini-me.ts. Composes services only (no prisma here). Every read
// degrades on its own: a broken source reads as "nothing arrived", and the
// whole loader returns null rather than throw, so Today never breaks over him.

import "server-only";
import { appUseTotals, phoneDayStart } from "@/lib/app-usage";
import { loadHealthGlance } from "@/lib/health-history";
import { HEALTH_BLOCK_LOGGED_EVENT } from "@/lib/health-confirmations";
import { HEALTH_MEAL_LOGGED_EVENT, loadFoodLog } from "@/lib/meal-log";
import { streakDayKey } from "@/lib/app-streak";
import {
  deriveMiniMe,
  isTeethHabitTitle,
  missedTwiceInARow,
  pointsFromRows,
  type MiniMeInput,
  type MiniMeView,
} from "@/lib/mini-me";
import {
  deriveFocus,
  deriveWorkshop,
  doneMoments,
  FOCUS_LOOKBACK_DAYS,
  NO_FOCUS,
  type FocusView,
  type StationWork,
  wornFit,
  type WornFit,
} from "@/lib/mini-me-focus";
import { moodKey } from "@/lib/mini-me-look";
import { isOnTheRoad, planRoutine, type Routine } from "@/lib/mini-me-routine";
import { getCurrentPlace, listLocationSignalsBetween } from "@/lib/services/location";
import { DEFAULT_WATCHED_APPS } from "@/lib/phone-nudges";
import { listCompletedDoItemsSince } from "@/lib/services/do";
import { findLatestEvent, listEventDayRows, listEventsOfTypeSince } from "@/lib/services/events";
import { listOpenPurchaseSuggestions } from "@/lib/services/finance/suggestions";
import { listHabits, type HabitSummary } from "@/lib/services/habits";
import { getPhoneWatchSettings, listPhoneSessionsSince } from "@/lib/services/phone";
import { listMiniFitPicks, listMiniPurchases } from "@/lib/services/mini-me";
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

export type MiniMeFull = MiniMeView & {
  focus: FocusView;
  workshop: StationWork[];
  routine: Routine;
  /** The everyday fit picked (context fits like PJs are in routine.outfit). */
  fit: WornFit;
};

type Loaded = {
  input: MiniMeInput;
  focus: FocusView;
  workshop: StationWork[];
  timer: { label: string; category: string | null } | null;
  appOpen: string | null;
  place: string | null;
  onTheRoad: boolean;
  fitPicks: Array<{ meta: unknown; at: Date }>;
};

async function loadAll(ctx: MiniMeContext, now: Date): Promise<Loaded> {
  const { userId } = ctx;
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  // Phone time, and the tracked time and tasks that weigh against it, start
  // over at 4 AM: scrolling past midnight is still last night's.
  const phoneStart = phoneDayStart(now);
  const lateStart = new Date(phoneStart);
  lateStart.setHours(21, 0, 0, 0);
  const lookback = new Date(todayStart);
  lookback.setDate(lookback.getDate() - FOCUS_LOOKBACK_DAYS);

  const [allSessions, watch, allEntries, purchases, done, glance, blocks, mealsToday, lastMeal, habits, waiting, lowDay, rows, taskEvents, habitEvents, place, signals, fitPicks] =
    await Promise.all([
      safe("phone", () => listPhoneSessionsSince(userId, lookback, now), []),
      safe("watch", () => getPhoneWatchSettings(userId), null),
      safe("time", () => listEntriesBetween(userId, { from: lookback, to: now }), []),
      safe("purchases", () => listMiniPurchases(userId), []),
      safe("tasks", () => listCompletedDoItemsSince(userId, phoneStart), []),
      safe("health", () => loadHealthGlance(userId, now), null),
      safe("workouts", () => listEventsOfTypeSince(userId, HEALTH_BLOCK_LOGGED_EVENT, todayStart, { limit: 10 }), []),
      safe("meals", () => loadFoodLog(userId, todayStart, now).then((food) => food.meals), []),
      safe("last meal", () => findLatestEvent(userId, HEALTH_MEAL_LOGGED_EVENT), null),
      safe("habits", () => listHabits(userId), [] as HabitSummary[]),
      ctx.financeVisible && ctx.financeUserId
        ? safe("money", () => listOpenPurchaseSuggestions(ctx.financeUserId as string, now).then((list) => list.length), null)
        : Promise.resolve(null),
      safe("low day", () => getLowDay(userId, streakDayKey(now), now).then((view) => view.state.on), false),
      safe("points", () => listEventDayRows([userId]), []),
      safe("task events", () => listEventsOfTypeSince(userId, "do.completed", lookback, { limit: 600 }), []),
      safe("habit events", () => listEventsOfTypeSince(userId, "habit.logged", lookback, { limit: 900 }), []),
      safe("place", () => getCurrentPlace(userId), null),
      safe("signals", () => listLocationSignalsBetween(userId, { from: new Date(now.getTime() - 45 * 60_000), to: now }), []),
      safe("fit picks", () => listMiniFitPicks(userId), []),
    ]);

  const sessions = allSessions.filter((session) => session.end.getTime() > phoneStart.getTime());
  const entries = allEntries.filter((entry) => (entry.endedAt ?? now).getTime() > todayStart.getTime());

  // Phone: only the watched apps count.
  const watchedNames = new Set(
    (watch ? [...watch.nudge, ...watch.pause, ...watch.lock] : [...DEFAULT_WATCHED_APPS]).map((app) =>
      app.toLowerCase(),
    ),
  );
  if (watchedNames.size === 0) for (const app of DEFAULT_WATCHED_APPS) watchedNames.add(app.toLowerCase());
  const watched = sessions.filter((session) => watchedNames.has(session.app.toLowerCase()));
  const totals = appUseTotals(watched, phoneStart, now);
  const minutes = totals.reduce((sum, total) => sum + total.minutes, 0);
  const late = now > lateStart ? appUseTotals(watched, lateStart, now).reduce((sum, t) => sum + t.minutes, 0) : 0;
  const top = [...totals].sort((a, b) => b.minutes - a.minutes)[0] ?? null;

  // Real tracked time today (a running timer counts up to now).
  const trackedMinutes = allEntries.reduce((sum, entry) => {
    const start = Math.max(entry.startedAt.getTime(), phoneStart.getTime());
    const end = (entry.endedAt ?? now).getTime();
    return end > start ? sum + (end - start) / 60_000 : sum;
  }, 0);

  const workoutToday =
    blocks.length > 0 ||
    entries.some((entry) => EXERCISE.test(`${entry.category ?? ""} ${entry.label}`) && entry.endedAt !== null);

  const active = habits.filter((habit) => !habit.archivedAt);
  const teethHabit = active.find((habit) => isTeethHabitTitle(habit.title)) ?? null;
  const focusHabits = active.filter((habit) => habit.focus === "focus" && habit !== teethHabit);
  const watchedHabits = focusHabits.length > 0 ? focusHabits : active.filter((h) => h.cadence === "daily" && h !== teethHabit);
  const todayKey = streakDayKey(now);
  const habitsMissedTwice = watchedHabits
    .filter((habit) => missedTwiceInARow(habit.recentDays, todayKey))
    .map((habit) => habit.title.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ""));

  const moments = doneMoments(taskEvents, habitEvents, streakDayKey);
  const focus = deriveFocus({
    now,
    entries: allEntries.map((entry) => ({
      start: entry.startedAt,
      end: entry.endedAt,
      category: entry.category ?? null,
      label: entry.label,
    })),
    apps: allSessions
      .filter((session) => watchedNames.has(session.app.toLowerCase()))
      .map((session) => ({ app: session.app, start: session.start, end: session.end })),
    purchases,
    done: { tasks: moments.tasks.length, habits: moments.habits.length },
  });
  const workshop = deriveWorkshop(purchases, [...moments.tasks, ...moments.habits]);
  const running = allEntries.find((entry) => entry.endedAt === null) ?? null;
  const open = watched.find((session) => session.ongoing && session.start <= now) ?? null;

  const input: MiniMeInput = {
    now,
    phone: sessions.length > 0 ? { minutes, lateMinutes: late, topApp: top?.app ?? null } : null,
    trackedMinutesToday: trackedMinutes,
    tasksDoneToday: done.length,
    sleepMinutes: glance?.sleepMinutes ?? null,
    stepsToday: glance?.stepsToday ?? null,
    workoutToday,
    meals: {
      today: mealsToday.length,
      // Today's newest meal by when it was eaten; before any, the last log.
      lastAt: mealsToday[mealsToday.length - 1]?.at ?? lastMeal?.at ?? null,
      everLogged: lastMeal !== null,
    },
    teeth: teethHabit ? { habitId: teethHabit.id, doneToday: teethHabit.completedToday } : null,
    habitsMissedTwice,
    moneyWaiting: waiting,
    lowDay,
    points: pointsFromRows(rows),
  };
  return {
    input,
    focus,
    workshop,
    timer: running ? { label: running.label, category: running.category ?? null } : null,
    appOpen: open?.app ?? null,
    place: place?.place ?? null,
    onTheRoad: isOnTheRoad(signals, now),
    fitPicks,
  };
}

export async function loadMiniMeInput(ctx: MiniMeContext, now: Date = new Date()): Promise<MiniMeInput> {
  return (await loadAll(ctx, now)).input;
}

/** The focus project and shop alone (for the buy action's checks). */
export async function loadMiniFocus(ctx: MiniMeContext, now: Date = new Date()): Promise<FocusView> {
  return (await loadAll(ctx, now)).focus;
}

/** Mini Josh for Today and his page. Null on any failure. */
export async function loadMiniMe(ctx: MiniMeContext, now: Date = new Date()): Promise<MiniMeFull | null> {
  try {
    const { input, focus, workshop, timer, appOpen, place, onTheRoad, fitPicks } = await loadAll(ctx, now);
    const view = deriveMiniMe(input);
    const owned = focus.owned;
    const making = (station: "printer" | "woodshop") =>
      workshop.find((w) => w.station === station)?.making?.name ?? null;
    const routine = planRoutine({
      now,
      timer,
      appOpen,
      stage: view.stage,
      built: { printer: owned.includes("printer"), woodshop: owned.includes("woodshop") },
      owned: { beanBag: owned.includes("bean_bag") },
      unlocks: { bed: view.unlocks.bed, arlo: view.unlocks.arlo },
      making: { printer: making("printer"), woodshop: making("woodshop") },
      place,
      onTheRoad,
      fit: wornFit(fitPicks, owned),
    });
    return {
      ...view,
      mood: moodKey(view.stage, focus.building),
      focus: focus ?? NO_FOCUS,
      workshop,
      routine,
      fit: wornFit(fitPicks, owned),
    };
  } catch (error) {
    console.error("[mini-me] load failed", error);
    return null;
  }
}
