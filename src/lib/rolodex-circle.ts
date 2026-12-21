// The inner circle: the dozen or so people who matter this season, picked
// once on one screen out of hundreds of imported contacts. Event log only
// ("rolodex.circle_set", refId = personId, meta.in = true|false, newest per
// person wins). Pure helpers, no DB; tested in tests/rolodex-circle.test.ts.
//
// What being in the circle does:
// - listed first on the Rolodex, everyone else folds under "Everyone else";
// - names count without a cue ("Walk Arlo"), see person-names.ts;
// - learned "been a while" nudges only come for circle people once a circle
//   exists, so the other few hundred never show up as suggestions.

import { KEEP_IN_TOUCH_CHOICES } from "@/lib/rolodex-reminders";

export const CIRCLE_EVENT = "rolodex.circle_set";

/** About the right size for people you can actually keep up with. */
export const CIRCLE_TARGET = 15;

export type CircleEvent = { refId: string | null; meta: unknown; at?: Date };

/** Who is in the circle now. Events newest first (as the event log reads). */
export function circleFromEvents(eventsNewestFirst: CircleEvent[]): Set<string> {
  const decided = new Map<string, boolean>();
  for (const event of eventsNewestFirst) {
    if (!event.refId || decided.has(event.refId)) continue;
    const value = (event.meta as { in?: unknown } | null)?.in;
    decided.set(event.refId, value === true);
  }
  return new Set([...decided].filter(([, inCircle]) => inCircle).map(([id]) => id));
}

export type CircleCandidate = {
  id: string;
  displayName: string;
  contactKind: string;
  relationshipType: string | null;
  birthday: string | null;
  lastContactAt: string | null;
  /** Learned rhythm in days, when there is one. */
  rhythmDays?: number | null;
  /** Already has a keep-in-touch cadence. */
  cadenceDays?: number | null;
  /** Gift ideas or saved gifts. */
  gifts?: number;
};

// Words in a contact's name that say "family" ("Dad", "Tia Zonia", "Ana's Mom").
const FAMILY_WORDS = new Set([
  "mom", "mother", "momma", "mama", "mum", "dad", "dada", "father", "papa", "pops",
  "tia", "tio", "tía", "tío", "aunt", "auntie", "uncle", "abuela", "abuelo", "abuelita",
  "grandma", "grandpa", "grandmother", "grandfather", "nana", "brother", "sister",
  "bro", "sis", "cousin", "primo", "prima", "suegra", "suegro", "wife", "husband",
]);

const FAMILY_TYPES = new Set(["family", "partner", "spouse"]);

/** True when the name or relationship says family. */
export function looksLikeFamily(c: Pick<CircleCandidate, "displayName" | "relationshipType">): boolean {
  if (c.relationshipType && FAMILY_TYPES.has(c.relationshipType.toLowerCase())) return true;
  const words = c.displayName.toLowerCase().replace(/['’]s\b/g, " ").split(/[^\p{L}]+/u);
  return words.some((word) => FAMILY_WORDS.has(word));
}

/**
 * A score for "probably someone who matters": recent contact counts most,
 * then family, a learned rhythm, a birthday, gifts and a friend/family
 * relationship. Orgs and groups never qualify.
 */
export function circleScore(c: CircleCandidate, now: Date): number {
  if (c.contactKind === "organization" || c.contactKind === "group") return 0;
  let score = 0;
  if (c.lastContactAt) {
    const days = (now.getTime() - new Date(c.lastContactAt).getTime()) / 86_400_000;
    score += days <= 30 ? 6 : days <= 90 ? 4 : days <= 365 ? 2 : 1;
  }
  if (looksLikeFamily(c)) score += 5;
  if (c.rhythmDays) score += 3;
  if (c.cadenceDays) score += 3;
  if (c.birthday) score += 2;
  if (c.gifts) score += 2;
  const type = c.relationshipType?.toLowerCase();
  if (type === "friend" || type === "close friend") score += 2;
  if (c.contactKind === "pet") score += 1;
  return score;
}

/** Suggested picks, best first: anyone with a score, at most `limit`. */
export function suggestCircle(people: CircleCandidate[], now: Date, limit = 40): CircleCandidate[] {
  return people
    .map((person) => ({ person, score: circleScore(person, now) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.person.displayName.localeCompare(b.person.displayName))
    .slice(0, limit)
    .map(({ person }) => person);
}

/**
 * The cadence to suggest for someone ticked into the circle: their own
 * cadence if set, else their learned rhythm rounded to a choice, else by
 * relationship (family every 2 weeks, everyone else monthly). Pets and the
 * person you live with get none (null): you see them every day.
 */
export function suggestedCadence(c: CircleCandidate & { livesWithYou?: boolean }): number | null {
  if (c.cadenceDays) return c.cadenceDays;
  if (c.contactKind === "pet" || c.livesWithYou) return null;
  if (c.rhythmDays) {
    const nearest = [...KEEP_IN_TOUCH_CHOICES].sort(
      (a, b) => Math.abs(a.days - c.rhythmDays!) - Math.abs(b.days - c.rhythmDays!),
    )[0]!;
    return nearest.days;
  }
  if (looksLikeFamily(c)) return 14;
  return 30;
}

/** Split a list into circle people (circle order kept by name) and everyone else. */
export function splitByCircle<T extends { id: string }>(people: T[], circle: Set<string>): { circle: T[]; rest: T[] } {
  return {
    circle: people.filter((p) => circle.has(p.id)),
    rest: people.filter((p) => !circle.has(p.id)),
  };
}
