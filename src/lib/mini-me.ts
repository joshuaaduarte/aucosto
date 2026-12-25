// Mini Josh: a little character who looks the way the day is going.
//
// Phone time on the watched apps sets his mood (stage 0 to 4: Bright, Good,
// Drifting, Zoned out, Running on empty; tired, never gross). Real
// tracked time and done tasks pull him back. Every other part of the day
// adds its own sign so you can tell which one it is: short sleep, not
// moving, nothing eaten, teeth not brushed, focus habits missed twice in a
// row, money waiting in Needs you. Each comes with one fact and one way
// back, never a lecture. What he earns is in mini-me-earning.ts.
//
// Pure rules only. The loader is src/lib/mini-me-data.ts, the room and
// picture choices src/lib/mini-me-look.ts, the 3D scene
// src/app/app/me/_components/.

import { SLEEP_MIN_MINUTES, STEPS_TARGET } from "@/lib/health-guide";
import { PHONE_DAY_START_HOUR } from "@/lib/app-usage";
import { MOOD_NAMES, moodKey, NO_SLIPS, type MiniMeSlips, type MoodKey } from "@/lib/mini-me-look";

export const MEAL_LOGGED_EVENT = "health.meal_logged";

/** The day he walks into Skydio for the first time: the hoodie appears. */
export const SKYDIO_START_DAY = "2027-01-12";

export type VitalKey = "phone" | "sleep" | "move" | "food" | "teeth" | "habits" | "money";

export type VitalStatus = "ok" | "slipping" | "paused" | "unknown" | "setup";

export type VitalFix =
  | { kind: "link"; label: string; href: string }
  | { kind: "action"; label: string; action: "log_meal" | "brushed" | "add_teeth_habit" | "start_walk" | "start_focus" };

export type Vital = {
  key: VitalKey;
  icon: string;
  label: string;
  status: VitalStatus;
  /** One plain fact: "1h 40m on watched apps". */
  value: string;
  /** What it does to him or his room. */
  shows: string;
  /** Where the number comes from. */
  source: string;
  fix: VitalFix | null;
};

export type MiniMeInput = {
  now: Date;
  /** Watched-app minutes today; null when the phone never sent anything. */
  phone: { minutes: number; lateMinutes: number; topApp: string | null } | null;
  trackedMinutesToday: number;
  tasksDoneToday: number;
  /** Last night asleep; null when nothing arrived. */
  sleepMinutes: number | null;
  stepsToday: number | null;
  workoutToday: boolean;
  /** Meals logged today and whether one was ever logged (the log is set up). */
  meals: { today: number; lastAt: Date | null; everLogged: boolean };
  /** The "Brush teeth" habit, if there is one. */
  teeth: { habitId: string; doneToday: boolean } | null;
  /** Focus habits missed on their last two due days. */
  habitsMissedTwice: string[];
  /** Open suggestions in Money → Needs you; null when money is hidden. */
  moneyWaiting: number | null;
  lowDay: boolean;
};

export type MiniMeView = {
  stage: number;
  /** Mood name: Bright, Good, Drifting, Zoned out, Running on empty. */
  stageName: string;
  /** Picture/model key; the loader turns it to "focus" while he builds. */
  mood: MoodKey;
  slips: MiniMeSlips;
  vitals: Vital[];
  /** One fact and one way back, from the first slipping vital. */
  fact: string;
  fix: VitalFix | null;
  slipping: number;
  /** The Skydio hoodie is on its hook (from the first day there). */
  hoodie: boolean;
  lowDay: boolean;
  /** Phone time and how far he is from the next mood down (the pause page shows it). */
  phoneMood: PhoneMood | null;
};

export type PhoneMood = {
  /** Watched-app minutes today. */
  minutes: number;
  topApp: string | null;
  /** The next mood down and the phone minutes until he gets there; null at the bottom. */
  next: { name: string; inMinutes: number } | null;
};

export function fmtMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}

/** Mood score from phone time, minus real time and done tasks. Never below 0. */
export function rotScore(input: Pick<MiniMeInput, "phone" | "trackedMinutesToday" | "tasksDoneToday">): number {
  const phone = input.phone ? input.phone.minutes + input.phone.lateMinutes : 0;
  return Math.max(0, phone - input.trackedMinutesToday * 0.5 - input.tasksDoneToday * 5);
}

