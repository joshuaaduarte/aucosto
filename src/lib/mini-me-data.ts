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
  type MiniMeInput,
  type MiniMeView,
} from "@/lib/mini-me";
import { lockTaskIdsFromMeta } from "@/lib/app-lock";
import {
  deriveEarning,
  FIRST_BUILD,
  FRESH_START_DAY,
  liveFrom,
  startOfDayKey,
  tallyDays,
  weeksToBank,
  type BankedWeek,
  type DayTally,
  type EarningView,
} from "@/lib/mini-me-earning";
import { cleanBlocks, deriveFocus, doneMoments, type FocusView, wornFit, type WornFit } from "@/lib/mini-me-focus";
import { moodKey } from "@/lib/mini-me-look";
import { isOnTheRoad, planRoutine, type Routine } from "@/lib/mini-me-routine";
import { getCurrentPlace, listLocationSignalsBetween } from "@/lib/services/location";
import { DEFAULT_WATCHED_APPS } from "@/lib/phone-nudges";
import { PHONE_LOCK_TASKS_AUTO_EVENT, PHONE_LOCK_TASKS_SET_EVENT } from "@/lib/services/app-lock";
import { listCompletedDoItemsSince } from "@/lib/services/do";
import { findLatestEvent, listEventsOfTypeSince } from "@/lib/services/events";
import { listOpenPurchaseSuggestions } from "@/lib/services/finance/suggestions";
import { listHabits, type HabitSummary } from "@/lib/services/habits";
import { getPhoneWatchSettings, listPhoneSessionsSince } from "@/lib/services/phone";
import {
  getMiniBuildPick,
  getMiniStartMode,
  listMiniFitPicks,
  listMiniOpened,
  listMiniPurchases,
  listMiniWeeks,
  recordMiniWeek,
} from "@/lib/services/mini-me";
import { getLowDay, listRestDays } from "@/lib/services/streaks";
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
  /** What he has earned, what's waiting to be opened and what's next. */
  earning: EarningView;
  routine: Routine;
  /** The everyday fit picked (context fits like PJs are in routine.outfit). */
  fit: WornFit;
};

/** Names of the watched apps, lower case (the usual ones until some are picked). */
function watchedAppNames(watch: Awaited<ReturnType<typeof getPhoneWatchSettings>> | null): Set<string> {
  const picked = watch ? [...watch.nudge, ...watch.pause, ...watch.lock] : [];
  return new Set((picked.length > 0 ? picked : [...DEFAULT_WATCHED_APPS]).map((app) => app.toLowerCase()));
}

type EarnSources = {
  entries: Awaited<ReturnType<typeof listEntriesBetween>>;
  sessions: Awaited<ReturnType<typeof listPhoneSessionsSince>>;
  watched: Set<string>;
  tasks: Array<{ refId: string | null; at: Date }>;
  habits: Array<{ refId: string | null; at: Date }>;
  picksSet: Array<{ refId: string | null; meta: unknown }>;
  picksAuto: Array<{ refId: string | null; meta: unknown }>;
};

/** Timers, phone use, tasks and habits since `from`, as clean time and day totals. */
function countDays(src: EarnSources, from: string, now: Date) {
  const start = startOfDayKey(from);
  const apps = src.sessions
    .filter((session) => src.watched.has(session.app.toLowerCase()))
    .map((session) => ({ app: session.app, start: session.start, end: session.end }));
  const clean = cleanBlocks(
    src.entries.map((entry) => ({ start: entry.startedAt, end: entry.endedAt, category: entry.category ?? null, createdAt: entry.createdAt })),
    apps,
    now,
  );
  const moments = doneMoments(
    src.tasks.filter((row) => row.at >= start),
    src.habits.filter((row) => row.at >= start),
    streakDayKey,
  );
  // The day's three: the ones he picked, else the top of Today. Newest first, so the first per day wins.
  const picks = new Map<string, readonly string[]>();
  for (const event of [...src.picksSet, ...src.picksAuto]) {
    const ids = lockTaskIdsFromMeta(event.meta);
    if (event.refId && ids.length > 0 && !picks.has(event.refId)) picks.set(event.refId, ids);
  }
  return { apps, clean, days: tallyDays({ blocks: clean.blocks, tasks: moments.tasks, habits: moments.habits, picks, from }) };
}

/** The event reads behind countDays (timers and phone use are read by the caller, who needs them anyway). */
function readDone(userId: string, since: Date) {
  return Promise.all([
    listEventsOfTypeSince(userId, "do.completed", since, { limit: 1000 }),
    listEventsOfTypeSince(userId, "habit.logged", since, { limit: 1500 }),
    // Picks can be made the evening before.
    listEventsOfTypeSince(userId, PHONE_LOCK_TASKS_SET_EVENT, new Date(since.getTime() - 2 * 86_400_000), { limit: 200 }),
    listEventsOfTypeSince(userId, PHONE_LOCK_TASKS_AUTO_EVENT, new Date(since.getTime() - 2 * 86_400_000), { limit: 200 }),
  ]);
}

