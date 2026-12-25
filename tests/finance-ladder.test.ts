import { describe, expect, it } from "vitest";
import {
  answersForYear,
  buildLadder,
  limitsFor,
  parseLadder,
  type LadderAnswers,
  type LadderInput,
} from "@/lib/finance-ladder";

const now = new Date(2026, 11, 26, 10);
const fresh = new Date(2026, 11, 25);

const allDone: LadderAnswers = {
  year: 2026,
  mustPayCents: 5_000_00,
  debt: "done",
  debtCents: 0,
  hsa: "none",
  people: [
    { name: "Josh", match: "done", roth: "done", k401: "done" },
    { name: "Ana", match: "done", roth: "done", k401: "done" },
  ],
};

function input(over: Partial<LadderInput> = {}): LadderInput {
  return {
    answers: allDone,
    people: ["Josh", "Ana"],
    cash: [
      { kind: "checking", cents: 9_000_00, balanceUpdatedAt: fresh },
      { kind: "savings", cents: 30_000_00, balanceUpdatedAt: fresh },
    ],
    cards: [],
    cardsOwedCents: 0,
    loans: [],
    pots: [],
    mustPayEstimateCents: 4_000_00,
    now,
    ...over,
  };
}

const rung = (i: LadderInput, id: string) => buildLadder(i).rungs.find((r) => r.id === id)!;

describe("buildLadder", () => {
  it("keeps the deck's order and ends on investing when all is done", () => {
    const v = buildLadder(input());
    expect(v.rungs.map((r) => r.id)).toEqual(["cushion", "match", "debt", "emergency", "hsa", "roth", "k401", "invest"]);
    expect(v.current.id).toBe("invest");
    expect(rung(input(), "hsa").status).toBe("skip");
  });

  it("never assumes an unanswered step is done", () => {
    const v = buildLadder(input({ answers: null }));
    expect(v.current.id).toBe("match");
    expect(v.current.status).toBe("ask");
    expect(v.headline).toContain("First, check step 2");
    expect(v.answers.people.map((p) => p.name)).toEqual(["Josh", "Ana"]);
  });

  it("asks when only one of two people has answered, and names who isn't there yet", () => {
    const one = { ...allDone, people: [allDone.people[0]!, { ...allDone.people[1]!, match: null }] };
    expect(rung(input({ answers: one }), "match").status).toBe("ask");
    const ana = { ...allDone, people: [allDone.people[0]!, { ...allDone.people[1]!, match: "todo" as const }] };
    expect(rung(input({ answers: ana }), "match")).toMatchObject({ status: "todo", line: "Not at the full match yet: Ana." });
  });

  it("takes card balances out of the cushion", () => {
    const r = rung(input({ cardsOwedCents: 6_000_00 }), "cushion");
    expect(r.status).toBe("todo");
    expect(r.progress).toEqual({ haveCents: 3_000_00, targetCents: 5_000_00 });
  });

  it("measures the emergency fund by its pot and the pot's target", () => {
    const pots = [{ category: "emergency_fund", status: "active", currentAmountCents: 12_000_00, targetAmountCents: 36_000_00 }];
    const v = buildLadder(input({ pots }));
    expect(v.current.id).toBe("emergency");
    expect(v.shortLine).toBe("Emergency fund, $24,000 to go");
    // A pot can't hold more than the savings behind it.
    const low = input({ pots, cash: [{ kind: "savings", cents: 5_000_00, balanceUpdatedAt: fresh }] });
    expect(rung(low, "emergency").progress!.haveCents).toBe(5_000_00);
  });

  it("without a pot, counts savings that isn't set aside for something else", () => {
    const pots = [{ category: "travel", status: "active", currentAmountCents: 4_000_00, targetAmountCents: 5_000_00 }];
    expect(rung(input({ pots }), "emergency").progress).toEqual({ haveCents: 26_000_00, targetCents: 30_000_00 });
  });

  it("does not count pot money kept in checking twice", () => {
    const i = input({
      cash: [{ kind: "checking", cents: 9_000_00, balanceUpdatedAt: fresh }],
      pots: [{ category: "emergency_fund", status: "active", currentAmountCents: 6_000_00, targetAmountCents: 30_000_00 }],
    });
    expect(rung(i, "cushion").progress!.haveCents).toBe(3_000_00);
    expect(rung(i, "emergency").progress!.haveCents).toBe(6_000_00);
  });

  it("puts a loan above 8% on the debt step even if the answer says none", () => {
    const loans = [{ name: "Car loan", owedCents: 7_000_00, rateBps: 900 }];
    expect(rung(input({ loans }), "debt")).toMatchObject({ status: "todo", line: "$7,000 to pay off: Car loan." });
    expect(rung(input({ loans: [{ ...loans[0]!, rateBps: 450 }] }), "debt").status).toBe("done");
  });

  it("asks for numbers instead of inventing a target", () => {
    const i = input({ answers: null, mustPayEstimateCents: 0 });
    expect(rung(i, "cushion").status).toBe("ask");
    expect(rung(input({ cash: [] }), "cushion").line).toContain("Add your checking");
  });

  it("uses the estimate until must-pay costs are typed", () => {
    const v = buildLadder(input({ answers: { ...allDone, mustPayCents: 0 } }));
    expect(v.mustPayEstimated).toBe(true);
    expect(v.emergencyTargetCents).toBe(24_000_00);
  });

  it("says which day old balances are from", () => {
    expect(buildLadder(input()).balancesAsOf).toBeNull();
    const old = new Date(2026, 10, 3);
    const v = buildLadder(input({ cards: [{ balanceUpdatedAt: old }] }));
    expect(v.balancesAsOf).toEqual(old);
  });
});

describe("years", () => {
  it("reopens the yearly steps in January but keeps the match and plan answers", () => {
    const next = answersForYear(allDone, 2027);
    expect(next.people[0]).toMatchObject({ match: "done", roth: "todo", k401: "todo" });
    expect(next.hsa).toBe("none");
    const v = buildLadder(input({ now: new Date(2027, 0, 10), cash: input().cash.map((c) => ({ ...c, balanceUpdatedAt: new Date(2027, 0, 9) })) }));
    expect(v.current.id).toBe("roth");
    expect(v.current.note).toContain("for 2026 until the April tax deadline");
  });

  it("uses the year's own limits and falls back to the newest known", () => {
    expect(limitsFor(2026).limits.k401Cents).toBe(24_500_00);
    expect(limitsFor(2027).limits).toMatchObject({ k401Cents: 25_500_00, iraCents: 7_500_00, hsaFamilyCents: 9_000_00 });
    expect(limitsFor(2031).year).toBe(2027);
  });
});

describe("parseLadder", () => {
  it("round-trips a save and drops junk", () => {
    expect(parseLadder(JSON.parse(JSON.stringify(allDone)))).toEqual(allDone);
    expect(parseLadder({ year: 2026 })).toBeNull();
    expect(parseLadder(null)).toBeNull();
    expect(parseLadder({ year: 2026, people: [{ name: "Josh", match: "maybe" }, { name: " " }], mustPayCents: -5 })).toMatchObject({
      mustPayCents: 0,
      people: [{ name: "Josh", match: null }],
    });
  });
});
