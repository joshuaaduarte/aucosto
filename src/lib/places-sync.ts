// Saved places live in Aucosto's event log (Josh, 2026-12-20: "store in
// Aucosto" so the map works on a laptop too). Each save is a
// `location.place_saved` event (refId = place id, meta = the place) and each
// removal a `location.place_removed`; the newest event per place wins.
//
// The iPhone keeps its own copy to watch (iOS needs the circles locally) and
// can save places itself (Settings, Today suggestions, "save where I am").
// On every sync it sends its list, each place stamped with when it last
// changed there, plus the places it removed; reconcilePhonePlaces decides
// what of that is news, the server writes it, and the phone takes the
// server's list back as the truth. Pure; tested in tests/places-sync.test.ts.
//
// Coordinates never go into the assistant snapshot (it reads event labels
// only) or into the event label.

import { clampRadius, isValidPoint } from "@/lib/places-map";

export const PLACE_SAVED = "location.place_saved";
export const PLACE_REMOVED = "location.place_removed";
/** iOS watches 20 regions per app; the phone keeps two spare. */
export const MAX_SAVED_PLACES = 18;

export type SavedPlaceRecord = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  startsLabel: string | null;
  startsCategory: string | null;
  /** Street address, when known (search or an agent). */
  address: string | null;
  /** Hours, schedules, anything useful ("Sunday mass 7:15, 9:00, 11:00"). */
  notes: string | null;
  /**
   * The iPhone watches it (arrivals start and stop timers). iOS caps an app
   * at 20 regions, so places you only want on the map and in plans (with
   * their notes and drive times) are kept unwatched.
   */
  watch: boolean;
};

export type PlaceEventRow = {
  type: string;
  refId: string | null;
  meta: unknown;
  at: Date;
};

export type PlaceState = { at: Date; place: SavedPlaceRecord | null };

/** Reads one saved-place meta, or null when it isn't a usable place. */
export function placeFromMeta(id: string, meta: unknown): SavedPlaceRecord | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  const name = typeof m.name === "string" ? m.name.trim().slice(0, 60) : "";
  const latitude = Number(m.latitude);
  const longitude = Number(m.longitude);
  if (!name || !isValidPoint({ latitude, longitude })) return null;
  const text = (value: unknown, max: number) =>
    typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
  return {
    id,
    name,
    latitude,
    longitude,
    radius: clampRadius(Number(m.radius)),
    startsLabel: text(m.startsLabel, 120),
    startsCategory: text(m.startsCategory, 60),
    address: text(m.address, 200),
    notes: text(m.notes, 1000),
    watch: m.watch !== false,
  };
}

/** The places the phone watches (what a sync sends back). */
export function watchedPlaces(places: SavedPlaceRecord[]): SavedPlaceRecord[] {
  return places.filter((place) => place.watch);
}

/** Newest event per place id (oldest-first input). */
export function foldPlaceEvents(rows: PlaceEventRow[]): Map<string, PlaceState> {
  const out = new Map<string, PlaceState>();
  for (const row of rows) {
    if (!row.refId) continue;
    const prior = out.get(row.refId);
    if (prior && prior.at > row.at) continue;
    if (row.type === PLACE_REMOVED) out.set(row.refId, { at: row.at, place: null });
    else if (row.type === PLACE_SAVED) {
      const place = placeFromMeta(row.refId, row.meta);
      if (place) out.set(row.refId, { at: row.at, place });
    }
  }
  return out;
}

export function savedPlaces(state: Map<string, PlaceState>): SavedPlaceRecord[] {
  return [...state.values()]
    .flatMap((entry) => (entry.place ? [{ place: entry.place, at: entry.at }] : []))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((entry) => entry.place);
}

export type PhonePlace = Omit<SavedPlaceRecord, "address" | "notes" | "watch"> & {
  /** When this place last changed on the phone; missing on older app builds. */
  changedAt: Date | null;
};

export type PhoneRemoval = { id: string; at: Date };

/**
 * What the phone knows that the server doesn't: places it has that the
 * server has never heard of (the first sync adopts the phone's list), places
 * it changed after the server's last word on them, and removals newer than
 * the server's last save.
 */
export function reconcilePhonePlaces(input: {
  server: Map<string, PlaceState>;
  phone: PhonePlace[];
  removed: PhoneRemoval[];
}): { save: SavedPlaceRecord[]; remove: string[] } {
  const save: SavedPlaceRecord[] = [];
  const remove: string[] = [];
  const current = savedPlaces(input.server);
  let count = watchedPlaces(current).length;
  for (const item of input.phone) {
    if (!isValidPoint(item) || !item.name.trim()) continue;
    const known = input.server.get(item.id);
    // A place Aucosto already has under the same name (added on the map
    // before this phone first synced) wins; the phone takes Aucosto's copy.
    const sameName = current.some((p) => p.id !== item.id && p.name.toLowerCase() === item.name.trim().toLowerCase());
    if (!known && sameName) continue;
    const newer = !known || (item.changedAt !== null && item.changedAt > known.at);
    if (!newer) continue;
    const adding = !known?.place?.watch;
    if (adding && count >= MAX_SAVED_PLACES) continue;
    if (adding) count += 1;
    const { changedAt: _changedAt, ...place } = item;
    void _changedAt;
    // The phone doesn't carry the address or notes: keep Aucosto's.
    save.push({
      ...place,
      name: place.name.trim().slice(0, 60),
      radius: clampRadius(place.radius),
      address: known?.place?.address ?? null,
      notes: known?.place?.notes ?? null,
      watch: true,
    });
  }
  for (const item of input.removed) {
    const known = input.server.get(item.id);
    if (known?.place && item.at > known.at && !save.some((p) => p.id === item.id)) remove.push(item.id);
  }
  return { save, remove };
}

/** The id to save under: a place with the same name is moved, not doubled. */
export function idForName(places: SavedPlaceRecord[], name: string, fallback: string): string {
  const match = places.find((place) => place.name.toLowerCase() === name.trim().toLowerCase());
  return match?.id ?? fallback;
}
