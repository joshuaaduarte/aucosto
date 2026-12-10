import { describe, expect, it } from "vitest";
import {
  forecastDay,
  givePriority,
  guessFixed,
  liveLine,
  shouldOfferShift,
  type LiveBlock,
  type LiveInput,
} from "@/lib/live-day";

const at = (h: number, m = 0) => new Date(2026, 11, 8, h, m);
const block = (
  id: string,
  title: string,
  start: [number, number],
  end: [number, number],
  extra: Partial<LiveBlock> = {},
): LiveBlock => ({
  id,
  title,
  startsAt: at(...start),
  endsAt: at(...end),
  fixed: false,
  state: "open",
  ...extra,
});
const base = (patch: Partial<LiveInput>): LiveInput => ({
  now: at(12),
  blocks: [],
  running: null,
  tracked: [],
  usualMinutes: () => null,
  ...patch,
});
const time = (date: Date) =>
  date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

describe("guessFixed / givePriority", () => {
  it("treats people, meetings and linked calendars as fixed", () => {
    expect(guessFixed({ title: "Dinner with Ana" })).toBe(true);
    expect(guessFixed({ title: "Robotaxi meeting" })).toBe(true);
    expect(guessFixed({ title: "Mass at Holy Spirit" })).toBe(true);
    expect(guessFixed({ title: "Anything", sourceTool: "feed" })).toBe(true);
    expect(guessFixed({ title: "Wrap up work" })).toBe(false);
    expect(guessFixed({ title: "Dash work" })).toBe(false);
  });

  it("gives admin first and protects Dash", () => {
    expect(givePriority("Submit apartment maintenance ticket")).toBe(0);
    expect(givePriority("Wrap up work")).toBe(1);
    expect(givePriority("Read")).toBe(2);
    expect(givePriority("Review spec sheets")).toBe(3);
    expect(givePriority("Dash work")).toBe(9);
  });
});

