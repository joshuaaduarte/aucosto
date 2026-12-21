// Outside conversations per project (event log only; rules in
// src/lib/project-talks.ts). Reads return nothing on failure.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import {
  TALK_EVENTS,
  TALK_GOAL_EVENT,
  TALK_GOAL_MAX,
  TALK_LOGGED_EVENT,
  TALK_REMOVED_EVENT,
  talksFromEvents,
  type ProjectTalks,
} from "@/lib/project-talks";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import { listProjectPickerOptions } from "@/lib/services/projects";

export async function listProjectTalks(userId: string, now: Date): Promise<Map<string, ProjectTalks>> {
  requireCan(userId, "projects", "read");
  try {
    return talksFromEvents(await listEventsOfTypes(userId, TALK_EVENTS), now);
  } catch (error) {
    console.error("[project-talks] listProjectTalks failed", error);
    return new Map();
  }
}

async function assertProject(userId: string, projectId: string): Promise<void> {
  const projects = await listProjectPickerOptions(userId);
  if (!projects.some((project) => project.id === projectId)) throw new Error("Project not found.");
}

/** How many outside conversations a week this project wants. 0 stops counting. */
export async function setTalkGoal(userId: string, projectId: string, perWeek: number): Promise<void> {
  requireCan(userId, "projects", "write");
  await assertProject(userId, projectId);
  await recordEvent({
    userId,
    tool: "projects",
    type: TALK_GOAL_EVENT,
    refId: projectId,
    meta: { perWeek: Math.min(TALK_GOAL_MAX, Math.max(0, Math.round(perWeek))) },
  });
}

export async function logTalk(
  userId: string,
  projectId: string,
  input: { who: string; learned?: string | null },
): Promise<string> {
  requireCan(userId, "projects", "write");
  const who = input.who.trim().slice(0, 80);
  if (!who) throw new Error("Who did you talk to?");
  await assertProject(userId, projectId);
  const talkId = randomUUID();
  const learned = input.learned?.trim().slice(0, 300);
  await recordEvent({
    userId,
    tool: "projects",
    type: TALK_LOGGED_EVENT,
    refId: projectId,
    meta: { talkId, who, ...(learned ? { learned } : {}) },
  });
  return talkId;
}

export async function removeTalk(userId: string, projectId: string, talkId: string): Promise<void> {
  requireCan(userId, "projects", "write");
  await recordEvent({ userId, tool: "projects", type: TALK_REMOVED_EVENT, refId: projectId, meta: { talkId } });
}
