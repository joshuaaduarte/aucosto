import { describe, expect, it } from "vitest";
import {
  appUseSessions,
  appUseTotals,
  normalizeAppName,
  type AppUseSignal,
  phoneDaySummary,
} from "@/lib/app-usage";

const t = (hhmm: string) => new Date(`2026-12-08T${hhmm}:00-08:00`);
const sig = (app: string | null, action: "opened" | "closed", hhmm: string): AppUseSignal => ({
  app,
  action,
  at: t(hhmm),
});

describe("normalizeAppName", () => {
  it("trims, collapses spaces and treats blank as none", () => {
    expect(normalizeAppName("  You   Tube ")).toBe("You Tube");
    expect(normalizeAppName("   ")).toBeNull();
    expect(normalizeAppName(null)).toBeNull();
    expect(normalizeAppName("x".repeat(80))).toHaveLength(60);
  });
});

describe("appUseSessions", () => {
  it("pairs an open with its close", () => {
    const sessions = appUseSessions(
      [sig("Instagram", "opened", "09:00"), sig("Instagram", "closed", "09:12")],
      t("12:00"),
    );
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.app).toBe("Instagram");
    expect(sessions[0]!.end).toEqual(t("09:12"));
    expect(sessions[0]!.inferredEnd).toBe(false);
  });

  it("lets a nameless close end whatever is open", () => {
    const sessions = appUseSessions(
      [sig("YouTube", "opened", "20:00"), sig(null, "closed", "20:30")],
      t("23:00"),
    );
    expect(sessions[0]!.end).toEqual(t("20:30"));
  });

  it("ignores a close for a different app", () => {
    const sessions = appUseSessions(
      [sig("YouTube", "opened", "20:00"), sig("Mail", "closed", "20:05"), sig("YouTube", "closed", "20:30")],
      t("23:00"),
    );
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.end).toEqual(t("20:30"));
  });

  it("counts only the guess when another app opens long after", () => {
    const sessions = appUseSessions(
      [sig("Instagram", "opened", "09:00"), sig("YouTube", "opened", "11:00"), sig(null, "closed", "11:05")],
      t("12:00"),
    );
    expect(sessions[0]!.end).toEqual(t("09:15"));
    expect(sessions[0]!.inferredEnd).toBe(true);
    expect(sessions[1]!.end).toEqual(t("11:05"));
  });

  it("ends the previous app when another opens", () => {
    const sessions = appUseSessions(
      [sig("Instagram", "opened", "09:00"), sig("TikTok", "opened", "09:10"), sig(null, "closed", "09:20")],
      t("12:00"),
    );
    expect(sessions.map((s) => [s.app, s.inferredEnd])).toEqual([
      ["Instagram", true],
      ["TikTok", false],
    ]);
  });

  it("ignores a repeated open (case-insensitive) and stray closes", () => {
    const sessions = appUseSessions(
      [sig(null, "closed", "08:00"), sig("Reddit", "opened", "09:00"), sig("reddit", "opened", "09:05"), sig(null, "closed", "09:15")],
      t("12:00"),
    );
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.start).toEqual(t("09:00"));
  });

  it("keeps an unclosed session ongoing until the guess, then ends it there", () => {
    const ongoing = appUseSessions([sig("YouTube", "opened", "10:00")], t("10:10"));
    expect(ongoing[0]!.ongoing).toBe(true);
    expect(ongoing[0]!.end).toEqual(t("10:10"));

    // Opened, then the phone was locked: no close ever comes.
    const locked = appUseSessions([sig("Instagram", "opened", "10:00")], t("13:00"));
    expect(locked[0]!.ongoing).toBe(false);
    expect(locked[0]!.inferredEnd).toBe(true);
    expect(locked[0]!.end).toEqual(t("10:15"));

    const capped = appUseSessions([sig("YouTube", "opened", "10:00")], t("15:00"), { capMinutes: 60, guessMinutes: 90 });
    expect(capped[0]!.ongoing).toBe(false);
    expect(capped[0]!.inferredEnd).toBe(true);
    expect(capped[0]!.end).toEqual(t("11:00"));
  });

  it("caps a session whose close came far too late", () => {
    const sessions = appUseSessions(
      [sig("Safari", "opened", "08:00"), sig(null, "closed", "13:00")],
      t("14:00"),
      { capMinutes: 120 },
    );
    expect(sessions[0]!.end).toEqual(t("10:00"));
    expect(sessions[0]!.inferredEnd).toBe(true);
  });

  it("sorts unordered input first", () => {
    const sessions = appUseSessions(
      [sig(null, "closed", "09:12"), sig("Instagram", "opened", "09:00")],
      t("12:00"),
    );
    expect(sessions).toHaveLength(1);
  });
});

describe("appUseTotals", () => {
  it("sums minutes per app inside the window, most first", () => {
    const sessions = appUseSessions(
      [
        sig("Instagram", "opened", "09:00"),
        sig(null, "closed", "09:10"),
        sig("YouTube", "opened", "20:00"),
        sig(null, "closed", "20:45"),
        sig("instagram", "opened", "21:00"),
        sig(null, "closed", "21:05"),
      ],
      t("23:00"),
    );
    expect(appUseTotals(sessions, t("00:00"), t("23:59"))).toEqual([
      { app: "YouTube", minutes: 45, sessions: 1 },
      { app: "Instagram", minutes: 15, sessions: 2 },
    ]);
  });

  it("clips sessions to the window", () => {
    const sessions = appUseSessions(
      [sig("YouTube", "opened", "08:50"), sig(null, "closed", "09:20")],
      t("12:00"),
    );
    expect(appUseTotals(sessions, t("09:00"), t("10:00"))).toEqual([
      { app: "YouTube", minutes: 20, sessions: 1 },
    ]);
  });
});

describe("phoneDaySummary", () => {
  const t = (hm: string) => new Date(`2026-12-08T${hm}:00`);
  const from = t("00:00");
  const to = new Date(from.getTime() + 86_400_000);
  const sessions = appUseSessions(
    [
      { app: "Instagram", action: "opened", at: t("09:10") },
      { app: null, action: "closed", at: t("09:22") },
      { app: "YouTube", action: "opened", at: t("12:00") },
      { app: null, action: "closed", at: t("12:30") },
    ],
    t("20:00"),
  );

  it("splits phone time into tracked and untracked", () => {
    const summary = phoneDaySummary(
      sessions,
      [
        { id: "a", label: "Dash", category: "dash", startedAt: t("09:00"), endedAt: t("10:00") },
        { id: "b", label: "Lunch", category: "eating", startedAt: t("12:20"), endedAt: t("12:40") },
      ],
      from,
      to,
      t("20:00"),
    );
    expect(summary.totalMinutes).toBe(42);
    expect(summary.duringTrackedMinutes).toBe(22);
    expect(summary.duringEntries.map((e) => [e.label, e.minutes, e.apps[0]?.app])).toEqual([
      ["Dash", 12, "Instagram"],
      ["Lunch", 10, "YouTube"],
    ]);
    expect(summary.sessionCount).toBe(2);
  });

  it("counts a running timer up to now and skips entries with no phone time", () => {
    const summary = phoneDaySummary(
      sessions,
      [
        { id: "r", label: null, category: "work", startedAt: t("12:10"), endedAt: null },
        { id: "q", label: "Read", category: "reading", startedAt: t("15:00"), endedAt: t("16:00") },
      ],
      from,
      to,
      t("12:15"),
    );
    expect(summary.duringEntries).toEqual([
      expect.objectContaining({ entryId: "r", label: "work", minutes: 5 }),
    ]);
  });
});
