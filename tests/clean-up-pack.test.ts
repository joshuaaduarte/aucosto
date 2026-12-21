import { describe, expect, it } from "vitest";
import { LATER_CAP, laterCapMoves, type TidyTask } from "@/lib/do-tidy";
import { autoSourceFor, planHabitTrim, trimHeadline, trimmedIdsFromMeta, type TrimHabit } from "@/lib/habit-trim";
import { isAssistantNote } from "@/lib/reflect";

const day = (n: number) => new Date(2026, 9, n, 12);

function task(id: string, touchedDay: number, extra: Partial<TidyTask> = {}): TidyTask {
  return {
    id,
    lane: "later",
    status: "ready",
    updatedAt: day(touchedDay),
    lastWorkedAt: null,
    createdAt: day(1),
    habitId: null,
    projectId: null,
    ...extra,
  };
}

describe("laterCapMoves", () => {
  it("does nothing until Later is well over the cap", () => {
    const tasks = Array.from({ length: 14 }, (_, i) => task(`t${i}`, i + 1));
    expect(laterCapMoves(tasks)).toEqual([]);
  });

  it("keeps the ten touched most recently and moves the rest to Someday", () => {
    const tasks = Array.from({ length: 20 }, (_, i) => task(`t${i}`, i + 1));
    const moves = laterCapMoves(tasks);
    expect(moves).toHaveLength(20 - LATER_CAP);
    expect(moves.every((move) => move.from === "later" && move.to === "someday")).toBe(true);
    // t0..t9 are the oldest ten.
    expect(new Set(moves.map((move) => move.id))).toEqual(new Set(Array.from({ length: 10 }, (_, i) => `t${i}`)));
  });

  it("never moves dated, repeating, habit, in-play or Now-project tasks, and doesn't count them", () => {
    const plain = Array.from({ length: 15 }, (_, i) => task(`t${i}`, i + 10));
    const guarded = [
      task("due", 1, { dueOn: "2026-12-30" }),
      task("start", 1, { startOn: "2026-12-30" }),
      task("repeat", 1, { repeat: "weekly" }),
      task("habit", 1, { habitId: "h1" }),
      task("doing", 1, { status: "in_progress" }),
      task("now", 1, { projectId: "p-now" }),
      task("next", 1, { lane: "next" }),
    ];
    const moves = laterCapMoves([...guarded, ...plain], { nowProjectIds: new Set(["p-now"]) });
    expect(moves).toHaveLength(5);
    expect(moves.some((move) => guarded.some((row) => row.id === move.id))).toBe(false);
  });
});

function habit(id: string, title: string, strength = 0, extra: Partial<TrimHabit> = {}): TrimHabit {
  return { id, title, strength, completionRate30d: 0, healthMetric: null, createdAt: day(Number(id.slice(1)) || 1), ...extra };
}

describe("planHabitTrim", () => {
  it("makes no offer for a short list", () => {
    expect(planHabitTrim(Array.from({ length: 7 }, (_, i) => habit(`h${i + 1}`, `Habit ${i}`)))).toBeNull();
  });

  it("keeps the ones a device can fill in, then the strongest", () => {
    const habits = [
      habit("h1", "💧 Water"),
      habit("h2", "👟 10,000 steps"),
      habit("h3", "Call friends"),
      habit("h4", "Log meals"),
      habit("h5", "Weigh-in", 6),
      habit("h6", "Meditate", 6),
      habit("h7", "📖 Read", 3),
      habit("h8", "Journal", 6),
      habit("h9", "Prepare for Tomorrow", 3),
    ];
    const plan = planHabitTrim(habits)!;
    expect(plan.keep.map((row) => row.title)).toEqual(["Weigh-in", "Meditate", "👟 10,000 steps", "Journal"]);
    expect(plan.archive).toHaveLength(5);
    expect(plan.keep.find((row) => row.title === "Weigh-in")?.link).toBe("weighIn");
    expect(plan.keep.find((row) => row.title === "Journal")?.link).toBeNull();
    expect(plan.archive.find((row) => row.title === "Log meals")?.why).toBe("not done in the last 30 days");
  });

  it("doesn't offer to link a habit that is linked already", () => {
    const habits = Array.from({ length: 8 }, (_, i) => habit(`h${i + 1}`, `Habit ${i}`));
    habits[0] = habit("h1", "Steps", 0, { healthMetric: "steps" });
    const plan = planHabitTrim(habits)!;
    expect(plan.keep[0]).toMatchObject({ title: "Steps", link: null, why: "fills itself from Apple Health" });
  });

  it("reads names and stored ids", () => {
    expect(autoSourceFor("🏃 Run")?.metric).toBe("workouts");
    expect(autoSourceFor("Prune the roses")).toBeNull();
    expect(trimmedIdsFromMeta({ archivedIds: ["a", 3, "b"] })).toEqual(["a", "b"]);
    expect(trimmedIdsFromMeta(null)).toEqual([]);
    expect(trimHeadline(1)).toBe("1 habit archived.");
    expect(trimHeadline(9)).toBe("9 habits archived.");
  });
});

describe("isAssistantNote", () => {
  const base = { mood: null, wentWell: null, carryForward: null, freeNotes: null };
  it("is a note-only row nobody rated", () => {
    expect(isAssistantNote({ ...base, freeNotes: "Morning health sync Dec 20: nothing new." })).toBe(true);
  });
  it("is not a rated day, a day with his own words, or an empty row", () => {
    expect(isAssistantNote({ ...base, mood: 4, freeNotes: "Good day" })).toBe(false);
    expect(isAssistantNote({ ...base, wentWell: "Shipped it", freeNotes: "note" })).toBe(false);
    expect(isAssistantNote({ ...base, freeNotes: "  " })).toBe(false);
  });
});
