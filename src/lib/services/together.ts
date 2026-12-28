// "Something new together" (event log only; rules in src/lib/together.ts).
// userId is the Home scope, so both people share one list.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import {
  TOGETHER_ADDED_EVENT,
  TOGETHER_DONE_EVENT,
  TOGETHER_EVENTS,
  TOGETHER_REMOVED_EVENT,
  togetherFromEvents,
  type TogetherIdea,
} from "@/lib/together";

export async function listTogetherIdeas(userId: string): Promise<TogetherIdea[]> {
  requireCan(userId, "home", "read");
  try {
    return togetherFromEvents(await listEventsOfTypes(userId, TOGETHER_EVENTS));
  } catch (error) {
    console.error("[together] read failed", error);
    return [];
  }
}

/** Pass `id` to bring a removed one back under the same id. */
export async function addTogetherIdea(userId: string, text: string, id: string = randomUUID()): Promise<string> {
  requireCan(userId, "home", "write");
  await recordEvent({ userId, tool: "home", type: TOGETHER_ADDED_EVENT, refId: id, meta: { text: text.trim() } });
  return id;
}

export async function setTogetherDone(userId: string, id: string, done: boolean): Promise<void> {
  requireCan(userId, "home", "write");
  await recordEvent({ userId, tool: "home", type: TOGETHER_DONE_EVENT, refId: id, meta: { done } });
}

export async function removeTogetherIdea(userId: string, id: string): Promise<void> {
  requireCan(userId, "home", "write");
  await recordEvent({ userId, tool: "home", type: TOGETHER_REMOVED_EVENT, refId: id });
}
