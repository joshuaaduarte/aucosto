// Keeping the original plan when a calendar block moves.
//
// Planned vs actual only means something if the plan survives the day. Once
// a block is "locked" — its start time has passed, or the whole day was
// locked with the morning "go" — the first time its times change (or it is
// deleted) we write the original window to the event log as a
// `calendar.plan_baseline` event. Readers then compare actuals against that
// original instead of wherever the block sits now.
//
// Stored in the event log, not a column, so it needs no migration (the same
// approach as weekly reviews and rest days). Pure: no DB access. Tested in
// tests/plan-baseline.test.ts.

export const PLAN_BASELINE_EVENT = "calendar.plan_baseline";
export const DAY_LOCKED_EVENT = "calendar.day_locked";

/** Calendar sources that are context, not a plan someone made. */
const UNPLANNED_SOURCES = new Set(["feed", "rhythm"]);

export type PlanWindow = { startsAt: Date; endsAt: Date };

export type PlanBaseline = {
  itemId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  /** The block was deleted after it was locked. */
  removed: boolean;
};

/** "2026-12-02" for the server-local day containing `date`. */
export function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function windowChanged(before: PlanWindow, after: PlanWindow): boolean {
  return (
    before.startsAt.getTime() !== after.startsAt.getTime() ||
    before.endsAt.getTime() !== after.endsAt.getTime()
  );
}

/**
 * Whether an edit to this block should preserve its original window. Before
 * the block starts (and before the day is locked) moving it is replanning,
 * which is allowed to change the plan.
 */
export function isPlanLocked(input: {
  startsAt: Date;
  now: Date;
  dayLocked: boolean;
}): boolean {
  return input.dayLocked || input.startsAt.getTime() <= input.now.getTime();
}

/** Whether a block is the kind of thing that has a plan worth keeping. */
export function isPlannableBlock(item: {
  allDay: boolean;
  sourceTool: string | null;
}): boolean {
  return !item.allDay && !UNPLANNED_SOURCES.has(item.sourceTool ?? "");
}

export function baselineMeta(
  item: { title: string; startsAt: Date; endsAt: Date },
  removed = false,
): { title: string; startsAt: string; endsAt: string; removed: boolean } {
  return {
    title: item.title,
    startsAt: item.startsAt.toISOString(),
    endsAt: item.endsAt.toISOString(),
    removed,
  };
}

function readDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Collapse baseline events into one baseline per block. The earliest event
 * holds the original window (later ones only set the "removed" flag, or
 * clear it when the delete was undone).
 * Events may arrive in any order.
 */
export function collapseBaselines(
  events: Array<{ refId: string | null; meta: unknown; at: Date }>,
): Map<string, PlanBaseline> {
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  const out = new Map<string, PlanBaseline>();
  for (const event of sorted) {
    if (!event.refId || !event.meta || typeof event.meta !== "object") continue;
    const meta = event.meta as Record<string, unknown>;
    const removed = meta.removed === true;
    const existing = out.get(event.refId);
    if (existing) {
      if (removed) existing.removed = true;
      else if (meta.restored === true) existing.removed = false;
      continue;
    }
    const startsAt = readDate(meta.startsAt);
    const endsAt = readDate(meta.endsAt);
    if (!startsAt || !endsAt || endsAt <= startsAt) continue;
    out.set(event.refId, {
      itemId: event.refId,
      title: typeof meta.title === "string" ? meta.title : "",
      startsAt,
      endsAt,
      removed,
    });
  }
  return out;
}

/** The block's planned window: the kept original when there is one. */
export function plannedWindow(
  current: PlanWindow,
  baseline: PlanBaseline | undefined,
): PlanWindow & { moved: boolean } {
  if (!baseline) return { startsAt: current.startsAt, endsAt: current.endsAt, moved: false };
  return {
    startsAt: baseline.startsAt,
    endsAt: baseline.endsAt,
    moved: windowChanged(baseline, current),
  };
}

/** "Planned 9:00–10:00 AM" for a moved block. */
export function formatPlannedWindow(window: PlanWindow): string {
  const time = (date: Date) =>
    date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const samePeriod =
    window.startsAt.getHours() < 12 === window.endsAt.getHours() < 12;
  const start = time(window.startsAt);
  return `Planned ${samePeriod ? start.replace(/\s?[AP]M$/, "") : start}–${time(window.endsAt)}`;
}
