// Drag a planned block on the Calendar: move it, or stretch its end.
// Pure math shared by the timeline (client) and tests: pixels → minutes,
// snapped to a step, the block kept at least one step long and inside its
// day. Tested in tests/block-drag.test.ts.

export const DRAG_SNAP_MINUTES = 15;
export const DRAG_MIN_MINUTES = 15;
/** Mouse travel (px) before a press becomes a drag rather than a click. */
export const DRAG_START_PX = 4;
/** Touch: hold this long without moving to pick a block up. */
export const LONG_PRESS_MS = 380;
/** Touch: moving more than this before the hold ends means "scroll". */
export const LONG_PRESS_SLOP_PX = 8;

export type DragMode = "move" | "resize";
export type DragWindow = { startsAt: Date; endsAt: Date };

const MINUTE = 60_000;

/** Snap a minute delta to the step (towards the nearest). */
export function snapDelta(minutes: number, step = DRAG_SNAP_MINUTES): number {
  const snapped = Math.round(minutes / step) * step;
  return snapped === 0 ? 0 : snapped; // no -0
}

/**
 * Where the block lands. `move` shifts both ends; `resize` moves only the
 * end. The result stays on the block's own local day (00:00 to 24:00) and is
 * at least DRAG_MIN_MINUTES long. Starts snap to the step on the clock (so a
 * 9:07 block dragged lands on :00/:15/:30/:45).
 */
export function draggedWindow(
  original: DragWindow,
  mode: DragMode,
  deltaMinutes: number,
  step = DRAG_SNAP_MINUTES,
): DragWindow {
  const dayStart = new Date(original.startsAt);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  const start = original.startsAt.getTime();
  const end = original.endsAt.getTime();
  const length = end - start;
  const snapClock = (ms: number) => {
    const fromDay = (ms - dayStart.getTime()) / MINUTE;
    return dayStart.getTime() + Math.round(fromDay / step) * step * MINUTE;
  };

  if (mode === "move") {
    if (deltaMinutes === 0) return { ...original };
    let nextStart = snapClock(start + deltaMinutes * MINUTE);
    nextStart = Math.max(dayStart.getTime(), Math.min(nextStart, dayEnd.getTime() - length));
    return { startsAt: new Date(nextStart), endsAt: new Date(nextStart + length) };
  }
  if (deltaMinutes === 0) return { ...original };
  let nextEnd = snapClock(end + deltaMinutes * MINUTE);
  nextEnd = Math.max(start + DRAG_MIN_MINUTES * MINUTE, Math.min(nextEnd, dayEnd.getTime()));
  return { startsAt: new Date(start), endsAt: new Date(nextEnd) };
}

export function sameWindow(a: DragWindow, b: DragWindow): boolean {
  return a.startsAt.getTime() === b.startsAt.getTime() && a.endsAt.getTime() === b.endsAt.getTime();
}

/** "2:15 – 3:00 PM" for the label shown while dragging. */
export function dragLabel(window: DragWindow): string {
  const fmt = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${fmt(window.startsAt)} – ${fmt(window.endsAt)}`;
}
