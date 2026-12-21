// The stale-task sink: runs once a day from the nudges cron (and on demand
// through the `tidy_tasks` agent action), moves old untouched tasks down a
// lane and records ONE `do.tidied` event for the batch. The hub and the Do
// page show the latest batch for a week with "See them", "Undo" and "OK".
//
// Not re-exported from the do barrel: it reads the projects service (the Now
// board), and projects already imports the do barrel.

import "server-only";

import { requireCan } from "@/lib/auth/can";
import { boardSectionOf } from "@/lib/projects";
import { listBoardProjects } from "@/lib/services/projects";
import {
  findLatestEvent,
  listEventsForRefs,
  listEventsOfTypeSince,
  recordEvent,
} from "@/lib/services/events";
import {
  LATER_CAP_QUIET_DAYS,
  LATER_CAP_SNOOZED_EVENT,
  TIDIED_EVENT,
  TIDY_DISMISSED_EVENT,
  TIDY_NOTICE_DAYS,
  TIDY_UNDONE_EVENT,
  laterCapMoves,
  movesFromMeta,
  oldJobOfBatch,
  staleMoves,
  type TidyLane,
  type TidyMove,
} from "@/lib/do-tidy";
import { listDoItems } from "./reads";
import { moveDoItemLanes } from "./mutations";

export type TidyMoveWithTitle = TidyMove & { title: string };

/** What the sink would move right now (nothing is changed). */
export async function previewTaskSink(userId: string, now: Date = new Date()): Promise<TidyMoveWithTitle[]> {
  requireCan(userId, "do", "read");
  const [tasks, board] = await Promise.all([
    listDoItems(userId, { includeDone: false }),
    listBoardProjects(userId).catch(() => []),
  ]);
  const nowProjectIds = new Set(
    board.filter((project) => boardSectionOf(project.status) === "now").map((project) => project.id),
  );
  const titles = new Map(tasks.map((task) => [task.id, task.title]));
  return staleMoves(tasks, now, { nowProjectIds }).map((move) => ({
    ...move,
    title: titles.get(move.id) ?? "",
  }));
}

/**
 * Run the sink now: apply the moves and record one event for the batch.
 * Returns the moves that happened (empty when nothing was stale).
 */
export async function runTaskSink(
  userId: string,
  now: Date = new Date(),
  options: { source?: "cron" | "agent" } = {},
): Promise<{ moves: TidyMoveWithTitle[]; eventId: string | null }> {
  requireCan(userId, "do", "write");
  const planned = await previewTaskSink(userId, now);
  if (planned.length === 0) return { moves: [], eventId: null };
  const movedIds = new Set(await moveDoItemLanes(userId, planned));
  const moves = planned.filter((move) => movedIds.has(move.id));
  if (moves.length === 0) return { moves: [], eventId: null };
  await recordEvent({
    userId,
    tool: "do",
    type: TIDIED_EVENT,
    meta: {
      moves: moves.map(({ id, from, to }) => ({ id, from, to })),
      ...(options.source ? { source: options.source } : {}),
    },
  });
  const latest = await findLatestEvent(userId, TIDIED_EVENT).catch(() => null);
  return { moves, eventId: latest?.id ?? null };
}

/** The cron's daily run: skipped when a batch was already made today. */
export async function runDailyTaskSink(userId: string, now: Date = new Date()): Promise<number> {
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const today = await listEventsOfTypeSince(userId, TIDIED_EVENT, startOfDay, { limit: 1 });
  if (today.length > 0) return 0;
  const { moves } = await runTaskSink(userId, now, { source: "cron" });
  return moves.length;
}

export type TidyNoticeRow = { id: string; title: string; from: TidyLane; to: TidyLane };
/** `job`: the batch is what was left from a job, not tasks gone stale. */
export type TidyNotice = { eventId: string; at: Date; rows: TidyNoticeRow[]; job: string | null };

/**
 * The latest batch from the past week that is still worth showing: minus
 * tasks already moved back, tasks since moved elsewhere or finished, and
 * nothing at all once dismissed. Cosmetic: null on failure.
 */
