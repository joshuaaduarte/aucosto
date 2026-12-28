// The big-decision log: what you decided, what you expect, how sure you are,
// and the day to look back. Writing the guess down before the answer is what
// stops memory from rewriting it.
//
// Event log only: "reflect.decision_logged" (refId = decision id),
// "reflect.decision_checked", "reflect.decision_removed". Pure; tested in
// tests/decisions.test.ts.

import { isDateKey } from "@/lib/trips";

export const DECISION_LOGGED_EVENT = "reflect.decision_logged";
export const DECISION_CHECKED_EVENT = "reflect.decision_checked";
export const DECISION_REMOVED_EVENT = "reflect.decision_removed";
export const DECISION_EVENTS = [DECISION_LOGGED_EVENT, DECISION_CHECKED_EVENT, DECISION_REMOVED_EVENT];
export const DECISION_MAX = 200;
/** Fewer answers than this say nothing about how good the guesses are. */
export const DECISION_SCORE_FROM = 5;
export const SURE_CHOICES = [50, 60, 70, 80, 90, 95] as const;

export const DECISION_OUTCOMES = ["yes", "partly", "no"] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];
export const OUTCOME_LABEL: Record<DecisionOutcome, string> = {
  yes: "It happened",
  partly: "Partly",
  no: "It didn't",
};

export type Decision = {
  id: string;
  decision: string;
  expect: string;
  /** 50 to 95: how sure it will turn out as expected. */
  sure: number;
  checkOn: string;
  madeAt: Date;
  outcome: DecisionOutcome | null;
};

const line = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, DECISION_MAX) : "");

/** Newest first. */
export function decisionsFromEvents(
  events: ReadonlyArray<{ type: string; refId: string | null; meta: unknown; at: Date }>,
): Decision[] {
  const rows = new Map<string, Decision>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const meta = (event.meta && typeof event.meta === "object" ? event.meta : {}) as Record<string, unknown>;
    if (event.type === DECISION_LOGGED_EVENT) {
      const [decision, expect] = [line(meta.decision), line(meta.expect)];
      if (!decision || !expect || typeof meta.sure !== "number" || !isDateKey(meta.checkOn)) continue;
      rows.set(event.refId, {
        id: event.refId,
        decision,
        expect,
        sure: Math.min(100, Math.max(0, Math.round(meta.sure))),
        checkOn: meta.checkOn,
        madeAt: event.at,
        outcome: null,
      });
    } else if (event.type === DECISION_REMOVED_EVENT) {
      rows.delete(event.refId);
    } else {
      const row = rows.get(event.refId);
      if (row) row.outcome = DECISION_OUTCOMES.includes(meta.outcome as DecisionOutcome) ? (meta.outcome as DecisionOutcome) : null;
    }
  }
  return [...rows.values()].reverse();
}

export const decisionsDue = (decisions: readonly Decision[], today: string): Decision[] =>
  decisions.filter((row) => row.outcome === null && row.checkOn <= today).sort((a, b) => a.checkOn.localeCompare(b.checkOn));

/** How sure you were against how often it came true; null until there are enough answers. */
export function guessScore(decisions: readonly Decision[]): { checked: number; sure: number; happened: number; line: string } | null {
  const done = decisions.filter((row) => row.outcome !== null);
  if (done.length < DECISION_SCORE_FROM) return null;
  const sure = Math.round(done.reduce((sum, row) => sum + row.sure, 0) / done.length);
  const points = done.reduce((sum, row) => sum + (row.outcome === "yes" ? 1 : row.outcome === "partly" ? 0.5 : 0), 0);
  const happened = Math.round((points / done.length) * 100);
  const gap = sure - happened;
  const verdict =
    Math.abs(gap) <= 10 ? "Your sense of how sure to be is about right." : gap > 0 ? "You tend to be surer than things turn out." : "Things turn out better than you expect.";
  return { checked: done.length, sure, happened, line: `You said ${sure}% sure on average, and ${happened}% came true. ${verdict}` };
}
