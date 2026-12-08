import { describe, expect, it } from "vitest";
import {
  liveActivityWorthy,
  pickBlockToStart,
  safeHex,
  timerContentState,
  timerTargetEnd,
  upcomingBlocks,
  type DeviceBlock,
} from "@/lib/native-timer";

const at = (hhmm: string) => new Date(`2026-12-08T${hhmm}:00`);

function block(id: string, start: string, end: string, extra: Partial<DeviceBlock> = {}): DeviceBlock {
  return {
    id,
    title: id,
    startsAt: at(start),
    endsAt: at(end),
    allDay: false,
    status: "confirmed",
    sourceTool: "plan",
    sourceRefId: null,
    colorHex: "#10b981",
    ...extra,
  };
}

const day = [
  block("meditate", "04:30", "04:50"),
  block("journal", "04:55", "05:20"),
  block("dash", "06:00", "07:20"),
  block("lunch", "12:00", "12:30", { status: "done" }),
  block("holiday", "00:00", "23:59", { allDay: true }),
  block("evening", "19:15", "20:00"),
];

describe("pickBlockToStart", () => {
  it("starts the block on now", () => {
    expect(pickBlockToStart(day, at("05:00"))?.id).toBe("journal");
  });

  it("starts a block up to 15 minutes early", () => {
    expect(pickBlockToStart(day, at("05:50"))?.id).toBe("dash");
  });

  it("falls back to the next block today", () => {
    expect(pickBlockToStart(day, at("08:00"))?.id).toBe("evening");
  });

  it("skips done, cancelled and all-day blocks", () => {
    expect(pickBlockToStart(day, at("12:10"))?.id).toBe("evening");
  });

  it("returns null when nothing is left", () => {
    expect(pickBlockToStart(day, at("21:00"))).toBeNull();
  });

  it("Next moves past the running timer's block", () => {
    const next = pickBlockToStart(day, at("04:52"), { blockId: "meditate", startedAt: at("04:31") });
    expect(next?.id).toBe("journal");
  });

  it("Next without a linked block goes to the next block after the start", () => {
    const next = pickBlockToStart(day, at("06:10"), { blockId: null, startedAt: at("06:05") });
    expect(next?.id).toBe("evening");
  });
});

describe("upcomingBlocks", () => {
  it("lists what's on now and later, soonest first", () => {
    expect(upcomingBlocks(day, at("05:00")).map((b) => b.id)).toEqual(["journal", "dash", "evening"]);
  });
});

describe("timer target and content state", () => {
  it("prefers the planned length, then the usual one", () => {
    const startedAt = at("06:00");
    expect(timerTargetEnd({ startedAt, plannedMinutes: 80, usualMinutes: 60 })?.toISOString()).toBe(at("07:20").toISOString());
    expect(timerTargetEnd({ startedAt, plannedMinutes: null, usualMinutes: 60 })?.toISOString()).toBe(at("07:00").toISOString());
    expect(timerTargetEnd({ startedAt, plannedMinutes: null, usualMinutes: null })).toBeNull();
  });

  it("builds the Live Activity JSON in unix seconds", () => {
    const state = timerContentState({
      entryId: "e1",
      label: "Dash",
      colorHex: "var(--accent)",
      startedAt: new Date(1_000_000),
      targetEnd: null,
      nextLabel: "Breakfast",
      running: true,
    });
    expect(state).toEqual({
      entryId: "e1",
      label: "Dash",
      colorHex: "#6366f1",
      startedAt: 1000,
      targetEnd: null,
      nextLabel: "Breakfast",
      running: true,
    });
  });

  it("only accepts 6-digit hex colours", () => {
    expect(safeHex("#10B981")).toBe("#10B981");
    expect(safeHex("#fff")).toBe("#6366f1");
    expect(safeHex(null, "#000000")).toBe("#000000");
  });

  it("keeps timers older than ~8 hours off the lock screen", () => {
    expect(liveActivityWorthy(at("06:00"), at("13:00"))).toBe(true);
    expect(liveActivityWorthy(at("04:00"), at("13:00"))).toBe(false);
  });
});
