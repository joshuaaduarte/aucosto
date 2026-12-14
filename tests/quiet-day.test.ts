import { describe, expect, it } from "vitest";
import {
  MAX_ROWS,
  draftQuietDay,
  isQuietDay,
  quietDayNudge,
  quietDayStart,
  quietHeadline,
  subtractSpans,
  suggestQuietLabels,
} from "@/lib/quiet-day";

// Local times on one day (the test runner's zone, like the app's server pin).
const at = (hhmm: string, day = "2026-12-14") => {
  const [h, m] = hhmm.split(":").map(Number);
  const date = new Date(`${day}T00:00:00`);
  date.setHours(h!, m!, 0, 0);
  return date;
};
const span = (from: string, to: string) => ({ startsAt: at(from), endsAt: at(to) });
const hhmm = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

describe("isQuietDay", () => {
  const base = { now: at("12:30"), entries: [], plannedBlocks: 0, restDay: false };

  it("is quiet at midday with nothing logged and no plan", () => {
    expect(isQuietDay(base)).toBe(true);
  });

  it("waits until late morning", () => {
    expect(isQuietDay({ ...base, now: at("10:59") })).toBe(false);
    expect(isQuietDay({ ...base, now: at("11:00") })).toBe(true);
  });

  it("still counts as quiet when only the phone logged trips", () => {
    expect(
      isQuietDay({
        ...base,
        entries: [{ startedAt: at("08:00"), endedAt: at("08:20"), fromPhone: true }],
      }),
    ).toBe(true);
  });

  it("is not quiet once anything else is logged or a timer runs", () => {
    expect(
      isQuietDay({ ...base, entries: [{ startedAt: at("09:00"), endedAt: at("10:00"), fromPhone: false }] }),
    ).toBe(false);
    expect(
      isQuietDay({ ...base, entries: [{ startedAt: at("09:00"), endedAt: null, fromPhone: false }] }),
    ).toBe(false);
  });

  it("leaves planned days and rest days alone", () => {
    expect(isQuietDay({ ...base, plannedBlocks: 3 })).toBe(false);
    expect(isQuietDay({ ...base, restDay: true })).toBe(false);
  });
});

describe("quietDayStart", () => {
  it("uses the wake time when there is one", () => {
    expect(hhmm(quietDayStart({ now: at("12:00"), wakeTime: "05:40", usual: [], phone: [] }))).toBe("05:40");
  });

  it("ignores a wake time that is still ahead", () => {
    expect(
      hhmm(quietDayStart({ now: at("12:00"), wakeTime: "13:00", usual: [span("06:45", "07:45")], phone: [] })),
    ).toBe("06:45");
  });

  it("falls back to the first usual block or phone trip, then 7:00", () => {
    expect(
      hhmm(
        quietDayStart({
          now: at("12:00"),
          wakeTime: null,
          usual: [span("06:45", "07:45")],
          phone: [span("06:10", "06:30")],
        }),
      ),
    ).toBe("06:10");
    expect(hhmm(quietDayStart({ now: at("12:00"), wakeTime: null, usual: [], phone: [] }))).toBe("07:00");
  });
});

describe("subtractSpans", () => {
  it("cuts holes and keeps the pieces in order", () => {
    const pieces = subtractSpans(span("08:00", "12:00"), [span("09:00", "09:30"), span("11:00", "13:00")]);
    expect(pieces.map((p) => `${hhmm(p.startsAt)}-${hhmm(p.endsAt)}`)).toEqual([
      "08:00-09:00",
      "09:30-11:00",
    ]);
  });

  it("returns nothing when fully covered", () => {
    expect(subtractSpans(span("08:00", "09:00"), [span("07:00", "10:00")])).toEqual([]);
  });
});

