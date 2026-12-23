// "Today" for the iPhone app's native pieces: the running timer, what Start
// or Next would begin, the next blocks, Today-lane tasks, focus habits, and
// (for whoever can see them) money pace and the Home list. One read feeds the
// widgets, the offline screen and the Live Activity.
//
// A cross-tool orchestrator: composes services only, never prisma. The JSON
// shape must match `TodayPayload` in ios/App/Shared/TodayModels.swift.

import "server-only";
import { getRunningEntry, listEntriesBetween } from "@/lib/services/time";
import { getAppLock, getPhoneNudgeView } from "@/lib/services/phone";
import { lockHeadline, lockHint, type AppLockState } from "@/lib/app-lock";
import { LOCKABLE_APPS } from "@/lib/phone-nudges";
import { MOTION_NOTE } from "@/lib/motion-trips";
import { getRunningTimerCheck } from "@/lib/services/time-durations";
import { getCalendarItemCategoryIds, listCalendarItems } from "@/lib/services/calendar";
import { listTimeCategories } from "@/lib/services/time-categories";
import { listDoItems } from "@/lib/services/do";
import { listHabits, listHabitPreferences } from "@/lib/services/habits";
import { listHomeLists, listHomeTasks } from "@/lib/services/home";
import { listBills, listBudgets, listTransactions } from "@/lib/services/finance";
import { FLEXIBLE_BUDGET_KEY, buildPacing } from "@/lib/finance-pacing";
import { homeDaysUntil, homeDueLabel } from "@/lib/home";
import { moneyFreshness } from "@/lib/finance-freshness";
import { startOfMonth } from "@/lib/money";
import { categoryColor, normalizeCategory } from "@/lib/time-categories";
import {
  QUICK_START_DAYS,
  pickBlockToStart,
  pickQuickStarts,
  safeHex,
  timerTargetEnd,
  upcomingBlocks,
  type DeviceBlock,
} from "@/lib/native-timer";
import type { ViewerContext } from "@/lib/viewer-context";

const secs = (date: Date) => Math.floor(date.getTime() / 1000);

export type DeviceTodayBlock = {
  id: string;
  title: string;
  startsAt: number;
  endsAt: number;
  colorHex: string;
};

export type DeviceToday = {
  generatedAt: number;
  role: "owner" | "partner";
  name: string;
  running: {
    entryId: string;
    label: string;
    colorHex: string;
    startedAt: number;
    targetEnd: number | null;
    blockId: string | null;
  } | null;
  /** What Start (no timer) or Next (timer running) would begin. */
  nextBlock: DeviceTodayBlock | null;
  blocks: DeviceTodayBlock[];
  tasks: Array<{ id: string; title: string }>;
  habits: Array<{ id: string; title: string; done: boolean }>;
  trackedMinutesToday: number;
  /** One-tap Start buttons: the activities done most, around now first. */
  quickStarts: Array<{ label: string; colorHex: string }>;
  /** Watched phone apps today and the app lock, or null when not set up. */
  phone: {
    minutesToday: number;
    opensToday: number;
    topApp: string | null;
    lock: {
      status: AppLockState["status"];
      locked: boolean;
      headline: string;
      hint: string;
      tasksLeft: number;
      minutesLeft: number;
    } | null;
  } | null;
  money: {
    weekLeftCents: number | null;
    monthSpentCents: number;
    monthLimitCents: number | null;
  } | null;
  home: {
    listId: string | null;
    listName: string | null;
    items: Array<{ id: string; title: string; checked: boolean }>;
    openCount: number;
    dueChores: Array<{ id: string; title: string; dueLabel: string }>;
  } | null;
};

function dayBounds(now: Date) {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return { from, to };
}

/** Today's timed blocks with their colours resolved (category colour first). */
export async function loadDeviceBlocks(userId: string, now: Date): Promise<DeviceBlock[]> {
  const { from, to } = dayBounds(now);
  const [items, categories] = await Promise.all([
    listCalendarItems(userId, { from, to }),
    listTimeCategories(userId, { includeHidden: true }).catch(() => []),
  ]);
  const categoryIds = await getCalendarItemCategoryIds(
    userId,
    items.map((item) => item.id),
  ).catch(() => new Map<string, string | null>());
  const byId = new Map(categories.map((category) => [category.id, category]));
  return items.map((item) => {
    const category = byId.get(categoryIds.get(item.id) ?? "");
    const fallback =
      item.sourceTool === "do"
        ? categoryColor("do")
        : item.sourceTool === "habit"
          ? categoryColor("habit")
          : categoryColor("calendar");
    return {
      id: item.id,
      title: item.title,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      allDay: item.allDay,
      status: item.status,
      sourceTool: item.sourceTool,
      sourceRefId: item.sourceRefId,
      colorHex: safeHex(category?.color ?? fallback),
    };
  });
}

