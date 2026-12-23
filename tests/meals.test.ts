import { describe, expect, it } from "vitest";
import {
  guessMealTags,
  mealFromEntry,
  mealKindAt,
  mealTagLine,
  mealTimeFromClock,
  mealTitle,
  mergeMeals,
  readDrinks,
  readMeals,
  summarizeMeals,
  usualMeals,
  type EatingEntry,
  type LogEvent,
} from "@/lib/meals";

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const event = (id: string, when: Date, refId: string | null, meta: unknown = {}): LogEvent => ({ id, at: when, refId, meta });
const entry = (id: string, label: string, start: Date, minutes: number, category: string | null = "eating"): EatingEntry => ({
  id,
  label,
  category,
  startedAt: start,
  endedAt: new Date(start.getTime() + minutes * 60_000),
});

describe("mealKindAt", () => {
  it("follows the clock", () => {
    expect([at(21, 4, 30), at(21, 10, 29), at(21, 10, 30), at(21, 15, 30), at(21, 18), at(21, 22)].map(mealKindAt)).toEqual([
      "breakfast",
      "breakfast",
      "lunch",
      "snack",
      "dinner",
      "snack",
    ]);
  });
});

describe("guessMealTags", () => {
  it("reads protein, plants and eating out from the words", () => {
    expect(guessMealTags("eggs and toast")).toEqual({ protein: true, plants: false, out: false });
    expect(guessMealTags("Chipotle chicken bowl with guac")).toEqual({ protein: true, plants: true, out: true });
    expect(guessMealTags("pasta")).toEqual({ protein: false, plants: false, out: false });
  });
  it("matches whole words only", () => {
    expect(guessMealTags("eggplant parm").protein).toBe(false);
    expect(guessMealTags("graham crackers").protein).toBe(false);
  });
});

describe("readMeals", () => {
  it("uses the meal's own time, and the newest event per id", () => {
    const logged = [
      event("a", at(21, 9), "meal:1", { at: at(21, 8).toISOString(), text: "eggs", protein: true }),
      event("b", at(21, 10), "meal:1", { at: at(21, 8, 15).toISOString(), text: "eggs and rice", protein: true }),
    ];
    const meals = readMeals(logged, []);
    expect(meals).toHaveLength(1);
    expect(meals[0]).toMatchObject({ text: "eggs and rice", at: at(21, 8, 15), kind: "breakfast", out: null });
  });
  it("drops a removed meal and brings it back when logged again", () => {
    const first = event("a", at(21, 9), "meal:1", {});
    const gone = event("r", at(21, 10), "meal:1");
    expect(readMeals([first], [gone])).toEqual([]);
    expect(readMeals([first, event("b", at(21, 11), "meal:1", {})], [gone])).toHaveLength(1);
  });
  it("reads the old 'I just ate' events, which can be removed by their event id", () => {
    const old = event("evt1", at(20, 12), null, { at: at(20, 12).toISOString() });
    expect(readMeals([old], [])[0]).toMatchObject({ id: "event:evt1", kind: "lunch", text: null, protein: null });
    expect(readMeals([old], [event("r", at(20, 13), "event:evt1")])).toEqual([]);
  });
});

describe("readDrinks", () => {
  it("keeps known drinks in time order", () => {
    const events = [
      event("b", at(21, 9), "drink:2", { drink: "coffee" }),
      event("a", at(21, 8), "drink:1", { drink: "water" }),
      event("c", at(21, 9), "drink:3", { drink: "gin" }),
    ];
    expect(readDrinks(events, []).map((drink) => drink.kind)).toEqual(["water", "coffee"]);
  });
});

