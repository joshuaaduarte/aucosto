// The live day: a forecast of the rest of today, worked out from where the
// day really stands.
//
// The plan is what was written and never changes here. Behind the clock is
// what was tracked. This file answers the question in between: given what is
// running right now and how long things usually take, when will the blocks
// still ahead really start, and what has to give so the fixed ones hold?
//
// Rules:
//  - Evidence only. The day counts as behind only when tracked time says so
//    (a timer running past its block, or time tracked on something else
//    while a block was meant to happen). With nothing tracked, the plan is
//    assumed to be happening.
//  - Fixed blocks (meetings, other people, mass, dinner, bedtime) never move.
//  - Flexible blocks only ever move later, never earlier than planned.
//  - When time runs short before a fixed block, the block that gives is the
//    least important one: it is shortened (to no less than a third, and
//    never travel) if that is enough, otherwise it moves past the fixed
//    block into whatever room is left, and past the end of the day it moves
//    to tomorrow.
//  - Nothing here writes anything. It returns a proposal; applying it is a
//    tap (src/lib/services/live-day.ts).
//
// Pure: no DB access. Tested in tests/live-day.test.ts.

import { durationKey } from "@/lib/learned-durations";

const MINUTE = 60_000;
const STEP = 5 * MINUTE;

/** The day ends here unless something was planned later (bed by 9). */
export const LIVE_DAY_END_HOUR = 21;
/** Smaller slips than this are not worth a line. */
export const BEHIND_NOTICE_MINUTES = 15;
/** A block is never shortened below this, or below a third of its length. */
export const MIN_SHORTENED_MINUTES = 10;
/** A timer with no link counts as a block's own when it starts this close. */
const UNLINKED_MATCH_MINUTES = 90;
/** A missed block is put back in line only if it ended within this. */
export const REQUEUE_WINDOW_MINUTES = 120;
/** After "Keep my times", the line stays quiet until the slip grows by this. */
export const DISMISS_REGROW_MINUTES = 15;

export type LiveBlockState = "done" | "in_progress" | "open";

export type LiveBlock = {
  id: string;
  title: string;
  /** Where the block sits on the calendar now. */
  startsAt: Date;
  endsAt: Date;
  fixed: boolean;
  state: LiveBlockState;
  /** An earlier shift already moved it to tomorrow. */
  deferred?: boolean;
};

export type LiveRunning = {
  startedAt: Date;
  /** The block the timer is linked to, if any. */
  blockId: string | null;
  label: string;
};

export type LiveInput = {
  now: Date;
  blocks: LiveBlock[];
  running: LiveRunning | null;
  /** Finished tracked time today (the running timer is added from `running`). */
  tracked: Array<{ startsAt: Date; endsAt: Date; label?: string }>;
  /** Usual length for a title once it has enough history, else null. */
  usualMinutes: (title: string) => number | null;
};

export type LiveRowState = "done" | "in_progress" | "ahead" | "unknown" | "deferred";
export type LiveChangeKind = "none" | "shift" | "shorten" | "tomorrow";

export type LiveRow = {
  id: string;
  title: string;
  fixed: boolean;
  state: LiveRowState;
  plannedStart: Date;
  plannedEnd: Date;
  forecastStart: Date;
  forecastEnd: Date;
  change: LiveChangeKind;
};

export type LiveChange = {
  id: string;
  title: string;
  kind: Exclude<LiveChangeKind, "none">;
  from: { startsAt: Date; endsAt: Date };
  /** For "tomorrow": the same clock time the next day. */
  to: { startsAt: Date; endsAt: Date };
};

export type LiveDay = {
  rows: LiveRow[];
  /** How far the next flexible block has slipped, in minutes. */
  behindMinutes: number;
  changes: LiveChange[];
  /** Fixed blocks the running activity is on course to run into. */
  atRisk: Array<{ id: string; title: string; startsAt: Date; lateMinutes: number }>;
  /** The next fixed block still ahead, if any. */
  nextFixed: { id: string; title: string; startsAt: Date } | null;
  /** What is running, and when it is expected to end. */
  current: { label: string; blockId: string | null; expectedEnd: Date } | null;
};

