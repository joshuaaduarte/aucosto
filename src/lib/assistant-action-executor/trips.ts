// Trips an agent can save, change or remove by name (rules in src/lib/trips.ts).

import { isNamedZone } from "@/lib/server-zone";
import { listTrips, removeTrip, saveTrip } from "@/lib/services/trips";
import { tripDatesProblem, tripRange } from "@/lib/trips";
import { SaveTripInput } from "./schemas";
import { err, err2, zodErr } from "./shared";
import type { ExecuteResult, PreviewResult } from "./types";

export async function previewSaveTrip(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SaveTripInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const input = parsed.data;
  const existing = (await listTrips(userId)).find((trip) => trip.name.toLowerCase() === input.name.toLowerCase());
  if (input.remove) {
    if (!existing) return err(`No trip called "${input.name}".`);
    return { ok: true, previewText: `Remove the trip ${existing.name}`, normalizedInput: { remove: true, id: existing.id }, warnings: [] };
  }
  const startOn = input.startOn ?? existing?.startOn ?? "";
  const endOn = input.endOn ?? existing?.endOn ?? "";
  const problem = tripDatesProblem(startOn, endOn);
  if (problem) return err(problem);
  if (input.zone && !isNamedZone(input.zone)) return err(`"${input.zone}" isn't a time zone name like America/Chicago.`);
  const budgetCents =
    input.budgetDollars === undefined ? (existing?.budgetCents ?? null) : input.budgetDollars ? Math.round(input.budgetDollars * 100) : null;
  return {
    ok: true,
    previewText: `${existing ? "Update" : "Save"} the trip ${existing?.name ?? input.name}, ${tripRange({ startOn, endOn })}`,
    normalizedInput: {
      id: existing?.id ?? null,
      name: existing?.name ?? input.name,
      startOn,
      endOn,
      zone: input.zone === undefined ? (existing?.zone ?? null) : input.zone,
      budgetCents,
      packingListId: existing?.packingListId ?? null,
    },
    warnings: [],
  };
}

export async function executeSaveTrip(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  try {
    if (n.remove === true) {
      await removeTrip(userId, String(n.id));
      return { ok: true, recordId: String(n.id), recordType: "Trip", summary: "Trip removed" };
    }
    const trip = await saveTrip(userId, {
      id: typeof n.id === "string" ? n.id : undefined,
      name: String(n.name),
      startOn: String(n.startOn),
      endOn: String(n.endOn),
      zone: typeof n.zone === "string" ? n.zone : null,
      budgetCents: typeof n.budgetCents === "number" ? n.budgetCents : null,
      packingListId: typeof n.packingListId === "string" ? n.packingListId : null,
    });
    return { ok: true, recordId: trip.id, recordType: "Trip", summary: `Saved ${trip.name}, ${tripRange(trip)}` };
  } catch (error) {
    return err2(error instanceof Error ? error.message : "Couldn't save that trip.");
  }
}
