import { describe, expect, it } from "vitest";
import {
  deriveCalendarSignals,
  deriveTodayBuckets,
  formatCalendarTimeRange,
  startOfCalendarWeek,
} from "@/app/app/calendar/_lib/derive";
import type { CalendarItem, FinanceAccount, TimeEntry } from "@/generated/prisma/client";

function calendarItem(overrides: Partial<CalendarItem> = {}): CalendarItem {
  const now = new Date("2026-05-21T09:00:00.000Z");
  return {
    id: "cal-1",
    userId: "user-1",
    title: "Deep work",
    kind: "block",
    status: "confirmed",
    startsAt: now,
    endsAt: new Date("2026-05-21T10:00:00.000Z"),
    allDay: false,
    categoryId: null,
    sourceTool: null,
    sourceRefId: null,
    notes: null,
    location: null,
    externalId: null,
    recurrenceRule: null,
    recurrenceParentId: null,
    recurrenceOriginalStart: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function account(overrides: Partial<FinanceAccount> = {}): FinanceAccount {
  const now = new Date();
  const dueDate = new Date();
  dueDate.setDate(dueDate.getDate() + 2);
  return {
    id: "acc-1",
    userId: "user-1",
    connectionId: null,
    externalId: null,
    syncSource: "manual",
    name: "Visa",
    kind: "credit_card",
    currency: "USD",
    includeInNetWorth: true,
    includeInCashPosition: false,
    currentBalanceCents: -32000,
    balanceUpdatedAt: now,
    statementBalanceCents: -32000,
    dueDate,
    creditLimitCents: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function runningEntry(overrides: Partial<TimeEntry> = {}): Pick<TimeEntry, "label" | "startedAt"> {
  return {
    label: "Planning block",
    startedAt: new Date(Date.now() - 30 * 60 * 1000),
    ...overrides,
  } as Pick<TimeEntry, "label" | "startedAt">;
}

describe("calendar derive helpers", () => {
  it("surfaces empty-day pressure when nothing is planned", () => {
    const signals = deriveCalendarSignals({
      todayItems: [],
      runningEntry: null,
      weekTotalMs: 0,
      accounts: [],
    });

    expect(signals.some((signal) => signal.title.includes("No intentional blocks yet"))).toBe(true);
  });

  it("includes finance pressure when a card is due soon", () => {
    const signals = deriveCalendarSignals({
      todayItems: [calendarItem()],
      runningEntry: null,
      weekTotalMs: 4 * 60 * 60 * 1000,
      accounts: [account()],
    });

    expect(signals.some((signal) => signal.title.includes("due in"))).toBe(true);
  });

  it("formats all-day entries cleanly", () => {
    expect(formatCalendarTimeRange(calendarItem({ allDay: true }))).toBe("All day");
  });

  it("splits today into now, next, later, and needs attention", () => {
    const now = new Date("2026-05-21T09:30:00.000Z");
    const buckets = deriveTodayBuckets(
      [
        calendarItem({
          id: "past",
          startsAt: new Date("2026-05-21T07:00:00.000Z"),
          endsAt: new Date("2026-05-21T08:00:00.000Z"),
        }),
        calendarItem({
          id: "active",
          startsAt: new Date("2026-05-21T09:00:00.000Z"),
          endsAt: new Date("2026-05-21T10:00:00.000Z"),
        }),
        calendarItem({
          id: "next",
          startsAt: new Date("2026-05-21T11:00:00.000Z"),
          endsAt: new Date("2026-05-21T12:00:00.000Z"),
        }),
        calendarItem({
          id: "later",
          startsAt: new Date("2026-05-21T13:00:00.000Z"),
          endsAt: new Date("2026-05-21T14:00:00.000Z"),
        }),
      ],
      now,
    );

    expect(buckets.now.map((item) => item.id)).toEqual(["active"]);
    expect(buckets.next.map((item) => item.id)).toEqual(["next"]);
    expect(buckets.later.map((item) => item.id)).toEqual(["later"]);
    expect(buckets.needsAttention.map((item) => item.id)).toEqual(["past"]);
  });

  it("starts calendar weeks on monday", () => {
    const start = startOfCalendarWeek(new Date("2026-05-24T20:00:00.000Z"));
    expect(start.getUTCDay()).toBe(1);
  });

  it("mentions a live timer when one is running", () => {
    const signals = deriveCalendarSignals({
      todayItems: [calendarItem()],
      runningEntry: runningEntry(),
      weekTotalMs: 4 * 60 * 60 * 1000,
      accounts: [],
    });

    expect(signals[0]?.title).toContain("Timer is already live");
  });
});

describe("deriveTodayBuckets with linked time", () => {
  const at = (hhmm: string) => new Date(`2026-12-09T${hhmm}:00`);
  const block = (id: string, start: string, end: string) =>
    ({
      id,
      title: id,
      kind: "block",
      status: "confirmed",
      startsAt: at(start),
      endsAt: at(end),
    }) as unknown as import("@/generated/prisma/client").CalendarItem;

  it("drops worked blocks from needs-attention and upcoming, and puts running ones in now", () => {
    const work = new Map([
      ["past-worked", { workedMinutes: 40, finishedCount: 1, firstStartedAt: at("08:05"), running: false }],
      ["later-worked", { workedMinutes: 20, finishedCount: 1, firstStartedAt: at("10:00"), running: false }],
      ["later-running", { workedMinutes: 0, finishedCount: 0, firstStartedAt: at("10:30"), running: true }],
    ]);
    const buckets = deriveTodayBuckets(
      [
        block("past-worked", "08:00", "09:00"),
        block("past-missed", "09:00", "09:30"),
        block("later-worked", "14:00", "15:00"),
        block("later-running", "16:00", "17:00"),
        block("later-open", "18:00", "19:00"),
      ],
      at("11:00"),
      work,
    );
    expect(buckets.needsAttention.map((item) => item.id)).toEqual(["past-missed"]);
    expect(buckets.now.map((item) => item.id)).toEqual(["later-running"]);
    expect(buckets.next.map((item) => item.id)).toEqual(["later-open"]);
    expect(buckets.later).toEqual([]);
  });
});
