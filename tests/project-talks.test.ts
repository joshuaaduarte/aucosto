import { describe, expect, it } from "vitest";
import { TALK_GOAL_EVENT, TALK_LOGGED_EVENT, TALK_REMOVED_EVENT, talkCount, talksFromEvents, talksToAsk } from "@/lib/project-talks";

const wed = new Date(2026, 11, 23, 12);
const at = (day: number) => new Date(2026, 11, day, 10);
const talk = (id: string, day: number, refId = "dash") => ({ type: TALK_LOGGED_EVENT, refId, meta: { talkId: id, who: `P${id}` }, at: at(day) });
const goal = (perWeek: number, day = 1) => ({ type: TALK_GOAL_EVENT, refId: "dash", meta: { perWeek }, at: at(day) });

describe("project talks", () => {
  it("counts by week from Monday, newest first, without removed ones", () => {
    const events = [
      talk("a", 21),
      talk("b", 20),
      talk("c", 22),
      talk("d", 13),
      goal(3),
      { type: TALK_REMOVED_EVENT, refId: "dash", meta: { talkId: "c" }, at: at(22) },
    ];
    const dash = talksFromEvents(events, wed).get("dash")!;
    expect(dash).toMatchObject({ goal: 3, thisWeek: 1, lastWeek: 1 });
    expect(dash.recent.map((t) => t.id)).toEqual(["a", "b", "d"]);
    expect(talkCount(dash)).toBe("1 of 3 this week");
  });

  it("uses the newest goal and ignores odd rows", () => {
    const talks = talksFromEvents([goal(3, 5), goal(0, 9), { type: TALK_LOGGED_EVENT, refId: "dash", meta: null, at: at(21) }], wed);
    expect(talks.get("dash")).toMatchObject({ goal: 0, thisWeek: 0 });
  });

  it("asks from Wednesday, only while short", () => {
    const projects = [{ id: "move" }, { id: "dash" }];
    const short = talksFromEvents([goal(1)], wed);
    expect(talksToAsk(projects, short, wed)?.project.id).toBe("dash");
    expect(talksToAsk(projects, short, at(22))).toBeNull();
    expect(talksToAsk(projects, talksFromEvents([goal(1), talk("a", 21)], wed), wed)).toBeNull();
    expect(talksToAsk(projects, talksFromEvents([goal(0)], wed), wed)).toBeNull();
  });
});
