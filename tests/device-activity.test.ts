import { describe, expect, it } from "vitest";
import { believableNight, estimateSleep, foldDeviceBatches, macAppNames, macAppsLine, macBlocks, mergeSpans } from "@/lib/device-activity";

// Local times (the test runner pins no zone, so build everything with the local constructor).
const t = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();
const span = (day: number, h: number, m: number, minutes: number) => ({ start: t(day, h, m), end: t(day, h, m) + minutes * 60_000 });

describe("mergeSpans", () => {
  it("joins overlapping and near spans", () => {
    expect(mergeSpans([span(20, 10, 0, 10), span(20, 10, 5, 10), span(20, 10, 16, 5)], 60_000)).toEqual([
      { start: t(20, 10, 0), end: t(20, 10, 21) },
    ]);
  });
});

describe("estimateSleep", () => {
  const morning = new Date(2026, 11, 20, 9);

  it("finds the quiet stretch between last and first phone use", () => {
    // Josh's Dec 19 night: phone down 12:42 AM, up 10:17 AM.
    const sleep = estimateSleep({
      active: [span(19, 22, 0, 150), span(20, 0, 30, 12), span(20, 10, 17, 20)],
      coveredThrough: t(20, 11),
      morning,
    });
    expect(sleep).not.toBeNull();
    expect(sleep!.start.getTime()).toBe(t(20, 0, 42));
    expect(sleep!.end.getTime()).toBe(t(20, 10, 17));
    expect(sleep!.asleepMinutes).toBe(9 * 60 + 35);
    expect(sleep!.wakeUps).toBe(0);
  });

  it("joins a night broken by short pick-ups and leaves the pick-ups out", () => {
    const sleep = estimateSleep({
      active: [span(19, 20, 30, 200), span(19, 23, 50, 10), span(20, 2, 20, 5), span(20, 4, 50, 6), span(20, 8, 0, 30)],
      coveredThrough: t(20, 9),
      morning,
    });
    expect(sleep!.start.getTime()).toBe(t(20, 0, 0));
    expect(sleep!.end.getTime()).toBe(t(20, 8, 0));
    expect(sleep!.wakeUps).toBe(2);
    expect(sleep!.asleepMinutes).toBe(140 + 145 + 184);
  });

  it("does not call a stretch a night while the report hasn't passed its end", () => {
    // Data ends 3 AM: the quiet stretch since 12:42 may just be unsynced.
    expect(
      estimateSleep({ active: [span(20, 0, 30, 12)], coveredThrough: t(20, 3), morning }),
    ).toBeNull();
  });

  it("needs the phone's report and three quiet hours", () => {
    expect(estimateSleep({ active: [], coveredThrough: null, morning })).toBeNull();
    // Five minutes of use every 25 minutes, all night.
    const busy = Array.from({ length: 40 }, (_, i) => {
      const start = t(19, 19, 0) + i * 25 * 60_000;
      return { start, end: start + 5 * 60_000 };
    });
    expect(estimateSleep({ active: busy, coveredThrough: t(20, 12), morning })).toBeNull();
  });

  it("counts a quiet stretch up to noon once the report reaches noon", () => {
    const sleep = estimateSleep({ active: [span(20, 1, 0, 10)], coveredThrough: t(20, 13), morning });
    expect(sleep!.end.getTime()).toBe(t(20, 12));
  });
});

describe("foldDeviceBatches + macBlocks", () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);
  const activity = foldDeviceBatches([
    {
      device: "mac",
      from: at(8),
      through: at(13),
      active: [],
      sessions: [
        { app: "Claude", start: at(9, 0), end: at(10, 0) },
        { app: "Chrome", start: at(10, 0), end: at(10, 20) },
        { app: "Claude", start: at(10, 25), end: at(11, 5) },
        { app: "Messages", start: at(12, 30), end: at(12, 33) },
      ],
    },
    // A re-send of the same session doesn't double it.
    { device: "mac", from: at(8), through: at(13), active: [], sessions: [{ app: "Claude", start: at(9, 0), end: at(10, 0) }] },
    { device: "iphone", from: at(0), through: at(12, 45), sessions: [], active: [{ start: at(7, 0), end: at(7, 10) }] },
  ]);

  it("keeps each device's coverage and merges use across devices", () => {
    expect(activity.macThrough).toBe(at(13).getTime());
    expect(activity.phoneThrough).toBe(at(12, 45).getTime());
    expect(activity.mac).toHaveLength(4);
    expect(activity.active[0]).toEqual({ start: at(7, 0).getTime(), end: at(7, 10).getTime() });
  });

  it("groups Mac use into sittings and drops short ones", () => {
    const blocks = macBlocks(activity.mac, at(0), at(23, 59));
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.start).toEqual(at(9, 0));
    expect(blocks[0]!.end).toEqual(at(11, 5));
    expect(blocks[0]!.minutes).toBe(120);
    expect(macAppsLine(blocks[0]!)).toBe("Claude 1h 40m, Chrome 20m");
    expect(macAppNames(blocks[0]!)).toBe("Claude, Chrome");
  });
});

describe("believableNight", () => {
  const night = (asleepMinutes: number) => ({ start: new Date(0), end: new Date(1), asleepMinutes, wakeUps: 0 });
  it("won't call a phone left alone all morning a night's sleep", () => {
    expect(believableNight(night(480))?.asleepMinutes).toBe(480);
    expect(believableNight(night(780))).toBeNull();
    expect(believableNight(null)).toBeNull();
  });
});
