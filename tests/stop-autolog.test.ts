import { describe, expect, it } from "vitest";
import { autoLogDays, isAutoLoggable, stopDayKey, type DayStop } from "@/lib/day-stops";

const stop = (over: Partial<Pick<DayStop, "status" | "endsAt">> & { confidence?: "sure" | "likely" | "ask"; activity?: boolean }) =>
  ({
    status: over.status ?? "ask",
    minutes: 30,
    endsAt: over.endsAt === undefined ? new Date(2026, 11, 16, 15) : over.endsAt,
    guess: {
      name: "Costco Newark",
      activity: over.activity === false ? null : { label: "Gas", category: "errands", emoji: "⛽" },
      confidence: over.confidence ?? "sure",
      why: null,
      options: [],
      eventId: null,
      savedPlaceId: null,
    },
  }) as Pick<DayStop, "status" | "guess" | "endsAt" | "minutes">;

describe("isAutoLoggable", () => {
  it("takes only sure or likely, finished, unanswered stops", () => {
    expect(isAutoLoggable(stop({}))).toBe(true);
    expect(isAutoLoggable(stop({ confidence: "likely" }))).toBe(true);
    expect(isAutoLoggable(stop({ confidence: "ask", activity: false }))).toBe(false);
    expect(isAutoLoggable(stop({ status: "skipped" }))).toBe(false);
    expect(isAutoLoggable(stop({ status: "tracked" }))).toBe(false);
    expect(isAutoLoggable(stop({ status: "home" }))).toBe(false);
    expect(isAutoLoggable(stop({ endsAt: null }))).toBe(false);
  });
});

describe("autoLogDays", () => {
  const now = new Date(2026, 11, 21, 8);
  it("goes back three finished days the first time, oldest first, never today", () => {
    expect(autoLogDays(null, now).map(stopDayKey)).toEqual(["2026-12-18", "2026-12-19", "2026-12-20"]);
  });
  it("only does days after the last one done", () => {
    expect(autoLogDays("2026-12-19", now).map(stopDayKey)).toEqual(["2026-12-20"]);
    expect(autoLogDays("2026-12-20", now)).toEqual([]);
  });
});