// ── Fixed or flexible ───────────────────────────────────────────────────────

const FIXED_WORDS =
  /\b(meeting|meet|call|mass|church|appointment|appt|interview|dinner|date night|flight|class|standup|sync|1:1|wind[- ]?down|bed|bedtime|sleep|doctor|dentist|pickup|pick up|drop off)\b/i;
/** "… with Ana": a capitalised name after "with" means someone is waiting. */
const WITH_SOMEONE = /\bwith\s+[A-Z][a-z]+/;

/**
 * Whether a block is fixed (never moved by a proposal) when the person has
 * not said either way: anything from a linked calendar, anything with
 * another person, and the protected names.
 */
export function guessFixed(block: { title: string; sourceTool?: string | null }): boolean {
  const source = block.sourceTool ?? "";
  if (source === "feed" || source === "phone" || source === "rhythm") return true;
  return FIXED_WORDS.test(block.title) || WITH_SOMEONE.test(block.title);
}

// ── What gives first ────────────────────────────────────────────────────────

const GIVE_FIRST = /\b(email|emails|inbox|admin|errand|errands|submit|pay|bill|bills|tidy|clean|laundry|chores|paperwork|groceries|order|schedule|book|ticket)\b/i;
const GIVE_SECOND = /\b(wrap[- ]?up|settle in|plan tomorrow|review the day)\b/i;
const GIVE_THIRD = /\b(read|reading|stretch|stretching|journal|meditate|meditation)\b/i;
const PROTECTED = /\b(dash|ana)\b/i;

/** Travel takes as long as it takes: moved if it must be, never shortened. */
const RIGID_LENGTH = /\b(commute|commuting|drive|driving|travel|flight|ride|head to)\b/i;

/** Lower gives first. Protected blocks are never shortened. */
export function givePriority(title: string): number {
  if (PROTECTED.test(title)) return 9;
  if (GIVE_FIRST.test(title)) return 0;
  if (GIVE_SECOND.test(title)) return 1;
  if (GIVE_THIRD.test(title)) return 2;
  return 3;
}

// ── The forecast ────────────────────────────────────────────────────────────

const ceilStep = (ms: number) => Math.ceil(ms / STEP) * STEP;
const minutes = (ms: number) => Math.round(ms / MINUTE);

function dayEndFor(now: Date): number {
  const end = new Date(now);
  end.setHours(LIVE_DAY_END_HOUR, 0, 0, 0);
  return end.getTime();
}

function coveredShare(
  window: { startsAt: Date; endsAt: Date },
  tracked: Array<{ startsAt: Date; endsAt: Date }>,
): number {
  const start = window.startsAt.getTime();
  const end = window.endsAt.getTime();
  if (end <= start) return 0;
  const clipped = tracked
    .map((t) => [Math.max(start, t.startsAt.getTime()), Math.min(end, t.endsAt.getTime())] as const)
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let cursor = start;
  for (const [s, e] of clipped) {
    const from = Math.max(s, cursor);
    if (e > from) {
      covered += e - from;
      cursor = e;
    }
  }
  return covered / (end - start);
}

type Flex = {
  block: LiveBlock;
  /** Length it will get; starts at `full` and only shrinks. */
  length: number;
  /** Usual length once learned, else the planned length. */
  full: number;
  /** Never shortened below this. */
  floor: number;
  priority: number;
  canShorten: boolean;
  shortened: boolean;
};

function layout(items: Flex[], from: number): Array<{ item: Flex; start: number; end: number }> {
  let t = from;
  return items.map((item) => {
    const start = Math.max(t, item.block.startsAt.getTime());
    const end = start + item.length;
    t = end;
    return { item, start, end };
  });
}

