import { describe, expect, it } from "vitest";

// These cases are about which blocks repeat, not how full a day is.
const ANY_DAY = { minBlocksPerDay: 1 };
import {
  TEMPLATE_MIN_DAYS,
  dayType,
  draftFromTemplate,
  learnDayTemplate,
  templateLearningLine,
  type TemplateSample,
} from "@/lib/day-template";
import { summarizeDurations, type DurationSession } from "@/lib/learned-durations";

// Thursday 2026-12-03 (local), and the workdays before it.
const target = new Date(2026, 11, 3, 12, 0);
const WORKDAYS = [2, 1, 27, 26, 25, 24, 23]; // Dec 2, Dec 1, Nov 27…Nov 23 (index 0 = newest)

function dayAt(index: number, h: number, m: number): Date {
  const date = WORKDAYS[index]!;
  const month = date >= 23 ? 10 : 11;
  return new Date(2026, month, date, h, m);
}

function sample(index: number, title: string, key: string, h: number, m: number, minutes: number): TemplateSample {
  const startsAt = dayAt(index, h, m);
  return { key, title, startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000) };
}

describe("dayType", () => {
  it("splits workdays from weekends", () => {
    expect(dayType(new Date(2026, 11, 3))).toBe("workday");
    expect(dayType(new Date(2026, 11, 5))).toBe("weekend");
    expect(dayType(new Date(2026, 11, 6))).toBe("weekend");
  });
});

describe("learnDayTemplate", () => {
  it("needs a block on 4 of the last 6 matching days", () => {
    const samples = [
      ...[0, 1, 2, 3].map((i) => sample(i, "Dash work", "dash", 6, 30, 60)),
      ...[0, 1, 2].map((i) => sample(i, "Walk Arlo", "walk arlo", 8, 0, 20)),
    ];
    const template = learnDayTemplate(samples, target, ANY_DAY);
    expect(TEMPLATE_MIN_DAYS).toBe(4);
    expect(template.blocks.map((block) => block.key)).toEqual(["dash"]);
    expect(template.blocks[0]).toMatchObject({ startMinute: 390, plannedMinutes: 60, days: 4 });
  });

  it("only looks at the 6 most recent matching days", () => {
    // Read was planned on the 4 oldest of 7 days: only 1 of them is in the last 6.
    const samples = [
      ...[0, 1, 2, 3, 4, 5, 6].map((i) => sample(i, "Dash work", "dash", 6, 30, 60)),
      ...[3, 4, 5, 6].map((i) => sample(i, "Read", "read", 21, 0, 30)),
    ];
    const template = learnDayTemplate(samples, target, ANY_DAY);
    expect(template.daysSeen).toBe(6);
    expect(template.blocks.map((block) => block.key)).toEqual(["dash"]);
  });

  it("ignores weekend days and the target day itself", () => {
    const saturday = (d: number): TemplateSample => {
      const startsAt = new Date(2026, 10, d, 9, 0);
      return { key: "hike", title: "Hike", startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000) };
    };
    const samples = [28, 21, 14, 7].map(saturday);
    expect(learnDayTemplate(samples, target, ANY_DAY).blocks).toEqual([]);
    expect(learnDayTemplate(samples, new Date(2026, 11, 5), ANY_DAY).blocks.map((b) => b.key)).toEqual(["hike"]);
  });

  it("keeps a block planned twice a day as two slots", () => {
    const samples = [0, 1, 2, 3].flatMap((i) => [
      sample(i, "Dash work", "dash", 6, 30, 60),
      sample(i, "Dash work (evening)", "dash", 19, 0, 60),
    ]);
    const template = learnDayTemplate(samples, target, ANY_DAY);
    expect(template.blocks.map((block) => [block.slot, block.startMinute])).toEqual([
      ["dash#0", 390],
      ["dash#1", 1140],
    ]);
  });

  it("explains what it's still learning", () => {
    expect(templateLearningLine(learnDayTemplate([sample(0, "Dash work", "dash", 6, 30, 60)], target, ANY_DAY))).toBe(
      "Learning your usual workday · 1 of 4 planned days",
    );
  });
});

describe("draftFromTemplate", () => {
  const samples = [0, 1, 2, 3, 4].flatMap((i) => [
    sample(i, "Dash work", "dash", 6, 30, 60),
    sample(i, "Breakfast", "breakfast", 7, 30, 30),
  ]);
  const template = learnDayTemplate(samples, target, ANY_DAY);

  it("sizes by history and pushes the next block when one runs long", () => {
    const sessions: DurationSession[] = [80, 82, 78, 81, 79].map((actualMinutes, i) => ({
      key: "dash",
      label: "Dash work",
      startedAt: dayAt(i, 6, 30),
      actualMinutes,
      plannedMinutes: 60,
      estimated: false,
      confirmedAsPlanned: false,
    }));
    const stats = summarizeDurations(sessions, target);
    const drafts = draftFromTemplate({ template, target, existing: [], stats });
    expect(drafts.map((d) => [d.title, d.startsAt.getHours(), d.startsAt.getMinutes(), d.minutes, d.source, d.shifted])).toEqual([
      ["Dash work", 6, 30, 80, "history", false],
      ["Breakfast", 7, 50, 30, "plan", true],
    ]);
  });

  it("skips blocks already on the day", () => {
    const drafts = draftFromTemplate({ template, target, existing: [{ key: "dash" }], stats: [] });
    expect(drafts.map((d) => d.title)).toEqual(["Breakfast"]);
    expect(drafts[0]!.shifted).toBe(false);
  });
});

describe("draftFromTemplate when drafting today", () => {
  it("leaves out blocks whose usual start has passed", () => {
    const samples = [0, 1, 2, 3].flatMap((i) => [
      sample(i, "Dash work", "dash", 6, 30, 60),
      sample(i, "Lunch", "lunch", 12, 0, 45),
    ]);
    const template = learnDayTemplate(samples, target, ANY_DAY);
    const drafts = draftFromTemplate({
      template,
      target,
      existing: [],
      stats: [],
      notBefore: new Date(2026, 11, 3, 8, 0),
    });
    expect(drafts.map((d) => d.title)).toEqual(["Lunch"]);
  });
});
