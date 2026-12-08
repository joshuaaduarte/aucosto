import { describe, expect, it } from "vitest";
import {
  budgetLine,
  budgetsFromEvents,
  giftCountsByPerson,
  giftsFromEvents,
  occasionKey,
  parsePriceCents,
  summarizeOccasions,
} from "@/lib/rolodex-gifts";

const at = (day: number, hour = 9) => new Date(2026, 11, day, hour);
const gift = (meta: Record<string, unknown>) => ({
  occasion: "Texas Christmas",
  personId: "mom",
  personName: "Mom",
  idea: "Scarf",
  priceCents: 4000,
  status: "idea",
  ...meta,
});

describe("giftsFromEvents", () => {
  const events = [
    { refId: "g1", meta: gift({}), at: at(1) },
    { refId: "g1", meta: gift({ status: "bought", priceCents: 3500 }), at: at(3) },
    { refId: "g2", meta: gift({ personId: "dad", personName: "Dad", idea: "Book", priceCents: null }), at: at(2) },
    { refId: "g3", meta: gift({ idea: "Mug" }), at: at(2) },
    { refId: "g3", meta: gift({ idea: "Mug", removed: true }), at: at(4) },
    { refId: "g4", meta: gift({ occasion: "  texas   CHRISTMAS ", personId: "sis", personName: "Sis", idea: "Candle" }), at: at(5) },
    { refId: "bad", meta: { nope: true }, at: at(5) },
  ];
  const gifts = giftsFromEvents(events);

  it("takes the newest state per gift, drops removed and malformed ones, keeps the order they were added", () => {
    expect(gifts.map((g) => [g.id, g.status, g.priceCents])).toEqual([
      ["g1", "bought", 3500],
      ["g2", "idea", null],
      ["g4", "idea", 4000],
    ]);
  });

  it("groups occasions regardless of case and spacing, with totals", () => {
    const [occasion] = summarizeOccasions(gifts, budgetsFromEvents([
      { refId: occasionKey("Texas Christmas"), meta: { budgetCents: 30000 }, at: at(1) },
    ]));
    expect(occasion).toMatchObject({
      key: "texas christmas",
      budgetCents: 30000,
      plannedCents: 7500,
      boughtCents: 3500,
      giftCount: 3,
      boughtCount: 1,
    });
    expect(occasion!.people.map((p) => p.personId)).toEqual(["mom", "dad", "sis"]);
    expect(budgetLine(occasion!)).toBe("$75 of $300 planned · 1 of 3 bought");
  });

  it("counts gifts per person", () => {
    expect(giftCountsByPerson(gifts).get("mom")).toBe(1);
  });
});

describe("budgetsFromEvents", () => {
  it("lets a later event clear a budget", () => {
    const budgets = budgetsFromEvents([
      { refId: "x", meta: { budgetCents: 100 }, at: at(1) },
      { refId: "x", meta: { budgetCents: null }, at: at(2) },
    ]);
    expect(budgets.size).toBe(0);
  });
});

describe("parsePriceCents", () => {
  it("reads dollars people type", () => {
    expect(parsePriceCents("25")).toBe(2500);
    expect(parsePriceCents("$19.99")).toBe(1999);
    expect(parsePriceCents("1,200")).toBe(120000);
  });
  it("refuses nonsense", () => {
    expect(parsePriceCents("")).toBeNull();
    expect(parsePriceCents("abc")).toBeNull();
    expect(parsePriceCents("0")).toBeNull();
    expect(parsePriceCents("1.999")).toBeNull();
  });
});
