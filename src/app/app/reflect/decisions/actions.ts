"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DECISION_MAX, DECISION_OUTCOMES } from "@/lib/decisions";
import { withViewer } from "@/lib/server-action";
import { checkDecision, logDecision, removeDecision } from "@/lib/services/decisions";

export type DecisionResult = { ok: true } | { ok: false; error: string };

const Id = z.string().min(1).max(64);
const Log = z.object({
  id: Id.optional(),
  decision: z.string().trim().min(1).max(DECISION_MAX),
  expect: z.string().trim().min(1).max(DECISION_MAX),
  sure: z.number().int().min(0).max(100),
  checkOn: z.iso.date(),
});
const Check = z.object({ id: Id, outcome: z.enum(DECISION_OUTCOMES).nullable() });

function save<T>(schema: z.ZodType<T>, input: unknown, problem: string, write: (userId: string, data: T) => Promise<unknown>) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return Promise.resolve<DecisionResult>({ ok: false, error: problem });
  return withViewer<DecisionResult>(async (userId) => {
    await write(userId, parsed.data);
    revalidatePath("/app");
    revalidatePath("/app/reflect");
    revalidatePath("/app/reflect/decisions");
    return { ok: true };
  }, "Could not save that.");
}

export async function logDecisionAction(input: unknown): Promise<DecisionResult> {
  return save(Log, input, "Fill in the decision, what you expect and a day to check.", (userId, { id, ...data }) => logDecision(userId, data, id));
}

export async function checkDecisionAction(input: unknown): Promise<DecisionResult> {
  return save(Check, input, "Unknown decision.", (userId, { id, outcome }) => checkDecision(userId, id, outcome));
}

export async function removeDecisionAction(id: unknown): Promise<DecisionResult> {
  return save(Id, id, "Unknown decision.", (userId, value) => removeDecision(userId, value));
}
