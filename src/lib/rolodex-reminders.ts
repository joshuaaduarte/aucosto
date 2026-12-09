// Pure helpers for the people reminders: birthdays, follow-ups and
// keep-in-touch. No DB access, importable anywhere. Tested in
// tests/rolodex-reminders.test.ts.
//
// Birthdays are stored as a timestamp whose UTC calendar day is the birthday
// (midnight UTC from the form, noon UTC from iPhone Contacts). Reading the
// month and day in local time shifted every birthday a day early on the
// LA-pinned server, so the day is always read in UTC here.

export const KEEP_IN_TOUCH_EVENT = "rolodex.keep_in_touch_set";

/** Cadences offered in the UI, in days. */
export const KEEP_IN_TOUCH_CHOICES: ReadonlyArray<{ days: number; label: string }> = [
  { days: 7, label: "Every week" },
  { days: 14, label: "Every 2 weeks" },
  { days: 30, label: "Every month" },
  { days: 90, label: "Every 3 months" },
  { days: 180, label: "Every 6 months" },
];

/** Longest cadence accepted from an agent (one year). */
export const KEEP_IN_TOUCH_MAX_DAYS = 365;

function localMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * The local day a follow-up date means. Dates picked in a form are stored
 * at midnight UTC, which is the evening before in LA, so a value at exactly
 * 00:00 UTC is read by its UTC calendar day.
 */
export function dueDay(iso: string): number {
  const date = new Date(iso);
  if (date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0) {
    return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()).getTime();
  }
  return localMidnight(date).getTime();
}

/** The birthday's month (0-11) and day, read in UTC. */
export function birthdayMonthDay(iso: string): { month: number; day: number } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return { month: date.getUTCMonth(), day: date.getUTCDate() };
}

/**
 * Whole days from today (local) to the next birthday: 0 = today. Feb 29
 * birthdays fall on Feb 28 in other years.
 */
export function daysUntilBirthday(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const md = birthdayMonthDay(iso);
  if (!md) return null;
  const today = localMidnight(now);
  const onYear = (year: number) => {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const day = md.month === 1 && md.day === 29 && !isLeap ? 28 : md.day;
    return new Date(year, md.month, day);
  };
  let next = onYear(today.getFullYear());
  if (next < today) next = onYear(today.getFullYear() + 1);
  return Math.round((next.getTime() - today.getTime()) / 86_400_000);
}

/** "Dec 15", from the UTC day. */
export function formatBirthday(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** "today", "tomorrow", "in 5 days". */
export function daysAwayLabel(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === 7) return "in a week";
  return `in ${days} days`;
}

// ── Keep in touch ─────────────────────────────────────────────────────────

type CadenceEvent = { refId: string | null; meta: unknown; at: Date };

/**
 * Each person's current cadence in days, from "rolodex.keep_in_touch_set"
 * events (meta = { days }, days null/0 turns it off). The newest event per
 * person wins, whatever order they arrive in.
 */
export function cadencesFromEvents(events: CadenceEvent[]): Map<string, number> {
  const newest = new Map<string, CadenceEvent>();
  for (const event of events) {
    if (!event.refId) continue;
    const seen = newest.get(event.refId);
    if (!seen || event.at > seen.at) newest.set(event.refId, event);
  }
  const out = new Map<string, number>();
  for (const [personId, event] of newest) {
    const days = (event.meta as { days?: unknown } | null)?.days;
    if (typeof days === "number" && Number.isFinite(days) && days > 0) {
      out.set(personId, Math.round(days));
    }
  }
  return out;
}

export function cadenceLabel(days: number): string {
  const preset = KEEP_IN_TOUCH_CHOICES.find((choice) => choice.days === days);
  if (preset) return preset.label;
  if (days % 7 === 0) return `Every ${days / 7} weeks`;
  return `Every ${days} days`;
}

