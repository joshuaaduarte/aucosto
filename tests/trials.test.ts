import { describe, expect, it } from "vitest";
import { dayKeyDate, localDayKey } from "@/lib/health-trends";
import { compareTrial, openTrial, trialProgress, trialStartDay, trialsFromEvents } from "@/lib/trials";

const day = (offset: number) => localDayKey(dayKeyDate("2026-06-01", offset));
const fill = (from: number, to: number, value: (i: number) => number) => {
  const rows: Array<[string, number]> = [];
  for (let i = from; i < to; i += 1) rows.push([day(i), value(i)]);
  return rows;
};
const trial = { measure: "sleep", startOn: day(0) } as const;
const none = new Set<string>();
const wobble = (i: number) => (Math.abs(i) % 2) * 10;

describe("trials", () => {
  it("calls a clear gain and names its size", () => {
    const values = new Map([...fill(-14, 0, (i) => 400 + wobble(i)), ...fill(0, 14, (i) => 440 + wobble(i))]);
    const result = compareTrial({ trial, values, daysOff: none, today: day(14) });
    expect(result).toMatchObject({ verdict: "better", before: { days: 14 }, during: { days: 14 } });
    expect(result.line).toContain("40m more");
  });

  it("knows less phone time is the good direction", () => {
    const values = new Map([...fill(-14, 0, (i) => 60 + wobble(i)), ...fill(0, 14, (i) => 120 + wobble(i))]);
    expect(compareTrial({ trial: { ...trial, measure: "phone" }, values, daysOff: none, today: day(14) }).verdict).toBe("worse");
  });

  it("won't call a gap your days have anyway", () => {
    const values = new Map([...fill(-14, 0, (i) => 300 + (Math.abs(i) % 2) * 200), ...fill(0, 14, (i) => 320 + (i % 2) * 200)]);
    expect(compareTrial({ trial, values, daysOff: none, today: day(14) }).verdict).toBe("luck");
  });

  it("leaves out days off, today and anything after the two weeks", () => {
    const values = new Map([...fill(-28, 0, () => 400), ...fill(0, 20, () => 450)]);
    const daysOff = new Set([day(-1), day(-2), day(3)]);
    const mid = compareTrial({ trial, values, daysOff, today: day(6) });
    expect(mid.before.days).toBe(14);
    expect(mid.during.days).toBe(5);
    expect(mid.verdict).toBe("short");
    expect(compareTrial({ trial, values, daysOff, today: day(20) }).during.days).toBe(13);
  });

  it("counts days and says when it's over", () => {
    expect(trialProgress(trial, day(-1))).toEqual({ day: 0, over: false });
    expect(trialProgress(trial, day(0))).toEqual({ day: 1, over: false });
    expect(trialProgress(trial, day(13))).toEqual({ day: 14, over: false });
    expect(trialProgress(trial, day(14)).over).toBe(true);
  });

  it("starts sleep ideas with tomorrow's night", () => {
    expect(trialStartDay("sleep", dayKeyDate(day(0), 0, 8))).toBe(day(1));
    expect(trialStartDay("steps", dayKeyDate(day(0), 0, 8))).toBe(day(0));
    expect(trialStartDay("steps", dayKeyDate(day(0), 0, 15))).toBe(day(1));
  });

  it("reads one open trial and lets a decision be undone", () => {
    const at = (n: number) => new Date(2026, 5, 1, n);
    const events = [
      { type: "trial.started", refId: "a", meta: { idea: "Walk", measure: "steps", startOn: day(0) }, at: at(1) },
      { type: "trial.closed", refId: "a", meta: { decision: "keep", line: "500 more" }, at: at(2) },
    ];
    expect(openTrial(trialsFromEvents(events))).toBeNull();
    expect(trialsFromEvents(events)[0]).toMatchObject({ decision: "keep", line: "500 more" });
    expect(openTrial(trialsFromEvents([...events, { type: "trial.reopened", refId: "a", meta: null, at: at(3) }]))?.id).toBe("a");
  });
});