describe("forecastDay", () => {
  it("changes nothing when nothing is tracked", () => {
    const day = forecastDay(
      base({
        now: at(12, 20),
        blocks: [block("lunch", "Lunch", [12, 0], [12, 45]), block("wrap", "Wrap up", [16, 0], [16, 30])],
      }),
    );
    expect(day.changes).toEqual([]);
    expect(day.behindMinutes).toBe(0);
    expect(shouldOfferShift(day, null)).toBe(false);
  });

  it("leaves untracked past blocks as unknown, not missed", () => {
    const day = forecastDay(
      base({ now: at(14), blocks: [block("lunch", "Lunch", [12, 0], [12, 45])] }),
    );
    expect(day.rows[0]!.state).toBe("unknown");
    expect(day.changes).toEqual([]);
  });

  it("pushes later blocks when the running block overruns", () => {
    const day = forecastDay(
      base({
        now: at(13, 15),
        blocks: [
          block("review", "Review spec sheets", [9, 0], [12, 0], { state: "in_progress" }),
          block("lunch", "Lunch", [12, 0], [12, 45]),
          block("walk", "Walk Arlo", [14, 0], [14, 20]),
        ],
        running: { startedAt: at(9, 5), blockId: "review", label: "Review spec sheets" },
        tracked: [],
      }),
    );
    const lunch = day.rows.find((row) => row.id === "lunch")!;
    expect(time(lunch.forecastStart)).toBe("1:15 PM");
    expect(time(lunch.forecastEnd)).toBe("2:00 PM");
    expect(lunch.change).toBe("shift");
    // The walk was at 2:00 and lunch now ends at 2:00: it holds.
    expect(day.rows.find((row) => row.id === "walk")!.change).toBe("none");
    expect(day.behindMinutes).toBe(75);
    expect(shouldOfferShift(day, null)).toBe(true);
  });

  it("uses the usual length for what is running", () => {
    const day = forecastDay(
      base({
        now: at(9, 30),
        blocks: [
          block("dash", "Dash work", [9, 0], [10, 0], { state: "in_progress" }),
          block("mail", "Emails", [10, 0], [10, 30]),
        ],
        running: { startedAt: at(9, 0), blockId: "dash", label: "Dash work" },
        usualMinutes: (title) => (title === "Dash work" ? 80 : null),
      }),
    );
    expect(time(day.current!.expectedEnd)).toBe("10:20 AM");
    expect(time(day.rows.find((row) => row.id === "mail")!.forecastStart)).toBe("10:20 AM");
  });

  it("shortens the least important block to protect a fixed one", () => {
    const day = forecastDay(
      base({
        now: at(16, 45),
        blocks: [
          block("work", "Work at Lucid", [13, 0], [16, 0], { state: "in_progress" }),
          block("wrap", "Wrap up work", [16, 0], [16, 30]),
          block("drive", "Commute home", [16, 30], [17, 0]),
          block("dinner", "Dinner with Ana", [17, 30], [18, 30], { fixed: true }),
        ],
        running: { startedAt: at(13, 0), blockId: "work", label: "Work at Lucid" },
      }),
    );
    const wrap = day.changes.find((change) => change.id === "wrap")!;
    expect(wrap.kind).toBe("shorten");
    expect(time(wrap.to.startsAt)).toBe("4:45 PM");
    expect(time(wrap.to.endsAt)).toBe("5:00 PM");
    const drive = day.changes.find((change) => change.id === "drive")!;
    expect(drive.kind).toBe("shift");
    expect(time(drive.to.endsAt)).toBe("5:30 PM");
    expect(day.rows.find((row) => row.id === "dinner")!.change).toBe("none");
    const line = liveLine(day, time);
    expect(line.headline).toBe("Running 45 min behind.");
    expect(line.detail).toBe("Dinner with Ana at 5:30 PM still fits if Wrap up work drops to 15 min.");
  });

  it("moves a block past the fixed one, then to tomorrow, when shortening is not enough", () => {
    const day = forecastDay(
      base({
        now: at(17, 10),
        blocks: [
          block("work", "Work at Lucid", [13, 0], [16, 0], { state: "in_progress" }),
          block("ticket", "Submit maintenance ticket", [16, 0], [16, 20]),
          block("drive", "Commute home", [16, 30], [17, 0]),
          block("dinner", "Dinner with Ana", [17, 30], [20, 55], { fixed: true }),
        ],
        running: { startedAt: at(13, 0), blockId: "work", label: "Work at Lucid" },
      }),
    );
    // 20 min before dinner: the ticket gives way; the drive alone still does
    // not fit, so it is carried too. After dinner only 5 min remain today.
    const ticket = day.changes.find((change) => change.id === "ticket")!;
    expect(ticket.kind).toBe("tomorrow");
    expect(ticket.to.startsAt.getDate()).toBe(9);
    expect(time(ticket.to.startsAt)).toBe("4:00 PM");
    expect(day.rows.find((row) => row.id === "dinner")!.forecastStart).toEqual(at(17, 30));
  });

  it("shortens what can shrink, never the drive, and reports the real slip", () => {
    const day = forecastDay(
      base({
        now: at(17, 10),
        blocks: [
          block("work", "Work at Lucid", [13, 0], [16, 20], { state: "in_progress" }),
          block("wrap", "Wrap up work", [16, 20], [16, 50]),
          block("drive", "Commute home", [16, 50], [17, 20]),
          block("dinner", "Dinner with Ana", [17, 50], [18, 50], { fixed: true }),
          block("read", "Read", [18, 55], [19, 25]),
        ],
        running: { startedAt: at(13, 0), blockId: "work", label: "Work at Lucid" },
      }),
    );
    const wrap = day.changes.find((change) => change.id === "wrap")!;
    expect(wrap.kind).toBe("shorten");
    expect([time(wrap.to.startsAt), time(wrap.to.endsAt)]).toEqual(["5:10 PM", "5:20 PM"]);
    const drive = day.changes.find((change) => change.id === "drive")!;
    expect(drive.kind).toBe("shift");
    expect([time(drive.to.startsAt), time(drive.to.endsAt)]).toEqual(["5:20 PM", "5:50 PM"]);
    expect(day.changes.find((change) => change.id === "read")).toBeUndefined();
    expect(day.behindMinutes).toBe(50);
  });

  it("shortens a block into the room left before a fixed one", () => {
    const day = forecastDay(
      base({
        now: at(9, 40),
        blocks: [
          block("specs", "Spec sheets", [8, 0], [9, 0], { state: "in_progress" }),
          block("mail", "Emails", [9, 0], [9, 45]),
          block("sync", "Team meeting", [10, 0], [10, 30], { fixed: true }),
          block("deep", "Deep work", [10, 30], [12, 0]),
        ],
        running: { startedAt: at(8, 0), blockId: "specs", label: "Spec sheets" },
      }),
    );
    // 20 min is left before the meeting: 45 min of email can shrink to that.
    const mail = day.changes.find((change) => change.id === "mail")!;
    expect(mail.kind).toBe("shorten");
    expect([time(mail.to.startsAt), time(mail.to.endsAt)]).toEqual(["9:40 AM", "10:00 AM"]);
    expect(day.rows.find((row) => row.id === "deep")!.change).toBe("none");
  });

  it("carries a block after the fixed one and the blocks that belong there", () => {
    const day = forecastDay(
      base({
        now: at(9, 55),
        blocks: [
          block("specs", "Spec sheets", [8, 0], [9, 0], { state: "in_progress" }),
          block("mail", "Emails", [9, 0], [9, 45]),
          block("sync", "Team meeting", [10, 0], [10, 30], { fixed: true }),
          block("deep", "Deep work", [10, 30], [12, 0]),
        ],
        running: { startedAt: at(8, 0), blockId: "specs", label: "Spec sheets" },
      }),
    );
    const mail = day.changes.find((change) => change.id === "mail")!;
    expect(mail.kind).toBe("shift");
    expect(time(mail.to.startsAt)).toBe("12:00 PM");
    expect(day.rows.find((row) => row.id === "deep")!.change).toBe("none");
  });

  it("never shortens a protected block", () => {
    const day = forecastDay(
      base({
        now: at(6, 30),
        blocks: [
          block("journal", "Journal", [5, 0], [5, 30], { state: "in_progress" }),
          block("dash", "Dash work", [5, 30], [6, 50]),
          block("mass", "Mass at Holy Spirit", [7, 0], [7, 40], { fixed: true }),
        ],
        running: { startedAt: at(5, 0), blockId: "journal", label: "Journal" },
      }),
    );
    const dash = day.changes.find((change) => change.id === "dash")!;
    expect(dash.kind).not.toBe("shorten");
    expect(time(dash.to.startsAt)).toBe("7:40 AM");
  });

  it("treats a tracked-over block as still to do", () => {
    const day = forecastDay(
      base({
        now: at(11, 0),
        blocks: [block("mail", "Emails", [10, 0], [10, 30]), block("specs", "Spec sheets", [10, 30], [12, 0])],
        tracked: [{ startsAt: at(9, 0), endsAt: at(10, 55) }],
      }),
    );
    // Nothing is running, so the block meant to be underway is assumed to
    // be; the one that got tracked over comes after it.
    expect(day.rows.find((row) => row.id === "specs")!.change).toBe("none");
    expect(time(day.rows.find((row) => row.id === "mail")!.forecastStart)).toBe("12:00 PM");
  });

  it("matches an unlinked timer to its block by name", () => {
    const day = forecastDay(
      base({
        now: at(12, 30),
        blocks: [block("lunch", "Lunch", [12, 0], [12, 45]), block("next", "Spec sheets", [12, 45], [14, 0])],
        running: { startedAt: at(12, 20), blockId: null, label: "Lunch" },
      }),
    );
    expect(day.rows.find((row) => row.id === "lunch")!.state).toBe("in_progress");
    expect(time(day.rows.find((row) => row.id === "next")!.forecastStart)).toBe("1:05 PM");
  });

  it("says when a fixed block is at risk", () => {
    const day = forecastDay(
      base({
        now: at(17, 40),
        blocks: [
          block("work", "Work at Lucid", [13, 0], [16, 0], { state: "in_progress" }),
          block("dinner", "Dinner with Ana", [17, 30], [18, 30], { fixed: true }),
        ],
        running: { startedAt: at(13, 0), blockId: "work", label: "Work at Lucid" },
      }),
    );
    expect(day.atRisk[0]).toMatchObject({ id: "dinner", lateMinutes: 10 });
    expect(day.changes).toEqual([]);
  });

  it("skips blocks an earlier shift already moved to tomorrow", () => {
    const day = forecastDay(
      base({
        now: at(15, 0),
        blocks: [block("read", "Read", [16, 0], [16, 30], { deferred: true })],
        running: { startedAt: at(14, 0), blockId: null, label: "Something" },
      }),
    );
    expect(day.rows[0]!.state).toBe("deferred");
    expect(day.changes).toEqual([]);
  });

  it("stays quiet after Keep my times until the slip grows", () => {
    const input = base({
      now: at(13, 15),
      blocks: [
        block("review", "Review", [9, 0], [12, 0], { state: "in_progress" }),
        block("lunch", "Lunch", [12, 0], [12, 45]),
      ],
      running: { startedAt: at(9, 0), blockId: "review", label: "Review" },
    });
    const day = forecastDay(input);
    expect(shouldOfferShift(day, 70)).toBe(false);
    expect(shouldOfferShift(day, 55)).toBe(true);
  });
});

