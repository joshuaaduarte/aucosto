"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import { logTalk, removeTalk, setTalkGoal } from "@/lib/services/project-talks";

type Result = { ok: true } | { ok: false; error: string };

const Id = z.string().min(1).max(64);
const Goal = z.object({ projectId: Id, perWeek: z.number().int().min(0).max(10) });
const Log = z.object({ projectId: Id, who: z.string().trim().min(1).max(80), learned: z.string().max(300) });
const Remove = z.object({ projectId: Id, talkId: Id });

function save<T extends { projectId: string }>(
  schema: z.ZodType<T>,
  input: unknown,
  write: (userId: string, data: T) => Promise<unknown>,
): Promise<Result> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return Promise.resolve({ ok: false, error: "That didn't look right." });
  return withViewer<Result>(async (userId) => {
    await write(userId, parsed.data);
    revalidatePath("/app");
    revalidatePath(`/app/projects/${parsed.data.projectId}`);
    return { ok: true };
  }, "Could not save that.");
}

export async function setTalkGoalAction(input: unknown): Promise<Result> {
  return save(Goal, input, (userId, { projectId, perWeek }) => setTalkGoal(userId, projectId, perWeek));
}

export async function logTalkAction(input: unknown): Promise<Result> {
  return save(Log, input, (userId, { projectId, who, learned }) => logTalk(userId, projectId, { who, learned }));
}

export async function removeTalkAction(input: unknown): Promise<Result> {
  return save(Remove, input, (userId, { projectId, talkId }) => removeTalk(userId, projectId, talkId));
}
