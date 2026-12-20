import { describe, expect, it } from "vitest";
import { makeWorkTaskTest, namesPattern, projectMarksFromEvents } from "@/lib/work-tasks";

// Shaped like Josh's real Do List (2026-12-20): job tasks say "Lucid" or sit
// in a project only the Work hub knows by name; hobby notes mention Lucid too.
const projectNames = new Map([
  ["atlas", "Atlas Process Specification Sheets"],
  ["leather", "Leatherworking"],
  ["dash", "Dash"],
  ["skydio", "Start at Skydio"],
  ["home", "Loft and Home"],
]);

const isWork = makeWorkTaskTest({
  employerNames: ["Lucid"],
  workProjectNames: ["Atlas Process Specification Sheets", "FAT"],
  projectNames,
});

describe("makeWorkTaskTest", () => {
  it("counts the work bucket and Work hub links", () => {
    const linked = makeWorkTaskTest({ workTaskIds: new Set(["t1"]), workProjectIds: new Set(["p1"]) });
    expect(linked({ id: "t1" })).toBe(true);
    expect(linked({ id: "x", projectId: "p1" })).toBe(true);
    expect(linked({ id: "x", bucket: "Work" })).toBe(true);
    expect(linked({ id: "x", title: "Buy stamps" })).toBe(false);
  });

  it("reads the employer in a task with no project", () => {
    expect(isWork({ id: "a", title: "Freeze the blind mate connector design", notes: "Lucid" })).toBe(true);
    expect(isWork({ id: "b", title: "Create the Jira ticket structure for FAT", notes: "Work (Lucid)" })).toBe(true);
    expect(isWork({ id: "c", title: "Ship the Toyota back", notes: "Work on this soon" })).toBe(true);
  });

  it("treats a Work hub project matched by name as work", () => {
    expect(isWork({ id: "d", title: "Review each process spec sheet before lunch", projectId: "atlas" })).toBe(true);
  });

  it("lets a title naming the employer win inside another project", () => {
    expect(isWork({ id: "e", title: "Write the Lucid handoff document", projectId: "skydio" })).toBe(true);
  });

  it("ignores employer mentions in a hobby project's notes", () => {
    expect(
      isWork({ id: "f", title: "Make leather wallet for Jack Stanton", notes: "Jack left Lucid", projectId: "leather" }),
    ).toBe(false);
    expect(isWork({ id: "g", title: "Merge Dash fix #359", projectId: "dash" })).toBe(false);
  });

  it("doesn't read 'work' in titles or inside other words", () => {
    expect(isWork({ id: "h", title: "Work on the motorcycle", projectId: "home" })).toBe(false);
    expect(isWork({ id: "i", title: "Morning workout block on workdays" })).toBe(false);
    expect(isWork({ id: "j", title: "Make a cutting board", notes: "Woodworking project" })).toBe(false);
  });

  it("lets a hand mark win both ways", () => {
    const marked = makeWorkTaskTest({
      employerNames: ["Lucid"],
      workProjectNames: ["Atlas Process Specification Sheets"],
      projectNames,
      projectMarks: new Map([
        ["atlas", false],
        ["skydio", true],
      ]),
    });
    expect(marked({ id: "k", title: "Review a spec sheet", projectId: "atlas" })).toBe(false);
    expect(marked({ id: "l", title: "Send Aditya my handoff plan", projectId: "skydio" })).toBe(true);
    // The bucket still says work even in a project marked not work.
    expect(marked({ id: "m", title: "x", bucket: "work", projectId: "atlas" })).toBe(true);
  });

  it("works with nothing loaded", () => {
    const bare = makeWorkTaskTest({});
    expect(bare({ id: "n", title: "Freeze the design", notes: "Lucid" })).toBe(false);
    expect(bare({ id: "o", title: "Plan the sprint in Jira" })).toBe(true);
  });
});

describe("namesPattern", () => {
  it("skips short names and escapes the rest", () => {
    expect(namesPattern(["AB", " "])).toBeNull();
    const pattern = namesPattern(["Acme (US)", "Lucid"])!;
    expect(pattern.test("call acme (us) today")).toBe(true);
    expect(pattern.test("lucidity")).toBe(false);
  });
});

describe("projectMarksFromEvents", () => {
  it("keeps the newest mark per project", () => {
    const marks = projectMarksFromEvents([
      { refId: "a", meta: { work: false } },
      { refId: "a", meta: { work: true } },
      { refId: "b", meta: { work: true } },
      { refId: null, meta: { work: true } },
      { refId: "c", meta: {} },
    ]);
    expect([...marks]).toEqual([
      ["a", false],
      ["b", true],
    ]);
  });
});
