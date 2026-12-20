import { describe, expect, it } from "vitest";
import {
  buildDay,
  freeSpan,
  guessStop,
  isStopId,
  legBetween,
  mentionsName,
  stopActivity,
  stopId,
  summarizeDay,
  tidyStops,
  worthSaving,
  type RawStop,
  type StopCandidate,
  type StopMemory,
} from "@/lib/day-stops";
import type { SavedPlaceRecord } from "@/lib/places-sync";

const at = (time: string, day = "2026-12-13") => new Date(`${day}T${time}:00`);
// Made-up spots around a made-up centre; 0.001 of latitude is about 111 m.
const BASE = { latitude: 37.5, longitude: -122 };
const spot = (north = 0, east = 0) => ({ latitude: BASE.latitude + north / 111_200, longitude: BASE.longitude + east / 88_200 });
const stop = (from: Date, to: Date | null, where = spot(), candidates: StopCandidate[] = []): RawStop => ({
  id: stopId(from),
  ...where,
  arrivedAt: from,
  departedAt: to,
  candidates,
  area: null,
});
const place = (name: string, where = spot(), extra: Partial<SavedPlaceRecord> = {}): SavedPlaceRecord => ({
  id: name,
  name,
  ...where,
  radius: 150,
  startsLabel: null,
  startsCategory: null,
  address: null,
  notes: null,
  watch: true,
  ...extra,
});
const poi = (name: string, category: string | null, meters: number): StopCandidate => ({ name, category, meters });
const NOW = at("23:00");
const one = (raw: RawStop, now = NOW) => tidyStops([raw], now)[0]!;

describe("tidyStops", () => {
  it("cuts a stay whose departure iOS missed at the next arrival somewhere else", () => {
    const stops = tidyStops(
      [
        stop(at("10:48", "2026-12-10"), at("17:18", "2026-12-18"), spot(5000)),
        stop(at("17:32", "2026-12-10"), at("08:40", "2026-12-11"), spot()),
      ],
      at("23:00", "2026-12-18"),
    );
    expect(stops).toHaveLength(2);
    expect(stops[0]!.endsAt).toEqual(at("17:32", "2026-12-10"));
    expect(stops[0]!.endEstimated).toBe(true);
  });

  it("merges one stop reported twice a block apart, keeping the departure", () => {
    const stops = tidyStops([stop(at("13:52"), null, spot(0, 0)), stop(at("13:53"), at("14:20"), spot(240, 0))], NOW);
    expect(stops).toHaveLength(1);
    expect(stops[0]!.endsAt).toEqual(at("14:20"));
    expect(stops[0]!.spots).toHaveLength(2);
  });

  it("joins a stay that broke for a few minutes, but not a real return", () => {
    const joined = tidyStops([stop(at("09:00"), at("11:07")), stop(at("11:10"), at("17:00"))], NOW);
    expect(joined.map((s) => [s.arrivedAt, s.endsAt])).toEqual([[at("09:00"), at("17:00")]]);
    expect(tidyStops([stop(at("09:00"), at("11:00")), stop(at("12:00"), at("13:00"))], NOW)).toHaveLength(2);
  });

  it("drops red lights and keeps where you are now open", () => {
    const stops = tidyStops([stop(at("12:00"), at("12:03")), stop(at("22:00"), null, spot(3000))], NOW);
    expect(stops).toHaveLength(1);
    expect(stops[0]!.endsAt).toBeNull();
  });

  it("makes ids it recognises", () => {
    expect(isStopId(stopId(NOW))).toBe(true);
    expect(isStopId("visit:1:2:Gym")).toBe(false);
  });
});

