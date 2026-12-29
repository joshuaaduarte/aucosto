import { describe, expect, it } from "vitest";
import { pauseAppFromPath, pausePath, pendingPause } from "@/lib/pause-handoff";

const now = new Date("2026-12-29T21:15:20Z");
const ago = (s: number) => new Date(now.getTime() - s * 1000);

describe("pendingPause", () => {
  it("is the newest unanswered pause", () => {
    const shown = [
      { at: ago(50), app: "YouTube" },
      { at: ago(2), app: "Instagram" },
    ];
    expect(pendingPause(shown, [{ at: ago(45), app: "YouTube" }], now)).toEqual({ app: "Instagram", ageMs: 2000 });
  });
  it("is nothing once answered, but an earlier answer doesn't count", () => {
    const shown = [{ at: ago(5), app: "Instagram" }];
    expect(pendingPause(shown, [{ at: ago(1), app: "instagram" }], now)).toBeNull();
    expect(pendingPause(shown, [{ at: ago(30), app: "Instagram" }], now)?.app).toBe("Instagram");
  });
  it("never falls back to an older app's pause, or an old one", () => {
    const shown = [
      { at: ago(40), app: "YouTube" },
      { at: ago(5), app: "Instagram" },
    ];
    expect(pendingPause(shown, [{ at: ago(1), app: "Instagram" }], now)).toBeNull();
    expect(pendingPause([{ at: ago(61), app: "Instagram" }], [], now)).toBeNull();
    expect(pendingPause([], [], now)).toBeNull();
  });
});

describe("pause addresses", () => {
  it("reads and writes the app", () => {
    expect(pauseAppFromPath(pausePath("Instagram", 5))).toBe("Instagram");
    expect(pauseAppFromPath("/app/pause?app=YouTube")).toBe("YouTube");
    expect(pauseAppFromPath("/app")).toBeNull();
    expect(pauseAppFromPath("/app/pauses?app=X")).toBeNull();
  });
});
