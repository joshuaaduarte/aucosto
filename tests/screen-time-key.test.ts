import { describe, expect, it } from "vitest";
import { screenTimeKey, screenTimeKeyMatches } from "@/lib/screen-time-key";

describe("screen time key", () => {
  it("matches only the same user and secret", () => {
    const key = screenTimeKey("user-1", "secret");
    expect(key.startsWith("ast1.")).toBe(true);
    expect(screenTimeKeyMatches(`Bearer ${key}`, "user-1", "secret")).toBe(true);
    expect(screenTimeKeyMatches(`Bearer ${key}`, "user-2", "secret")).toBe(false);
    expect(screenTimeKeyMatches(`Bearer ${key}`, "user-1", "other")).toBe(false);
    expect(screenTimeKeyMatches(null, "user-1", "secret")).toBe(false);
    expect(screenTimeKeyMatches(`Bearer ${key}x`, "user-1", "secret")).toBe(false);
  });
});
