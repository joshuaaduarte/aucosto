// What Mini Josh is doing right now, and the loop he walks through his room
// (Josh, 2026-12-20: "make him an actual character with routines, whether
// it be working on the desk, building something, 3D printing, wood working").
//
// Real life comes first: a running timer puts him at the matching station,
// a watched app open right now has him scrolling on his bed, and after his
// bedtime he's asleep. Otherwise it's free time and he walks between the
// stations he has, picking from a time-of-day list. As phone time piles up
// (mood stage 2 and up) scrolling breaks creep into the loop, gently.
//
// Pure. The 3D scene (src/app/app/me/_components/room-live-scene.ts) knows
// where each station is and how each activity poses him.

import { clampStage } from "@/lib/mini-me-look";

export type StationKey = "desk" | "printer" | "bench" | "beanbag" | "arlo" | "bed" | "bedside" | "center";

export type ActivityKey =
  | "working"
  | "printing"
  | "woodworking"
  | "tinkering"
  | "reading"
  | "arlo"
  | "sleeping"
  | "scrolling"
  | "stretching"
  | "waving";

export type Activity = {
  key: ActivityKey;
  station: StationKey;
  /** What the page says he's doing: "Working at his desk". */
  label: string;
  /** How long he stays before walking on, in seconds of the live room. */
  seconds: number;
};

export type RoutineInput = {
  now: Date;
  /** The running timer, if any. */
  timer: { label: string; category: string | null } | null;
  /** A watched app open right now (by name), if any. */
  appOpen: string | null;
  stage: number;
  built: { printer: boolean; woodshop: boolean };
  owned: { beanBag: boolean };
  unlocks: { bed: boolean; arlo: boolean };
  /** What the printer and woodshop are on now ("a little rocket"). */
  making?: { printer: string | null; woodshop: string | null };
};

export type Routine = {
  now: Activity;
  /** Why he's doing it: "Your Dash timer is running". */
  reason: string;
  /** True when real life set it (timer, app, bedtime): he stays put. */
  live: boolean;
  /** The loop the live room plays, starting with `now`. */
  cycle: Activity[];
};

/** Bedtime 9:30 PM to 4:30 AM (Josh's sleep targets: in bed by 9, up 4:30). */
export function isSleepTime(now: Date): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 21 * 60 + 30 || minutes < 4 * 60 + 30;
}

const PRINT = /\b3d\b|print/i;
const WOOD = /wood|carpent|saw|sand|furniture|diy|workshop|build (a|the) (shelf|table|desk|box)/i;
const READ = /read|book|kindle/i;
const MOVE = /exercise|workout|stretch|yoga|gym|run\b|lift|mobility/i;
const DOG = /arlo|dog|walk/i;

type Ctx = Pick<RoutineInput, "built" | "owned" | "unlocks" | "making">;

function make(key: ActivityKey, ctx: Ctx, seconds = 36, detail?: string | null): Activity {
  switch (key) {
    case "working":
      return { key, station: "desk", label: detail ? `Working on ${detail} at his desk` : "Working at his desk", seconds };
    case "printing":
      return {
        key,
        station: "printer",
        label: ctx.making?.printer ? `3D printing ${ctx.making.printer}` : "3D printing",
        seconds,
      };
    case "woodworking":
      return {
        key,
        station: "bench",
        label: ctx.making?.woodshop ? `Building ${ctx.making.woodshop}` : "Woodworking at his bench",
        seconds,
      };
    case "tinkering":
      return { key, station: "bench", label: "Tinkering with a drone", seconds };
    case "reading":
      return { key, station: ctx.owned.beanBag ? "beanbag" : "bedside", label: "Reading", seconds };
    case "arlo":
      return { key, station: "arlo", label: "Playing with Arlo", seconds };
    case "sleeping":
      return { key, station: ctx.unlocks.bed ? "bed" : "center", label: "Asleep", seconds };
    case "scrolling":
      return { key, station: ctx.unlocks.bed ? "bedside" : "center", label: detail ? `Scrolling ${detail}` : "Scrolling his phone", seconds };
    case "stretching":
      return { key, station: "center", label: "Stretching", seconds };
    case "waving":
      return { key, station: "center", label: "Saying hi", seconds };
  }
}

