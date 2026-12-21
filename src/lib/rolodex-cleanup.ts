// Cleaning up an imported address book: which cards are probably the same
// person, and which aren't people at all. Suggestions only; nothing changes
// until the owner approves on /app/rolodex/cleanup, and both kinds can be
// undone. Event log only, plus the history rows a merge moves:
// - "rolodex.hidden_set"    refId = personId, meta.hidden (newest wins)
// - "rolodex.people_merged" refId = mergeId, meta = MergeRecord
// - "rolodex.merge_undone"  refId = mergeId
// - "rolodex.cleanup_skipped" meta.keys = suggestions left unticked
// A merged-away or hidden card keeps its row, so the next phone import
// recognises it instead of adding it again. Pure, no DB; tested in
// tests/rolodex-cleanup.test.ts.

import { normalizeName, normalizePhone } from "@/lib/phone-sync";

export const HIDDEN_EVENT = "rolodex.hidden_set";
export const MERGED_EVENT = "rolodex.people_merged";
export const MERGE_UNDONE_EVENT = "rolodex.merge_undone";
export const CLEANUP_SKIPPED_EVENT = "rolodex.cleanup_skipped";
export const CLEANUP_EVENTS = [HIDDEN_EVENT, MERGED_EVENT, MERGE_UNDONE_EVENT, CLEANUP_SKIPPED_EVENT];

/** Fields a merge can fill in on the card that stays. */
export type MergeFields = {
  firstName: string | null;
  lastName: string | null;
  aliases: string[];
  relationshipType: string | null;
  organization: string | null;
  role: string | null;
  emails: Array<{ label: string; value: string }>;
  phones: Array<{ label: string; value: string }>;
  addresses: Array<{ label: string; value: string }>;
  socials: Array<Record<string, unknown>>;
  birthday: string | null;
  importantDates: Array<Record<string, unknown>>;
  notes: string | null;
  preferences: string | null;
  giftIdeas: string[];
  communicationNotes: string | null;
  collaborationNotes: string | null;
  sensitivities: string | null;
};

/** Everything needed to take a merge back. */
export type MergeRecord = {
  keepId: string;
  keepName: string;
  fromId: string;
  fromName: string;
  /** Ids of the rows moved from one card to the other, per table. */
  moved: Record<string, string[]>;
  /** The kept card's fields before and after, only those that changed. */
  before: Partial<MergeFields>;
  after: Partial<MergeFields>;
};

export type CleanupState = {
  /** Cards that shouldn't show anywhere: hidden or merged away. */
  hidden: Set<string>;
  /** Hidden by hand (not merged), newest first. */
  hiddenByHand: string[];
  /** Merges in effect, newest first. */
  merges: Array<{ mergeId: string; keepId: string; keepName: string; fromId: string; fromName: string }>;
  /** Suggestions left unticked before; not offered again. */
  skipped: Set<string>;
};

/** Fold the events (oldest first) into what's hidden, merged and skipped. */
export function cleanupStateFromEvents(
  events: Array<{ type: string; refId: string | null; meta: unknown }>,
): CleanupState {
  const byHand = new Set<string>();
  const merges = new Map<string, CleanupState["merges"][number]>();
  const skipped = new Set<string>();
  for (const event of events) {
    if (event.type === HIDDEN_EVENT && event.refId) {
      byHand.delete(event.refId);
      if ((event.meta as { hidden?: unknown } | null)?.hidden === true) byHand.add(event.refId);
    } else if (event.type === MERGED_EVENT && event.refId) {
      const m = event.meta as Partial<MergeRecord> | null;
      if (m?.keepId && m.fromId) {
        merges.set(event.refId, {
          mergeId: event.refId,
          keepId: m.keepId,
          keepName: m.keepName ?? "",
          fromId: m.fromId,
          fromName: m.fromName ?? "",
        });
      }
    } else if (event.type === MERGE_UNDONE_EVENT && event.refId) {
      merges.delete(event.refId);
    } else if (event.type === CLEANUP_SKIPPED_EVENT) {
      const keys = (event.meta as { keys?: unknown } | null)?.keys;
      if (Array.isArray(keys)) for (const key of keys) if (typeof key === "string") skipped.add(key);
    }
  }
  const active = [...merges.values()].reverse();
  return {
    hidden: new Set([...byHand, ...active.map((m) => m.fromId)]),
    hiddenByHand: [...byHand].reverse(),
    merges: active,
    skipped,
  };
}

