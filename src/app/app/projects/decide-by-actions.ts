"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DECIDE_BY_ANSWERS, DECIDE_BY_MAX } from "@/lib/decide-by";
import { BOARD_STATUSES, type BoardStatus } from "@/lib/projects";
import { withViewer } from "@/lib/server-action";
import { answerDecideBy, setDecideBy, undoDecideBy } from "@/lib/services/decide-by";

type Result = { ok: true } | { ok: false; error: string };
type Answered = { ok: true; parkedFrom: BoardStatus | null } | { ok: false; error: string };

const Id = z.string().min(1).max(64);
const SetInput = z
  .object({ projectId: Id, sign: z.string().trim().max(DECIDE_BY_MAX), on: z.iso.date().nullable() })
  .refine((data) => !data.sign || data.on, "Pick the day too.");
const Answer = z.object({ projectId: Id, answer: z.enum(DECIDE_BY_ANSWERS) });
const Undo = z.object({ projectId: Id, parkedFrom: z.enum(BOARD_STATUSES).nullable() });

function refresh(projectId: string) {
  revalidatePath("/app");
  revalidatePath("/app/projects");
  revalidatePath(`/app/projects/${projectId}`);
}

export async function setDecideByAction(input: unknown): Promise<Result> {
  const parsed = SetInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write the sign and pick a day." };
  return withViewer<Result>(async (userId) => {
    await setDecideBy(userId, parsed.data.projectId, parsed.data);
    refresh(parsed.data.projectId);
    return { ok: true };
  }, "Could not save that.");
}

export async function answerDecideByAction(input: unknown): Promise<Answered> {
  const parsed = Answer.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown answer." };
  const { projectId, answer } = parsed.data;
  return withViewer<Answered>(async (userId) => {
    const status = await answerDecideBy(userId, projectId, answer);
    refresh(projectId);
    return { ok: true, parkedFrom: answer === "park" ? status : null };
  }, "Could not save that.");
}

export async function undoDecideByAction(input: unknown): Promise<Result> {
  const parsed = Undo.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Could not undo that." };
  return withViewer<Result>(async (userId) => {
    await undoDecideBy(userId, parsed.data.projectId, parsed.data.parkedFrom);
    refresh(parsed.data.projectId);
    return { ok: true };
  }, "Could not undo that.");
}
