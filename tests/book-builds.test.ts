// Decide-by dates, the decision log, something new together, your own lines
// on the pause screen, and what comes off before the weekly picks.
import { describe, expect, it } from "vitest";
import { decideByDue, decideByFromEvents } from "@/lib/decide-by";
import { decisionsDue, decisionsFromEvents, guessScore, type Decision } from "@/lib/decisions";
import { ownLineForPause } from "@/lib/own-lines";
import { takeOffRows } from "@/lib/take-off";
import { TOGETHER_STARTERS, togetherFromEvents, togetherView } from "@/lib/together";
import { parseSavedReview, shipMessage, shipOutcome } from "@/lib/weekly-review";

const at = (n: number) => new Date(2026, 5, 1, n);

describe("decide-by dates", () => {
  const set = { type: "project.decide_by_set", refId: "p", meta: { sign: "3 users", on: "2026-06-10" }, at: at(1) };
  const projects = [{ id: "p", name: "Dash" }];
  it("asks from the day on, until answered", () => {
    const rows = decideByFromEvents([set]);
    expect(decideByDue(rows, projects, "2026-06-09")).toHaveLength(0);
    expect(decideByDue(rows, projects, "2026-06-12")).toHaveLength(1);
    expect(decideByDue(rows, [], "2026-06-12")).toHaveLength(0);
    const answered = { type: "project.decide_by_answered", refId: "p", meta: { answer: "happened" }, at: at(2) };
    expect(decideByDue(decideByFromEvents([set, answered]), projects, "2026-06-12")).toHaveLength(0);
    const undone = { ...answered, meta: { answer: null }, at: at(3) };
    expect(decideByDue(decideByFromEvents([set, answered, undone]), projects, "2026-06-12")).toHaveLength(1);
  });
  it("an empty sign clears it", () => {
    expect(decideByFromEvents([set, { ...set, meta: { sign: "", on: null }, at: at(2) }]).size).toBe(0);
  });
});

describe("decision log", () => {
  const logged = { type: "reflect.decision_logged", refId: "d", meta: { decision: "Move", expect: "Home by 6", sure: 80, checkOn: "2026-07-01" }, at: at(1) };
  it("comes due on its day and leaves once checked", () => {
    expect(decisionsDue(decisionsFromEvents([logged]), "2026-06-30")).toHaveLength(0);
    expect(decisionsDue(decisionsFromEvents([logged]), "2026-07-01")).toHaveLength(1);
    const checked = { type: "reflect.decision_checked", refId: "d", meta: { outcome: "partly" }, at: at(2) };
    expect(decisionsDue(decisionsFromEvents([logged, checked]), "2026-07-02")).toHaveLength(0);
    expect(decisionsFromEvents([logged, { type: "reflect.decision_removed", refId: "d", meta: null, at: at(3) }])).toEqual([]);
  });
  it("scores guesses only from five answers", () => {
    const row = (outcome: Decision["outcome"]): Decision => ({ id: "x", decision: "a", expect: "b", sure: 90, checkOn: "2026-01-01", madeAt: at(1), outcome });
    expect(guessScore([row("yes"), row("no"), row("yes"), row("yes")])).toBeNull();
    const score = guessScore([row("yes"), row("no"), row("no"), row("partly"), row("yes"), row(null)]);
    expect(score).toMatchObject({ checked: 5, sure: 90, happened: 50 });
    expect(score!.line).toContain("surer");
  });
});

describe("something new together", () => {
  it("offers your own ideas first and never a done one again", () => {
    const events = [
      { type: "home.together_added", refId: "a", meta: { text: "Kayak" }, at: at(1) },
      { type: "home.together_added", refId: "b", meta: { text: TOGETHER_STARTERS[0] }, at: at(2) },
      { type: "home.together_done", refId: "b", meta: { done: true }, at: at(3) },
    ];
    const view = togetherView(togetherFromEvents(events));
    expect(view.open[0]).toEqual({ id: "a", text: "Kayak" });
    expect(view.open.some((row) => row.text === TOGETHER_STARTERS[0])).toBe(false);
    expect(view.done).toEqual([{ id: "b", text: TOGETHER_STARTERS[0] }]);
    const undone = { type: "home.together_done", refId: "b", meta: { done: false }, at: at(4) };
    expect(togetherView(togetherFromEvents([...events, undone])).done).toEqual([]);
  });
});

describe("your own lines", () => {
  const lines = ["a", "b", "c"].map((id, i) => ({ id, text: id, occurredAt: `2026-01-0${i + 1}T00:00:00Z` }));
  it("takes every other pause and gets through the whole list", () => {
    expect(ownLineForPause({ lines, dayKey: "2026-06-01", pausesToday: 1 })).toBeNull();
    const seen = [0, 2, 4].map((pausesToday) => ownLineForPause({ lines, dayKey: "2026-06-01", pausesToday })!.id);
    expect(new Set(seen).size).toBe(3);
    const daily = ["2026-06-01", "2026-06-02", "2026-06-03"].map((dayKey) => ownLineForPause({ lines, dayKey, pausesToday: 0 })!.id);
    expect(new Set(daily).size).toBe(3);
  });
  it("leaves out long notes", () => {
    expect(ownLineForPause({ lines: [{ id: "x", text: "y".repeat(201), occurredAt: "2026-01-01" }], dayKey: "2026-06-01", pausesToday: 0 })).toBeNull();
  });
});

describe("what comes off", () => {
  const now = new Date(2026, 5, 20);
  const task = (id: string, lane: string, days: number, dated = false) => ({ id, title: id, lane, dated, createdAt: new Date(2026, 5, 20 - days) });
  it("offers the stuck project, the untouched habit and the oldest undated tasks", () => {
    const rows = takeOffRows({
      projects: [
        { id: "p1", name: "Dash", minutes: 90, dated: false },
        { id: "p2", name: "Move", minutes: 0, dated: true },
        { id: "p3", name: "Site", minutes: 0, dated: false },
      ],
      habits: [
        { id: "h1", title: "Read", done: 2, due: 7 },
        { id: "h2", title: "Stretch", done: 0, due: 7 },
      ],
      tasks: [task("new", "today", 1), task("old", "next", 12), task("due", "today", 19, true), task("later", "later", 19)],
      now,
    });
    expect(rows.map((row) => row.id)).toEqual(["p3", "h2", "old"]);
    expect(rows[2]!.why).toBe("Task, on the list 12 days");
  });
  it("never parks the only project", () => {
    expect(takeOffRows({ projects: [{ id: "p", name: "Dash", minutes: 0, dated: false }], habits: [], tasks: [], now })).toEqual([]);
  });
});

describe("someone is expecting it", () => {
  it("keeps the name only with a thing to show", () => {
    const meta = { reviewedWeek: "2026-06-01", forWeek: "2026-06-08", priorities: [], ship: "The demo.", shipTo: " Sam " };
    const review = parseSavedReview(meta, at(1))!;
    expect(shipOutcome(review, new Set())).toEqual({ title: "The demo.", shipped: false, to: "Sam" });
    expect(parseSavedReview({ ...meta, ship: "" }, at(1))!.shipTo).toBeNull();
    expect(shipMessage("The demo.")).toBe("This week I'm going to show you: The demo. If you haven't seen it by Sunday, ask me about it.");
  });
});
