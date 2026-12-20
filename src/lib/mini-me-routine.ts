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
// He also changes place and clothes with you (Josh, 2026-12-20: "work could
// have a designated space, commuting should put me in a car"; "later at
// night he should be in PJs, working out in workout attire"): work at the
// office (your work place by location, or a work timer in working hours
// that isn't Dash) moves him to an office, a commute or drive (or just
// having left a place) puts him in his car, a workout or walk takes him to
// the park, Arlo too. PJs from 8:30 PM, workout clothes for a workout, and
// otherwise the everyday fit you picked.
//
// Pure. The 3D scene (src/app/app/me/_components/room-live-scene.ts) knows
// where each station is and how each activity poses him.

import { clampStage } from "@/lib/mini-me-look";

export type SceneKey = "room" | "office" | "car" | "park";

export type StationKey =
  | "desk"
  | "printer"
  | "bench"
  | "beanbag"
  | "arlo"
  | "bed"
  | "bedside"
  | "center"
  | "office_desk"
  | "whiteboard"
  | "coffee"
  | "meeting"
  | "driver_seat"
  | "track";

/** Which place each station is in. */
export const STATION_SCENE: Record<StationKey, SceneKey> = {
  desk: "room",
  printer: "room",
  bench: "room",
  beanbag: "room",
  arlo: "room",
  bed: "room",
  bedside: "room",
  center: "room",
  office_desk: "office",
  whiteboard: "office",
  coffee: "office",
  meeting: "office",
  driver_seat: "car",
  track: "park",
};

/** Clothes he can be in. Context fits (pjs, workout) win over the one you picked. */
export type FitKey = "everyday" | "pjs" | "workout" | "suit" | "flannel" | "denim" | "varsity";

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
  | "waving"
  | "office_work"
  | "whiteboard"
  | "coffee"
  | "meeting"
  | "driving"
  | "jogging"
  | "walking"
  | "walking_arlo";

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
  /** Where your phone says you are (a named place), if anywhere. */
  place?: string | null;
  /** Left a place in the last 45 minutes and not arrived anywhere yet. */
  onTheRoad?: boolean;
  /** The everyday fit you picked (bought with parts). */
  fit?: FitKey;
};

export type Routine = {
  now: Activity;
  /** Why he's doing it: "Your Dash timer is running". */
  reason: string;
  /** True when real life set it (timer, app, bedtime): he stays put. */
  live: boolean;
  /** The loop the live room plays, starting with `now`. */
  cycle: Activity[];
  /** Where he is: all of the cycle happens in this place. */
  scene: SceneKey;
  /** What he's wearing. */
  outfit: FitKey;
  /** Ana at home in his room: reading on her side of the bed, or asleep. Null away from the room. */
  ana: AnaActivity | null;
};

export type AnaActivity = "reading" | "sleeping";

/** Ana sleeps 9:30 PM to 6:30 AM (a little later than his 4:30 start). */
export function isAnaSleepTime(now: Date): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 21 * 60 + 30 || minutes < 6 * 60 + 30;
}

/** Ana is in the room scene only; she reads on the bed or sleeps on her side. */
export function anaActivity(now: Date, scene: SceneKey): AnaActivity | null {
  if (scene !== "room") return null;
  return isAnaSleepTime(now) ? "sleeping" : "reading";
}

export const ANA_LABEL: Record<AnaActivity, string> = {
  reading: "Ana is reading on the bed",
  sleeping: "Ana is asleep",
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
const DOG = /arlo|dog/i;
const WALK = /walk|hike/i;
const DRIVE = /commute|drive|driving|car\b|errand/i;
const OFFICE_PLACE = /work|office|lucid|skydio|hq/i;
const HOME_PLACE = /home|apartment|house/i;
/** Work that's his own (done at home): Dash, Aucosto, side projects. */
const OWN_WORK = /dash|aucosto|side|personal/i;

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
      return { key, station: "bed", label: "Asleep", seconds };
    case "scrolling":
      return { key, station: "bedside", label: detail ? `Scrolling ${detail}` : "Scrolling his phone", seconds };
    case "stretching":
      return { key, station: "center", label: "Stretching", seconds };
    case "waving":
      return { key, station: "center", label: "Saying hi", seconds };
    case "office_work":
      return { key, station: "office_desk", label: detail ? `Working on ${detail} at the office` : "At his desk at the office", seconds };
    case "whiteboard":
      return { key, station: "whiteboard", label: "Sketching on the whiteboard", seconds };
    case "coffee":
      return { key, station: "coffee", label: "Grabbing a coffee", seconds };
    case "meeting":
      return { key, station: "meeting", label: "In a meeting", seconds };
    case "driving":
      return { key, station: "driver_seat", label: detail && /commute/i.test(detail) ? "Commuting" : "Driving", seconds };
    case "jogging":
      return { key, station: "track", label: detail ? `${detail} in the park` : "Running in the park", seconds };
    case "walking":
      return { key, station: "track", label: "Out for a walk", seconds };
    case "walking_arlo":
      return { key, station: "track", label: "Walking Arlo", seconds };
  }
}

