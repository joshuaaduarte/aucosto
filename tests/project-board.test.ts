import { describe, expect, it } from "vitest";
import {
  NOW_LIMIT,
  boardSectionOf,
  boardStatusMeta,
  computeMomentum,
  groupBoard,
  isNowStatus,
  lookAgainLabel,
  normalizeBoardStatus,
  normalizeProjectStatus,
  nowSlotError,
} from "@/lib/projects";

describe("board statuses", () => {
  it("knows ongoing and maps legacy values", () => {
    expect(normalizeBoardStatus("ongoing")).toBe("ongoing");
    expect(normalizeBoardStatus("planned")).toBe("exploring");
    expect(normalizeBoardStatus("waiting")).toBe("paused");
    expect(boardStatusMeta("active").label).toBe("Now");
    expect(boardStatusMeta("paused").label).toBe("Parked");
    expect(boardStatusMeta("exploring").label).toBe("Idea");
  });
  it("older surfaces read board statuses sensibly", () => {
    expect(normalizeProjectStatus("exploring")).toBe("planned");
    expect(normalizeProjectStatus("ongoing")).toBe("active");
    expect(normalizeProjectStatus("final_push")).toBe("active");
  });
  it("Now is active + final push", () => {
    expect(isNowStatus("active")).toBe(true);
    expect(isNowStatus("final_push")).toBe(true);
    expect(isNowStatus("ongoing")).toBe(false);
    expect(isNowStatus("paused")).toBe(false);
  });
});

describe("nowSlotError", () => {
  it("blocks a move into a full Now", () => {
    expect(nowSlotError({ currentStatus: "paused", nextStatus: "active", otherNowCount: NOW_LIMIT })).toMatch(/limit is 3/);
    expect(nowSlotError({ currentStatus: null, nextStatus: "final_push", otherNowCount: 5 })).not.toBeNull();
  });
  it("allows room, moves out, and edits within Now even when over the limit", () => {
    expect(nowSlotError({ currentStatus: "paused", nextStatus: "active", otherNowCount: 2 })).toBeNull();
    expect(nowSlotError({ currentStatus: "active", nextStatus: "paused", otherNowCount: 11 })).toBeNull();
    expect(nowSlotError({ currentStatus: "active", nextStatus: "final_push", otherNowCount: 11 })).toBeNull();
  });
});

describe("groupBoard", () => {
  it("sorts projects into sections, keeping order", () => {
    const groups = groupBoard([
      { id: "a", status: "active" },
      { id: "b", status: "ongoing" },
      { id: "c", status: "paused" },
      { id: "d", status: "exploring" },
      { id: "e", status: "done" },
      { id: "f", status: "final_push" },
    ]);
    expect(groups.now.map((p) => p.id)).toEqual(["a", "f"]);
    expect(groups.ongoing.map((p) => p.id)).toEqual(["b"]);
    expect(groups.parked.map((p) => p.id)).toEqual(["c"]);
    expect(groups.shelf.map((p) => p.id)).toEqual(["d"]);
    expect(groups.done.map((p) => p.id)).toEqual(["e"]);
    expect(boardSectionOf("archived")).toBe("done");
  });
});

describe("momentum only for Now", () => {
  const quiet = { weekMinutes: 0, twoWeekMinutes: 0, daysUntilTarget: null, budgetUsedFraction: null };
  it("never flags ongoing, parked or shelf projects as stalled", () => {
    for (const status of ["ongoing", "paused", "exploring", "done"]) {
      expect(computeMomentum({ status, ...quiet })).toBeNull();
    }
    expect(computeMomentum({ status: "active", ...quiet })?.level).toBe("stalled");
  });
});

describe("lookAgainLabel", () => {
  const now = new Date(2026, 11, 8, 9);
  it("labels future, today and past dates", () => {
    expect(lookAgainLabel(new Date(2027, 1, 22, 12), now)).toBe("Look again Feb 22");
    expect(lookAgainLabel(new Date(2026, 11, 8, 12), now)).toBe("Look again today");
    expect(lookAgainLabel(new Date(2026, 11, 1, 12), now)).toBe("Time to look again");
    expect(lookAgainLabel(null, now)).toBeNull();
  });
});
