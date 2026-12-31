// Project timelines (event log only; rules in src/lib/project-timeline.ts).

import "server-only";
import { requireCan } from "@/lib/auth/can";
import {
  TIMELINE_SET_EVENT,
  cleanStages,
  stagesProblem,
  timelinesFromEvents,
  type TimelineStage,
} from "@/lib/project-timeline";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import { listProjectPickerOptions } from "@/lib/services/projects";

export async function listProjectTimelines(userId: string): Promise<Map<string, TimelineStage[]>> {
  requireCan(userId, "projects", "read");
  try {
    return timelinesFromEvents(await listEventsOfTypes(userId, [TIMELINE_SET_EVENT]));
  } catch (error) {
    console.error("[project-timeline] read failed", error);
    return new Map();
  }
}

/** Replaces the project's stages; an empty list clears them. */
export async function setProjectTimeline(userId: string, projectId: string, stages: TimelineStage[]): Promise<void> {
  requireCan(userId, "projects", "write");
  const problem = stagesProblem(stages);
  if (problem) throw new Error(problem);
  const projects = await listProjectPickerOptions(userId);
  if (!projects.some((project) => project.id === projectId)) throw new Error("Project not found.");
  await recordEvent({
    userId,
    tool: "projects",
    type: TIMELINE_SET_EVENT,
    refId: projectId,
    meta: { stages: cleanStages(stages) },
  });
}
