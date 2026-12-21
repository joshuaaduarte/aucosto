import { describe, expect, it } from "vitest";
import { draggedWindow, sameWindow, snapDelta } from "@/lib/block-drag";

const at = (hhmm: string) => new Date(`2026-12-21T${hhmm}:00`);
const t = (d: Date) => d.toTimeString().slice(0, 5);
const block = { startsAt: at("09:00"), endsAt: at("10:00") };

describe("block drag", () => {
  it("snaps deltas to 15 minutes", () => {
    expect(snapDelta(7)).toBe(0);
    expect(snapDelta(8)).toBe(15);
    expect(snapDelta(-22)).toBe(-15);
    expect(snapDelta(-23)).toBe(-30);
  });

  it("moves both ends and keeps the length", () => {
    const w = draggedWindow(block, "move", 75);
    expect([t(w.startsAt), t(w.endsAt)]).toEqual(["10:15", "11:15"]);
  });

  it("lands an off-grid block on the clock grid", () => {
    const w = draggedWindow({ startsAt: at("09:07"), endsAt: at("09:52") }, "move", 30);
    expect([t(w.startsAt), t(w.endsAt)]).toEqual(["09:30", "10:15"]);
  });

  it("resizes only the end and never below 15 minutes", () => {
    expect(t(draggedWindow(block, "resize", 30).endsAt)).toBe("10:30");
    const short = draggedWindow(block, "resize", -120);
    expect([t(short.startsAt), t(short.endsAt)]).toEqual(["09:00", "09:15"]);
  });

  it("stays inside the day", () => {
    const early = draggedWindow(block, "move", -600);
    expect(t(early.startsAt)).toBe("00:00");
    const late = draggedWindow(block, "move", 900);
    expect([t(late.startsAt), t(late.endsAt)]).toEqual(["23:00", "00:00"]);
    expect(late.endsAt.getDate()).toBe(22);
  });

  it("a zero drag is no change", () => {
    expect(sameWindow(draggedWindow(block, "move", 0), block)).toBe(true);
  });
});