/**
 * Save the totals of weeks that are over, so his page reads a few rows
 * instead of a year of timers. Run after the response by Today and his page;
 * strict (a failed read must never be saved as an empty week). Returns how
 * many were saved.
 */
export async function bankMiniWeeks(userId: string, now: Date = new Date()): Promise<number> {
  const banked = await listMiniWeeks(userId);
  const from = liveFrom(banked);
  const today = streakDayKey(now);
  if (weeksToBank(banked, [], today).length === 0) return 0;
  const since = startOfDayKey(from);
  const [entries, sessions, watch, [tasks, habits, picksSet, picksAuto]] = await Promise.all([
    listEntriesBetween(userId, { from: since, to: now }),
    listPhoneSessionsSince(userId, since, now),
    getPhoneWatchSettings(userId),
    readDone(userId, since),
  ]);
  const { days } = countDays({ entries, sessions, watched: watchedAppNames(watch), tasks, habits, picksSet, picksAuto }, from, now);
  const weeks = weeksToBank(banked, days, today);
  for (const week of weeks) await recordMiniWeek(userId, week);
  return weeks.length;
}

type Loaded = {
  input: MiniMeInput;
  focus: FocusView;
  earning: EarningView;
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
  // Finished weeks come as saved totals; only the days since are read in full.
  const weeks = await safe("weeks", () => listMiniWeeks(userId), [] as BankedWeek[]);
  const from = liveFrom(weeks);
  const lookback = new Date(Math.min(todayStart.getTime(), phoneStart.getTime(), startOfDayKey(from).getTime()));

  const [allSessions, watch, allEntries, purchases, done, glance, blocks, mealsToday, lastMeal, habits, waiting, lowDay, doneEvents, place, signals, fitPicks, opened, pick, mode, restDays] =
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
      safe("done", () => readDone(userId, lookback), [[], [], [], []] as Awaited<ReturnType<typeof readDone>>),
      safe("place", () => getCurrentPlace(userId), null),
      safe("signals", () => listLocationSignalsBetween(userId, { from: new Date(now.getTime() - 45 * 60_000), to: now }), []),
      safe("fit picks", () => listMiniFitPicks(userId), []),
      safe("opened", () => listMiniOpened(userId), []),
      safe("build", () => getMiniBuildPick(userId), { key: FIRST_BUILD, base: 0 }),
      safe("start", () => getMiniStartMode(userId), "fresh" as const),
      safe("rest days", () => listRestDays(userId, startOfDayKey(FRESH_START_DAY)), new Set<string>()),
    ]);

  const sessions = allSessions.filter((session) => session.end.getTime() > phoneStart.getTime());
  const entries = allEntries.filter((entry) => (entry.endedAt ?? now).getTime() > todayStart.getTime());

  // Phone: only the watched apps count.
  const watchedNames = watchedAppNames(watch);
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

  const [tasks, habitRows, picksSet, picksAuto] = doneEvents;
  const counted = countDays(
    { entries: allEntries, sessions: allSessions, watched: watchedNames, tasks, habits: habitRows, picksSet, picksAuto },
    from,
    now,
  );
  const days: DayTally[] = [...weeks.flatMap((week) => week.days), ...counted.days];
  const earning = deriveEarning({ now, days, opened, purchases, pick, mode, restDays });
  const running = allEntries.find((entry) => entry.endedAt === null) ?? null;
  const focus = deriveFocus({
    now,
    running: running ? { label: running.label, category: running.category ?? null, start: running.startedAt } : null,
    clean: counted.clean,
    apps: counted.apps,
    parts: earning.parts,
    owned: earning.owned,
  });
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
  };
  return {
    input,
    focus,
    earning,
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

/** What he has earned and the shop alone (for the checks before opening, building or buying). */
export async function loadMiniEarning(ctx: MiniMeContext, now: Date = new Date()): Promise<{ focus: FocusView; earning: EarningView }> {
  const { focus, earning } = await loadAll(ctx, now);
  return { focus, earning };
}

/** Mini Josh for Today and his page. Null on any failure. */
export async function loadMiniMe(ctx: MiniMeContext, now: Date = new Date()): Promise<MiniMeFull | null> {
  try {
    const { input, focus, earning, timer, appOpen, place, onTheRoad, fitPicks } = await loadAll(ctx, now);
    const view = deriveMiniMe(input);
    const owned = focus.owned;
    const has = new Set(earning.has);
    const making = (place: "printer" | "woodshop") => (earning.build?.place === place ? earning.build.name : null);
    const routine = planRoutine({
      now,
      timer,
      appOpen,
      stage: view.stage,
      built: { printer: has.has("printer"), woodshop: has.has("woodshop") },
      owned: { beanBag: owned.includes("bean_bag") },
      making: { printer: making("printer"), woodshop: making("woodshop") },
      place,
      onTheRoad,
      fit: wornFit(fitPicks, owned),
    });
    return {
      ...view,
      mood: moodKey(view.stage, focus.building),
      focus,
      earning,
      routine,
      fit: wornFit(fitPicks, owned),
    };
  } catch (error) {
    console.error("[mini-me] load failed", error);
    return null;
  }
}