/** Score to a smooth stage: Bright under 30, Good 30-75, Drifting 75-120, Zoned out 120-180, Running on empty 180+. */
export function stageFromScore(score: number): number {
  const cuts = [0, 30, 75, 120, 180] as const;
  if (score >= 180) return 4;
  for (let i = 0; i < 4; i += 1) {
    const lo = cuts[i] ?? 0;
    const hi = cuts[i + 1] ?? 180;
    if (score < hi) return i + (score - lo) / (hi - lo);
  }
  return 4;
}

export function stageLabel(stage: number): string {
  return MOOD_NAMES[Math.min(4, Math.max(0, Math.floor(stage + 0.25)))] ?? "Bright";
}

/** Steps expected by this hour: the day's target spread over 7 AM to 8 PM. */
export function expectedSteps(hour: number, lowDay: boolean): number {
  const target = lowDay ? 3000 : STEPS_TARGET;
  const share = Math.max(0, Math.min(1, (hour - 7) / 13));
  return Math.round(target * share);
}

/**
 * Phone minutes until his mood drops a step, holding everything else as it
 * is. Null when he's already at the bottom or nothing would move him.
 */
export function nextPhoneMood(
  input: Pick<MiniMeInput, "now" | "phone" | "trackedMinutesToday" | "tasksDoneToday">,
  others: number,
): { name: string; inMinutes: number } | null {
  // From 9 PM to 4 AM every minute counts double, as it does in rotScore's input.
  const late = input.now.getHours() >= 21 || input.now.getHours() < PHONE_DAY_START_HOUR;
  const stageAt = (extra: number) => {
    const phone = input.phone ?? { minutes: 0, lateMinutes: 0, topApp: null };
    const score = rotScore({
      ...input,
      phone: { ...phone, minutes: phone.minutes + extra, lateMinutes: phone.lateMinutes + (late ? extra : 0) },
    });
    return Math.min(4, stageFromScore(score) + others * 0.25);
  };
  const current = stageLabel(stageAt(0));
  for (let extra = 1; extra <= 24 * 60; extra += 1) {
    const name = stageLabel(stageAt(extra));
    if (name !== current) return { name, inMinutes: extra };
  }
  return null;
}

