// The inner circle store: "rolodex.circle_set" events, newest per person
// wins (rules in src/lib/rolodex-circle.ts). Reads degrade to an empty
// circle, which means "no circle yet": everything behaves as before.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { CIRCLE_EVENT, circleFromEvents } from "@/lib/rolodex-circle";

/** Ids of the people in the inner circle. Empty on failure. */
export async function loadCircle(userId: string): Promise<Set<string>> {
  requireCan(userId, "rolodex", "read");
  try {
    const events = await listEventsOfTypeSince(userId, CIRCLE_EVENT, new Date(0), { limit: 2000 });
    return circleFromEvents(events);
  } catch (error) {
    console.error("[rolodex-circle] loadCircle failed", error);
    return new Set();
  }
}

/** Put someone in the inner circle or take them out. */
export async function setInCircle(userId: string, personId: string, inCircle: boolean, personName?: string): Promise<void> {
  requireCan(userId, "rolodex", "write");
  await recordEvent({
    userId,
    tool: "rolodex",
    type: CIRCLE_EVENT,
    refId: personId,
    meta: { in: inCircle, ...(personName ? { personName: personName.slice(0, 120) } : {}) },
  });
}