// ── Suggestions ───────────────────────────────────────────────────────────

export type CleanupPerson = {
  id: string;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  relationshipType: string | null;
  organization: string | null;
  contactKind: string;
  emails: string[];
  phones: string[];
  birthday: string | null;
  lastContactAt: string | null;
  inCircle: boolean;
};

export type MergeSuggestion = {
  key: string;
  keep: CleanupPerson;
  from: CleanupPerson;
  reason: string;
  /** Ticked when the page opens. */
  sure: boolean;
};

export type HideSuggestion = { key: string; person: CleanupPerson; reason: string };

export function mergeKey(a: string, b: string): string {
  return `merge:${[a, b].sort().join("+")}`;
}
export function hideKey(id: string): string {
  return `hide:${id}`;
}

/** How much a card holds: the fuller one stays. History outweighs details. */
function weight(p: CleanupPerson): number {
  return (
    (p.lastContactAt ? 100 : 0) +
    (p.inCircle ? 50 : 0) +
    p.phones.length * 3 +
    p.emails.length * 3 +
    (p.lastName ? 2 : 0) +
    (p.birthday ? 2 : 0) +
    (p.organization ? 1 : 0) +
    (p.relationshipType ? 1 : 0)
  );
}

function shares(a: CleanupPerson, b: CleanupPerson): "phone" | "email" | null {
  const phones = new Set(a.phones.map(normalizePhone).filter((n) => n.length >= 7));
  if (b.phones.some((n) => phones.has(normalizePhone(n)))) return "phone";
  const emails = new Set(a.emails.map((e) => e.toLowerCase()));
  if (b.emails.some((e) => emails.has(e.toLowerCase()))) return "email";
  return null;
}

/**
 * Pairs that look like one person. Sure: the same name where one card has no
 * number or email of its own and no different surname, or a shared number or
 * email with names that fit together. Not sure (offered unticked): the same
 * name with different details, or a shared number under unrelated names.
 */
export function suggestMerges(people: CleanupPerson[], skipped: Set<string> = new Set()): MergeSuggestion[] {
  const out: MergeSuggestion[] = [];
  const used = new Set<string>();
  const candidates = people.filter((p) => p.contactKind === "person");
  for (let i = 0; i < candidates.length; i += 1) {
    const a = candidates[i]!;
    if (used.has(a.id)) continue;
    const nameA = normalizeName(a.displayName);
    for (let j = i + 1; j < candidates.length; j += 1) {
      const b = candidates[j]!;
      if (used.has(b.id)) continue;
      const nameB = normalizeName(b.displayName);
      const sameName = !!nameA && nameA === nameB;
      const shared = shares(a, b);
      if (!sameName && !shared) continue;
      const key = mergeKey(a.id, b.id);
      if (skipped.has(key)) continue;
      const bare = [a, b].some((p) => p.phones.length === 0 && p.emails.length === 0);
      const surnames =
        !!a.lastName && !!b.lastName && normalizeName(a.lastName) !== normalizeName(b.lastName);
      const namesFit = sameName || nameA.startsWith(nameB) || nameB.startsWith(nameA);
      const sure = shared ? namesFit : bare && !surnames;
      const [keep, from] = weight(b) > weight(a) ? [b, a] : [a, b];
      out.push({
        key,
        keep,
        from,
        sure,
        reason: shared
          ? shared === "phone"
            ? "Same phone number"
            : "Same email"
          : sure
            ? "Same name, and one card has no number or email"
            : "Same name, but the details differ",
      });
      used.add(a.id);
      used.add(b.id);
      break;
    }
  }
  return out.sort((x, y) => Number(y.sure) - Number(x.sure) || x.keep.displayName.localeCompare(y.keep.displayName));
}