/** Swap an activity for one he can do with what's in his room. */
function available(key: ActivityKey, ctx: Ctx): ActivityKey | null {
  if (key === "printing" && !ctx.built.printer) return null;
  if (key === "woodworking" && !ctx.built.woodshop) return "tinkering";
  if (key === "arlo" && !ctx.unlocks.arlo) return null;
  return key;
}

/** The station a running timer puts him at. */
export function activityForTimer(timer: { label: string; category: string | null }, ctx: Ctx): ActivityKey {
  const text = `${timer.category ?? ""} ${timer.label}`;
  if (PRINT.test(text)) return ctx.built.printer ? "printing" : "working";
  if (WOOD.test(text)) return ctx.built.woodshop ? "woodworking" : "tinkering";
  if (READ.test(text)) return "reading";
  if (MOVE.test(text)) return "stretching";
  if (DOG.test(text) && ctx.unlocks.arlo) return "arlo";
  return "working";
}

const MORNING: ActivityKey[] = ["stretching", "reading", "arlo", "working"];
const DAY: ActivityKey[] = ["working", "printing", "working", "woodworking"];
const EVENING: ActivityKey[] = ["woodworking", "arlo", "printing", "reading"];

/** Free-time loop for the hour, with scrolling breaks as phone time piles up. */
export function freeTimeLoop(now: Date, stage: number, ctx: Ctx): ActivityKey[] {
  const hour = now.getHours();
  const base = hour < 9 ? MORNING : hour < 17 ? DAY : EVENING;
  const keys: ActivityKey[] = [];
  for (const key of base) {
    const k = available(key, ctx);
    if (k && keys[keys.length - 1] !== k) keys.push(k);
  }
  if (keys.length === 0) keys.push("working");
  // Start where the clock is so the loop doesn't always open the same way.
  const shift = keys.length > 1 ? Math.floor(now.getMinutes() / 15) % keys.length : 0;
  const rotated = [...keys.slice(shift), ...keys.slice(0, shift)];
  const s = clampStage(stage);
  if (s < 2) return rotated;
  // Drifting: one scroll per loop; Zoned out: every other; Running on empty: after each.
  const every = s >= 3.5 ? 1 : s >= 2.6 ? 2 : rotated.length;
  const out: ActivityKey[] = [];
  rotated.forEach((key, i) => {
    out.push(key);
    if ((i + 1) % every === 0) out.push("scrolling");
  });
  return out;
}

export function planRoutine(input: RoutineInput): Routine {
  const ctx: Ctx = input;
  if (input.appOpen) {
    const now = make("scrolling", ctx, 60, input.appOpen);
    return { now, reason: `${input.appOpen} is open on your phone`, live: true, cycle: [now] };
  }
  if (input.timer) {
    const key = activityForTimer(input.timer, ctx);
    const now = make(key, ctx, 60, key === "working" ? input.timer.label : null);
    return { now, reason: `Your ${input.timer.label} timer is running`, live: true, cycle: [now] };
  }
  if (isSleepTime(input.now)) {
    const now = make("sleeping", ctx, 60);
    return { now, reason: "It's past his bedtime", live: true, cycle: [now] };
  }
  const loop = freeTimeLoop(input.now, input.stage, ctx);
  const s = clampStage(input.stage);
  const cycle = loop.map((key) => make(key, ctx, key === "scrolling" ? 22 + Math.round(s * 6) : 34));
  // Bright and nothing on: he says hi first.
  if (s < 0.5) cycle.unshift(make("waving", ctx, 4));
  const first = cycle.find((a) => a.key !== "waving") ?? make("working", ctx);
  return { now: first, reason: "Free time: he picks what to do", live: false, cycle };
}