describe("guessStop", () => {
  const base = { places: [], now: NOW };

  it("uses a saved place and what it starts", () => {
    const guess = guessStop(one(stop(at("18:30"), at("18:55"))), {
      ...base,
      places: [place("Trader Joe's", spot(60), { startsLabel: "Grocery shopping", startsCategory: "errands" })],
    });
    expect(guess).toMatchObject({ name: "Trader Joe's", confidence: "sure", activity: { label: "Grocery shopping", category: "errands" } });
  });

  it("knows what a saved place is for without being told", () => {
    const guess = guessStop(one(stop(at("18:30"), at("18:55"))), { ...base, places: [place("Trader Joe's")] });
    expect(guess.activity).toMatchObject({ label: "Groceries at Trader Joe's", category: "errands" });
  });

  it("prefers dinner to pilates at dinner time, and never an ATM", () => {
    const guess = guessStop(
      one(
        stop(at("20:20"), at("20:40"), spot(), [
          poi("LibertyX Bitcoin ATM", "ATM", 1),
          poi("Club Pilates", "FitnessCenter", 3),
          poi("Dave's Hot Chicken", "Restaurant", 4),
          poi("Tribu Grill", "Restaurant", 25),
        ]),
      ),
      base,
    );
    expect(guess.name).toBe("Dave's Hot Chicken");
    expect(guess.activity?.label).toBe("Dinner at Dave's Hot Chicken");
    expect(guess.options.map((o) => o.name)).not.toContain("LibertyX Bitcoin ATM");
  });

  it("asks when neighbours are equally likely", () => {
    const guess = guessStop(
      one(stop(at("19:25"), at("21:57"), spot(), [poi("Film Museum", "Museum", 20), poi("Puddle Shop", "MusicVenue", 22)])),
      base,
    );
    expect(guess.confidence).toBe("ask");
    expect(guess.options).toHaveLength(1);
  });

  it("lets a card charge, the calendar and past answers settle it", () => {
    const raw = stop(at("20:20"), at("21:00"), spot(), [poi("Dave's Hot Chicken", "Restaurant", 4), poi("Tribu Grill", "Restaurant", 25)]);
    const charge = guessStop(one(raw), { ...base, purchases: [{ description: "TRIBU GRILL 042 UNION CITY", date: at("00:00", "2026-12-14") }] });
    expect(charge).toMatchObject({ name: "Tribu Grill", confidence: "sure", why: "matches a card charge" });

    const memory: StopMemory[] = [{ ...spot(30), name: "Tribu Grill", label: "Dinner at Tribu Grill", category: "eating", at: at("20:00", "2026-12-01") }];
    expect(guessStop(one(raw), { ...base, memory })).toMatchObject({ name: "Tribu Grill", confidence: "sure" });

    const events = [{ id: "e1", title: "Dinner with Sam", location: "Tribu Grill", startsAt: at("20:00"), endsAt: at("21:00") }];
    expect(guessStop(one(raw), { ...base, events })).toMatchObject({ name: "Tribu Grill", eventId: "e1", activity: { label: "Dinner with Sam" } });
  });

  it("ignores a charge from before the stop", () => {
    const raw = stop(at("20:20"), at("21:00"), spot(), [poi("Dave's Hot Chicken", "Restaurant", 4), poi("Tribu Grill", "Restaurant", 25)]);
    const guess = guessStop(one(raw), { ...base, purchases: [{ description: "TRIBU GRILL", date: at("00:00", "2026-12-12") }] });
    expect(guess.name).toBe("Dave's Hot Chicken");
  });

  it("says lunch at lunch for a place it learned at dinner", () => {
    const memory: StopMemory[] = [{ ...spot(), name: "Dave's", label: "Dinner at Dave's", category: "eating", at: at("20:00", "2026-12-01") }];
    expect(guessStop(one(stop(at("12:10"), at("12:50"))), { ...base, memory }).activity?.label).toBe("Lunch at Dave's");
  });

  it("calls a night spent just outside the Home circle Home, not the dog daycare next door", () => {
    const home = place("Home", spot(), { radius: 100 });
    const raw = stop(at("19:14", "2026-12-18"), at("10:06", "2026-12-19"), spot(160, 0), [poi("Club K9", "AnimalService", 6)]);
    const guess = guessStop(one(raw, at("23:00", "2026-12-19")), { ...base, places: [home], now: at("23:00", "2026-12-19") });
    expect(guess).toMatchObject({ name: "Home", confidence: "sure" });
  });

  it("offers Home as a choice for a daytime stop near home, without leading with it", () => {
    const home = place("Home", spot(), { radius: 100 });
    const raw = stop(at("10:29"), at("18:31"), spot(190, 0), [poi("Boulevard Apartments", null, 5)]);
    const guess = guessStop(one(raw), { ...base, places: [home] });
    expect(guess.name).not.toBe("Home");
    expect([guess.name, ...guess.options.map((o) => o.name)]).toContain("Home");
  });

  it("admits it when nothing is there", () => {
    expect(guessStop(one(stop(at("12:10"), at("12:50"))), base)).toMatchObject({ name: null, activity: null, confidence: "ask" });
  });
});

