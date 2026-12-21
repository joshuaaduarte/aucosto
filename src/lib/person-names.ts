// Pure helpers for "names count without the @": finding Rolodex people named
// in a time entry, block or task, plus the small rules around automatic
// contact (one row per person per day) and old @mentions. No DB access,
// importable anywhere. Tested in tests/person-names.test.ts.
//
// Deliberately conservative:
// - A full name (two or more words) matches anywhere, whole words, any case.
// - A single first name or nickname matches only when it is capitalised and
//   comes right after a cue ("with", "call", "met", "1:1", ...), or continues
//   a list after one ("with Ana and Troy", "with Ana, Troy").
// - "Ana's birthday" (a possessive) is never contact.
// - Your people (contact history, or ticked into your inner circle) also
//   count without a cue in a title: "Walk Arlo", "Send handoff to Aditya". Their first
//   name still has to be capitalised, not possessive, not a common word
//   ("Will", "Mark") and not followed by someone else's surname.
// - A name must point to exactly one person. When several share it, the one
//   with contact history (or in your inner circle) wins only if exactly one
//   has it.
// - @mentions are left to the mention parser, so nothing counts twice.

import { parseMentions, RESERVED_MARKERS } from "@/lib/mention-parser";

export type NameCandidate = {
  id: string;
  displayName: string;
  firstName?: string | null;
  lastName?: string | null;
  aliases?: string[];
  hasHistory: boolean;
  /** Ticked into the inner circle. Counts like contact history. */
  close?: boolean;
};

export type NamedPersonMatch = {
  personId: string;
  displayName: string;
  /** The text that matched, as written. */
  matched: string;
};

/**
 * Automatic contact rows are RolodexInteraction rows with this sourceTool
 * and the local day key ("2026-12-09") as sourceRecordId: one per person per
 * day, so later sources that day append to its body.
 */
export const AUTO_SOURCE_TOOL = "auto";
/** One per linked source record: refId = "time:<id>", meta.people = [{ personId, name }]. */
export const AUTO_LINKED_EVENT = "rolodex.auto_linked";
/** A person removed an automatic row: refId = personId. */
export const AUTO_LINK_REMOVED_EVENT = "rolodex.auto_link_removed";
/** "Not a person" on an unresolved @mention name: refId = the name, lowercased. */
export const MENTION_NAME_DISMISSED_EVENT = "rolodex.mention_name_dismissed";

const WORD = "[\\p{L}\\p{N}]";

// Longest alternatives first so "catch up with" wins over "with".
const CUES = [
  "catch(?:ing)? up with",
  "caught up with",
  "1:1 with",
  "1-on-1 with",
  "1:1",
  "1-on-1",
  "with",
  "w/",
  "call(?:ed|ing)?",
  "text(?:ed|ing)?",
  "e-?mail(?:ed|ing)?",
  "meet(?:ing)?",
  "met",
  "see(?:ing)?",
  "saw",
  "visit(?:ed|ing)?",
  "face ?time(?:d)?",
];

const CUE_RE = new RegExp(`(?<!${WORD}|[@_])(?:${CUES.join("|")})(?:\\s+|(?<=\\/))`, "giu");

