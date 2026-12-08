// Seasons: the stretch of weeks the three Now projects are chosen for
// (5-6 weeks, matched to life — "Before Skydio", "Landing at Skydio"). A
// season is one "project.season_set" event (meta = { name, start, end } as
// YYYY-MM-DD); the latest one wins. Pure module — client and server.

export const SEASON_EVENT = "project.season_set";
export const SEASON_DEFAULT_WEEKS = 6;
/** The wrap-up nudge starts this many days before a season ends. */
export const SEASON_WRAP_DAYS = 3;

export type Season = { name: string; start: string; end: string };

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function parseYmd(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y!, m! - 1, d!, 12, 0, 0, 0);
}

function ymd(date: Date): string {
  return date.toLocaleDateString("en-CA");
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function parseSeason(meta: unknown): Season | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  const name = typeof m.name === "string" ? m.name.trim() : "";
  const start = typeof m.start === "string" ? m.start : "";
  const end = typeof m.end === "string" ? m.end : "";
  if (!name || !YMD.test(start) || !YMD.test(end) || end < start) return null;
  return { name, start, end };
}

export function validateSeason(input: { name: string; start: string; end: string }): string | null {
  if (!input.name.trim()) return "Give the season a name.";
  if (input.name.trim().length > 60) return "Keep the name under 60 characters.";
  if (!YMD.test(input.start) || !YMD.test(input.end)) return "Dates must be YYYY-MM-DD.";
  if (input.end < input.start) return "The season must end after it starts.";
  const days = Math.round((parseYmd(input.end).getTime() - parseYmd(input.start).getTime()) / 86_400_000) + 1;
  if (days > 7 * 16) return "Keep a season to 16 weeks or less.";
  return null;
}

export type SeasonStatus = {
  season: Season;
  /** Whole days left including today; 0 once it has ended. */
  daysLeft: number;
  started: boolean;
  ended: boolean;
  /** Ended, or ending within SEASON_WRAP_DAYS: time for the wrap-up. */
  wrapDue: boolean;
  /** Whole weeks in the season (at least 1), for budgets. */
  weeks: number;
  /** "Before Skydio · Dec 8 to Jan 11" */
  label: string;
  /** "12 days left" / "Ends today" / "Ended Jan 11" / "Starts Jan 12" */
  timing: string;
};

export function seasonStatus(season: Season, now: Date): SeasonStatus {
  const start = parseYmd(season.start);
  const end = parseYmd(season.end);
  const today = startOfDay(now);
  const started = startOfDay(start) <= today;
  const ended = startOfDay(end) < today;
  const daysLeft = ended ? 0 : Math.round((startOfDay(end) - today) / 86_400_000) + 1;
  const short = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const totalDays = Math.round((startOfDay(end) - startOfDay(start)) / 86_400_000) + 1;
  let timing: string;
  if (!started) timing = `Starts ${short(start)}`;
  else if (ended) timing = `Ended ${short(end)}`;
  else if (daysLeft === 1) timing = "Ends today";
  else timing = `${daysLeft} days left`;
  return {
    season,
    daysLeft,
    started,
    ended,
    wrapDue: started && (ended || daysLeft <= SEASON_WRAP_DAYS),
    weeks: Math.max(1, Math.round(totalDays / 7)),
    label: `${season.name} · ${short(start)} to ${short(end)}`,
    timing,
  };
}

/** A sensible next season: the day after the last one ends (or today), six weeks long. */
export function suggestNextSeason(previous: Season | null, now: Date): { start: string; end: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  let start = today;
  if (previous) {
    const afterPrev = parseYmd(previous.end);
    afterPrev.setDate(afterPrev.getDate() + 1);
    if (afterPrev.getTime() > today.getTime()) start = afterPrev;
  }
  const end = new Date(start);
  end.setDate(end.getDate() + SEASON_DEFAULT_WEEKS * 7 - 1);
  return { start: ymd(start), end: ymd(end) };
}

/** Local midnight at a season's start, for "time this season" queries. */
export function seasonStartDate(season: Season): Date {
  const d = parseYmd(season.start);
  d.setHours(0, 0, 0, 0);
  return d;
}
