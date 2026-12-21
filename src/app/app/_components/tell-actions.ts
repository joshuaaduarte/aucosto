"use server";

// "Tell Aucosto" in the "+" sheet: read a plain-words note into rows (nothing
// written yet), then save the rows the owner kept. Saving runs each row
// through the same gate, audit and Undo as agent actions, under the actor
// "Tell Aucosto", so the rows show in Today's "Added for you today" card.
// Owner only: a household partner never gets here.

import { revalidatePath } from "next/cache";
import { executeGatedAction } from "@/lib/assistant-execute";
import { listHabits } from "@/lib/services/habits";
import { isHomeReady, listHomeLists } from "@/lib/services/home";
import { getRunningEntry, listEntriesBetween } from "@/lib/services/time";
import { isTellRow, toTellRows, type TellContext, type TellRow } from "@/lib/tell-aucosto";
import { readTellNote, tellAucostoEnabled } from "@/lib/tell-aucosto-model";
import { getViewerContext } from "@/lib/viewer-context";

export type TellReadResult = { ok: true; rows: TellRow[]; skipped: string[]; unclear: string | null } | { ok: false; error: string };

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function localDay(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function localTime(d: Date) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function ownerContext() {
  const context = await getViewerContext();
  if (!context || context.role === "partner") return null;
  return context;
}

export async function readTellAction(text: string): Promise<TellReadResult> {
  const context = await ownerContext();
  if (!context) return { ok: false, error: "Not signed in." };
  if (!tellAucostoEnabled()) return { ok: false, error: "Tell Aucosto isn't switched on yet." };
  const note = text.trim().slice(0, 2000);
  if (note.length < 3) return { ok: false, error: "Say a little more." };

  const userId = context.effectiveUserId;
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const [habits, lists, entries, running] = await Promise.all([
    listHabits(userId)
      .then((rows) => rows.filter((h) => !h.archivedAt).map((h) => h.title))
      .catch(() => [] as string[]),
    isHomeReady(context.homeUserId)
      .then((ready) => (ready ? listHomeLists(context.homeUserId) : []))
      .then((rows) => rows.map((list) => list.name))
      .catch(() => [] as string[]),
    listEntriesBetween(userId, { from: dayStart, to: now }).catch(() => []),
    getRunningEntry(userId).catch(() => null),
  ]);

  const ctx: TellContext = {
    today: localDay(now),
    nowTime: localTime(now),
    weekday: now.toLocaleDateString("en-US", { weekday: "long" }),
    habits,
    lists,
    loggedToday: entries
      .filter((e) => e.endedAt)
      .slice(-30)
      .map((e) => ({ title: e.label ?? "Time", start: localTime(new Date(e.startedAt)), end: e.endedAt ? localTime(new Date(e.endedAt)) : null })),
    runningTimer: running ? (running.label ?? "a timer") : null,
    finance: context.financeVisible,
  };

  const result = await readTellNote(note, ctx);
  if (!result.ok) return result;
  const { rows, skipped } = toTellRows(result.reply, ctx);
  return { ok: true, rows, skipped, unclear: result.reply.unclear };
}

export type TellSaveResult = { ok: true; saved: number; failed: string[] } | { ok: false; error: string };

export async function saveTellAction(rows: unknown, note: string): Promise<TellSaveResult> {
  const context = await ownerContext();
  if (!context) return { ok: false, error: "Not signed in." };
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: "Nothing to add." };
  const kept = rows.filter(isTellRow).slice(0, 20);
  if (kept.length === 0) return { ok: false, error: "Nothing to add." };

  const failed: string[] = [];
  let saved = 0;
  // One at a time, in order: a time entry and the habit it ticks shouldn't race.
  for (const row of kept) {
    if (row.action === "suggest_purchase" && !context.financeVisible) continue;
    const outcome = await executeGatedAction(context.effectiveUserId, {
      action: row.action,
      input: row.input,
      confirmed: true, // the person tapped Add on the card
      source: { actor: "Tell Aucosto", via: "app", note: note.slice(0, 500) },
      defaultActor: "Tell Aucosto",
    });
    if (outcome.ok) saved += 1;
    else failed.push(outcome.error);
  }

  revalidatePath("/app");
  revalidatePath("/app/time");
  revalidatePath("/app/do");
  revalidatePath("/app/habits");
  return { ok: true, saved, failed };
}
