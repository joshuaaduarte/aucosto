import { PageHeader } from "@/components/ui";
import { getViewerContext } from "@/lib/viewer-context";
import { listPersons } from "@/lib/services/rolodex";
import { listGifts } from "@/lib/services/rolodex-gifts";
import { listLastContacts, loadKeepInTouch, loadLearnedRhythms } from "@/lib/services/rolodex-reminders";
import { loadCircle } from "@/lib/services/rolodex-circle";
import { giftCountsByPerson } from "@/lib/rolodex-gifts";
import { CIRCLE_TARGET, suggestCircle, suggestedCadence, type CircleCandidate } from "@/lib/rolodex-circle";
import { CirclePicker, type CircleRow } from "./circle-picker";

export const dynamic = "force-dynamic";

// The inner circle pass: tick the people who matter this season, each with
// a suggested keep-in-touch cadence. Everyone else folds away on the Rolodex
// and stops showing up in "been a while" suggestions.

const LIVES_WITH_YOU = new Set(["partner", "spouse", "wife", "husband"]);

export default async function CirclePage() {
  const context = await getViewerContext();
  if (!context) return null;
  const userId = context.effectiveUserId;
  const now = new Date();

  const [people, lastContacts, keep, learned, circle, gifts] = await Promise.all([
    listPersons(userId).catch(() => []),
    listLastContacts(userId),
    loadKeepInTouch(userId),
    loadLearnedRhythms(userId, now),
    loadCircle(userId),
    listGifts(userId).catch(() => []),
  ]);
  const giftCounts = giftCountsByPerson(gifts);

  const candidates: CircleCandidate[] = people
    .filter((p) => p.contactKind !== "organization" && p.contactKind !== "group")
    .map((p) => ({
      id: p.id,
      displayName: p.displayName,
      contactKind: p.contactKind,
      relationshipType: p.relationshipType,
      birthday: p.birthday,
      lastContactAt: lastContacts.get(p.id) ?? p.lastInteractionAt,
      rhythmDays: learned.rhythms.get(p.id)?.usualGapDays ?? null,
      cadenceDays: keep.cadences.get(p.id) ?? null,
      gifts: giftCounts.get(p.id) ?? 0,
    }));

  const ranked = suggestCircle(candidates, now);
  const suggested = new Set(ranked.map((c) => c.id));
  const rank = new Map(ranked.map((c, i) => [c.id, i]));
  const toRow = (c: CircleCandidate): CircleRow => ({
    id: c.id,
    name: c.displayName,
    kind: c.contactKind,
    hint: hintFor(c, now),
    inCircle: circle.has(c.id),
    suggested: suggested.has(c.id),
    cadenceDays: circle.has(c.id)
      ? (c.cadenceDays ?? null)
      : suggestedCadence({ ...c, livesWithYou: !!c.relationshipType && LIVES_WITH_YOU.has(c.relationshipType.toLowerCase()) }),
  });
  // Your people first, then suggestions best first, then everyone by name.
  const order = (c: CircleCandidate) => (circle.has(c.id) ? -1 : (rank.get(c.id) ?? Number.MAX_SAFE_INTEGER));
  const rows = [...candidates].sort((a, b) => order(a) - order(b)).map(toRow);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Your people"
        backHref="/app/rolodex"
        backLabel="Rolodex"
        subtitle={`Tick the people who matter this season, about ${CIRCLE_TARGET}. They come first, their names count without "with", and only they get "been a while" reminders.`}
      />
      <CirclePicker rows={rows} target={CIRCLE_TARGET} hasCircle={circle.size > 0} />
    </div>
  );
}

function hintFor(c: CircleCandidate, now: Date): string {
  const parts: string[] = [];
  if (c.lastContactAt) {
    const days = Math.max(0, Math.floor((now.getTime() - new Date(c.lastContactAt).getTime()) / 86_400_000));
    parts.push(days === 0 ? "in touch today" : days === 1 ? "in touch yesterday" : `in touch ${days}d ago`);
  }
  if (c.rhythmDays) parts.push(`usually every ${Math.round(c.rhythmDays)}d`);
  if (c.relationshipType) parts.push(c.relationshipType);
  if (c.contactKind === "pet" && c.relationshipType !== "pet") parts.push("pet");
  if (c.birthday) parts.push("birthday saved");
  return parts.join(" · ");
}
