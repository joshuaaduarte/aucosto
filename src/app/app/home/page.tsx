import Link from "@/components/app-link";
import { householdMemberNames, listHouseholdMembers } from "@/lib/household";
import { describeEventType } from "@/lib/event-types";
import { homeDaysUntil, homeDueLabel, personShare } from "@/lib/home";
import { ShareCard, type ShareRow } from "./_components/share-card";
import { billsDueWithin, dueLabel } from "@/lib/finance-planning";
import { formatUSDFromCents } from "@/lib/money";
import { loadApartments } from "@/lib/services/apartments";
import { listTogetherIdeas } from "@/lib/services/together";
import { togetherView } from "@/lib/together";
import { Why } from "@/components/ui/why";
import { TogetherCard } from "./_components/together-card";
import { listEventsByTool } from "@/lib/services/events";
import { listBills } from "@/lib/services/finance";
import { isHomeReady, listHomeLists, listHomeTasks } from "@/lib/services/home";
import { requireViewerContext } from "@/lib/viewer-context";
import { loadAppStreak } from "../_components/app-streak-data";
import { StreakLine } from "../_components/streak-line";
import { loadGame } from "@/lib/game-data";
import { milestoneLine, sharedWeekLine } from "@/lib/game";
import type { StreakView } from "@/lib/app-streak";
import { HomeLists, type ListView } from "./_components/lists";
import { PageHeader, SectionLabel, sectionLabelClass, sectionLabelStyle } from "@/components/ui";
import { Suspense } from "react";
import { PartnerMiniJosh, PartnerMiniJoshFallback } from "./_components/partner-mini-josh";
import { ChoreBoard, type MemberOption, type TaskView } from "./_components/tasks";

export const dynamic = "force-dynamic";

function readNow(): Date {
  return new Date();
}

function toDateInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const faint = { color: "var(--text-faint)" } as const;

