import { describe, expect, it } from "vitest";
import { movesFromMeta, staleMoves, tidyHeadline, type TidyTask } from "@/lib/do-tidy";
import { closeoutOffers, significantWords, titlesMatch } from "@/lib/do-closeout";

const now = new Date("2026-12-09T18:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

function task(overrides: Partial<TidyTask> = {}): TidyTask {
  return {
    id: "t1",
    lane: "next",
    status: "ready",
    updatedAt: daysAgo(40),
    lastWorkedAt: null,
    createdAt: daysAgo(60),
    habitId: null,
    projectId: null,
    ...overrides,
  };
}

describe("staleMoves", () => {
  it("sinks Next after 30 idle days and Later after 90", () => {
    expect(staleMoves([task()], now)).toEqual([{ id: "t1", from: "next", to: "later" }]);
    expect(staleMoves([task({ lane: "later", updatedAt: daysAgo(95), createdAt: daysAgo(100) })], now)).toEqual([
      { id: "t1", from: "later", to: "someday" },
    ]);
    expect(staleMoves([task({ lane: "later", updatedAt: daysAgo(40) })], now)).toEqual([]);
  });

  it("counts recent work as a touch", () => {
    expect(staleMoves([task({ lastWorkedAt: daysAgo(3) })], now)).toEqual([]);
    expect(staleMoves([task({ updatedAt: daysAgo(10) })], now)).toEqual([]);
  });

  it("moves a task left in Today for a week back to Next, a Now project's too", () => {
    const back = [{ id: "t1", from: "today", to: "next" }];
    expect(staleMoves([task({ lane: "today", updatedAt: daysAgo(7) })], now)).toEqual(back);
    expect(staleMoves([task({ lane: "today", projectId: "p" })], now, { nowProjectIds: new Set(["p"]) })).toEqual(back);
    expect(staleMoves([task({ lane: "today", updatedAt: daysAgo(6) })], now)).toEqual([]);
    expect(staleMoves([task({ lane: "today", dueOn: "2026-12-01" })], now)).toEqual([]);
    expect(tidyHeadline([{ to: "next" }, { to: "later" }, { to: "someday" }])).toBe("1 old task moved to Next, 1 to Later and 1 to Someday.");
  });

  it("leaves Someday and busy tasks alone", () => {
    expect(staleMoves([task({ lane: "someday", updatedAt: daysAgo(400) })], now)).toEqual([]);
    for (const status of ["scheduled", "in_progress", "waiting", "done"]) {
      expect(staleMoves([task({ status })], now)).toEqual([]);
    }
    expect(staleMoves([task({ status: "open" })], now)).toHaveLength(1);
  });

  it("skips dated, repeating, habit and Now-project tasks", () => {
    expect(staleMoves([task({ startOn: "2026-12-20" })], now)).toEqual([]);
    expect(staleMoves([task({ dueOn: "2026-12-20" })], now)).toEqual([]);
    expect(staleMoves([task({ repeat: "every week" })], now)).toEqual([]);
    expect(staleMoves([task({ habitId: "h" })], now)).toEqual([]);
    expect(staleMoves([task({ projectId: "p" })], now, { nowProjectIds: new Set(["p"]) })).toEqual([]);
    expect(staleMoves([task({ projectId: "q" })], now, { nowProjectIds: new Set(["p"]) })).toHaveLength(1);
  });

  it("reads moves back from meta and words the headline", () => {
    const moves = movesFromMeta({ moves: [{ id: "a", from: "next", to: "later" }, { id: 3 }, { id: "b", from: "later", to: "someday" }] });
    expect(moves).toHaveLength(2);
    expect(tidyHeadline(moves)).toBe("1 old task moved to Later and 1 to Someday.");
    expect(tidyHeadline([{ to: "later" }, { to: "later" }])).toBe("2 old tasks moved to Later.");
    expect(tidyHeadline([{ to: "someday" }])).toBe("1 old task moved to Someday.");
  });
});

describe("titlesMatch", () => {
  it("matches tracked work to a task with the same meaning", () => {
    expect(titlesMatch("Work (Lucid): process spec sheets", "Review each process spec sheet before lunch")).toBe(true);
    expect(titlesMatch("Call mom", "call mom!")).toBe(true);
  });

  it("does not match on one shared word", () => {
    expect(titlesMatch("Process invoices", "Review each process spec sheet before lunch")).toBe(false);
    expect(titlesMatch("Gym", "Buy gym shoes")).toBe(false);
  });

  it("folds plurals and drops stop words", () => {
    expect(significantWords("Review each of the spec sheets for the studies")).toEqual(["review", "spec", "sheet", "study"]);
  });
});

describe("closeoutOffers", () => {
  const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
  const tasks = [
    { id: "spec", title: "Review each process spec sheet before lunch" },
    { id: "kia", title: "Take the Kia in for an oil change" },
  ];

  it("sums matching entries and keeps the unlinked ones for linking", () => {
    const offers = closeoutOffers(
      [
        { id: "e1", label: "Work (Lucid): process spec sheets", startedAt: at(5), endedAt: at(4), doItemId: null },
        { id: "e2", label: "Process spec sheets", startedAt: at(3), endedAt: at(1.833), doItemId: null },
        { id: "e3", label: "Lunch", startedAt: at(1), endedAt: at(0.5), doItemId: null },
        { id: "e4", label: "Anything", startedAt: at(2), endedAt: null, doItemId: null },
      ],
      tasks,
    );
    expect(offers).toEqual([
      {
        taskId: "spec",
        taskTitle: "Review each process spec sheet before lunch",
        trackedLabel: "Process spec sheets",
        minutes: 130,
        unlinkedEntryIds: ["e1", "e2"],
      },
    ]);
  });

  it("counts entries linked to a task directly, and respects Not yet", () => {
    const entries = [{ id: "e1", label: "Garage", startedAt: at(3), endedAt: at(2), doItemId: "kia" }];
    expect(closeoutOffers(entries, tasks)).toMatchObject([{ taskId: "kia", minutes: 60, unlinkedEntryIds: [] }]);
    expect(closeoutOffers(entries, tasks, { dismissedTaskIds: new Set(["kia"]) })).toEqual([]);
  });

  it("ignores entries linked to tasks not on offer", () => {
    const entries = [{ id: "e1", label: "Process spec sheets", startedAt: at(3), endedAt: at(2), doItemId: "other" }];
    expect(closeoutOffers(entries, tasks)).toEqual([]);
  });
});