describe("stopActivity", () => {
  it("reads a short Costco stop as gas", () => {
    expect(stopActivity("Costco Newark", null, at("10:00"), 12).label).toBe("Gas at Costco Newark");
    expect(stopActivity("Costco Newark", null, at("10:00"), 45).label).toBe("Groceries at Costco Newark");
  });
  it("knows pets, church and the dog park", () => {
    expect(stopActivity("Warm Springs Pet Hospital", "AnimalService", at("13:00"), 49).label).toBe("Pet visit at Warm Springs Pet Hospital");
    expect(stopActivity("St. Edward Catholic Church", "ReligiousSite", at("19:00"), 70).label).toBe("Church at St. Edward Catholic Church");
    expect(stopActivity("Fremont Dog Park", "Park", at("10:00"), 40)).toMatchObject({ label: "Fremont Dog Park", emoji: "🐕" });
  });
});

describe("mentionsName", () => {
  it("reads card statements", () => {
    expect(mentionsName("DAVES HOT CHICKEN 1042 UNION CITY", "Dave's Hot Chicken")).toBe(true);
    expect(mentionsName("TRADERJOES #123", "Trader Joe's")).toBe(true);
    expect(mentionsName("THE MARKET", "The Market")).toBe(false);
    expect(mentionsName("SHELL OIL", "Tribu Grill")).toBe(false);
  });
});

describe("buildDay", () => {
  const stops = tidyStops(
    [
      stop(at("00:10"), at("08:40")),
      stop(at("09:00"), at("17:30"), spot(7000)),
      stop(at("18:00"), at("18:40"), spot(2000), [poi("Trader Joe's", "FoodMarket", 5)]),
      stop(at("19:00"), null),
    ],
    NOW,
  );
  const places = [place("Home"), place("Work", spot(7000))];
  const guesses = new Map(stops.map((s) => [s.id, guessStop(s, { places, now: NOW })]));
  const day = (answers = new Map()) =>
    buildDay({ stops, guesses, answers, entries: [{ label: "Deep work", startedAt: at("09:10"), endedAt: at("17:20") }], now: NOW });

  it("never asks about home or tracked time", () => {
    expect(day().map((s) => s.status)).toEqual(["home", "tracked", "ask", "home"]);
    expect(day()[1]!.as).toBe("Deep work");
  });

  it("treats a stop you called Home as home", () => {
    const answered = day(new Map([[stops[2]!.id, { kind: "confirmed", name: "Home", label: "Home", category: null, entryId: null }]]));
    expect(answered[2]).toMatchObject({ status: "home", title: "Home" });
  });

  it("shows your answer once given", () => {
    const answered = day(new Map([[stops[2]!.id, { kind: "confirmed", name: "Sprouts", label: "Groceries at Sprouts", category: "errands", entryId: null }]]));
    expect(answered[2]).toMatchObject({ status: "logged", title: "Sprouts", as: "Groceries at Sprouts" });
  });

  it("adds the day up", () => {
    expect(summarizeDay(day(), at("00:00"), at("00:00", "2026-12-14"), NOW)).toMatchObject({ places: 2, outMinutes: 550, asks: 1, sure: 1 });
    expect(legBetween(stops[0]!, stops[1]!)).toMatchObject({ minutes: 20, by: "drive" });
    // Three hours for a mile isn't a drive time.
    expect(legBetween({ ...stops[0]!, endsAt: at("05:00") }, stops[1]!)?.minutes).toBeNull();
  });
});

describe("freeSpan", () => {
  it("logs only the part nothing covers", () => {
    const s = { arrivedAt: at("10:00"), endsAt: at("12:00") };
    expect(freeSpan(s, [{ label: "x", startedAt: at("09:00"), endedAt: at("10:30") }], NOW)).toEqual({ start: at("10:30"), end: at("12:00") });
    expect(freeSpan(s, [{ label: "x", startedAt: at("09:00"), endedAt: at("13:00") }], NOW)).toBeNull();
  });
});

describe("worthSaving", () => {
  const seen = (name: string, day: string): StopMemory => ({ ...spot(), name, label: name, category: null, at: at("12:00", day) });
  it("offers a place confirmed twice that isn't saved or declined", () => {
    const memory = [seen("Dave's", "2026-12-01"), seen("Dave's", "2026-12-08"), seen("Filoli", "2026-12-09")];
    expect(worthSaving(memory, [], new Set()).map((m) => [m.name, m.visits])).toEqual([["Dave's", 2]]);
    expect(worthSaving(memory, [place("Dave's")], new Set())).toEqual([]);
    expect(worthSaving(memory, [], new Set(["dave's"]))).toEqual([]);
  });
});
