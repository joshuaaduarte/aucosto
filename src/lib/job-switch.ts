// Changing jobs on a date (Josh, 2026-12-21: Lucid through Jan 8, Skydio from
// Jan 12, and nothing about Lucid may change early). The switch is one
// "work.job_switch_set" event, newest wins, and everything reads it by date:
// no job runs on the day, so there is nothing to miss. Until the first day the
// Work page, the employer cue and "Work" on a block all still mean the old
// job; from that morning they mean the new one, and the old workspace stays
// readable. Pure: no DB. Tested in tests/job-switch.test.ts.

import { metersBetween } from "@/lib/place-suggestions";
import type { SavedPlaceRecord } from "@/lib/places-sync";
import { makeWorkTaskTest, namesPattern, type WorkTaskLike } from "@/lib/work-tasks";

export const JOB_SWITCH_EVENT = "work.job_switch_set";
export const JOB_SWITCH_CLEARED_EVENT = "work.job_switch_cleared";
export const LEFTOVERS_SNOOZED_EVENT = "work.job_leftovers_snoozed";
/** "Not now" on the leftover tasks offer keeps it away this long. */
export const LEFTOVERS_QUIET_DAYS = 7;
/** The "starts today" row on Today shows from the first day for this many days. */
export const NEW_JOB_ROW_DAYS = 3;

/** Days are YYYY-MM-DD, local. `lastDay` is worked, `startDay` is the first at the new job. */
export type JobSwitch = { from: string; to: string; lastDay: string; startDay: string };

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function isDay(value: string): boolean {
  if (!YMD.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y!, m! - 1, d!, 12);
  return date.getMonth() === m! - 1 && date.getDate() === d!;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function parseJobSwitch(meta: unknown): JobSwitch | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  const text = (key: string) => (typeof m[key] === "string" ? (m[key] as string).trim() : "");
  const parsed = { from: text("from"), to: text("to"), lastDay: text("lastDay"), startDay: text("startDay") };
  return validateJobSwitch(parsed) ? null : parsed;
}

/** What's wrong with it, or null when it's fine. */
export function validateJobSwitch(input: JobSwitch): string | null {
  if (!input.to.trim()) return "Say where you're starting.";
  if (input.to.trim().length > 60) return "Keep the name under 60 characters.";
  if (!input.from.trim()) return "Say which job you're leaving.";
  if (sameName(input.from, input.to)) return "The new job needs a different name.";
  if (!isDay(input.lastDay) || !isDay(input.startDay)) return "Dates must be real days (YYYY-MM-DD).";
  if (input.startDay <= input.lastDay) return "The first day has to come after the last day.";
  return null;
}

export type JobPhase = "before" | "between" | "started";

export function jobPhase(change: JobSwitch, todayKey: string): JobPhase {
  if (todayKey >= change.startDay) return "started";
  return todayKey > change.lastDay ? "between" : "before";
}

/** The employer on a day: the old one right up to the new job's first day. */
export function employerOn(change: JobSwitch, dayKey: string): string {
  return dayKey >= change.startDay ? change.to : change.from;
}

function parseDay(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y!, m! - 1, d!, 12);
}

function dayWord(key: string): string {
  return parseDay(key).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "Lucid until Fri, Jan 8. Skydio takes over this page on Tue, Jan 12." */
export function jobSwitchLine(change: JobSwitch): string {
  return `${change.from} until ${dayWord(change.lastDay)}. ${change.to} takes over this page on ${dayWord(change.startDay)}.`;
}

/** Days since the first day: 0 on the day itself, null before it. */
export function daysIntoJob(change: JobSwitch, todayKey: string): number | null {
  if (todayKey < change.startDay) return null;
  return Math.round((parseDay(todayKey).getTime() - parseDay(change.startDay).getTime()) / 86_400_000);
}

// ── Places ─────────────────────────────────────────────────────────────────

const GENERIC_WORK_PLACE = /^(work|the office|office)$/i;
/** A "Work" pin this close to the old job's pin is the old job's building. */
const SAME_SITE_M = 500;

/**
 * Saved places as they read on `dayKey`. From the first day, a pin just called
 * "Work" at the old building steps aside and "Work" means the new job's place,
 * so a block called "Work" gets the right drive. Pins themselves never change,
 * and nothing changes when the new place isn't saved.
 */
export function placesOnDay(
  places: SavedPlaceRecord[],
  change: JobSwitch | null,
  dayKey: string,
): SavedPlaceRecord[] {
  if (!change || dayKey < change.startDay) return places;
  const next = places.find((place) => sameName(place.name, change.to));
  if (!next) return places;
  const old = places.find((place) => sameName(place.name, change.from));
  const generic = places.filter((place) => GENERIC_WORK_PLACE.test(place.name.trim()));
  const stale = new Set(
    generic.filter((place) => old && metersBetween(place, old) <= SAME_SITE_M).map((place) => place.id),
  );
  // A "Work" pin somewhere else was put there on purpose: leave it be.
  if (generic.some((place) => !stale.has(place.id))) return places;
  return [...places.filter((place) => !stale.has(place.id)), { ...next, name: "Work" }];
}

// ── The usual day ──────────────────────────────────────────────────────────

/** From the first day, blocks named after the old job aren't part of a usual day. */
export function dropOldJobBlocks<T extends { title: string }>(
  blocks: T[],
  change: JobSwitch | null,
  dayKey: string,
): T[] {
  if (!change || dayKey < change.startDay) return blocks;
  const old = namesPattern([change.from]);
  return old ? blocks.filter((block) => !old.test(block.title)) : blocks;
}

// ── Leftover tasks ─────────────────────────────────────────────────────────

export type LeftoverTask = WorkTaskLike & {
  title: string;
  lane: string;
  status: string;
  habitId: string | null;
  createdAt: Date;
};

export type OldJobCues = {
  workTaskIds: ReadonlySet<string>;
  workProjectIds: ReadonlySet<string>;
  workProjectNames: readonly string[];
  projectNames: ReadonlyMap<string, string>;
};

export type JobLeftoverLane = "today" | "next" | "later";

/**
 * Open tasks that belonged to the old job, once its last day has passed.
 * Naming the old job in the title always counts; anything that points at the
 * new job doesn't. Tasks written since the new job began are never leftovers
 * (its Jira tickets look the same).
 */
export function jobLeftovers<T extends LeftoverTask>(
  tasks: readonly T[],
  change: JobSwitch,
  cues: OldJobCues,
  todayKey: string,
): Array<T & { lane: JobLeftoverLane }> {
  if (jobPhase(change, todayKey) === "before") return [];
  const oldName = namesPattern([change.from]);
  const newName = namesPattern([change.to]);
  const wasWork = makeWorkTaskTest({ ...cues, employerNames: [change.from] });
  return tasks.filter((task): task is T & { lane: JobLeftoverLane } => {
    if (task.status === "done" || task.habitId) return false;
    if (task.lane !== "today" && task.lane !== "next" && task.lane !== "later") return false;
    if (task.createdAt.toLocaleDateString("en-CA") >= change.startDay) return false;
    if (oldName?.test(task.title)) return true;
    const project = task.projectId ? (cues.projectNames.get(task.projectId) ?? "") : "";
    if (newName && [task.title, task.notes ?? "", project].some((text) => newName.test(text))) return false;
    return wasWork(task);
  });
}
