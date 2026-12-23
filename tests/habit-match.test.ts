import { describe, expect, it } from "vitest";
import { habitWindow, matchHabits, type MatchableHabit } from "@/lib/habit-match";

const habit = (id: string, title: string, over: Partial<MatchableHabit> = {}): MatchableHabit => ({
  id,
  title,
  cadence: "daily",
  goalUnit: "check",
  targetCount: 1,
  ...over,
});
const habits = [
  habit("med", "Meditate"),
  habit("jou", "Journal"),
  habit("wei", "Weigh-in"),
  habit("cal", "Call friends"),
  habit("run", "🏃 Run"),
  habit("rea", "📖 Read", { goalUnit: "minutes", targetCount: 10 }),
  habit("str", "🧘 Stretch", { goalUnit: "minutes", targetCount: 15 }),
  habit("wat", "💧 Water", { goalUnit: "count", targetCount: 16 }),
  habit("rev", "🗺️ Weekly review", { cadence: "weekly" }),
];
const ids = (label: string) => matchHabits(label, habits).map((m) => m.habitId);

describe("matchHabits", () => {
  it("matches names logged in real life", () => {
    expect(ids("Meditate")).toEqual(["med"]);
    expect(ids("Meditate (in bed)")).toEqual(["med"]);
    expect(ids("Morning meditation")).toEqual(["med"]);
    expect(ids("Journal (setting up new journal)")).toEqual(["jou"]);
    expect(ids("Wash face + weigh-in")).toEqual(["wei"]);
    expect(ids("Reading")).toEqual(["rea"]);
    expect(ids("Read: Dune")).toEqual(["rea"]);
    expect(ids("Weekly review")).toEqual(["rev"]);
    expect(ids("Meditate, journal and stretch")).toEqual(["med", "jou"]);
  });

  it("leaves lookalikes alone", () => {
    for (const label of ["Call with Troy (Dash)", "Dash: PR reviews", "Run errands", "Process spec sheet review", "Walk Arlo", "Water plants", "Water", ""]) {
      expect(ids(label), label).toEqual([]);
    }
  });

  it("only a whole entry gives its minutes", () => {
    expect(matchHabits("Stretch", habits)).toEqual([{ habitId: "str", whole: true }]);
    expect(ids("Stretch + shower")).toEqual([]);
  });

  it("two habits with one name match nothing", () => {
    expect(matchHabits("Read", [habit("a", "Read"), habit("b", "📖 Reading")])).toEqual([]);
  });
});

describe("habitWindow", () => {
  it("is the local day, or the Monday week for weekly habits", () => {
    const sunday = new Date(2026, 11, 20, 21, 0);
    expect(habitWindow("daily", sunday)).toEqual({ from: new Date(2026, 11, 20), to: new Date(2026, 11, 21) });
    expect(habitWindow("weekly", sunday)).toEqual({ from: new Date(2026, 11, 14), to: new Date(2026, 11, 21) });
  });
});
