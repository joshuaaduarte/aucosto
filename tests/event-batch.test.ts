import { describe, expect, it } from "vitest";
import { covers, planEventReads, rowsForAsk, type EventAsk } from "@/lib/event-batch";

const ask = (type: string, day: number, limit = 200): EventAsk => ({
  type,
  since: new Date(Date.UTC(2026, 11, day)),
  limit,
});

describe("covers", () => {
  it("needs the same type, an earlier start and room for as many rows", () => {
    expect(covers(ask("phone.app_opened", 1), ask("phone.app_opened", 5, 10))).toBe(true);
    expect(covers(ask("phone.app_opened", 1, 5), ask("phone.app_opened", 5, 10))).toBe(false);
    expect(covers(ask("phone.app_opened", 5), ask("phone.app_opened", 1, 10))).toBe(false);
    expect(covers(ask("phone.app_closed", 1), ask("phone.app_opened", 5, 10))).toBe(false);
  });
});

describe("planEventReads", () => {
  it("reads once for asks another one covers, whatever order they came in", () => {
    const asks = [ask("a.x", 10, 50), ask("b.y", 3), ask("a.x", 1, 100), ask("a.x", 10, 50)];
    const { reads, answeredBy } = planEventReads(asks);
    expect(reads).toHaveLength(2);
    asks.forEach((wanted, index) => expect(covers(reads[answeredBy[index]!]!, wanted)).toBe(true));
  });

  it("does not turn 'just the latest' into a long read", () => {
    const { reads } = planEventReads([ask("a.x", 1, 1), ask("a.x", 10, 4000)]);
    expect(reads.map((read) => read.limit).sort()).toEqual([1, 4000]);
  });
});

describe("rowsForAsk", () => {
  it("gives exactly what the narrow ask would have read", () => {
    const rows = [9, 8, 7, 6, 5, 4, 3, 2, 1].map((day) => ({ at: new Date(Date.UTC(2026, 11, day)) }));
    expect(rowsForAsk(rows, ask("a.x", 5)).map((row) => row.at.getUTCDate())).toEqual([9, 8, 7, 6, 5]);
    expect(rowsForAsk(rows, ask("a.x", 5, 2)).map((row) => row.at.getUTCDate())).toEqual([9, 8]);
  });
});
