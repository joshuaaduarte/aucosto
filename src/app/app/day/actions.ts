"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  confirmStop,
  confirmSureStops,
  declineStopPlace,
  saveStopPlace,
  skipStop,
  undoStop,
  type RecapScope,
} from "@/lib/day-recap";
import { isStopId } from "@/lib/day-stops";
import { eraseStops } from "@/lib/services/stops";
import { requireViewerContext } from "@/lib/viewer-context";

type Result = { ok: true; label?: string; ids?: string[]; count?: number } | { ok: false; error: string };

const Id = z.string().refine(isStopId, "Unknown stop.");
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Name = z.string().trim().min(1, "Type what it was first.").max(60);

async function run(work: (scope: RecapScope) => Promise<Omit<Extract<Result, { ok: true }>, "ok"> | void>): Promise<Result> {
  try {
    const context = await requireViewerContext();
    if (context.role !== "owner") return { ok: false, error: "Your day is only for the owner." };
    const extra = await work({
      userId: context.effectiveUserId,
      financeUserId: context.financeVisible ? context.financeUserId : null,
    });
    for (const path of ["/app", "/app/day", "/app/time", "/app/calendar", "/app/places"]) revalidatePath(path);
    return { ok: true, ...(extra ?? {}) };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "That didn't work." };
    return { ok: false, error: error instanceof Error ? error.message : "That didn't work." };
  }
}

export async function confirmStopAction(id: string, name?: string): Promise<Result> {
  return run(async (scope) => {
    const result = await confirmStop(scope, Id.parse(id), name === undefined ? {} : { name: Name.parse(name) });
    return { label: result.label };
  });
}

export async function confirmSureStopsAction(day: string): Promise<Result> {
  return run(async (scope) => ({ ids: await confirmSureStops(scope, new Date(`${Day.parse(day)}T12:00:00`)) }));
}

export async function skipStopAction(id: string): Promise<Result> {
  return run((scope) => skipStop(scope.userId, Id.parse(id)));
}

export async function undoStopAction(id: string): Promise<Result> {
  return run((scope) => undoStop(scope.userId, Id.parse(id)));
}

export async function saveStopPlaceAction(name: string): Promise<Result> {
  return run((scope) => saveStopPlace(scope.userId, Name.parse(name)));
}

export async function declineStopPlaceAction(name: string): Promise<Result> {
  return run((scope) => declineStopPlace(scope.userId, Name.parse(name)));
}

export async function eraseStopsAction(): Promise<Result> {
  return run(async (scope) => ({ count: await eraseStops(scope.userId) }));
}