const SUBJECTS = new Set([
  "english", "history", "spanish", "french", "math", "calculus", "algebra", "geometry",
  "physics", "chemistry", "biology", "science", "economics", "government",
]);
const COURSE_WORDS = new Set(["ap", "pre", "honors", "world", "us", "european", "human", "class", "i", "ii", "iii", "iv"]);
const PLACES = new Set([
  "best buy", "bmw", "wells fargo", "chase", "bank of america", "tsa", "twitter", "facebook", "instagram",
  "remind 101", "uber", "lyft", "doordash", "amazon", "costco", "target", "walmart", "at t", "verizon",
  "t mobile", "home", "work", "office", "voicemail", "dominos", "pizza hut", "apple", "google",
]);

/** Why this card's name isn't a person's, or null when it could be. */
export function notAPersonReason(displayName: string): string | null {
  const raw = displayName.trim();
  if (/^\S+@\S+\.\S+$/.test(raw)) return "An email address, no name";
  if (/^[+()\d\s.-]{7,}$/.test(raw)) return "A phone number, no name";
  const name = normalizeName(raw);
  // Emoji-only or non-Latin names normalise to nothing: could be anyone.
  if (!name) return null;
  const tokens = name.split(" ");
  if (tokens.some((t) => SUBJECTS.has(t)) && tokens.every((t) => SUBJECTS.has(t) || COURSE_WORDS.has(t) || /^\d+$/.test(t))) {
    return "A class";
  }
  if (PLACES.has(name) || (tokens[0] === "bmw" && tokens.length === 2)) return "A business or place";
  if (name === "varsity" || /^[A-Z]{2,4} (Soccer|Football|Band|Team)\b/.test(raw)) return "A team";
  return null;
}

/** True when a card is the owner's own: same surname, and one first name starts the other ("Josh", "Joshua"). */
export function isOwnCard(displayName: string, owner: { name: string | null; email: string | null }): boolean {
  const card = normalizeName(displayName).split(" ");
  if (card.length !== 2) return false;
  const names = [
    normalizeName(owner.name ?? ""),
    normalizeName((owner.email ?? "").split("@")[0]!.replace(/\d+/g, "").replace(/[._-]+/g, " ")),
  ];
  return names.some((value) => {
    const own = value.split(" ");
    if (own.length < 2) return false;
    const [first, last] = [own[0]!, own[own.length - 1]!];
    const shorter = Math.min(first.length, card[0]!.length);
    return card[1] === last && shorter >= 3 && (first.startsWith(card[0]!) || card[0]!.startsWith(first));
  });
}

/**
 * Cards to hide: your own, and names that aren't a person's. Anyone you've
 * been in touch with, given a relationship or put in your people is left out.
 */
export function suggestHides(
  people: CleanupPerson[],
  owner: { name: string | null; email: string | null },
  skipped: Set<string> = new Set(),
): HideSuggestion[] {
  const out: HideSuggestion[] = [];
  for (const person of people) {
    const key = hideKey(person.id);
    if (skipped.has(key) || person.contactKind !== "person") continue;
    if (person.lastContactAt || person.relationshipType || person.inCircle) continue;
    const reason = isOwnCard(person.displayName, owner) ? "This is you" : notAPersonReason(person.displayName);
    if (reason) out.push({ key, person, reason });
  }
  return out;
}

type ListedPerson = Omit<CleanupPerson, "emails" | "phones" | "lastContactAt" | "inCircle">;