export function forecastDay(input: LiveInput): LiveDay {
  const now = input.now.getTime();
  const blocks = [...input.blocks].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const lengthOf = (block: LiveBlock) => block.endsAt.getTime() - block.startsAt.getTime();

  // What is running, and which block it belongs to. A timer with no link
  // still counts as a block's own when the names match and it started near it.
  let currentBlock: LiveBlock | null = null;
  if (input.running) {
    const linked = input.running.blockId ? byId.get(input.running.blockId) : undefined;
    if (linked && linked.state !== "done") {
      currentBlock = linked;
    } else if (!input.running.blockId) {
      const key = durationKey(input.running.label);
      const startedAt = input.running.startedAt.getTime();
      currentBlock =
        blocks.find(
          (block) =>
            block.state !== "done" &&
            !block.deferred &&
            key !== "" &&
            durationKey(block.title) === key &&
            Math.abs(block.startsAt.getTime() - startedAt) <= UNLINKED_MATCH_MINUTES * MINUTE,
        ) ?? null;
    }
  }

  // When the running thing is expected to end: its usual length once that is
  // known, else its planned length. Already past that, it ends "now".
  let cursor = ceilStep(now);
  let current: LiveDay["current"] = null;
  if (input.running) {
    const startedAt = input.running.startedAt.getTime();
    const usual = input.usualMinutes(currentBlock?.title ?? input.running.label);
    const expected = usual !== null ? usual * MINUTE : currentBlock ? lengthOf(currentBlock) : null;
    if (expected !== null) cursor = Math.max(cursor, ceilStep(startedAt + expected));
    current = {
      label: currentBlock?.title ?? input.running.label,
      blockId: currentBlock?.id ?? null,
      expectedEnd: new Date(cursor),
    };
  }

  const tracked = [...input.tracked];
  if (input.running && input.running.startedAt.getTime() < now) {
    tracked.push({ startsAt: input.running.startedAt, endsAt: input.now });
  }
  const busyElsewhere = Boolean(input.running) && !currentBlock;

  const rows = new Map<string, LiveRow>();
  const baseRow = (block: LiveBlock, state: LiveRowState): LiveRow => ({
    id: block.id,
    title: block.title,
    fixed: block.fixed,
    state,
    plannedStart: block.startsAt,
    plannedEnd: block.endsAt,
    forecastStart: block.startsAt,
    forecastEnd: block.endsAt,
    change: "none",
  });

  const anchors: LiveBlock[] = [];
  const queue: Flex[] = [];
  const clockCursor = cursor;
  for (const block of blocks) {
    if (block.deferred) {
      rows.set(block.id, baseRow(block, "deferred"));
      continue;
    }
    if (block.state === "done") {
      rows.set(block.id, baseRow(block, "done"));
      continue;
    }
    if (currentBlock && block.id === currentBlock.id) {
      rows.set(block.id, {
        ...baseRow(block, "in_progress"),
        forecastStart: input.running!.startedAt,
        forecastEnd: new Date(cursor),
      });
      continue;
    }
    const start = block.startsAt.getTime();
    const end = block.endsAt.getTime();
    if (block.fixed) {
      if (end > now) anchors.push(block);
      rows.set(block.id, baseRow(block, end > now ? "ahead" : "unknown"));
      continue;
    }
    if (end <= now) {
      // Fully behind the clock with nothing linked to it. Finished time under
      // the same name that started near it is the block itself, just logged
      // without the link (the same rule as an unlinked running timer).
      const key = durationKey(block.title);
      const sameName =
        key !== "" &&
        input.tracked.some(
          (entry) =>
            entry.label !== undefined &&
            durationKey(entry.label) === key &&
            Math.abs(entry.startsAt.getTime() - start) <= UNLINKED_MATCH_MINUTES * MINUTE,
        );
      if (sameName) {
        rows.set(block.id, baseRow(block, "done"));
        continue;
      }
      // If tracked time covers at least half of it, something else was
      // happening, so it may still be to do; otherwise nobody knows, and it
      // is left alone.
      // Only a block that just slipped is put back in line. One that ended
      // hours ago on a day full of other tracked time was not coming back,
      // and re-queuing every such block is what made a fully logged day
      // read as "14h behind". It stays in the list as not done instead.
      const recent = now - end <= REQUEUE_WINDOW_MINUTES * MINUTE;
      if (recent && coveredShare(block, tracked) >= 0.5) {
        queue.push(flexFor(block, input.usualMinutes));
      } else {
        rows.set(block.id, baseRow(block, "unknown"));
      }
      continue;
    }
    if (start < now && !busyElsewhere && !currentBlock) {
      // Meant to be underway and nothing says otherwise: assume it is, and
      // keep later blocks clear of it.
      rows.set(block.id, baseRow(block, "ahead"));
      cursor = Math.max(cursor, end);
      continue;
    }
    queue.push(flexFor(block, input.usualMinutes));
  }

  // Fixed blocks split what is left of the day into segments.
  anchors.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const atRisk: LiveDay["atRisk"] = [];
  const lastPlannedEnd = blocks.reduce((max, block) => Math.max(max, block.endsAt.getTime()), 0);
  const dayLimit = Math.max(dayEndFor(input.now), lastPlannedEnd);

  const homeIndex = (item: Flex) =>
    anchors.filter((anchor) => anchor.startsAt.getTime() <= item.block.startsAt.getTime()).length;

  const changes: LiveChange[] = [];
  let carry: Flex[] = [];
  let segmentStart = cursor;
  for (let index = 0; index <= anchors.length; index += 1) {
    const anchor = anchors[index];
    const segmentEnd = anchor ? anchor.startsAt.getTime() : dayLimit;
    if (anchor && segmentStart > anchor.startsAt.getTime() && index === 0 && input.running) {
      atRisk.push({
        id: anchor.id,
        title: anchor.title,
        startsAt: anchor.startsAt,
        lateMinutes: minutes(segmentStart - anchor.startsAt.getTime()),
      });
    }
    // Blocks that belong here come first, in planned order. Anything carried
    // over from before the fixed block only takes what room is left.
    const home = queue
      .filter((item) => homeIndex(item) === index)
      .sort((a, b) => a.block.startsAt.getTime() - b.block.startsAt.getTime());
    const carriedIn = new Set(carry);
    let items = [...home, ...carry];
    carry = [];
    let placed = layout(items, segmentStart);
    while (placed.length > 0 && placed[placed.length - 1]!.end > segmentEnd) {
      const overflow = ceilStep(placed[placed.length - 1]!.end - segmentEnd);
      // Who gives, in order: blocks carried in, then least important first,
      // the later one on a tie.
      const order = [...items].sort(
        (a, b) =>
          Number(carriedIn.has(b)) - Number(carriedIn.has(a)) ||
          a.priority - b.priority ||
          b.block.startsAt.getTime() - a.block.startsAt.getTime(),
      );
      const room = (item: Flex) => (item.canShorten ? Math.max(0, item.length - item.floor) : 0);
      const shortenable = order.filter((item) => !carriedIn.has(item));
      if (shortenable.reduce((sum, item) => sum + room(item), 0) >= overflow) {
        let left = overflow;
        for (const item of shortenable) {
          const cut = Math.min(left, room(item));
          if (cut <= 0) continue;
          item.length -= cut;
          item.shortened = true;
          left -= cut;
          if (left <= 0) break;
        }
      } else {
        // Shortening cannot make it fit: one block leaves this stretch whole.
        const victim = order[0]!;
        victim.length = victim.full;
        victim.shortened = false;
        items = items.filter((item) => item !== victim);
        carry.push(victim);
      }
      placed = layout(items, segmentStart);
    }
    for (const { item, start, end } of placed) {
      const block = item.block;
      const moved = start - block.startsAt.getTime() >= STEP || item.shortened;
      const kind: LiveChangeKind = !moved ? "none" : item.shortened ? "shorten" : "shift";
      rows.set(block.id, {
        ...baseRow(block, "ahead"),
        forecastStart: new Date(start),
        forecastEnd: new Date(end),
        change: kind,
      });
      if (kind !== "none") {
        changes.push({
          id: block.id,
          title: block.title,
          kind,
          from: { startsAt: block.startsAt, endsAt: block.endsAt },
          to: { startsAt: new Date(start), endsAt: new Date(end) },
        });
      }
    }
    const lastEnd = placed.length > 0 ? placed[placed.length - 1]!.end : segmentStart;
    segmentStart = anchor ? Math.max(lastEnd, anchor.endsAt.getTime(), segmentStart) : lastEnd;
  }

  // Whatever is still carried past the last segment does not fit today.
  for (const item of carry) {
    const block = item.block;
    // Calendar days, not 24 hours, so a clock change keeps the same time.
    const to = { startsAt: sameClockNextDay(block.startsAt), endsAt: sameClockNextDay(block.endsAt) };
    rows.set(block.id, { ...baseRow(block, "ahead"), change: "tomorrow" });
    changes.push({
      id: block.id,
      title: block.title,
      kind: "tomorrow",
      from: { startsAt: block.startsAt, endsAt: block.endsAt },
      to,
    });
  }

  changes.sort((a, b) => a.from.startsAt.getTime() - b.from.startsAt.getTime());
  // How far behind the day is: when the first block still to do could start
  // at the earliest, against when it was planned.
  const firstToDo = queue.reduce<Flex | null>(
    (first, item) =>
      !first || item.block.startsAt.getTime() < first.block.startsAt.getTime() ? item : first,
    null,
  );
  const slip =
    firstToDo && changes.length > 0
      ? minutes(Math.max(0, clockCursor - firstToDo.block.startsAt.getTime()))
      : 0;
  const behindMinutes = Math.max(slip, atRisk[0]?.lateMinutes ?? 0, 0);
  const nextAnchor = anchors.find((anchor) => anchor.startsAt.getTime() > now) ?? null;

  return {
    rows: blocks.map((block) => rows.get(block.id) ?? baseRow(block, "unknown")),
    behindMinutes,
    changes,
    atRisk,
    nextFixed: nextAnchor
      ? { id: nextAnchor.id, title: nextAnchor.title, startsAt: nextAnchor.startsAt }
      : null,
    current,
  };
}

