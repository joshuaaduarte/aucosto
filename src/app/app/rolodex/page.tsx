import Link from "next/link";
import { getViewerContext, resolveActiveUserId } from "@/lib/viewer-context";
import { PhoneContactsOffer } from "./phone-contacts-offer";
import {
  listPersonMatchKeys,
  listPersons,
  listUnresolvedMentions,
  listAllPendingFollowUps,
} from "@/lib/services/rolodex";
import { UnresolvedMentionsBanner } from "./unresolved-mentions";
import { daysUntilBirthday } from "@/lib/rolodex-reminders";
import { splitByHistory } from "@/lib/person-names";
import { listLastContacts } from "@/lib/services/rolodex-reminders";
<<<<<<< HEAD
import { loadCleanupState } from "@/lib/services/rolodex-hidden";
import { suggestCleanup } from "@/lib/rolodex-cleanup";
=======
>>>>>>> 562a7c2e7bf3ac2ee11944fdd1927ce401169e5f
import { loadCircle } from "@/lib/services/rolodex-circle";
import { AddButton, EmptyState, PageHeader, PersonAvatar, Segmented, SectionLabel } from "@/components/ui";

export const dynamic = "force-dynamic";

const KIND_FILTERS = [
  { value: "", label: "All" },
  { value: "person", label: "People" },
  { value: "pet", label: "Pets" },
  { value: "organization", label: "Orgs" },
  { value: "group", label: "Groups" },
];

const RELATIONSHIP_FILTERS = [
  { value: "family", label: "Family" },
  { value: "friend", label: "Friends" },
  { value: "coworker", label: "Coworkers" },
  { value: "vendor", label: "Vendors" },
  { value: "acquaintance", label: "Acquaintances" },
  { value: "pet", label: "Pet" },
  { value: "organization", label: "Organization" },
];

function upcomingBirthdayLabel(birthday: string | null): string | null {
  // The stored birthday's UTC day is the birthday (daysUntilBirthday reads it
  // that way); local month/day read it a day early on the LA-pinned server.
  const diffDays = daysUntilBirthday(birthday, new Date());
  if (diffDays === null || diffDays > 30) return null;
  return diffDays === 0 ? "Birthday today!" : `Birthday in ${diffDays}d`;
}

