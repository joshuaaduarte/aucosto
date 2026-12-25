// The app lock: "Earn it" and "Focus lock" (docs/phone-app-use.md).
//
// - Earn it: the evening before, pick tomorrow's 1 to 3 tasks. Until they are
//   closed, opening a locked app brings up those tasks with no "Open" button.
//   Closing them all earns 20 minutes in the app; each extra task closed today
//   earns 10 more. On a low day (under 6 h of sleep) one task is enough.
// - Focus lock: while a Dash or work timer runs, the app stays locked, earned
//   minutes or not.
// - Emergency unlock: always there, behind a 60-second wait. Opens the app for
//   15 minutes and shows up in the evening check-in.
//
// It is a strong gate, not a block: iOS only lets the Shortcuts automation
// bring Aucosto forward. A day with nothing picked uses the top of the Today
// list instead (autoLockTaskIds). A rest day, or a day with nothing on Today,
// falls back to the normal pause.
//
// Pure: no DB. Picks and emergency unlocks are events, read in
// src/lib/services/app-lock.ts.

import { fmtMinutes } from "./phone-nudges";

/** Earned by closing the day's picked tasks. */
export const LOCK_UNLOCK_MINUTES = 20;
/** Earned by each task closed beyond them. */
export const LOCK_EXTRA_MINUTES = 10;
export const LOCK_MAX_TASKS = 3;
/** The wait before an emergency unlock, and how long it lasts. */
export const LOCK_EMERGENCY_WAIT_SECONDS = 60;
export const LOCK_EMERGENCY_MINUTES = 15;
/** Less sleep than this makes it a low day: one closed task unlocks. */
export const LOW_DAY_SLEEP_MINUTES = 6 * 60;
/** Evening from here on: pick tomorrow's tasks. */
export const LOCK_PICK_HOUR = 18;

export type LockTask = { id: string; title: string; done: boolean; doneAt: Date | null };
export type LockFocus = { label: string; startedAt: Date };
type Span = { start: Date; end: Date };

export type AppLockStatus =
  /** The lock is switched off for this app. */
  | "off"
  /** Nothing was picked for today: the normal pause applies. */
  | "no_tasks"
  /** An emergency unlock is running. */
  | "emergency"
  /** A Dash or work timer is running. */
  | "focus"
  /** Picked tasks are still open. */
  | "tasks"
  /** Tasks closed, and the earned minutes are used up. */
  | "spent"
  /** Tasks closed, with minutes left. */
  | "earned";

export type AppLockState = {
  status: AppLockStatus;
  locked: boolean;
  /** Today's picked tasks, in the order they were picked. */
  tasks: LockTask[];
  /** Nobody picked them: they came from the top of the Today list. */
  auto: boolean;
  /** How many of them have to be closed (1 on a low day). */
  needed: number;
  lowDay: boolean;
  /** Tasks closed beyond the needed ones. */
  extraDone: number;
  earnedMinutes: number;
  /** Whole minutes left of the earned ones. */
  minutesLeft: number;
  /** When a running emergency unlock ends. */
  emergencyUntil: Date | null;
  emergencies: Date[];
  focus: LockFocus | null;
};

const MIN = 60_000;

function overlapMs(span: Span, from: number, to: number): number {
  return Math.max(0, Math.min(span.end.getTime(), to) - Math.max(span.start.getTime(), from));
}

/** Emergency windows as non-overlapping spans. */
function emergencySpans(emergencies: Date[]): Span[] {
  const spans: Span[] = [];
  for (const at of [...emergencies].sort((a, b) => a.getTime() - b.getTime())) {
    const end = new Date(at.getTime() + LOCK_EMERGENCY_MINUTES * MIN);
    const last = spans[spans.length - 1];
    if (last && at <= last.end) last.end = end;
    else spans.push({ start: at, end });
  }
  return spans;
}

/** Time in the app inside [from, to), leaving out emergency unlocks. */
function usedMs(sessions: Span[], emergencies: Span[], from: number, to: number): number {
  let total = 0;
  for (const session of sessions) {
    const start = Math.max(session.start.getTime(), from);
    const end = Math.min(session.end.getTime(), to);
    if (end <= start) continue;
    total += end - start;
    for (const span of emergencies) total -= overlapMs(span, start, end);
  }
  return Math.max(0, total);
}