function flexFor(block: LiveBlock, usualMinutes: (title: string) => number | null): Flex {
  const planned = block.endsAt.getTime() - block.startsAt.getTime();
  const usual = usualMinutes(block.title);
  const full = usual !== null ? ceilStep(usual * MINUTE) : planned;
  const priority = givePriority(block.title);
  return {
    block,
    full,
    length: full,
    floor: Math.max(MIN_SHORTENED_MINUTES * MINUTE, ceilStep(full / 3)),
    priority,
    canShorten: priority < 9 && !RIGID_LENGTH.test(block.title),
    shortened: false,
  };
}

function sameClockNextDay(date: Date): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + 1);
  return next;
}

// ── The line on Today ───────────────────────────────────────────────────────

/** Whether the slip is worth a line, given an earlier "Keep my times". */
export function shouldOfferShift(day: LiveDay, dismissedAtMinutes: number | null): boolean {
  if (day.changes.length === 0) return false;
  const tomorrowOnly = day.changes.every((change) => change.kind === "tomorrow");
  if (day.behindMinutes < BEHIND_NOTICE_MINUTES && !tomorrowOnly) return false;
  if (dismissedAtMinutes !== null && day.behindMinutes < dismissedAtMinutes + DISMISS_REGROW_MINUTES) {
    return false;
  }
  return true;
}

