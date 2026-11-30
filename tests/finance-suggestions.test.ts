import { describe, expect, it } from "vitest";
import { openPurchaseSuggestions, suggestionAmountCents, localDateKey } from "@/lib/finance-suggestions";
import { buildNeedsYou } from "@/app/app/finance/_lib/needs-you";

const suggested = (id: string, meta: Record<string, unknown>, at = "2026-11-30T10:00:00Z") => ({
  refId: id,
  meta,
  at: new Date(at),
});
const good = { amountCents: 4210, description: "Costco", category: "Groceries", dateKey: "2026-11-30" };

describe("openPurchaseSuggestions", () => {
  it("lists unanswered suggestions, newest first", () => {
    const open = openPurchaseSuggestions(
      [suggested("a", good, "2026-11-29T10:00:00Z"), suggested("b", { ...good, description: "Shell" })],
      [],
    );
    expect(open.map((s) => [s.id, s.description, s.amountCents])).toEqual([
      ["b", "Shell", 4210],
      ["a", "Costco", 4210],
    ]);
  });

  it("drops approved or dismissed suggestions", () => {
    const open = openPurchaseSuggestions(
      [suggested("a", good), suggested("b", good)],
      [{ refId: "a", meta: null, at: new Date() }],
    );
    expect(open.map((s) => s.id)).toEqual(["b"]);
  });

  it("ignores malformed suggestions", () => {
    expect(
      openPurchaseSuggestions(
        [
          suggested("a", { ...good, amountCents: 0 }),
          suggested("b", { ...good, dateKey: "yesterday" }),
          suggested("c", { ...good, amountCents: "12.5" }),
          { refId: null, meta: good, at: new Date() },
        ],
        [],
      ),
    ).toEqual([]);
  });
});

describe("suggestionAmountCents", () => {
  it("reads dollars as cents", () => {
    expect(suggestionAmountCents(42.1)).toBe(4210);
    expect(suggestionAmountCents("$1,042.10")).toBe(104210);
    expect(suggestionAmountCents(-12)).toBe(1200);
  });
  it("rejects zero and nonsense", () => {
    expect(suggestionAmountCents(0)).toBeNull();
    expect(suggestionAmountCents("lots")).toBeNull();
  });
});

describe("localDateKey", () => {
  it("formats the local day", () => {
    expect(localDateKey(new Date("2026-03-05T12:00:00"))).toBe("2026-03-05");
  });
});

describe("Needs you", () => {
  it("shows suggested purchases before sorting", () => {
    const items = buildNeedsYou({
      toSortCount: 2,
      cards: [],
      payFromAccountId: null,
      safeShortCents: 0,
      statementsDue: [],
      bills: [],
      balancesToUpdate: 0,
      checkInDone: true,
      suggestions: [{ id: "s1", ...good }],
      now: new Date("2026-12-02T12:00:00"),
    });
    expect(items.map((item) => item.kind)).toEqual(["suggestion", "sort"]);
  });
});

import { planStatementSuggestions, statementPlanText } from "@/lib/finance-suggestions";

describe("planStatementSuggestions", () => {
  const row = (amountCents: number, dateKey: string, description = "Shop") => ({
    amountCents,
    dateKey,
    description,
    category: null,
  });

  it("skips rows already logged within three days, same amount", () => {
    const plan = planStatementSuggestions(
      [row(4210, "2026-11-10"), row(999, "2026-11-10"), row(5000, "2026-11-20")],
      [
        { amountCents: 4210, dateKey: "2026-11-08" },
        { amountCents: 5000, dateKey: "2026-11-12" },
      ],
      [],
    );
    expect(plan.alreadyLogged.map((r) => r.amountCents)).toEqual([4210]);
    expect(plan.fresh.map((r) => r.amountCents)).toEqual([999, 5000]);
  });

  it("lets one logged entry absorb one row only", () => {
    const plan = planStatementSuggestions(
      [row(450, "2026-11-10"), row(450, "2026-11-10")],
      [{ amountCents: 450, dateKey: "2026-11-10" }],
      [],
    );
    expect(plan.alreadyLogged).toHaveLength(1);
    expect(plan.fresh).toHaveLength(1);
  });

  it("pairs a row with the nearest logged date", () => {
    const plan = planStatementSuggestions(
      [row(1500, "2026-11-10")],
      [
        { amountCents: 1500, dateKey: "2026-11-08" },
        { amountCents: 1500, dateKey: "2026-11-10" },
      ],
      [],
    );
    expect(plan.alreadyLogged).toHaveLength(1);
    // The Nov 8 entry is still free for an earlier row.
    const again = planStatementSuggestions(
      [row(1500, "2026-11-10"), row(1500, "2026-11-07")],
      [
        { amountCents: 1500, dateKey: "2026-11-08" },
        { amountCents: 1500, dateKey: "2026-11-10" },
      ],
      [],
    );
    expect(again.alreadyLogged).toHaveLength(2);
  });

  it("skips rows already waiting as a suggestion, so a second drop adds nothing", () => {
    const plan = planStatementSuggestions(
      [row(4210, "2026-11-10"), row(800, "2026-11-11")],
      [],
      [{ amountCents: 4210, dateKey: "2026-11-10" }],
    );
    expect(plan.alreadySuggested).toHaveLength(1);
    expect(plan.fresh.map((r) => r.amountCents)).toEqual([800]);
    expect(statementPlanText(plan)).toBe("1 new, 1 already waiting");
  });
});

describe("needs-you suggestion grouping", () => {
  const base = {
    toSortCount: 0,
    cards: [],
    payFromAccountId: null,
    safeShortCents: 0,
    statementsDue: [],
    bills: [],
    balancesToUpdate: 0,
    checkInDone: true,
    now: new Date("2026-11-30T12:00:00"),
  };
  const s = (id: string, amountCents: number) => ({
    id,
    amountCents,
    description: "Shop",
    category: null,
    dateKey: "2026-11-29",
  });

  it("keeps a few suggestions as single rows", () => {
    const items = buildNeedsYou({ ...base, suggestions: [s("a", 100), s("b", 200)] });
    expect(items.map((i) => i.kind)).toEqual(["suggestion", "suggestion"]);
  });

  it("folds four or more into one group with a total", () => {
    const items = buildNeedsYou({ ...base, suggestions: [s("a", 100), s("b", 200), s("c", 300), s("d", 400)] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "suggestions", totalCents: 1000 });
  });
});