/**
 * Where the lock stands right now. Earned minutes are spent by time in the
 * app, not by the clock. Going over never builds a debt: the balance stops at
 * zero, so the next task closed always earns its full minutes.
 */
export function appLockState(input: {
  enabled: boolean;
  now: Date;
  todayStart: Date;
  tasks: LockTask[];
  /** The tasks came from the Today list, not a pick. */
  auto?: boolean;
  /** Every task closed today, with when. Picked ones are matched by id. */
  doneToday: { id: string; at: Date }[];
  lowDay: boolean;
  focus: LockFocus | null;
  emergencies: Date[];
  /** Sessions in the locked app today. */
  sessions: Span[];
}): AppLockState {
  const { now, todayStart, tasks, lowDay, focus } = input;
  const needed = lowDay ? Math.min(1, tasks.length) : tasks.length;
  const spans = emergencySpans(input.emergencies);
  const running = spans.find((span) => span.start <= now && span.end > now) ?? null;

  // When each picked task was closed; one closed before today counts from midnight.
  const pickedDone = tasks
    .filter((task) => task.done)
    .map((task) => Math.max(todayStart.getTime(), (task.doneAt ?? todayStart).getTime()))
    .sort((a, b) => a - b);
  const pickedIds = new Set(tasks.map((task) => task.id));
  const otherDone = input.doneToday.filter((row) => !pickedIds.has(row.id)).map((row) => row.at.getTime());
  const extras = [...pickedDone.slice(needed), ...otherDone].sort((a, b) => a - b);
  const unlockedAt = needed > 0 && pickedDone.length >= needed ? pickedDone[needed - 1]! : null;

  let balance = 0;
  if (unlockedAt !== null) {
    balance = (LOCK_UNLOCK_MINUTES + LOCK_EXTRA_MINUTES * extras.filter((at) => at <= unlockedAt).length) * MIN;
    let from = unlockedAt;
    for (const at of extras.filter((at) => at > unlockedAt)) {
      balance = Math.max(0, balance - usedMs(input.sessions, spans, from, at)) + LOCK_EXTRA_MINUTES * MIN;
      from = at;
    }
    balance = Math.max(0, balance - usedMs(input.sessions, spans, from, now.getTime()));
  }
  const minutesLeft = Math.floor(balance / MIN);

  const status: AppLockStatus = !input.enabled
    ? "off"
    : running
      ? "emergency"
      : focus
        ? "focus"
        : tasks.length === 0
          ? "no_tasks"
          : unlockedAt === null
            ? "tasks"
            : minutesLeft > 0
              ? "earned"
              : "spent";

  return {
    status,
    locked: status === "focus" || status === "tasks" || status === "spent",
    tasks,
    auto: Boolean(input.auto) && tasks.length > 0,
    needed,
    lowDay,
    extraDone: extras.length,
    earnedMinutes: unlockedAt === null ? 0 : LOCK_UNLOCK_MINUTES + LOCK_EXTRA_MINUTES * extras.length,
    minutesLeft,
    emergencyUntil: running?.end ?? null,
    emergencies: input.emergencies,
    focus,
  };
}

/** A timer that counts as focus: work, or anything named Dash. */
export function isFocusTimer(timer: {
  label: string;
  category: string | null;
  taskTitle?: string | null;
  /** Its task or project belongs to the Work hub. */
  isWork?: boolean;
}): boolean {
  if (timer.isWork || timer.category?.trim().toLowerCase() === "work") return true;
  return [timer.label, timer.category, timer.taskTitle].some((text) => /\bdash\b/i.test(text ?? ""));
}

/** Task ids from a phone.lock_tasks_set event's meta. */
export function lockTaskIdsFromMeta(meta: unknown): string[] {
  const raw = meta && typeof meta === "object" ? (meta as { taskIds?: unknown }).taskIds : null;
  if (!Array.isArray(raw)) return [];
  const ids = raw.filter((id): id is string => typeof id === "string" && id.length > 0);
  return [...new Set(ids)].slice(0, LOCK_MAX_TASKS);
}

