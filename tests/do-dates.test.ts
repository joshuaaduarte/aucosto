import { describe, expect, it } from "vitest";
import {
  addDays,
  dayLabel,
  dueLabel,
  effectiveLane,
  foldDateEvents,
  isDayKey,
  localDayKey,
  nextRepeatDate,
  normalizeRepeat,
  parseTaskDates,
  repeatLabel,
  resolveDatePhrase,
  snoozeChoices,
  todayReason,
} from "@/lib/do-dates";

// Wednesday, December 9 2026, mid-morning local time.
const now = new Date(2026, 11, 9, 10, 0);
const today = "2026-12-09";

describe("day keys", () => {
  it("reads local days and does calendar math", () => {
    expect(localDayKey(now)).toBe(today);
    expect(addDays(today, 30)).toBe("2027-01-08");
    expect(isDayKey("2026-02-30")).toBe(false);
    expect(isDayKey("2026-12-19")).toBe(true);
    expect(isDayKey("dec 19")).toBe(false);
  });
});

describe("resolveDatePhrase", () => {
  it.each([
    ["today", "2026-12-09"],
    ["tonight", "2026-12-09"],
    ["tomorrow", "2026-12-10"],
    ["tmrw", "2026-12-10"],
    ["sat", "2026-12-12"],
    ["on friday", "2026-12-11"],
    ["wed", "2026-12-09"],
    ["next wed", "2026-12-16"],
    ["next mon", "2026-12-14"],
    ["next week", "2026-12-14"],
    ["this weekend", "2026-12-12"],
    ["in 3 days", "2026-12-12"],
    ["in 2 weeks", "2026-12-23"],
    ["dec 19", "2026-12-19"],
    ["December 19th", "2026-12-19"],
    ["19 dec", "2026-12-19"],
    ["12/19", "2026-12-19"],
    ["nov 3", "2027-11-03"],
    ["1/5", "2027-01-05"],
    ["1/5/2028", "2028-01-05"],
  ])("%s → %s", (phrase, expected) => {
    expect(resolveDatePhrase(phrase, today)).toBe(expected);
  });

  it("rejects impossible dates", () => {
    expect(resolveDatePhrase("13/40", today)).toBeNull();
    expect(resolveDatePhrase("feb 31", today)).toBeNull();
  });

  it("Sunday is still this weekend", () => {
    expect(resolveDatePhrase("this weekend", "2026-12-13")).toBe("2026-12-13");
  });
});

describe("parseTaskDates", () => {
  it("reads a trailing weekday as the when", () => {
    expect(parseTaskDates("Take the Kia in for an oil change sat", now)).toEqual({
      title: "Take the Kia in for an oil change",
      startOn: "2026-12-12",
      matchedText: "sat",
    });
  });

  it("reads a deadline", () => {
    expect(parseTaskDates("Buy Texas gifts by Dec 19", now)).toMatchObject({
      title: "Buy Texas gifts",
      dueOn: "2026-12-19",
    });
    expect(parseTaskDates("Buy gifts (done by Dec 19)", now)).toMatchObject({
      title: "Buy gifts",
      dueOn: "2026-12-19",
      matchedText: "(done by Dec 19)",
    });
    expect(parseTaskDates("File taxes due 4/15", now)).toMatchObject({ dueOn: "2027-04-15" });
    expect(parseTaskDates("Book flights before friday", now)).toMatchObject({ dueOn: "2026-12-11" });
  });

  it("reads repeats", () => {
    expect(parseTaskDates("Call parents every week", now)).toEqual({
      title: "Call parents",
      repeat: "every week",
      matchedText: "every week",
    });
    expect(parseTaskDates("Call parents weekly", now)).toMatchObject({ repeat: "every week" });
    expect(parseTaskDates("Water plants every 3 days", now)).toMatchObject({ repeat: "every 3 days" });
    expect(parseTaskDates("Clean bathroom every sat", now)).toMatchObject({ repeat: "every saturday" });
    expect(parseTaskDates("Floss daily", now)).toMatchObject({ repeat: "every day" });
  });

  it("combines a when, a deadline and a repeat", () => {
    expect(parseTaskDates("Pay rent tomorrow by dec 12 every month", now)).toMatchObject({
      title: "Pay rent",
      startOn: "2026-12-10",
      dueOn: "2026-12-12",
      repeat: "every month",
    });
  });

  it("ignores date words that aren't at the end", () => {
    expect(parseTaskDates("Create monthly report", now)).toBeNull();
    expect(parseTaskDates("Review the weekly numbers with Sam", now)).toBeNull();
    expect(parseTaskDates("Sat down with the budget", now)).toBeNull();
  });

  it("never leaves an empty title", () => {
    expect(parseTaskDates("tomorrow", now)).toBeNull();
    expect(parseTaskDates("weekly", now)).toBeNull();
  });

  it("leaves non-date parentheses alone", () => {
    expect(parseTaskDates("Email Bo (about the lease)", now)).toBeNull();
  });
});