describe("mealFromEntry", () => {
  it("reads a stop's entry as a meal eaten out", () => {
    expect(mealFromEntry(entry("1", "Lunch at Chipotle", at(21, 12), 40))).toMatchObject({
      id: "entry:1",
      kind: "lunch",
      text: "Lunch at Chipotle",
      out: true,
      protein: null,
      source: "time",
    });
  });
  it("doesn't call home eating out, and keeps no text for a bare name", () => {
    expect(mealFromEntry(entry("1", "Dinner at home", at(21, 18), 30))?.out).toBeNull();
    expect(mealFromEntry(entry("1", "Eating", at(21, 18), 30))).toMatchObject({ kind: "dinner", text: null });
  });
  it("leaves out coffee, cooking, running timers and other time", () => {
    expect(mealFromEntry(entry("1", "Coffee at Peet's", at(21, 9), 20))).toBeNull();
    expect(mealFromEntry(entry("1", "Cook dinner", at(21, 17), 40))).toBeNull();
    expect(mealFromEntry({ ...entry("1", "Lunch", at(21, 12), 20), endedAt: null })).toBeNull();
    expect(mealFromEntry(entry("1", "Plan lunch meeting", at(21, 9), 20, "work"))).toBeNull();
  });
  it("counts an entry named after a meal in any category", () => {
    expect(mealFromEntry(entry("1", "Lunch with Troy", at(21, 12), 45, "social"))?.kind).toBe("lunch");
  });
});

describe("mergeMeals", () => {
  const lunch = entry("1", "Lunch at Chipotle", at(21, 12), 40);
  const read = (when: Date, id = "meal:1") => readMeals([event("a", when, id, { at: when.toISOString(), text: "bowl" })], []);
  it("counts a logged meal and its time entry once", () => {
    expect(mergeMeals({ logged: read(at(21, 12, 30)), entries: [lunch], removedIds: new Set() })).toHaveLength(1);
    expect(mergeMeals({ logged: read(at(21, 8)), entries: [lunch], removedIds: new Set() })).toHaveLength(2);
  });
  it("lets a change to an entry's meal stand in for it, and respects a removal", () => {
    const changed = mergeMeals({ logged: read(at(21, 12), "entry:1"), entries: [lunch], removedIds: new Set() });
    expect(changed.map((meal) => meal.text)).toEqual(["bowl"]);
    expect(mergeMeals({ logged: [], entries: [lunch], removedIds: new Set(["entry:1"]) })).toEqual([]);
  });
});

describe("usualMeals", () => {
  it("puts meals that fit the hour first, then the most eaten", () => {
    const logged = readMeals(
      [
        event("a", at(18, 8), "meal:1", { text: "Eggs", protein: true }),
        event("b", at(19, 18), "meal:2", { text: "Pasta" }),
        event("c", at(20, 18), "meal:3", { text: "pasta" }),
        event("d", at(20, 8), "meal:4", {}),
      ],
      [],
    );
    expect(usualMeals(logged, at(21, 8)).map((meal) => [meal.text, meal.times])).toEqual([
      ["Eggs", 1],
      ["pasta", 2],
    ]);
    expect(usualMeals(logged, at(21, 18))[0]?.text).toBe("pasta");
  });
});

describe("summarizeMeals", () => {
  it("counts tags only over meals that have them, and the last meal over past days", () => {
    const meals = readMeals(
      [
        event("a", at(20, 8), "meal:1", { text: "eggs", protein: true, plants: false }),
        event("b", at(20, 19), "meal:2", {}),
        event("c", at(21, 7), "meal:3", { protein: false }),
      ],
      [],
    );
    expect(summarizeMeals(meals, ["2026-12-20", "2026-12-21"], "2026-12-21")).toMatchObject({
      meals: 3,
      days: 2,
      perDay: 2,
      protein: { yes: 1, known: 2 },
      plants: { yes: 0, known: 1 },
      out: { yes: 0, known: 0 },
      lastMeal: 19 * 60,
    });
  });
});

describe("words and times", () => {
  it("names meals without repeating themselves", () => {
    expect(mealTitle({ kind: "lunch", text: "Lunch at Chipotle" })).toBe("Lunch at Chipotle");
    expect(mealTitle({ kind: "lunch", text: "salad" })).toBe("Lunch: salad");
    expect(mealTitle({ kind: "snack", text: null })).toBe("Snack");
    expect(mealTagLine({ protein: true, plants: true, out: null })).toBe("Protein, veg or fruit");
    expect(mealTagLine({ protein: false, plants: null, out: null })).toBeNull();
  });
  it("reads a time that hasn't come yet as yesterday's", () => {
    expect(mealTimeFromClock("08:10", at(21, 9))).toEqual(at(21, 8, 10));
    expect(mealTimeFromClock("19:30", at(21, 7))).toEqual(at(20, 19, 30));
    expect(mealTimeFromClock("25:00", at(21, 7))).toBeNull();
  });
});
