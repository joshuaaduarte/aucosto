// Dates on Do List tasks: a "when" (startOn: hidden until that local day,
// then it shows in Today), a deadline (dueOn) and a repeat (comes back after
// it is done). DoItem has no columns for these; they live in the event log
// (`do.dates_set`, newest per task wins — see services/do/dates.ts).
//
// Pure: day keys are local "YYYY-MM-DD" strings, `now` is passed in, so this
// runs the same in the browser (typing preview) and on the server.

export type DayKey = string;

export type TaskDates = {
  startOn: DayKey | null;
  dueOn: DayKey | null;
  repeat: string | null;
};

export const NO_DATES: TaskDates = { startOn: null, dueOn: null, repeat: null };

export const DATES_SET_EVENT = "do.dates_set";

// ── Day keys ────────────────────────────────────────────────────────────────

const pad = (value: number) => String(value).padStart(2, "0");

/** Local "YYYY-MM-DD" for a moment. */
export function localDayKey(date: Date): DayKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day written as "YYYY-MM-DD". */
export function isDayKey(value: unknown): value is DayKey {
  if (typeof value !== "string") return false;
  const match = KEY_RE.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Day keys as UTC midnights: calendar math without DST surprises. */
function keyToUtc(key: DayKey): Date {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

function utcToKey(date: Date): DayKey {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function addDays(key: DayKey, days: number): DayKey {
  const date = keyToUtc(key);
  date.setUTCDate(date.getUTCDate() + days);
  return utcToKey(date);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: DayKey, to: DayKey): number {
  return Math.round((keyToUtc(to).getTime() - keyToUtc(from).getTime()) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(key: DayKey): number {
  return keyToUtc(key).getUTCDay();
}

function addMonthsClamped(key: DayKey, months: number): DayKey {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return utcToKey(target);
}

// ── Words ───────────────────────────────────────────────────────────────────

const WEEKDAYS: Array<{ day: number; names: string[]; short: string }> = [
  { day: 0, names: ["sunday", "sun"], short: "Sun" },
  { day: 1, names: ["monday", "mon"], short: "Mon" },
  { day: 2, names: ["tuesday", "tues", "tue"], short: "Tue" },
  { day: 3, names: ["wednesday", "wed"], short: "Wed" },
  { day: 4, names: ["thursday", "thurs", "thur", "thu"], short: "Thu" },
  { day: 5, names: ["friday", "fri"], short: "Fri" },
  { day: 6, names: ["saturday", "sat"], short: "Sat" },
];

const MONTHS = [
  ["january", "jan"],
  ["february", "feb"],
  ["march", "mar"],
  ["april", "apr"],
  ["may"],
  ["june", "jun"],
  ["july", "jul"],
  ["august", "aug"],
  ["september", "sept", "sep"],
  ["october", "oct"],
  ["november", "nov"],
  ["december", "dec"],
];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const WEEKDAY_WORD = WEEKDAYS.flatMap((w) => w.names).join("|");
const MONTH_WORD = MONTHS.flat().join("|");

function weekdayNumber(word: string): number | null {
  const lower = word.toLowerCase();
  return WEEKDAYS.find((w) => w.names.includes(lower))?.day ?? null;
}

function monthNumber(word: string): number | null {
  const lower = word.toLowerCase().replace(/\.$/, "");
  const index = MONTHS.findIndex((names) => names.includes(lower));
  return index === -1 ? null : index + 1;
}

/** The next `weekday` on or after today (strictly after with `skipToday`). */
function nextWeekday(todayKey: DayKey, weekday: number, skipToday: boolean): DayKey {
  let diff = (weekday - weekdayOf(todayKey) + 7) % 7;
  if (diff === 0 && skipToday) diff = 7;
  return addDays(todayKey, diff);
}

// A date phrase (no leading "by"/"every"). Order matters: longest first.
const DATE_PHRASE = [
  "today",
  "tonight",
  "tomorrow",
  "tmrw",
  "tmr",
  "(?:this\\s+|the\\s+)?weekend",
  "next\\s+week",
  "in\\s+(?:a|an|\\d{1,3})\\s+(?:days?|weeks?)",
  `(?:on\\s+|next\\s+|this\\s+)?(?:${WEEKDAY_WORD})`,
  `(?:on\\s+)?(?:${MONTH_WORD})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?`,
  `(?:on\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTH_WORD})(?:,?\\s+\\d{4})?`,
  "(?:on\\s+)?\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?",
].join("|");

/** Resolve one date phrase against today. Null when it isn't a real date. */
export function resolveDatePhrase(phrase: string, todayKey: DayKey): DayKey | null {
  const text = phrase.toLowerCase().trim().replace(/\s+/g, " ").replace(/^on /, "");
  if (text === "today" || text === "tonight") return todayKey;
  if (text === "tomorrow" || text === "tmrw" || text === "tmr") return addDays(todayKey, 1);
  if (/^(?:this |the )?weekend$/.test(text)) {
    // Sunday counts as still "this weekend".
    return weekdayOf(todayKey) === 0 ? todayKey : nextWeekday(todayKey, 6, false);
  }
  if (text === "next week") return nextWeekday(todayKey, 1, true);
  let match = /^in (a|an|\d{1,3}) (days?|weeks?)$/.exec(text);
  if (match) {
    const count = match[1] === "a" || match[1] === "an" ? 1 : Number(match[1]);
    return addDays(todayKey, match[2]!.startsWith("week") ? count * 7 : count);
  }
  match = /^(next |this )?([a-z]+)$/.exec(text);
  if (match) {
    const weekday = weekdayNumber(match[2]!);
    if (weekday !== null) return nextWeekday(todayKey, weekday, match[1] === "next ");
  }
  const thisYear = Number(todayKey.slice(0, 4));
  const fromParts = (month: number, day: number, year: number | null): DayKey | null => {
    const build = (y: number) => `${y}-${pad(month)}-${pad(day)}`;
    if (year !== null) return isDayKey(build(year)) ? build(year) : null;
    const candidate = build(thisYear);
    if (!isDayKey(candidate)) {
      // Feb 29 in a non-leap year: the next year that has it.
      const next = build(thisYear + 1);
      return isDayKey(next) ? next : null;
    }
    // A month/day already past rolls to next year.
    return candidate < todayKey ? build(thisYear + 1) : candidate;
  };
  const fullYear = (raw: string | undefined) => {
    if (!raw) return null;
    const value = Number(raw);
    return raw.length <= 2 ? 2000 + value : value;
  };
  match = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/.exec(text);
  if (match) {
    const month = monthNumber(match[1]!);
    if (month !== null) return fromParts(month, Number(match[2]), fullYear(match[3]));
  }
  match = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?:,? (\d{4}))?$/.exec(text);
  if (match) {
    const month = monthNumber(match[2]!);
    if (month !== null) return fromParts(month, Number(match[1]), fullYear(match[3]));
  }
  match = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(text);
  if (match) {
    const month = Number(match[1]);
    if (month < 1 || month > 12) return null;
    return fromParts(month, Number(match[2]), fullYear(match[3]));
  }
  return null;
}

// ── Repeats ─────────────────────────────────────────────────────────────────
// Stored in plain words so agents can read and write them:
// "every day", "every week", "every month", "every 3 days", "every 2 weeks",
// "every 2 months", "every saturday".

const REPEAT_PHRASE = [
  "daily",
  "weekly",
  "monthly",
  "every\\s+other\\s+(?:day|week|month)",
  "every\\s+(?:day|week|month)",
  "every\\s+\\d{1,3}\\s+(?:days?|weeks?|months?)",
  `every\\s+(?:${WEEKDAY_WORD})`,
].join("|");

/**
 * Canonical repeat for a phrase ("weekly" → "every week", "every sat" →
 * "every saturday"), or null when it isn't one.
 */
export function normalizeRepeat(input: string | null | undefined): string | null {
  if (!input) return null;
  const text = input.toLowerCase().trim().replace(/\s+/g, " ");
  if (text === "daily") return "every day";
  if (text === "weekly") return "every week";
  if (text === "monthly") return "every month";
  let match = /^every other (day|week|month)$/.exec(text);
  if (match) return `every 2 ${match[1]}s`;
  match = /^every (day|week|month)$/.exec(text);
  if (match) return text;
  match = /^every (\d{1,3}) (day|week|month)s?$/.exec(text);
  if (match) {
    const count = Number(match[1]);
    if (count < 1) return null;
    return count === 1 ? `every ${match[2]}` : `every ${count} ${match[2]}s`;
  }
  match = /^every ([a-z]+)$/.exec(text);
  if (match) {
    const weekday = weekdayNumber(match[1]!);
    if (weekday !== null) return `every ${WEEKDAYS[weekday]!.names[0]}`;
  }
  return null;
}

/** The day a repeating task comes back, counted from the day it was done. */
export function nextRepeatDate(repeat: string, completedOn: DayKey): DayKey | null {
  const canonical = normalizeRepeat(repeat);
  if (!canonical) return null;
  let match = /^every (?:(\d+) )?(day|week|month)s?$/.exec(canonical);
  if (match) {
    const count = match[1] ? Number(match[1]) : 1;
    if (match[2] === "day") return addDays(completedOn, count);
    if (match[2] === "week") return addDays(completedOn, count * 7);
    return addMonthsClamped(completedOn, count);
  }
  match = /^every ([a-z]+)$/.exec(canonical);
  const weekday = match ? weekdayNumber(match[1]!) : null;
  return weekday === null ? null : nextWeekday(completedOn, weekday, true);
}

// ── Parsing a typed title ───────────────────────────────────────────────────

export type ParsedTaskDates = {
  /** The title without the date words. */
  title: string;
  startOn?: DayKey;
  dueOn?: DayKey;
  repeat?: string;
  /** The words that were recognised, as typed (for "keep as text"). */
  matchedText: string;
};

const DUE_RE = new RegExp(`(?:^|\\s)((?:done\\s+|due\\s+)?(?:by|due|before)\\s+(${DATE_PHRASE}))$`, "i");
const WHEN_RE = new RegExp(`(?:^|\\s)(${DATE_PHRASE})$`, "i");
const REPEAT_RE = new RegExp(`(?:^|\\s)(${REPEAT_PHRASE})$`, "i");

type Found = { startOn?: DayKey; dueOn?: DayKey; repeat?: string };

/** Peel date phrases off the end of `text`, at most one of each kind. */
function peel(text: string, todayKey: DayKey, found: Found, matched: string[]): string {
  let rest = text;
  for (let guard = 0; guard < 6; guard += 1) {
    const trimmed = rest.replace(/[\s,;–—-]+$/, "");
    // Trailing parentheses: "(done by Dec 19)". Only taken when everything
    // inside is date words.
    if (trimmed.endsWith(")")) {
      const open = trimmed.lastIndexOf("(");
      if (open !== -1) {
        const inner = trimmed.slice(open + 1, -1);
        const innerFound: Found = { ...found };
        const innerMatched: string[] = [];
        const innerRest = peel(inner, todayKey, innerFound, innerMatched);
        if (innerMatched.length > 0 && innerRest.trim() === "") {
          Object.assign(found, innerFound);
          matched.unshift(trimmed.slice(open));
          rest = trimmed.slice(0, open);
          continue;
        }
      }
      return trimmed;
    }
    let match: RegExpExecArray | null;
    if (!found.repeat && (match = REPEAT_RE.exec(trimmed))) {
      const repeat = normalizeRepeat(match[1]!);
      if (repeat) {
        found.repeat = repeat;
        matched.unshift(match[1]!);
        rest = trimmed.slice(0, trimmed.length - match[1]!.length);
        continue;
      }
    }
    if (!found.dueOn && (match = DUE_RE.exec(trimmed))) {
      const day = resolveDatePhrase(match[2]!, todayKey);
      if (day) {
        found.dueOn = day;
        matched.unshift(match[1]!);
        rest = trimmed.slice(0, trimmed.length - match[1]!.length);
        continue;
      }
    }
    if (!found.startOn && (match = WHEN_RE.exec(trimmed))) {
      const day = resolveDatePhrase(match[1]!, todayKey);
      if (day) {
        found.startOn = day;
        matched.unshift(match[1]!);
        rest = trimmed.slice(0, trimmed.length - match[1]!.length);
        continue;
      }
    }
    return trimmed;
  }
  return rest.replace(/[\s,;–—-]+$/, "");
}

/**
 * Read a when / deadline / repeat off the END of a typed title only, so a
 * word in the middle ("Create monthly report") is never taken. Returns null
 * when nothing was found or nothing would be left of the title.
 */
export function parseTaskDates(title: string, now: Date): ParsedTaskDates | null {
  const todayKey = localDayKey(now);
  const found: Found = {};
  const matched: string[] = [];
  const rest = peel(title.trim(), todayKey, found, matched).trim();
  if (matched.length === 0 || rest.length === 0) return null;
  return {
    title: rest,
    ...(found.startOn ? { startOn: found.startOn } : {}),
    ...(found.dueOn ? { dueOn: found.dueOn } : {}),
    ...(found.repeat ? { repeat: found.repeat } : {}),
    matchedText: matched.join(" "),
  };
}

// ── Lanes ───────────────────────────────────────────────────────────────────

export type EffectiveLane = "today" | "next" | "later" | "someday" | "upcoming";

/** A deadline this close (in days) pulls the task into Today. */
export const DUE_SOON_DAYS = 2;

type LaneTask = {
  lane: string;
  status: string;
  startOn?: DayKey | null;
  dueOn?: DayKey | null;
};

/**
 * Where a task shows today: a future "when" hides it under Upcoming; a "when"
 * that has come, or a deadline within two days (or missed), puts it in Today;
 * otherwise the lane it was filed in. Done tasks keep their lane.
 */
export function effectiveLane(task: LaneTask, todayKey: DayKey): EffectiveLane {
  const lane = (["today", "next", "later", "someday"].includes(task.lane) ? task.lane : "next") as EffectiveLane;
  if (task.status === "done") return lane;
  if (task.startOn && task.startOn > todayKey) return "upcoming";
  if (task.startOn) return "today";
  if (task.dueOn && daysBetween(todayKey, task.dueOn) <= DUE_SOON_DAYS) return "today";
  return lane;
}

// ── Labels ──────────────────────────────────────────────────────────────────

function shortDate(key: DayKey, todayKey: DayKey): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const base = `${MONTH_SHORT[m - 1]} ${d}`;
  return String(y) === todayKey.slice(0, 4) ? base : `${base}, ${y}`;
}

/** "Today", "Tomorrow", "Sat" within the week, otherwise "Dec 19". */
export function dayLabel(key: DayKey, todayKey: DayKey): string {
  const diff = daysBetween(todayKey, key);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff > 1 && diff < 7) return WEEKDAYS[weekdayOf(key)]!.short;
  return shortDate(key, todayKey);
}

/** "due today", "due Fri", "due Dec 19", "overdue 2 days". */
export function dueLabel(dueOn: DayKey, todayKey: DayKey): string {
  const diff = daysBetween(todayKey, dueOn);
  if (diff < 0) return `overdue ${-diff} day${diff === -1 ? "" : "s"}`;
  const label = dayLabel(dueOn, todayKey);
  return `due ${label === "Today" || label === "Tomorrow" ? label.toLowerCase() : label}`;
}

/** "every week", "every 2 weeks", "every Sat". */
export function repeatLabel(repeat: string): string {
  const canonical = normalizeRepeat(repeat) ?? repeat;
  const match = /^every ([a-z]+)$/.exec(canonical);
  const weekday = match ? weekdayNumber(match[1]!) : null;
  return weekday === null ? canonical : `every ${WEEKDAYS[weekday]!.short}`;
}

/** Why a task is in Today when it wasn't filed there ("starts today", "due Fri"). */
export function todayReason(task: LaneTask, todayKey: DayKey): string | null {
  if (task.status === "done" || effectiveLane(task, todayKey) !== "today") return null;
  if (task.dueOn && daysBetween(todayKey, task.dueOn) <= DUE_SOON_DAYS) return dueLabel(task.dueOn, todayKey);
  if (task.startOn) {
    const diff = daysBetween(task.startOn, todayKey);
    return diff === 0 ? "for today" : `since ${dayLabel(task.startOn, todayKey)}`;
  }
  return null;
}

/** One-tap snooze targets, as day keys. */
export function snoozeChoices(todayKey: DayKey): Array<{ label: string; startOn: DayKey }> {
  return [
    { label: "Tomorrow", startOn: addDays(todayKey, 1) },
    { label: "This weekend", startOn: resolveDatePhrase("this weekend", todayKey)! },
    { label: "Next week", startOn: resolveDatePhrase("next week", todayKey)! },
  ];
}

/** Common repeats for the edit picker. */
export const REPEAT_CHOICES = ["every day", "every week", "every 2 weeks", "every month"] as const;

/** Newest `do.dates_set` per task wins. Events must be newest first. */
export function foldDateEvents(
  events: Array<{ refId: string | null; meta: unknown }>,
): Map<string, TaskDates> {
  const out = new Map<string, TaskDates>();
  for (const event of events) {
    if (!event.refId || out.has(event.refId)) continue;
    const meta = (event.meta && typeof event.meta === "object" ? event.meta : {}) as Record<string, unknown>;
    out.set(event.refId, {
      startOn: isDayKey(meta.startOn) ? meta.startOn : null,
      dueOn: isDayKey(meta.dueOn) ? meta.dueOn : null,
      repeat: typeof meta.repeat === "string" ? normalizeRepeat(meta.repeat) : null,
    });
  }
  return out;
}

export function hasDates(dates: TaskDates | null | undefined): boolean {
  return Boolean(dates && (dates.startOn || dates.dueOn || dates.repeat));
}

/** Today's local day key (a function, so render code stays lint-pure). */
export function todayKeyNow(): DayKey {
  return localDayKey(new Date());
}
