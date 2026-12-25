// Stale tasks sink: a ready task that has sat in Today for a week untouched
// moves back to Next (it wasn't today's after all), one nobody has touched in
// a month moves from Next to Later, and one untouched for three months moves from Later to
// Someday. Nothing is deleted or completed; the hub shows every batch with
// Undo for a week. Pure: the service (services/do/tidy.ts) applies the moves.

export const TIDIED_EVENT = "do.tidied";
export const TIDY_UNDONE_EVENT = "do.tidy_undone";
export const TIDY_DISMISSED_EVENT = "do.tidy_dismissed";

export const TODAY_TO_NEXT_DAYS = 7;
export const NEXT_TO_LATER_DAYS = 30;
export const LATER_TO_SOMEDAY_DAYS = 90;
/** How long the "moved to Later" line stays on the hub and Do page. */
export const TIDY_NOTICE_DAYS = 7;

export type TidyLane = "today" | "next" | "later" | "someday";
export type TidyMove = { id: string; from: TidyLane; to: TidyLane };

export type TidyTask = {
  id: string;
  lane: string;
  status: string;
  updatedAt: Date;
  lastWorkedAt: Date | null;
  createdAt: Date;
  habitId: string | null;
  projectId: string | null;
  startOn?: string | null;
  dueOn?: string | null;
  repeat?: string | null;
};

const DAY_MS = 86_400_000;

/** The last time anyone touched the task. */
export function lastTouched(task: Pick<TidyTask, "updatedAt" | "lastWorkedAt" | "createdAt">): Date {
  return [task.updatedAt, task.lastWorkedAt, task.createdAt]
    .filter((date): date is Date => date instanceof Date)
    .reduce((latest, date) => (date > latest ? date : latest));
}

/**
 * The moves the sink would make now. Skips anything with a date or repeat,
 * habit tasks, tasks that are scheduled / in progress / waiting, and (past
 * Next) tasks whose project is on the Now board.
 */
export function staleMoves(
  tasks: TidyTask[],
  now: Date,
  options: { nowProjectIds?: ReadonlySet<string> } = {},
): TidyMove[] {
  const moves: TidyMove[] = [];
  for (const task of tasks) {
    if (task.status !== "ready" && task.status !== "open") continue;
    if (task.startOn || task.dueOn || task.repeat) continue;
    if (task.habitId) continue;
    const idleDays = (now.getTime() - lastTouched(task).getTime()) / DAY_MS;
    // Next is still in plain sight, so a Now project's task may step back too.
    if (task.lane === "today" && idleDays >= TODAY_TO_NEXT_DAYS) moves.push({ id: task.id, from: "today", to: "next" });
    if (task.projectId && options.nowProjectIds?.has(task.projectId)) continue;
    if (task.lane === "next" && idleDays >= NEXT_TO_LATER_DAYS) {
      moves.push({ id: task.id, from: "next", to: "later" });
    } else if (task.lane === "later" && idleDays >= LATER_TO_SOMEDAY_DAYS) {
      moves.push({ id: task.id, from: "later", to: "someday" });
    }
  }
  return moves;
}

export const LATER_CAP_SNOOZED_EVENT = "do.later_cap_snoozed";
/** Later is meant to be a short list: this many, the rest wait in Someday. */
export const LATER_CAP = 10;
/** Only offer the cap once Later is this far over it. */
export const LATER_CAP_OFFER_FROM = 15;
/** "Not now" keeps the offer away this long. */
export const LATER_CAP_QUIET_DAYS = 14;

/**
 * The Later cap: keep the `cap` most recently touched Later tasks, move the
 * rest to Someday. Same care as the sink: tasks with a date or repeat, habit
 * tasks, tasks in play and tasks of a Now project never move, and they don't
 * count toward the cap. Empty until Later is well over the cap.
 */
export function laterCapMoves(
  tasks: TidyTask[],
  options: { nowProjectIds?: ReadonlySet<string>; cap?: number; offerFrom?: number } = {},
): TidyMove[] {
  const cap = options.cap ?? LATER_CAP;
  const movable = tasks.filter(
    (task) =>
      task.lane === "later" &&
      (task.status === "ready" || task.status === "open") &&
      !task.startOn &&
      !task.dueOn &&
      !task.repeat &&
      !task.habitId &&
      !(task.projectId && options.nowProjectIds?.has(task.projectId)),
  );
  if (movable.length < (options.offerFrom ?? LATER_CAP_OFFER_FROM)) return [];
  return movable
    .sort((a, b) => lastTouched(b).getTime() - lastTouched(a).getTime())
    .slice(cap)
    .map((task) => ({ id: task.id, from: "later" as const, to: "someday" as const }));
}

/** Moves stored in a `do.tidied` event's meta (bad rows are dropped). */
export function movesFromMeta(meta: unknown): TidyMove[] {
  const raw = meta && typeof meta === "object" ? (meta as Record<string, unknown>).moves : null;
  if (!Array.isArray(raw)) return [];
  const lanes = new Set(["today", "next", "later", "someday"]);
  return raw.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const { id, from, to } = row as Record<string, unknown>;
    if (typeof id !== "string" || !lanes.has(String(from)) || !lanes.has(String(to))) return [];
    return [{ id, from: from as TidyLane, to: to as TidyLane }];
  });
}

const LANE_WORD: Record<TidyLane, string> = { today: "Today", next: "Next", later: "Later", someday: "Someday" };

/** "12 old tasks moved to Later." / "9 old tasks moved to Later and 3 to Someday." */
export function tidyHeadline(moves: Array<Pick<TidyMove, "to">>): string {
  const parts = (["next", "later", "someday"] as const).flatMap((lane) => {
    const count = moves.filter((move) => move.to === lane).length;
    return count > 0 ? [{ count, lane: LANE_WORD[lane] }] : [];
  });
  const [first, ...rest] = parts;
  if (!first) return "0 old tasks moved to Later.";
  const head = `${first.count} old task${first.count === 1 ? "" : "s"} moved to ${first.lane}`;
  const tail = rest.map((part) => `${part.count} to ${part.lane}`);
  return `${[head, ...tail].join(", ").replace(/, (?=[^,]*$)/, " and ")}.`;
}

/** The old job's name when a batch is "tasks from a job you left", else null. */
export function oldJobOfBatch(meta: unknown): string | null {
  const m = meta && typeof meta === "object" ? (meta as Record<string, unknown>) : {};
  return m.source === "old_job" && typeof m.job === "string" && m.job ? m.job : null;
}

export function laneWord(lane: TidyLane): string {
  return LANE_WORD[lane];
}