describe("draftQuietDay", () => {
  const usual = [
    { title: "Dash", ...span("06:45", "07:46") },
    { title: "Walk Arlo", ...span("07:46", "07:57") },
    { title: "Get ready", ...span("07:57", "08:17") },
    { title: "Lunch", ...span("12:00", "12:45") },
  ];

  it("lays the usual day under what the phone saw and names nothing it doesn't know", () => {
    const rows = draftQuietDay({
      now: at("12:30"),
      dayStart: at("06:30"),
      usual,
      phone: [span("08:20", "08:45")],
    });
    expect(rows.map((r) => [r.kind, r.kind === "usual" ? r.title : "?", hhmm(r.startsAt), hhmm(r.endsAt)])).toEqual([
      ["usual", "Dash", "06:45", "07:46"],
      ["usual", "Walk Arlo", "07:46", "07:57"],
      ["usual", "Get ready", "07:57", "08:17"],
      ["gap", "?", "08:45", "12:00"],
      ["usual", "Lunch", "12:00", "12:30"],
    ]);
  });

  it("drops a usual block the phone mostly covered, and short gaps", () => {
    const rows = draftQuietDay({
      now: at("08:30"),
      dayStart: at("06:45"),
      usual: [{ title: "Walk Arlo", ...span("07:00", "07:20") }],
      phone: [span("07:05", "07:20")],
    });
    // 07:00-07:05 is under 10 minutes; 06:45-07:05 is under 30.
    expect(rows.map((r) => [r.kind, hhmm(r.startsAt), hhmm(r.endsAt)])).toEqual([["gap", "07:20", "08:30"]]);
  });

  it("with no usual day, the uncovered morning is one row to name", () => {
    const rows = draftQuietDay({ now: at("11:30"), dayStart: at("07:00"), usual: [], phone: [span("09:00", "09:20")] });
    expect(rows.map((r) => [r.kind, hhmm(r.startsAt), hhmm(r.endsAt)])).toEqual([
      ["gap", "07:00", "09:00"],
      ["gap", "09:20", "11:30"],
    ]);
  });

  it("never drafts past now and caps the rows", () => {
    const many = Array.from({ length: 20 }, (_, i) => {
      const start = at("06:00");
      start.setMinutes(start.getMinutes() + i * 15);
      const end = new Date(start.getTime() + 15 * 60_000);
      return { title: `Block ${i}`, startsAt: start, endsAt: end };
    });
    const rows = draftQuietDay({ now: at("09:00"), dayStart: at("06:00"), usual: many, phone: [] });
    expect(rows.length).toBe(MAX_ROWS);
    expect(rows.every((r) => r.endsAt <= at("09:00"))).toBe(true);
  });

  it("is empty before the day starts", () => {
    expect(draftQuietDay({ now: at("06:00"), dayStart: at("07:00"), usual, phone: [] })).toEqual([]);
  });
});

describe("suggestQuietLabels", () => {
  it("ranks by time, merges names, leaves phone trips out", () => {
    const labels = suggestQuietLabels([
      { label: "Work", category: "work", minutes: 400, fromPhone: false },
      { label: "work", category: "work", minutes: 300, fromPhone: false },
      { label: "Dash", category: "dash", minutes: 500, fromPhone: false },
      { label: "Drive", category: "commute", minutes: 900, fromPhone: true },
      { label: "Read", category: "reading", minutes: 30, fromPhone: false },
    ]);
    expect(labels.map((l) => l.label)).toEqual(["Work", "Dash", "Read"]);
    expect(labels[0]!.category).toBe("work");
  });
});

describe("wording", () => {
  it("says what the phone logged, plainly", () => {
    expect(quietHeadline(at("07:10"), 33)).toBe(
      "Only your phone has logged anything since 7:10 AM (33m of drives and walks).",
    );
    expect(quietHeadline(at("07:10"), 0)).toBe("Nothing logged since 7:10 AM.");
  });

  it("the nudge points at the card", () => {
    expect(quietDayNudge(4).url).toBe("/app#quiet-day");
    expect(quietDayNudge(0).body).toMatch(/fill in the morning/);
  });
});
