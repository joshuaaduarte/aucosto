// Trips (event log only; rules in src/lib/trips.ts). Reads soften other
// screens, so they return nothing on failure instead of throwing.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import { localDayKey } from "@/lib/plan-baseline";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import {
  TRIP_REMOVED_EVENT,
  TRIP_SAVED_EVENT,
  tripDatesProblem,
  tripDays,
  tripOn,
  tripsFromEvents,
  type Trip,
} from "@/lib/trips";

export async function listTrips(userId: string): Promise<Trip[]> {
  requireCan(userId, "trip", "read");
  try {
    return tripsFromEvents(await listEventsOfTypes(userId, [TRIP_SAVED_EVENT, TRIP_REMOVED_EVENT]));
  } catch (error) {
    console.error("[trips] listTrips failed", error);
    return [];
  }
}

/** Is this person on a trip on `day`? */
export async function isAway(userId: string, day: Date): Promise<boolean> {
  return tripOn(await listTrips(userId), localDayKey(day)) !== null;
}

/** Every day spent on a trip. */
export async function listTripDays(userId: string): Promise<string[]> {
  return (await listTrips(userId)).flatMap(tripDays);
}

/** Make a trip, or replace the one with this id. */
export async function saveTrip(userId: string, input: Omit<Trip, "id"> & { id?: string }): Promise<Trip> {
  requireCan(userId, "trip", "write");
  const name = input.name.trim().slice(0, 34);
  if (!name) throw new Error("Name the trip.");
  const problem = tripDatesProblem(input.startOn, input.endOn);
  if (problem) throw new Error(problem);
  const { id = randomUUID(), ...rest } = input;
  const trip = { ...rest, name };
  await recordEvent({ userId, tool: "trip", type: TRIP_SAVED_EVENT, refId: id, meta: trip });
  return { id, ...trip };
}

export async function removeTrip(userId: string, id: string): Promise<void> {
  requireCan(userId, "trip", "write");
  await recordEvent({ userId, tool: "trip", type: TRIP_REMOVED_EVENT, refId: id });
}