export type LiveLine = {
  /** "Running 45 min behind." */
  headline: string;
  /** "Dinner with Ana at 5:30 PM still fits if Wrap up drops to 15 min." */
  detail: string | null;
  /** One line per change, in order: "Wrap up: 4:45 PM, 15 min (was 30)". */
  changes: string[];
  /**
   * "behind": a slip that shifting can absorb. "drifted": the day went so
   * differently that "N min behind" stops meaning anything, so the line
   * counts the blocks instead and offers to move them or leave the plan.
   */
  mode: "behind" | "drifted";
};

/** Past this slip, or once half the changes are "tomorrow", the day has drifted. */
export const DRIFTED_BEHIND_MINUTES = 180;

/** How many gives the line spells out before it counts the rest. */
const GIVES_NAMED = 2;

/** "45 min" under an hour, then "1h 20m". */
function behindLabel(total: number): string {
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

const lengthLabel = (window: { startsAt: Date; endsAt: Date }) =>
  `${minutes(window.endsAt.getTime() - window.startsAt.getTime())} min`;

/** The facts and the one choice, in words. */
export function liveLine(day: LiveDay, formatTime: (date: Date) => string): LiveLine {
  const changeLines = day.changes.map((change) => {
    if (change.kind === "tomorrow") return `${change.title}: tomorrow, ${formatTime(change.to.startsAt)}`;
    const was = change.kind === "shorten" ? ` (was ${lengthLabel(change.from)})` : "";
    return `${change.title}: ${formatTime(change.to.startsAt)}, ${lengthLabel(change.to)}${was}`;
  });
  const toTomorrow = day.changes.filter((change) => change.kind === "tomorrow").length;
  const drifted =
    day.atRisk.length === 0 &&
    day.changes.length >= 3 &&
    (day.behindMinutes >= DRIFTED_BEHIND_MINUTES || toTomorrow * 2 >= day.changes.length);
  if (drifted) {
    const total = day.changes.length;
    const today = total - toTomorrow;
    const where =
      toTomorrow === 0
        ? "They can all still fit later today."
        : today === 0
          ? "None of them fit in what is left of today, so they would move to tomorrow."
          : `${today} can still fit later today and ${toTomorrow} would move to tomorrow.`;
    return {
      headline: `${total} planned blocks haven't happened.`,
      detail: where,
      changes: changeLines,
      mode: "drifted",
    };
  }
  const headline =
    day.behindMinutes >= 5 ? `Running ${behindLabel(day.behindMinutes)} behind.` : "The rest of today no longer fits.";
  const gives = day.changes.filter((change) => change.kind !== "shift");
  // Name the first two; the rest are one tap away under "See N changes".
  const named = gives.slice(0, GIVES_NAMED).map((change) =>
    change.kind === "tomorrow"
      ? `${change.title} moves to tomorrow`
      : `${change.title} drops to ${lengthLabel(change.to)}`,
  );
  const more = gives.length - named.length;
  if (more > 0) named.push(`${more} more ${more === 1 ? "block gives" : "blocks give"} way`);
  const giveText =
    named.length <= 2 ? named.join(" and ") : `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
  let detail: string | null = null;
  const risk = day.atRisk[0];
  if (risk) {
    detail = `${risk.title} at ${formatTime(risk.startsAt)} starts before ${day.current?.label ?? "this"} is due to finish.`;
  } else if (day.nextFixed) {
    const fixed = `${day.nextFixed.title} at ${formatTime(day.nextFixed.startsAt)}`;
    detail = giveText ? `${fixed} still fits if ${giveText}.` : `${fixed} still fits.`;
  } else if (giveText) {
    detail = `Everything else fits if ${giveText}.`;
  }
  return { headline, detail, changes: changeLines, mode: "behind" };
}
