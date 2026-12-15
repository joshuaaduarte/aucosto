import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appUseSessions, type AppUseSignal } from "@/lib/app-usage";
import {
  appLink,
  appOpenReply,
  headlineText,
  opensByApp,
  phoneHeadline,
  phoneWeek,
  usualMinutesByNow,
  usualPhrase,
  watchSettingsFromMeta,
  DEFAULT_WATCH_SETTINGS,
  pauseWaitSeconds,
  pickPutOffTask,
  type PauseTaskCandidate,
} from "@/lib/phone-nudges";
import { appLockState } from "@/lib/app-lock";

// The server runs pinned to LA (instrumentation.ts); day math here does too.
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "America/Los_Angeles";
});
afterAll(() => {
  process.env.TZ = originalTz;
});

const at = (day: number, hhmm: string) => new Date(`2026-12-${String(day).padStart(2, "0")}T${hhmm}:00-08:00`);
const open = (app: string, day: number, hhmm: string): AppUseSignal => ({ app, action: "opened", at: at(day, hhmm) });
const close = (day: number, hhmm: string): AppUseSignal => ({ app: null, action: "closed", at: at(day, hhmm) });
const dayStart = (day: number) => {
  const d = at(day, "00:00");
  d.setHours(0, 0, 0, 0);
  return d;
};

describe("watchSettingsFromMeta", () => {
  it("defaults to Instagram, TikTok, YouTube, LinkedIn and Chess for both", () => {
    expect(watchSettingsFromMeta(null)).toEqual(DEFAULT_WATCH_SETTINGS);
  });
  it("keeps a saved empty list (all off) and dedupes names", () => {
    const known = ["Instagram", "TikTok", "YouTube", "LinkedIn", "Chess"];
    expect(watchSettingsFromMeta({ nudge: [], pause: ["Instagram", "instagram ", " Reddit"], known })).toEqual({
      nudge: [],
      pause: ["Instagram", "Reddit"],
      lock: ["Instagram"],
    });
  });
  it("adds defaults that came after an older save, but not ones switched off since", () => {
    expect(watchSettingsFromMeta({ nudge: ["Instagram"], pause: [] })).toEqual({
      nudge: ["Instagram", "LinkedIn", "Chess"],
      pause: ["LinkedIn", "Chess"],
      lock: ["Instagram"],
    });
    expect(
      watchSettingsFromMeta({
        nudge: ["Instagram"],
        pause: [],
        known: ["Instagram", "TikTok", "YouTube", "LinkedIn", "Chess"],
      }),
    ).toEqual({ nudge: ["Instagram"], pause: [], lock: ["Instagram"] });
  });
});

describe("opens and the headline", () => {
  // Dec 12: three Instagram sessions (10 + 20 + 5 min) and one YouTube (15).
  const signals: AppUseSignal[] = [
    open("Instagram", 12, "08:00"),
    close(12, "08:10"),
    open("YouTube", 12, "09:00"),
    close(12, "09:15"),
    open("Instagram", 12, "10:00"),
    close(12, "10:20"),
    open("Instagram", 12, "11:00"),
    close(12, "11:05"),
  ];
  const now = at(12, "12:00");

  it("counts opens per app from session starts", () => {
    const counts = opensByApp(appUseSessions(signals, now), dayStart(12), now);
    expect(counts.get("instagram")).toBe(3);
    expect(counts.get("youtube")).toBe(1);
  });

  it("leads with the app that took the most minutes", () => {
    const h = phoneHeadline({ sessions: appUseSessions(signals, now), todayStart: dayStart(12), now, firstSignalAt: at(12, "08:00") });
    expect(h).toMatchObject({ app: "Instagram", minutes: 35, opens: 3, totalMinutes: 50, totalOpens: 4, usualMinutes: null });
    expect(headlineText(h!)).toBe("Instagram 35m · opened 3×");
  });

  it("returns null with nothing today", () => {
    expect(phoneHeadline({ sessions: [], todayStart: dayStart(12), now, firstSignalAt: null })).toBeNull();
  });
});

describe("usualMinutesByNow", () => {
  // Dec 9-11: 20 min of Instagram each morning; one evening session that
  // shouldn't count against the morning.
  const history: AppUseSignal[] = [9, 10, 11].flatMap((day) => [
    open("Instagram", day, "08:00"),
    close(day, "08:20"),
    open("Instagram", day, "20:00"),
    close(day, "21:00"),
  ]);
  const now = at(12, "12:00");
  const sessions = appUseSessions([...history, open("Instagram", 12, "09:00"), close(12, "10:00")], now);

  it("averages the same part of the day, from setup on", () => {
    expect(
      usualMinutesByNow({ sessions, app: "Instagram", todayStart: dayStart(12), now, firstSignalAt: at(9, "08:00") }),
    ).toBe(20);
  });

  it("needs three days of history", () => {
    expect(
      usualMinutesByNow({ sessions, app: "Instagram", todayStart: dayStart(12), now, firstSignalAt: at(10, "08:00") }),
    ).toBeNull();
  });

  it("says it plainly", () => {
    expect(usualPhrase(60, 20)).toBe("3× your usual by now");
    expect(usualPhrase(22, 20)).toBe("about your usual");
    expect(usualPhrase(5, 20)).toBe("under your usual 20m by now");
    expect(usualPhrase(40, 2)).toBe("usually under 5m by now");
    expect(usualPhrase(40, null)).toBeNull();
  });
});

