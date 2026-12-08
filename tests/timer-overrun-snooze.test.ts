import { describe, expect, it } from "vitest";
import { shouldAskAboutTimer, tapTime } from "@/lib/native-timer";

const t = (m: number) => new Date(Date.UTC(2026, 11, 8, 16, m));

describe("shouldAskAboutTimer", () => {
  it("asks the first time", () => {
    expect(shouldAskAboutTimer({ notifiedAt: null, snoozedAt: null, snoozeUntil: null, now: t(0) })).toBe(true);
  });

  it("asks once", () => {
    expect(shouldAskAboutTimer({ notifiedAt: t(0), snoozedAt: null, snoozeUntil: null, now: t(30) })).toBe(false);
  });

  it("asks again when a snooze runs out", () => {
    expect(shouldAskAboutTimer({ notifiedAt: t(0), snoozedAt: t(1), snoozeUntil: t(16), now: t(10) })).toBe(false);
    expect(shouldAskAboutTimer({ notifiedAt: t(0), snoozedAt: t(1), snoozeUntil: t(16), now: t(16) })).toBe(true);
  });

  it("doesn't ask again after the second notification", () => {
    expect(shouldAskAboutTimer({ notifiedAt: t(16), snoozedAt: t(1), snoozeUntil: t(16), now: t(40) })).toBe(false);
  });
});

describe("tapTime (offline queue)", () => {
  const now = new Date("2026-12-08T16:00:00Z");
  it("keeps a sane past tap", () => {
    expect(tapTime("2026-12-08T15:30:00Z", now)?.toISOString()).toBe("2026-12-08T15:30:00.000Z");
  });
  it("treats the last minute as now", () => {
    expect(tapTime("2026-12-08T15:59:30Z", now)).toBeUndefined();
  });
  it("drops future, ancient or broken times", () => {
    expect(tapTime("2026-12-08T17:00:00Z", now)).toBeUndefined();
    expect(tapTime("2026-12-06T15:00:00Z", now)).toBeUndefined();
    expect(tapTime("nope", now)).toBeUndefined();
    expect(tapTime(null, now)).toBeUndefined();
  });
});
