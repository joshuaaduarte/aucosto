// The big-decision log (event log only; rules in src/lib/decisions.ts).

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import {
  DECISION_CHECKED_EVENT,
  DECISION_EVENTS,
  DECISION_LOGGED_EVENT,
  DECISION_REMOVED_EVENT,
  decisionsFromEvents,
  type Decision,
  type DecisionOutcome,
} from "@/lib/decisions";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";

export type DecisionInput = Pick<Decision, "decision" | "expect" | "sure" | "checkOn">;

export async function listDecisions(userId: string): Promise<Decision[]> {
  requireCan(userId, "reflect", "read");
  try {
    return decisionsFromEvents(await listEventsOfTypes(userId, DECISION_EVENTS));
  } catch (error) {
    console.error("[decisions] read failed", error);
    return [];
  }
}

/** Pass `id` to bring a removed one back under the same id. */
export async function logDecision(userId: string, input: DecisionInput, id: string = randomUUID()): Promise<string> {
  requireCan(userId, "reflect", "write");
  await recordEvent({ userId, tool: "reflect", type: DECISION_LOGGED_EVENT, refId: id, meta: { ...input } });
  return id;
}

/** `outcome` null takes the answer back. */
export async function checkDecision(userId: string, id: string, outcome: DecisionOutcome | null): Promise<void> {
  requireCan(userId, "reflect", "write");
  await recordEvent({ userId, tool: "reflect", type: DECISION_CHECKED_EVENT, refId: id, meta: { outcome } });
}

export async function removeDecision(userId: string, id: string): Promise<void> {
  requireCan(userId, "reflect", "write");
  await recordEvent({ userId, tool: "reflect", type: DECISION_REMOVED_EVENT, refId: id });
}
