import { describe, expect, it } from "vitest";
import { countAreas, makeAreaTest, projectAreasFromEvents } from "@/lib/task-areas";
import { makeWorkTaskTest } from "@/lib/work-tasks";

const projectNames = new Map([
  ["dash", "Dash"],
  ["move", "Move to a new apartment"],
  ["family", "Family"],
  ["fit", "Health & Fitness"],
  ["leather", "Leatherworking"],
  ["garden", "Garden"],
  ["app", "Aucosto"],
]);
const isWork = makeWorkTaskTest({ employerNames: ["Lucid"], projectNames });
const areaOf = makeAreaTest({ isWork, projectNames, projectAreas: new Map([["garden", "personal"]]) });
const task = (title: string, rest: object = {}) => ({ id: "t", title, ...rest });

describe("which area a task belongs to", () => {
  it("keeps the job apart by its usual cues", () => {
    expect(areaOf(task("Freeze the blind mate connector design", { notes: "Lucid" }))).toBe("work");
    expect(areaOf(task("Create the Jira ticket structure for FAT"))).toBe("work");
  });

  it("sorts by project", () => {
    expect(areaOf(task("Invite Troy to the Slack", { projectId: "dash" }))).toBe("dash");
    expect(areaOf(task("Check the exact lease end date", { projectId: "move" }))).toBe("home");
    expect(areaOf(task("Call parents weekly", { projectId: "family" }))).toBe("home");
    expect(areaOf(task("Make a chessboard", { projectId: "leather" }))).toBe("personal");
    expect(areaOf(task("Fix the task tab", { projectId: "app" }))).toBe("personal");
  });

  it("lets Ana's name win over a hobby project, and not inside other words", () => {
    expect(areaOf(task("Weekly meal prep and plan with Ana", { projectId: "fit" }))).toBe("home");
    expect(areaOf(task("Play tennis with Ana"))).toBe("home");
    expect(areaOf(task("Analyze the banana bread"))).toBe("personal");
  });

  it("reads the words when there is no project", () => {
    expect(areaOf(task("Get groceries for the week"))).toBe("home");
    expect(areaOf(task("Take the Kia in for an oil change"))).toBe("home");
    expect(areaOf(task("Go through the Dash numbers"))).toBe("dash");
    expect(areaOf(task("Build automatic water bowl filler for Arlo"))).toBe("personal");
    expect(areaOf(task("Define engineering fundamentals study plan"))).toBe("personal");
  });

  it("lets what was set by hand win: the task, then its project", () => {
    expect(areaOf(task("Plant lettuce", { projectId: "garden" }))).toBe("personal");
    expect(areaOf(task("Plant lettuce", { projectId: "garden", bucket: "home" }))).toBe("home");
    expect(areaOf(task("Lucid handoff", { bucket: "personal" }))).toBe("personal");
    expect(areaOf(task("Get groceries", { bucket: "ceramics" }))).toBe("home");
  });

  it("keeps the newest project area, and an old mark without one clears it", () => {
    const areas = projectAreasFromEvents([
      { refId: "a", meta: { work: false, area: "home" } },
      { refId: "a", meta: { work: true, area: "work" } },
      { refId: "b", meta: { work: false } },
      { refId: "b", meta: { work: false, area: "dash" } },
    ]);
    expect([...areas]).toEqual([["a", "home"]]);
  });

  it("counts areas", () => {
    expect(countAreas(["home", "home", "dash"])).toEqual({ work: 0, home: 2, dash: 1, personal: 0 });
  });
});
