import { describe, expect, it } from "vitest";
import { asksNextTime, nextTimeNotes, noteForTimer, noteStillOpen } from "@/lib/next-time";

const at = (minute: number) => new Date(2027, 0, 5, 9, minute);
const note = (text: string, minute: number) => ({ refId: "dash", meta: { text }, at: at(minute) });

describe("next time, start with", () => {
  it("keeps the newest line per project; empty clears it", () => {
    expect(nextTimeNotes([note("second", 5), note("first", 1)]).get("dash")?.text).toBe("second");
    expect(nextTimeNotes([note("first", 1), note("  ", 5)]).size).toBe(0);
    expect(nextTimeNotes([{ refId: "dash", meta: null, at: at(1) }]).size).toBe(0);
  });

  it("asks only after ten minutes on a project", () => {
    expect(asksNextTime({ projectId: "dash", startedAt: at(0) }, at(10))).toBe(true);
    expect(asksNextTime({ projectId: "dash", startedAt: at(0) }, at(9))).toBe(false);
    expect(asksNextTime({ projectId: null, startedAt: at(0) }, at(50))).toBe(false);
  });

  it("shows on the next timer, and leaves the project once it's been worked on", () => {
    const saved = nextTimeNotes([note("the login bug", 30)]).get("dash");
    expect(noteForTimer(saved, at(40))).toBe("the login bug");
    expect(noteForTimer(saved, at(20))).toBeNull();
    expect(noteForTimer(undefined, at(20))).toBeNull();
    expect(noteStillOpen(saved, at(20))).toBe("the login bug");
    expect(noteStillOpen(saved, null)).toBe("the login bug");
    expect(noteStillOpen(saved, at(40))).toBeNull();
  });
});
