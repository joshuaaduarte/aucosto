// Learned durations: how long things really take, from your own time
// entries, and when a running timer deserves a "still on this?".
//
// The estimate is the median of real sessions for blocks with the same name
// (planning-fallacy research: estimate from your track record, not the plan in
// your head). Nothing here takes effect until it has enough data: below each
// minimum the app falls back to a fixed rule and says it's still learning.
//
// Pure: no DB access. Tested in tests/learned-durations.test.ts.

/** Real sessions needed before each calculation takes effect. */
export const DURATION_MINIMUMS = {
  /** The usual length (median), and suggested lengths when planning. */
  usual: 5,
  /** A history-based "this is running long" check. */
  historyAlert: 8,
  /** The safe estimate for buffers (80th percentile). */
  safe: 10,
} as const;

/** Sessions older than this don't count: habits and jobs change. */
export const MAX_SESSION_AGE_DAYS = 90;
/** Shorter than this is a mis-tap or a switch, not a session. */
export const MIN_SESSION_MINUTES = 5;
/** More than this many times the plan is almost always a forgotten timer. */
export const MAX_OVER_PLAN_RATIO = 3;
/** With no plan to compare against, longer than this is a forgotten timer. */
export const MAX_UNPLANNED_MINUTES = 8 * 60;

/** Fixed rule until there's history: planned length plus this. */
export const OVERRUN_GRACE_MINUTES = 15;
/** With history: a quarter longer than usual is worth a question. */
export const HISTORY_OVERRUN_RATIO = 1.25;
/** No plan and no history: the long-standing forgotten-timer threshold. */
export const FALLBACK_CHECK_MINUTES = 4 * 60;

/** Marks an entry whose times were guessed, not measured. */
export const ESTIMATED_MARKER = "(est.)";

const GENERIC_TRAILING_WORDS = new Set(["work", "session", "block", "time"]);

/**
 * Blocks with the same key share a history. "Dash work", "Dash work
 * (evening)" and "Dash: PR reviews" are all "dash".
 */
export function durationKey(title: string): string {
  const head = title
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/:|\s[-–—]\s/)[0]!
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const words = head.split(/\s+/).filter(Boolean);
  while (words.length > 1 && GENERIC_TRAILING_WORDS.has(words[words.length - 1]!)) {
    words.pop();
  }
  return words.join(" ");
}

export type DurationSession = {
  key: string;
  label: string;
  startedAt: Date;
  actualMinutes: number;
  /** The plan it was measured against, when it was linked to a block. */
  plannedMinutes: number | null;
  /** Times were guessed ("(est.)" in the notes). */
  estimated: boolean;
  /** Logged with one tap as "happened as planned": it copies the plan. */
  confirmedAsPlanned: boolean;
};

export type SessionExclusion =
  | "estimated"
  | "confirmed as planned"
  | "too short"
  | "forgotten timer"
  | "too old";

/** Why a session doesn't count as a real measurement, or null if it does. */
export function sessionExclusion(session: DurationSession, now: Date): SessionExclusion | null {
  if (session.estimated) return "estimated";
  if (session.confirmedAsPlanned) return "confirmed as planned";
  const ageDays = (now.getTime() - session.startedAt.getTime()) / 86_400_000;
  if (ageDays > MAX_SESSION_AGE_DAYS) return "too old";
  if (session.actualMinutes < MIN_SESSION_MINUTES) return "too short";
  if (session.plannedMinutes && session.plannedMinutes > 0) {
    if (session.actualMinutes > session.plannedMinutes * MAX_OVER_PLAN_RATIO) {
      return "forgotten timer";
    }
  } else if (session.actualMinutes > MAX_UNPLANNED_MINUTES) {
    return "forgotten timer";
  }
  return null;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Nearest-rank percentile (p in 0–100). */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!;
}

export type DurationStat = {
  key: string;
  /** The most recent name used for this block. */
  label: string;
  /** Other names joined into this one ("same as Commute"); see activity-names.ts. */
  aliases: string[];
  /** Those names as last written, in the same order as `aliases`. */
  aliasLabels: string[];
  /** Real sessions that count. */
  measured: number;
  /** Sessions that didn't count (guessed, one-tap, forgotten timers…). */
  excluded: number;
  /** "learning" until the usual-length minimum is met. */
  status: "learning" | "ready";
  /** Sessions still needed before the usual length takes effect. */
  needed: number;
  /** Median real length, once `measured` reaches the minimum. */
  usualMinutes: number | null;
  /** 80th percentile, once there are enough sessions for it. */
  safeMinutes: number | null;
  /** Median planned length across sessions that had a plan. */
  plannedMinutes: number | null;
  /** How far over (+) or under (−) plan it usually runs, in percent. */
  overPlanPct: number | null;
  /** Enough history for the history-based timer check. */
  historyAlertReady: boolean;
  lastAt: Date;
};

const round = (value: number) => Math.round(value);