export type KeepInTouchStatus = {
  personId: string;
  name: string;
  cadenceDays: number;
  lastContactAt: string | null;
  /** Days since the last contact; null when there has never been one. */
  daysSince: number | null;
  /** Days past the cadence (0 = due today). Negative = not due yet. */
  overdueBy: number;
  /**
   * True for a rhythm learned from contact history (no cadence was set).
   * Then cadenceDays is the usual gap and overdueBy counts from the nudge
   * point, max(2 x usual gap, 14 days).
   */
  learned?: boolean;
};

/**
 * Where each person with a cadence stands. Someone never contacted counts
 * from when the cadence was set, so turning it on doesn't instantly flag
 * everyone.
 */
export function keepInTouchStatuses(input: {
  people: Array<{ id: string; name: string }>;
  cadences: Map<string, number>;
  lastContacts: Map<string, string>;
  cadenceSetAt?: Map<string, Date>;
  now: Date;
}): KeepInTouchStatus[] {
  const today = localMidnight(input.now).getTime();
  const out: KeepInTouchStatus[] = [];
  for (const person of input.people) {
    const cadenceDays = input.cadences.get(person.id);
    if (!cadenceDays) continue;
    const last = input.lastContacts.get(person.id) ?? null;
    const anchor = last ? new Date(last) : (input.cadenceSetAt?.get(person.id) ?? input.now);
    const daysSinceAnchor = Math.round((today - localMidnight(anchor).getTime()) / 86_400_000);
    out.push({
      personId: person.id,
      name: person.name,
      cadenceDays,
      lastContactAt: last,
      daysSince: last ? daysSinceAnchor : null,
      overdueBy: daysSinceAnchor - cadenceDays,
    });
  }
  return out.sort((a, b) => b.overdueBy - a.overdueBy);
}

/** Only the ones due or overdue, most overdue first. */
export function dueToKeepInTouch(statuses: KeepInTouchStatus[]): KeepInTouchStatus[] {
  return statuses.filter((status) => status.overdueBy >= 0);
}

export function lastContactLabel(daysSince: number | null): string {
  if (daysSince === null) return "no contact logged yet";
  if (daysSince <= 0) return "talked today";
  if (daysSince === 1) return "last talked yesterday";
  if (daysSince < 14) return `last talked ${daysSince} days ago`;
  if (daysSince < 60) return `last talked ${Math.round(daysSince / 7)} weeks ago`;
  return `last talked ${Math.round(daysSince / 30)} months ago`;
}

// ── The People card + morning push ────────────────────────────────────────

export type PeopleReminder =
  | { kind: "birthday"; personId: string; name: string; daysUntil: number; giftCount: number }
  | { kind: "follow-up"; personId: string; name: string; title: string; overdueDays: number }
  | {
      kind: "keep-in-touch";
      personId: string;
      name: string;
      cadenceDays: number;
      daysSince: number | null;
      /** Learned from contact history, not set by hand. */
      learned?: boolean;
    };

/** Birthdays shown on the hub within this many days. */
export const HUB_BIRTHDAY_DAYS = 7;

/**
 * What the People card shows, in order: birthdays this week (soonest first),
 * follow-ups due, then up to three people it's been too long with.
 */
