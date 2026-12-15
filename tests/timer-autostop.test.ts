import { describe, expect, it } from "vitest";
import type { TimerCheck } from "@/lib/learned-durations";
import {
  AUTO_STOP_NOTE,
  autoStopAt,
  autoStopDecision,
  autoStopNotes,
  guessedEnd,
} from "@/lib/timer-autostop";

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 14, h, m));

// Dec 14: a work timer started 8:30 AM PT (16:30Z), linked to a 9:00–11:45
// block (165 min). Check time = start + 165 + 15 = 19:30Z.
const planCheck: TimerCheck = { checkAt: at(19, 30), reason: "plan", plannedMinutes: 165, usualMinutes: null };
const start = at(16, 30);
const blockEnd = at(19, 45);

describe("autoStopDecision", () => {
  it("waits an hour past the check time", () => {
    expect(autoStopAt(planCheck).toISOString()).toBe(at(20, 30).toISOString());
    expect(
      autoStopDecision({ check: planCheck, startedAt: start, plannedEndsAt: blockEnd, snoozeUntil: null, now: at(20, 29) }),
    ).toEqual({ stop: false });
  });

  it("stops at the block's planned end once the hour is up", () => {
    const decision = autoStopDecision({
      check: planCheck,
      startedAt: start,
      plannedEndsAt: blockEnd,
      snoozeUntil: null,
      now: at(20, 30),
    });
    expect(decision).toEqual({ stop: true, endAt: blockEnd });
  });

  it("a Keep going pushes the stop back", () => {
    const snoozeUntil = at(21, 0);
    expect(
      autoStopDecision({ check: planCheck, startedAt: start, plannedEndsAt: blockEnd, snoozeUntil, now: at(21, 30) }),
    ).toEqual({ stop: false });
    expect(
      autoStopDecision({ check: planCheck, startedAt: start, plannedEndsAt: blockEnd, snoozeUntil, now: at(22, 0) }).stop,
    ).toBe(true);
  });

  it("an old snooze before the check time changes nothing", () => {
    expect(autoStopAt(planCheck, at(17, 0)).toISOString()).toBe(at(20, 30).toISOString());
  });
});

describe("guessedEnd", () => {
  it("uses the planned length when the block ended before the timer began", () => {
    const end = guessedEnd({ check: planCheck, startedAt: start, plannedEndsAt: at(10, 0), now: at(23, 0) });
    expect(end.toISOString()).toBe(at(19, 15).toISOString());
  });

  it("uses the usual length with history", () => {
    const check: TimerCheck = { checkAt: at(18, 0), reason: "history", plannedMinutes: null, usualMinutes: 72 };
    expect(guessedEnd({ check, startedAt: start, plannedEndsAt: null, now: at(23, 0) }).toISOString()).toBe(
      at(17, 42).toISOString(),
    );
  });

  it("uses the 4-hour mark with nothing to go on (a timer left for days)", () => {
    const check: TimerCheck = { checkAt: at(20, 30), reason: "fallback", plannedMinutes: null, usualMinutes: null };
    const end = guessedEnd({ check, startedAt: start, plannedEndsAt: null, now: new Date(Date.UTC(2026, 11, 27)) });
    expect(end.toISOString()).toBe(at(20, 30).toISOString());
  });

  it("never lands after now", () => {
    const end = guessedEnd({ check: planCheck, startedAt: start, plannedEndsAt: blockEnd, now: at(19, 0) });
    expect(end.toISOString()).toBe(at(19, 0).toISOString());
  });
});

describe("autoStopNotes", () => {
  it("marks the entry as a guess so it never teaches learned durations", () => {
    expect(autoStopNotes(null)).toBe(AUTO_STOP_NOTE);
    expect(autoStopNotes("Spec review")).toBe(`Spec review\n${AUTO_STOP_NOTE}`);
    expect(AUTO_STOP_NOTE).toContain("(est.)");
  });
});