export function deriveMiniMe(input: MiniMeInput): MiniMeView {
  const hour = input.now.getHours() + input.now.getMinutes() / 60;
  const slips: MiniMeSlips = { ...NO_SLIPS };
  const vitals: Vital[] = [];

  // Phone: sets the stage.
  const score = rotScore(input);
  const phoneStage = stageFromScore(score);
  if (input.phone) {
    const { minutes, lateMinutes, topApp } = input.phone;
    const slipping = phoneStage >= 1.5;
    vitals.push({
      key: "phone",
      icon: "📱",
      label: "Phone",
      status: slipping ? "slipping" : "ok",
      value:
        `${fmtMinutes(minutes)} on watched apps` +
        (topApp && minutes >= 5 ? `, most on ${topApp}` : "") +
        (lateMinutes > 0 ? ` · ${fmtMinutes(lateMinutes)} after 9 PM counts double` : ""),
      shows: "his mood: phone out, then heavy eyes, then a dim room",
      source: "Mac Screen Time + Shortcuts",
      fix: slipping ? { kind: "action", label: "Start 25 min of focus", action: "start_focus" } : null,
    });
  } else {
    vitals.push({
      key: "phone",
      icon: "📱",
      label: "Phone",
      status: "unknown",
      value: "No phone time arrived today",
      shows: "his mood: phone out, then heavy eyes, then a dim room",
      source: "Mac Screen Time + Shortcuts",
      fix: { kind: "link", label: "Phone setup", href: "/app/time#phone" },
    });
  }

  // Sleep.
  if (input.sleepMinutes === null) {
    vitals.push({
      key: "sleep",
      icon: "😴",
      label: "Sleep",
      status: "unknown",
      value: "Last night didn't arrive yet",
      shows: "coffee cups on the windowsill",
      source: "Apple Health",
      fix: { kind: "link", label: "Health", href: "/app/health" },
    });
  } else {
    const short = input.sleepMinutes < 6 * 60;
    const light = input.sleepMinutes < SLEEP_MIN_MINUTES;
    slips.tired = short ? 1 : light ? 0.5 : 0;
    vitals.push({
      key: "sleep",
      icon: "😴",
      label: "Sleep",
      status: short ? "slipping" : "ok",
      value:
        `${fmtMinutes(input.sleepMinutes)} last night` +
        (light && !short ? `, ${fmtMinutes(SLEEP_MIN_MINUTES - input.sleepMinutes)} short of 7 hours` : ""),
      shows: "coffee cups on the windowsill",
      source: "Apple Health",
      fix: short ? { kind: "link", label: "In bed by 9 tonight", href: "/app/health" } : null,
    });
  }

  // Moving.
  if (input.stepsToday === null && !input.workoutToday) {
    vitals.push({
      key: "move",
      icon: "👟",
      label: "Move",
      status: "unknown",
      value: "No steps arrived today",
      shows: "dusty shoes by the door",
      source: "Apple Health",
      fix: { kind: "action", label: "Start a 20-min walk", action: "start_walk" },
    });
  } else {
    const steps = input.stepsToday ?? 0;
    const expected = expectedSteps(hour, input.lowDay);
    const slipping = !input.workoutToday && hour >= 11 && steps < expected * 0.5;
    slips.stiff = slipping ? 1 : 0;
    vitals.push({
      key: "move",
      icon: "👟",
      label: "Move",
      status: slipping ? "slipping" : "ok",
      value:
        `${steps.toLocaleString("en-US")} steps` +
        (input.workoutToday ? " and a workout" : "") +
        (input.lowDay ? " (low day: 3,000)" : ""),
      shows: "dusty shoes by the door",
      source: "Apple Health",
      fix: slipping ? { kind: "action", label: "Start a 20-min walk", action: "start_walk" } : null,
    });
  }

  // Food: only counts once the log has been used, and waits on a low day.
  if (input.lowDay) {
    vitals.push(pausedVital("food", "🍳", "Food", "a takeout box and an empty plate", "Food log"));
  } else if (!input.meals.everLogged) {
    vitals.push({
      key: "food",
      icon: "🍳",
      label: "Food",
      status: "setup",
      value: "Not tracked yet. One tap each time you eat.",
      shows: "a takeout box and an empty plate",
      source: "Food log (new)",
      fix: { kind: "action", label: "I just ate", action: "log_meal" },
    });
  } else {
    const sinceLast = input.meals.lastAt ? (input.now.getTime() - input.meals.lastAt.getTime()) / 3_600_000 : Infinity;
    const slipping = hour >= 11 && hour < 21 && sinceLast >= 6;
    slips.hungry = slipping ? 1 : 0;
    vitals.push({
      key: "food",
      icon: "🍳",
      label: "Food",
      status: slipping ? "slipping" : "ok",
      value:
        input.meals.today === 0
          ? "Nothing logged today"
          : `${input.meals.today} ${input.meals.today === 1 ? "meal" : "meals"} logged` +
            (input.meals.lastAt ? `, last at ${timeLabel(input.meals.lastAt)}` : ""),
      shows: "a takeout box and an empty plate",
      source: "Food log",
      fix: { kind: "action", label: "I just ate", action: "log_meal" },
    });
  }

  // Teeth.
  if (!input.teeth) {
    vitals.push({
      key: "teeth",
      icon: "🪥",
      label: "Teeth",
      status: "setup",
      value: "Not tracked yet",
      shows: "pulls his mood down a notch",
      source: "A Brush teeth habit",
      fix: { kind: "action", label: "Add Brush teeth", action: "add_teeth_habit" },
    });
  } else {
    const slipping = !input.teeth.doneToday && hour >= 10;
    slips.teeth = slipping ? 1 : 0;
    vitals.push({
      key: "teeth",
      icon: "🪥",
      label: "Teeth",
      status: slipping ? "slipping" : "ok",
      value: input.teeth.doneToday ? "Brushed today" : "Not brushed yet today",
      shows: "pulls his mood down a notch",
      source: "Habits",
      fix: input.teeth.doneToday ? null : { kind: "action", label: "Brushed", action: "brushed" },
    });
  }

  // Habits: only a second miss in a row shows.
  const missed = input.habitsMissedTwice;
  slips.habitsMissed = Math.min(2, missed.length);
  vitals.push({
    key: "habits",
    icon: "🌱",
    label: "Habits",
    status: missed.length > 0 ? "slipping" : "ok",
    value:
      missed.length === 0
        ? "No focus habit missed twice in a row"
        : `${listNames(missed)} missed twice in a row`,
    shows: "the plants on his shelf droop, once he has built it (only after two misses in a row)",
    source: "Habits",
    fix: missed.length > 0 ? { kind: "link", label: "Open habits", href: "/app/habits" } : null,
  });

  // Money.
  if (input.moneyWaiting !== null) {
    if (input.lowDay) {
      vitals.push(pausedVital("money", "✉️", "Money", "bills taped up, envelopes on the floor", "Money · Needs you"));
    } else {
      const waiting = input.moneyWaiting;
      slips.money = waiting > 0 ? Math.min(1, 0.5 + waiting / 10) : 0;
      vitals.push({
        key: "money",
        icon: "✉️",
        label: "Money",
        status: waiting > 0 ? "slipping" : "ok",
        value: waiting > 0 ? `${waiting} ${waiting === 1 ? "purchase" : "purchases"} waiting in Needs you` : "All caught up",
        shows: "bills taped up, envelopes on the floor",
        source: "Money · Needs you",
        fix: waiting > 0 ? { kind: "link", label: `Review ${waiting}`, href: "/app/finance" } : null,
      });
    }
  }

  const slippingVitals = vitals.filter((vital) => vital.status === "slipping");
  const others = slippingVitals.filter((vital) => vital.key !== "phone").length;
  const stage = Math.min(4, phoneStage + others * 0.25);
  const first = slippingVitals[0] ?? null;
  const fact = first
    ? `${first.label}: ${first.value}.` +
      (slippingVitals.length > 1 ? ` ${slippingVitals.length - 1} more below.` : "")
    : input.phone
      ? "Nothing slipping. He looks like you on a good day."
      : "Nothing slipping that he can see yet.";

  return {
    stage,
    stageName: stageLabel(stage),
    mood: moodKey(stage),
    slips,
    vitals,
    fact,
    fix: first?.fix ?? null,
    slipping: slippingVitals.length,
    hoodie: localDayKey(input.now) >= SKYDIO_START_DAY,
    lowDay: input.lowDay,
    phoneMood: input.phone
      ? { minutes: input.phone.minutes, topApp: input.phone.topApp, next: nextPhoneMood(input, others) }
      : null,
  };
}

