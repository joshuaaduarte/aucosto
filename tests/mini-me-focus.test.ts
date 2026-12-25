import { describe, expect, it } from "vitest";
import { cleanBlocks, countsFrom, deriveFocus, isFocusCategory, purchasesFromEvents, type FocusEntry } from "@/lib/mini-me-focus";

const t = (hhmm: string, day = 28) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2026, 11, day, h, m);
};
const live = (start: string, end: string | null, over: Partial<FocusEntry> = {}): FocusEntry => ({
  start: t(start),
  end: end ? t(end) : null,
  category: "work",
  createdAt: t(start),
  ...over,
});
const count = (entries: FocusEntry[], apps: Parameters<typeof cleanBlocks>[1] = [], now = t("23:59")) => cleanBlocks(entries, apps, now).blocks.length;

describe("clean blocks", () => {
  it("counts work and custom categories as focus, not rest or meals", () => {
    expect(isFocusCategory("work")).toBe(true);
    expect(isFocusCategory("Dash")).toBe(true);
    expect(isFocusCategory(null)).toBe(true);
    expect(isFocusCategory("rest")).toBe(false);
    expect(isFocusCategory("Eating")).toBe(false);
    expect(count([live("10:00", "11:00", { category: "eating" })])).toBe(0);
  });

  it("every whole 25 minutes is one, the rest is not", () => {
    expect(count([live("09:00", "09:24")])).toBe(0);
    expect(count([live("09:00", "09:25")])).toBe(1);
    expect(count([live("09:00", "10:00")])).toBe(2);
  });

  it("a watched app loses only the block it lands in", () => {
    const apps = [{ app: "Instagram", start: t("09:35"), end: t("09:40") }];
    const r = cleanBlocks([live("09:00", "10:10")], apps, t("12:00"));
    expect(r.blocks).toEqual([t("09:25"), t("10:05")]);
    expect(r.drops).toEqual([{ app: "Instagram", at: t("09:35") }]);
  });

  it("time typed in afterwards doesn't count, a late start counts from when it was made", () => {
    expect(countsFrom(live("09:00", "11:00", { createdAt: t("20:00") }))).toBeNull();
    expect(count([live("09:00", "11:00", { createdAt: t("20:00") })])).toBe(0);
    // Up to ten minutes of catching up is fine.
    expect(count([live("09:00", "09:25", { createdAt: t("09:08") })])).toBe(1);
    // "I've been at it since 9", said at 10: counts from 10.
    expect(count([live("09:00", "10:50", { createdAt: t("10:00") })])).toBe(2);
  });

  it("nothing counts from 9:30 PM to 4:30 AM", () => {
    expect(count([live("21:00", "23:00")])).toBe(1);
    const overnight: FocusEntry = { start: t("21:05"), end: t("05:00", 29), category: "work", createdAt: t("21:05") };
    expect(cleanBlocks([overnight], [], t("06:00", 29)).blocks).toEqual([t("21:30"), t("04:55", 29)]);
  });

  it("switching timers keeps the block going, a real gap doesn't", () => {
    expect(count([live("09:00", "09:15"), live("09:15", "09:25", { category: "Dash" })])).toBe(1);
    expect(count([live("09:00", "09:15"), live("09:30", "09:40")])).toBe(0);
  });

  it("overlapping timers count once", () => {
    expect(count([live("09:00", "10:00"), live("09:00", "10:00")])).toBe(2);
  });
});

describe("the block under way", () => {
  const view = (now: Date, apps: Parameters<typeof cleanBlocks>[1] = [], start = "09:00") =>
    deriveFocus({
      now,
      running: { label: "Dash", category: "work", start: t(start) },
      clean: cleanBlocks([live(start, null)], apps, now),
      apps,
      parts: 130,
      owned: ["beanie"],
    });

  it("ticks from the last finished block", () => {
    const v = view(t("09:32"));
    expect(v.building).toBe(true);
    expect(v.buildStartMs).toBe(t("09:25").getTime());
  });

  it("is dropped while a watched app is open", () => {
    const v = view(t("09:40"), [{ app: "YouTube", start: t("09:35"), end: t("09:41") }]);
    expect(v).toMatchObject({ building: false, distracted: true, lastDrop: { app: "YouTube" } });
  });

  it("says when it's too late to count", () => {
    expect(view(t("22:10"), [], "22:00")).toMatchObject({ building: false, tooLate: true, distracted: false });
  });

  it("knows what he owns and can afford", () => {
    const v = view(t("09:10"));
    expect(v.shop.find((i) => i.key === "beanie")?.owned).toBe(true);
    expect(v.shop.find((i) => i.key === "headphones")?.affordable).toBe(true);
    expect(v.shop.find((i) => i.key === "telescope")?.affordable).toBe(false);
  });
});

describe("purchases", () => {
  it("reads old stations and skips what it doesn't know", () => {
    const p = purchasesFromEvents([
      { meta: { item: "nope", cost: 5 }, at: t("08:02") },
      { meta: { item: "printer", cost: 40 }, at: t("08:01") },
      { meta: { item: "beanie", cost: 35 }, at: t("08:00") },
    ]);
    expect(p.map((x) => x.item)).toEqual(["beanie", "printer"]);
  });
});
