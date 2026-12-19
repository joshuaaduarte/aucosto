import { describe, expect, it } from "vitest";
import { deriveFocus, isFocusCategory, purchasesFromEvents, scoreSession } from "@/lib/mini-me-focus";

const t = (hhmm: string) => new Date(`2026-12-19T${hhmm}:00-08:00`);

describe("mini-me focus", () => {
  it("counts work and custom categories as focus, not rest or meals", () => {
    expect(isFocusCategory("work")).toBe(true);
    expect(isFocusCategory("Dash")).toBe(true);
    expect(isFocusCategory(null)).toBe(true);
    expect(isFocusCategory("rest")).toBe(false);
    expect(isFocusCategory("Eating")).toBe(false);
  });

  it("a clean finished hour earns 2 drones plus the tail in parts", () => {
    const r = scoreSession({ start: t("09:00"), end: t("10:00"), category: "work" }, [], t("12:00"));
    expect(r.drones).toBe(2);
    expect(r.parts).toBe(12); // 10 for two drones + 2 for the last 10 minutes
    expect(r.drops).toBe(0);
  });

  it("opening a watched app drops the drone in progress", () => {
    const apps = [{ app: "Instagram", start: t("09:20"), end: t("09:30") }];
    const r = scoreSession({ start: t("09:00"), end: t("10:00"), category: "work" }, apps, t("12:00"));
    expect(r.drops).toBe(1); // 20 minutes lost
    expect(r.drones).toBe(1); // 09:30-09:55
    expect(r.parts).toBe(6); // 5 + 1 for the last 5 minutes
    expect(r.lastDrop?.app).toBe("Instagram");
  });

  it("a running timer reports the drone on the bench", () => {
    const r = scoreSession({ start: t("09:00"), end: null, category: "work" }, [], t("09:32"));
    expect(r.drones).toBe(1);
    expect(r.parts).toBe(5);
    expect(Math.round(r.buildMinutes ?? 0)).toBe(7);
    expect(r.buildStart?.getTime()).toBe(t("09:25").getTime());
  });

  it("parts minus purchases, each item bought once", () => {
    const purchases = purchasesFromEvents([
      { meta: { item: "beanie", cost: 35 }, at: t("08:00") },
      { meta: { item: "beanie", cost: 35 }, at: t("08:01") },
      { meta: { item: "nope", cost: 5 }, at: t("08:02") },
    ]);
    expect(purchases).toHaveLength(1);
    const view = deriveFocus({
      now: t("12:00"),
      entries: [{ start: t("09:00"), end: t("11:30"), category: "work", label: "Dash" }],
      apps: [],
      purchases,
    });
    expect(view.partsEarned).toBe(30);
    expect(view.parts).toBe(0);
    expect(view.owned).toEqual(["beanie"]);
    expect(view.shop.find((i) => i.key === "drone_shelf")?.affordable).toBe(false);
  });

  it("is distracted while a watched app is open during a running timer", () => {
    const view = deriveFocus({
      now: t("09:40"),
      entries: [{ start: t("09:00"), end: null, category: "work", label: "Dash" }],
      apps: [{ app: "YouTube", start: t("09:35"), end: t("09:41") }],
      purchases: [],
    });
    expect(view.distracted).toBe(true);
    expect(view.building).toBe(false);
    expect(view.lastDrop?.app).toBe("YouTube");
  });

  it("skips short and non-focus timers", () => {
    const view = deriveFocus({
      now: t("12:00"),
      entries: [
        { start: t("09:00"), end: t("09:05"), category: "work", label: "Email" },
        { start: t("10:00"), end: t("11:00"), category: "eating", label: "Lunch" },
      ],
      apps: [],
      purchases: [],
    });
    expect(view.partsEarned).toBe(0);
  });
});
