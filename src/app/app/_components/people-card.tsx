import Link from "@/components/app-link";
import {
  cadenceLabel,
  daysAwayLabel,
  lastContactLabel,
  learnedNudgeText,
  type PeopleReminder,
} from "@/lib/rolodex-reminders";
import { joinNames } from "@/lib/person-names";
import type { PeopleCardExtras } from "@/lib/services/rolodex-autolink";
import { LearnedNudgeRow, MentionNameRow } from "./people-card-controls";

// People on Today: birthdays this week, follow-ups due and anyone it's been
// too long with (keep-in-touch, set by hand or learned from history), a name
// that keeps coming up in @mentions, and one quiet line about who was logged
// automatically today. Renders nothing when there's nothing.

export function peopleReminderLine(item: PeopleReminder): { emoji: string; text: string; detail: string; href: string } {
  if (item.kind === "birthday") {
    return {
      emoji: "🎂",
      text: `${item.name}'s birthday ${daysAwayLabel(item.daysUntil)}`,
      detail:
        item.giftCount > 0
          ? `${item.giftCount} gift${item.giftCount === 1 ? "" : "s"} on a list`
          : item.daysUntil <= 1
            ? "Send a note"
            : "Plan a gift",
      href: item.giftCount > 0 || item.daysUntil <= 1 ? `/app/rolodex/${item.personId}` : `/app/rolodex/gifts?person=${item.personId}`,
    };
  }
  if (item.kind === "follow-up") {
    return {
      emoji: "↩︎",
      text: `Follow up with ${item.name}`,
      detail: item.overdueDays > 0 ? `${item.title} · ${item.overdueDays}d late` : item.title,
      href: `/app/rolodex/${item.personId}`,
    };
  }
  return {
    emoji: "👋",
    text: `Check in with ${item.name}`,
    detail: `${cadenceLabel(item.cadenceDays).toLowerCase()} · ${lastContactLabel(item.daysSince)}`,
    href: `/app/rolodex/${item.personId}`,
  };
}

export function PeopleCard({
  reminders,
  extras = { topMention: null, todayNames: [] },
}: {
  reminders: PeopleReminder[];
  extras?: PeopleCardExtras;
}) {
  const { topMention, todayNames } = extras;
  if (reminders.length === 0 && !topMention && todayNames.length === 0) return null;
  return (
    <section
      aria-label="People"
      className="fade-in rounded-lg border px-4 py-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
          People
        </p>
        <Link href="/app/rolodex" className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          Rolodex →
        </Link>
      </div>
      <ul className="mt-1.5 space-y-0.5">
        {reminders.slice(0, 6).map((item) => {
          if (item.kind === "keep-in-touch" && item.learned) {
            return (
              <LearnedNudgeRow
                key={`learned-${item.personId}`}
                personId={item.personId}
                text={learnedNudgeText(item.name, item.cadenceDays, item.daysSince)}
              />
            );
          }
          const view = peopleReminderLine(item);
          return (
            <li key={`${item.kind}-${item.personId}`}>
              <Link
                href={view.href}
                className="-mx-2 flex items-baseline gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-bg-hover"
              >
                <span aria-hidden className="w-4 shrink-0 text-center text-[0.875rem]">
                  {view.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="text-[0.9rem]" style={{ color: "var(--text)" }}>
                    {view.text}
                  </span>
                  <span className="block truncate text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {view.detail}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
        {topMention ? <MentionNameRow name={topMention.name} count={topMention.count} /> : null}
      </ul>
      {todayNames.length > 0 ? (
        <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          Logged contact with {joinNames(todayNames.slice(0, 4))}
          {todayNames.length > 4 ? ` and ${todayNames.length - 4} more` : ""} today.
        </p>
      ) : null}
    </section>
  );
}
