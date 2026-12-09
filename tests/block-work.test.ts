import { describe, expect, it } from "vitest";
import {
  backingBlockId,
  blockDisplayState,
  blockWorkLabel,
  isBlockClosed,
  startDriftLabel,
  summarizeBlockWork,
  workedVsPlannedLabel,
} from "@/lib/block-work";

const at = (hhmm: string, day = "2026-12-08") => new Date(`${day}T${hhmm}:00`);

describe("summarizeBlockWork", () => {
  it("sums finished linked entries and notes the first start", () => {
    const work = summarizeBlockWork(
      [{ id: "b1", startsAt: at("09:00") }, { id: "b2", startsAt: at("11:00") }],
      [
        { calendarEventId: "b1", startedAt: at("09:10"), endedAt: at("09:40") },
        { calendarEventId: "b1", startedAt: at("09:05"), endedAt: at("09:17") },
        { calendarEventId: null, startedAt: at("11:00"), endedAt: at("12:00") },
      ],
    );
    expect(work.get("b1")).toEqual({
      workedMinutes: 42,
      finishedCount: 2,
      firstStartedAt: at("09:05"),
      running: false,
    });
    expect(work.has("b2")).toBe(false);
  });

  it("flags a running linked timer", () => {
    const work = summarizeBlockWork(
      [{ id: "b1", startsAt: at("09:00") }],
      [{ calendarEventId: "b1", startedAt: at("09:02"), endedAt: null }],
    );
    expect(work.get("b1")).toMatchObject({ running: true, finishedCount: 0, workedMinutes: 0 });
  });

  it("splits a recurring block's entries by local day", () => {
    const monday = `p1::${at("09:00", "2026-12-07").toISOString()}`;
    const tuesday = `p1::${at("09:00", "2026-12-08").toISOString()}`;
    const work = summarizeBlockWork(
      [
        { id: monday, startsAt: at("09:00", "2026-12-07") },
        { id: tuesday, startsAt: at("09:00", "2026-12-08") },
      ],
      [{ calendarEventId: "p1", startedAt: at("09:00", "2026-12-08"), endedAt: at("09:30", "2026-12-08") }],
    );
    expect(work.has(monday)).toBe(false);
    expect(work.get(tuesday)?.workedMinutes).toBe(30);
    expect(backingBlockId(tuesday)).toBe("p1");
  });

  it("counts a one-off block's linked time even on another day", () => {
    const work = summarizeBlockWork(
      [{ id: "b1", startsAt: at("09:00") }],
      [{ calendarEventId: "b1", startedAt: at("21:00", "2026-12-07"), endedAt: at("21:20", "2026-12-07") }],
    );
    expect(work.get("b1")?.workedMinutes).toBe(20);
  });
});

describe("display state", () => {
  const worked = { workedMinutes: 42, finishedCount: 1, firstStartedAt: at("09:08"), running: false };
  it("keeps hand-marked done as done", () => {
    expect(blockDisplayState("done", null)).toBe("done");
    expect(blockDisplayState("done", worked)).toBe("done");
  });
  it("treats linked finished time as worked and closed", () => {
    expect(blockDisplayState("confirmed", worked)).toBe("worked");
    expect(isBlockClosed("confirmed", worked)).toBe(true);
  });
  it("shows a running linked timer as in progress, not closed", () => {
    const running = { ...worked, running: true };
    expect(blockDisplayState("confirmed", running)).toBe("in_progress");
    expect(isBlockClosed("confirmed", running)).toBe(false);
  });
  it("leaves blocks with nothing linked open", () => {
    expect(blockDisplayState("confirmed", undefined)).toBe("open");
    expect(isBlockClosed("tentative", null)).toBe(false);
  });
});

describe("labels", () => {
  it("reads real against planned", () => {
    expect(workedVsPlannedLabel(42, 60)).toBe("42m of 1h");
    expect(workedVsPlannedLabel(95, 90)).toBe("1h 35m of 1h 30m");
  });
  it("only mentions drift of five minutes or more", () => {
    expect(startDriftLabel(at("09:08"), at("09:00"))).toBe("started 8 min late");
    expect(startDriftLabel(at("08:50"), at("09:00"))).toBe("started 10 min early");
    expect(startDriftLabel(at("09:03"), at("09:00"))).toBeNull();
    expect(startDriftLabel(at("10:15"), at("09:00"))).toBe("started 1h 15m late");
    expect(startDriftLabel(null, at("09:00"))).toBeNull();
  });
  it("labels worked, running and empty blocks", () => {
    const block = { status: "confirmed", startsAt: at("09:00"), endsAt: at("10:00") };
    expect(blockWorkLabel(block, { workedMinutes: 42, finishedCount: 1, firstStartedAt: null, running: false })).toBe("42m of 1h");
    expect(blockWorkLabel(block, { workedMinutes: 0, finishedCount: 0, firstStartedAt: null, running: true })).toBe("On it now");
    expect(blockWorkLabel(block, { workedMinutes: 20, finishedCount: 1, firstStartedAt: null, running: true })).toBe("20m of 1h so far");
    expect(blockWorkLabel(block, undefined)).toBeNull();
  });
});
