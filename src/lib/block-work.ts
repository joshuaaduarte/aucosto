// Blocks close themselves: a planned calendar block counts as worked once a
// finished time entry is linked to it (TimeEntry.calendarEventId). This is
// derived display state only. CalendarItem.status is never written for it,
// because completing a block syncs back to its task or habit, and a task is
// only ever completed by a tap.
//
// Pure (no DB). The read side lives in listBlockWork
// (src/lib/services/time-calendar.ts). Tested in tests/block-work.test.ts.

import { formatMinutes } from "@/lib/learned-durations";
import { localDayKey } from "@/lib/plan-baseline";

const VIRTUAL_ID_SEPARATOR = "::";

export type BlockWork = {
  /** Sum of the finished linked entries, in minutes. */
  workedMinutes: number;
  /** Finished linked entries. One is enough to count the block as worked. */
  finishedCount: number;
  /** Earliest start among all linked entries (finished or running). */
  firstStartedAt: Date | null;
  /** A linked timer is still running. */
  running: boolean;
};

export type LinkedWorkEntry = {
  calendarEventId: string | null;
  startedAt: Date;
  endedAt: Date | null;
};

export type BlockDisplayState = "done" | "worked" | "in_progress" | "open";

/** The backing CalendarItem id: recurring occurrences resolve to the parent row. */
export function backingBlockId(id: string): string {
  return id.split(VIRTUAL_ID_SEPARATOR)[0] ?? id;
}

function isVirtualOccurrence(id: string): boolean {
  return id.includes(VIRTUAL_ID_SEPARATOR);
}

/**
 * Group linked entries by block. Entries store the backing id, so every
 * occurrence of a recurring block shares it: an occurrence only takes the
 * entries that started on its own local day. A one-off block takes every
 * entry linked to it.
 */
export function summarizeBlockWork(
  blocks: Array<{ id: string; startsAt: Date }>,
  entries: LinkedWorkEntry[],
): Map<string, BlockWork> {
  const byBacking = new Map<string, LinkedWorkEntry[]>();
  for (const entry of entries) {
    if (!entry.calendarEventId) continue;
    const list = byBacking.get(entry.calendarEventId) ?? [];
    list.push(entry);
    byBacking.set(entry.calendarEventId, list);
  }

  const out = new Map<string, BlockWork>();
  for (const block of blocks) {
    const linked = byBacking.get(backingBlockId(block.id)) ?? [];
    const dayKey = localDayKey(block.startsAt);
    const mine = isVirtualOccurrence(block.id)
      ? linked.filter((entry) => localDayKey(entry.startedAt) === dayKey)
      : linked;
    if (mine.length === 0) continue;
    let workedMs = 0;
    let finishedCount = 0;
    let running = false;
    let first: Date | null = null;
    for (const entry of mine) {
      if (!first || entry.startedAt < first) first = entry.startedAt;
      if (entry.endedAt) {
        workedMs += Math.max(0, entry.endedAt.getTime() - entry.startedAt.getTime());
        finishedCount += 1;
      } else {
        running = true;
      }
    }
    out.set(block.id, {
      workedMinutes: Math.round(workedMs / 60000),
      finishedCount,
      firstStartedAt: first,
      running,
    });
  }
  return out;
}

/**
 * How a block reads. Marked done by hand stays done; a running linked timer
 * is in progress; any finished linked entry makes it worked.
 */
export function blockDisplayState(
  status: string,
  work: BlockWork | null | undefined,
): BlockDisplayState {
  if (status === "done") return "done";
  if (work?.running) return "in_progress";
  if (work && work.finishedCount > 0) return "worked";
  return "open";
}

/** Done by hand or worked: no longer upcoming, missed or unfinished. */
export function isBlockClosed(status: string, work: BlockWork | null | undefined): boolean {
  const state = blockDisplayState(status, work);
  return state === "done" || state === "worked";
}

/** "42m of 1h": real time against the planned length. */
export function workedVsPlannedLabel(workedMinutes: number, plannedMinutes: number): string {
  return `${formatMinutes(Math.max(0, workedMinutes))} of ${formatMinutes(Math.max(0, plannedMinutes))}`;
}

/** Drift under this is noise and isn't worth a word. */
const DRIFT_THRESHOLD_MINUTES = 5;

/** "started 8 min late", or null when it started about on time. */
export function startDriftLabel(firstStartedAt: Date | null, plannedStart: Date): string | null {
  if (!firstStartedAt) return null;
  const drift = Math.round((firstStartedAt.getTime() - plannedStart.getTime()) / 60000);
  if (Math.abs(drift) < DRIFT_THRESHOLD_MINUTES) return null;
  const amount = Math.abs(drift) >= 60 ? formatMinutes(Math.abs(drift)) : `${Math.abs(drift)} min`;
  return `started ${amount} ${drift > 0 ? "late" : "early"}`;
}

/**
 * The short line a block shows for its real time, or null when nothing is
 * linked. "42m of 1h" when worked, "On it now" or "20m of 1h so far" while a
 * linked timer runs.
 */
export function blockWorkLabel(
  block: { status: string; startsAt: Date; endsAt: Date },
  work: BlockWork | null | undefined,
): string | null {
  if (!work) return null;
  const planned = Math.round((block.endsAt.getTime() - block.startsAt.getTime()) / 60000);
  const state = blockDisplayState(block.status, work);
  if (state === "in_progress") {
    return work.workedMinutes > 0
      ? `${workedVsPlannedLabel(work.workedMinutes, planned)} so far`
      : "On it now";
  }
  if (work.finishedCount === 0) return null;
  return workedVsPlannedLabel(work.workedMinutes, planned);
}
