process.env.TZ = "America/Los_Angeles";

import { describe, expect, it } from "vitest";
import {
  appLockState,
  autoLockTaskIds,
  isFocusTimer,
  lockDayLine,
  lockHeadline,
  lockHint,
  lockPickCandidates,
  lockTaskIdsFromMeta,
  type LockPickCandidate,
  type LockTask,
} from "@/lib/app-lock";

const at = (hhmm: string, day = 15) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2026, 11, day, h, m);
};
const task = (id: string, doneAt?: string): LockTask => ({
  id,
  title: `Task ${id}`,
  done: Boolean(doneAt),
  doneAt: doneAt ? at(doneAt) : null,
});
const span = (start: string, end: string) => ({ start: at(start), end: at(end) });
const base = {
  enabled: true,
  now: at("12:00"),
  todayStart: at("00:00"),
  tasks: [task("a"), task("b"), task("c")],
  doneToday: [] as { id: string; at: Date }[],
  lowDay: false,
  focus: null,
  emergencies: [] as Date[],
  sessions: [] as { start: Date; end: Date }[],
};
const allDone = [task("a", "08:00"), task("b", "09:00"), task("c", "10:00")];

describe("appLockState: earn it", () => {
  it("stays locked until every picked task is closed", () => {
    const state = appLockState({ ...base, tasks: [task("a", "08:00"), task("b", "09:00"), task("c")] });
    expect(state).toMatchObject({ status: "tasks", locked: true, needed: 3, earnedMinutes: 0, minutesLeft: 0 });
  });

  it("an extra task does not stand in for a picked one", () => {
    const state = appLockState({ ...base, doneToday: [{ id: "x", at: at("09:00") }] });
    expect(state.status).toBe("tasks");
  });

  it("earns 20 minutes, spent by time in the app and not by the clock", () => {
    const state = appLockState({ ...base, tasks: allDone, sessions: [span("10:30", "10:42")] });
    expect(state).toMatchObject({ status: "earned", locked: false, earnedMinutes: 20, minutesLeft: 8 });
  });

  it("does not count time in the app before the unlock", () => {
    const state = appLockState({ ...base, tasks: allDone, sessions: [span("09:30", "10:05")] });
    expect(state.minutesLeft).toBe(15);
  });

  it("locks again when the minutes are used, with under a minute left counting as used", () => {
    const state = appLockState({ ...base, tasks: allDone, sessions: [span("10:30", "10:50")] });
    expect(state).toMatchObject({ status: "spent", locked: true, minutesLeft: 0 });
    const nearly = { start: at("10:30"), end: new Date(at("10:49").getTime() + 30_000) };
    expect(appLockState({ ...base, tasks: allDone, sessions: [nearly] }).locked).toBe(true);
  });

  it("adds 10 minutes per extra task, closed before or after the unlock", () => {
    const doneToday = [
      ...allDone.map((t) => ({ id: t.id, at: t.doneAt! })),
      { id: "x", at: at("07:00") },
      { id: "y", at: at("11:00") },
    ];
    const state = appLockState({ ...base, tasks: allDone, doneToday });
    expect(state).toMatchObject({ extraDone: 2, earnedMinutes: 40, minutesLeft: 40 });
  });

  it("never builds a debt: going over, then closing a task, still earns the full 10", () => {
    const state = appLockState({
      ...base,
      tasks: allDone,
      doneToday: [{ id: "x", at: at("11:30") }],
      sessions: [span("10:10", "11:10")],
    });
    expect(state).toMatchObject({ status: "earned", minutesLeft: 10 });
  });

  it("needs only one task on a low day, and the others become extras", () => {
    const one = appLockState({ ...base, lowDay: true, tasks: [task("a"), task("b", "09:00"), task("c")] });
    expect(one).toMatchObject({ status: "earned", needed: 1, minutesLeft: 20 });
    expect(appLockState({ ...base, lowDay: true, tasks: allDone }).minutesLeft).toBe(40);
  });

  it("counts a picked task closed last night", () => {
    const early = { ...task("a"), done: true, doneAt: at("21:00", 14) };
    const state = appLockState({ ...base, tasks: [early], sessions: [span("06:00", "06:05")] });
    expect(state).toMatchObject({ status: "earned", minutesLeft: 15 });
  });

  it("falls back to the normal pause with nothing picked, and does nothing when off", () => {
    expect(appLockState({ ...base, tasks: [] })).toMatchObject({ status: "no_tasks", locked: false });
    expect(appLockState({ ...base, enabled: false })).toMatchObject({ status: "off", locked: false });
  });
});

describe("appLockState: focus lock and emergency unlock", () => {
  const focus = { label: "Dash", startedAt: at("11:00") };

  it("a focus timer locks the app even with minutes earned or nothing picked", () => {
    expect(appLockState({ ...base, tasks: allDone, focus })).toMatchObject({ status: "focus", locked: true });
    expect(appLockState({ ...base, tasks: [], focus })).toMatchObject({ status: "focus", locked: true });
  });

  it("an emergency unlock opens it for 15 minutes, over any lock", () => {
    const open = appLockState({ ...base, focus, emergencies: [at("11:50")] });
    expect(open).toMatchObject({ status: "emergency", locked: false, emergencyUntil: at("12:05") });
    expect(appLockState({ ...base, emergencies: [at("11:45")] }).status).toBe("tasks");
  });

  it("emergency time does not use up earned minutes", () => {
    const state = appLockState({
      ...base,
      tasks: allDone,
      emergencies: [at("10:30"), at("10:40")],
      sessions: [span("10:30", "11:00")],
    });
    // Windows run 10:30 to 10:55 once joined, so 5 minutes count.
    expect(state.minutesLeft).toBe(15);
  });
});

