import { describe, expect, it } from "vitest";
import { streakDayKey } from "@/lib/app-streak";
import {
  buildMilestones,
  buildSharedWeek,
  buildWinsWeek,
  buildYearGrid,
  CHALLENGE_STARTED_EVENT,
  CHALLENGE_STOPPED_EVENT,
  accountedDayKeys,
  challengeDaysSoFar,
  challengeLine,
  challengeProgress,
  challengesFromEvents,
  currentChallenge,
  longestDayRun,
  milestoneLine,
  newChallenge,
  ordinal,
  sharedWeekLine,
  showUpDaysFromRows,
  winKeys,
  winsLine,
  type WinEvent,
} from "@/lib/game";

// Thursday 26 Nov 2026, 10:30 am local. This week runs Mon 23 – Sun 29.
const NOW = new Date(2026, 10, 26, 10, 30);
const ME = "me";

function at(offsetDays: number, hour = 9): Date {
  return new Date(2026, 10, 26 + offsetDays, hour);
}
function key(offsetDays: number): string {
  return streakDayKey(at(offsetDays, 12));
}
function win(type: string, offsetDays: number, extra: Partial<WinEvent> = {}): WinEvent {
  return { userId: ME, type, at: at(offsetDays), meta: null, refId: null, ...extra };
}

describe("winKeys", () => {
  it("counts a habit once per day and a reflection once per day", () => {
    const wins = winKeys(
      [
        win("habit.logged", 0, { refId: "h1" }),
        win("habit.logged", 0, { refId: "h1" }),
        win("habit.logged", 0, { refId: "h2" }),
        win("reflect.saved", 0),
        win("reflect.saved", 0),
        win("do.completed", 0, { refId: "t1" }),
      ],
      ME,
    );
    expect(wins).toHaveLength(4);
  });

  it("skips starts, other people's writes, but keeps an agent logging for the person", () => {
    const wins = winKeys(
      [
        win("do.created", 0, { refId: "t1" }),
        win("habit.logged", 0, { refId: "h1", meta: { actorUserId: "ana" } }),
        win("habit.logged", 0, { refId: "h2", userId: "someone" }),
        win("do.completed", 0, { refId: "t2", meta: { via: "agent" } }),
      ],
      ME,
    );
    expect(wins).toHaveLength(1);
  });
});

describe("buildWinsWeek", () => {
  it("compares this week so far with the usual at the same point", () => {
    const events: WinEvent[] = [
      // This week (Mon–Thu morning): 3 wins.
      win("do.completed", -3, { refId: "a" }),
      win("do.completed", -2, { refId: "b" }),
      win("do.completed", 0, { refId: "c" }),
      // Last week by Thursday 10:30: 2 wins, plus 3 later that week.
      win("do.completed", -10, { refId: "d" }),
      win("do.completed", -7, { refId: "e" }),
      win("do.completed", -6, { refId: "f" }),
      win("do.completed", -5, { refId: "g" }),
      win("do.completed", -4, { refId: "h" }),
    ];
    const wins = buildWinsWeek({ events, personId: ME, now: NOW, windowWeeks: 12 });
    expect(wins.thisWeek).toBe(3);
    // (2 + 0 + 0 + 0) / 4 rounds to 1.
    expect(wins.usualByNow).toBe(1);
    expect(wins.bestWeek).toBe(5);
    expect(wins.isBest).toBe(false);
    expect(winsLine(wins)).toBe("3 finished this week · 2 ahead of your usual");
  });

  it("calls a new best week and never scolds when behind", () => {
    const best = buildWinsWeek({
      events: [win("do.completed", -1, { refId: "a" }), win("do.completed", 0, { refId: "b" }), win("do.completed", -8, { refId: "c" })],
      personId: ME,
      now: NOW,
      windowWeeks: 12,
    });
    expect(winsLine(best)).toBe("2 finished this week · best week yet");

    const behind = buildWinsWeek({
      events: [1, 2, 3, 4].flatMap((w) =>
        [0, 1, 2, 3].map((d) => win("do.completed", -7 * w - d, { refId: `${w}-${d}` })),
      ),
      personId: ME,
      now: NOW,
      windowWeeks: 12,
    });
    expect(behind.thisWeek).toBe(0);
    expect(winsLine(behind)).toBe("0 finished this week · your usual by Thursday is 4");
  });

  it("shows just the count with no history", () => {
    const wins = buildWinsWeek({ events: [win("do.completed", 0, { refId: "a" })], personId: ME, now: NOW, windowWeeks: 12 });
    expect(winsLine(wins)).toBe("1 finished this week");
  });
});

describe("milestones", () => {
  it("celebrates only on the day it is reached", () => {
    expect(milestoneLine(buildMilestones(30, true))).toBe("🎉 30th day showing up");
    expect(milestoneLine(buildMilestones(30, false))).toBeNull();
    expect(milestoneLine(buildMilestones(31, true))).toBeNull();
    expect(buildMilestones(31, true).next).toEqual({ at: 66, left: 35 });
  });

  it("writes ordinals", () => {
    expect(["1", "2", "3", "11", "12", "22", "100", "113"].map((n) => ordinal(Number(n)))).toEqual([
      "1st", "2nd", "3rd", "11th", "12th", "22nd", "100th", "113th",
    ]);
  });

  it("rebuilds show-up days from grouped rows with the streak's rules", () => {
    const days = showUpDaysFromRows(
      [
        { userId: ME, type: "habit.logged", day: "2026-11-20", via: null, actor: null },
        { userId: ME, type: "calendar.created", day: "2026-11-21", via: "agent", actor: null },
        { userId: ME, type: "time.logged", day: "2026-11-22", via: "agent", actor: null },
        { userId: "house", type: "home.task_done", day: "2026-11-23", via: null, actor: ME },
        { userId: ME, type: "habit.health_synced", day: "2026-11-24", via: null, actor: null },
      ],
      ME,
    );
    expect([...days].sort()).toEqual(["2026-11-20", "2026-11-22", "2026-11-23"]);
  });
});