function lastContactLabel(isoDate: string | null): string | null {
  if (!isoDate) return null;
  const then = new Date(isoDate);
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - then.getTime()) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`;
  return `${Math.floor(diffDays / 365)}y ago`;
}

export default async function RolodexPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; kind?: string }>;
}) {
  try {
  } catch {
    // degrade gracefully — tables may not exist yet
  }

  const { q, type, kind } = await searchParams;
  const userId = await resolveActiveUserId();

<<<<<<< HEAD
  const [listed, unresolvedMentions, pendingFollowUps, circle, lastContacts, cleanup, viewer, details] = await Promise.all([
=======
  const [listed, unresolvedMentions, pendingFollowUps, circle, lastContacts] = await Promise.all([
>>>>>>> 562a7c2e7bf3ac2ee11944fdd1927ce401169e5f
    listPersons(userId, { search: q, relationshipType: type || undefined, contactKind: kind || undefined }).catch(() => []),
    listUnresolvedMentions(userId).catch(() => []),
    listAllPendingFollowUps(userId).catch(() => []),
    loadCircle(userId),
    listLastContacts(userId),
<<<<<<< HEAD
    loadCleanupState(userId),
    getViewerContext(),
    listPersonMatchKeys(userId).catch(() => []),
=======
>>>>>>> 562a7c2e7bf3ac2ee11944fdd1927ce401169e5f
  ]);
  // Time entries and @mentions count as contact too, not just logged interactions.
  const persons = listed.map((p) => ({ ...p, lastInteractionAt: lastContacts.get(p.id) ?? p.lastInteractionAt }));

  // Fetch the full (unfiltered) person list for:
  // 1. The unresolved-mentions "link to existing" picker
  // 2. The attention panel's follow-up and birthday lookups (which span all people)
  const needsFullList =
    unresolvedMentions.length > 0 ||
    pendingFollowUps.length > 0 ||
    (q || type || kind); // filtered view — attention panel needs all names
  const allPersons = needsFullList ? await listPersons(userId).catch(() => []) : persons;

  const now = new Date();
  const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const followUpStatus = new Map<string, "overdue" | "soon" | "pending">();
  for (const fu of pendingFollowUps) {
    let status: "overdue" | "soon" | "pending";
    if (!fu.followUpDate) {
      status = "pending";
    } else {
      const d = new Date(fu.followUpDate);
      if (d < now) status = "overdue";
      else if (d <= sevenDaysLater) status = "soon";
      else status = "pending";
    }
    const existing = followUpStatus.get(fu.personId);
    if (!existing || status === "overdue" || (status === "soon" && existing === "pending")) {
      followUpStatus.set(fu.personId, status);
    }
  }

  // Upcoming birthdays within 30 days (for attention panel — uses full list)
  const upcomingBirthdays = allPersons
    .filter((p) => upcomingBirthdayLabel(p.birthday) !== null)
    .sort((a, b) => (daysUntilBirthday(a.birthday, now) ?? 999) - (daysUntilBirthday(b.birthday, now) ?? 999))
    .map((p) => ({ id: p.id, name: p.displayName, label: upcomingBirthdayLabel(p.birthday)! }))
    .slice(0, 5);

  // Overdue/soon follow-ups (for attention panel — uses full list to resolve names)
  // followUpStatus was built from pendingFollowUps which spans all persons.
  const urgentFollowUpPersonIds = [...followUpStatus.entries()]
    .filter(([, status]) => status === "overdue" || status === "soon")
    .map(([personId]) => personId);
  const urgentFollowUps = urgentFollowUpPersonIds
    .map((id) => {
      const person = allPersons.find((p) => p.id === id);
      if (!person || person.contactKind === "pet" || person.contactKind === "organization" || person.contactKind === "group") return null;
      return { id: person.id, name: person.displayName, status: followUpStatus.get(id)! };
    })
    .filter(Boolean) as Array<{ id: string; name: string; status: "overdue" | "soon" | "pending" }>;

  const hasAttentionItems =
    unresolvedMentions.length > 0 ||
    urgentFollowUps.length > 0 ||
    upcomingBirthdays.length > 0;

  // People you've been in touch with first, most recent first; everyone else
  // folded away by name. A search or filter shows every match, still in that order.
  const filtered = Boolean(q || type || kind);
  const { seen: seenAll, rest: restAll } = splitByHistory(persons);
  // With an inner circle, it leads and everyone else (contacted or not) folds.
<<<<<<< HEAD
  // Duplicates and entries that aren't people, offered on the clean-up screen.
  const suggested =
    filtered || !viewer
      ? { merges: [], hides: [] }
      : suggestCleanup(persons, {
          details,
          lastContacts,
          circle,
          skipped: cleanup.skipped,
          owner: { name: viewer.displayName, email: viewer.ownerEmail },
        });
  const toMerge = suggested.merges.length;
  const toHide = suggested.hides.length;
=======
>>>>>>> 562a7c2e7bf3ac2ee11944fdd1927ce401169e5f
  const useCircle = circle.size > 0 && !filtered;
  const yourPeople = useCircle ? seenAll.concat(restAll).filter((p) => circle.has(p.id)) : [];
  const seen = useCircle ? [] : seenAll;
  const rest = useCircle ? seenAll.concat(restAll).filter((p) => !circle.has(p.id)) : restAll;
  const renderPerson = (person: (typeof persons)[number]) => {
                const birthdayLabel = upcomingBirthdayLabel(person.birthday);
                const fuStatus = followUpStatus.get(person.id);
                const contactAgo = lastContactLabel(person.lastInteractionAt);
                return (
                  <Link
                    key={person.id}
                    href={`/app/rolodex/${person.id}`}
                    className="block rounded-lg px-4 py-3 transition-colors hover:bg-bg-hover"
                    style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}
                  >
                    <div className="flex items-center gap-3">
                      <PersonAvatar name={person.displayName} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-[0.9375rem] font-semibold" style={{ color: "var(--text)" }}>
                          <span className="truncate">{person.displayName}</span>
                          {person.contactKind === "pet" && (
                            <span className="shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] font-medium" style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)", color: "var(--text-muted)" }}>
                              🐾 Pet
                            </span>
                          )}
                          {person.contactKind === "organization" && (
                            <span className="shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] font-medium" style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)", color: "var(--text-muted)" }}>
                              🏢 Org
                            </span>
                          )}
                          {person.contactKind === "group" && (
                            <span className="shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] font-medium" style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)", color: "var(--text-muted)" }}>
                              👥 Group
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[0.75rem] sm:text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                          {[person.relationshipType, person.organization].filter(Boolean).join(" · ") || " "}
                          {contactAgo ? (
                            <span style={{ color: "var(--text-faint)" }}> · {contactAgo}</span>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                        {fuStatus && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[0.625rem] font-medium sm:text-[0.75rem]"
                            style={{
                              background: "rgba(245, 158, 11, 0.15)",
                              color: fuStatus === "overdue" ? "#b45309" : "#d97706",
                            }}
                          >
                            {fuStatus === "overdue"
                              ? "Overdue"
                              : fuStatus === "soon"
                              ? "Follow-up soon"
                              : "Follow-up"}
                          </span>
                        )}
                        {birthdayLabel && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[0.625rem] font-medium sm:text-[0.75rem]"
                            style={{ background: "var(--accent-tint)", color: "var(--accent-strong)" }}
                          >
                            🎂 {birthdayLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                );
  };

  return (
    <div className="space-y-6">
      {/* Mobile-only: unresolved mentions banner above everything */}
      {unresolvedMentions.length > 0 && (
        <div className="lg:hidden">
          <UnresolvedMentionsBanner mentions={unresolvedMentions} persons={allPersons} />
        </div>
      )}

      <PageHeader
        title="Rolodex"
        actions={
          <>
            <Link href="/app/rolodex/gifts" className="btn-ghost">
              🎁 Gifts
            </Link>
            <AddButton href="/app/rolodex/new" label="New person" />
          </>
        }
      />

      <PhoneContactsOffer />

      {circle.size === 0 && persons.length > 20 && !filtered ? (
        <Link
          href="/app/rolodex/circle"
          className="flex items-center gap-3 rounded-xl px-4 py-3 transition-colors hover:bg-bg-hover"
          style={{ background: "var(--accent-tint)", border: "1px solid var(--border-faint)" }}
        >
          <span className="text-[1.25rem]" aria-hidden>⭐</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
              Pick your people
            </span>
            <span className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              {persons.length} contacts, and a few who matter. Tick about 15; they come first and get keep-in-touch reminders.
            </span>
          </span>
          <span aria-hidden style={{ color: "var(--text-faint)" }}>›</span>
        </Link>
      ) : null}

<<<<<<< HEAD
      {toMerge + toHide > 0 ? (
        <Link
          href="/app/rolodex/cleanup"
          className="flex items-center gap-3 rounded-xl px-4 py-3 transition-colors hover:bg-bg-hover"
          style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}
        >
          <span className="text-[1.25rem]" aria-hidden>🧹</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
              Clean up your contacts
            </span>
            <span className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              {[
                toMerge ? `${toMerge} possible duplicate${toMerge === 1 ? "" : "s"}` : "",
                toHide ? `${toHide} to hide` : "",
              ].filter(Boolean).join(" and ")}
              . You check them first, and everything can be undone.
            </span>
          </span>
          <span aria-hidden style={{ color: "var(--text-faint)" }}>›</span>
        </Link>
      ) : null}

=======
>>>>>>> 562a7c2e7bf3ac2ee11944fdd1927ce401169e5f
      {/* Mobile-only compact attention strip: follow-ups due + birthdays.
          The full panel below is desktop-only, and Josh lives on the phone —
          without this, due follow-ups and birthdays were invisible unless the
          person happened to be in the visible list. */}
      {(urgentFollowUps.length > 0 || upcomingBirthdays.length > 0) && (
        <div
          className="lg:hidden rounded-xl p-3 space-y-1.5"
          style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}
        >
          <SectionLabel>
            Needs attention
          </SectionLabel>
          {urgentFollowUps.slice(0, 3).map((fu) => (
            <Link
              key={`fu-${fu.id}`}
              href={`/app/rolodex/${fu.id}`}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-bg-hover"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: fu.status === "overdue" ? "#b45309" : "#d97706" }}
                aria-hidden
              />
              <span className="truncate text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                {fu.name}
              </span>
              <span
                className="ml-auto shrink-0 text-[0.6875rem] font-medium"
                style={{ color: fu.status === "overdue" ? "#b45309" : "#d97706" }}
              >
                {fu.status === "overdue" ? "Follow-up overdue" : "Follow-up soon"}
              </span>
            </Link>
          ))}
          {upcomingBirthdays.slice(0, 3).map((b) => (
            <Link
              key={`bd-${b.id}`}
              href={`/app/rolodex/${b.id}`}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-bg-hover"
            >
              <span className="shrink-0 text-[0.875rem]" aria-hidden>🎂</span>
              <span className="truncate text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                {b.name}
              </span>
              <span className="ml-auto shrink-0 text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
                {b.label.replace("Birthday ", "")}
              </span>
            </Link>
          ))}
        </div>
      )}

      {/* Desktop two-column layout: contact list left, attention panel right */}
      <div className="lg:grid lg:grid-cols-[1fr_280px] lg:gap-8">
        {/* Left column: search + filter + list */}
        <div className="space-y-4">
          {/* Search + filter */}
          <div className="fade-in-delay-1 space-y-3">
            <form method="GET" className="flex gap-2">
              <input
                name="q"
                type="search"
                defaultValue={q}
                placeholder="Search by name, org…"
                className="field flex-1 text-[0.875rem]"
              />
              <input type="hidden" name="type" value={type ?? ""} />
              <input type="hidden" name="kind" value={kind ?? ""} />
              <button type="submit" className="btn-ghost px-3 py-1.5 text-[0.875rem] font-medium" style={{ color: "var(--text-muted)" }}>
                Search
              </button>
            </form>

            <Segmented
              aria-label="Filter contacts"
              value={type ? `type:${type}` : `kind:${kind ?? ""}`}
              options={[
                ...KIND_FILTERS.map((filter) => ({
                  value: `kind:${filter.value}`,
                  label: filter.label,
                  href: `/app/rolodex?${filter.value ? `kind=${filter.value}` : ""}${q ? `&q=${q}` : ""}`,
                })),
                ...RELATIONSHIP_FILTERS.map((filter) => ({
                  value: `type:${filter.value}`,
                  label: filter.label,
                  href: `/app/rolodex?type=${filter.value}${q ? `&q=${q}` : ""}`,
                })),
              ]}
            />
          </div>

          {/* Person list */}
          <div className="fade-in-delay-3 space-y-2">
            {persons.length === 0 ? (
              <EmptyState
                title={q || type || kind ? "No contacts match your filter." : "Your Rolodex is empty. Add someone to get started."}
                action={
                  !q && !type && !kind ? (
                    <Link
                      href="/app/rolodex/new"
                      className="text-[0.875rem] font-medium"
                      style={{ color: "var(--accent)" }}
                    >
                      Add your first contact →
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <>
                {useCircle ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <SectionLabel>Your people</SectionLabel>
                      <Link href="/app/rolodex/circle" className="text-[0.8125rem] font-medium" style={{ color: "var(--accent)" }}>
                        Edit
                      </Link>
                    </div>
                    {yourPeople.map(renderPerson)}
                  </div>
                ) : null}
                {seen.map(renderPerson)}
                {rest.length > 0 && (filtered || (seen.length === 0 && !useCircle)) ? rest.map(renderPerson) : null}
                {rest.length > 0 && !filtered && (seen.length > 0 || useCircle) ? (
                  <details className="group space-y-2">
                    <summary
                      className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-3 text-[0.875rem] font-medium [@media(pointer:coarse)]:min-h-[2.75rem]"
                      style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)", color: "var(--text-muted)" }}
                    >
                      <span aria-hidden className="transition-transform group-open:rotate-90">›</span>
                      Everyone else ({rest.length})
                    </summary>
                    <div className="space-y-2 pt-2">{rest.map(renderPerson)}</div>
                  </details>
                ) : null}
              </>
            )}
          </div>
        </div>

        {/* Right column: attention panel (desktop only, only if there's something to show) */}
        {hasAttentionItems && (
          <aside className="hidden lg:block space-y-5">
            <SectionLabel>
              Needs attention
            </SectionLabel>

            {/* Unresolved mentions */}
            {unresolvedMentions.length > 0 && (
              <div
                className="rounded-xl p-4 space-y-3"
                style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}
              >
                <p className="text-[0.75rem] font-semibold" style={{ color: "var(--text-muted)" }}>
                  {unresolvedMentions.length} unresolved mention{unresolvedMentions.length !== 1 ? "s" : ""}
                </p>
                <div className="space-y-1.5">
                  {unresolvedMentions.slice(0, 4).map((mention) => (
                    <div key={mention.id} className="flex items-start gap-2">
                      <span className="mt-0.5 shrink-0 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>@</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                          {mention.mentionedName}
                        </p>
                        <p className="truncate text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                          {mention.sourceTool}
                        </p>
                      </div>
                    </div>
                  ))}
                  {unresolvedMentions.length > 4 && (
                    <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                      +{unresolvedMentions.length - 4} more
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Urgent follow-ups */}
            {urgentFollowUps.length > 0 && (
              <div
                className="rounded-xl p-4 space-y-3"
                style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}
              >
                <p className="text-[0.75rem] font-semibold" style={{ color: "var(--text-muted)" }}>
                  Follow-ups due
                </p>
                <div className="space-y-1.5">
                  {urgentFollowUps.slice(0, 5).map((fu) => (
                    <Link
                      key={fu.id}
                      href={`/app/rolodex/${fu.id}`}
                      className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-bg-hover"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: fu.status === "overdue" ? "#b45309" : "#d97706" }}
                        aria-hidden
                      />
                      <span className="truncate text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                        {fu.name}
                      </span>
                      <span
                        className="ml-auto shrink-0 text-[0.6875rem] font-medium"
                        style={{ color: fu.status === "overdue" ? "#b45309" : "#d97706" }}
                      >
                        {fu.status === "overdue" ? "Overdue" : "Soon"}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Upcoming birthdays */}
            {upcomingBirthdays.length > 0 && (
              <div
                className="rounded-xl p-4 space-y-3"
                style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}
              >
                <p className="text-[0.75rem] font-semibold" style={{ color: "var(--text-muted)" }}>
                  Upcoming birthdays
                </p>
                <div className="space-y-1.5">
                  {upcomingBirthdays.map((b) => (
                    <Link
                      key={b.id}
                      href={`/app/rolodex/${b.id}`}
                      className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-bg-hover"
                    >
                      <span className="shrink-0 text-[0.875rem]" aria-hidden>🎂</span>
                      <span className="truncate text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                        {b.name}
                      </span>
                      <span className="ml-auto shrink-0 text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
                        {b.label.replace("Birthday ", "")}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Mobile: unresolved mentions (shown at bottom if present — banner is at top) */}
    </div>
  );
}
