// What to do right now: the open tasks that fit where you are, the hour, the
// weather, the plan and the time left before the next block (Josh,
// 2027-01-01: "The task that I should be working on should be reflective of
// where I am and any other variable ... like time of day and weather", and
// "this should be algorithmic"). Rules only, no AI call.
//
// Two steps. First, what can't be done now is set aside with the reason
// (wrong place, dark, raining, shops shut, not work hours, too long). Then
// what's left is scored, and the strongest reasons are shown beside it.
// The hours and points are our defaults (src/lib/research.ts, "right-now").
//
// Pure: tested in tests/task-moment.test.ts, loaded by src/lib/right-now.ts.

import { isHomePlace } from "@/lib/location-visits";
import { isWorkingHours } from "@/lib/phone-nudges";
import { FIT_DAY_END } from "@/lib/task-fit";
import type { TaskArea } from "@/lib/task-areas";

// ── What a task needs ──────────────────────────────────────────────────────

/** Where or when a task can happen, read from its words. */
export type TaskNeed = "shop" | "service" | "outdoors" | "house" | "call" | "desk" | "any";

const SOFTWARE = /\b(aucosto|app|bug|pr|prs|jira|linear|slack|website|deploy)\b/i;
const PAPERWORK = /\b(list|plan|budget|deck|doc|document|video|videos|study|spec|tool)\b/i;
const CALL = /^(call|phone|ring|facetime)\b/i;
const SERVICE = /\b(oil change|post office|dmv|dentist|doctor|mechanic|bank|vet)\b|^take (the|my|our) .+ in\b/i;
const SHOP = /^(buy|pick up|drop off|return|ship|mail|grab)\b|^(get|do) (the )?(groceries|gas|stamps)\b|\bgrocery (run|shopping)\b/i;
const HANDS =
  /^(build|make|organi[sz]e|clean|tidy|declutter|fix|repair|sew|bake|cook|install|hang|assemble|vacuum|fold|do (the )?(laundry|dishes)|decorate|pack|rebuild|paint|finish|inventory|set up)\b/i;
const OUTDOORS =
  /^(plant|garden|weed|mow|rake|hike|walk|run|bike)\b|^wash the (car|kia|truck|motorcycle)\b|\b(motorcycle|tennis|soccer|yard|hiking)\b/i;
const DESK =
  /^(write|review|re-review|research|define|plan|check|draft|email|reply|submit|pay|book|schedule|merge|go through|send|invite|clarify|add|choose|compare|read|put together)\b/i;
const LOUD = /\b(vacuum|drill|router|sand|hammer|saw|woodwork(ing)?|build)\b/i;

export function taskNeed(task: { title: string; area: TaskArea; projectName?: string | null }): TaskNeed {
  const title = task.title.trim();
  if (CALL.test(title)) return "call";
  if (SERVICE.test(title)) return "service";
  if (SHOP.test(title)) return "shop";
  if (task.area === "work" || task.area === "dash") return "desk";
  if (SOFTWARE.test(title) || SOFTWARE.test(task.projectName ?? "")) return "desk";
  const hands = HANDS.test(title);
  if (hands && PAPERWORK.test(title)) return "desk";
  if (hands) return "house";
  if (OUTDOORS.test(title)) return "outdoors";
  return DESK.test(title) ? "desk" : "any";
}

// ── The moment ─────────────────────────────────────────────────────────────

export type PlaceKind = "home" | "work" | "shop" | "other";

const WORK_PLACE = /\b(work|office)\b/i;
const SHOP_LABEL = /\b(grocer\w*|errands?|shopping|gas)\b/i;

/** What sort of place this is, from its name and what arriving there starts. */
export function placeKind(
  place: { name: string; startsLabel?: string | null },
  employers: readonly string[] = [],
): PlaceKind {
  const name = place.name.trim();
  if (isHomePlace(name)) return "home";
  const isEmployer = employers.some((employer) => employer.trim().toLowerCase() === name.toLowerCase());
  if (isEmployer || WORK_PLACE.test(name) || /^work\b/i.test(place.startsLabel ?? "")) return "work";
  return SHOP_LABEL.test(place.startsLabel ?? "") ? "shop" : "other";
}

