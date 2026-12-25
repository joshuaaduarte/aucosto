import { describe, expect, it } from "vitest";
import { ROOM_ITEMS, ROOM_LADDERS, roomViews } from "@/lib/mini-me-rooms";

const none = { moved: 0, ate: 0, slept: 0, brushed: 0 };

describe("room by room", () => {
  it("starts with nothing and says how far the first thing is", () => {
    const living = roomViews(none, new Set())[0]!;
    expect(living.items.map((i) => i.state)).toEqual(["next", "later", "later", "later"]);
    expect(living.next).toMatchObject({ key: "toys", left: 3, pct: 0, line: "3 more days you move" });
  });

  it("opens from its own good days only, and waits to be opened", () => {
    const [living, kitchen] = roomViews({ ...none, moved: 7 }, new Set(["toys"]));
    expect(living!.items.map((i) => i.state)).toEqual(["open", "ready", "next", "later"]);
    expect(living!.next).toMatchObject({ key: "sofa", left: 7, pct: 0 });
    expect(kitchen!.next).toMatchObject({ key: "kettle", left: 3 });
  });

  it("says one day the short way and stops at the end", () => {
    const bath = roomViews({ ...none, brushed: 2 }, new Set())[3]!;
    expect(bath.next?.line).toBe("1 more day you brush");
    const all = roomViews({ ...none, slept: 40 }, new Set(ROOM_ITEMS.map((i) => i.key)))[2]!;
    expect(all.next).toBeNull();
    expect(all.items.every((i) => i.state === "open")).toBe(true);
  });

  it("climbs in every room", () => {
    for (const ladder of ROOM_LADDERS) {
      const days = ladder.items.map((i) => i.days);
      expect(days).toEqual([...days].sort((a, b) => a - b));
    }
    expect(new Set(ROOM_ITEMS.map((i) => i.key)).size).toBe(ROOM_ITEMS.length);
  });
});
