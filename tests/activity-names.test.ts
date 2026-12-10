import { describe, expect, it } from "vitest";
import {
  canonicalKey,
  collapseAliases,
  nameSimilarity,
  suggestAliases,
  suggestKnownName,
  type KnownActivity,
} from "@/lib/activity-names";
import { findDurationStat, summarizeDurations, type DurationSession } from "@/lib/learned-durations";

const day = (n: number) => new Date(2026, 11, n, 8);
const known = (label: string, key: string, sessions: number, n = 1): KnownActivity => ({
  key,
  label,
  sessions,
  lastAt: day(n),
});

describe("collapseAliases", () => {
  it("keeps the newest join per name and resolves chains", () => {
    const aliases = collapseAliases([
      { refId: "drive to lucid", meta: { from: "drive to lucid", into: "commute" }, at: day(1) },
      { refId: "head to the office", meta: { from: "head to the office", into: "drive to lucid" }, at: day(2) },
      { refId: "walk", meta: { from: "walk", into: "arlo" }, at: day(1) },
      { refId: "walk", meta: { from: "walk", into: null }, at: day(3) },
    ]);
    expect(aliases.get("drive to lucid")).toBe("commute");
    expect(aliases.get("head to the office")).toBe("commute");
    expect(aliases.has("walk")).toBe(false);
    expect(canonicalKey("Drive to Lucid (rain)", aliases)).toBe("commute");
  });

  it("drops a loop instead of spinning", () => {
    const aliases = collapseAliases([
      { refId: "a", meta: { from: "a", into: "b" }, at: day(1) },
      { refId: "b", meta: { from: "b", into: "a" }, at: day(2) },
    ]);
    expect(aliases.size).toBe(0);
  });
});

describe("nameSimilarity", () => {
  it("sees through travel words and filler", () => {
    expect(nameSimilarity("commute to lucid", "drive to lucid")).toBe(1);
    expect(nameSimilarity("head to the office", "commute to work")).toBe(1);
    expect(nameSimilarity("commute home", "drive home")).toBe(1);
  });

  it("keeps different things apart", () => {
    expect(nameSimilarity("dinner with ana", "breakfast with ana")).toBeLessThan(0.6);
    expect(nameSimilarity("commute home", "commute to lucid")).toBeLessThan(0.6);
    expect(nameSimilarity("drive to pick up pupusas", "commute to lucid")).toBeLessThan(0.6);
  });
});

describe("suggestAliases", () => {
  const names = [
    known("Commute to Lucid", "commute to lucid", 2, 9),
    known("Drive to Lucid", "drive to lucid", 1, 8),
    known("Commute home", "commute home", 3, 9),
    known("Drive home", "drive home", 1, 8),
    known("Dash", "dash", 5, 9),
  ];

  it("offers the quieter name into the busier one", () => {
    const offers = suggestAliases(names, new Set());
    expect(offers).toContainEqual({
      fromKey: "drive to lucid",
      fromLabel: "Drive to Lucid",
      intoKey: "commute to lucid",
      intoLabel: "Commute to Lucid",
    });
    expect(offers).toHaveLength(2);
  });

  it("never offers a declined pair again", () => {
    const offers = suggestAliases(names, new Set(["commute to lucid|drive to lucid"]));
    expect(offers.map((offer) => offer.fromKey)).toEqual(["drive home"]);
  });
});

describe("suggestKnownName", () => {
  const names = [known("Commute to Lucid", "commute to lucid", 3), known("Dash", "dash", 5)];

  it("offers the existing name for a new wording", () => {
    expect(suggestKnownName("Drive to Lucid", names, new Map())?.label).toBe("Commute to Lucid");
  });

  it("says nothing for a known or joined name", () => {
    expect(suggestKnownName("Commute to Lucid", names, new Map())).toBeNull();
    expect(
      suggestKnownName("Drive to Lucid", names, new Map([["drive to lucid", "commute to lucid"]])),
    ).toBeNull();
    expect(suggestKnownName("Dr", names, new Map())).toBeNull();
  });
});

describe("summarizeDurations with joined names", () => {
  const session = (label: string, key: string, n: number, minutes: number): DurationSession => ({
    key,
    label,
    startedAt: day(n),
    actualMinutes: minutes,
    plannedMinutes: 30,
    estimated: false,
    confirmedAsPlanned: false,
  });

  it("pools sessions so the usual length appears sooner", () => {
    const sessions = [
      session("Commute to Lucid", "commute to lucid", 1, 22),
      session("Commute to Lucid", "commute to lucid", 2, 24),
      session("Drive to Lucid", "drive to lucid", 3, 23),
      session("Head to the office", "head to the office", 4, 27),
      session("Commute to work", "commute to work", 5, 21),
    ];
    const now = day(9);
    expect(summarizeDurations(sessions, now).every((stat) => stat.usualMinutes === null)).toBe(true);
    const aliases = new Map([
      ["drive to lucid", "commute to lucid"],
      ["head to the office", "commute to lucid"],
      ["commute to work", "commute to lucid"],
    ]);
    const stats = summarizeDurations(sessions, now, aliases);
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({
      key: "commute to lucid",
      label: "Commute to Lucid",
      measured: 5,
      usualMinutes: 23,
    });
    expect(findDurationStat(stats, "Head to the office")?.usualMinutes).toBe(23);
  });
});
