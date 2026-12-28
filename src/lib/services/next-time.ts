// "Next time, start with…" lines per project (rules: src/lib/next-time.ts).
// Reads are cosmetic: empty on failure.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { NEXT_TIME_MAX, NEXT_TIME_SET_EVENT, nextTimeNotes, type NextTimeNote } from "@/lib/next-time";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import { listProjectPickerOptions } from "@/lib/services/projects";

export async function listNextTimeNotes(userId: string): Promise<Map<string, NextTimeNote>> {
  requireCan(userId, "projects", "read");
  try {
    return nextTimeNotes(await listEventsOfTypes(userId, [NEXT_TIME_SET_EVENT]));
  } catch (error) {
    console.error("[next-time] read failed", error);
    return new Map();
  }
}

/** Save the line for a project; empty text clears it. Returns the line it replaced, for Undo. */
export async function setNextTimeNote(userId: string, projectId: string, text: string): Promise<string> {
  requireCan(userId, "projects", "write");
  const [projects, notes] = await Promise.all([listProjectPickerOptions(userId), listNextTimeNotes(userId)]);
  if (!projects.some((project) => project.id === projectId)) throw new Error("Project not found.");
  await recordEvent({
    userId,
    tool: "projects",
    type: NEXT_TIME_SET_EVENT,
    refId: projectId,
    meta: { text: text.trim().slice(0, NEXT_TIME_MAX) },
  });
  return notes.get(projectId)?.text ?? "";
}
