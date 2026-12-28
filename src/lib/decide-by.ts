// Decide-by dates: "if X hasn't happened by this date, I stop or change it".
// Written on a project while calm, asked on Today when the day comes. It sits
// beside the finish date: that says when it should be done, this says when to
// look honestly at whether to go on.
//
// Event log only: "project.decide_by_set" (refId = project id, newest wins,
// empty clears) and "project.decide_by_answered". Pure; tested in
// tests/decide-by.test.ts.

import { isDateKey } from "@/lib/trips";

export const DECIDE_BY_SET_EVENT = "project.decide_by_set";
export const DECIDE_BY_ANSWERED_EVENT = "project.decide_by_answered";
export const DECIDE_BY_EVENTS = [DECIDE_BY_SET_EVENT, DECIDE_BY_ANSWERED_EVENT];
export const DECIDE_BY_MAX = 160;

export const DECIDE_BY_ANSWERS = ["happened", "park", "change"] as const;
export type DecideByAnswer = (typeof DECIDE_BY_ANSWERS)[number];

export type DecideBy = {
  projectId: string;
  /** What should have happened. */
  sign: string;
  on: string;
  answer: DecideByAnswer | null;
};

export function decideByFromEvents(
  events: ReadonlyArray<{ type: string; refId: string | null; meta: unknown; at: Date }>,
): Map<string, DecideBy> {
  const rows = new Map<string, DecideBy>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const meta = (event.meta && typeof event.meta === "object" ? event.meta : {}) as Record<string, unknown>;
    if (event.type === DECIDE_BY_SET_EVENT) {
      const sign = typeof meta.sign === "string" ? meta.sign.trim().slice(0, DECIDE_BY_MAX) : "";
      if (sign && isDateKey(meta.on)) rows.set(event.refId, { projectId: event.refId, sign, on: meta.on, answer: null });
      else rows.delete(event.refId);
      continue;
    }
    const row = rows.get(event.refId);
    // A null answer takes the last one back.
    if (row) row.answer = DECIDE_BY_ANSWERS.includes(meta.answer as DecideByAnswer) ? (meta.answer as DecideByAnswer) : null;
  }
  return rows;
}

/** The dates that have come and wait for an answer, oldest first. Only projects still being worked on. */
export function decideByDue<T extends { id: string; name: string }>(
  rows: ReadonlyMap<string, DecideBy>,
  nowProjects: readonly T[],
  today: string,
): Array<{ project: T; row: DecideBy }> {
  return nowProjects
    .flatMap((project) => {
      const row = rows.get(project.id);
      return row && row.answer === null && row.on <= today ? [{ project, row }] : [];
    })
    .sort((a, b) => a.row.on.localeCompare(b.row.on));
}
