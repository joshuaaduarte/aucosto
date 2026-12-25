import "server-only";
import { requireCan } from "@/lib/auth/can";
import type { NextStep } from "@/lib/projects";
import { STEP_MINUTES } from "@/lib/project-steps";
import { createCalendarItem, deleteCalendarItem } from "@/lib/services/calendar";
import { createDoItem, startTimerForDoItem, updateDoItem } from "@/lib/services/do";
import { listDoTasksForProject } from "@/lib/services/do/reads";
import { updateProjectPlan } from "@/lib/services/project-planning";
import { listBoardProjects, updateProjectTask, type BoardProjectCard } from "@/lib/services/projects";
import { startEntry } from "@/lib/services/time";

// A project's next step as something you can do: set it, tick it off, start
// it, put it on the calendar. A step with only words behind it becomes a Do
// List task in Next the first time it's used, so it shows up everywhere tasks
// do and finishing it is recorded.

async function findProject(userId: string, projectId: string): Promise<BoardProjectCard> {
  const project = (await listBoardProjects(userId)).find((row) => row.id === projectId);
  if (!project) throw new Error("Project not found.");
  return project;
}

/**
 * Make `title` the next step. An open task of the project with that name is
 * reused (and lifted to Next if it sat lower); otherwise a new one is added.
 */
export async function setNextStep(userId: string, projectId: string, title: string): Promise<string> {
  requireCan(userId, "projects", "write");
  const clean = title.trim();
  if (!clean) throw new Error("Write the next step.");
  await findProject(userId, projectId);
  const key = clean.toLowerCase();
  const existing = (await listDoTasksForProject(userId, projectId)).find(
    (task) => task.status !== "done" && task.title.trim().toLowerCase() === key,
  );
  let id: string;
  if (existing) {
    id = existing.id;
    const low = existing.lane !== "today" && existing.lane !== "next";
    if (low || existing.status === "waiting") {
      await updateDoItem(userId, id, {
        ...(low ? { lane: "next" as const } : {}),
        ...(existing.status === "waiting" ? { status: "ready" as const } : {}),
      });
    }
  } else {
    id = (await createDoItem(userId, { title: clean, lane: "next", projectId })).id;
  }
  await updateProjectPlan(userId, projectId, { nextAction: existing?.title ?? clean });
  return id;
}

/** The current step, with a real task behind it. */
async function currentStep(userId: string, projectId: string): Promise<NextStep & { id: string }> {
  const { nextStep } = await findProject(userId, projectId);
  if (!nextStep) throw new Error("This project has no next step yet.");
  if (nextStep.id) return { ...nextStep, id: nextStep.id };
  return { title: nextStep.title, kind: "do", id: await setNextStep(userId, projectId, nextStep.title) };
}

export type DoneStep = { kind: "do" | "project"; id: string; title: string };

/** Tick the step off. `expected` guards against a page that is out of date. */
export async function completeNextStep(userId: string, projectId: string, expected: string): Promise<DoneStep> {
  requireCan(userId, "projects", "write");
  const step = await currentStep(userId, projectId);
  if (step.title !== expected) throw new Error("The next step changed. Reload and try again.");
  if (step.kind === "project") await updateProjectTask(userId, step.id, { done: true });
  else await updateDoItem(userId, step.id, { status: "done" });
  return { kind: step.kind === "project" ? "project" : "do", id: step.id, title: step.title };
}

/** Undo a tick: the task opens again and is the next step once more. */
export async function reopenStep(userId: string, projectId: string, step: DoneStep): Promise<void> {
  requireCan(userId, "projects", "write");
  if (step.kind === "project") {
    await updateProjectTask(userId, step.id, { done: false });
  } else if (!(await updateDoItem(userId, step.id, { status: "ready" }))) {
    throw new Error("That task is gone.");
  }
  await updateProjectPlan(userId, projectId, { nextAction: step.title });
}

/** Start a timer on the step; its time counts toward the project. */
export async function startNextStep(userId: string, projectId: string): Promise<void> {
  requireCan(userId, "projects", "write");
  const step = await currentStep(userId, projectId);
  if (step.kind === "project") await startEntry(userId, { label: step.title, projectId });
  else if (!(await startTimerForDoItem(userId, step.id))) throw new Error("That task is already done.");
}

export type BookedStep = { blockId: string; taskId: string | null };

/** Put half an hour for the step on the calendar. */
export async function bookNextStep(userId: string, projectId: string, startsAt: Date): Promise<BookedStep> {
  requireCan(userId, "projects", "write");
  const step = await currentStep(userId, projectId);
  const onList = step.kind !== "project";
  const block = await createCalendarItem(userId, {
    title: step.title,
    startsAt,
    endsAt: new Date(startsAt.getTime() + STEP_MINUTES * 60_000),
    kind: "block",
    sourceTool: onList ? "do" : "project",
    sourceRefId: onList ? step.id : projectId,
  });
  if (onList) await updateDoItem(userId, step.id, { status: "scheduled" });
  return { blockId: block.id, taskId: onList ? step.id : null };
}

export async function unbookStep(userId: string, booked: BookedStep): Promise<void> {
  requireCan(userId, "projects", "write");
  await deleteCalendarItem(userId, booked.blockId);
  if (booked.taskId) await updateDoItem(userId, booked.taskId, { status: "ready" });
}
