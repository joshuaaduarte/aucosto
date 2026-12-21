import { describe, expect, it } from "vitest";
import { endOfDayAnchor, isAfterAnchor, newerFileBalance } from "@/lib/finance-anchor";
import { fileKey, guessFileAccount } from "@/lib/finance-file-account";
import { moneyFreshness, spendingGapLabel } from "@/lib/finance-freshness";

const now = new Date(2026, 11, 21, 14);
const day = (m: number, d: number) => new Date(2026, m - 1, d);
const checking = (at: Date) => ({ kind: "checking", balanceUpdatedAt: at });

describe("moneyFreshness", () => {
  it("dates every figure when balances and entries are both old", () => {
    const f = moneyFreshness({ accounts: [checking(day(11, 3))], history: [{ date: day(11, 1) }], now });
    expect(f.staleDays).toBe(48);
    expect(f.staleAsOf).toEqual(day(11, 3));
    expect(spendingGapLabel(f, now)).toBe("Nothing logged since Nov 1");
  });

  it("stays quiet while entries are recent, even over an old balance", () => {
    const f = moneyFreshness({ accounts: [checking(day(11, 3))], history: [{ date: day(12, 20) }], now });
    expect(f.staleAsOf).toBeNull();
    expect(spendingGapLabel(f, now)).toBeNull();
  });

  it("knows a fresh balance doesn't say what was spent", () => {
    const f = moneyFreshness({ accounts: [checking(now)], history: [{ date: day(11, 1) }], now });
    expect(f.staleAsOf).toBeNull();
    expect(f.spendingUnknown).toBe(true);
  });

  it("ignores entries dated ahead and a 401k updated alone", () => {
    const f = moneyFreshness({
      accounts: [checking(day(11, 3)), { kind: "retirement", balanceUpdatedAt: now }],
      history: [{ date: day(12, 28) }],
      now,
    });
    expect(f.lastEntryAt).toBeNull();
    expect(f.staleAsOf).toEqual(day(11, 3));
    expect(spendingGapLabel(f, now)).toBe("Nothing logged yet");
  });

  it("has nothing to date without accounts", () => {
    expect(moneyFreshness({ accounts: [], history: [], now }).staleAsOf).toBeNull();
  });
});

describe("guessFileAccount", () => {
  const accounts = [
    { id: "chk", name: "Chase Checking" },
    { id: "sap", name: "Chase Sapphire 1234" },
    { id: "amex", name: "Amex Gold" },
  ];

  it("keeps the same key from month to month", () => {
    expect(fileKey("Chase1234_Activity20261101_20261130.CSV")).toBe(fileKey("Chase1234_Activity20261201_20261221 (1).CSV"));
    expect(fileKey("statement-Dec-2026.pdf")).toBe(fileKey("statement-Nov-2026.pdf"));
  });

  it("goes by card ending, then by name, and never picks between ties", () => {
    expect(guessFileAccount("Chase1234_Activity_20261220.CSV", accounts)).toBe("sap");
    expect(guessFileAccount("amex-gold.csv", accounts)).toBe("amex");
    expect(guessFileAccount("chase.csv", accounts)).toBeNull();
    expect(guessFileAccount("activity.csv", accounts)).toBeNull();
  });

  it("prefers what you picked last time, unless that account is gone", () => {
    const key = fileKey("activity.csv");
    expect(guessFileAccount("activity.csv", accounts, { [key]: "amex" })).toBe("amex");
    expect(guessFileAccount("activity.csv", accounts, { [key]: "gone" })).toBeNull();
  });
});

describe("newerFileBalance", () => {
  const rows = [
    { date: day(12, 20), runningBalanceCents: 250_000 },
    { date: day(12, 20), runningBalanceCents: 260_000 },
    { date: day(12, 1), runningBalanceCents: 300_000 },
  ];

  it("offers the closing balance of a file newer than the typed one", () => {
    expect(newerFileBalance(rows, checking(day(11, 3)), now)).toEqual({ balanceCents: 250_000, asOf: day(12, 20) });
  });

  it("doesn't for older files, cards, or a newest row without a balance", () => {
    expect(newerFileBalance(rows, checking(day(12, 21)), now)).toBeNull();
    expect(newerFileBalance(rows, { kind: "credit_card", balanceUpdatedAt: day(11, 3) }, now)).toBeNull();
    expect(newerFileBalance([{ date: day(12, 21) }, ...rows], checking(day(11, 3)), now)).toBeNull();
  });

  it("doesn't count the closing day's own rows twice", () => {
    const anchor = endOfDayAnchor(day(12, 20), now);
    expect(isAfterAnchor({ date: day(12, 20), createdAt: now }, anchor)).toBe(false);
    expect(isAfterAnchor({ date: day(12, 21), createdAt: now }, anchor)).toBe(true);
    expect(endOfDayAnchor(day(12, 21), now)).toEqual(now);
  });
});
