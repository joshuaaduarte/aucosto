// Saved places (the circles the iPhone watches), stored as events only:
// rules in src/lib/places-sync.ts. Read by the Places map and returned to the
// phone on every sync. Coordinates stay in this tool; the assistant snapshot
// never reads them.

import "server-only";
import { memoPerRequest } from "@/lib/request-memo";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import {
  MAX_SAVED_PLACES,
  PLACE_REMOVED,
  PLACE_SAVED,
  foldPlaceEvents,
  idForName,
  reconcilePhonePlaces,
  savedPlaces,
  type PhonePlace,
  type PhoneRemoval,
  type PlaceState,
  type SavedPlaceRecord,
  watchedPlaces,
} from "@/lib/places-sync";
import { DEFAULT_RADIUS_M, clampRadius, isValidPoint } from "@/lib/places-map";

async function readState(userId: string): Promise<Map<string, PlaceState>> {
  const rows = await listEventsOfTypes(userId, [PLACE_SAVED, PLACE_REMOVED]);
  return foldPlaceEvents(rows.map((row) => ({ type: row.type, refId: row.refId, meta: row.meta, at: row.at })));
}

function metaOf(place: SavedPlaceRecord) {
  return {
    name: place.name,
    latitude: place.latitude,
    longitude: place.longitude,
    radius: place.radius,
    ...(place.startsLabel ? { startsLabel: place.startsLabel } : {}),
    ...(place.startsCategory ? { startsCategory: place.startsCategory } : {}),
    ...(place.address ? { address: place.address } : {}),
    ...(place.notes ? { notes: place.notes } : {}),
    ...(place.watch ? {} : { watch: false }),
  };
}

async function listSavedPlacesUncached(userId: string): Promise<SavedPlaceRecord[]> {
  requireCan(userId, "location", "read");
  try {
    return savedPlaces(await readState(userId));
  } catch (error) {
    console.error("[places] read failed", error);
    return [];
  }
}

export const listSavedPlaces = memoPerRequest("listSavedPlaces", listSavedPlacesUncached);

/**
 * What to save. Left-out fields (undefined) keep what an existing place
 * already has; null or "" clears them. A new place needs a spot.
 */
export type SavePlaceInput = {
  id?: string | null;
  name: string;
  latitude?: number;
  longitude?: number;
  radius?: number;
  startsLabel?: string | null;
  startsCategory?: string | null;
  address?: string | null;
  notes?: string | null;
  watch?: boolean;
};

/** Saves (or moves) a place. A place with the same name is replaced. */
export async function savePlace(userId: string, input: SavePlaceInput): Promise<SavedPlaceRecord> {
  requireCan(userId, "location", "write");
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new Error("Give the place a name first.");
  const current = savedPlaces(await readState(userId));
  const id = input.id && current.some((p) => p.id === input.id) ? input.id : idForName(current, name, randomUUID());
  const existing = current.find((p) => p.id === id) ?? null;
  const spot =
    input.latitude !== undefined && input.longitude !== undefined
      ? { latitude: input.latitude, longitude: input.longitude }
      : existing;
  if (!isValidPoint(spot)) throw new Error("Drop a pin on the map first.");
  const keep = <T>(next: T | undefined, prior: T): T => (next === undefined ? prior : next);
  const clean = (value: string | null | undefined, max: number) => value?.trim().slice(0, max) || null;
  const watch = input.watch ?? existing?.watch ?? true;
  if (watch && !existing?.watch && watchedPlaces(current).length >= MAX_SAVED_PLACES) {
    throw new Error(`The iPhone can watch ${MAX_SAVED_PLACES} places. Save this one unwatched, or stop watching another.`);
  }
  const place: SavedPlaceRecord = {
    id,
    name,
    latitude: spot.latitude,
    longitude: spot.longitude,
    radius: clampRadius(input.radius ?? existing?.radius ?? DEFAULT_RADIUS_M),
    startsLabel: keep(input.startsLabel === undefined ? undefined : clean(input.startsLabel, 120), existing?.startsLabel ?? null),
    startsCategory: keep(input.startsCategory === undefined ? undefined : clean(input.startsCategory, 60), existing?.startsCategory ?? null),
    address: keep(input.address === undefined ? undefined : clean(input.address, 200), existing?.address ?? null),
    notes: keep(input.notes === undefined ? undefined : clean(input.notes, 1000), existing?.notes ?? null),
    watch,
  };
  await recordEvent({ userId, tool: "location", type: PLACE_SAVED, refId: id, meta: metaOf(place) });
  return place;
}

export async function removePlace(userId: string, id: string): Promise<void> {
  requireCan(userId, "location", "write");
  const state = await readState(userId);
  if (!state.get(id)?.place) return;
  await recordEvent({ userId, tool: "location", type: PLACE_REMOVED, refId: id });
}

/**
 * The phone's side of a sync: write what it knows that Aucosto doesn't, then
 * return Aucosto's list for the phone to watch.
 */
export async function syncPhonePlaces(
  userId: string,
  input: { phone: PhonePlace[]; removed: PhoneRemoval[] },
): Promise<SavedPlaceRecord[]> {
  requireCan(userId, "location", "write");
  const state = await readState(userId);
  const { save, remove } = reconcilePhonePlaces({ server: state, ...input });
  for (const place of save) {
    await recordEvent({ userId, tool: "location", type: PLACE_SAVED, refId: place.id, meta: { ...metaOf(place), source: "phone" } });
  }
  for (const id of remove) {
    await recordEvent({ userId, tool: "location", type: PLACE_REMOVED, refId: id, meta: { source: "phone" } });
  }
  if (save.length === 0 && remove.length === 0) return watchedPlaces(savedPlaces(state));
  return watchedPlaces(savedPlaces(await readState(userId)));
}
