"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import { MAX_ROWS } from "@/lib/quiet-day";
import { dismissQuietDay, fillQuietDay, undoQuietDay } from "@/lib/services/quiet-day";

const Rows = z
  .array(
    z.object({
      title: z.string().trim().min(1).max(80),
      startsAtIso: z.string().datetime(),
      endsAtIso: z.string().datetime(),
    }),
  )
  .min(1)
  .max(MAX_ROWS);

function revalidate() {
  revalidatePath("/app");
  revalidatePath("/app/time");
}

/** "Log these": the ticked rows become finished time entries. */
export async function fillQuietDayAction(
  rows: Array<{ title: string; startsAtIso: string; endsAtIso: string }>,
): Promise<{ ok: true; created: number; skipped: number; minutes: number } | { ok: false; error: string }> {
  const parsed = Rows.safeParse(rows);
  if (!parsed.success) return { ok: false, error: "Pick at least one row to log." };
  return withViewer(async (userId) => {
    const result = await fillQuietDay(
      userId,
      parsed.data.map((row) => ({
        title: row.title,
        startsAt: new Date(row.startsAtIso),
        endsAt: new Date(row.endsAtIso),
      })),
    );
    revalidate();
    return { ok: true as const, created: result.created, skipped: result.skipped, minutes: result.minutes };
  }, "Could not log those.");
}

/** Undo today's fill. */
export async function undoQuietDayAction(): Promise<{ ok: true; removed: number } | { ok: false; error: string }> {
  return withViewer(async (userId) => {
    const result = await undoQuietDay(userId);
    revalidate();
    return { ok: true as const, removed: result.removed };
  }, "Could not take them back.");
}

/** "Not today": hide the card until tomorrow. */
export async function dismissQuietDayAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  return withViewer(async (userId) => {
    await dismissQuietDay(userId);
    revalidate();
    return { ok: true as const };
  }, "Could not hide that.");
}
