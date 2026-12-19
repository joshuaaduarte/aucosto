import { describe, expect, it } from "vitest";
import { isRestBlock, planLoadNotes, restBlockCounts } from "@/lib/plan-load";

const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);
const block = (title: string, sh: number, sm: number, eh: number, em: number) => ({
  title,
  startsAt: at(sh, sm),
  endsAt: at(eh, em),
});

describe("planLoadNotes", () => {
  it("is quiet for a light day with rest and buffers", () => {
    expect(
      planLoadNotes([
        block("Morning routine", 5, 0, 6, 0),
        block("Dash", 6, 0, 7, 30),
        block("Walk Arlo", 7, 45, 8, 15),
      ]),
    ).toEqual([]);
  });

  it("flags more than 8 blocks", () => {
    const many = Array.from({ length: 10 }, (_, i) => block(i === 0 ? "Walk" : `Thing ${i}`, 6 + i, 0, 6 + i, 30));
    const notes = planLoadNotes(many);
    expect(notes[0]!.key).toBe("cap");
    expect(notes[0]!.line).toContain("10 blocks");
    expect(notes[0]!.line).toContain("2 small ones");
  });

  it("flags a work block with no breather after it", () => {
    const notes = planLoadNotes([
      block("Dash", 6, 0, 7, 30),
      block("Breakfast", 7, 30, 8, 0),
      block("Walk Arlo", 8, 0, 8, 30),
    ]);
    expect(notes.map((n) => n.key)).toEqual(["buffer"]);
    expect(notes[0]!.line).toContain("Dash ends at 7:30");
  });

  it("flags no rest on a full day", () => {
    const notes = planLoadNotes([
      block("Dash", 6, 0, 7, 0),
      block("Breakfast", 7, 30, 8, 0),
      block("Commute", 8, 0, 8, 30),
    ]);
    expect(notes.map((n) => n.key)).toEqual(["rest"]);
  });
});

describe("rest blocks", () => {
  it("knows rest from work", () => {
    expect(isRestBlock("Walk Arlo")).toBe(true);
    expect(isRestBlock("Nap")).toBe(true);
    expect(isRestBlock("Dash work walk-through")).toBe(false);
    expect(isRestBlock("Spec sheets")).toBe(false);
  });
  it("counts ended rest as done", () => {
    expect(restBlockCounts({ title: "Nap", endsAt: at(14) }, at(15))).toBe(true);
    expect(restBlockCounts({ title: "Nap", endsAt: at(16) }, at(15))).toBe(false);
    expect(restBlockCounts({ title: "Dash", endsAt: at(14) }, at(15))).toBe(false);
  });
});
