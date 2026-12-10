// One name per activity.
//
// Learned durations group sessions by name (durationKey), and names drift:
// the same drive shows up as "Commute to Lucid", "Drive to Lucid" and "Head
// to the office", each with one or two sessions, so none reaches the minimum
// to learn from. Joining names fixes that without renaming anything: a join
// is one `time.activity_alias_set` event (from key -> into key), newest wins,
// and every reader folds the joined keys into one history.
//
// This file also finds names that look like the same thing (to ask "same
// as Commute?") and the known name to offer while a block is being typed.
//
// Pure: no DB access. Tested in tests/activity-names.test.ts.

import { durationKey } from "@/lib/learned-durations";

export const ACTIVITY_ALIAS_EVENT = "time.activity_alias_set";
/** "Not the same": the pair is never offered again. */
export const ACTIVITY_ALIAS_DECLINED_EVENT = "time.activity_alias_declined";

/** from key -> into key, chains already resolved. */
export type ActivityAliases = Map<string, string>;

type AliasEvent = { refId: string | null; meta: unknown; at: Date };

/**
 * Fold join events (any order) into a map. The newest event per `from` key
 * wins; `into: null` takes a join back. Chains (a -> b, b -> c) resolve to
 * the end, and a loop keeps the older link only.
 */
export function collapseAliases(events: AliasEvent[]): ActivityAliases {
  const direct = new Map<string, string | null>();
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const event of sorted) {
    const meta = (event.meta ?? {}) as Record<string, unknown>;
    const from = typeof meta.from === "string" ? meta.from : event.refId;
    if (!from) continue;
    const into = typeof meta.into === "string" && meta.into ? meta.into : null;
    direct.set(from, into === from ? null : into);
  }
  const resolved: ActivityAliases = new Map();
  for (const from of direct.keys()) {
    const seen = new Set<string>([from]);
    let current = direct.get(from) ?? null;
    let end: string | null = null;
    while (current) {
      if (seen.has(current)) {
        end = null;
        break;
      }
      seen.add(current);
      end = current;
      current = direct.get(current) ?? null;
    }
    if (end) resolved.set(from, end);
  }
  return resolved;
}

/** The key a title's history lives under, after joins. */
export function canonicalKey(title: string, aliases: ActivityAliases): string {
  const key = durationKey(title);
  return aliases.get(key) ?? key;
}

/** "a|b" with the two keys in a stable order, for declined pairs. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function collapseDeclined(events: AliasEvent[]): Set<string> {
  const out = new Set<string>();
  for (const event of events) {
    const meta = (event.meta ?? {}) as Record<string, unknown>;
    if (typeof meta.a === "string" && typeof meta.b === "string") out.add(pairKey(meta.a, meta.b));
  }
  return out;
}

// Words that say nothing about which activity it is.
const FILLER = new Set(["to", "the", "a", "an", "at", "my", "of", "for", "and", "in", "on", "up", "with", "from"]);
// Different words for the same thing. Small on purpose: a wrong guess only
// costs a "Not the same" tap, but a long list would guess wrong often.
const SAME_WORDS: Array<[string, string[]]> = [
  ["travel", ["commute", "commuting", "drive", "driving", "head", "heading", "ride"]],
  ["office", ["office", "work"]],
  ["walk", ["walk", "walking"]],
  ["eat", ["eat", "eating"]],
  ["read", ["read", "reading"]],
  ["meditate", ["meditate", "meditation"]],
  ["stretch", ["stretch", "stretching"]],
  ["journal", ["journal", "journaling"]],
];
const WORD_TO_CONCEPT = new Map<string, string>();
for (const [concept, words] of SAME_WORDS) for (const word of words) WORD_TO_CONCEPT.set(word, concept);

/** The meaningful words of a key, with same-meaning words folded together. */
export function nameTokens(key: string): Set<string> {
  const out = new Set<string>();
  for (const word of key.split(/\s+/)) {
    if (!word || FILLER.has(word)) continue;
    out.add(WORD_TO_CONCEPT.get(word) ?? word);
  }
  return out;
}

/** Share of meaningful words two names have in common (0 to 1). */
export function nameSimilarity(a: string, b: string): number {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const token of ta) if (tb.has(token)) shared += 1;
  return shared / (ta.size + tb.size - shared);
}

/** Two names this alike are offered as "the same thing?". */
export const SAME_NAME_THRESHOLD = 0.6;

export type KnownActivity = {
  key: string;
  label: string;
  /** Sessions on record (counted or not): the busier name is the one kept. */
  sessions: number;
  lastAt: Date;
};

export type AliasSuggestion = {
  fromKey: string;
  fromLabel: string;
  intoKey: string;
  intoLabel: string;
};

/**
 * Pairs of names that look like one activity, best first. The name with
 * more sessions (then the more recent one) is kept; the other joins it.
 * `known` holds canonical activities only (already-joined names are inside
 * their target), so a joined name is never offered again.
 */
export function suggestAliases(
  known: KnownActivity[],
  declined: Set<string>,
  limit = 3,
): AliasSuggestion[] {
  const scored: Array<AliasSuggestion & { score: number; weight: number }> = [];
  for (let i = 0; i < known.length; i += 1) {
    for (let j = i + 1; j < known.length; j += 1) {
      const a = known[i]!;
      const b = known[j]!;
      if (declined.has(pairKey(a.key, b.key))) continue;
      const score = nameSimilarity(a.key, b.key);
      if (score < SAME_NAME_THRESHOLD) continue;
      const keepA =
        a.sessions !== b.sessions ? a.sessions > b.sessions : a.lastAt.getTime() >= b.lastAt.getTime();
      const into = keepA ? a : b;
      const from = keepA ? b : a;
      scored.push({
        fromKey: from.key,
        fromLabel: from.label,
        intoKey: into.key,
        intoLabel: into.label,
        score,
        weight: a.sessions + b.sessions,
      });
    }
  }
  scored.sort((x, y) => y.score - x.score || y.weight - x.weight || x.fromKey.localeCompare(y.fromKey));
  // One offer per name at a time, so answering one never invalidates another.
  const used = new Set<string>();
  const out: AliasSuggestion[] = [];
  for (const row of scored) {
    if (used.has(row.fromKey) || used.has(row.intoKey)) continue;
    used.add(row.fromKey);
    used.add(row.intoKey);
    out.push({ fromKey: row.fromKey, fromLabel: row.fromLabel, intoKey: row.intoKey, intoLabel: row.intoLabel });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * The known name to offer while a block is typed: the closest activity with
 * history whose name isn't already what was typed. Null when the typed name
 * is already known, too short, or nothing is close.
 */
export function suggestKnownName(
  typed: string,
  known: KnownActivity[],
  aliases: ActivityAliases,
): { label: string; key: string } | null {
  const key = durationKey(typed);
  if (key.length < 3) return null;
  const canonical = aliases.get(key) ?? key;
  if (known.some((activity) => activity.key === canonical)) return null;
  let best: KnownActivity | null = null;
  let bestScore = 0;
  for (const activity of known) {
    if (activity.sessions < 1) continue;
    const score = nameSimilarity(key, activity.key);
    if (score < SAME_NAME_THRESHOLD) continue;
    if (score > bestScore || (score === bestScore && best && activity.sessions > best.sessions)) {
      best = activity;
      bestScore = score;
    }
  }
  return best ? { label: best.label, key: best.key } : null;
}
