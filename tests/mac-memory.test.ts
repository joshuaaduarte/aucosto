import { describe, expect, it } from "vitest";
import {
  MAC_RULE_NOTE,
  answersFrom,
  dayPart,
  foldMacRules,
  rememberedAnswer,
  ruleDays,
  ruleFor,
  ruleScope,
  ruleScopeLabel,
  withRemembered,
  type MacRule,
  type MacSession,
} from "@/lib/mac-memory";

// December 2026: the 14th is a Monday, the 19th a Saturday.
const d = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const use = (app: string, day: number, h: number, minutes: number): MacSession => ({
  app,
  start: d(day, h).getTime(),
  end: d(day, h).getTime() + minutes * 60_000,
});
const entry = (label: string, day: number, h: number, minutes: number, notes: string | null = null) => ({
  label,
  category: "work",
  notes,
  startedAt: d(day, h),
  endedAt: new Date(d(day, h).getTime() + minutes * 60_000),
});
const stretch = (day: number, h: number, minutes: number) => ({ start: d(day, h), end: new Date(d(day, h).getTime() + minutes * 60_000) });

describe("answersFrom", () => {
  it("reads an entry over Mac use as an answer, and skips the rest", () => {
    const sessions = [use("Claude", 14, 6, 60), use("Claude", 15, 6, 10), use("Claude", 16, 6, 60)];
    const answers = answersFrom(
      [
        entry("Dash work", 14, 6, 60),
        entry("Reading", 15, 6, 60), // 10 minutes of Mac use only
        entry("Dash", 16, 6, 60, MAC_RULE_NOTE), // a rule's own log teaches nothing
        { ...entry("Dash", 14, 6, 60), endedAt: null },
      ],
      sessions,
    );
    expect(answers.map((answer) => answer.key)).toEqual(["dash"]);
    expect(answers[0]!.apps.get("Claude")).toBe(1);
  });
});

describe("rememberedAnswer", () => {
  const mornings = [use("Claude", 14, 6, 60), use("Claude", 15, 6, 60), use("Claude", 16, 6, 60)];
  const dash = [entry("Dash", 14, 6, 60), entry("Dash", 15, 6, 60)];

  it("offers what similar stretches were called", () => {
    expect(rememberedAnswer(stretch(16, 6, 60), mornings, answersFrom(dash, mornings))).toEqual({ label: "Dash", category: "work", days: 2 });
  });

  it("needs two different days", () => {
    const once = answersFrom([entry("Dash", 14, 6, 30), { ...entry("Dash", 14, 6, 30), startedAt: d(14, 6, 30), endedAt: d(14, 7) }], mornings);
    expect(once).toHaveLength(2);
    expect(rememberedAnswer(stretch(16, 6, 60), mornings, once)).toBeNull();
  });

  it("stays quiet when answers disagree", () => {
    const sessions = [...mornings, use("Claude", 17, 6, 60), use("Claude", 18, 6, 60)];
    const mixed = answersFrom([...dash, entry("Aucosto", 17, 6, 60), entry("Aucosto", 18, 6, 60)], sessions);
    expect(rememberedAnswer({ start: d(16, 6), end: d(16, 7) }, sessions, mixed)).toBeNull();
  });

  it("tells hours and apps apart", () => {
    const sessions = [...mornings, use("Claude", 16, 20, 60), use("Steam", 17, 6, 60)];
    const answers = answersFrom(dash, sessions);
    expect(rememberedAnswer(stretch(16, 20, 60), sessions, answers)).toBeNull();
    expect(rememberedAnswer(stretch(17, 6, 60), sessions, answers)).toBeNull();
  });
});

describe("withRemembered", () => {
  const plan = { label: "Aucosto", category: null, projectId: null, why: "planned then" };
  const commits = { label: "Portal", category: null, projectId: "p", why: "3 commits" };
  const mine = { label: "Dash", category: "work", days: 3 };

  it("sits after the plan and before commits", () => {
    const labels = (rows: { label: string }[]) => rows.map((row) => row.label);
    expect(labels(withRemembered([plan, commits], mine, { planned: true, projectId: "d" }))).toEqual(["Aucosto", "Dash"]);
    expect(labels(withRemembered([commits], mine, { planned: false, projectId: "d" }))).toEqual(["Dash", "Portal"]);
  });

  it("joins the reason when both agree", () => {
    const rows = withRemembered([{ ...plan, label: "Dash" }], mine, { planned: true, projectId: null });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.why).toBe("planned then, your answer on 3 days like this");
  });
});

describe("always rules", () => {
  const sessions = [use("Claude", 16, 6, 40), use("Chrome", 16, 7, 10)];
  const rule: MacRule = { key: "Claude|morning|weekday", app: "Claude", part: "morning", weekend: false, label: "Dash", category: "work", setAt: d(15, 12) };

  it("covers the main app, part of day and kind of day", () => {
    const scope = ruleScope(stretch(16, 6, 70), sessions)!;
    expect(scope.key).toBe("Claude|morning|weekday");
    expect(ruleScopeLabel(scope)).toBe("Claude on weekday mornings");
    expect([dayPart(d(16, 3)), dayPart(d(16, 12)), dayPart(d(16, 17))]).toEqual(["evening", "afternoon", "evening"]);
  });

  it("steps aside when the plan names something else", () => {
    expect(ruleFor(stretch(16, 6, 70), sessions, [rule], null)).toBe(rule);
    expect(ruleFor(stretch(16, 6, 70), sessions, [rule], "Dash work")).toBe(rule);
    expect(ruleFor(stretch(16, 6, 70), sessions, [rule], "Taxes")).toBeNull();
  });

  it("newest event wins and a stopped rule is gone", () => {
    const set = (label: string, day: number) => ({ refId: rule.key, meta: { ...rule, label }, at: d(day, 9), stopped: false });
    expect(foldMacRules([set("Dash", 14), set("Aucosto", 15)]).map((item) => item.label)).toEqual(["Aucosto"]);
    expect(foldMacRules([set("Dash", 14), { refId: rule.key, meta: null, at: d(15, 9), stopped: true }])).toEqual([]);
    expect(foldMacRules([{ refId: "x", meta: { app: 1 }, at: d(15, 9), stopped: false }])).toEqual([]);
  });

  it("goes through finished, fully reported days once, from the day it was set", () => {
    const days = (macThrough: Date | null, done: string[] = []) =>
      ruleDays({ rules: [rule], doneDays: new Set(done), macThrough: macThrough?.getTime() ?? null, now: d(17, 8) }).map((day) => day.getDate());
    expect(days(d(17, 7))).toEqual([15, 16]);
    expect(days(d(16, 20))).toEqual([15]);
    expect(days(d(17, 7), ["2026-12-15"])).toEqual([16]);
    expect(days(null)).toEqual([]);
  });
});