/** The time category name for a block, when it has one (seeds the timer). */
export async function blockCategoryName(userId: string, blockId: string): Promise<string | null> {
  try {
    const [ids, categories] = await Promise.all([
      getCalendarItemCategoryIds(userId, [blockId]),
      listTimeCategories(userId, { includeHidden: true }),
    ]);
    const id = ids.get(blockId);
    const category = id ? categories.find((c) => c.id === id) : undefined;
    return category ? normalizeCategory(category.name) : null;
  } catch {
    return null;
  }
}

function toTodayBlock(block: DeviceBlock): DeviceTodayBlock {
  return {
    id: block.id,
    title: block.title,
    startsAt: secs(block.startsAt),
    endsAt: secs(block.endsAt),
    colorHex: block.colorHex,
  };
}

async function loadOwnerTime(userId: string, now: Date) {
  const { from } = dayBounds(now);
  const historyFrom = new Date(from.getTime() - QUICK_START_DAYS * 86_400_000);
  const [running, blocks, history, categories] = await Promise.all([
    getRunningEntry(userId),
    loadDeviceBlocks(userId, now).catch(() => [] as DeviceBlock[]),
    listEntriesBetween(userId, { from: historyFrom, to: now }).catch(() => []),
    listTimeCategories(userId, { includeHidden: true }).catch(() => []),
  ]);
  const entries = history.filter((entry) => (entry.endedAt ?? now) > from);
  const colorFor = (category: string | null, label: string) => {
    const norm = category ? normalizeCategory(category) : null;
    const custom = norm ? categories.find((c) => normalizeCategory(c.name) === norm) : undefined;
    return safeHex(custom?.color ?? categoryColor(category ?? label));
  };
  // Trips the phone filled in by itself aren't things you start by hand.
  const handTimed = history.filter((entry) => !entry.notes?.includes(MOTION_NOTE));
  const quickStarts = pickQuickStarts(handTimed, now, { runningLabel: running?.label ?? null }).map((pick) => ({
    label: pick.label,
    colorHex: colorFor(pick.category, pick.label),
  }));
  let runningOut: DeviceToday["running"] = null;
  if (running) {
    const check = await getRunningTimerCheck(userId, running, now);
    const norm = normalizeCategory(running.category);
    const custom = categories.find((c) => normalizeCategory(c.name) === norm);
    runningOut = {
      entryId: running.id,
      label: running.label,
      colorHex: safeHex(custom?.color ?? categoryColor(running.category)),
      startedAt: secs(running.startedAt),
      targetEnd: (() => {
        const end = timerTargetEnd({
          startedAt: running.startedAt,
          plannedMinutes: check.plannedMinutes,
          usualMinutes: check.usualMinutes,
        });
        return end ? secs(end) : null;
      })(),
      blockId: running.calendarEventId ?? null,
    };
  }
  const next = pickBlockToStart(
    blocks,
    now,
    running ? { blockId: running.calendarEventId ?? null, startedAt: running.startedAt } : null,
  );
  const trackedMs = entries.reduce((sum, entry) => {
    const end = entry.endedAt ?? now;
    return sum + Math.max(0, end.getTime() - Math.max(entry.startedAt.getTime(), from.getTime()));
  }, 0);
  return {
    running: runningOut,
    nextBlock: next ? toTodayBlock(next) : null,
    blocks: upcomingBlocks(blocks, now).map(toTodayBlock),
    trackedMinutesToday: Math.round(trackedMs / 60_000),
    quickStarts,
  };
}

/** Phone minutes on watched apps and where the app lock stands. Never throws. */
async function loadPhone(
  userId: string,
  now: Date,
): Promise<{ phone: DeviceToday["phone"]; lockTasks: Array<{ id: string; title: string }> }> {
  try {
    const [view, lock] = await Promise.all([getPhoneNudgeView(userId, now), getAppLock(userId, now)]);
    const lockTasks = lock.tasks.filter((task) => !task.done).map(({ id, title }) => ({ id, title }));
    if (!view) return { phone: null, lockTasks };
    const app = LOCKABLE_APPS[0];
    const phone: DeviceToday["phone"] = {
      minutesToday: Math.round(view.headline?.totalMinutes ?? 0),
      opensToday: view.headline?.totalOpens ?? 0,
      topApp: view.headline?.app ?? null,
      lock:
        lock.status === "off"
          ? null
          : {
              status: lock.status,
              locked: lock.locked,
              headline: lockHeadline(lock, app),
              hint: lockHint(lock),
              tasksLeft: Math.max(0, lock.needed - lock.tasks.filter((task) => task.done).length),
              minutesLeft: lock.minutesLeft,
            },
    };
    return { phone, lockTasks };
  } catch (error) {
    console.error("[device-today] phone read failed", error);
    return { phone: null, lockTasks: [] };
  }
}

