// What Mini Josh is doing right now, where in the apartment he does it, and
// how he feels about doing it alone.
//
// Josh, 2026-12-25: "Mini me should honestly be doing what I should be doing
// but be bummed that I am not working with him as I am scrolling." So he
// never scrolls. He follows the day in this order: a running timer, being on
// the road or at work, his bedtime, the block the calendar says it is now,
// and otherwise his own free time. Each thing happens in the room it belongs
// to: work and building in the loft, cooking and eating in the kitchen,
// reading and rest in the living room, teeth and showers in the bathroom,
// sleep in the bedroom. With a watched app open (or phone time piling up and
// no timer running) he carries on alone and looks round for you: `alone`.
//
// He also changes place and clothes with you (Josh, 2026-12-20: "work could
// have a designated space, commuting should put me in a car"; "later at
// night he should be in PJs, working out in workout attire"): work at the
// office (your work place by location, or a work timer or block in working
// hours that isn't Dash) moves him to an office, a commute or drive (or just
// having left a place) puts him in his car, a workout or walk takes him to
// the park, Arlo too. PJs from 8:30 PM, workout clothes for a workout, and
// otherwise the everyday fit you picked.
//
// Pure. The 3D scene (src/app/app/me/_components/room-live-scene.ts) knows
// where each station is and how each activity poses him.

import { clampStage } from "@/lib/mini-me-look";

/** The rooms of his apartment. */
export const HOME_ROOMS = ["living", "loft", "kitchen", "bedroom", "bath"] as const;
export type HomeRoom = (typeof HOME_ROOMS)[number];
export type SceneKey = HomeRoom | "office" | "car" | "park";

export const isHomeRoom = (scene: string): scene is HomeRoom => (HOME_ROOMS as readonly string[]).includes(scene);

export type StationKey =
  | "sofa"
  | "beanbag"
  | "arlo"
  | "center"
  | "floor"
  | "desk"
  | "printer"
  | "bench"
  | "stove"
  | "brew"
  | "sink"
  | "table"
  | "bed"
  | "bedside"
  | "closet"
  | "basin"
  | "shower"
  | "office_desk"
  | "whiteboard"
  | "coffee"
  | "meeting"
  | "driver_seat"
  | "track";

/** Which place each station is in. */
export const STATION_SCENE: Record<StationKey, SceneKey> = {
  sofa: "living",
  beanbag: "living",
  arlo: "living",
  center: "living",
  floor: "living",
  desk: "loft",
  printer: "loft",
  bench: "loft",
  stove: "kitchen",
  brew: "kitchen",
  sink: "kitchen",
  table: "kitchen",
  bed: "bedroom",
  bedside: "bedroom",
  closet: "bedroom",
  basin: "bath",
  shower: "bath",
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
  | "relaxing"
  | "meditating"
  | "cooking"
  | "brewing"
  | "dishes"
  | "eating"
  | "dressing"
  | "brushing"
  | "showering"
  | "sleeping"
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

/** A timer or a calendar block: what it's called and its colour group. */
export type Doing = { label: string; category: string | null };

export type RoutineInput = {
  now: Date;
  /** The running timer, if any. */
  timer: Doing | null;
  /** The calendar block that covers now and isn't done, if any. */
  plan?: (Doing & { end: Date; itemId: string }) | null;
  /** A watched app open right now (by name), if any. */
  appOpen: string | null;
  /** A watched app closed in the last few minutes (by name), if any. */
  appJustNow?: string | null;
  /** Minutes on watched apps today. */
  phoneMinutes?: number;
  stage: number;
  built: { printer: boolean; woodshop: boolean };
  owned: { beanBag: boolean };
  /** What the printer and woodshop are on now ("a little rocket"). */
  making?: { printer: string | null; woodshop: string | null };
  /** Where your phone says you are (a named place), if anywhere. */
  place?: string | null;
  /** Left a place in the last 45 minutes and not arrived anywhere yet. */
  onTheRoad?: boolean;
  /** The everyday fit you picked (bought with parts). */
  fit?: FitKey;
};

/** What set his activity. */
export type Follows = "timer" | "place" | "night" | "plan" | "free";

/** He's doing it without you, and he minds: 1 = he keeps looking round for you, 2 = an app is open right now. */
export type Alone = { level: 1 | 2; line: string };

export type Routine = {
  now: Activity;
  /** Why he's doing it: "Your Dash timer is running". */
  reason: string;
  follows: Follows;
  /** True when real life set it (timer, plan, bedtime): he stays put. */
  live: boolean;
  /** The loop the live room plays, starting with `now`. In free time it goes from room to room. */
  cycle: Activity[];
  /** Where he is now. */
  scene: SceneKey;
  /** What he's wearing. */
  outfit: FitKey;
  /** Ana at home: reading on her side of the bed, or asleep. Null while he's out. */
  ana: AnaActivity | null;
  /** Set while he's doing it without you and minds. */
  alone: Alone | null;
  /** The block he started without you: one tap starts its timer. */
  join: { label: string; category: string | null; itemId: string } | null;
};

export type AnaActivity = "reading" | "sleeping";

/** Ana sleeps 9:30 PM to 6:30 AM (a little later than his 4:30 start). */
export function isAnaSleepTime(now: Date): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 21 * 60 + 30 || minutes < 6 * 60 + 30;
}

