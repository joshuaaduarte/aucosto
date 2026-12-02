import { describe, expect, it } from "vitest";
import {
  DURATION_MINIMUMS,
  durationKey,
  findDurationStat,
  formatMinutes,
  median,
  overrunPushCopy,
  percentile,
  sessionExclusion,
  suggestedMinutes,
  summarizeDurations,
  timerCheck,
  timerCheckLine,
  type DurationSession,
} from "@/lib/learned-durations";

const now = new Date("2026-12-02T15:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

function session(overrides: Partial<DurationSession> = {}): DurationSession {
  return {
    key: "dash",
    label: "Dash work",
    startedAt: daysAgo(1),
    actualMinutes: 80,
    plannedMinutes: 60,
    estimated: false,
    confirmedAsPlanned: false,
    ...overrides,
  };
}

function sessions(minutes: number[], overrides: Partial<DurationSession> = {}) {
  return minutes.map((actualMinutes, index) =>
    session({ actualMinutes, startedAt: daysAgo(index + 1), ...overrides }),
  );
}

describe("durationKey", () => {
  it("groups variants of the same block", () => {
    expect(durationKey("Dash work")).toBe("dash");
    expect(durationKey("Dash work (evening)")).toBe("dash");
    expect(durationKey("Dash: PR reviews, Slack setup")).toBe("dash");
    expect(durationKey("Process specs: send out for updates")).toBe("process specs");
    expect(durationKey("Breakfast + pack lunch")).toBe("breakfast pack lunch");
    expect(durationKey("Walk Arlo")).toBe("walk arlo");
  });
  it("never empties a one-word title", () => {
    expect(durationKey("Work")).toBe("work");
  });
});

describe("sessionExclusion", () => {
  it("counts a normal session", () => {
    expect(sessionExclusion(session(), now)).toBeNull();
  });
  it("skips guessed times and one-tap confirmations", () => {
    expect(sessionExclusion(session({ estimated: true }), now)).toBe("estimated");
    expect(sessionExclusion(session({ confirmedAsPlanned: true }), now)).toBe(
      "confirmed as planned",
    );
  });
  it("skips mis-taps, forgotten timers and old sessions", () => {
    expect(sessionExclusion(session({ actualMinutes: 3 }), now)).toBe("too short");
    expect(sessionExclusion(session({ actualMinutes: 181, plannedMinutes: 60 }), now)).toBe(
      "forgotten timer",
    );
    expect(
      sessionExclusion(session({ actualMinutes: 9 * 60, plannedMinutes: null }), now),
    ).toBe("forgotten timer");
    expect(sessionExclusion(session({ startedAt: daysAgo(91) }), now)).toBe("too old");
  });
});

describe("median and percentile", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it("uses nearest rank", () => {
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 80)).toBe(80);
    expect(percentile([5], 80)).toBe(5);
    expect(percentile([], 80)).toBeNull();
  });
});

describe("summarizeDurations and the data minimums", () => {
  it("stays in learning mode below the minimum", () => {
    const [stat] = summarizeDurations(sessions([70, 80, 90, 85]), now);
    expect(stat).toMatchObject({ status: "learning", measured: 4, needed: 1, usualMinutes: null });
    expect(stat!.safeMinutes).toBeNull();
    expect(stat!.historyAlertReady).toBe(false);
  });

  it("uses the median once the minimum is met", () => {
    const [stat] = summarizeDurations(sessions([70, 80, 90, 85, 75]), now);
    expect(stat).toMatchObject({ status: "ready", usualMinutes: 80, plannedMinutes: 60 });
    expect(stat!.overPlanPct).toBe(33);
    expect(stat!.historyAlertReady).toBe(false);
  });

  it("only counts real sessions toward the minimum", () => {
    const input = [
      ...sessions([70, 80, 90, 85]),
      session({ actualMinutes: 60, estimated: true }),
      session({ actualMinutes: 60, confirmedAsPlanned: true }),
    ];
    const [stat] = summarizeDurations(input, now);
    expect(stat).toMatchObject({ status: "learning", measured: 4, excluded: 2 });
  });

  it("turns on history checks at 8 and the safe estimate at 10", () => {
    const eight = summarizeDurations(sessions([60, 62, 64, 66, 68, 70, 72, 74]), now)[0]!;
    expect(eight.historyAlertReady).toBe(true);
    expect(eight.safeMinutes).toBeNull();
    const ten = summarizeDurations(
      sessions([60, 62, 64, 66, 68, 70, 72, 74, 76, 78]),
      now,
    )[0]!;
    expect(ten.safeMinutes).toBe(74);
    expect(DURATION_MINIMUMS).toEqual({ usual: 5, historyAlert: 8, safe: 10 });
  });

  it("labels a group by its most recent name", () => {
    const stats = summarizeDurations(
      [
        session({ label: "Dash work", startedAt: daysAgo(3) }),
        session({ label: "Dash: PR reviews", startedAt: daysAgo(1) }),
      ],
      now,
    );
    expect(stats[0]!.label).toBe("Dash: PR reviews");
    expect(findDurationStat(stats, "Dash work (evening)")?.key).toBe("dash");
  });
});