export function buildPeopleReminders(input: {
  birthdays: Array<{ personId: string; name: string; birthday: string | null }>;
  followUps: Array<{ personId: string; name: string; title: string; followUpDate: string | null }>;
  keepInTouch: KeepInTouchStatus[];
  giftCounts?: Map<string, number>;
  now: Date;
}): PeopleReminder[] {
  const out: PeopleReminder[] = [];
  const birthdays = input.birthdays
    .map((person) => ({ ...person, daysUntil: daysUntilBirthday(person.birthday, input.now) }))
    .filter((person): person is typeof person & { daysUntil: number } =>
      person.daysUntil !== null && person.daysUntil <= HUB_BIRTHDAY_DAYS,
    )
    .sort((a, b) => a.daysUntil - b.daysUntil);
  for (const person of birthdays) {
    out.push({
      kind: "birthday",
      personId: person.personId,
      name: person.name,
      daysUntil: person.daysUntil,
      giftCount: input.giftCounts?.get(person.personId) ?? 0,
    });
  }
  const today = localMidnight(input.now).getTime();
  const seenFollowUp = new Set<string>();
  for (const followUp of input.followUps) {
    if (seenFollowUp.has(followUp.personId)) continue;
    seenFollowUp.add(followUp.personId);
    const due = followUp.followUpDate ? dueDay(followUp.followUpDate) : today;
    out.push({
      kind: "follow-up",
      personId: followUp.personId,
      name: followUp.name,
      title: followUp.title,
      overdueDays: Math.max(0, Math.round((today - due) / 86_400_000)),
    });
  }
  const busy = new Set(out.map((item) => item.personId));
  const due = dueToKeepInTouch(input.keepInTouch).filter((s) => !busy.has(s.personId));
  // Cadences set by hand first, then at most two learned ones.
  const picked = [
    ...due.filter((s) => !s.learned).slice(0, 3),
    ...due.filter((s) => s.learned).slice(0, HUB_LEARNED_NUDGES),
  ];
  for (const status of picked) {
    out.push({
      kind: "keep-in-touch",
      personId: status.personId,
      name: status.name,
      cadenceDays: status.cadenceDays,
      daysSince: status.daysSince,
      ...(status.learned ? { learned: true } : {}),
    });
  }
  return out;
}

/**
 * One sentence for the morning push: birthdays today, tomorrow or in a week
 * (time to order a gift), and follow-ups due today. Null when there's
 * nothing. Keep-in-touch stays on the card only, so the push stays short.
 */
export function peopleNudgeLine(reminders: PeopleReminder[]): string | null {
  const parts: string[] = [];
  for (const item of reminders) {
    if (item.kind === "birthday" && (item.daysUntil <= 1 || item.daysUntil === 7)) {
      parts.push(`🎂 ${item.name}'s birthday is ${daysAwayLabel(item.daysUntil)}.`);
    }
  }
  const followUps = reminders.filter(
    (item): item is Extract<PeopleReminder, { kind: "follow-up" }> => item.kind === "follow-up" && item.overdueDays === 0,
  );
  if (followUps.length === 1) parts.push(`Follow up with ${followUps[0]!.name}.`);
  else if (followUps.length > 1) parts.push(`Follow up with ${followUps.length} people.`);
  // One learned rhythm at most, and only when there's room.
  const learned = reminders.find(
    (item): item is Extract<PeopleReminder, { kind: "keep-in-touch" }> => item.kind === "keep-in-touch" && !!item.learned,
  );
  if (learned && parts.length < 2) parts.push(`It has been a while since you talked to ${learned.name}.`);
  return parts.length > 0 ? parts.slice(0, 3).join(" ") : null;
}

// ── Learned rhythm (keep in touch with no setup) ──────────────────────────

/** "Not now" on a learned nudge; meta-less, refId = personId. */
export const LEARNED_SNOOZE_EVENT = "rolodex.learned_nudge_snoozed";
export const LEARNED_SNOOZE_DAYS = 30;
/** Learned nudges shown on the hub at once. */
export const HUB_LEARNED_NUDGES = 2;
/** Contact on at least this many different days in the last year. */
export const LEARNED_MIN_DAYS = 3;
const LEARNED_WINDOW_DAYS = 365;
const LEARNED_FLOOR_DAYS = 14;

export type LearnedRhythm = {
  /** Median days between consecutive contact days. */
  usualGapDays: number;
  /** Days since the last contact when a nudge starts. */
  thresholdDays: number;
  daysSince: number;
  contactDays: number;
  due: boolean;
};

function dayNumber(key: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  return Math.round(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() / 86_400_000);
}

/**
 * The usual gap between contact days and whether it's been too long.
 * `dayKeys` are local "YYYY-MM-DD" days with any contact, in any order.
 * Null with fewer than three contact days in the last year. People seen
 * almost daily (gap under 3 days) are due only after 14 days; everyone else
 * after twice their usual gap, never under 14 days.
 */