/** Both kinds of suggestion from the people list; a card is only in one. */
export function suggestCleanup(
  listed: ListedPerson[],
  context: {
    /** Numbers and emails, from listPersonMatchKeys. */
    details: Array<{ id: string; emails: string[]; phones: string[] }>;
    lastContacts: Map<string, string>;
    circle: Set<string>;
    skipped: Set<string>;
    owner: { name: string | null; email: string | null };
  },
): { merges: MergeSuggestion[]; hides: HideSuggestion[] } {
  const details = new Map(context.details.map((d) => [d.id, d]));
  const people = listed.map((p) => ({
    ...p,
    emails: details.get(p.id)?.emails ?? [],
    phones: details.get(p.id)?.phones ?? [],
    lastContactAt: context.lastContacts.get(p.id) ?? null,
    inCircle: context.circle.has(p.id),
  }));
  const hides = suggestHides(people, context.owner, context.skipped);
  const hiding = new Set(hides.map((h) => h.person.id));
  return { hides, merges: suggestMerges(people.filter((p) => !hiding.has(p.id)), context.skipped) };
}

// ── Merging two cards ─────────────────────────────────────────────────────

// "Manager" says more than "coworker"; "other" says nothing.
const VAGUE: Record<string, number> = { other: 0, acquaintance: 1, coworker: 2, professional: 2 };
function relationshipRank(type: string | null): number {
  return type ? (VAGUE[type.toLowerCase()] ?? 3) : -1;
}

/**
 * What the kept card gains: blanks are filled, lists are joined, notes are
 * kept from both. Nothing it already says is overwritten, except a vaguer
 * relationship. Only the fields that change.
 */
export function mergedFields(keep: MergeFields, from: MergeFields): Partial<MergeFields> {
  const patch: Partial<MergeFields> = {};
  for (const field of ["firstName", "lastName", "organization", "role", "birthday"] as const) {
    if (!keep[field] && from[field]) patch[field] = from[field];
  }
  if (relationshipRank(from.relationshipType) > relationshipRank(keep.relationshipType)) {
    patch.relationshipType = from.relationshipType;
  }
  for (const field of ["notes", "preferences", "communicationNotes", "collaborationNotes", "sensitivities"] as const) {
    const [mine, theirs] = [keep[field]?.trim() ?? "", from[field]?.trim() ?? ""];
    if (theirs && !mine.includes(theirs)) patch[field] = mine ? `${mine}\n\n${theirs}` : theirs;
  }
  const join = <T>(mine: T[], theirs: T[], key: (item: T) => string): T[] | null => {
    const seen = new Set(mine.map(key));
    const extra = theirs.filter((item) => !seen.has(key(item)));
    return extra.length ? [...mine, ...extra] : null;
  };
  const json = (item: unknown) => JSON.stringify(item);
  const aliases = join(keep.aliases, from.aliases, (v) => v.toLowerCase());
  if (aliases) patch.aliases = aliases;
  const ideas = join(keep.giftIdeas, from.giftIdeas, (v) => v.toLowerCase());
  if (ideas) patch.giftIdeas = ideas;
  const phones = join(keep.phones, from.phones, (v) => normalizePhone(v.value));
  if (phones) patch.phones = phones;
  const emails = join(keep.emails, from.emails, (v) => v.value.toLowerCase());
  if (emails) patch.emails = emails;
  const addresses = join(keep.addresses, from.addresses, (v) => v.value.toLowerCase());
  if (addresses) patch.addresses = addresses;
  const socials = join(keep.socials, from.socials, json);
  if (socials) patch.socials = socials;
  const dates = join(keep.importantDates, from.importantDates, json);
  if (dates) patch.importantDates = dates;
  return patch;
}

/** On undo: put a field back only if nobody changed it since the merge. */
export function fieldsToRestore(record: Pick<MergeRecord, "before" | "after">, now: MergeFields): Partial<MergeFields> {
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(record.after)) {
    if (JSON.stringify(now[field as keyof MergeFields]) === JSON.stringify(value)) {
      out[field] = record.before[field as keyof MergeFields] ?? null;
    }
  }
  return out as Partial<MergeFields>;
}
