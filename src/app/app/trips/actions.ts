"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAsActor } from "@/lib/actor";
import { withViewer } from "@/lib/server-action";
import { createHomeList } from "@/lib/services/home";
import { listTrips, removeTrip, saveTrip } from "@/lib/services/trips";
import { isNamedZone } from "@/lib/server-zone";
import { packingListName, tripDatesProblem } from "@/lib/trips";
import { requireViewerContext } from "@/lib/viewer-context";

export type TripState = { ok: true } | { ok: false; error: string } | undefined;

const Input = z.object({
  id: z.string().max(80).optional(),
  name: z.string().trim().min(1, "Name the trip.").max(34),
  startOn: z.string(),
  endOn: z.string(),
  zone: z.string().max(64),
  budget: z.string().max(20),
});

function revalidateTrips() {
  for (const path of ["/app", "/app/trips", "/app/home", "/app/habits", "/app/plan"]) revalidatePath(path);
}

export async function saveTripAction(_prev: TripState, form: FormData): Promise<TripState> {
  const parsed = Input.safeParse({
    id: form.get("id") || undefined,
    name: form.get("name") ?? "",
    startOn: form.get("startOn") ?? "",
    endOn: form.get("endOn") ?? "",
    zone: form.get("zone") ?? "",
    budget: form.get("budget") ?? "",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the trip." };
  const { id, name, startOn, endOn, zone, budget } = parsed.data;
  const problem = tripDatesProblem(startOn, endOn);
  if (problem) return { ok: false, error: problem };
  const amount = budget.replace(/[$,\s]/g, "");
  if (amount && !/^\d{1,7}(\.\d{1,2})?$/.test(amount)) return { ok: false, error: "The budget should be a number, like 1500." };

  return withViewer<TripState>(async (userId) => {
    const existing = id ? (await listTrips(userId)).find((trip) => trip.id === id) : undefined;
    if (id && !existing) return { ok: false, error: "That trip is gone." };
    await saveTrip(userId, {
      id: existing?.id,
      name,
      startOn,
      endOn,
      zone: isNamedZone(zone) ? zone : null,
      budgetCents: amount ? Math.round(Number(amount) * 100) : null,
      packingListId: existing?.packingListId ?? (await makePackingList(name)),
    });
    revalidateTrips();
    return { ok: true };
  }, "Could not save the trip.");
}

/** The packing list is a Home list, so a partner can add to it too. */
async function makePackingList(tripName: string): Promise<string> {
  const context = await requireViewerContext();
  const list = await runAsActor(context.ownerUserId, () =>
    createHomeList(context.homeUserId, { name: packingListName(tripName), emoji: "🧳" }),
  );
  return list.id;
}

export async function startPackingAction(tripId: string): Promise<TripState> {
  return withViewer<TripState>(async (userId) => {
    const trip = (await listTrips(userId)).find((t) => t.id === tripId);
    if (!trip) return { ok: false, error: "That trip is gone." };
    await saveTrip(userId, { ...trip, packingListId: await makePackingList(trip.name) });
    revalidateTrips();
    return { ok: true };
  }, "Could not start the list.");
}

export async function removeTripAction(tripId: string): Promise<TripState> {
  return withViewer<TripState>(async (userId) => {
    await removeTrip(userId, tripId);
    revalidateTrips();
    return { ok: true };
  }, "Could not remove the trip.");
}