describe("year grid + longest run", () => {
  it("lays out Monday-first weeks ending this week", () => {
    const grid = buildYearGrid({ activeDays: new Set([key(0)]), restDays: new Set([key(-1)]), now: NOW, weeks: 2 });
    expect(grid).toHaveLength(2);
    expect(grid[1]![0]!.key).toBe(key(-3));
    expect(grid[1]![3]!.state).toBe("done");
    expect(grid[1]![2]!.state).toBe("rest");
    expect(grid[1]![4]!.state).toBe("future");
  });

  it("lets rest days bridge a run without adding to it", () => {
    const active = new Set([key(-5), key(-4), key(-2), key(-1), key(1)]);
    expect(longestDayRun(active, new Set([key(-3)]))).toBe(4);
    expect(longestDayRun(active, new Set())).toBe(2);
  });
});

describe("challenges", () => {
  const started = (id: string, offset: number, meta: Record<string, unknown> = {}) => ({
    type: CHALLENGE_STARTED_EVENT,
    at: at(offset),
    meta: { id, kind: "habit", habitId: "bed", title: "Bed by 9", target: 6, startDay: key(offset), ...meta },
  });

  it("replays start and stop events", () => {
    const list = challengesFromEvents([
      started("a", -10),
      { type: CHALLENGE_STOPPED_EVENT, at: at(-9), meta: { id: "a" } },
      started("b", -2),
    ]);
    expect(list.map((c) => [c.id, c.stopped])).toEqual([["a", true], ["b", false]]);
    expect(list[1]!.endDay).toBe(key(4));
    expect(currentChallenge(list, NOW)?.id).toBe("b");
  });

  it("stays on Today for two days after it ends, then goes", () => {
    const list = challengesFromEvents([started("a", -8)]);
    expect(currentChallenge(list, NOW)?.id).toBe("a");
    const later = challengesFromEvents([started("a", -9)]);
    expect(currentChallenge(later, NOW)).toBeNull();
  });

  it("counts progress and words a miss without failure", () => {
    const [c] = challengesFromEvents([started("b", -2)]);
    const running = challengeProgress(c!, new Set([key(-2), key(-1)]), NOW);
    expect(running.done).toBe(2);
    expect(running.dayNumber).toBe(3);
    expect(running.daysLeft).toBe(4);
    expect(running.status).toBe("running");
    expect(running.reachable).toBe(true);
    expect(challengeLine(running)).toBe("Bed by 9 · 2 of 6 days · ends Mon");

    const [old] = challengesFromEvents([started("a", -8)]);
    const ended = challengeProgress(old!, new Set([key(-8), key(-6)]), NOW);
    expect(ended.status).toBe("ended");
    expect(challengeLine(ended)).toBe("Bed by 9: 2 of 7 days kept");
    expect(challengeLine(ended)).not.toMatch(/fail|lost|broke/i);

    const won = challengeProgress(old!, new Set([-8, -7, -6, -5, -4, -3].map(key)), NOW);
    expect(won.status).toBe("won");
    expect(challengeLine(won)).toBe("Bed by 9: done, 6 of 7 days 🏆");
  });

  it("counts accounted days at 80%, and today only once it is over", () => {
    const pct = new Map([[key(-2), 80], [key(-1), 79], [key(0), 100]]);
    expect(accountedDayKeys(pct, NOW)).toEqual(new Set([key(-2)]));
    const [c] = challengesFromEvents([
      {
        type: CHALLENGE_STARTED_EVENT,
        at: at(-2),
        meta: { id: "a", kind: "accounted", title: "80% of the day accounted for", target: 7, startDay: key(-2) },
      },
    ]);
    expect(c!.kind).toBe("accounted");
    expect(challengeDaysSoFar(c!, NOW)).toEqual([key(-2), key(-1), key(0)]);
    const progress = challengeProgress(c!, accountedDayKeys(pct, NOW), NOW, 67);
    expect(progress).toMatchObject({ done: 1, doneToday: false, status: "running" });
    expect(challengeLine(progress)).toMatch(/· 1 of 7 days · ends \w+ · today 67% so far$/);
  });

  it("validates new challenges", () => {
    expect(newChallenge({ id: "x", kind: "habit", title: "Run", target: 5, now: NOW }).ok).toBe(false);
    expect(newChallenge({ id: "x", kind: "app", title: "Show up", target: 2, now: NOW }).ok).toBe(false);
    const ok = newChallenge({ id: "x", kind: "habit", habitId: "h", title: " Run ", target: 5, now: NOW });
    expect(ok.ok && ok.meta).toMatchObject({ title: "Run", startDay: key(0), endDay: key(6), target: 5 });
  });
});

describe("shared week", () => {
  it("counts days both showed up so far", () => {
    const week = buildSharedWeek({
      youDays: new Set([key(-3), key(-2), key(0)]),
      partnerDays: new Set([key(-2), key(0), key(-1)]),
      partnerName: "Ana",
      now: NOW,
    });
    expect(week.days).toHaveLength(4);
    expect(week.both).toBe(2);
    expect(sharedWeekLine(week)).toBe("Together 2 days this week · you 3 · Ana 3");
    const none = buildSharedWeek({ youDays: new Set([key(0)]), partnerDays: new Set(), partnerName: "Ana", now: NOW });
    expect(sharedWeekLine(none)).toBe("No shared day yet this week · you 1 · Ana 0");
  });
});
