import { describe, expect, it } from "vitest";
import { planReminders, taskFromReminder, type PhoneReminder } from "@/lib/phone-reminders";

const reminder = (id: string, extra: Partial<PhoneReminder> = {}): PhoneReminder => ({
  id,
  title: `Task ${id}`,
  completed: false,
  repeats: false,
  alerts: false,
  ...extra,
});

describe("planReminders", () => {
  it("copies new open reminders once, and leaves repeating and finished ones", () => {
    const plan = planReminders(
      [reminder("a"), reminder("a"), reminder("b", { repeats: true }), reminder("c", { completed: true }), reminder("d", { title: "  " })],
      new Map(),
      new Set(),
    );
    expect(plan.create.map((item) => item.id)).toEqual(["a"]);
    expect(plan.complete).toEqual([]);
  });

  it("ticks off a plain one once copied, keeps one iOS still has to alert for", () => {
    const known = new Map([["a", "t1"], ["b", "t2"], ["c", "t3"]]);
    const plan = planReminders([reminder("a"), reminder("b", { dueOn: "2026-12-23" }), reminder("c", { alerts: true })], known, new Set(["t1", "t2", "t3"]));
    expect(plan).toEqual({ create: [], finish: [], complete: ["a"] });
  });

  it("finishing in one app finishes in the other", () => {
    const known = new Map([["a", "t1"], ["b", "t2"]]);
    const plan = planReminders([reminder("a", { alerts: true, completed: true }), reminder("b", { alerts: true })], known, new Set(["t1"]));
    expect(plan).toEqual({ create: [], finish: ["t1"], complete: ["b"] });
  });

  it("does not finish a task because Aucosto itself ticked off the copy", () => {
    const plan = planReminders([reminder("a", { completed: true })], new Map([["a", "t1"]]), new Set(["t1"]));
    expect(plan).toEqual({ create: [], finish: [], complete: [] });
  });
});

describe("taskFromReminder", () => {
  it("keeps the day and says when the phone will alert", () => {
    expect(taskFromReminder(reminder("a", { title: " Call dentist ", dueOn: "2026-12-23", dueTime: "17:05" }))).toEqual({
      title: "Call dentist",
      notes: "iPhone reminder at 5:05 PM",
      startOn: "2026-12-23",
    });
    expect(taskFromReminder(reminder("a", { notes: "ask about x-rays" }))).toEqual({ title: "Task a", notes: "ask about x-rays", startOn: null });
  });
});