describe("phoneWeek", () => {
  it("gives seven days, today last, with minutes and opens", () => {
    const now = at(12, "12:00");
    const sessions = appUseSessions([open("Instagram", 10, "08:00"), close(10, "08:30"), open("TikTok", 12, "09:00"), close(12, "09:10")], now);
    const week = phoneWeek(sessions, dayStart(12), now);
    expect(week).toHaveLength(7);
    expect(week[4]).toMatchObject({ minutes: 30, opens: 1 });
    expect(week[6]).toMatchObject({ minutes: 10, opens: 1 });
    expect(week[0]).toMatchObject({ minutes: 0, opens: 0 });
  });
});

describe("appOpenReply", () => {
  const now = at(12, "19:00");
  const base = {
    app: "Instagram",
    settings: DEFAULT_WATCH_SETTINGS,
    at: now,
    now,
    lastPassAt: null,
    appMinutesToday: 130,
  };

  it("pauses and schedules three blunt alerts for a watched app", () => {
    const reply = appOpenReply({ ...base, plannedAt: (moment) => (moment < at(12, "19:20") ? "Dash" : null) });
    expect(reply.pause).toBe(true);
    expect(reply.nudges.map((n) => n.afterMinutes)).toEqual([10, 25, 45]);
    expect(reply.nudges[0]).toMatchObject({
      id: "app-nudge-0",
      title: "10 min on Instagram",
      body: "2h 20m on Instagram today. Planned now: Dash.",
    });
    expect(reply.nudges[1]?.body).toBe("2h 35m on Instagram today.");
  });

  it("skips the pause during a pass from Open anyway, but still nudges", () => {
    const reply = appOpenReply({ ...base, lastPassAt: at(12, "18:50") });
    expect(reply.pause).toBe(false);
    expect(reply.nudges).toHaveLength(3);
    expect(appOpenReply({ ...base, lastPassAt: at(12, "18:40") }).pause).toBe(true);
  });

  it("does nothing for an app that isn't watched, or an old replayed signal", () => {
    expect(appOpenReply({ ...base, app: "Reddit" })).toEqual({ pause: false, nudges: [] });
    expect(appOpenReply({ ...base, at: at(12, "18:50") })).toEqual({ pause: false, nudges: [] });
  });

  it("follows each switch on its own", () => {
    const reply = appOpenReply({ ...base, settings: { nudge: [], pause: ["instagram"], lock: [] } });
    expect(reply).toEqual({ pause: true, nudges: [] });
  });
});

describe("appOpenReply with the app lock", () => {
  const now = at(12, "19:00");
  const base = { app: "Instagram", settings: DEFAULT_WATCH_SETTINGS, at: now, now, lastPassAt: null, appMinutesToday: 0 };
  const lock = (input: Partial<Parameters<typeof appLockState>[0]>) =>
    appLockState({
      enabled: true,
      now,
      todayStart: at(12, "00:00"),
      tasks: [{ id: "a", title: "A", done: false, doneAt: null }],
      doneToday: [],
      lowDay: false,
      focus: null,
      emergencies: [],
      sessions: [],
      ...input,
    });
  const closed = [{ id: "a", title: "A", done: true, doneAt: at(12, "18:00") }];

  it("a lock beats an Open anyway pass and a switched-off pause", () => {
    expect(appOpenReply({ ...base, lock: lock({}), lastPassAt: at(12, "18:55") }).pause).toBe(true);
    expect(appOpenReply({ ...base, lock: lock({}), settings: { nudge: [], pause: [], lock: ["Instagram"] } }).pause).toBe(true);
  });

  it("earned minutes open the app and end with an alert", () => {
    const reply = appOpenReply({ ...base, lock: lock({ tasks: closed }) });
    expect(reply.pause).toBe(false);
    expect(reply.nudges.map((n) => [n.id, n.afterMinutes])).toEqual([
      ["app-nudge-0", 10],
      ["app-nudge-3", 20],
    ]);
    expect(reply.nudges[1]).toMatchObject({ title: "Your Instagram minutes are used", url: "/app/pause?app=Instagram" });
  });

  it("an emergency unlock opens the app for what is left of it", () => {
    const reply = appOpenReply({ ...base, lock: lock({ emergencies: [at(12, "18:53")] }) });
    expect(reply).toMatchObject({ pause: false, nudges: [{ afterMinutes: 8, title: "Instagram unlock is over" }] });
  });

  it("with nothing picked it is the normal pause", () => {
    expect(appOpenReply({ ...base, lock: lock({ tasks: [] }) }).pause).toBe(true);
    expect(appOpenReply({ ...base, lock: lock({ tasks: [] }), lastPassAt: at(12, "18:55") }).pause).toBe(false);
  });

  it("is on for Instagram until switched off, and only for lockable apps", () => {
    expect(watchSettingsFromMeta({ nudge: [], pause: [] }).lock).toEqual(["Instagram"]);
    expect(watchSettingsFromMeta({ nudge: [], pause: [], lock: [] }).lock).toEqual([]);
    expect(watchSettingsFromMeta({ nudge: [], pause: [], lock: ["Instagram", "YouTube"] }).lock).toEqual(["Instagram"]);
  });
});