export async function loadTidyNotice(userId: string, now: Date = new Date()): Promise<TidyNotice | null> {
  requireCan(userId, "do", "read");
  try {
    const since = new Date(now.getTime() - TIDY_NOTICE_DAYS * 86_400_000);
    const [latest] = await listEventsOfTypeSince(userId, TIDIED_EVENT, since, { limit: 1 });
    if (!latest) return null;
    const [dismissed, undone] = await Promise.all([
      listEventsForRefs(userId, TIDY_DISMISSED_EVENT, [latest.id]),
      listEventsForRefs(userId, TIDY_UNDONE_EVENT, [latest.id]),
    ]);
    if (dismissed.length > 0) return null;
    const undoneIds = new Set(
      undone.flatMap((event) => {
        const ids = (event.meta as Record<string, unknown> | null)?.ids;
        return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
      }),
    );
    const tasks = new Map((await listDoItems(userId, { includeDone: false })).map((task) => [task.id, task]));
    const rows = movesFromMeta(latest.meta).flatMap((move) => {
      const task = tasks.get(move.id);
      if (!task || undoneIds.has(move.id) || task.lane !== move.to) return [];
      return [{ id: move.id, title: task.title, from: move.from, to: move.to }];
    });
    return rows.length > 0 ? { eventId: latest.id, at: latest.at, rows, job: oldJobOfBatch(latest.meta) } : null;
  } catch (error) {
    console.error("[do] loadTidyNotice failed", error);
    return null;
  }
}

async function readBatch(userId: string, eventId: string): Promise<TidyMove[]> {
  const since = new Date(Date.now() - 60 * 86_400_000);
  const events = await listEventsOfTypeSince(userId, TIDIED_EVENT, since, { limit: 200 });
  const event = events.find((row) => row.id === eventId);
  if (!event) throw new Error("That tidy-up is too old to undo.");
  return movesFromMeta(event.meta);
}

/** Move a batch (or some of its tasks) back where they were. */
export async function undoTaskSink(userId: string, eventId: string, taskIds?: string[]): Promise<number> {
  requireCan(userId, "do", "write");
  const wanted = taskIds ? new Set(taskIds) : null;
  const moves = (await readBatch(userId, eventId)).filter((move) => !wanted || wanted.has(move.id));
  const back = await moveDoItemLanes(
    userId,
    moves.map((move) => ({ id: move.id, from: move.to, to: move.from })),
  );
  await recordEvent({
    userId,
    tool: "do",
    type: TIDY_UNDONE_EVENT,
    refId: eventId,
    meta: { ids: moves.map((move) => move.id), moved: back.length },
  });
  return back.length;
}

/** "OK": hide the batch's line. */
export async function dismissTaskSink(userId: string, eventId: string): Promise<void> {
  requireCan(userId, "do", "write");
  await recordEvent({ userId, tool: "do", type: TIDY_DISMISSED_EVENT, refId: eventId });
}

// ── The Later cap ───────────────────────────────────────────────────────────

async function planLaterCap(userId: string): Promise<TidyMoveWithTitle[]> {
  const [tasks, board] = await Promise.all([
    listDoItems(userId, { includeDone: false }),
    listBoardProjects(userId).catch(() => []),
  ]);
  const nowProjectIds = new Set(
    board.filter((project) => boardSectionOf(project.status) === "now").map((project) => project.id),
  );
  const titles = new Map(tasks.map((task) => [task.id, task.title]));
  return laterCapMoves(tasks, { nowProjectIds }).map((move) => ({ ...move, title: titles.get(move.id) ?? "" }));
}

/**
 * What the Later cap would move to Someday (nothing is changed). Null while
 * Later is short enough, or for two weeks after "Not now". Cosmetic: null on
 * failure.
 */
export async function previewLaterCap(userId: string, now: Date = new Date()): Promise<TidyMoveWithTitle[] | null> {
  requireCan(userId, "do", "read");
  try {
    const since = new Date(now.getTime() - LATER_CAP_QUIET_DAYS * 86_400_000);
    const [moves, snoozed] = await Promise.all([
      planLaterCap(userId),
      listEventsOfTypeSince(userId, LATER_CAP_SNOOZED_EVENT, since, { limit: 1 }),
    ]);
    return moves.length > 0 && snoozed.length === 0 ? moves : null;
  } catch (error) {
    console.error("[do] previewLaterCap failed", error);
    return null;
  }
}

/**
 * Apply the Later cap. It is recorded as an ordinary tidy batch, so the
 * "moved to Someday" line with See them / Undo shows for a week.
 */
export async function applyLaterCap(userId: string): Promise<number> {
  requireCan(userId, "do", "write");
  const planned = await planLaterCap(userId);
  if (planned.length === 0) return 0;
  const movedIds = new Set(await moveDoItemLanes(userId, planned));
  const moves = planned.filter((move) => movedIds.has(move.id));
  if (moves.length === 0) return 0;
  await recordEvent({
    userId,
    tool: "do",
    type: TIDIED_EVENT,
    meta: { moves: moves.map(({ id, from, to }) => ({ id, from, to })), source: "later_cap" },
  });
  return moves.length;
}

/** "Not now": keep the Later cap offer away for two weeks. */
export async function snoozeLaterCap(userId: string): Promise<void> {
  requireCan(userId, "do", "write");
  await recordEvent({ userId, tool: "do", type: LATER_CAP_SNOOZED_EVENT });
}
