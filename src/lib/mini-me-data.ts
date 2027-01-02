// Loads everything Mini Josh reads, then hands it to the pure rules in
// src/lib/mini-me.ts. Composes services only (no prisma here). Every read
// degrades on its own: a broken source reads as "nothing arrived", and the
// whole loader returns null rather than throw, so Today never breaks over him.

import "server-only";
import { appUseTotals, phoneDayStart } from "@/lib/app-usage";
import { loadHealthGlance } from "@/lib/health-history";
import { HEALTH_BLOCK_LOGGED_EVENT, HEALTH_TOTALS_EVENT, storedBlocksSince } from "@/lib/health-confirmations";
import { SLEEP_MIN_MINUTES, STEPS_TARGET } from "@/lib/health-guide";
import { foldTotalsDays, foldTotalsNights, readHealthTotalsMeta } from "@/lib/health-sync";
import { isMovementEntry, localDayKey, mergeNights, nightMinutes } from "@/lib/health-trends";
import { HEALTH_MEAL_LOGGED_EVENT, loadFoodLog } from "@/lib/meal-log";
import { loadGreenDays } from "@/lib/day-score-data";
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
import { moodKey, type MoodKey } from "@/lib/mini-me-look";
import type { CareKey } from "@/lib/mini-me-rooms";
import { anaActivity, isOnTheRoad, planRoutine, type AnaActivity, type Routine, type RoutineInput } from "@/lib/mini-me-routine";
import { getCalendarItemCategoryIds, listCalendarItems } from "@/lib/services/calendar";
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
import { listSleepSessions } from "@/lib/services/rhythms";
import { getLowDay, listRestDays } from "@/lib/services/streaks";
import { listEntriesBetween } from "@/lib/services/time";
import { listTimeCategories } from "@/lib/services/time-categories";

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
  /** Ana in their bedroom, wherever he is. */
  anaHome: AnaActivity | null;
  /** The face to draw: his mood, or a let-down one while he's doing it without you and an app is open. */
  face: MoodKey;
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
  care: CareSources;
  teethHabitId: string | null;
  green: ReadonlySet<string>;
};

/** What fills the rooms: health totals, workouts, sleep and meals since the day counting starts from. */
type CareSources = {
  totals: Array<{ at: Date; meta: unknown }>;
  workouts: Array<{ kind: string; startsAt: Date }>;
  sleeps: Array<{ startedAt: Date; endedAt: Date | null }>;
  meals: Array<{ at: Date }>;
};
const NO_CARE: CareSources = { totals: [], workouts: [], sleeps: [], meals: [] };

async function readCare(userId: string, since: Date, now: Date): Promise<CareSources> {
  // A night belongs to its morning, so it starts the evening before.
  const eve = new Date(since.getTime() - 18 * 3_600_000);
  const [totals, workouts, sleeps, food] = await Promise.all([
    listEventsOfTypeSince(userId, HEALTH_TOTALS_EVENT, eve, { limit: 1000 }),
    storedBlocksSince(userId, since),
    listSleepSessions(userId, { from: eve, to: now }),
    loadFoodLog(userId, since, now),
  ]);
  return { totals, workouts, sleeps, meals: food.meals };
}

/** Shorter than this is a stroll to the car, not a day you moved. */
const MOVE_MIN_MINUTES = 10;

/** The days each kind of care happened (src/lib/mini-me-rooms.ts says what they open). */
function careDays(src: Pick<EarnSources, "care" | "entries" | "habits" | "teethHabitId">, now: Date): Record<CareKey, Set<string>> {
  const totals = src.care.totals.map((event) => ({ at: event.at, meta: readHealthTotalsMeta(event.meta) }));
  const moved = new Set<string>();
  for (const entry of src.entries) {
    const minutes = ((entry.endedAt ?? now).getTime() - entry.startedAt.getTime()) / 60_000;
    if (minutes >= MOVE_MIN_MINUTES && isMovementEntry({ label: entry.label, category: entry.category ?? null })) moved.add(localDayKey(entry.startedAt));
  }
  for (const block of src.care.workouts) if (block.kind === "workout") moved.add(localDayKey(block.startsAt));
  for (const [day, sums] of foldTotalsDays(totals)) if ((sums.steps ?? 0) >= STEPS_TARGET) moved.add(day);
  return {
    moved,
    ate: new Set(src.care.meals.map((meal) => localDayKey(meal.at))),
    slept: new Set(
      mergeNights({ healthNights: foldTotalsNights(totals), sleepSessions: src.care.sleeps })
        .filter((night) => nightMinutes(night) >= SLEEP_MIN_MINUTES)
        .map((night) => night.date),
    ),
    brushed: new Set(src.habits.filter((row) => row.refId !== null && row.refId === src.teethHabitId).map((row) => streakDayKey(row.at))),
  };
}

const teethHabitOf = (habits: HabitSummary[]) => habits.find((habit) => !habit.archivedAt && isTeethHabitTitle(habit.title)) ?? null;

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
  return { apps, clean, days: tallyDays({ blocks: clean.blocks, tasks: moments.tasks, habits: moments.habits, picks, care: careDays(src, now), green: src.green, from }) };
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
  const [entries, sessions, watch, [tasks, habits, picksSet, picksAuto], care, habitList, green] = await Promise.all([
    listEntriesBetween(userId, { from: since, to: now }),
    listPhoneSessionsSince(userId, since, now),
    getPhoneWatchSettings(userId),
    readDone(userId, since),
    readCare(userId, since, now),
    listHabits(userId),
    loadGreenDays(userId, since, now),
  ]);
  const { days } = countDays(
    { entries, sessions, watched: watchedAppNames(watch), tasks, habits, picksSet, picksAuto, care, teethHabitId: teethHabitOf(habitList)?.id ?? null, green },
    from,
    now,
  );
  const weeks = weeksToBank(banked, days, today);
  for (const week of weeks) await recordMiniWeek(userId, week);
  return weeks.length;
}

