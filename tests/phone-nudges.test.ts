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
} from "@/lib/phone-nudges";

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
  it("defaults to Instagram, TikTok and YouTube for both", () => {
    expect(watchSettingsFromMeta(null)).toEqual(DEFAULT_WATCH_SETTINGS);
  });
  it("keeps a saved empty list (all off) and dedupes names", () => {
    expect(watchSettingsFromMeta({ nudge: [], pause: ["Instagram", "instagram ", " Reddit"] })).toEqual({
      nudge: [],
      pause: ["Instagram", "Reddit"],
    });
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
    expect(appOpenReply({ ...base, app: "LinkedIn" })).toEqual({ pause: false, nudges: [] });
    expect(appOpenReply({ ...base, at: at(12, "18:50") })).toEqual({ pause: false, nudges: [] });
  });

  it("follows each switch on its own", () => {
    const reply = appOpenReply({ ...base, settings: { nudge: [], pause: ["instagram"] } });
    expect(reply).toEqual({ pause: true, nudges: [] });
  });
});

describe("appLink", () => {
  it("knows the common apps and nothing else", () => {
    expect(appLink("Instagram")).toBe("instagram://app");
    expect(appLink("Duolingo")).toBeNull();
  });
});