/** Can this shop serve the task? Named in it, or the right kind of shop. */
export function shopServes(place: { name: string; startsLabel?: string | null }, title: string): boolean {
  const name = place.name.trim().toLowerCase();
  // "Costco Newark" answers to "Costco".
  const brand = name.split(/\s+/)[0] ?? "";
  const words = title.toLowerCase();
  if (words.includes(name) || (brand.length >= 5 && new RegExp(`(?<!\\w)${brand.replace(/[^\w']/g, "")}(?!\\w)`).test(words))) return true;
  const label = place.startsLabel?.toLowerCase() ?? "";
  if (/\bgas\b/.test(words)) return /\bgas\b/.test(label);
  if (/\b(arlo|dog|pet)\b/.test(words)) return /\b(arlo|dog|pet)\b/.test(label);
  if (/grocer/.test(words)) return /grocer/.test(label) || /^errands$/.test(label);
  // Anything else to buy: a general shop.
  return /^buy\b/.test(words) && /^(errands|shopping)$/.test(label);
}

export type WeatherNow = {
  /** Fahrenheit, rounded. */
  temp: number;
  /** Highest chance of rain over the next two hours, 0 to 100. */
  rainChance: number;
  daylight: boolean;
};

export const RAIN_LIKELY = 40;
export const TOO_COLD = 40;
export const TOO_HOT = 95;

export type MomentBlock = {
  title: string;
  startsAt: Date;
  endsAt: Date;
  /** The Do List task it was planned for. */
  taskId?: string | null;
  /** Its area when the title names work or Dash; null when it's something else. */
  area?: TaskArea | null;
};

export type Moment = {
  now: Date;
  place: { name: string; kind: PlaceKind; startsLabel?: string | null } | null;
  /** Null when it isn't known: only the clock is used then. */
  weather: WeatherNow | null;
  /** A rest day or a trip: no working hours. */
  dayOff: boolean;
  /** On a trip: nothing at the house can be done. */
  away: boolean;
  block: MomentBlock | null;
  nextBlock: MomentBlock | null;
};

/** A block that leaves room for whatever is on the list. */
const OPEN_BLOCK = /\b(tasks?|to.?dos?|errands?|admin|chores?|catch.?up|reset|free|open|buffer)\b/i;

/** What the plan says about now: nothing, your pick, one area, or something else entirely. */
export function blockMode(block: MomentBlock | null): "none" | "open" | "area" | "busy" {
  if (!block) return "none";
  if (block.area === "work" || block.area === "dash") return "area";
  if (OPEN_BLOCK.test(block.title)) return "open";
  return "busy";
}

const clockMinutes = (at: Date) => at.getHours() * 60 + at.getMinutes();

export const DAY_STARTS = 4.5 * 60;
export const DAY_ENDS = FIT_DAY_END.hour * 60 + FIT_DAY_END.minute;
const CALLS = [9 * 60, 20 * 60 + 30] as const;
const SHOPS = [9 * 60, 20 * 60] as const;
const SERVICES = [9 * 60, 17 * 60] as const;
const LOUD_HOURS = [8 * 60, 20 * 60] as const;
/** Used for daylight only while there's no forecast. */
const LIGHT_HOURS = [7.5 * 60, 16.75 * 60] as const;
const within = (minutes: number, [from, to]: readonly [number, number]) => minutes >= from && minutes < to;

export function isWindDown(now: Date): boolean {
  const minutes = clockMinutes(now);
  return minutes >= DAY_ENDS || minutes < DAY_STARTS;
}

/** Minutes until the plan needs you, or null with nothing ahead. */
export function freeMinutes(moment: Moment): number | null {
  const until = moment.block ? moment.block.endsAt : moment.nextBlock?.startsAt;
  return until ? Math.max(0, Math.round((until.getTime() - moment.now.getTime()) / 60_000)) : null;
}

// ── Tasks ──────────────────────────────────────────────────────────────────

export type MomentTask = {
  id: string;
  title: string;
  area: TaskArea;
  projectName?: string | null;
  /** Lane after dates. */
  lane: string;
  status: string;
  dueOn?: string | null;
  /** Estimate, else the usual length; null when unknown. */
  minutes: number | null;
  /** It already has a block later today. */
  plannedLater?: boolean;
};