export function learnedRhythm(dayKeys: Iterable<string>, now: Date): LearnedRhythm | null {
  const today = Math.round(localMidnight(now).getTime() / 86_400_000);
  const days = [...new Set([...dayKeys].map(dayNumber).filter((d): d is number => d !== null))]
    .filter((d) => d <= today && today - d <= LEARNED_WINDOW_DAYS)
    .sort((a, b) => a - b);
  if (days.length < LEARNED_MIN_DAYS) return null;
  const gaps = days.slice(1).map((d, i) => d - days[i]!).sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2;
  const usualGapDays = Math.max(1, Math.round(median));
  const thresholdDays = usualGapDays < 3 ? LEARNED_FLOOR_DAYS : Math.max(2 * usualGapDays, LEARNED_FLOOR_DAYS);
  const daysSince = today - days[days.length - 1]!;
  return { usualGapDays, thresholdDays, daysSince, contactDays: days.length, due: daysSince >= thresholdDays };
}

/** People whose learned nudge is snoozed ("Not now" in the last 30 days). */
export function snoozedPeople(events: Array<{ refId: string | null; at: Date }>, now: Date): Set<string> {
  const cutoff = now.getTime() - LEARNED_SNOOZE_DAYS * 86_400_000;
  const out = new Set<string>();
  for (const event of events) {
    if (event.refId && event.at.getTime() > cutoff) out.add(event.refId);
  }
  return out;
}

function gapUnit(gapDays: number): { size: number; one: string; many: string } {
  if (gapDays < 14) return { size: 1, one: "day", many: "days" };
  if (gapDays < 60) return { size: 7, one: "week", many: "weeks" };
  return { size: 30, one: "month", many: "months" };
}

/** "every 10 days", "every 2 weeks", "every month". */
export function rhythmLabel(gapDays: number): string {
  if (gapDays <= 1) return "every day";
  const unit = gapUnit(gapDays);
  const n = Math.max(1, Math.round(gapDays / unit.size));
  return n === 1 ? `every ${unit.one}` : `every ${n} ${unit.many}`;
}

/** "You usually talk to Dustin every 10 days. It has been 30 days." */
export function learnedNudgeText(name: string, gapDays: number, daysSince: number | null): string {
  const first = `You usually talk to ${name} ${rhythmLabel(gapDays)}.`;
  if (daysSince === null) return first;
  // Same unit as the usual gap: "every 2 weeks. It has been 5 weeks."
  const unit = gapUnit(gapDays);
  const n = Math.max(1, Math.round(daysSince / unit.size));
  return `${first} It has been ${n} ${n === 1 ? unit.one : unit.many}.`;
}

/**
 * Learned keep-in-touch statuses, due ones only, most overdue first. A set
 * cadence always wins, and a cadence turned Off means no learned nudge
 * either. Snoozed people are left out.
 */
export function learnedKeepInTouchStatuses(input: {
  people: Array<{ id: string; name: string }>;
  contactDays: Map<string, string[]>;
  /** People with any keep-in-touch setting (on or off). */
  manual: Set<string>;
  snoozed: Set<string>;
  lastContacts?: Map<string, string>;
  now: Date;
}): KeepInTouchStatus[] {
  const out: KeepInTouchStatus[] = [];
  for (const person of input.people) {
    if (input.manual.has(person.id) || input.snoozed.has(person.id)) continue;
    const rhythm = learnedRhythm(input.contactDays.get(person.id) ?? [], input.now);
    if (!rhythm || !rhythm.due) continue;
    out.push({
      personId: person.id,
      name: person.name,
      cadenceDays: rhythm.usualGapDays,
      lastContactAt: input.lastContacts?.get(person.id) ?? null,
      daysSince: rhythm.daysSince,
      overdueBy: rhythm.daysSince - rhythm.thresholdDays,
      learned: true,
    });
  }
  return out.sort((a, b) => b.overdueBy - a.overdueBy);
}