/** Is this work at the office (not his own projects at home)? */
export function isOfficeWork(input: Pick<RoutineInput, "now" | "timer" | "place">): boolean {
  if (input.place && OFFICE_PLACE.test(input.place)) return true;
  if (input.place && HOME_PLACE.test(input.place)) return false;
  const t = input.timer;
  if (!t) return false;
  if (!/work|meeting|job/i.test(`${t.category ?? ""}`) && !/meeting|standup|1:1/i.test(t.label)) return false;
  if (OWN_WORK.test(t.label)) return false;
  const day = input.now.getDay();
  const minutes = input.now.getHours() * 60 + input.now.getMinutes();
  return day >= 1 && day <= 5 && minutes >= 8 * 60 && minutes < 17 * 60 + 30;
}

/** The fit for the moment: PJs from 8:30 PM to 5 AM at home, workout clothes for a workout. */
export function outfitFor(now: Date, key: ActivityKey, picked: FitKey = "everyday"): FitKey {
  if (key === "jogging" || key === "stretching") return "workout";
  const minutes = now.getHours() * 60 + now.getMinutes();
  const late = minutes >= 20 * 60 + 30 || minutes < 5 * 60;
  if (key === "sleeping" || (late && STATION_SCENE[stationOf(key)] === "room")) return "pjs";
  return picked;
}

function stationOf(key: ActivityKey): StationKey {
  return make(key, { built: { printer: true, woodshop: true }, owned: { beanBag: true }, unlocks: { bed: true, arlo: true } }).station;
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
  if (DRIVE.test(text)) return "driving";
  if (DOG.test(text) && WALK.test(text)) return ctx.unlocks.arlo ? "walking_arlo" : "walking";
  if (WALK.test(timer.label) && !/run|jog/i.test(timer.label)) return "walking";
  if (/run|jog/i.test(text)) return "jogging";
  if (PRINT.test(text)) return ctx.built.printer ? "printing" : "working";
  if (WOOD.test(text)) return ctx.built.woodshop ? "woodworking" : "tinkering";
  if (READ.test(text)) return "reading";
  if (MOVE.test(text)) return /stretch|yoga|mobility/i.test(text) ? "stretching" : "jogging";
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

/** Office loop while a work timer runs at the office. */
function officeLoop(ctx: Ctx, label: string | null): Activity[] {
  return [
    make("office_work", ctx, 50, label),
    make("whiteboard", ctx, 18),
    make("office_work", ctx, 50, label),
    make("coffee", ctx, 14),
    make("meeting", ctx, 26),
  ];
}

function finish(r: Omit<Routine, "scene" | "outfit" | "ana">, input: RoutineInput): Routine {
  const scene = STATION_SCENE[r.now.station];
  return {
    ...r,
    scene,
    outfit: outfitFor(input.now, r.now.key, input.fit ?? "everyday"),
    ana: anaActivity(input.now, scene),
  };
}

export function planRoutine(input: RoutineInput): Routine {
  const ctx: Ctx = input;
  if (input.timer) {
    const key = activityForTimer(input.timer, ctx);
    if (key === "working" && isOfficeWork(input)) {
      const cycle = officeLoop(ctx, input.timer.label);
      return finish({ now: cycle[0]!, reason: `Your ${input.timer.label} timer is running at work`, live: true, cycle }, input);
    }
    // Phone open beats sitting still at home, not driving or a workout.
    if (input.appOpen && STATION_SCENE[stationOf(key)] === "room") {
      const now = make("scrolling", ctx, 60, input.appOpen);
      return finish({ now, reason: `${input.appOpen} is open on your phone`, live: true, cycle: [now] }, input);
    }
    const detail = key === "working" ? input.timer.label : key === "driving" || key === "jogging" ? input.timer.label : null;
    const now = make(key, ctx, 60, detail);
    return finish({ now, reason: `Your ${input.timer.label} timer is running`, live: true, cycle: [now] }, input);
  }
  if (input.onTheRoad) {
    const now = make("driving", ctx, 60);
    return finish({ now, reason: "You just left a place", live: true, cycle: [now] }, input);
  }
  if (input.appOpen) {
    const now = make("scrolling", ctx, 60, input.appOpen);
    return finish({ now, reason: `${input.appOpen} is open on your phone`, live: true, cycle: [now] }, input);
  }
  if (input.place && OFFICE_PLACE.test(input.place) && !isSleepTime(input.now)) {
    const cycle = officeLoop(ctx, null);
    return finish({ now: cycle[0]!, reason: `You're at ${input.place}`, live: true, cycle }, input);
  }
  if (isSleepTime(input.now)) {
    const now = make("sleeping", ctx, 60);
    return finish({ now, reason: "It's past his bedtime", live: true, cycle: [now] }, input);
  }
  const loop = freeTimeLoop(input.now, input.stage, ctx);
  const s = clampStage(input.stage);
  const cycle = loop.map((key) => make(key, ctx, key === "scrolling" ? 22 + Math.round(s * 6) : 34));
  // Bright and nothing on: he says hi first.
  if (s < 0.5) cycle.unshift(make("waving", ctx, 4));
  const first = cycle.find((a) => a.key !== "waving") ?? make("working", ctx);
  return finish({ now: first, reason: "Free time: he picks what to do", live: false, cycle }, input);
}

/** Left a place within the last 45 minutes and hasn't arrived anywhere since. */
export function isOnTheRoad(signals: Array<{ kind: string; occurredAt: Date }>, now: Date): boolean {
  const latest = [...signals].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
  if (!latest || latest.kind !== "leave") return false;
  const age = now.getTime() - latest.occurredAt.getTime();
  return age >= 0 && age <= 45 * 60_000;
}