export function summarizeDurations(
  sessions: DurationSession[],
  now: Date,
  /** Joined names: from key -> the key its history lives under. */
  aliases: ReadonlyMap<string, string> = new Map(),
): DurationStat[] {
  const groups = new Map<string, DurationSession[]>();
  const joined = new Map<string, Set<string>>();
  for (const [from, into] of aliases) {
    const set = joined.get(into) ?? new Set<string>();
    set.add(from);
    joined.set(into, set);
  }
  for (const session of sessions) {
    if (!session.key) continue;
    const key = aliases.get(session.key) ?? session.key;
    const list = groups.get(key) ?? [];
    list.push(session);
    groups.set(key, list);
  }

  const stats: DurationStat[] = [];
  for (const [key, group] of groups) {
    group.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    const counted = group.filter((session) => sessionExclusion(session, now) === null);
    const aliasKeys = [...(joined.get(key) ?? [])].sort();
    const actuals = counted.map((session) => session.actualMinutes);
    const planned = counted.filter((session) => session.plannedMinutes && session.plannedMinutes > 0);
    const ready = counted.length >= DURATION_MINIMUMS.usual;
    const ratios = planned.map((session) => session.actualMinutes / session.plannedMinutes!);
    const ratio = planned.length >= DURATION_MINIMUMS.usual ? median(ratios) : null;
    const plannedMedian = median(planned.map((session) => session.plannedMinutes!));
    stats.push({
      key,
      // The kept name's own wording when it has a session, else the newest.
      label: (group.find((session) => session.key === key) ?? group[0]!).label,
      aliases: aliasKeys,
      aliasLabels: aliasKeys.map(
        (alias) => group.find((session) => session.key === alias)?.label ?? alias,
      ),
      measured: counted.length,
      excluded: group.length - counted.length,
      status: ready ? "ready" : "learning",
      needed: Math.max(0, DURATION_MINIMUMS.usual - counted.length),
      usualMinutes: ready ? round(median(actuals)!) : null,
      safeMinutes:
        counted.length >= DURATION_MINIMUMS.safe ? round(percentile(actuals, 80)!) : null,
      plannedMinutes: plannedMedian === null ? null : round(plannedMedian),
      overPlanPct: ratio === null ? null : round((ratio - 1) * 100),
      historyAlertReady: counted.length >= DURATION_MINIMUMS.historyAlert,
      lastAt: group[0]!.startedAt,
    });
  }

  return stats.sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
}

export function findDurationStat(
  stats: DurationStat[],
  title: string,
): DurationStat | undefined {
  const key = durationKey(title);
  if (!key) return undefined;
  return (
    stats.find((stat) => stat.key === key) ?? stats.find((stat) => stat.aliases.includes(key))
  );
}

/**
 * Length to plan for a block: the usual length once it's known, the safe
 * estimate when a buffer matters (before a fixed commitment), otherwise the
 * length you'd have planned anyway.
 */
export function suggestedMinutes(
  stat: DurationStat | undefined,
  fallbackMinutes: number,
  options: { safe?: boolean } = {},
): { minutes: number; source: "history" | "safe" | "plan" } {
  if (options.safe && stat?.safeMinutes) return { minutes: stat.safeMinutes, source: "safe" };
  if (stat?.usualMinutes) return { minutes: stat.usualMinutes, source: "history" };
  return { minutes: fallbackMinutes, source: "plan" };
}

export type TimerCheck = {
  /** When to ask "still on this?". */
  checkAt: Date;
  /** What set the time: the plan, your history, or the 4-hour fallback. */
  reason: "plan" | "history" | "fallback";
  plannedMinutes: number | null;
  usualMinutes: number | null;
};

/**
 * When a running timer should be questioned: planned length plus 15 minutes,
 * or a quarter longer than usual once there's enough history — whichever
 * comes first. Measured from when the timer started, so a late start isn't
 * punished.
 */
export function timerCheck(input: {
  startedAt: Date;
  plannedMinutes: number | null;
  stat: DurationStat | undefined;
}): TimerCheck {
  const start = input.startedAt.getTime();
  const usual = input.stat?.historyAlertReady ? input.stat.usualMinutes : null;
  const candidates: Array<{ at: number; reason: "plan" | "history" }> = [];
  if (input.plannedMinutes && input.plannedMinutes > 0) {
    candidates.push({
      at: start + (input.plannedMinutes + OVERRUN_GRACE_MINUTES) * 60_000,
      reason: "plan",
    });
  }
  if (usual) {
    candidates.push({ at: start + usual * HISTORY_OVERRUN_RATIO * 60_000, reason: "history" });
  }
  candidates.sort((a, b) => a.at - b.at);
  const first = candidates[0];
  return {
    checkAt: new Date(first ? first.at : start + FALLBACK_CHECK_MINUTES * 60_000),
    reason: first ? first.reason : "fallback",
    plannedMinutes: input.plannedMinutes,
    usualMinutes: usual ?? input.stat?.usualMinutes ?? null,
  };
}

/** "1h 20m" / "45m". */
export function formatMinutes(minutes: number): string {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** One-line reason for the "still on this?" prompt and push. */
export function timerCheckLine(check: TimerCheck): string {
  if (check.reason === "plan" && check.plannedMinutes) {
    return `You planned ${formatMinutes(check.plannedMinutes)}.`;
  }
  if (check.reason === "history" && check.usualMinutes) {
    return `It usually takes ${formatMinutes(check.usualMinutes)}.`;
  }
  return "";
}

/** Copy for the "running long" push. Sent once per timer. */
export function overrunPushCopy(input: {
  label: string;
  elapsedMinutes: number;
  check: TimerCheck;
}): { title: string; body: string; url: string } {
  const line = timerCheckLine(input.check);
  return {
    title: `Still on ${input.label}?`,
    body: `It's been ${formatMinutes(input.elapsedMinutes)}.${line ? ` ${line}` : ""} Tap to stop it at the right time, or keep going.`,
    url: "/app/time",
  };
}