/** Ana is in their bedroom: she reads on the bed or sleeps on her side. */
export function anaActivity(now: Date, scene: SceneKey): AnaActivity | null {
  if (!isHomeRoom(scene)) return null;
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

const DISHES = /dish|clean|chore|tidy|vacuum|kitchen/i;
const SHOWER = /shower|\bbath\b/i;
const WASH = /wash|brush|teeth|bathroom|skincare|shave|get(ting)? ready/i;
const COOK = /\bcook|meal prep|make (breakfast|lunch|dinner)|bak(e|ing)\b/i;
const COFFEE = /coffee|espresso/i;
const EAT = /\beat|breakfast|lunch|dinner|brunch|snack|meal/i;
const DRESS = /laundry|\bpack(ing)?\b|get dressed|closet|clothes/i;
const STILL = /meditat|pray|breath|mindful/i;
const REST = /\brest\b|relax|\btv\b|movie|\bshow\b|\bgam(e|ing)\b|\bnap\b|\bana\b|family|date night|social|entertainment|church|mass\b|friends/i;
/** Work and learning colours: the title can say "lunch" or "date" and still be work. */
const WORK_CATEGORY = /work|project|meeting|study|learn|admin|deep/i;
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

type Ctx = Pick<RoutineInput, "built" | "owned" | "making">;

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
      return { key, station: ctx.owned.beanBag ? "beanbag" : "sofa", label: "Reading", seconds };
    case "relaxing":
      return { key, station: "sofa", label: "Taking a breather", seconds };
    case "meditating":
      return { key, station: "floor", label: "Meditating", seconds };
    case "cooking":
      return { key, station: "stove", label: "Cooking", seconds };
    case "brewing":
      return { key, station: "brew", label: "Making coffee", seconds };
    case "dishes":
      return { key, station: "sink", label: "Doing the dishes", seconds };
    case "eating":
      return { key, station: "table", label: "Eating at the table", seconds };
    case "dressing":
      return { key, station: "closet", label: "Going through his closet", seconds };
    case "brushing":
      return { key, station: "basin", label: "Brushing his teeth", seconds };
    case "showering":
      return { key, station: "shower", label: "In the shower", seconds };
    case "arlo":
      return { key, station: "arlo", label: "Playing with Arlo", seconds };
    case "sleeping":
      return { key, station: "bed", label: "Asleep", seconds };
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

/** What he's doing with the name of a calendar block left out, for anyone but its owner. */
export function plainLabel(activity: Activity): string {
  return activity.key === "jogging" ? "Running in the park" : make(activity.key, { built: { printer: true, woodshop: true }, owned: { beanBag: true } }).label;
}

/** Is this work at the office (not his own projects at home)? */
export function isOfficeWork(input: { now: Date; timer: Doing | null; place?: string | null }): boolean {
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
  if (key === "sleeping" || (late && isHomeRoom(STATION_SCENE[stationOf(key)]))) return "pjs";
  return picked;
}

function stationOf(key: ActivityKey): StationKey {
  return make(key, { built: { printer: true, woodshop: true }, owned: { beanBag: true } }).station;
}

/** Swap an activity for one he can do with what's in his room. */
function available(key: ActivityKey, ctx: Ctx): ActivityKey | null {
  if (key === "printing" && !ctx.built.printer) return null;
  if (key === "woodworking" && !ctx.built.woodshop) return "tinkering";
  return key;
}

/** What a timer or a calendar block has him doing. */
export function activityFor(doing: Doing, ctx: Ctx): ActivityKey {
  const text = `${doing.category ?? ""} ${doing.label}`;
  if (DRIVE.test(text)) return "driving";
  if (DOG.test(text) && WALK.test(text)) return "walking_arlo";
  if (WALK.test(doing.label) && !/run|jog/i.test(doing.label)) return "walking";
  const job = WORK_CATEGORY.test(doing.category ?? "") && !/house/i.test(doing.category ?? "");
  if (!job) {
    if (DISHES.test(text)) return "dishes";
    if (SHOWER.test(text)) return "showering";
    if (WASH.test(text)) return "brushing";
    if (DRESS.test(text)) return "dressing";
    if (COOK.test(text)) return "cooking";
    if (EAT.test(text)) return "eating";
    if (COFFEE.test(doing.label)) return "brewing";
    if (STILL.test(text)) return "meditating";
  }
  if (/\brun(ning)?\b|jog/i.test(text)) return "jogging";
  if (PRINT.test(text)) return ctx.built.printer ? "printing" : "working";
  if (WOOD.test(text)) return ctx.built.woodshop ? "woodworking" : "tinkering";
  if (READ.test(text)) return "reading";
  if (MOVE.test(text)) return /stretch|yoga|mobility/i.test(text) ? "stretching" : "jogging";
  if (DOG.test(text)) return "arlo";
  if (!job && REST.test(text)) return "relaxing";
  return "working";
}

const LOOPS: Array<{ until: number; keys: ActivityKey[] }> = [
  { until: 9, keys: ["brushing", "brewing", "stretching", "arlo", "working"] },
  { until: 12, keys: ["working", "printing", "brewing", "working", "woodworking"] },
  { until: 14, keys: ["cooking", "eating", "arlo", "working"] },
  { until: 17, keys: ["working", "printing", "arlo", "woodworking"] },
  { until: 20, keys: ["cooking", "eating", "dishes", "arlo", "woodworking"] },
  { until: 24, keys: ["dishes", "relaxing", "reading", "brushing"] },
];

/** His own free time: what he goes round doing at this hour, room to room. */
export function freeTimeLoop(now: Date, ctx: Ctx): ActivityKey[] {
  const hour = now.getHours();
  const base = LOOPS.find((l) => hour < l.until)!.keys;
  const keys: ActivityKey[] = [];
  for (const key of base) {
    const k = available(key, ctx);
    if (k && keys[keys.length - 1] !== k) keys.push(k);
  }
  // Start where the clock is so the loop doesn't always open the same way.
  const shift = keys.length > 1 ? Math.floor(now.getMinutes() / 15) % keys.length : 0;
  return [...keys.slice(shift), ...keys.slice(0, shift)];
}

/** Office loop while work runs at the office. */
function officeLoop(ctx: Ctx, label: string | null): Activity[] {
  return [
    make("office_work", ctx, 50, label),
    make("whiteboard", ctx, 18),
    make("office_work", ctx, 50, label),
    make("coffee", ctx, 14),
    make("meeting", ctx, 26),
  ];
}

const span = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h}h${m > 0 ? ` ${m}m` : ""}` : `${m}m`;
};
/** The clock, short: "11", "4:30". */
export const clock = (at: Date) => {
  const h = at.getHours() % 12 || 12;
  const m = at.getMinutes();
  return `${h}${m ? `:${String(m).padStart(2, "0")}` : ""} ${at.getHours() < 12 ? "AM" : "PM"}`;
};

/** Doing it by himself, and what he'd say about it. Never a lecture: one fact, in his voice. */
function aloneWith(input: RoutineInput, follows: Follows, what: string): Alone | null {
  const app = input.appOpen;
  if (follows === "night") return app ? { level: 1, line: `He went to bed on time. ${app} is still open.` } : null;
  if (follows === "place" && !app) return null;
  if (app) return { level: 2, line: follows === "free" ? `${app} is open. He'd rather have you.` : `${app} is open, so he's on ${what} by himself.` };
  // With your timer running and the phone down, you're in it together.
  if (follows === "timer") return null;
  if (input.appJustNow) return { level: 1, line: `You were just on ${input.appJustNow}. He kept your spot.` };
  if (clampStage(input.stage) >= 2 && (input.phoneMinutes ?? 0) > 0) return { level: 1, line: `${span(input.phoneMinutes ?? 0)} on your apps today. He's been doing this alone.` };
  return null;
}

