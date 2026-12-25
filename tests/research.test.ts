import { describe, expect, it } from "vitest";
import { ADVICE, BASIS_LABEL, adviceByArea, adviceFor } from "@/lib/research";

describe("the reasons behind Aucosto's advice", () => {
  it("has one entry per id, in plain words", () => {
    expect(new Set(ADVICE.map((entry) => entry.id)).size).toBe(ADVICE.length);
    for (const entry of ADVICE) {
      const text = [entry.rule, entry.found, entry.limits ?? ""].join(" ");
      expect(text, entry.id).not.toMatch(/undefined|NaN|—/);
      expect(entry.found.length, entry.id).toBeGreaterThan(20);
      expect(BASIS_LABEL[entry.basis]).toBeTruthy();
    }
  });

  it("never claims evidence without a source, and always says what evidence leaves open", () => {
    for (const entry of ADVICE) {
      if (entry.basis !== "strong" && entry.basis !== "mixed") continue;
      expect(entry.sources.length, entry.id).toBeGreaterThan(0);
      expect(entry.limits, entry.id).toBeTruthy();
    }
    for (const source of ADVICE.flatMap((entry) => entry.sources)) expect(source.url).toMatch(/^https:\/\//);
  });

  it("takes its numbers from the rules themselves", () => {
    expect(adviceFor("steps").rule).toBe("7,000 steps a day.");
    expect(adviceFor("block-cap").rule).toBe("At most 8 blocks a day.");
    expect(adviceFor("money-order").rule).toContain("debt above 8%");
    expect(adviceFor("enough").rule).toBe("25 times a year of spending, or about 29 times if it has to last 40 years.");
    expect(adviceFor("project-order").rule).toContain("21 days");
    expect(adviceFor("date-night").rule).toBe("Plan a date every 2 weeks.");
  });

  it("lists every entry once by area", () => {
    expect(adviceByArea().flatMap(({ entries }) => entries)).toHaveLength(ADVICE.length);
  });
});
