import { describe, expect, it } from "vitest";
import {
  APARTMENT_RATED_EVENT,
  APARTMENT_SAVED_EVENT,
  DEFAULT_MOVE_PLAN,
  EMPTY_APARTMENT,
  MOVE_SET_EVENT,
  apartmentCost,
  apartmentFit,
  driveUrl,
  foldApartments,
  moveNudge,
  moveSteps,
  parseListing,
  sortApartments,
  type Apartment,
} from "@/lib/apartments";

const place = (patch: Partial<Apartment>): Apartment => ({ ...EMPTY_APARTMENT, id: "a", name: "A", ratings: {}, ...patch });

describe("foldApartments", () => {
  it("newest save wins, ratings are per person, removed ones go", () => {
    const { apartments, plan } = foldApartments([
      { type: APARTMENT_SAVED_EVENT, refId: "1", meta: { name: "Old", rentCents: 1 } },
      { type: APARTMENT_RATED_EVENT, refId: "1", meta: { raterId: "josh", rating: "love" } },
      { type: APARTMENT_RATED_EVENT, refId: "1", meta: { raterId: "ana", rating: "no" } },
      { type: APARTMENT_RATED_EVENT, refId: "1", meta: { raterId: "ana", rating: null } },
      { type: APARTMENT_SAVED_EVENT, refId: "1", meta: { name: "New", rentCents: 2 } },
      { type: APARTMENT_SAVED_EVENT, refId: "2", meta: { name: "Gone" } },
      { type: APARTMENT_SAVED_EVENT, refId: "2", meta: { name: "Gone", removed: true } },
      { type: MOVE_SET_EVENT, refId: null, meta: { noticeDays: 60 } },
    ]);
    expect(apartments).toHaveLength(1);
    expect(apartments[0]).toMatchObject({ name: "New", rentCents: 2, dogs: "unknown", ratings: { josh: "love" } });
    expect(plan).toMatchObject({ noticeDays: 60, workdaysPerMonth: 21 });
  });
});

describe("apartmentCost", () => {
  it("adds extras, gas and tolls, and counts the hours", () => {
    const cost = apartmentCost(
      place({ rentCents: 300_000, petRentCents: 5_000, parkingCents: 10_000, commuteMinutes: 40, commuteMiles: 27, tollCents: 900 }),
      { ...DEFAULT_MOVE_PLAN, centsPerMile: 20 },
    );
    expect(cost).toEqual({ housingCents: 315_000, commuteCents: 22_680 + 18_900, commuteHours: 28, totalCents: 356_580 });
  });
  it("says nothing about a total without a rent", () => {
    expect(apartmentCost(place({ commuteMiles: 10 }), DEFAULT_MOVE_PLAN).totalCents).toBeNull();
  });
});

describe("apartmentFit", () => {
  const plan = { ...DEFAULT_MOVE_PLAN, maxMonthlyCents: 300_000, minBeds: 2, maxCommuteMinutes: 30, needsOffice: true };
  it("lists what it fails", () => {
    const { fails } = apartmentFit(place({ rentCents: 310_000, beds: 1, dogs: "no", office: "no", commuteMinutes: 45 }), plan);
    expect(fails).toHaveLength(5);
  });
  it("unknown is something to ask, never a fail", () => {
    const { fails, ask } = apartmentFit(place({}), plan);
    expect(fails).toEqual([]);
    expect(ask).toContain("Are dogs allowed?");
  });
});

describe("sortApartments", () => {
  it("puts ruled-out places last and leaves out the current home", () => {
    const rows = [
      place({ id: "now", current: true, rentCents: 1 }),
      place({ id: "nodogs", dogs: "no", rentCents: 100 }),
      place({ id: "loved", rentCents: 300, ratings: { a: "love" } }),
      place({ id: "cheap", rentCents: 200 }),
      place({ id: "passed", status: "passed", rentCents: 50 }),
    ];
    expect(sortApartments(rows, DEFAULT_MOVE_PLAN, "best").map((a) => a.id)).toEqual(["loved", "cheap", "nodogs", "passed"]);
    expect(sortApartments(rows, DEFAULT_MOVE_PLAN, "cost").map((a) => a.id)[0]).toBe("cheap");
  });
});

describe("move dates", () => {
  const plan = { ...DEFAULT_MOVE_PLAN, leaseEndsOn: "2027-03-31", noticeDays: 60 };
  it("counts back from the lease end across a clock change", () => {
    const steps = moveSteps(plan, new Date(2027, 2, 1, 15));
    expect(steps.at(-1)).toMatchObject({ key: "out", days: 30 });
    expect(steps.find((s) => s.key === "notice")?.dateLabel).toBe("Sat, Jan 30");
  });
  it("nudges for a tour first, then for a date this week", () => {
    const now = new Date(2027, 0, 25, 9);
    expect(moveNudge([], plan, now)?.title).toBe("Start touring");
    const tour = place({ name: "Oak", tourAt: new Date(2027, 0, 26, 14).toISOString() });
    expect(moveNudge([tour], plan, now)?.title).toBe("Tour Oak tomorrow at 2:00 PM");
    expect(moveNudge([], DEFAULT_MOVE_PLAN, now)).toBeNull();
  });
});

describe("parseListing", () => {
  it("reads a listing", () => {
    expect(
      parseListing(
        "Deposit $1,000. $3,450/mo 2bd 1.5ba 1,020 sqft\n120 N San Mateo Dr, San Mateo, CA 94401\nDogs allowed, pet rent $75\nhttps://example.com/x?beds=9",
      ),
    ).toEqual({
      url: "https://example.com/x?beds=9",
      rentCents: 345_000,
      beds: 2,
      baths: 1.5,
      sqft: 1020,
      petRentCents: 7_500,
      dogs: "yes",
      address: "120 N San Mateo Dr, San Mateo, CA 94401",
      name: "120 N San Mateo Dr",
    });
  });
  it("hears no pets, studios, and leaves out what isn't there", () => {
    expect(parseListing("Sunny studio, no pets")).toEqual({ beds: 0, dogs: "no" });
    expect(parseListing("hello")).toEqual({});
  });
});

it("only links a drive when both ends are known", () => {
  expect(driveUrl("1 A St", "")).toBeNull();
  expect(driveUrl("1 A St", "2 B St")).toContain("origin=1%20A%20St");
});
