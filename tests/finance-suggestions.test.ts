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