// A capitalised word: letters, marks, apostrophes and hyphens ("O'Neil").
const NAME_TOKEN_RE = /^(\p{Lu}[\p{L}\p{M}'’-]*)/u;
const LIST_SEPARATOR_RE = /^(?:\s*,\s*(?:and\s+|&\s*)?|\s+and\s+|\s*[&+]\s*|\s*\/\s*)/u;

// Capitalised words that can follow a first name without being a surname.
const NOT_SURNAMES = new Set([
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "today", "tonight", "tomorrow", "yesterday", "morning", "afternoon", "evening",
  "re", "fwd", "am", "pm",
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function words(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

function isPossessive(token: string): boolean {
  return /['’]s$/i.test(token) || /s['’]$/.test(token);
}

/** Blank out @mentions and @insight notes so they are never read twice. */
export function maskMentions(text: string): string {
  let masked = text.replace(/(?<![a-zA-Z0-9_])@insight\s+[^.!?\n]*[.!?\n]?/gi, (m) => " ".repeat(m.length));
  for (const mention of parseMentions(masked)) {
    masked = masked.slice(0, mention.start) + " ".repeat(mention.end - mention.start) + masked.slice(mention.end);
  }
  // Any leftover @word (reserved markers) too.
  return masked.replace(/(?<![a-zA-Z0-9_])@[\w[\]]+/g, (m) => " ".repeat(m.length));
}

/** Someone you're in touch with: contact history or the inner circle. */
export function isYourPerson(candidate: NameCandidate): boolean {
  return candidate.hasHistory || !!candidate.close;
}

/** Exactly one person, or the only one of your people, or nobody. */
function pickOne(candidates: NameCandidate[]): NameCandidate | null {
  const unique = [...new Map(candidates.map((c) => [c.id, c])).values()];
  if (unique.length === 1) return unique[0]!;
  const yours = unique.filter(isYourPerson);
  return yours.length === 1 ? yours[0]! : null;
}

// First names that are also ordinary words: these still need a cue.
const COMMON_WORDS = new Set([
  "will", "may", "mark", "bill", "art", "grace", "hope", "joy", "faith", "rose",
  "jack", "frank", "pat", "rob", "sue", "dawn", "june", "summer", "autumn",
  "sky", "rich", "chase", "chip", "max", "ray", "drew", "gene", "page", "reed",
  "dash", "love", "honey", "baby", "mom", "dad", "home", "work", "gym", "lunch",
]);

function fullNames(person: NameCandidate): string[] {
  const names = new Set<string>();
  if (words(person.displayName).length >= 2) names.add(person.displayName.trim());
  if (person.firstName?.trim() && person.lastName?.trim()) {
    names.add(`${person.firstName.trim()} ${person.lastName.trim()}`);
  }
  for (const alias of person.aliases ?? []) {
    if (words(alias).length >= 2) names.add(alias.trim());
  }
  return [...names];
}

function shortNames(person: NameCandidate): string[] {
  const names = new Set<string>();
  const display = words(person.displayName);
  if (person.firstName?.trim() && words(person.firstName).length === 1) names.add(person.firstName.trim());
  else if (display.length >= 1) names.add(display[0]!);
  if (display.length === 1) names.add(display[0]!);
  for (const alias of person.aliases ?? []) {
    if (words(alias).length === 1) names.add(alias.trim());
  }
  return [...names].filter((name) => name.length >= 2 && !RESERVED_MARKERS.has(name.toLowerCase()));
}

/**
 * The Rolodex people a piece of text names, by the rules above. Each person
 * appears at most once, in the order first found.
 */
export function findNamedPeople(text: string, people: NameCandidate[]): NamedPersonMatch[] {
  if (!text.trim() || people.length === 0) return [];
  const masked = maskMentions(text);
  const out = new Map<string, NamedPersonMatch>();
  const covered: Array<[number, number]> = [];

  // 1. Full names, anywhere.
  const byFull = new Map<string, NameCandidate[]>();
  for (const person of people) {
    for (const name of fullNames(person)) {
      const key = name.toLowerCase().replace(/\s+/g, " ");
      byFull.set(key, [...(byFull.get(key) ?? []), person]);
    }
  }
  const fullKeys = [...byFull.keys()].sort((a, b) => b.length - a.length);
  for (const key of fullKeys) {
    const pattern = key.split(" ").map(escapeRegExp).join("\\s+");
    const re = new RegExp(`(?<!${WORD})${pattern}(?!${WORD})`, "giu");
    let match: RegExpExecArray | null;
    while ((match = re.exec(masked)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (covered.some(([s, e]) => start < e && end > s)) continue;
      const after = masked.slice(end, end + 2);
      if (/^['’]s/i.test(after)) continue;
      covered.push([start, end]);
      const person = pickOne(byFull.get(key)!);
      if (person && !out.has(person.id)) {
        out.set(person.id, { personId: person.id, displayName: person.displayName, matched: text.slice(start, end) });
      }
    }
  }

  // 2. First names and nicknames, only after a cue.
  const byShort = new Map<string, NameCandidate[]>();
  for (const person of people) {
    for (const name of shortNames(person)) {
      const key = name.toLowerCase();
      byShort.set(key, [...(byShort.get(key) ?? []), person]);
    }
  }

  CUE_RE.lastIndex = 0;
  let cue: RegExpExecArray | null;
  while ((cue = CUE_RE.exec(masked)) !== null) {
    let pos = cue.index + cue[0].length;
    for (;;) {
      const rest = masked.slice(pos);
      const first = NAME_TOKEN_RE.exec(rest);
      if (!first) break;
      const token = first[1]!;
      const tokenStart = pos;
      let tokenEnd = pos + token.length;
      if (isPossessive(token)) break;
      // A capitalised word right after it is a surname, unless it's a day or
      // a month ("with Troy Monday").
      const secondMatch = /^\s+(\p{Lu}[\p{L}\p{M}'’-]*)/u.exec(masked.slice(tokenEnd));
      const second = secondMatch?.[1];
      const hasSurname = !!second && !NOT_SURNAMES.has(second.replace(/['’]s$/i, "").toLowerCase());
      const insideFull = covered.some(([s, e]) => tokenStart < e && tokenEnd > s);
      if (hasSurname) tokenEnd += secondMatch![0].length;
      if (!insideFull && !hasSurname) {
        const key = token.toLowerCase();
        if (!RESERVED_MARKERS.has(key)) {
          const person = pickOne(byShort.get(key) ?? []);
          if (person && !out.has(person.id)) {
            out.set(person.id, { personId: person.id, displayName: person.displayName, matched: token });
          }
        }
      } else if (hasSurname && second && isPossessive(second)) {
        break;
      }
      const sep = LIST_SEPARATOR_RE.exec(masked.slice(tokenEnd));
      if (!sep) break;
      pos = tokenEnd + sep[0].length;
    }
  }

  // 3. Your people's first names, anywhere in the first line (the title; a
  // note's passing mention is not time together).
  const firstLine = masked.split("\n")[0] ?? "";
  const ANY_TOKEN_RE = /(?<![\p{L}\p{N}@_'’-])(\p{Lu}[\p{L}\p{M}'’-]*)/gu;
  let any: RegExpExecArray | null;
  while ((any = ANY_TOKEN_RE.exec(firstLine)) !== null) {
    const token = any[1]!;
    const start = any.index;
    const end = start + token.length;
    if (covered.some(([s, e]) => start < e && end > s)) continue;
    if (isPossessive(token)) continue;
    const key = token.toLowerCase();
    if (COMMON_WORDS.has(key) || RESERVED_MARKERS.has(key)) continue;
    const nextWord = /^\s+(\p{Lu}[\p{L}\p{M}'’-]*)/u.exec(firstLine.slice(end))?.[1];
    if (nextWord && !NOT_SURNAMES.has(nextWord.replace(/['’]s$/i, "").toLowerCase())) continue;
    const yours = [...new Map((byShort.get(key) ?? []).filter(isYourPerson).map((c) => [c.id, c])).values()];
    if (yours.length !== 1) continue;
    const person = yours[0]!;
    if (!out.has(person.id)) {
      out.set(person.id, { personId: person.id, displayName: person.displayName, matched: token });
    }
  }

  return [...out.values()];
}

// ── Automatic contact rows ────────────────────────────────────────────────

/** Local calendar day, "2026-12-09". The server runs pinned to the owner's zone. */
export function localDayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function autoBodyLine(title: string): string {
  return `From "${title.trim()}"`;
}

/**
 * The body of a day's automatic interaction with one more source added.
 * Unchanged when that title is already listed.
 */
export function appendAutoBody(existing: string | null, title: string): string {
  const line = autoBodyLine(title);
  const lines = (existing ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.includes(line)) return lines.join("\n");
  return [...lines, line].join("\n");
}

/** "time:abc" — the key one source record is remembered by. */
export function sourceKey(kind: "time" | "task" | "block", id: string): string {
  return `${kind}:${id}`;
}

/** The contact rows auto-link events say they wrote. */
export function autoLinkedInteractionIds(events: Array<{ meta: unknown }>): string[] {
  const ids = new Set<string>();
  for (const event of events) {
    const people = (event.meta as { people?: unknown } | null)?.people;
    if (!Array.isArray(people)) continue;
    for (const entry of people) {
      const interactionId = (entry as { interactionId?: unknown } | null)?.interactionId;
      if (typeof interactionId === "string") ids.add(interactionId);
    }
  }
  return [...ids];
}

/**
 * Person+source pairs already linked (or removed), from auto-link events.
 * With `lost`, a pair whose contact row disappeared without you removing it
 * (a day row written over, a contact re-imported) is not counted, so the
 * next pass links it again.
 */
export function linkedPairsFromEvents(
  events: Array<{ refId: string | null; meta: unknown }>,
  lost: Set<string> = new Set(),
): Set<string> {
  const pairs = new Set<string>();
  for (const event of events) {
    if (!event.refId) continue;
    const people = (event.meta as { people?: unknown } | null)?.people;
    if (!Array.isArray(people)) continue;
    for (const entry of people) {
      const personId = (entry as { personId?: unknown } | null)?.personId;
      const interactionId = (entry as { interactionId?: unknown } | null)?.interactionId;
      if (typeof interactionId === "string" && lost.has(interactionId)) continue;
      if (typeof personId === "string") pairs.add(`${personId}|${event.refId}`);
    }
  }
  return pairs;
}

/** "Ana", "Ana and Dustin", "Ana, Dustin and Troy". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// ── Old @mentions ─────────────────────────────────────────────────────────

/** "kareem" → "Kareem", "mary jane" → "Mary Jane". Keeps existing capitals. */
export function nameFromMention(raw: string): string {
  return words(raw.replace(/[[\]@]/g, " "))
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * People an @mention name points at exactly: display name, first name,
 * first + last, or an alias, ignoring case. No partial matches ("Ana" never
 * resolves to "Diana").
 */
export function exactMentionMatches<T extends NameCandidate>(name: string, people: T[]): T[] {
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return [];
  return people.filter((person) => {
    const options = [
      person.displayName,
      person.firstName ?? "",
      person.firstName && person.lastName ? `${person.firstName} ${person.lastName}` : "",
      ...(person.aliases ?? []),
    ];
    return options.some((option) => option.trim().toLowerCase().replace(/\s+/g, " ") === key);
  });
}

export type MentionGroup = { key: string; name: string; count: number; mentionIds: string[] };

/** Unresolved mentions grouped by name (any case), most mentioned first. */
export function groupMentionsByName(
  mentions: Array<{ id: string; mentionedName: string }>,
): MentionGroup[] {
  const groups = new Map<string, MentionGroup>();
  for (const mention of mentions) {
    const key = mention.mentionedName.trim().toLowerCase().replace(/\s+/g, " ");
    if (!key || RESERVED_MARKERS.has(key)) continue;
    const group = groups.get(key) ?? { key, name: nameFromMention(mention.mentionedName), count: 0, mentionIds: [] };
    group.count += 1;
    group.mentionIds.push(mention.id);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** "Kareem came up 3 times." */
export function mentionGroupLine(group: { name: string; count: number }): string {
  if (group.count === 1) return `${group.name} came up once.`;
  if (group.count === 2) return `${group.name} came up twice.`;
  return `${group.name} came up ${group.count} times.`;
}

// ── The Rolodex list ──────────────────────────────────────────────────────

/**
 * People you've been in touch with first (most recent first), then everyone
 * else by name.
 */
export function splitByHistory<T extends { displayName: string; lastInteractionAt: string | null }>(
  people: T[],
): { seen: T[]; rest: T[] } {
  const seen = people
    .filter((p) => p.lastInteractionAt)
    .sort((a, b) => b.lastInteractionAt!.localeCompare(a.lastInteractionAt!) || a.displayName.localeCompare(b.displayName));
  const rest = people
    .filter((p) => !p.lastInteractionAt)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { seen, rest };
}
