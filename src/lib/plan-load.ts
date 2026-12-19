// How heavy a planned day is, read off its blocks before the day starts.
//
// The rules come from how Josh's days actually go: more than ~8 blocks and
// the plan falls apart by noon, work blocks run over (~25%) so a block that
// starts the minute work ends is already late, and a day with no rest in it
// turns rest into "slacking" when it happens anyway. So the plan screen says
// three plain things, never a lecture: too many blocks, no breather after a
// work block, no rest planned. Planned rest that has ended counts as done.
// Pure: no DB, tested in tests/plan-load.test.ts.

export const PLAN_BLOCK_CAP = 8;
export const WORK_BUFFER_MINUTES = 15;

export type LoadBlock = { title: string; startsAt: Date; endsAt: Date };

const REST =
  /\b(rest|nap|walk|hike|soccer|sauna|shower|date|dinner with|movie|youtube|play|free time|chill|downtime|stretch|meditat|read(ing)?)\b/i;
const WORK =
  /\b(dash|work|lucid|skydio|focus|spec|deep|build|code|coding|meeting|huddle|email|emails|sheet|project|study)\b/i;

export function isRestBlock(title: string): boolean {
  return REST.test(title) && !WORK.test(title);
}

export function isWorkBlock(title: string): boolean {
  return WORK.test(title);
}

/** A rest block counts as done once its planned time has passed. */
export function restBlockCounts(block: { title: string; endsAt: Date }, now: Date): boolean {
  return isRestBlock(block.title) && block.endsAt.getTime() <= now.getTime();
}

export type PlanLoadNote = { key: "cap" | "buffer" | "rest"; line: string };

function clock(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function planLoadNotes(blocks: readonly LoadBlock[]): PlanLoadNote[] {
  const sorted = blocks
    .filter((b) => b.endsAt.getTime() > b.startsAt.getTime())
    .slice()
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  if (sorted.length === 0) return [];
  const notes: PlanLoadNote[] = [];

  if (sorted.length > PLAN_BLOCK_CAP) {
    const extra = sorted.length - PLAN_BLOCK_CAP;
    notes.push({
      key: "cap",
      line: `${sorted.length} blocks. Your cap is ${PLAN_BLOCK_CAP}, so merge ${extra === 1 ? "two small neighbours" : `${extra} small ones into their neighbours`}.`,
    });
  }

  const tight: { block: LoadBlock; next: LoadBlock }[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const block = sorted[i]!;
    const next = sorted[i + 1]!;
    if (!isWorkBlock(block.title)) continue;
    const gap = (next.startsAt.getTime() - block.endsAt.getTime()) / 60_000;
    if (gap < WORK_BUFFER_MINUTES) tight.push({ block, next });
  }
  if (tight.length > 0) {
    const first = tight[0]!;
    const more = tight.length > 1 ? ` (and ${tight.length - 1} more)` : "";
    notes.push({
      key: "buffer",
      line: `${first.block.title} ends at ${clock(first.block.endsAt)} and ${first.next.title} starts right after${more}. Work runs over, so leave ${WORK_BUFFER_MINUTES} minutes.`,
    });
  }

  if (sorted.length >= 3 && !sorted.some((b) => isRestBlock(b.title))) {
    notes.push({
      key: "rest",
      line: "No rest planned. Rest you plan is part of the day, not slacking, so add a walk or a break.",
    });
  }
  return notes;
}