function pausedVital(key: VitalKey, icon: string, label: string, shows: string, source: string): Vital {
  return { key, icon, label, status: "paused", value: "Waits until tomorrow (low day)", shows, source, fix: null };
}

function listNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

function timeLabel(at: Date): string {
  return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function localDayKey(at: Date): string {
  const y = at.getFullYear();
  const m = String(at.getMonth() + 1).padStart(2, "0");
  const d = String(at.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Habits missed on their last two due days before today. Today never counts
 * (the day isn't over), and a day kept alive by a fallback counts as done.
 */
export function missedTwiceInARow(
  recentDays: Array<{ dateKey: string; completed: boolean; due: boolean; keptAlive: boolean }>,
  todayKey: string,
): boolean {
  const due = recentDays
    .filter((day) => day.due && day.dateKey < todayKey)
    .sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1))
    .slice(0, 2);
  return due.length === 2 && due.every((day) => !day.completed && !day.keptAlive);
}

/** Is this the "Brush teeth" habit? Matches 🪥, "brush" or "teeth". */
export function isTeethHabitTitle(title: string): boolean {
  const t = title.toLowerCase();
  return t.includes("🪥") || t.includes("teeth") || /\bbrush/.test(t);
}

export const TEETH_HABIT_TITLE = "🪥 Brush teeth";

/** The phone line the household partner reads on Home: today's watched-app minutes and the top app. */
export function partnerPhoneLine(name: string, phone: { minutes: number; topApp: string | null } | null): string {
  if (!phone || phone.minutes < 1) return `No phone time from ${name} yet today.`;
  const top = phone.topApp && phone.minutes >= 5 ? `, most on ${phone.topApp}` : "";
  return `${fmtMinutes(phone.minutes)} on his phone apps today${top}.`;
}
