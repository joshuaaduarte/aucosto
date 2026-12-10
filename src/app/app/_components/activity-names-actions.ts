"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import {
  declineActivityJoin,
  joinActivityNames,
  unjoinActivityName,
} from "@/lib/services/activity-names";

const name = z.string().trim().min(1).max(200);

function revalidateNames() {
  for (const path of ["/app", "/app/time", "/app/plan", "/app/calendar"]) revalidatePath(path);
}

/** "Same": both names share one history from now on. */
export async function joinActivityNamesAction(
  from: string,
  into: string,
): Promise<
  { ok: true; intoLabel: string; measured: number; needed: number } | { ok: false; error: string }
> {
  const parsed = z.object({ from: name, into: name }).safeParse({ from, into });
  if (!parsed.success) return { ok: false, error: "Those names don't look right." };
  return withViewer(async (userId) => {
    const result = await joinActivityNames(userId, parsed.data);
    revalidateNames();
    return {
      ok: true as const,
      intoLabel: result.intoLabel,
      measured: result.measured,
      needed: result.needed,
    };
  }, "Could not join those.");
}

/** Undo a join. */
export async function unjoinActivityNameAction(
  from: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = name.safeParse(from);
  if (!parsed.success) return { ok: false, error: "Nothing to undo." };
  return withViewer(async (userId) => {
    await unjoinActivityName(userId, parsed.data);
    revalidateNames();
    return { ok: true as const };
  }, "Could not undo that.");
}

/** "Not the same": never ask about this pair again. */
export async function declineActivityJoinAction(
  a: string,
  b: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = z.object({ a: name, b: name }).safeParse({ a, b });
  if (!parsed.success) return { ok: false, error: "Those names don't look right." };
  return withViewer(async (userId) => {
    await declineActivityJoin(userId, parsed.data.a, parsed.data.b);
    revalidateNames();
    return { ok: true as const };
  }, "Could not save that.");
}