function finish(r: Pick<Routine, "now" | "reason" | "follows" | "cycle">, input: RoutineInput, what = ""): Routine {
  const scene = STATION_SCENE[r.now.station];
  const plan = input.plan;
  return {
    ...r,
    live: r.follows !== "free",
    scene,
    outfit: outfitFor(input.now, r.now.key, input.fit ?? "everyday"),
    ana: anaActivity(input.now, scene),
    alone: aloneWith(input, r.follows, what),
    join: r.follows === "plan" && plan ? { label: plan.label, category: plan.category, itemId: plan.itemId } : null,
  };
}

/** One thing he stays on, for a timer or a block. */
function stayOn(doing: Doing, input: RoutineInput, reason: string, follows: Follows): Routine {
  const key = activityFor(doing, input);
  if (key === "working" && isOfficeWork({ now: input.now, timer: doing, place: input.place })) {
    const cycle = officeLoop(input, doing.label);
    return finish({ now: cycle[0]!, reason: follows === "timer" ? `${reason} at work` : reason, follows, cycle }, input, doing.label);
  }
  const now = make(key, input, 60, key === "working" || key === "driving" || key === "jogging" ? doing.label : null);
  return finish({ now, reason, follows, cycle: [now] }, input, doing.label);
}

export function planRoutine(input: RoutineInput): Routine {
  if (input.timer) return stayOn(input.timer, input, `Your ${input.timer.label} timer is running`, "timer");
  if (input.onTheRoad) {
    const now = make("driving", input, 60);
    return finish({ now, reason: "You just left a place", follows: "place", cycle: [now] }, input, "the road");
  }
  if (input.place && OFFICE_PLACE.test(input.place) && !isSleepTime(input.now)) {
    const cycle = officeLoop(input, null);
    return finish({ now: cycle[0]!, reason: `You're at ${input.place}`, follows: "place", cycle }, input, "work");
  }
  if (isSleepTime(input.now)) {
    const now = make("sleeping", input, 60);
    return finish({ now, reason: "It's past his bedtime", follows: "night", cycle: [now] }, input);
  }
  if (input.plan) return stayOn(input.plan, input, `Your plan says ${input.plan.label} until ${clock(input.plan.end)}`, "plan");
  const cycle = freeTimeLoop(input.now, input).map((key) => make(key, input, 34));
  const first = cycle[0]!;
  // Bright and nothing on: he says hi first.
  if (clampStage(input.stage) < 0.5 && STATION_SCENE[first.station] === "living") cycle.unshift(make("waving", input, 4));
  return finish({ now: first, reason: "Nothing planned: he picks what to do", follows: "free", cycle }, input);
}

/** Left a place within the last 45 minutes and hasn't arrived anywhere since. */
export function isOnTheRoad(signals: Array<{ kind: string; occurredAt: Date }>, now: Date): boolean {
  const latest = [...signals].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
  if (!latest || latest.kind !== "leave") return false;
  const age = now.getTime() - latest.occurredAt.getTime();
  return age >= 0 && age <= 45 * 60_000;
}
