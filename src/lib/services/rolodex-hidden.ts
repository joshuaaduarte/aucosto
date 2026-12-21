// Which Rolodex cards are hidden or merged away (rules in
// src/lib/rolodex-cleanup.ts). Kept apart from the merge service so
// rolodex.ts can read it without a cycle. Empty on failure: everyone shows.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypes } from "@/lib/services/events";
import { CLEANUP_EVENTS, cleanupStateFromEvents, type CleanupState } from "@/lib/rolodex-cleanup";

export async function loadCleanupState(userId: string): Promise<CleanupState> {
  requireCan(userId, "rolodex", "read");
  try {
    return cleanupStateFromEvents(await listEventsOfTypes(userId, CLEANUP_EVENTS, { limit: 5000 }));
  } catch (error) {
    console.error("[rolodex-hidden] loadCleanupState failed", error);
    return cleanupStateFromEvents([]);
  }
}