describe("pickPutOffTask after hours", () => {
  const base: PauseTaskCandidate = {
    id: "x",
    title: "x",
    status: "ready",
    effectiveLane: "today",
    habitId: null,
    dueOn: null,
    createdAt: at(1, "09:00"),
    updatedAt: at(1, "09:00"),
    lastWorkedAt: null,
  };
  const tasks = [
    { ...base, id: "work", title: "Lucid report", bucket: "work", createdAt: at(1, "09:00") },
    { ...base, id: "home", title: "Call the landlord", createdAt: at(5, "09:00") },
  ];
  const isWorkTask = (t: PauseTaskCandidate) => t.bucket === "work";

  it("skips work tasks on a weekday evening and on weekends", () => {
    expect(pickPutOffTask(tasks, "2026-12-14", at(14, "19:30"), { isWorkTask })?.id).toBe("home");
    expect(pickPutOffTask(tasks, "2026-12-13", at(13, "11:00"), { isWorkTask })?.id).toBe("home");
  });

  it("offers them during working hours", () => {
    expect(pickPutOffTask(tasks, "2026-12-14", at(14, "10:00"), { isWorkTask })?.id).toBe("work");
  });

  it("still offers a work task that is due today or overdue", () => {
    const due = [{ ...tasks[0]!, dueOn: "2026-12-14" }, tasks[1]!];
    expect(pickPutOffTask(due, "2026-12-14", at(14, "20:00"), { isWorkTask })?.id).toBe("work");
  });
});

describe("appLink", () => {
  it("knows the common apps and nothing else", () => {
    expect(appLink("Instagram")).toBe("instagram://app");
    expect(appLink("Duolingo")).toBeNull();
  });
});

describe("pauseWaitSeconds", () => {
  it("adds 5 seconds per open today, up to 30", () => {
    expect([0, 1, 2, 5, 9].map(pauseWaitSeconds)).toEqual([5, 10, 15, 30, 30]);
  });
});

describe("pickPutOffTask", () => {
  const now = at(12, "19:00");
  const task = (over: Partial<PauseTaskCandidate> & { id: string }): PauseTaskCandidate => ({
    title: over.id,
    status: "ready",
    effectiveLane: "next",
    habitId: null,
    dueOn: null,
    createdAt: at(1, "09:00"),
    updatedAt: at(1, "09:00"),
    lastWorkedAt: null,
    ...over,
  });

  it("offers the oldest overdue task first", () => {
    const picked = pickPutOffTask(
      [task({ id: "today", effectiveLane: "today" }), task({ id: "late", dueOn: "2026-12-10" }), task({ id: "later", dueOn: "2026-12-11" })],
      "2026-12-12",
      now,
    );
    expect(picked).toEqual({ id: "late", title: "late", reason: "Was due Dec 10" });
  });

  it("then due today, then the longest-waiting Today task", () => {
    expect(pickPutOffTask([task({ id: "a", effectiveLane: "today" }), task({ id: "b", dueOn: "2026-12-12" })], "2026-12-12", now)?.reason).toBe("Due today");
    expect(
      pickPutOffTask(
        [task({ id: "new", effectiveLane: "today", createdAt: at(12, "08:00") }), task({ id: "old", effectiveLane: "today", createdAt: at(4, "08:00") })],
        "2026-12-12",
        now,
      ),
    ).toEqual({ id: "old", title: "old", reason: "On your list for 8 days" });
  });

  it("falls back to the longest-untouched Next task", () => {
    const picked = pickPutOffTask(
      [task({ id: "fresh", updatedAt: at(11, "09:00") }), task({ id: "stale", updatedAt: at(2, "09:00"), lastWorkedAt: at(3, "09:00") })],
      "2026-12-12",
      now,
    );
    expect(picked).toEqual({ id: "stale", title: "stale", reason: "Untouched for 9 days" });
  });

  it("skips habits, done, waiting, Later/Someday and future tasks", () => {
    expect(
      pickPutOffTask(
        [
          task({ id: "habit", habitId: "h1", effectiveLane: "today" }),
          task({ id: "done", status: "done", effectiveLane: "today" }),
          task({ id: "wait", status: "waiting", effectiveLane: "today" }),
          task({ id: "later", effectiveLane: "later" }),
          task({ id: "future", effectiveLane: "upcoming", dueOn: "2026-12-01" }),
        ],
        "2026-12-12",
        now,
      ),
    ).toBeNull();
  });
});