describe("liveLine wording", () => {
  const time = (date: Date) => `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  const at = (hour: number, minute = 0) => new Date(2026, 11, 9, hour, minute);
  const change = (title: string, kind: "tomorrow" | "shorten") => ({
    id: title,
    title,
    kind,
    from: { startsAt: at(9), endsAt: at(10) },
    to: { startsAt: at(15), endsAt: at(15, 30) },
  });
  const day = (behindMinutes: number, titles: string[], kind: "tomorrow" | "shorten" = "tomorrow") => ({
    rows: [],
    behindMinutes,
    changes: titles.map((title) => change(title, kind)),
    atRisk: [],
    nextFixed: null,
    current: null,
  });

  it("says long slips in hours", () => {
    expect(liveLine(day(405, ["A"]), time).headline).toBe("Running 6h 45m behind.");
    expect(liveLine(day(120, ["A"]), time).headline).toBe("Running 2h behind.");
  });

  it("names two gives and counts the rest", () => {
    expect(liveLine(day(90, ["A", "B"]), time).detail).toBe(
      "Everything else fits if A moves to tomorrow and B moves to tomorrow.",
    );
    const long = liveLine(day(90, ["A", "B", "C", "D", "E"], "shorten"), time);
    expect(long.detail).toBe(
      "Everything else fits if A drops to 30 min, B drops to 30 min and 3 more blocks give way.",
    );
    expect(long.changes).toHaveLength(5);
  });
});

describe("forecastDay: time logged without a link", () => {
  it("counts a past block as done when same-name time started near it", () => {
    const day = forecastDay(
      base({
        now: at(8),
        blocks: [block("s", "Stretch", [6, 35], [6, 45]), block("d", "Dash", [6, 45], [7, 25])],
        tracked: [
          { startsAt: at(6, 54), endsAt: at(7, 1), label: "Stretch" },
          { startsAt: at(7, 1), endsAt: at(7, 25), label: "Chess" },
        ],
      }),
    );
    expect(day.rows.find((row) => row.id === "s")?.state).toBe("done");
    // Dash had other time over it and nothing under its own name: still to do.
    expect(day.changes.map((change) => change.title)).toEqual(["Dash"]);
  });

  it("leaves a block that ended hours ago alone instead of putting it back in line", () => {
    const day = forecastDay(
      base({
        now: at(14),
        blocks: [block("d", "Dash", [6, 45], [7, 25]), block("w", "Write", [12, 30], [13, 30])],
        tracked: [
          { startsAt: at(6, 30), endsAt: at(7, 30), label: "Chess" },
          { startsAt: at(12, 30), endsAt: at(13, 45), label: "Errands" },
        ],
      }),
    );
    // Write just slipped: still to do. Dash was this morning: not re-queued.
    expect(day.changes.map((change) => change.title)).toEqual(["Write"]);
    expect(day.rows.find((row) => row.id === "d")?.state).toBe("unknown");
  });

  it("ignores same-name time from a different part of the day", () => {
    const day = forecastDay(
      base({
        now: at(12),
        blocks: [block("r", "Read", [6, 0], [6, 30])],
        tracked: [
          { startsAt: at(6, 0), endsAt: at(6, 30), label: "Email" },
          { startsAt: at(10, 0), endsAt: at(10, 30), label: "Read" },
        ],
      }),
    );
    expect(day.rows.find((row) => row.id === "r")?.state).not.toBe("done");
  });
});

describe("liveLine: a day that drifted", () => {
  const time = (date: Date) => `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  const when = (hour: number) => new Date(2026, 11, 9, hour, 0);
  const change = (title: string, kind: "tomorrow" | "shift") => ({
    id: title,
    title,
    kind,
    from: { startsAt: when(9), endsAt: when(10) },
    to: { startsAt: when(15), endsAt: when(16) },
  });
  const day = (behindMinutes: number, kinds: Array<"tomorrow" | "shift">) => ({
    rows: [],
    behindMinutes,
    changes: kinds.map((kind, index) => change(`Block ${index}`, kind)),
    atRisk: [],
    nextFixed: null,
    current: null,
  });

  it("counts blocks instead of hours once the slip is large", () => {
    const line = liveLine(day(400, ["shift", "shift", "shift", "tomorrow"]), time);
    expect(line.mode).toBe("drifted");
    expect(line.headline).toBe("4 planned blocks haven't happened.");
    expect(line.detail).toBe("3 can still fit later today and 1 would move to tomorrow.");
  });

  it("says so when nothing fits today", () => {
    const line = liveLine(day(60, ["tomorrow", "tomorrow", "tomorrow"]), time);
    expect(line.mode).toBe("drifted");
    expect(line.detail).toBe("None of them fit in what is left of today, so they would move to tomorrow.");
  });

  it("stays a plain slip for a small one", () => {
    expect(liveLine(day(45, ["shift", "shift", "shift"]), time).mode).toBe("behind");
  });
});
