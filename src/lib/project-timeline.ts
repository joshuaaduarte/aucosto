// Project timeline: dated stages per project ("Order parts, Feb 1 to 14"),
// drawn as bars on Projects → Timeline.
//
// Event log only: "project.timeline_set" holds a project's whole list of
// stages; the newest per project wins and an empty list clears it. Days are
// plain YYYY-MM-DD strings, so no clock or time zone can move a bar.
// Pure; tested in tests/project-timeline.test.ts.

export const TIMELINE_SET_EVENT = "project.timeline_set";
export const STAGE_LIMIT = 8;
export const STAGE_NAME_MAX = 60;

/** Both days included; one day is a stage that starts and ends on it. */
export type TimelineStage = { name: string; start: string; end: string };

const DAY_MS = 86_400_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MIN_MONTHS = 3;
const MAX_MONTHS = 12;

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayFromNumber = (value: number) => new Date(value * DAY_MS).toISOString().slice(0, 10);

/** A real calendar day (Feb 30 is not one). */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !DAY.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export const addDays = (day: string, days: number) => dayFromNumber(dayNumber(day) + days);

/** What's wrong with these stages, in words for the person; null when they're fine. */
export function stagesProblem(stages: readonly TimelineStage[]): string | null {
  if (stages.length > STAGE_LIMIT) return `Keep it to ${STAGE_LIMIT} stages.`;
  for (const stage of stages) {
    if (!stage.name.trim()) return "Give each stage a name.";
    if (!isDay(stage.start) || !isDay(stage.end)) return `Pick both dates for ${stage.name.trim()}.`;
    if (stage.end < stage.start) return `${stage.name.trim()} ends before it starts.`;
  }
  return null;
}

/** Trimmed names, earliest first. */
export function cleanStages(stages: readonly TimelineStage[]): TimelineStage[] {
  return stages
    .map((stage) => ({ name: stage.name.trim().slice(0, STAGE_NAME_MAX), start: stage.start, end: stage.end }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

/** Stages per project id. Events in any order. */
export function timelinesFromEvents(
  events: ReadonlyArray<{ refId: string | null; meta: unknown; at: Date }>,
): Map<string, TimelineStage[]> {
  const result = new Map<string, TimelineStage[]>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const raw = (event.meta as { stages?: unknown } | null)?.stages;
    if (!Array.isArray(raw)) continue;
    const stages = raw.filter(
      (stage): stage is TimelineStage =>
        !!stage && typeof stage.name === "string" && stagesProblem([stage as TimelineStage]) === null,
    );
    if (stages.length > 0) result.set(event.refId, cleanStages(stages));
    else result.delete(event.refId);
  }
  return result;
}

/** What's left moves by `days`: stages under way end later, stages ahead move whole, finished ones stay. */
export function pushStages(stages: readonly TimelineStage[], today: string, days: number): TimelineStage[] {
  return stages.map((stage) => {
    if (!isDay(stage.start) || !isDay(stage.end) || stage.end < today) return stage;
    const start = stage.start <= today ? stage.start : addDays(stage.start, days);
    return { ...stage, start, end: addDays(stage.end, days) };
  });
}

export type TimelineWindow = {
  start: string;
  /** Last day shown. */
  end: string;
  months: Array<{ label: string; left: number }>;
};

/** Whole months from this one (or the start of what's under way) to the last date: 3 to 12 of them. */
export function timelineWindow(days: ReadonlyArray<{ start: string; end: string }>, today: string): TimelineWindow {
  const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
  const firstOf = (index: number) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
  const live = days.filter((item) => item.end >= today);
  const now = monthIndex(today);
  // Something that began long ago doesn't squeeze what's ahead: two months back at most.
  const first = Math.max(now - 2, Math.min(now, ...live.map((item) => monthIndex(item.start))));
  const last = Math.max(first + MIN_MONTHS - 1, ...live.map((item) => monthIndex(item.end)));
  const count = Math.min(MAX_MONTHS, last - first + 1);
  const start = firstOf(first);
  const end = addDays(firstOf(first + count), -1);
  return {
    start,
    end,
    months: Array.from({ length: count }, (_, i) => ({
      label: MONTHS[(first + i) % 12]!,
      left: placeDay(firstOf(first + i), { start, end }),
    })),
  };
}

/** Where a day begins, as a percent of the window's width. */
export function placeDay(day: string, window: { start: string; end: string }): number {
  const total = dayNumber(window.end) - dayNumber(window.start) + 1;
  return ((dayNumber(day) - dayNumber(window.start)) / total) * 100;
}

/** A bar's left and width in percent, cut to the window; null when it's all outside. */
export function placeStage(
  stage: { start: string; end: string },
  window: { start: string; end: string },
): { left: number; width: number } | null {
  if (stage.end < window.start || stage.start > window.end) return null;
  const left = Math.max(0, placeDay(stage.start, window));
  const right = Math.min(100, placeDay(addDays(stage.end, 1), window));
  return { left, width: right - left };
}

const dayWords = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8))}`;

/** "Jan 17 to Feb 28", or "Jan 10" for one day. */
export function stageDates(stage: { start: string; end: string }): string {
  return stage.start === stage.end ? dayWords(stage.start) : `${dayWords(stage.start)} to ${dayWords(stage.end)}`;
}

export type StageState = "past" | "now" | "ahead";

export function stageState(stage: { start: string; end: string }, today: string): StageState {
  if (stage.end < today) return "past";
  return stage.start <= today ? "now" : "ahead";
}

/** Projects with something still to come first, by when it starts; all-past ones last. */
export function byNextStage<T extends { stages: readonly TimelineStage[] }>(rows: readonly T[], today: string): T[] {
  const key = (row: T) => row.stages.find((stage) => stage.end >= today)?.start ?? "9999";
  return [...rows].sort((a, b) => key(a).localeCompare(key(b)));
}
