import { describe, expect, it } from "vitest";
import { parseSeason, seasonStatus, suggestNextSeason, validateSeason } from "@/lib/project-season";

const season = { name: "Before Skydio", start: "2026-12-08", end: "2027-01-11" };

describe("seasons", () => {
  it("parses only well-formed seasons", () => {
    expect(parseSeason(season)).toEqual(season);
    expect(parseSeason({ name: "", start: "2026-12-08", end: "2027-01-11" })).toBeNull();
    expect(parseSeason({ name: "x", start: "2027-01-11", end: "2026-12-08" })).toBeNull();
    expect(parseSeason(null)).toBeNull();
  });
  it("validates input", () => {
    expect(validateSeason(season)).toBeNull();
    expect(validateSeason({ ...season, end: "2026-12-01" })).toMatch(/end after/);
    expect(validateSeason({ ...season, end: "2027-12-01" })).toMatch(/16 weeks/);
  });
  it("reports timing and the wrap-up window", () => {
    const mid = seasonStatus(season, new Date(2026, 11, 20, 9));
    expect(mid.started).toBe(true);
    expect(mid.daysLeft).toBe(23);
    expect(mid.wrapDue).toBe(false);
    expect(mid.weeks).toBe(5);
    expect(mid.label).toBe("Before Skydio · Dec 8 to Jan 11");
    expect(mid.timing).toBe("23 days left");
    const nearEnd = seasonStatus(season, new Date(2027, 0, 9, 9));
    expect(nearEnd.wrapDue).toBe(true);
    const last = seasonStatus(season, new Date(2027, 0, 11, 20));
    expect(last.timing).toBe("Ends today");
    const after = seasonStatus(season, new Date(2027, 0, 13, 9));
    expect(after.ended).toBe(true);
    expect(after.timing).toBe("Ended Jan 11");
    expect(seasonStatus(season, new Date(2026, 11, 1)).timing).toBe("Starts Dec 8");
  });
  it("suggests the next season after the last one", () => {
    expect(suggestNextSeason(season, new Date(2027, 0, 9))).toEqual({ start: "2027-01-12", end: "2027-02-22" });
    expect(suggestNextSeason(null, new Date(2026, 11, 8, 15))).toEqual({ start: "2026-12-08", end: "2027-01-18" });
  });
});
