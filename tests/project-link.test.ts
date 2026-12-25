import { describe, expect, it } from "vitest";
import {
  blockProjectId,
  homeSlotNotes,
  nowProjectForTitle,
  inferEntryProjectId,
  projectForCategory,
} from "@/lib/project-link";
import { otherSteps, pickNextStep, resolveNextStep, type LinkedDoTaskRow } from "@/lib/projects";

const projects = [
  { id: "dash", name: "Dash", status: "active" },
  { id: "move", name: "Move to a new apartment", status: "exploring" },
  { id: "old", name: "Job Search", status: "done" },
  { id: "arch", name: "Wallet", status: "archived" },
];

describe("projectForCategory", () => {
  it("links a category that names an open project, any case", () => {
    expect(projectForCategory("dash", projects)).toBe("dash");
    expect(projectForCategory(" Dash ", projects)).toBe("dash");
  });
  it("never links to done or archived projects", () => {
    expect(projectForCategory("Job Search", projects)).toBeNull();
    expect(projectForCategory("wallet", projects)).toBeNull();
  });
  it("needs an exact name, and exactly one match", () => {
    expect(projectForCategory("Move", projects)).toBeNull();
    expect(projectForCategory(null, projects)).toBeNull();
    expect(
      projectForCategory("Dash", [...projects, { id: "dash2", name: "dash", status: "active" }]),
    ).toBeNull();
  });
});

describe("inferEntryProjectId", () => {
  it("prefers explicit, then task, then block, then category", () => {
    expect(inferEntryProjectId({ projectId: "x", taskProjectId: "t", category: "Dash" }, projects)).toBe("x");
    expect(inferEntryProjectId({ taskProjectId: "t", blockProjectId: "b", category: "Dash" }, projects)).toBe("t");
    expect(inferEntryProjectId({ blockProjectId: "b", category: "Dash" }, projects)).toBe("b");
    expect(inferEntryProjectId({ category: "Dash" }, projects)).toBe("dash");
    expect(inferEntryProjectId({ category: "eating" }, projects)).toBeNull();
  });
});

describe("blockProjectId", () => {
  it("reads project blocks and task blocks", () => {
    expect(blockProjectId({ sourceTool: "project", sourceRefId: "dash" })).toBe("dash");
    expect(blockProjectId({ sourceTool: "do", sourceRefId: "task1" }, "move")).toBe("move");
    expect(blockProjectId({ sourceTool: "habit", sourceRefId: "h" })).toBeNull();
    expect(blockProjectId(null)).toBeNull();
  });
});

function task(title: string, lane: string, status = "ready", day = 1): LinkedDoTaskRow {
  return { id: title, title, lane, status, createdAt: new Date(2026, 11, day) };
}

describe("pickNextStep", () => {
  it("keeps a stored step that names an open task", () => {
    expect(pickNextStep("call troy", [task("Other", "today"), task("Call Troy", "later")])).toBe("Call Troy");
  });
  it("puts a lined-up task ahead of leftover words with no task behind them", () => {
    expect(pickNextStep("Weigh in tomorrow", [task("Go through Linear", "next")])).toBe("Go through Linear");
    // Nothing lined up: the words still beat a backlog task.
    expect(pickNextStep("Call Troy", [task("Someday thing", "later")])).toBe("Call Troy");
    expect(pickNextStep("Call Troy", [])).toBe("Call Troy");
  });
  it("falls back to the first open Do task when the stored one is done or empty", () => {
    const linked = [
      task("Call Troy", "today", "done"),
      task("Later thing", "later", "ready", 1),
      task("Next thing", "next", "ready", 3),
      task("Waiting on Troy", "today", "waiting"),
    ];
    expect(pickNextStep("Call Troy", linked)).toBe("Next thing");
    expect(pickNextStep(null, linked)).toBe("Next thing");
    expect(pickNextStep("  ", [task("A", "someday")])).toBe("A");
  });
  it("is null with nothing open", () => {
    expect(pickNextStep(null, [task("Done", "today", "done")])).toBeNull();
  });
});

describe("resolveNextStep", () => {
  it("says which list the step lives in", () => {
    expect(resolveNextStep("A", [task("A", "next")])).toEqual({ title: "A", kind: "do", id: "A" });
    expect(resolveNextStep("B", [], [{ id: "b1", title: "B" }])).toEqual({ title: "B", kind: "project", id: "b1" });
    expect(resolveNextStep("Words", [])).toEqual({ title: "Words", kind: "text", id: null });
    expect(resolveNextStep(null, [])).toBeNull();
  });
  it("skips a step that is waiting on someone when another is ready", () => {
    const linked = [task("Hear back", "today", "waiting"), task("Draft it", "next")];
    expect(resolveNextStep("Hear back", linked)?.title).toBe("Draft it");
    expect(resolveNextStep("Hear back", linked.slice(0, 1))?.title).toBe("Hear back");
  });
  it("offers the other open tasks, not the current or finished ones", () => {
    const linked = [task("A", "next"), task("B", "later"), task("C", "today"), task("D", "today", "done")];
    expect(otherSteps(linked, resolveNextStep("A", linked)).map((step) => step.title)).toEqual(["C", "B"]);
  });
});

describe("nowProjectForTitle", () => {
  const board = [
    { id: "dash", name: "Dash", status: "active" },
    { id: "move", name: "Move", status: "final_push" },
    { id: "garden", name: "Garden", status: "ongoing" },
  ];
  it("matches the name or the name plus a suffix, Now only", () => {
    expect(nowProjectForTitle("Dash", board)?.id).toBe("dash");
    expect(nowProjectForTitle("dash: MVP", board)?.id).toBe("dash");
    expect(nowProjectForTitle("Dash work", board)?.id).toBe("dash");
    expect(nowProjectForTitle("Dashboard review", board)).toBeNull();
    expect(nowProjectForTitle("Garden", board)).toBeNull();
    expect(nowProjectForTitle("Lunch", board)).toBeNull();
  });
  it("puts the next step first in notes", () => {
    expect(homeSlotNotes("Call Troy", "Drafted.")).toBe("Next step: Call Troy\nDrafted.");
    expect(homeSlotNotes(null, "Drafted.")).toBe("Drafted.");
  });
});