async function loadOwnerLists(userId: string) {
  const [items, habits, preferences] = await Promise.all([
    listDoItems(userId).catch(() => []),
    listHabits(userId).catch(() => []),
    listHabitPreferences(userId).catch(() => new Map()),
  ]);
  const tasks = items
    .filter((item) => item.effectiveLane === "today" && item.status !== "done")
    .slice(0, 5)
    .map((item) => ({ id: item.id, title: item.title }));
  const due = habits.filter((habit) => habit.dueToday);
  const focus = due.filter((habit) => preferences.get(habit.id)?.focus === "focus");
  const rest = due.filter((habit) => preferences.get(habit.id)?.focus !== "later" && !focus.includes(habit));
  const picked = (focus.length > 0 ? focus : rest).slice(0, 4);
  return {
    tasks,
    habits: picked.map((habit) => ({
      id: habit.id,
      title: habit.title,
      done: habit.completedToday || habit.keptAliveToday,
    })),
  };
}

async function loadMoney(financeUserId: string, now: Date): Promise<DeviceToday["money"]> {
  try {
    const [transactions, budgets, bills, latest] = await Promise.all([
      listTransactions(financeUserId, { since: startOfMonth(now), limit: 1000 }),
      listBudgets(financeUserId),
      listBills(financeUserId),
      listTransactions(financeUserId, { limit: 20 }),
    ]);
    // With days of entries missing, "left this week" would be made up; the
    // widget then shows what is logged this month instead.
    const { spendingUnknown } = moneyFreshness({ accounts: [], history: latest, now });
    const flexible = budgets.find((budget) => budget.category === FLEXIBLE_BUDGET_KEY);
    const pace = buildPacing({
      flexibleLimitCents: flexible?.monthlyLimitCents ?? null,
      transactions,
      bills,
      now,
    });
    return {
      weekLeftCents: flexible && !spendingUnknown ? pace.week.leftCents : null,
      monthSpentCents: pace.month.spentCents,
      monthLimitCents: pace.limitCents ?? null,
    };
  } catch (error) {
    console.error("[device-today] money read failed", error);
    return null;
  }
}

async function loadHome(homeUserId: string, now: Date): Promise<DeviceToday["home"]> {
  try {
    const [lists, tasks] = await Promise.all([listHomeLists(homeUserId), listHomeTasks(homeUserId)]);
    const withOpen = lists.find((list) => list.items.some((item) => !item.checkedAt)) ?? lists[0];
    const items = withOpen
      ? [...withOpen.items]
          .sort((a, b) => Number(Boolean(a.checkedAt)) - Number(Boolean(b.checkedAt)))
          .slice(0, 8)
          .map((item) => ({ id: item.id, title: item.title, checked: Boolean(item.checkedAt) }))
      : [];
    return {
      listId: withOpen?.id ?? null,
      listName: withOpen?.name ?? null,
      items,
      openCount: lists.reduce((sum, list) => sum + list.items.filter((item) => !item.checkedAt).length, 0),
      dueChores: tasks
        .map((task) => ({ task, days: homeDaysUntil(task.nextDueAt, now) }))
        .filter(({ days }) => days <= 0)
        .slice(0, 4)
        .map(({ task, days }) => ({ id: task.id, title: task.title, dueLabel: homeDueLabel(days) })),
    };
  } catch (error) {
    console.error("[device-today] home read failed", error);
    return null;
  }
}

export async function loadDeviceToday(
  viewer: ViewerContext,
  now: Date = new Date(),
): Promise<DeviceToday> {
  const owner = viewer.role === "owner";
  const [time, lists, money, home, phoneRead] = await Promise.all([
    owner ? loadOwnerTime(viewer.effectiveUserId, now) : null,
    owner ? loadOwnerLists(viewer.effectiveUserId) : null,
    viewer.financeVisible ? loadMoney(viewer.financeUserId, now) : Promise.resolve(null),
    loadHome(viewer.homeUserId, now),
    owner ? loadPhone(viewer.effectiveUserId, now) : null,
  ]);
  // The tasks that open the app come first: ticking one on the widget earns minutes.
  const lockTasks = phoneRead?.lockTasks ?? [];
  const tasks = [
    ...lockTasks,
    ...(lists?.tasks ?? []).filter((task) => !lockTasks.some((lockTask) => lockTask.id === task.id)),
  ].slice(0, 5);
  return {
    generatedAt: secs(now),
    role: owner ? "owner" : "partner",
    name: viewer.displayName,
    running: time?.running ?? null,
    nextBlock: time?.nextBlock ?? null,
    blocks: time?.blocks ?? [],
    tasks,
    habits: lists?.habits ?? [],
    trackedMinutesToday: time?.trackedMinutesToday ?? 0,
    quickStarts: time?.quickStarts ?? [],
    phone: phoneRead?.phone ?? null,
    money,
    home,
  };
}
