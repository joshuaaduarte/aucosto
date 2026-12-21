import { describe, expect, it } from "vitest";
import {
  circleFromEvents,
  circleScore,
  looksLikeFamily,
  splitByCircle,
  suggestCircle,
  suggestedCadence,
  type CircleCandidate,
} from "@/lib/rolodex-circle";

const now = new Date("2026-12-21T20:00:00Z");
const base = { contactKind: "person", relationshipType: null, birthday: null, lastContactAt: null } as const;
const person = (over: Partial<CircleCandidate> & { id: string; displayName: string }): CircleCandidate => ({ ...base, ...over });

describe("circleFromEvents", () => {
  it("takes the newest setting per person", () => {
    const circle = circleFromEvents([
      { refId: "troy", meta: { in: false } },
      { refId: "ana", meta: { in: true } },
      { refId: "troy", meta: { in: true } },
      { refId: null, meta: { in: true } },
    ]);
    expect([...circle]).toEqual(["ana"]);
  });
});

describe("looksLikeFamily", () => {
  it("reads family words in names and relationships", () => {
    expect(looksLikeFamily({ displayName: "Dad", relationshipType: null })).toBe(true);
    expect(looksLikeFamily({ displayName: "Tia Zonia", relationshipType: null })).toBe(true);
    expect(looksLikeFamily({ displayName: "Ana’s Mom", relationshipType: null })).toBe(true);
    expect(looksLikeFamily({ displayName: "Ana", relationshipType: "family" })).toBe(true);
    expect(looksLikeFamily({ displayName: "Momentum Gym", relationshipType: null })).toBe(false);
    expect(looksLikeFamily({ displayName: "Troy", relationshipType: "coworker" })).toBe(false);
  });
});

describe("suggestCircle", () => {
  it("puts recent contact and family first, leaves strangers and orgs out", () => {
    const people = [
      person({ id: "stranger", displayName: "Aaron Tan" }),
      person({ id: "org", displayName: "Dad's Garage", contactKind: "organization" }),
      person({ id: "dad", displayName: "Dad" }),
      person({ id: "troy", displayName: "Troy", lastContactAt: "2026-12-18T03:00:00Z", rhythmDays: 24 }),
      person({ id: "old", displayName: "Jack", lastContactAt: "2026-08-01T00:00:00Z" }),
    ];
    expect(suggestCircle(people, now).map((p) => p.id)).toEqual(["troy", "dad", "old"]);
    expect(circleScore(people[0]!, now)).toBe(0);
  });
});

describe("suggestedCadence", () => {
  it("keeps a set cadence, rounds a learned rhythm, else by relationship", () => {
    expect(suggestedCadence(person({ id: "a", displayName: "A", cadenceDays: 21 }))).toBe(21);
    expect(suggestedCadence(person({ id: "t", displayName: "Troy", rhythmDays: 24 }))).toBe(30);
    expect(suggestedCadence(person({ id: "d", displayName: "Dad" }))).toBe(14);
    expect(suggestedCadence(person({ id: "f", displayName: "Garduno" }))).toBe(30);
    expect(suggestedCadence(person({ id: "p", displayName: "Arlo", contactKind: "pet" }))).toBeNull();
    expect(suggestedCadence({ ...person({ id: "w", displayName: "Ana" }), livesWithYou: true })).toBeNull();
  });
});

describe("splitByCircle", () => {
  it("splits keeping order", () => {
    const { circle, rest } = splitByCircle([{ id: "a" }, { id: "b" }, { id: "c" }], new Set(["c", "a"]));
    expect(circle.map((p) => p.id)).toEqual(["a", "c"]);
    expect(rest.map((p) => p.id)).toEqual(["b"]);
  });
});
