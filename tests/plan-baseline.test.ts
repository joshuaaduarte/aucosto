import { describe, expect, it } from "vitest";
import {
  baselineMeta,
  collapseBaselines,
  formatPlannedWindow,
  isPlanLocked,
  isPlannableBlock,
  localDayKey,
  plannedWindow,
  windowChanged,
} from "@/lib/plan-baseline";

const at = (hhmm: string, day = "2026-12-01") => new Date(`${day}T${hhmm}:00`);

describe("isPlanLocked", () => {
  it("leaves a future block open to replanning", () => {
    expect(isPlanLocked({ startsAt: at("10:00"), now: at("09:00"), dayLocked: false })).toBe(false);
  });
  it("locks a block once it has started", () => {
    expect(isPlanLocked({ startsAt: at("10:00"), now: at("10:00"), dayLocked: false })).toBe(true);
  });
  it("locks every block once the day is locked", () => {
    expect(isPlanLocked({ startsAt: at("15:00"), now: at("06:00"), dayLocked: true })).toBe(true);
  });
});

describe("isPlannableBlock", () => {
  it("skips all-day items, linked calendars and rhythm context", () => {
    expect(isPlannableBlock({ allDay: true, sourceTool: null })).toBe(false);
    expect(isPlannableBlock({ allDay: false, sourceTool: "feed" })).toBe(false);
    expect(isPlannableBlock({ allDay: false, sourceTool: "rhythm" })).toBe(false);
    expect(isPlannableBlock({ allDay: false, sourceTool: null })).toBe(true);
    expect(isPlannableBlock({ allDay: false, sourceTool: "plan" })).toBe(true);
  });
});

describe("windowChanged", () => {
  it("notices a moved start or end only", () => {
    const base = { startsAt: at("09:00"), endsAt: at("10:00") };
    expect(windowChanged(base, { startsAt: at("09:00"), endsAt: at("10:00") })).toBe(false);
    expect(windowChanged(base, { startsAt: at("09:20"), endsAt: at("10:00") })).toBe(true);
    expect(windowChanged(base, { startsAt: at("09:00"), endsAt: at("10:20") })).toBe(true);
  });
});

describe("collapseBaselines", () => {
  const event = (refId: string, start: string, end: string, minute: number, removed = false) => ({
    refId,
    at: new Date(Date.UTC(2026, 11, 1, 17, minute)),
    meta: baselineMeta({ title: "Specs", startsAt: at(start), endsAt: at(end) }, removed),
  });

  it("keeps the earliest window as the original, whatever the order", () => {
    const map = collapseBaselines([
      event("a", "09:20", "10:20", 30),
      event("a", "09:00", "10:00", 10),
    ]);
    expect(map.get("a")?.startsAt).toEqual(at("09:00"));
    expect(map.get("a")?.removed).toBe(false);
  });

  it("adds the removed flag from a later event without changing the window", () => {
    const map = collapseBaselines([
      event("a", "09:00", "10:00", 10),
      event("a", "09:20", "10:20", 40, true),
    ]);
    expect(map.get("a")).toMatchObject({ startsAt: at("09:00"), removed: true });
  });

  it("ignores malformed events", () => {
    const map = collapseBaselines([
      { refId: null, meta: {}, at: new Date() },
      { refId: "b", meta: { startsAt: "nope", endsAt: "nope" }, at: new Date() },
      { refId: "c", meta: { startsAt: at("10:00").toISOString(), endsAt: at("09:00").toISOString() }, at: new Date() },
    ]);
    expect(map.size).toBe(0);
  });
});

describe("plannedWindow", () => {
  it("uses the current window when nothing was kept", () => {
    const current = { startsAt: at("09:00"), endsAt: at("10:00") };
    expect(plannedWindow(current, undefined)).toEqual({ ...current, moved: false });
  });

  it("returns the original and flags the move", () => {
    const [baseline] = collapseBaselines([
      {
        refId: "a",
        at: new Date(),
        meta: baselineMeta({ title: "Specs", startsAt: at("09:00"), endsAt: at("10:00") }),
      },
    ]).values();
    const planned = plannedWindow({ startsAt: at("09:20"), endsAt: at("10:20") }, baseline);
    expect(planned).toEqual({ startsAt: at("09:00"), endsAt: at("10:00"), moved: true });
  });
});

describe("formatting", () => {
  it("names the local day", () => {
    expect(localDayKey(at("23:30"))).toBe("2026-12-01");
  });
  it("prints the planned window compactly", () => {
    expect(formatPlannedWindow({ startsAt: at("09:00"), endsAt: at("10:00") })).toBe(
      "Planned 9:00–10:00 AM",
    );
    expect(formatPlannedWindow({ startsAt: at("11:30"), endsAt: at("13:00") })).toBe(
      "Planned 11:30 AM–1:00 PM",
    );
  });
});
