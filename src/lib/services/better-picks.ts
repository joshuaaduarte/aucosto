// Watch and read store (event log only; rules in src/lib/better-picks.ts).
// Reads return the starter set on failure.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import {
  PICK_ADDED_EVENT,
  PICK_EVENTS,
  PICK_FINISHED_EVENT,
  PICK_HIDDEN_EVENT,
  PICK_RESTORED_EVENT,
  foldPicks,
  type Pick,
  type PickRow,
  type PickState,
} from "@/lib/better-picks";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";

export async function listPicks(userId: string): Promise<PickRow[]> {
  requireCan(userId, "pick", "read");
  try {
    return foldPicks(await listEventsOfTypes(userId, PICK_EVENTS));
  } catch (error) {
    console.error("[picks] read failed", error);
    return foldPicks([]);
  }
}

/** Saves a pick, or brings back the one that already has this link. */
export async function addPick(userId: string, input: Omit<Pick, "id">): Promise<{ id: string; existed: boolean }> {
  requireCan(userId, "pick", "write");
  const same = (await listPicks(userId)).find((pick) => pick.url === input.url);
  if (same) {
    if (same.state !== "open") await setPickState(userId, same.id, "open");
    return { id: same.id, existed: true };
  }
  const id = randomUUID();
  await recordEvent({ userId, tool: "pick", type: PICK_ADDED_EVENT, refId: id, meta: input });
  return { id, existed: false };
}

const EVENT_FOR: Record<PickState, string> = {
  open: PICK_RESTORED_EVENT,
  finished: PICK_FINISHED_EVENT,
  hidden: PICK_HIDDEN_EVENT,
};

export async function setPickState(userId: string, id: string, state: PickState): Promise<void> {
  requireCan(userId, "pick", "write");
  const pick = (await listPicks(userId)).find((row) => row.id === id);
  if (!pick) throw new Error("That one is gone.");
  if (pick.state === state) return;
  await recordEvent({ userId, tool: "pick", type: EVENT_FOR[state], refId: id, meta: { title: pick.title } });
}
