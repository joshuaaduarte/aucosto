import { afterEach, describe, expect, it } from "vitest";
import { applyServerZone, isNamedZone, isPhoneUserAgent, sameClock, zoneName, zoneOrHome } from "@/lib/server-zone";

const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

const dinner = new Date("2026-12-24T02:00:00.000Z");

describe("server zone", () => {
  it("accepts named zones only", () => {
    expect(isNamedZone("America/Chicago")).toBe(true);
    expect(isNamedZone("America/Argentina/Buenos_Aires")).toBe(true);
    for (const bad of ["UTC", "Etc/GMT+6", "America/Nowhere", "+06:00", "", null, 5]) expect(isNamedZone(bad)).toBe(false);
  });

  it("falls back to home when nothing was reported", () => {
    expect(zoneOrHome("UTC")).toBe("America/Los_Angeles");
    expect(zoneOrHome("America/Chicago")).toBe("America/Chicago");
  });

  it("moves clocks and day boundaries at once, and back", () => {
    applyServerZone("UTC");
    expect(dinner.getHours()).toBe(18);
    applyServerZone("America/Chicago");
    expect(dinner.getHours()).toBe(20);
    expect(dinner.toLocaleTimeString("en-US", { hour: "numeric" })).toBe("8 PM");
    const midnight = new Date(dinner);
    midnight.setHours(0, 0, 0, 0);
    expect(midnight.toISOString()).toBe("2026-12-23T06:00:00.000Z");
    applyServerZone("America/Los_Angeles");
    expect(dinner.toLocaleTimeString("en-US", { hour: "numeric" })).toBe("6 PM");
  });

  it("listens to phones, not computers", () => {
    expect(isPhoneUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1) AucostoApp/1")).toBe(true);
    expect(isPhoneUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe(false);
  });

  it("treats zones with the same clock as one", () => {
    expect(sameClock("America/Denver", "America/Phoenix", dinner)).toBe(true);
    expect(sameClock("America/Los_Angeles", "America/Chicago", dinner)).toBe(false);
    expect(zoneName("America/Chicago", dinner)).toBe("Central Time");
  });
});