export type WaitReason = "work" | "after" | "plan" | "late" | "dry" | "light" | "shops" | "house" | "calls" | "quiet" | "longer" | "later";

/** "3 …", said after a count. */
export const WAIT_LABEL: Record<WaitReason, string> = {
  work: "for work hours",
  after: "for after work",
  plan: "until this block ends",
  late: "for tomorrow",
  dry: "for better weather",
  light: "for daylight",
  shops: "for when places are open",
  house: "for when you're home",
  calls: "for calling hours",
  quiet: "for when noise is fine",
  longer: "for a longer stretch",
  later: "for the time you planned",
};

/** Days past a deadline that still count as urgent. Older ones lost their hold on the evening. */
export const OVERDUE_URGENT_DAYS = 3;

function dayNumber(key: string): number {
  return Math.round(Date.parse(`${key}T12:00:00Z`) / 86_400_000);
}

export function daysUntil(dueOn: string, now: Date): number {
  const pad = (n: number) => String(n).padStart(2, "0");
  return dayNumber(dueOn) - dayNumber(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
}

/** Due today, or up to three days late: it can't wait for its usual hours. */
export function cantWait(task: { dueOn?: string | null }, now: Date): boolean {
  if (!task.dueOn) return false;
  const days = daysUntil(task.dueOn, now);
  return days <= 0 && days >= -OVERDUE_URGENT_DAYS;
}

/** Why a task has to wait, or null when it can be done now. */
export function waitReason(task: MomentTask, moment: Moment): WaitReason | null {
  const { now, place, weather } = moment;
  const minutes = clockMinutes(now);
  const need = taskNeed(task);
  const urgent = cantWait(task, now);
  const working = isWorkingHours(now) && !moment.dayOff;
  const mine = moment.block?.taskId === task.id;
  if (mine) return null;
  if (task.plannedLater) return "later";

  // Things no deadline can change.
  if (need === "call" && !within(minutes, CALLS)) return "calls";
  if (need === "shop" && !(place?.kind === "shop" && shopServes(place, task.title)) && !within(minutes, SHOPS)) return "shops";
  if (need === "service" && (!within(minutes, SERVICES) || now.getDay() === 0)) return "shops";
  if (need === "house" && (moment.away || (place !== null && place.kind !== "home"))) return "house";
  if (need === "house" && LOUD.test(task.title) && !within(minutes, LOUD_HOURS)) return "quiet";
  if (need === "outdoors") {
    if (!(weather ? weather.daylight : within(minutes, LIGHT_HOURS))) return "light";
    if (weather && (weather.rainChance >= RAIN_LIKELY || weather.temp < TOO_COLD || weather.temp > TOO_HOT)) return "dry";
  }
  if (urgent) return null;

  if (isWindDown(now)) return "late";
  if (task.area === "work" && !working) return "work";
  const mode = blockMode(moment.block);
  if (mode === "busy" || (mode === "area" && moment.block?.area !== task.area)) return "plan";
  // At your desk at work: errands and your own projects wait.
  if (working && place?.kind === "work" && task.area !== "work" && need !== "call") return "after";
  // Out at a shop: only what the shop, a call or a spare minute can settle.
  if (place?.kind === "shop" && (need === "outdoors" || need === "desk")) return "house";
  const free = freeMinutes(moment);
  // A long task can still be started in a decent stretch.
  if (free !== null && free < 25 && (task.minutes ?? 30) > free) return "longer";
  return null;
}

export type MomentPick = { id: string; area: TaskArea; score: number; why: string };

const LANE_POINTS: Record<string, number> = { today: 40, next: 26, later: 8 };

function clock(at: Date): string {
  return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** Points for a task that can be done now, and the two best reasons. */
export function scoreTask(task: MomentTask, moment: Moment): MomentPick {
  const { now, place, weather } = moment;
  const need = taskNeed(task);
  const minutes = clockMinutes(now);
  const weekday = now.getDay() >= 1 && now.getDay() <= 5;
  const working = isWorkingHours(now) && !moment.dayOff;
  const reasons: Array<{ points: number; text: string }> = [];
  const add = (points: number, text: string) => reasons.push({ points, text });
  let score = LANE_POINTS[task.lane] ?? 0;

  if (moment.block?.taskId === task.id) add(80, "It's what you planned for now");
  else if (blockMode(moment.block) === "area" && moment.block!.area === task.area) {
    add(45, `In your ${moment.block!.title} block until ${clock(moment.block!.endsAt)}`);
  }
  if (task.dueOn) {
    const days = daysUntil(task.dueOn, now);
    if (days === 0) add(35, "Due today");
    else if (days < 0) add(days >= -OVERDUE_URGENT_DAYS ? 35 : 10, days === -1 ? "Due yesterday" : `${-days} days past due`);
    else if (days <= 3) add(14, days === 1 ? "Due tomorrow" : `Due in ${days} days`);
  }
  if ((need === "shop" || need === "service") && place?.kind === "shop") {
    if (shopServes(place, task.title)) add(60, `You're at ${place.name}`);
    else score -= 20;
  } else if (need === "shop" || need === "service") {
    if (working) score -= 15;
    else add(8, "Places are open");
  }
  if (need === "outdoors" && weather) add(24, `Dry, ${weather.temp}° and light out`);
  if (need === "house" && place?.kind === "home") add(10, "You're home");
  if (need === "call" && !working) add(8, "Good hour to call");
  if (working) {
    if (task.area === "work") add(place?.kind === "work" ? 45 : 30, place?.kind === "work" ? `You're at ${place.name}` : "Work hours");
    else score -= 20;
  } else if (weekday && !moment.dayOff && minutes < 8 * 60) {
    if (task.area === "dash") add(25, "Early morning is Dash time");
  } else if (task.area === "home") {
    add(14, minutes >= 17 * 60 ? "Evening, for home" : weekday ? "Day off, for home" : "Weekend, for home");
  }
  const free = freeMinutes(moment);
  if (!moment.block && moment.nextBlock && free !== null && task.minutes && task.minutes <= free && free <= 180) {
    add(12, `Fits before ${moment.nextBlock.title} at ${clock(moment.nextBlock.startsAt)}`);
  }
  if (task.status === "in_progress") add(12, "Already started");

  score += reasons.reduce((sum, reason) => sum + reason.points, 0);
  const why = [...reasons]
    .sort((a, b) => b.points - a.points)
    .slice(0, 2)
    .map((reason) => reason.text)
    .join(" · ");
  return { id: task.id, area: task.area, score, why: why || (task.lane === "today" ? "On today's list" : "Next on your list") };
}

export type RankedMoment = {
  picks: MomentPick[];
  /** Today and Next tasks set aside, biggest group first. */
  waiting: Array<{ reason: WaitReason; count: number }>;
};

/** The tasks for right now, best first. Order in `tasks` breaks ties. */
export function rankForMoment(tasks: readonly MomentTask[], moment: Moment, limit = 3): RankedMoment {
  const picks: MomentPick[] = [];
  const counts = new Map<WaitReason, number>();
  for (const task of tasks) {
    if (task.status === "done" || task.status === "waiting" || !(task.lane in LANE_POINTS)) continue;
    const reason = waitReason(task, moment);
    if (reason === null) picks.push(scoreTask(task, moment));
    else if (task.lane !== "later") counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  picks.sort((a, b) => b.score - a.score);
  return {
    picks: picks.slice(0, limit),
    waiting: [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
}

function spell(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
}

/** "At Home · 58° and dry · 45 min until Dinner": what the picks were based on. */
export function momentLine(moment: Moment): string {
  const { place, weather, block, nextBlock, now } = moment;
  const free = freeMinutes(moment);
  return [
    place ? `At ${place.name}` : null,
    weather ? `${weather.temp}° and ${weather.rainChance >= RAIN_LIKELY ? "likely rain" : weather.daylight ? "dry" : "dark"}` : null,
    block
      ? `${block.title} until ${clock(block.endsAt)}`
      : nextBlock && free !== null
        ? `${spell(free)} until ${nextBlock.title}`
        : isWindDown(now)
          ? "Winding down"
          : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "Waiting: 4 for work hours, 2 for daylight", or null. */
export function waitingLine(waiting: RankedMoment["waiting"]): string | null {
  if (waiting.length === 0) return null;
  return `Waiting: ${waiting.slice(0, 3).map(({ reason, count }) => `${count} ${WAIT_LABEL[reason]}`).join(", ")}`;
}