type Loaded = {
  input: MiniMeInput;
  focus: FocusView;
  earning: EarningView;
  timer: { label: string; category: string | null } | null;
  plan: NonNullable<RoutineInput["plan"]> | null;
  appOpen: string | null;
  appJustNow: string | null;
  place: string | null;
  onTheRoad: boolean;
  fitPicks: Array<{ meta: unknown; at: Date }>;
};

/** The timed block on the calendar right now, if it isn't done: the one that started last wins an overlap. */
async function loadPlanNow(userId: string, now: Date): Promise<Loaded["plan"]> {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  const items = await listCalendarItems(userId, { from, to });
  const block = items
    .filter((item) => !item.allDay && item.startsAt <= now && item.endsAt > now && !/done|completed|cancel|skipped/i.test(item.status))
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())[0];
  if (!block) return null;
  const [ids, categories] = await Promise.all([getCalendarItemCategoryIds(userId, [block.id]), listTimeCategories(userId, { includeHidden: true })]);
  const categoryId = ids.get(block.id);
  return {
    label: block.title,
    category: categories.find((category) => category.id === categoryId)?.name ?? null,
    end: block.endsAt,
    itemId: block.id,
  };
}

/** Closed this recently still counts as "you were just on it". */
const JUST_NOW_MS = 10 * 60_000;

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

  const [allSessions, watch, allEntries, purchases, done, glance, blocks, care, lastMeal, habits, waiting, lowDay, doneEvents, place, signals, fitPicks, opened, pick, mode, restDays, plan, green] =
    await Promise.all([
      safe("phone", () => listPhoneSessionsSince(userId, lookback, now), []),
      safe("watch", () => getPhoneWatchSettings(userId), null),
      safe("time", () => listEntriesBetween(userId, { from: lookback, to: now }), []),
      safe("purchases", () => listMiniPurchases(userId), []),
      safe("tasks", () => listCompletedDoItemsSince(userId, phoneStart), []),
      safe("health", () => loadHealthGlance(userId, now), null),
      safe("workouts", () => listEventsOfTypeSince(userId, HEALTH_BLOCK_LOGGED_EVENT, todayStart, { limit: 10 }), []),
      safe("care", () => readCare(userId, new Date(Math.min(todayStart.getTime(), startOfDayKey(from).getTime())), now), NO_CARE),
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
      safe("plan", () => loadPlanNow(userId, now), null),
      safe("green days", () => loadGreenDays(userId, startOfDayKey(from), now), new Set<string>()),
    ]);
  const mealsToday = care.meals.filter((meal) => meal.at >= todayStart);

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
  const teethHabit = teethHabitOf(habits);
  const focusHabits = active.filter((habit) => habit.focus === "focus" && habit !== teethHabit);
  const watchedHabits = focusHabits.length > 0 ? focusHabits : active.filter((h) => h.cadence === "daily" && h !== teethHabit);
  const todayKey = streakDayKey(now);
  const habitsMissedTwice = watchedHabits
    .filter((habit) => missedTwiceInARow(habit.recentDays, todayKey))
    .map((habit) => habit.title.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ""));

  const [tasks, habitRows, picksSet, picksAuto] = doneEvents;
  const counted = countDays(
    { entries: allEntries, sessions: allSessions, watched: watchedNames, tasks, habits: habitRows, picksSet, picksAuto, care, teethHabitId: teethHabit?.id ?? null, green },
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
  const justNow = watched
    .filter((session) => !session.ongoing && now.getTime() - session.end.getTime() < JUST_NOW_MS)
    .sort((a, b) => b.end.getTime() - a.end.getTime())[0];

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
    plan,
    // A timer started after the app opened means you came back to him (the phone doesn't always say it closed).
    appOpen: open && !(running && running.startedAt > open.start) ? open.app : null,
    appJustNow: justNow?.app ?? null,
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
    const { input, focus, earning, timer, plan, appOpen, appJustNow, place, onTheRoad, fitPicks } = await loadAll(ctx, now);
    const view = deriveMiniMe(input);
    const owned = focus.owned;
    const has = new Set(earning.has);
    const making = (place: "printer" | "woodshop") => (earning.build?.place === place ? earning.build.name : null);
    const routine = planRoutine({
      now,
      timer,
      plan,
      appOpen,
      appJustNow,
      phoneMinutes: input.phone?.minutes ?? 0,
      stage: view.stage,
      built: { printer: has.has("printer"), woodshop: has.has("woodshop") },
      owned: { beanBag: owned.includes("bean_bag") },
      making: { printer: making("printer"), woodshop: making("woodshop") },
      place,
      onTheRoad,
      fit: wornFit(fitPicks, owned),
    });
    const mood = moodKey(view.stage, focus.building);
    return {
      ...view,
      mood,
      face: routine.alone?.level === 2 && (mood === "bright" || mood === "good" || mood === "focus") ? "drifting" : mood,
      focus,
      earning,
      routine,
      anaHome: anaActivity(now, "bedroom"),
      fit: wornFit(fitPicks, owned),
    };
  } catch (error) {
    console.error("[mini-me] load failed", error);
    return null;
  }
}