export type LockPickCandidate = {
  id: string;
  title: string;
  status: string;
  effectiveLane: string;
  habitId: string | null;
  startOn: string | null;
  dueOn: string | null;
  createdAt: Date;
};

/**
 * Tasks to offer for a day, likeliest first: due by then, then Today, then
 * Next. Habit tasks, finished ones and ones that start later are left out.
 */
export function lockPickCandidates<T extends LockPickCandidate>(tasks: T[], dayKey: string, limit = 12): T[] {
  const rank = (task: T) => (task.dueOn && task.dueOn <= dayKey ? 0 : task.effectiveLane === "today" ? 1 : 2);
  return tasks
    .filter(
      (task) =>
        task.status !== "done" &&
        !task.habitId &&
        task.title.trim() &&
        !(task.startOn && task.startOn > dayKey) &&
        (rank(task) < 2 || task.effectiveLane === "next" || task.effectiveLane === "upcoming"),
    )
    .sort((a, b) => rank(a) - rank(b) || a.createdAt.getTime() - b.createdAt.getTime())
    .slice(0, limit);
}

/**
 * The day's tasks when none were picked: due ones first, then the Today lane,
 * oldest first. Waiting tasks can't be closed, so they are left out, and work
 * tasks count only when due that very day: the lock runs all evening, and an
 * old overdue one shouldn't hold it.
 */
export function autoLockTaskIds<T extends LockPickCandidate>(
  tasks: T[],
  dayKey: string,
  isWork: (task: T) => boolean,
): string[] {
  const fair = tasks.filter(
    (task) =>
      task.status !== "waiting" &&
      (task.effectiveLane === "today" || (task.dueOn !== null && task.dueOn <= dayKey)) &&
      (task.dueOn === dayKey || !isWork(task)),
  );
  return lockPickCandidates(fair, dayKey, LOCK_MAX_TASKS).map((task) => task.id);
}

function clock(at: Date): string {
  return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** The big line on the locked screen. */
export function lockHeadline(state: AppLockState, app: string): string {
  if (state.status === "focus") return `${app} is locked while ${state.focus?.label ?? "this"} runs`;
  if (state.status === "spent") return `Your ${state.earnedMinutes} minutes of ${app} are used`;
  if (state.status === "earned") return `${fmtMinutes(state.minutesLeft)} of ${app} earned`;
  const left = state.needed - state.tasks.filter((task) => task.done).length;
  return `${left} ${left === 1 ? "task" : "tasks"} to open ${app}`;
}

/** What unlocks it, under the headline. */
export function lockHint(state: AppLockState, now?: Date): string {
  if (state.status === "focus") {
    const ran = now && state.focus ? Math.floor((now.getTime() - state.focus.startedAt.getTime()) / MIN) : 0;
    return `${ran >= 1 ? `${fmtMinutes(ran)} in. ` : ""}It opens again when the timer stops.`;
  }
  if (state.status === "spent") return `Close any task for ${LOCK_EXTRA_MINUTES} more.`;
  if (state.status === "earned") return `Each task you close adds ${LOCK_EXTRA_MINUTES} minutes.`;
  const deal =
    state.lowDay && state.tasks.length > 1
      ? `Short night, so any one of these earns ${LOCK_UNLOCK_MINUTES} minutes.`
      : `Closing ${state.needed === 1 ? "it" : "them"} earns ${LOCK_UNLOCK_MINUTES} minutes.`;
  return state.auto ? `From the top of your Today list. ${deal}` : deal;
}

/**
 * The day's lock in one plain line for the evening check-in and the assistant,
 * or null when there is nothing to say.
 */
export function lockDayLine(state: AppLockState): string | null {
  if (state.status === "off") return null;
  const parts: string[] = [];
  if (state.tasks.length > 0) {
    parts.push(`${state.tasks.filter((task) => task.done).length} of ${state.tasks.length} ${state.auto ? "Today" : "picked"} tasks closed`);
  }
  if (state.earnedMinutes > 0) parts.push(`${state.earnedMinutes}m earned`);
  if (state.emergencies.length > 0) {
    const times = [...state.emergencies].sort((a, b) => a.getTime() - b.getTime()).map(clock);
    parts.push(`emergency unlock at ${times.join(", ")}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}
