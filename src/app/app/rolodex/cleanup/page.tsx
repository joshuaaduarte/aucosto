import { PageHeader } from "@/components/ui";
import { getViewerContext } from "@/lib/viewer-context";
import { listPersonMatchKeys, listPersons } from "@/lib/services/rolodex";
import { listLastContacts } from "@/lib/services/rolodex-reminders";
import { loadCircle } from "@/lib/services/rolodex-circle";
import { loadCleanupState } from "@/lib/services/rolodex-hidden";
import { suggestCleanup, type CleanupPerson } from "@/lib/rolodex-cleanup";
import { CleanupReview, type CleanupCard } from "./cleanup-review";

export const dynamic = "force-dynamic";

// Look over what the phone import brought in: cards that are probably the
// same person, and cards that aren't people. Nothing changes until the button
// is pressed, and everything done here is listed below with Undo.

export default async function CleanupPage() {
  const context = await getViewerContext();
  if (!context) return null;
  const userId = context.effectiveUserId;

  const [everyone, details, lastContacts, circle, state] = await Promise.all([
    listPersons(userId, { includeHidden: true }).catch(() => []),
    listPersonMatchKeys(userId).catch(() => []),
    listLastContacts(userId),
    loadCircle(userId),
    loadCleanupState(userId),
  ]);
  const names = new Map(everyone.map((p) => [p.id, p.displayName]));
  const visible = everyone.filter((p) => !state.hidden.has(p.id));
  const { merges, hides } = suggestCleanup(visible, {
    details,
    lastContacts,
    circle,
    skipped: state.skipped,
    owner: { name: context.displayName, email: context.ownerEmail },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clean up contacts"
        backHref="/app/rolodex"
        backLabel="Rolodex"
        subtitle="Nothing changes until you press the button, and you can undo any of it later. Your phone's own contacts are never touched."
      />
      <CleanupReview
        // Fresh ticks once something was applied or undone.
        key={[...merges.map((m) => m.key), ...hides.map((h) => h.key)].join("|")}
        merges={merges.map((m) => ({ key: m.key, keep: toCard(m.keep), from: toCard(m.from), reason: m.reason, sure: m.sure }))}
        hides={hides.map((h) => ({ key: h.key, id: h.person.id, name: h.person.displayName, reason: h.reason }))}
        people={visible.map((p) => ({ id: p.id, name: p.displayName }))}
        done={{
          merges: state.merges.map((m) => ({
            mergeId: m.mergeId,
            keepName: names.get(m.keepId) ?? m.keepName,
            fromName: m.fromName,
          })),
          hidden: state.hiddenByHand.filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id)! })),
        }}
      />
    </div>
  );
}

function toCard(p: CleanupPerson): CleanupCard {
  const parts = [p.relationshipType, p.organization, ...p.phones.slice(0, 2), ...p.emails.slice(0, 1)];
  if (p.birthday) parts.push("birthday saved");
  if (p.lastContactAt) parts.push("has history");
  const surname = p.lastName && !p.displayName.toLowerCase().includes(p.lastName.toLowerCase()) ? ` ${p.lastName}` : "";
  return { id: p.id, name: `${p.displayName}${surname}`, details: parts.filter(Boolean).join(" · ") || "name only" };
}
