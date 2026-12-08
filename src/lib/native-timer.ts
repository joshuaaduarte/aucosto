// Pure rules behind the iPhone app's timer surfaces (Live Activity, widgets,
// Action button, Control Center): which planned block "Start" or "Next"
// begins, when the running timer is expected to end, and the exact JSON the
// app's Live Activity decodes. No DB; tested in tests/native-timer.test.ts.
//
// The Live Activity content state must match `TimerActivityAttributes
// .ContentState` in ios/App/Shared/TimerActivity.swift field for field.

export type DeviceBlock = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  status: string;
  sourceTool: string | null;
  sourceRefId: string | null;
  colorHex: string;
};

/** A block a timer can start from: timed, not done or cancelled. */
function startable(block: DeviceBlock): boolean {
  return !block.allDay && block.status !== "done" && block.status !== "cancelled";
}

/** Blocks starting within this long count as "now" (a few minutes early). */
export const EARLY_START_MINUTES = 15;
/** "Start" looks this far ahead for the next block when none is on now. */
export const LOOKAHEAD_HOURS = 12;

/**
 * The block "Start" or "Next" should begin.
 * - With a running timer linked to a block: the next block after that one.
 * - Otherwise: the block on now (or starting within 15 minutes), else the
 *   next one today. Null when there's nothing planned.
 */
export function pickBlockToStart(
  blocks: DeviceBlock[],
  now: Date,
  current: { blockId: string | null; startedAt: Date } | null = null,
): DeviceBlock | null {
  const sorted = blocks
    .filter(startable)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const nowMs = now.getTime();

  if (current) {
    const currentBlock = current.blockId
      ? sorted.find((block) => block.id === current.blockId)
      : undefined;
    const after = currentBlock ? currentBlock.startsAt.getTime() : current.startedAt.getTime();
    return (
      sorted.find(
        (block) =>
          block.id !== current.blockId &&
          block.startsAt.getTime() > after &&
          block.endsAt.getTime() > nowMs,
      ) ?? null
    );
  }

  const onNow = sorted.find(
    (block) =>
      block.startsAt.getTime() <= nowMs + EARLY_START_MINUTES * 60_000 &&
      block.endsAt.getTime() > nowMs,
  );
  if (onNow) return onNow;
  return (
    sorted.find(
      (block) =>
        block.startsAt.getTime() > nowMs &&
        block.startsAt.getTime() <= nowMs + LOOKAHEAD_HOURS * 3_600_000,
    ) ?? null
  );
}

/** The upcoming blocks a widget lists: on now or later, soonest first. */
export function upcomingBlocks(blocks: DeviceBlock[], now: Date, limit = 4): DeviceBlock[] {
  return blocks
    .filter((block) => startable(block) && block.endsAt.getTime() > now.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .slice(0, limit);
}

/**
 * When the running timer is expected to end: its planned length, else how
 * long it usually takes. Null when neither is known (the clock just counts).
 */
export function timerTargetEnd(input: {
  startedAt: Date;
  plannedMinutes: number | null;
  usualMinutes: number | null;
}): Date | null {
  const minutes = input.plannedMinutes ?? input.usualMinutes;
  if (!minutes || minutes <= 0) return null;
  return new Date(input.startedAt.getTime() + minutes * 60_000);
}

export type TimerContentState = {
  entryId: string;
  label: string;
  colorHex: string;
  /** Unix seconds. */
  startedAt: number;
  /** Unix seconds; null when there's no planned or usual length. */
  targetEnd: number | null;
  /** What "Next" would start, for the button's label. */
  nextLabel: string | null;
  running: boolean;
};

const HEX = /^#[0-9a-fA-F]{6}$/;

export function safeHex(color: string | null | undefined, fallback = "#6366f1"): string {
  return color && HEX.test(color) ? color : fallback;
}

export function timerContentState(input: {
  entryId: string;
  label: string;
  colorHex: string | null;
  startedAt: Date;
  targetEnd: Date | null;
  nextLabel: string | null;
  running: boolean;
}): TimerContentState {
  return {
    entryId: input.entryId,
    label: input.label.slice(0, 80),
    colorHex: safeHex(input.colorHex),
    startedAt: Math.floor(input.startedAt.getTime() / 1000),
    targetEnd: input.targetEnd ? Math.floor(input.targetEnd.getTime() / 1000) : null,
    nextLabel: input.nextLabel ? input.nextLabel.slice(0, 60) : null,
    running: input.running,
  };
}

/** Live Activities may live 8 hours; a timer older than this isn't shown. */
export const LIVE_ACTIVITY_MAX_HOURS = 8;

export function liveActivityWorthy(startedAt: Date, now: Date): boolean {
  return now.getTime() - startedAt.getTime() < (LIVE_ACTIVITY_MAX_HOURS - 0.25) * 3_600_000;
}

/**
 * Whether to ask about this timer (again). Asked once; a "15 more minutes"
 * answer asks once more when the snooze runs out. Pure, tested.
 */
export function shouldAskAboutTimer(input: {
  notifiedAt: Date | null;
  snoozedAt: Date | null;
  snoozeUntil: Date | null;
  now: Date;
}): boolean {
  if (!input.notifiedAt) return true;
  if (!input.snoozedAt || input.snoozedAt < input.notifiedAt) return false;
  return Boolean(input.snoozeUntil && input.snoozeUntil <= input.now);
}

/** A tap time from the offline queue: kept only if sane (past, within 24h). */
export function tapTime(at: string | null | undefined, now: Date = new Date()): Date | undefined {
  if (!at) return undefined;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return undefined;
  if (date.getTime() > now.getTime() + 60_000) return undefined;
  if (now.getTime() - date.getTime() > 23 * 3_600_000) return undefined;
  // Within a minute of now counts as now (keeps the fast path).
  return now.getTime() - date.getTime() < 60_000 ? undefined : date;
}
