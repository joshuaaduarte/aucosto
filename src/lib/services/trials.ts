// Two-week trials (event log only; rules in src/lib/trials.ts). Reads return
// nothing on failure.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import { listProjectPickerOptions } from "@/lib/services/projects";
import {
  TRIAL_CLOSED_EVENT,
  TRIAL_EVENTS,
  TRIAL_IDEA_MAX,
  TRIAL_REOPENED_EVENT,
  TRIAL_STARTED_EVENT,
  openTrial,
  trialsFromEvents,
  type Trial,
  type TrialDecision,
  type TrialMeasure,
} from "@/lib/trials";

export async function listTrials(userId: string): Promise<Trial[]> {
  requireCan(userId, "trial", "read");
  try {
    return trialsFromEvents(await listEventsOfTypes(userId, TRIAL_EVENTS));
  } catch (error) {
    console.error("[trials] read failed", error);
    return [];
  }
}

export async function startTrial(
  userId: string,
  input: { idea: string; measure: TrialMeasure; projectId?: string | null; startOn: string },
): Promise<string> {
  requireCan(userId, "trial", "write");
  const idea = input.idea.trim().slice(0, TRIAL_IDEA_MAX);
  if (!idea) throw new Error("What do you want to try?");
  const [trials, projects] = await Promise.all([listTrials(userId), listProjectPickerOptions(userId)]);
  if (openTrial(trials)) throw new Error("Finish the one you're trying first.");
  const project = input.measure === "project" ? projects.find((row) => row.id === input.projectId) : undefined;
  const id = randomUUID();
  await recordEvent({
    userId,
    tool: "trial",
    type: TRIAL_STARTED_EVENT,
    refId: id,
    meta: {
      idea,
      measure: input.measure,
      startOn: input.startOn,
      ...(project ? { projectId: project.id, projectName: project.name } : {}),
    },
  });
  return id;
}

export async function closeTrial(userId: string, id: string, decision: TrialDecision, line: string | null): Promise<void> {
  requireCan(userId, "trial", "write");
  if (!(await listTrials(userId)).some((trial) => trial.id === id)) throw new Error("That trial is gone.");
  await recordEvent({ userId, tool: "trial", type: TRIAL_CLOSED_EVENT, refId: id, meta: { decision, line } });
}

/** Undo a decision, unless another trial has started since. */
export async function reopenTrial(userId: string, id: string): Promise<void> {
  requireCan(userId, "trial", "write");
  if (openTrial(await listTrials(userId))) throw new Error("Another trial has started since.");
  await recordEvent({ userId, tool: "trial", type: TRIAL_REOPENED_EVENT, refId: id });
}
