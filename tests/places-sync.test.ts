import { describe, expect, it } from "vitest";
import {
  MAX_SAVED_PLACES,
  PLACE_REMOVED,
  PLACE_SAVED,
  foldPlaceEvents,
  idForName,
  placeFromMeta,
  reconcilePhonePlaces,
  savedPlaces,
  watchedPlaces,
  type PhonePlace,
} from "@/lib/places-sync";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 2, minute));
const meta = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  latitude: 37.55,
  longitude: -121.98,
  radius: 150,
  ...extra,
});
const phonePlace = (id: string, name: string, changedAt: Date | null): PhonePlace => ({
  id,
  name,
  latitude: 37.55,
  longitude: -121.98,
  radius: 120,
  startsLabel: null,
  startsCategory: null,
  changedAt,
});

describe("placeFromMeta", () => {
  it("reads a place and rejects junk", () => {
    expect(placeFromMeta("a", meta("Gym", { startsLabel: " Workout ", radius: 30 }))).toEqual({
      id: "a",
      name: "Gym",
      latitude: 37.55,
      longitude: -121.98,
      radius: 100,
      startsLabel: "Workout",
      startsCategory: null,
      address: null,
      notes: null,
      watch: true,
    });
    expect(placeFromMeta("a", { name: "Gym" })).toBeNull();
    expect(placeFromMeta("a", null)).toBeNull();
  });
});

describe("foldPlaceEvents", () => {
  it("keeps the newest event per place", () => {
    const state = foldPlaceEvents([
      { type: PLACE_SAVED, refId: "home", meta: meta("Home"), at: at(1) },
      { type: PLACE_SAVED, refId: "gym", meta: meta("Gym"), at: at(2) },
      { type: PLACE_SAVED, refId: "home", meta: meta("Home", { radius: 200 }), at: at(3) },
      { type: PLACE_REMOVED, refId: "gym", meta: null, at: at(4) },
    ]);
    expect(savedPlaces(state).map((p) => [p.id, p.radius])).toEqual([["home", 200]]);
    expect(state.get("gym")?.place).toBeNull();
  });
});

describe("reconcilePhonePlaces", () => {
  const server = foldPlaceEvents([
    { type: PLACE_SAVED, refId: "home", meta: meta("Home"), at: at(10) },
    { type: PLACE_REMOVED, refId: "old", meta: null, at: at(10) },
  ]);

  it("adopts places the server has never heard of", () => {
    const result = reconcilePhonePlaces({
      server: new Map(),
      phone: [phonePlace("home", "Home", null), phonePlace("gym", "Gym", null)],
      removed: [],
    });
    expect(result.save.map((p) => p.id)).toEqual(["home", "gym"]);
    expect(result.save[0]?.radius).toBe(125);
  });

  it("takes phone edits only when newer than the server's last word", () => {
    const stale = reconcilePhonePlaces({ server, phone: [phonePlace("home", "Home", at(5))], removed: [] });
    expect(stale.save).toEqual([]);
    const fresh = reconcilePhonePlaces({ server, phone: [phonePlace("home", "Home 2", at(15))], removed: [] });
    expect(fresh.save.map((p) => p.name)).toEqual(["Home 2"]);
  });

  it("keeps Aucosto's copy when the phone has a different place with the same name", () => {
    const result = reconcilePhonePlaces({ server, phone: [phonePlace("phone-home", "home", null)], removed: [] });
    expect(result.save).toEqual([]);
  });

  it("does not bring back a place removed in Aucosto", () => {
    const result = reconcilePhonePlaces({ server, phone: [phonePlace("old", "Old", null)], removed: [] });
    expect(result.save).toEqual([]);
  });

  it("applies phone removals newer than the last save", () => {
    expect(reconcilePhonePlaces({ server, phone: [], removed: [{ id: "home", at: at(11) }] }).remove).toEqual(["home"]);
    expect(reconcilePhonePlaces({ server, phone: [], removed: [{ id: "home", at: at(9) }] }).remove).toEqual([]);
  });

  it("stops at the phone's limit", () => {
    const phone = Array.from({ length: MAX_SAVED_PLACES + 3 }, (_, i) => phonePlace(`p${i}`, `P${i}`, null));
    expect(reconcilePhonePlaces({ server: new Map(), phone, removed: [] }).save).toHaveLength(MAX_SAVED_PLACES);
  });
});

describe("unwatched places", () => {
  it("keep notes and address through a phone save and stay off the phone's count", () => {
    const state = foldPlaceEvents([
      { type: PLACE_SAVED, refId: "home", meta: meta("Home", { notes: "Gate code 1234", address: "1 Main St" }), at: at(1) },
      { type: PLACE_SAVED, refId: "church", meta: meta("St. Edward", { watch: false, notes: "Mass 9:00" }), at: at(2) },
    ]);
    expect(watchedPlaces(savedPlaces(state)).map((p) => p.id)).toEqual(["home"]);
    const result = reconcilePhonePlaces({ server: state, phone: [phonePlace("home", "Home", at(5))], removed: [] });
    expect(result.save[0]).toMatchObject({ notes: "Gate code 1234", address: "1 Main St", watch: true });
  });
});

describe("idForName", () => {
  it("moves a same-named place instead of doubling it", () => {
    const places = savedPlaces(foldPlaceEvents([{ type: PLACE_SAVED, refId: "home", meta: meta("Home"), at: at(1) }]));
    expect(idForName(places, "home", "new")).toBe("home");
    expect(idForName(places, "Gym", "new")).toBe("new");
  });
});
