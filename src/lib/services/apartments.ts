// Apartment finder store. Event log only (shapes and folding in
// src/lib/apartments.ts), so it needs no table. userId is the Home scope: the
// household's shared data user, so both people see one list.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import {
  APARTMENT_RATED_EVENT,
  APARTMENT_SAVED_EVENT,
  MOVE_SET_EVENT,
  foldApartments,
  type Apartment,
  type ApartmentInput,
  type MovePlan,
  type Rating,
} from "@/lib/apartments";

export async function loadApartments(userId: string): Promise<{ apartments: Apartment[]; plan: MovePlan }> {
  requireCan(userId, "home", "read");
  return foldApartments(
    await listEventsOfTypes(userId, [APARTMENT_SAVED_EVENT, APARTMENT_RATED_EVENT, MOVE_SET_EVENT]),
  );
}

async function requireApartment(userId: string, id: string): Promise<Apartment> {
  const { apartments } = await loadApartments(userId);
  const apartment = apartments.find((a) => a.id === id);
  if (!apartment) throw new Error("That place isn't on the list any more.");
  return apartment;
}

export async function saveApartment(userId: string, input: ApartmentInput, id?: string): Promise<string> {
  requireCan(userId, "home", "write");
  if (id) await requireApartment(userId, id);
  const refId = id ?? randomUUID();
  await recordEvent({ userId, tool: "home", type: APARTMENT_SAVED_EVENT, refId, meta: input });
  return refId;
}

export async function removeApartment(userId: string, id: string): Promise<void> {
  requireCan(userId, "home", "write");
  const { name } = await requireApartment(userId, id);
  await recordEvent({ userId, tool: "home", type: APARTMENT_SAVED_EVENT, refId: id, meta: { name, removed: true } });
}

export async function rateApartment(
  userId: string,
  raterId: string,
  id: string,
  rating: Rating | null,
): Promise<void> {
  requireCan(userId, "home", "write");
  await requireApartment(userId, id);
  await recordEvent({ userId, tool: "home", type: APARTMENT_RATED_EVENT, refId: id, meta: { raterId, rating } });
}

export async function saveMovePlan(userId: string, plan: MovePlan): Promise<void> {
  requireCan(userId, "home", "write");
  await recordEvent({ userId, tool: "home", type: MOVE_SET_EVENT, meta: plan });
}
