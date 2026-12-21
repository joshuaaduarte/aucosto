import { describe, expect, it } from "vitest";
import { openCopyDays, pickCopyDays, planDayCopy, type CopySample } from "@/lib/copy-day";

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
function block(day: number, title: string, hour: number, minutes = 60): CopySample {
  return {
    id: `${day}-${title}-${hour}`,
    key: title.toLowerCase(),
    title,
    startsAt: at(day, hour),
    endsAt: new Date(at(day, hour).getTime() + minutes * 60_000),
  };
}
const plan = (day: number, extra: string) => [
  block(day, extra, 13),
  block(day, "Morning routine", 5),
  block(day, "Dash", 6, 75),
];

// Dec 2026: 9 = Wed, 10 = Thu, 11 = Fri, 12 = Sat, 14 = Mon.
describe("pickCopyDays", () => {
  it("offers the latest three planned days of the same kind, newest first", () => {
    const samples = [8, 9, 10, 11, 12].flatMap((day) => plan(day, `Thing ${day}`));
    expect(pickCopyDays(samples, at(14, 0)).map((d) => d.day)).toEqual([
      "2026-12-11",
      "2026-12-10",
      "2026-12-09",
    ]);
    expect(pickCopyDays(samples, at(13, 0)).map((d) => d.day)).toEqual(["2026-12-12"]);
  });

  it("skips barely planned days, the target day and later ones", () => {
    const samples = [block(9, "Huddle", 19), ...plan(10, "A"), ...plan(14, "B"), ...plan(15, "C")];
    expect(pickCopyDays(samples, at(14, 0)).map((d) => d.day)).toEqual(["2026-12-10"]);
  });

  it("marks repeats across any planned day and leaves one-offs unmarked, in time order", () => {
    const day = pickCopyDays([...plan(11, "Handoff"), ...plan(12, "Hike")], at(14, 0))[0]!;
    expect(day.blocks.map((b) => [b.title, b.repeats])).toEqual([
      ["Morning routine", true],
      ["Dash", true],
      ["Handoff", false],
    ]);
  });
});

describe("planDayCopy", () => {
  const source = pickCopyDays(plan(11, "Handoff"), at(14, 0))[0]!;
  const ids = (...titles: string[]) =>
    new Set(source.blocks.filter((b) => titles.includes(b.title)).map((b) => b.id));
  const copy = (picked: Set<string>, more: Partial<Parameters<typeof planDayCopy>[0]> = {}) =>
    planDayCopy({ source, picked, target: at(14, 0), busy: [], ...more });

  it("keeps the times and lengths of the picked blocks only", () => {
    const { blocks, leftOut } = copy(ids("Dash", "Handoff"));
    expect(leftOut).toEqual([]);
    expect(blocks.map((b) => [b.title, b.startsAt, b.minutes])).toEqual([
      ["Dash", at(14, 6), 75],
      ["Handoff", at(14, 13), 60],
    ]);
  });

  it("slides past what's there and leaves out what has no room", () => {
    expect(copy(ids("Dash"), { busy: [{ startsAt: at(14, 6), endsAt: at(14, 7) }] }).blocks[0]?.startsAt).toEqual(at(14, 7));
    expect(copy(ids("Dash"), { busy: [{ startsAt: at(14, 6), endsAt: at(14, 10) }] }).leftOut.map((b) => b.title)).toEqual(["Dash"]);
  });

});

describe("openCopyDays", () => {
  const days = pickCopyDays(
    [...plan(11, "Handoff"), block(11, "Dash", 20), block(10, "A", 5), block(10, "B", 6), block(10, "C", 7)],
    at(14, 0),
  );
  const open = (existing: string[], notBefore?: Date) =>
    openCopyDays(days, { target: at(14, 0), existing: existing.map((key) => ({ key })), notBefore }).map((d) =>
      d.blocks.map((b) => b.title),
    );

  it("drops one copy of each name already on the day, not all of them", () => {
    expect(open(["dash"])[0]).toEqual(["Morning routine", "Handoff", "Dash"]);
  });

  it("drops hours already past, and a day with nothing left", () => {
    expect(open([], at(14, 9))).toEqual([["Handoff", "Dash"]]);
  });
});
