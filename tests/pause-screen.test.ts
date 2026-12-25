import { describe, expect, it } from "vitest";
import { isLateNight, lastPickLine, pauseDay, pauseTallyLine, pickedMinutes } from "@/lib/pause-screen";
import { phoneDayStart } from "@/lib/app-usage";
import { DEFAULT_WATCH_SETTINGS, appOpenReply } from "@/lib/phone-nudges";

const at = (time: string) => new Date(`2026-12-26T${time}:00`);
const open = (time: string, extra: object = {}, app = "Instagram") => ({
  at: at(time),
  app,
  meta: { app, choice: "open", ...extra },
});
const skip = (time: string) => ({ at: at(time), app: "Instagram", meta: { app: "Instagram", choice: "skip" } });

describe("the pause's picked minutes", () => {
  it("reads only the offered minutes, and only from an open", () => {
    expect(pickedMinutes({ choice: "open", minutes: 5 })).toBe(5);
    expect(pickedMinutes({ choice: "open", minutes: 90 })).toBeNull();
    expect(pickedMinutes({ choice: "skip", minutes: 5 })).toBeNull();
    expect(pickedMinutes(null)).toBeNull();
  });

  it("adds up the day and finds this app's newest pick", () => {
    const day = pauseDay(
      [
        open("12:00", { minutes: 10 }),
        open("09:00", { minutes: 5 }),
        open("13:00", { minutes: 15 }, "TikTok"),
        open("14:00", { chosen: true }, "YouTube"),
        skip("15:00"),
      ],
      "instagram",
    );
    expect(day).toEqual({ answered: 5, opened: 3, turnedBack: 1, lastPick: { at: at("12:00"), minutes: 10 } });
  });

  it("says how the last pick went", () => {
    const line = (end: string) =>
      lastPickLine({
        pick: { at: at("12:00"), minutes: 5 },
        app: "Instagram",
        sessions: [{ app: "Instagram", start: at("12:00"), end: at(end), ongoing: false, inferredEnd: false }],
        now: at("13:00"),
      });
    expect(line("12:22")).toBe("Last time: picked 5 min, stayed 22m");
    expect(line("12:06")).toBe("Last time you kept to your 5 min");
    expect(line("12:00")).toBeNull();
  });

  it("counts opens and turn-backs in words", () => {
    expect(pauseTallyLine({ opened: 0, turnedBack: 0 })).toBeNull();
    expect(pauseTallyLine({ opened: 3, turnedBack: 1 })).toBe("Opened 3 times today, turned back once");
    expect(pauseTallyLine({ opened: 0, turnedBack: 2 })).toBe("Turned back twice today");
  });

  it("is late from 9 PM until the 4:30 wake-up", () => {
    expect([at("20:59"), at("21:00"), at("04:29"), at("04:30")].map(isLateNight)).toEqual([false, true, true, false]);
  });
});

describe("appOpenReply after a pick", () => {
  const now = at("19:00");
  const base = { app: "Instagram", settings: DEFAULT_WATCH_SETTINGS, at: now, now, appMinutesToday: 20 };

  it("lets the app open for the picked minutes and says when they are up", () => {
    const reply = appOpenReply({ ...base, lastPassAt: now, passMinutes: 5 });
    expect(reply.pause).toBe(false);
    expect(reply.nudges.map((n) => n.afterMinutes).sort((a, b) => a - b)).toEqual([5, 10, 25, 45]);
    expect(reply.nudges.find((n) => n.afterMinutes === 5)).toMatchObject({
      id: "app-nudge-3",
      title: "Your 5 minutes are up",
      body: "25m on Instagram today.",
      url: "/app/pause?app=Instagram",
    });
  });

  it("says nothing before the pick is up, and keeps what is left on a reopen", () => {
    expect(appOpenReply({ ...base, lastPassAt: now, passMinutes: 15 }).nudges.map((n) => n.afterMinutes)).toEqual([25, 45, 15]);
    expect(appOpenReply({ ...base, lastPassAt: at("18:57"), passMinutes: 5 }).nudges.at(-1)?.afterMinutes).toBe(2);
  });

  it("pauses again once the picked minutes are over", () => {
    expect(appOpenReply({ ...base, lastPassAt: at("18:55"), passMinutes: 5 }).pause).toBe(true);
  });
});

describe("the phone's day", () => {
  it("runs from 4 AM, so scrolling past midnight stays with the night before", () => {
    expect(phoneDayStart(at("00:40"))).toEqual(new Date("2026-12-25T04:00:00"));
    expect(phoneDayStart(at("03:59"))).toEqual(new Date("2026-12-25T04:00:00"));
    expect(phoneDayStart(at("04:00"))).toEqual(at("04:00"));
    expect(phoneDayStart(at("23:59"))).toEqual(at("04:00"));
  });
});
