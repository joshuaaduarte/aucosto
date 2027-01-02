import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACTION_REGISTRY } from "@/lib/assistant-actions";
import { agentUndoKind } from "@/lib/assistant-undo";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const habit = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id,
  title,
  bucket: null,
  archivedAt: null,
  cadence: "daily",
  goalUnit: "check",
  cadenceLabel: "Daily",
  targetLabel: "1 check",
  entries: [],
  ...extra,
});

function mockHabits(list: ReturnType<typeof habit>[], overrides: Record<string, unknown> = {}) {
  const archiveHabit = vi.fn(async (_u: string, id: string) => list.find((h) => h.id === id));
  const mergeHabits = vi.fn(async (_u: string, fromId: string, intoId: string) => ({
    from: { id: fromId, title: list.find((h) => h.id === fromId)!.title },
    into: { id: intoId, title: list.find((h) => h.id === intoId)!.title },
    moved: { entries: 3, doItems: 1, timeEntries: 0 },
  }));
  const listHabits = vi.fn(async (_u: string, opts: { includeArchived?: boolean } = {}) =>
    opts.includeArchived ? list : list.filter((h) => !h.archivedAt),
  );
  vi.doMock("@/lib/services/habits", () => ({
    listHabits,
    logHabitProgress: vi.fn(),
    createHabit: vi.fn(),
    archiveHabit,
    mergeHabits,
    ...overrides,
  }));
  return { archiveHabit, mergeHabits, listHabits };
}

describe("archive_habit / merge_habits registry", () => {
  it("are medium risk, need confirmation, and are supported", () => {
    for (const action of ["archive_habit", "update_habit", "merge_habits"]) {
      const def = ACTION_REGISTRY[action]!;
      expect(def.risk).toBe("medium");
      expect(def.confirmationRequired).toBe(true);
      expect(def.supported).toBe(true);
    }
  });

  it("can be undone from the hub", () => {
    const base = { status: "executed", resultRecordId: "h1" };
    expect(agentUndoKind({ ...base, action: "archive_habit" })).toBe("habit_archive");
    expect(agentUndoKind({ ...base, action: "merge_habits" })).toBe("habit_merge");
  });
});

describe("archive_habit", () => {
  beforeEach(() => vi.resetModules());

  it("picks the exact name even when another habit contains it", async () => {
    const m = mockHabits([habit("h1", "Read"), habit("h2", "📖 Read")]);
    const { previewAction, executeAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "archive_habit", { habitName: "Read" });
    expect(preview.ok).toBe(true);
    expect(preview.normalizedInput).toMatchObject({ habitId: "h1", reopen: false });

    const result = await executeAction("u", "archive_habit", { habitName: "Read" });
    expect(result.ok).toBe(true);
    expect(m.archiveHabit).toHaveBeenCalledWith("u", "h1", true);
    expect(result.summary).toBe('Archived habit "Read"');
  });

  it("needs a name or id", async () => {
    mockHabits([habit("h1", "Read")]);
    const { previewAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "archive_habit", {});
    expect(preview.ok).toBe(false);
    expect(preview.error).toContain("habitName or habitId");
  });

  it("never guesses on a close match", async () => {
    const m = mockHabits([habit("h1", "Read Books")]);
    const { executeAction } = await import("@/lib/assistant-action-executor");
    const result = await executeAction("u", "archive_habit", { habitName: "read" });
    expect(result.ok).toBe(false);
    expect(m.archiveHabit).not.toHaveBeenCalled();
  });

  it("reopen looks only among archived habits", async () => {
    const m = mockHabits([
      habit("h1", "Read"),
      habit("h9", "Read", { archivedAt: new Date("2026-11-01") }),
    ]);
    const { executeAction } = await import("@/lib/assistant-action-executor");
    const result = await executeAction("u", "archive_habit", { habitName: "Read", reopen: true });
    expect(result.ok).toBe(true);
    expect(m.archiveHabit).toHaveBeenCalledWith("u", "h9", false);
    expect(result.summary).toBe('Reopened habit "Read"');
  });

  it("accepts an id", async () => {
    const m = mockHabits([habit("h1", "Read"), habit("h2", "Read")]);
    const { executeAction } = await import("@/lib/assistant-action-executor");
    const result = await executeAction("u", "archive_habit", { habitId: "h2" });
    expect(result.ok).toBe(true);
    expect(m.archiveHabit).toHaveBeenCalledWith("u", "h2", true);
  });
});