describe("suggestedMinutes", () => {
  it("falls back to the plan while learning", () => {
    const [stat] = summarizeDurations(sessions([70, 80]), now);
    expect(suggestedMinutes(stat, 60)).toEqual({ minutes: 60, source: "plan" });
  });
  it("uses the usual length, or the safe one for buffers", () => {
    const [stat] = summarizeDurations(
      sessions([60, 62, 64, 66, 68, 70, 72, 74, 76, 78]),
      now,
    );
    expect(suggestedMinutes(stat, 60)).toEqual({ minutes: 69, source: "history" });
    expect(suggestedMinutes(stat, 60, { safe: true })).toEqual({ minutes: 74, source: "safe" });
  });
});

describe("timerCheck", () => {
  const startedAt = new Date("2026-12-02T17:20:00Z");
  const minutesAfter = (date: Date) => (date.getTime() - startedAt.getTime()) / 60_000;

  it("asks 15 minutes past the planned length", () => {
    const check = timerCheck({ startedAt, plannedMinutes: 60, stat: undefined });
    expect(check.reason).toBe("plan");
    expect(minutesAfter(check.checkAt)).toBe(75);
    expect(timerCheckLine(check)).toBe("You planned 1h.");
  });

  it("asks sooner when history says it usually runs short", () => {
    const [stat] = summarizeDurations(sessions([40, 40, 40, 40, 40, 40, 40, 40]), now);
    const check = timerCheck({ startedAt, plannedMinutes: 60, stat });
    expect(check.reason).toBe("history");
    expect(minutesAfter(check.checkAt)).toBe(50);
    expect(timerCheckLine(check)).toBe("It usually takes 40m.");
  });

  it("ignores history below the alert minimum", () => {
    const [stat] = summarizeDurations(sessions([40, 40, 40, 40, 40]), now);
    const check = timerCheck({ startedAt, plannedMinutes: 60, stat });
    expect(check.reason).toBe("plan");
    expect(check.usualMinutes).toBe(40);
  });

  it("uses history alone for an unplanned timer, else the 4-hour fallback", () => {
    const [stat] = summarizeDurations(sessions([80, 80, 80, 80, 80, 80, 80, 80]), now);
    expect(minutesAfter(timerCheck({ startedAt, plannedMinutes: null, stat }).checkAt)).toBe(100);
    const fallback = timerCheck({ startedAt, plannedMinutes: null, stat: undefined });
    expect(fallback.reason).toBe("fallback");
    expect(minutesAfter(fallback.checkAt)).toBe(240);
    expect(timerCheckLine(fallback)).toBe("");
  });
});

describe("formatMinutes", () => {
  it("formats hours and minutes", () => {
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(60)).toBe("1h");
    expect(formatMinutes(80)).toBe("1h 20m");
  });
});

describe("overrunPushCopy", () => {
  it("names the timer, the time so far and the reason", () => {
    const check = timerCheck({
      startedAt: new Date("2026-12-02T17:20:00Z"),
      plannedMinutes: 60,
      stat: undefined,
    });
    expect(overrunPushCopy({ label: "Process specs", elapsedMinutes: 76, check })).toEqual({
      title: "Still on Process specs?",
      body: "It's been 1h 16m. You planned 1h. Tap to stop it at the right time, or keep going.",
      url: "/app/time",
    });
  });
});
