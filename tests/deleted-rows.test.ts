import { describe, expect, it } from "vitest";
import { deletedBlockSchema, deletedEntrySchema } from "@/lib/deleted-rows";
import { baselineMeta, collapseBaselines } from "@/lib/plan-baseline";

const at = new Date("2026-12-24T18:00:00Z");
const later = new Date("2026-12-24T19:00:00Z");

const block = {
  id: "b1",
  title: "Read",
  kind: "block",
  status: "confirmed",
  startsAt: at,
  endsAt: later,
  allDay: false,
  categoryId: null,
  sourceTool: null as string | null,
  sourceRefId: null,
  notes: null,
  location: null,
  externalId: null,
  recurrenceRule: null,
  recurrenceParentId: null,
  recurrenceOriginalStart: null,
  createdAt: at,
};

describe("the copy an Undo sends back", () => {
  it("keeps a block as it was", () => {
    const deleted = { kind: "block" as const, row: block, timeEntryIds: ["t1"] };
    expect(deletedBlockSchema.parse(deleted)).toEqual(deleted);
  });

  it("refuses a calendar feed's block, which is a read-only copy", () => {
    const deleted = { kind: "block", row: { ...block, sourceTool: "feed" }, timeEntryIds: [] };
    expect(deletedBlockSchema.safeParse(deleted).success).toBe(false);
  });

  it("drops an owner slipped into a row, so it can't be saved for someone else", () => {
    const row = {
      id: "t1", doItemId: null, habitId: null, projectId: null, label: "Read", category: null,
      startedAt: at, endedAt: later, notes: null, createdAt: at, calendarEventId: null,
    };
    expect(deletedEntrySchema.parse({ row: { ...row, userId: "someone-else" } }).row).toEqual(row);
  });
});

describe("a deleted block that comes back", () => {
  const event = (meta: object, minute: number) => ({
    refId: "b1",
    meta,
    at: new Date(at.getTime() + minute * 60_000),
  });

  it("is no longer marked as removed from the plan", () => {
    const events = [event(baselineMeta(block, true), 0), event({ ...baselineMeta(block), restored: true }, 1)];
    expect(collapseBaselines(events).get("b1")?.removed).toBe(false);
    events.push(event(baselineMeta(block, true), 2));
    expect(collapseBaselines(events).get("b1")?.removed).toBe(true);
  });
});
