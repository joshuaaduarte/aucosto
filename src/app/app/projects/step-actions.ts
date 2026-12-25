"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  bookNextStep,
  completeNextStep,
  reopenStep,
  setNextStep,
  startNextStep,
  unbookStep,
  type BookedStep,
  type DoneStep,
} from "@/lib/services/project-steps";
import { resolveActiveUserId } from "@/lib/viewer-context";

export type StepResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string };

const ProjectId = z.string().min(1).max(64);
const Title = z.string().trim().min(1, "Write the next step.").max(200, "Keep it to one short line.");
const Done = z.object({ kind: z.enum(["do", "project"]), id: z.string().min(1).max(64), title: z.string().min(1).max(500) });
const Booked = z.object({ blockId: z.string().min(1).max(200), taskId: z.string().min(1).max(64).nullable() });

async function run<T>(
  projectId: unknown,
  paths: string[],
  work: (userId: string, projectId: string) => Promise<T>,
): Promise<StepResult<T>> {
  try {
    const id = ProjectId.parse(projectId);
    const value = await work(await resolveActiveUserId(), id);
    for (const path of ["/app", "/app/projects", `/app/projects/${id}`, "/app/do", ...paths]) revalidatePath(path);
    return { ok: true, value };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Check that and try again." };
    console.error("[projects] next step action failed", error);
    return { ok: false, error: error instanceof Error ? error.message : "That didn't work. Try again." };
  }
}

export async function setStepAction(projectId: string, title: string): Promise<StepResult<string>> {
  return run(projectId, [], (userId, id) => setNextStep(userId, id, Title.parse(title)));
}

export async function completeStepAction(projectId: string, expected: string): Promise<StepResult<DoneStep>> {
  return run(projectId, [], (userId, id) => completeNextStep(userId, id, z.string().parse(expected)));
}

export async function reopenStepAction(projectId: string, step: DoneStep): Promise<StepResult<void>> {
  return run(projectId, [], (userId, id) => reopenStep(userId, id, Done.parse(step)));
}

export async function startStepAction(projectId: string): Promise<StepResult<void>> {
  return run(projectId, ["/app/time"], startNextStep);
}

export async function bookStepAction(projectId: string, startsAtIso: string): Promise<StepResult<BookedStep>> {
  return run(projectId, ["/app/calendar"], (userId, id) =>
    bookNextStep(userId, id, new Date(z.string().datetime().parse(startsAtIso))),
  );
}

export async function unbookStepAction(projectId: string, booked: BookedStep): Promise<StepResult<void>> {
  return run(projectId, ["/app/calendar"], (userId) => unbookStep(userId, Booked.parse(booked)));
}