export default async function HomePage() {
  const context = await requireViewerContext();
  const userId = context.homeUserId;
  const now = readNow();

  if (!(await isHomeReady(userId))) {
    return (
      <Shell subtitle="Shared lists, chores and home maintenance.">
        <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
          The Home tables aren&apos;t in the database yet. Run{" "}
          <code className="font-mono text-[0.8125rem]">scripts/create-household-home.sql</code>{" "}
          (see <code className="font-mono text-[0.8125rem]">docs/household.md</code>), then reload.
        </p>
      </Shell>
    );
  }

  const shared = Boolean(context.householdId);
  const [lists, tasks, members, names, events, bills, streak, game, move, together] = await Promise.all([
    listHomeLists(userId),
    listHomeTasks(userId),
    context.householdId ? listHouseholdMembers(context.householdId) : Promise.resolve([]),
    context.householdId ? householdMemberNames(context.householdId) : Promise.resolve({} as Record<string, string>),
    shared ? listEventsByTool(userId, ["home", "finance"], { limit: 8 }).catch(() => []) : Promise.resolve([]),
    context.financeVisible ? listBills(context.financeUserId) : Promise.resolve([]),
    // The owner sees their streak on the hub; a partner lands here instead.
    context.role === "partner" ? loadAppStreak(context, now) : Promise.resolve(null),
    context.role === "partner" ? loadGame(context, now) : Promise.resolve(null),
    loadApartments(userId).catch(() => null),
    listTogetherIdeas(userId),
  ]);
  const places = move?.apartments.filter((a) => !a.current && a.status !== "passed").length ?? 0;
  const gameLines = game
    ? [
        game.milestones ? milestoneLine(game.milestones) : null,
        game.shared ? sharedWeekLine(game.shared) : null,
      ].filter((line): line is string => Boolean(line))
    : [];

  const memberOptions: MemberOption[] = members
    .filter((m) => !m.removed)
    .map((m) => ({ userId: m.userId, name: names[m.userId] ?? m.email }));
  const nameOf = (id: string | null) => (id ? (names[id] ?? null) : null);

  const taskViews: TaskView[] = tasks.map((task) => ({
    id: task.id,
    kind: task.kind,
    title: task.title,
    notes: task.notes,
    cadenceDays: task.cadenceDays,
    daysUntil: homeDaysUntil(task.nextDueAt, now),
    nextDueInput: toDateInput(task.nextDueAt),
    assigneeUserId: task.assigneeUserId,
    assigneeName: nameOf(task.assigneeUserId),
    rotate: task.rotate,
    lastDone: task.lastDoneAt
      ? `${task.lastDoneAt.toLocaleDateString([], { month: "short", day: "numeric" })}${
          shared && task.lastDoneByUserId ? ` by ${nameOf(task.lastDoneByUserId) ?? "someone"}` : ""
        }`
      : null,
  }));
  const billsSoon = billsDueWithin(bills, now, 7);

  // The owner's share: what they fully own at home, plus the date chore.
  // A partner sees it too (that's the point); only the owner gets buttons.
  const householdOwnerId =
    members.find((m) => m.role === "owner" && !m.removed)?.userId ?? context.ownerUserId;
  const share = personShare(tasks, householdOwnerId);
  const shareRow = (task: (typeof tasks)[number]): ShareRow => {
    const days = homeDaysUntil(task.nextDueAt, now);
    return { id: task.id, title: task.title, due: homeDueLabel(days), overdue: days < 0 };
  };
  const ownerName = (nameOf(householdOwnerId) ?? "Owner").split(/\s+/)[0]!;
  const showShare = context.role === "owner" || share.mine.length > 0 || share.date !== null;

  const listViews: ListView[] = lists.map((list) => ({
    id: list.id,
    name: list.name,
    emoji: list.emoji,
    items: list.items.map((item) => ({
      id: item.id,
      title: item.title,
      checked: item.checkedAt != null,
      addedBy: shared ? nameOf(item.addedByUserId) : null,
    })),
  }));

  const today = toDateInput(now);

  return (
    <Shell
      streak={streak}
      gameLines={gameLines}
      eyebrow={context.householdName}
      subtitle={
        shared
          ? `Shared with ${memberOptions.filter((m) => m.userId !== context.ownerUserId).map((m) => m.name).join(", ") || "your household"}.`
          : (
            <>
              Lists, chores and maintenance.{" "}
              <Link href="/app/settings#household" className="underline underline-offset-2">
                Invite someone
              </Link>{" "}
              to share them.
            </>
          )
      }
    >
      {/* Josh chose to share Mini Josh with his partner (2026-12-20): what he's doing, his mood, phone time. */}
      {context.role === "partner" && householdOwnerId !== context.ownerUserId ? (
        <Suspense fallback={<PartnerMiniJoshFallback />}>
          <PartnerMiniJosh ownerUserId={householdOwnerId} ownerName={ownerName} />
        </Suspense>
      ) : null}

      {showShare ? (
        <ShareCard
          heading={shared ? `${ownerName}'s share` : "Your share"}
          rows={share.mine.map(shareRow)}
          date={share.date ? shareRow(share.date) : null}
          needMore={share.needMore}
          canEdit={context.role === "owner"}
        />
      ) : null}

      <TogetherCard
        view={togetherView(together)}
        why={<Why id="something-new" label="Why something new?" list={context.role === "owner"} />}
      />

      <Section title="Lists">
        <HomeLists lists={listViews} showAttribution={shared} />
      </Section>

      <Section title="The move">
        <Link
          href="/app/home/apartments"
          className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[0.875rem] hover:bg-bg-hover"
          style={{ borderColor: "var(--border-soft)", color: "var(--text)" }}
        >
          <span className="font-medium">Apartments</span>
          <span className="text-right text-[0.75rem]" style={faint}>
            {places > 0 ? `${places} in the running` : "Compare places by real monthly cost"}
          </span>
        </Link>
      </Section>

      {billsSoon.length ? (
        <Section title="Bills this week">
          <ul className="rounded-lg border" style={{ borderColor: "var(--border-soft)" }}>
            {billsSoon.map((bill) => {
              const urgent = bill.daysUntil <= 1 && !bill.autopay;
              return (
                <li key={bill.id} className="border-t first:border-t-0" style={{ borderColor: "var(--border-faint)" }}>
                  <Link
                    href="/app/finance?tab=plan#budgets"
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-[0.875rem] hover:bg-bg-hover"
                  >
                    <span style={{ color: "var(--text)" }}>
                      {bill.name}
                      {bill.amountCents != null ? (
                        <span className="tabular" style={{ color: "var(--text-muted)" }}>
                          {" "}
                          {formatUSDFromCents(bill.amountCents)}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[0.75rem]" style={urgent ? { color: "var(--attention)" } : faint}>
                      {dueLabel(bill.daysUntil)}
                      {bill.autopay ? " · autopay" : ""}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      <Section title="Chores and upkeep">
        <ChoreBoard tasks={taskViews} members={memberOptions} viewerUserId={context.ownerUserId} today={today} />
      </Section>

      {shared && events.length ? (
        <details className="group">
          <summary className={`cursor-pointer ${sectionLabelClass}`} style={sectionLabelStyle}>
            Recent activity
          </summary>
          <ul className="mt-3 space-y-1">
            {events.map((event) => {
              const meta = (event.meta ?? {}) as { actorUserId?: string };
              const who = nameOf(meta.actorUserId ?? null) ?? "Someone";
              return (
                <li key={event.id} className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                  {who} {describeEventType(event.type)}{" "}
                  <span style={faint}>
                    {event.at.toLocaleDateString([], { month: "short", day: "numeric" })}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </Shell>
  );
}

function Shell({
  eyebrow,
  subtitle,
  streak = null,
  gameLines = [],
  children,
}: {
  /** The household's own name, when it has one (the title is always "Home"). */
  eyebrow?: string | null;
  subtitle: React.ReactNode;
  streak?: StreakView | null;
  /** Milestone + "our week" lines under the streak. */
  gameLines?: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-10">
      <div>
        <PageHeader
          title="Home"
          eyebrow={eyebrow && eyebrow.trim().toLowerCase() !== "home" ? eyebrow : undefined}
          subtitle={subtitle}
        />
        {streak ? (
          <div className="mt-2">
            <StreakLine view={streak} />
            {gameLines.map((line) => (
              <p key={line} className="mt-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                {line}
              </p>
            ))}
          </div>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <SectionLabel as="h2">{title}</SectionLabel>
      {children}
    </section>
  );
}
