import { describe, expect, it } from "vitest";
import {
  healthBlocks,
  healthDays,
  isHealthBlockId,
  pendingHealthBlocks,
  sleepNights,
  workoutLabel,
} from "@/lib/health-sync";

const at = (iso: string) => new Date(iso);
const span = (start: string, end: string) => ({ start: at(start), end: at(end) });
const key = (date: Date) => date.toISOString().slice(0, 10);
const empty = { sleep: [], workouts: [], mindful: [], steps: [], exerciseMinutes: [] };

describe("sleepNights", () => {
  it("merges a night's stages, leaving awake gaps out of asleep minutes", () => {
    const nights = sleepNights([
      span("2026-12-07T05:30:00Z", "2026-12-07T08:00:00Z"),
      span("2026-12-07T08:20:00Z", "2026-12-07T12:30:00Z"), // 20 min awake in between
    ]);
    expect(nights).toHaveLength(1);
    expect(nights[0]!.start.toISOString()).toBe("2026-12-07T05:30:00.000Z");
    expect(nights[0]!.end.toISOString()).toBe("2026-12-07T12:30:00.000Z");
    expect(nights[0]!.asleepMinutes).toBe(150 + 250);
  });

  it("doesn't double count two sources reporting the same stage", () => {
    const nights = sleepNights([
      span("2026-12-07T06:00:00Z", "2026-12-07T13:00:00Z"),
      span("2026-12-07T06:00:00Z", "2026-12-07T13:00:00Z"),
    ]);
    expect(nights[0]!.asleepMinutes).toBe(420);
  });

  it("drops naps and splits sleeps more than an hour apart", () => {
    const nights = sleepNights([
      span("2026-12-06T21:00:00Z", "2026-12-06T21:40:00Z"), // nap
      span("2026-12-07T06:00:00Z", "2026-12-07T13:00:00Z"),
    ]);
    expect(nights).toHaveLength(1);
    expect(nights[0]!.asleepMinutes).toBe(420);
  });
});

describe("workoutLabel", () => {
  it("names common workouts plainly and spaces out the rest", () => {
    expect(workoutLabel("running")).toBe("Run");
    expect(workoutLabel("traditionalStrengthTraining")).toBe("Strength training");
    expect(workoutLabel("tableTennis")).toBe("Table tennis");
    expect(workoutLabel("")).toBe("Workout");
  });
});

describe("healthBlocks", () => {
  it("offers workouts of 10+ minutes and meditation of 5+, with stable ids", () => {
    const blocks = healthBlocks({
      workouts: [
        { ...span("2026-12-07T14:00:00Z", "2026-12-07T14:45:00Z"), type: "running" },
        { ...span("2026-12-07T16:00:00Z", "2026-12-07T16:05:00Z"), type: "walking" },
      ],
      mindful: [span("2026-12-07T12:40:00Z", "2026-12-07T13:00:00Z")],
    });
    expect(blocks.map((block) => [block.label, block.category, block.minutes])).toEqual([
      ["Meditation", "self-care", 20],
      ["Run", "exercise", 45],
    ]);
    expect(isHealthBlockId(blocks[0]!.id)).toBe(true);
    expect(isHealthBlockId("visit:1:2:Gym")).toBe(false);
  });
});

describe("healthDays", () => {
  it("builds habit totals per day, with sleep on the day you woke up", () => {
    const days = healthDays(
      {
        ...empty,
        sleep: [span("2026-12-06T23:00:00Z", "2026-12-07T06:30:00Z")],
        workouts: [{ ...span("2026-12-07T14:00:00Z", "2026-12-07T14:45:00Z"), type: "running" }],
        mindful: [span("2026-12-07T05:40:00Z", "2026-12-07T06:00:00Z")],
        steps: [{ date: "2026-12-07", value: 8274.6 }],
        exerciseMinutes: [{ date: "2026-12-07", value: 52 }],
      },
      key,
    );
    expect(days.get("2026-12-07")).toEqual({
      steps: 8275,
      exerciseMinutes: 52,
      workouts: 1,
      mindfulMinutes: 20,
      sleepHours: 7.5,
    });
  });
});

describe("pendingHealthBlocks", () => {
  const blocks = healthBlocks({
    workouts: [{ ...span("2026-12-07T14:00:00Z", "2026-12-07T15:00:00Z"), type: "running" }],
    mindful: [],
  });
  const base = {
    blocks,
    entries: [],
    answeredIds: new Set<string>(),
    now: at("2026-12-07T20:00:00Z"),
    since: at("2026-12-06T08:00:00Z"),
  };

  it("offers an ended, unanswered workout", () => {
    expect(pendingHealthBlocks(base)).toHaveLength(1);
  });

  it("hides it once answered or already timed", () => {
    expect(pendingHealthBlocks({ ...base, answeredIds: new Set([blocks[0]!.id]) })).toHaveLength(0);
    expect(
      pendingHealthBlocks({
        ...base,
        entries: [{ startedAt: at("2026-12-07T14:05:00Z"), endedAt: at("2026-12-07T15:00:00Z") }],
      }),
    ).toHaveLength(0);
  });

  it("waits until it has ended", () => {
    expect(pendingHealthBlocks({ ...base, now: at("2026-12-07T14:30:00Z") })).toHaveLength(0);
  });
});
