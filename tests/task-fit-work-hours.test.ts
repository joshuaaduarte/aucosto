import { describe, expect, it } from "vitest";
import { fitTasksIntoDay } from "@/lib/task-fit";

const monday = new Date(2026, 11, 14);
const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m);
const task = (id: string, workHoursOnly?: boolean) => ({
  id,
  title: id,
  estimatedMinutes: 30,
  minutes: 30,
  source: "estimate" as const,
  workHoursOnly,
});

describe("fitTasksIntoDay work hours", () => {
  it("keeps a work task inside 8:00 to 17:30 and lets others go after", () => {
    const result = fitTasksIntoDay({
      tasks: [task("work", true), task("home")],
      busy: [{ startsAt: at(6), endsAt: at(17, 20) }],
      day: monday,
      now: at(6),
    });
    expect(result.placed.map((p) => p.taskId)).toEqual(["home"]);
    expect(result.unplaced).toEqual([
      expect.objectContaining({ taskId: "work", reason: "no_room" }),
    ]);
  });

  it("holds work tasks in the evening and on weekends", () => {
    const evening = fitTasksIntoDay({
      tasks: [task("work", true)],
      busy: [],
      day: monday,
      now: at(18),
    });
    expect(evening.unplaced[0]?.reason).toBe("after_hours");
    const saturday = new Date(2026, 11, 19);
    const weekend = fitTasksIntoDay({
      tasks: [task("work", true), task("home")],
      busy: [],
      day: saturday,
      now: new Date(2026, 11, 19, 9),
    });
    expect(weekend.placed.map((p) => p.taskId)).toEqual(["home"]);
    expect(weekend.unplaced[0]?.reason).toBe("after_hours");
  });

  it("starts a work task no earlier than 8:00", () => {
    const result = fitTasksIntoDay({
      tasks: [task("work", true)],
      busy: [],
      day: monday,
      now: at(6),
    });
    expect(result.placed[0]?.startsAt).toEqual(at(8));
  });
});
