// "Lucid is done. 4 of its tasks are still open." Offered on Today and the
// Work page once the old job's last day has passed; one tap moves them to
// Someday as an ordinary tidy batch, so the usual Undo line follows.
// Composes the do, work, projects and events services.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { TIDIED_EVENT } from "@/lib/do-tidy";
import {
  LEFTOVERS_QUIET_DAYS,
  LEFTOVERS_SNOOZED_EVENT,
  jobLeftovers,
  jobPhase,
  type JobLeftoverLane,
} from "@/lib/job-switch";
import { localDayKey } from "@/lib/plan-baseline";
import { listDoItems } from "@/lib/services/do";
import { moveDoItemLanes } from "@/lib/services/do/mutations";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { getJobSwitch } from "@/lib/services/job-switch";
import { listProjectPickerOptions } from "@/lib/services/projects";
import { getWorkspaceCues } from "@/lib/services/work";

export type JobLeftovers = { job: string; rows: Array<{ id: string; title: string; lane: JobLeftoverLane }> };

async function findLeftovers(userId: string, now: Date): Promise<JobLeftovers | null> {
  const change = await getJobSwitch(userId);
  const todayKey = localDayKey(now);
  if (!change || jobPhase(change, todayKey) === "before") return null;
  const [tasks, cues, projects] = await Promise.all([
    listDoItems(userId, { includeDone: false }),
    getWorkspaceCues(userId, change.from),
    listProjectPickerOptions(userId),
  ]);
  const rows = jobLeftovers(
    tasks,
    change,
    { ...cues, projectNames: new Map(projects.map((project) => [project.id, project.name])) },
    todayKey,
  ).map(({ id, title, lane }) => ({ id, title, lane }));
  return rows.length > 0 ? { job: change.from, rows } : null;
}

/** The offer, or null (none left, not yet, or "Not now" this week). Never throws. */
export async function loadJobLeftovers(userId: string, now: Date = new Date()): Promise<JobLeftovers | null> {
  requireCan(userId, "do", "read");
  try {
    const since = new Date(now.getTime() - LEFTOVERS_QUIET_DAYS * 86_400_000);
    const [found, snoozed] = await Promise.all([
      findLeftovers(userId, now),
      listEventsOfTypeSince(userId, LEFTOVERS_SNOOZED_EVENT, since, { limit: 1 }),
    ]);
    return snoozed.length > 0 ? null : found;
  } catch (error) {
    console.error("[job-leftovers] load failed", error);
    return null;
  }
}

/** Move the ones the person saw to Someday (only those still leftovers). */
export async function moveJobLeftovers(userId: string, ids: string[], now: Date = new Date()): Promise<number> {
  requireCan(userId, "do", "write");
  const wanted = new Set(ids);
  const found = await findLeftovers(userId, now);
  const planned = (found?.rows ?? [])
    .filter((row) => wanted.has(row.id))
    .map((row) => ({ id: row.id, from: row.lane, to: "someday" as const }));
  const moved = new Set(await moveDoItemLanes(userId, planned));
  const moves = planned.filter((move) => moved.has(move.id));
  if (moves.length === 0) return 0;
  await recordEvent({ userId, tool: "do", type: TIDIED_EVENT, meta: { moves, source: "old_job", job: found!.job } });
  return moves.length;
}

export async function snoozeJobLeftovers(userId: string): Promise<void> {
  requireCan(userId, "work", "write");
  await recordEvent({ userId, tool: "work", type: LEFTOVERS_SNOOZED_EVENT });
}