describe("repeats", () => {
  it("normalises", () => {
    expect(normalizeRepeat("Weekly")).toBe("every week");
    expect(normalizeRepeat("every other week")).toBe("every 2 weeks");
    expect(normalizeRepeat("every 1 days")).toBe("every day");
    expect(normalizeRepeat("every fri")).toBe("every friday");
    expect(normalizeRepeat("sometimes")).toBeNull();
  });

  it("computes the next date from the day it was done", () => {
    expect(nextRepeatDate("every week", today)).toBe("2026-12-16");
    expect(nextRepeatDate("every 3 days", today)).toBe("2026-12-12");
    expect(nextRepeatDate("every month", "2027-01-31")).toBe("2027-02-28");
    expect(nextRepeatDate("every saturday", today)).toBe("2026-12-12");
    expect(nextRepeatDate("every wednesday", today)).toBe("2026-12-16");
    expect(nextRepeatDate("nope", today)).toBeNull();
  });
});

describe("effectiveLane", () => {
  const base = { lane: "later", status: "ready" };
  it("hides a future when under Upcoming", () => {
    expect(effectiveLane({ ...base, startOn: "2026-12-12" }, today)).toBe("upcoming");
  });
  it("brings a when that has come into Today", () => {
    expect(effectiveLane({ ...base, startOn: today }, today)).toBe("today");
    expect(effectiveLane({ ...base, startOn: "2026-12-01" }, today)).toBe("today");
  });
  it("brings a near or missed deadline into Today", () => {
    expect(effectiveLane({ ...base, dueOn: "2026-12-11" }, today)).toBe("today");
    expect(effectiveLane({ ...base, dueOn: "2026-12-01" }, today)).toBe("today");
    expect(effectiveLane({ ...base, dueOn: "2026-12-19" }, today)).toBe("later");
  });
  it("leaves undated and done tasks alone", () => {
    expect(effectiveLane(base, today)).toBe("later");
    expect(effectiveLane({ ...base, status: "done", startOn: "2026-12-20" }, today)).toBe("later");
  });
});

describe("labels", () => {
  it("names days", () => {
    expect(dayLabel(today, today)).toBe("Today");
    expect(dayLabel("2026-12-10", today)).toBe("Tomorrow");
    expect(dayLabel("2026-12-12", today)).toBe("Sat");
    expect(dayLabel("2026-12-19", today)).toBe("Dec 19");
    expect(dayLabel("2027-01-19", today)).toBe("Jan 19, 2027");
  });
  it("names deadlines", () => {
    expect(dueLabel("2026-12-11", today)).toBe("due Fri");
    expect(dueLabel("2026-12-10", today)).toBe("due tomorrow");
    expect(dueLabel("2026-12-10", "2026-12-08")).toBe("due Thu");
    expect(dueLabel(today, today)).toBe("due today");
    expect(dueLabel("2026-12-19", today)).toBe("due Dec 19");
    expect(dueLabel("2026-12-07", today)).toBe("overdue 2 days");
    expect(dueLabel("2026-12-08", today)).toBe("overdue 1 day");
  });
  it("names repeats", () => {
    expect(repeatLabel("every week")).toBe("every week");
    expect(repeatLabel("every saturday")).toBe("every Sat");
  });
  it("explains why a task is in Today", () => {
    expect(todayReason({ lane: "next", status: "ready", dueOn: "2026-12-11" }, today)).toBe("due Fri");
    expect(todayReason({ lane: "next", status: "ready", startOn: today }, today)).toBe("for today");
    expect(todayReason({ lane: "today", status: "ready" }, today)).toBeNull();
  });
  it("offers snooze days", () => {
    expect(snoozeChoices(today).map((choice) => choice.startOn)).toEqual([
      "2026-12-10",
      "2026-12-12",
      "2026-12-14",
    ]);
  });
});

describe("foldDateEvents", () => {
  it("keeps the newest event per task", () => {
    const folded = foldDateEvents([
      { refId: "a", meta: { startOn: null, dueOn: "2026-12-19", repeat: null } },
      { refId: "a", meta: { startOn: "2026-12-10", dueOn: null, repeat: null } },
      { refId: "b", meta: { startOn: "bad", repeat: "weekly" } },
    ]);
    expect(folded.get("a")).toEqual({ startOn: null, dueOn: "2026-12-19", repeat: null });
    expect(folded.get("b")).toEqual({ startOn: null, dueOn: null, repeat: "every week" });
  });
});
