// A built day (src/lib/day-builder.ts) as plain props for the browser. Pure.

import { builtSummary, type BuiltDay, type QuietReason } from "@/lib/day-builder";
import { formatMinutes } from "@/lib/learned-durations";

export type BuiltRowView = {
  key: string;
  title: string;
  /** "5:50 AM". */
  time: string;
  /** "1h 20m". */
  length: string;
  why: string;
  picked: boolean;
  startIso: string;
  endIso: string;
  taskId?: string;
};

export type BuiltDayView = {
  day: string;
  /** "today", "tomorrow" or "Monday". */
  name: string;
  /** "Workout 4:30 AM, Dash 5:50 AM and 4 more". */
  summary: string;
  rows: BuiltRowView[];
  leftOut: string[];
  notes: string[];
  /** Said instead of a plan. */
  empty: string;
};

const QUIET_LINE: Record<QuietReason, string> = {
  trip: "You're on a trip that day, so nothing is planned.",
  rest: "It's a day off, so nothing is planned.",
  low: "It's a low day: the short list on Today is the plan.",
};

const clock = (date: Date) => date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export function dayName(day: Date, now: Date): string {
  const at = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).getTime();
  const ahead = Math.round((at(day) - at(now)) / 86_400_000);
  if (ahead === 0) return "today";
  if (ahead === 1) return "tomorrow";
  return day.toLocaleDateString("en-US", { weekday: "long" });
}

export function toBuiltDayView(built: BuiltDay, now: Date): BuiltDayView {
  const day = new Date(`${built.day}T12:00:00`);
  const weekday = day.toLocaleDateString("en-US", { weekday: "long" });
  return {
    day: built.day,
    name: dayName(day, now),
    summary: builtSummary(built.rows.filter((row) => row.picked)),
    rows: built.rows.map((row) => ({
      key: row.key,
      title: row.title,
      time: clock(row.startsAt),
      length: formatMinutes(row.minutes),
      why: row.why,
      picked: row.picked,
      startIso: row.startsAt.toISOString(),
      endIso: row.endsAt.toISOString(),
      taskId: row.taskId,
    })),
    leftOut: built.leftOut,
    notes: built.notes,
    empty: built.quiet
      ? QUIET_LINE[built.quiet]
      : built.planned
        ? "This day is planned, and your goals have the hours they need."
        : `Nothing to go on yet. Plan one ${weekday} with three blocks or more and the next one drafts itself.`,
  };
}
