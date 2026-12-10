import { describe, expect, it } from "vitest";
import { agentActorLabel, agentRowText, agentUndoKind } from "@/lib/assistant-undo";

const base = { status: "executed", resultRecordId: "r1" };

describe("agentUndoKind", () => {
  it("offers undo for things an agent created", () => {
    expect(agentUndoKind({ ...base, action: "create_task" })).toBe("task");
    expect(agentUndoKind({ ...base, action: "create_calendar_block" })).toBe("calendar");
    expect(agentUndoKind({ ...base, action: "log_time_entry" })).toBe("time");
    expect(agentUndoKind({ ...base, action: "log_habit" })).toBe("habit");
    expect(agentUndoKind({ ...base, action: "add_home_list_items" })).toBe("home_items");
    expect(agentUndoKind({ ...base, action: "fit_tasks_into_day" })).toBe("task_fit");
    expect(agentUndoKind({ ...base, action: "draft_day_from_template" })).toBe("day_draft");
    expect(agentUndoKind({ ...base, action: "shift_rest_of_day" })).toBe("day_shift");
  });

  it("offers no undo for a fit_tasks_into_day dry run (no record)", () => {
    expect(agentUndoKind({ action: "fit_tasks_into_day", status: "executed", resultRecordId: null })).toBeNull();
  });

  it("offers no undo for edits, completions, deletes or reflections", () => {
    for (const action of ["update_task", "complete_task", "delete_time_entry", "add_reflection", "stop_timer"]) {
      expect(agentUndoKind({ ...base, action })).toBeNull();
    }
  });

  it("needs an executed row with a record to remove", () => {
    expect(agentUndoKind({ action: "create_task", status: "undone", resultRecordId: "r1" })).toBeNull();
    expect(agentUndoKind({ action: "create_task", status: "previewed", resultRecordId: "r1" })).toBeNull();
    expect(agentUndoKind({ action: "create_task", status: "executed", resultRecordId: null })).toBeNull();
  });
});

describe("agent row wording", () => {
  it("names Claude, and calls unnamed agents an agent", () => {
    expect(agentActorLabel("claude-project")).toBe("Claude");
    expect(agentActorLabel("assistant")).toBe("An agent");
    expect(agentActorLabel("mcp")).toBe("An agent");
    expect(agentActorLabel("openclaw")).toBe("openclaw");
  });

  it("uses the first line of the summary and falls back to the action name", () => {
    expect(agentRowText("Created task: Call the vet\nLane: today", "create_task")).toBe(
      "Created task: Call the vet",
    );
    expect(agentRowText("", "log_wake_time")).toBe("log wake time");
    expect(agentRowText("x".repeat(200), "create_task")).toHaveLength(110);
  });
});
