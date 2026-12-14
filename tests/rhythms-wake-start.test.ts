import { describe, expect, it } from "vitest";
import { wakeSessionStart } from "@/lib/rhythms";

describe("wakeSessionStart", () => {
  const now = new Date(2026, 11, 14, 22, 5); // logged at 10:05 PM

  it("starts the session at the logged wake time, not when it was logged", () => {
    expect(wakeSessionStart("04:45", now)).toEqual(new Date(2026, 11, 14, 4, 45));
  });

  it("falls back to now without a wake time or for one still ahead", () => {
    expect(wakeSessionStart(null, now)).toBe(now);
    const earlyNow = new Date(2026, 11, 14, 0, 30);
    expect(wakeSessionStart("04:45", earlyNow)).toBe(earlyNow);
    expect(wakeSessionStart("25:00", now)).toBe(now);
  });
});
