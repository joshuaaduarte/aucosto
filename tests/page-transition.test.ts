import { describe, expect, it } from "vitest";
import { leavesPage } from "@/lib/page-transition";

describe("leavesPage", () => {
  const here = "https://aucosto.com/app/time?tab=week";
  it("is true for another app page", () => {
    expect(leavesPage("/app", here)).toBe(true);
    expect(leavesPage("/app/calendar?view=1D", here)).toBe(true);
    expect(leavesPage("https://aucosto.com/app/do", here)).toBe(true);
  });
  it("is false for the same page, other sites and pages outside the app", () => {
    expect(leavesPage("/app/time?tab=day", here)).toBe(false);
    expect(leavesPage("/app/time#top", here)).toBe(false);
    expect(leavesPage("/login", here)).toBe(false);
    expect(leavesPage("/apple", here)).toBe(false);
    expect(leavesPage("https://example.com/app/do", here)).toBe(false);
  });
});
