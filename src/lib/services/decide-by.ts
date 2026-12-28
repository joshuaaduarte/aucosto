// Decide-by dates on projects (event log only; rules in src/lib/decide-by.ts).

import "server-only";
import { requireCan } from "@/lib/auth/can";
import {
  DECIDE_BY_ANSWERED_EVENT,
  DECIDE_BY_EVENTS,
  DECIDE_BY_SET_EVENT,
  decideByFromEvents,
  type DecideBy,
  type DecideByAnswer,
} from "@/lib/decide-by";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import { listBoardProjects, updateProject } from "@/lib/services/projects";
import type { BoardStatus } from "@/lib/projects";

export async function listDecideBy(userId: string): Promise<Map<string, DecideBy>> {
  requireCan(userId, "projects", "read");
  try {
    return decideByFromEvents(await listEventsOfTypes(userId, DECIDE_BY_EVENTS));
  } catch (error) {
    console.error("[decide-by] read failed", error);
    return new Map();
  }
}

/** An empty `sign` clears it. */
export async function setDecideBy(userId: string, projectId: string, input: { sign: string; on: string | null }): Promise<void> {
  requireCan(userId, "projects", "write");
  if (!(await listBoardProjects(userId)).some((project) => project.id === projectId)) throw new Error("Project not found.");
  await recordEvent({ userId, tool: "projects", type: DECIDE_BY_SET_EVENT, refId: projectId, meta: { sign: input.sign.trim(), on: input.on } });
}

/** Answer the question; "park" also parks the project. Returns the status it had, for Undo. */
export async function answerDecideBy(userId: string, projectId: string, answer: DecideByAnswer): Promise<BoardStatus> {
  requireCan(userId, "projects", "write");
  const project = (await listBoardProjects(userId)).find((row) => row.id === projectId);
  if (!project) throw new Error("Project not found.");
  if (answer === "park") await updateProject(userId, projectId, { status: "paused" });
  await recordEvent({ userId, tool: "projects", type: DECIDE_BY_ANSWERED_EVENT, refId: projectId, meta: { answer } });
  return project.status as BoardStatus;
}

/** Takes the answer back; `parkedFrom` is the status to restore when it parked the project. */
export async function undoDecideBy(userId: string, projectId: string, parkedFrom: BoardStatus | null): Promise<void> {
  requireCan(userId, "projects", "write");
  if (parkedFrom) await updateProject(userId, projectId, { status: parkedFrom });
  await recordEvent({ userId, tool: "projects", type: DECIDE_BY_ANSWERED_EVENT, refId: projectId, meta: { answer: null } });
}