describe("isFocusTimer", () => {
  it("matches work and Dash, nothing else", () => {
    expect(isFocusTimer({ label: "Standup", category: "Work" })).toBe(true);
    expect(isFocusTimer({ label: "Dash huddle", category: null })).toBe(true);
    expect(isFocusTimer({ label: "Fix login", category: "do", taskTitle: "dash: fix login" })).toBe(true);
    expect(isFocusTimer({ label: "Report", category: "do", isWork: true })).toBe(true);
    expect(isFocusTimer({ label: "DoorDash order", category: "eating" })).toBe(false);
    expect(isFocusTimer({ label: "Workout", category: "exercise" })).toBe(false);
  });
});

describe("picking tasks", () => {
  it("reads ids defensively", () => {
    expect(lockTaskIdsFromMeta({ taskIds: ["a", "a", 3, "", "b", "c", "d"] })).toEqual(["a", "b", "c"]);
    expect(lockTaskIdsFromMeta(null)).toEqual([]);
  });

  it("offers due, then Today, then Next, and leaves out the rest", () => {
    const row = (id: string, over: Partial<LockPickCandidate>): LockPickCandidate => ({
      id,
      title: id,
      status: "ready",
      effectiveLane: "next",
      habitId: null,
      startOn: null,
      dueOn: null,
      createdAt: at("09:00", 1),
      ...over,
    });
    const picked = lockPickCandidates(
      [
        row("next", {}),
        row("someday", { effectiveLane: "someday" }),
        row("today", { effectiveLane: "today" }),
        row("due", { effectiveLane: "later", dueOn: "2026-12-16" }),
        row("starts-tomorrow", { effectiveLane: "upcoming", startOn: "2026-12-16" }),
        row("starts-later", { effectiveLane: "upcoming", startOn: "2026-12-20" }),
        row("habit", { effectiveLane: "today", habitId: "h" }),
        row("done", { status: "done", effectiveLane: "today" }),
      ],
      "2026-12-16",
    );
    expect(picked.map((t) => t.id)).toEqual(["due", "today", "next", "starts-tomorrow"]);
  });
});

describe("the words", () => {
  it("says what is left and what it earns", () => {
    const state = appLockState({ ...base, tasks: [task("a", "08:00"), task("b"), task("c")] });
    expect(lockHeadline(state, "Instagram")).toBe("2 tasks to open Instagram");
    expect(lockHint(state)).toBe("Closing them earns 20 minutes.");
    const low = appLockState({ ...base, lowDay: true });
    expect(lockHeadline(low, "Instagram")).toBe("1 task to open Instagram");
    expect(lockHint(low)).toBe("Short night, so any one of these earns 20 minutes.");
  });

  it("puts emergency unlocks in the evening line", () => {
    const state = appLockState({ ...base, tasks: allDone, emergencies: [at("07:10")] });
    expect(lockDayLine(state)).toBe("3 of 3 picked tasks closed · 20m earned · emergency unlock at 7:10 AM");
    expect(lockDayLine(appLockState({ ...base, tasks: [] }))).toBeNull();
  });
});

describe("autoLockTaskIds: nothing was picked", () => {
  const row = (id: string, over: Partial<LockPickCandidate> = {}): LockPickCandidate => ({
    id,
    title: `Task ${id}`,
    status: "open",
    effectiveLane: "today",
    habitId: null,
    startOn: null,
    dueOn: null,
    createdAt: at("08:00", 1),
    ...over,
  });
  const never = () => false;

  it("takes three from Today, due ones first, and never reaches into Next", () => {
    const rows = [
      row("next", { effectiveLane: "next" }),
      row("new", { createdAt: at("08:00", 9) }),
      row("old"),
      row("due", { effectiveLane: "later", dueOn: "2026-12-15", createdAt: at("08:00", 12) }),
      row("newest", { createdAt: at("08:00", 14) }),
    ];
    expect(autoLockTaskIds(rows, "2026-12-15", never)).toEqual(["due", "old", "new"]);
    expect(autoLockTaskIds([rows[0]!], "2026-12-15", never)).toEqual([]);
  });

  it("leaves out waiting, habit and done tasks", () => {
    const rows = [row("w", { status: "waiting" }), row("h", { habitId: "h1" }), row("d", { status: "done" }), row("ok")];
    expect(autoLockTaskIds(rows, "2026-12-15", never)).toEqual(["ok"]);
  });

  it("counts a work task only on the day it is due, not when overdue", () => {
    const rows = [row("plain"), row("overdue", { dueOn: "2026-12-11" }), row("dueToday", { dueOn: "2026-12-15" })];
    expect(autoLockTaskIds(rows, "2026-12-15", () => true)).toEqual(["dueToday"]);
    expect(autoLockTaskIds(rows, "2026-12-15", never)).toContain("overdue");
  });

  it("says where the tasks came from", () => {
    const state = appLockState({ ...base, auto: true });
    expect(state).toMatchObject({ status: "tasks", locked: true, auto: true });
    expect(lockHint(state)).toBe("From the top of your Today list. Closing them earns 20 minutes.");
    expect(lockDayLine(state)).toBe("0 of 3 Today tasks closed");
    expect(appLockState({ ...base, tasks: [], auto: true })).toMatchObject({ status: "no_tasks", locked: false, auto: false });
  });
});
