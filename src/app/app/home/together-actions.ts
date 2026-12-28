"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withHomeUser } from "@/lib/server-action";
import { addTogetherIdea, removeTogetherIdea, setTogetherDone } from "@/lib/services/together";
import { TOGETHER_MAX } from "@/lib/together";

export type TogetherResult = { ok: true } | { ok: false; error: string };
export type TogetherDone = { ok: true; id: string } | { ok: false; error: string };

const Id = z.string().min(1).max(64);
const Add = z.object({ id: Id.optional(), text: z.string().trim().min(1).max(TOGETHER_MAX) });
const Did = z.object({ id: Id.nullable(), text: z.string().trim().min(1).max(TOGETHER_MAX) });

export async function addTogetherAction(input: unknown): Promise<TogetherResult> {
  const parsed = Add.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write what you want to try." };
  return withHomeUser<TogetherResult>(async ({ userId }) => {
    await addTogetherIdea(userId, parsed.data.text, parsed.data.id);
    revalidatePath("/app/home");
    return { ok: true };
  }, "Could not add that.");
}

/** Tick one off. A suggestion (no id) goes on the list first, so it isn't suggested again. */
export async function didTogetherAction(input: unknown): Promise<TogetherDone> {
  const parsed = Did.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown idea." };
  return withHomeUser<TogetherDone>(async ({ userId }) => {
    const id = parsed.data.id ?? (await addTogetherIdea(userId, parsed.data.text));
    await setTogetherDone(userId, id, true);
    revalidatePath("/app/home");
    return { ok: true, id };
  }, "Could not save that.");
}

/** Undo "We did it": a suggestion leaves the list again, your own idea reopens. */
export async function undoTogetherAction(input: unknown): Promise<TogetherResult> {
  const parsed = z.object({ id: Id, suggested: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown idea." };
  return withHomeUser<TogetherResult>(async ({ userId }) => {
    if (parsed.data.suggested) await removeTogetherIdea(userId, parsed.data.id);
    else await setTogetherDone(userId, parsed.data.id, false);
    revalidatePath("/app/home");
    return { ok: true };
  }, "Could not undo that.");
}

export async function removeTogetherAction(id: unknown): Promise<TogetherResult> {
  const parsed = Id.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Unknown idea." };
  return withHomeUser<TogetherResult>(async ({ userId }) => {
    await removeTogetherIdea(userId, parsed.data);
    revalidatePath("/app/home");
    return { ok: true };
  }, "Could not remove that.");
}