describe("merge_habits", () => {
  beforeEach(() => vi.resetModules());

  it("merges the duplicate into the kept habit", async () => {
    const m = mockHabits([habit("h1", "Read", { entries: [{}, {}, {}] }), habit("h2", "📖 Read")]);
    const { previewAction, executeAction } = await import("@/lib/assistant-action-executor");
    const input = { fromHabitName: "Read", intoHabitName: "📖 Read" };

    const preview = await previewAction("u", "merge_habits", input);
    expect(preview.ok).toBe(true);
    expect(preview.previewText).toContain('Merge habit "Read" into "📖 Read"');
    expect(preview.previewText).toContain("Move 3 check-ins");

    const result = await executeAction("u", "merge_habits", input);
    expect(result.ok).toBe(true);
    expect(m.mergeHabits).toHaveBeenCalledWith("u", "h1", "h2");
    expect(result.recordId).toBe("h1");
    expect(result.summary).toBe('Merged habit "Read" into "📖 Read" (moved 3 check-ins, 1 task)');
  });

  it("refuses the same habit on both sides", async () => {
    const m = mockHabits([habit("h1", "Read")]);
    const { executeAction } = await import("@/lib/assistant-action-executor");
    const result = await executeAction("u", "merge_habits", { fromHabitId: "h1", intoHabitName: "Read" });
    expect(result.ok).toBe(false);
    expect(m.mergeHabits).not.toHaveBeenCalled();
  });

  it("needs both sides", async () => {
    mockHabits([habit("h1", "Read")]);
    const { previewAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "merge_habits", { fromHabitName: "Read" });
    expect(preview.ok).toBe(false);
    expect(preview.error).toContain("intoHabitName or intoHabitId");
  });

  it("warns when the two habits count differently", async () => {
    mockHabits([
      habit("h1", "Read"),
      habit("h2", "Reading minutes", { goalUnit: "minutes", targetLabel: "20 min" }),
    ]);
    const { previewAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "merge_habits", {
      fromHabitName: "Read",
      intoHabitName: "Reading minutes",
    });
    expect(preview.ok).toBe(true);
    expect(preview.warnings[0]).toContain("will count toward");
  });

  it("only merges active habits", async () => {
    const m = mockHabits([habit("h1", "Read", { archivedAt: new Date() }), habit("h2", "📖 Read")]);
    const { executeAction } = await import("@/lib/assistant-action-executor");
    const result = await executeAction("u", "merge_habits", { fromHabitId: "h1", intoHabitId: "h2" });
    expect(result.ok).toBe(false);
    expect(m.mergeHabits).not.toHaveBeenCalled();
  });
});

describe("update_habit", () => {
  beforeEach(() => vi.resetModules());

  it("changes only the name and target it was given", async () => {
    const updateHabit = vi.fn(async (_u: string, id: string, input: { title?: string }) => habit(id, input.title ?? "10,000 steps"));
    mockHabits([habit("h1", "10,000 steps", { targetCount: 10_000, goalUnit: "count" })], { updateHabit });
    const { previewAction, executeAction } = await import("@/lib/assistant-action-executor");
    const input = { habitName: "10,000 steps", title: "7,000 steps", target: 7000 };
    expect((await previewAction("u", "update_habit", input)).previewText).toContain("target: 10000 to 7000");
    expect(await executeAction("u", "update_habit", input)).toMatchObject({ ok: true, recordId: "h1" });
    expect(updateHabit).toHaveBeenCalledWith("u", "h1", { title: "7,000 steps", targetCount: 7000 });
    expect((await previewAction("u", "update_habit", { habitName: "10,000 steps" })).ok).toBe(false);
  });
});
