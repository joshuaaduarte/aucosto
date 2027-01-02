import { Suspense } from "react";
import Link from "@/components/app-link";
import { redirect } from "next/navigation";
import { budgetHeadline, phoneLine } from "@/lib/life-budget";
import { loadBudgetWeek } from "@/lib/life-budget-data";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { classifyUsageEvent, usageAreaKey } from "@/lib/insights";
import { listExecutedAuditTimes } from "@/lib/services/assistant-audit";
import { listDoItems, listSuggestedDoItems } from "@/lib/services/do";
import { listUsageEvents } from "@/lib/services/events";
import { listTransactions } from "@/lib/services/finance";
import { listHabitEntriesBetween, listHabits } from "@/lib/services/habits";
import { listCalendarItems } from "@/lib/services/calendar";
import { listBoardProjects } from "@/lib/services/projects";
import { Why } from "@/components/ui/why";
import { listRestDays } from "@/lib/services/streaks";
import { takeOffRows } from "@/lib/take-off";
import { listSavedReviews, listShippedWeeks, listTookOff } from "@/lib/services/review";
import { listEntriesBetween } from "@/lib/services/time";
import { categoryColor, categoryLabel } from "@/lib/time-categories";
import { requireViewerContext } from "@/lib/viewer-context";
import {
  elapsedDayCount,
  findWeeklyReviewHabit,
  latestReviewFor,
  nextWeekDays,
  nextWeekLabel,
  priorityOutcomes,
  reviewProjects,
  reviewCompletedTasks,
  reviewHabits,
  reviewHeadline,
  reviewMoney,
  reviewTime,
  reviewWeekFor,
  shipOutcome,
  weekKey,
  type HabitReview,
  type MoneyReview,
  type PriorityOutcome,
  type TimeReview,
} from "@/lib/weekly-review";
import { formatCents, formatHoursMs } from "../_components/hub-format";
import { EmptyNote, SectionCard } from "../insights/_components/charts";
import { WeekLedgerCard, WeekLedgerFallback } from "../insights/_components/week-ledger-card";
import { daysEnding } from "@/lib/week-ledger";
import { localDayKey } from "@/lib/health-trends";
import { BookHour } from "../goals/_components/book-hour";
import { loadBookHour } from "../goals/_components/book-hour-data";
import { GoalRows } from "../goals/_components/goal-rows";
import { ProjectReview } from "./project-review";
import { Card, PageHeader, SectionLabel, StatGrid, StatTile, TaskCheck, TaskMeta, TaskRow } from "@/components/ui";
import { TakeOff } from "./take-off";
import { ReviewForm, type ReviewCandidate } from "./review-form";

export const dynamic = "force-dynamic";

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

function minutesLabel(minutes: number): string {
  return formatHoursMs(minutes * 60_000);
}

export default async function WeeklyReviewPage() {
  const context = await requireViewerContext();
  // Owner-only: it looks back over personal tools a partner never sees.
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);

  const userId = context.effectiveUserId;
  const now = new Date();
  const week = reviewWeekFor(now);
  const range = { from: week.start, to: week.through };
  const nextWeek = { from: week.end, to: new Date(week.end.getTime() + 7 * 86_400_000) };
  const reviewsSince = new Date(week.start);
  reviewsSince.setDate(reviewsSince.getDate() - 14);

  const [
    timeEntries,
    habits,
    habitEntries,
    allTasks,
    suggested,
    transactions,
    usageEvents,
    auditTimes,
    savedReviews,
    boardProjects,
    nextWeekItems,
    shippedWeeks,
    tookOff,
    restDays,
    { budget, book },
  ] = await Promise.all([
    listEntriesBetween(userId, range),
    listHabits(userId),
    listHabitEntriesBetween(userId, range),
    listDoItems(userId, { includeDone: true }),
    listSuggestedDoItems(userId, { limit: 8, now }),
    context.financeVisible
      ? listTransactions(context.financeUserId, { since: week.start, limit: 2000 })
      : Promise.resolve([]),
    listUsageEvents([userId], week.start, week.through),
    listExecutedAuditTimes(userId, week.start),
    listSavedReviews(userId, reviewsSince),
    listBoardProjects(userId),
    listCalendarItems(userId, nextWeek).catch(() => []),
    listShippedWeeks(userId, reviewsSince),
    listTookOff(userId, weekKey(week.end), week.start),
    listRestDays(userId, week.start),
    loadBudgetWeek(userId, week.start, now).then(async ({ week: budget }) => ({
      budget,
      book: await loadBookHour(userId, budget, now),
    })),
  ]);

  // The reviewed week's days so far, and the week before.
  const lastDay = new Date(Math.min(now.getTime(), week.end.getTime() - 1));
  const ledgerDays = daysEnding(lastDay, elapsedDayCount(week));
  const ledgerBefore = daysEnding(new Date(week.start.getTime() - 12 * 3_600_000), 7);

  const usedDays = new Set<string>();
  const agentActionTimes = auditTimes.map((time) => time.getTime());
  for (const event of usageEvents) {
    if (!usageAreaKey(event.type)) continue;
    if (classifyUsageEvent(event, { viewerUserId: userId, agentActionTimes }) !== "you") continue;
    usedDays.add(event.at.toLocaleDateString("en-CA"));
  }

  const time = reviewTime(timeEntries, week);
  const habitReview = reviewHabits(habits, habitEntries, week);
  const tasks = reviewCompletedTasks(allTasks, week);
  const money = context.financeVisible ? reviewMoney(transactions, week) : null;
  const budgetPhone = budget ? phoneLine(budget) : null;
  const headline = reviewHeadline({
    week,
    daysUsed: usedDays.size,
    time,
    habits: habitReview,
    tasks,
  });

  const projectRows = reviewProjects(
    boardProjects,
    timeEntries,
    nextWeekItems
      .filter((item) => item.sourceTool === "project" && item.sourceRefId)
      .map((item) => ({ projectId: item.sourceRefId!, startsAt: item.startsAt, endsAt: item.endsAt })),
    week,
  );

  const saved = latestReviewFor(savedReviews, "reviewedWeek", weekKey(week.start));
  const previous = latestReviewFor(savedReviews, "forWeek", weekKey(week.start));
  const outcomes = previous ? priorityOutcomes(previous, allTasks) : [];
  const lastShip = shipOutcome(previous, shippedWeeks);

  // Picks to offer: last time's unfinished ones first, then the Do List's own
  // suggestions, then everything else open (searchable in the form).
  const open = allTasks.filter((task) => task.status !== "done" && task.status !== "waiting");
  const openById = new Map(open.map((task) => [task.id, task]));
  // Next steps of the projects in Now lead, so the week leans toward them.
  const nowProjectIds = new Set(projectRows.map((row) => row.id));
  const nextStepKeys = new Set(
    projectRows.filter((row) => row.nextStep).map((row) => `${row.id}:${row.nextStep!.toLowerCase()}`),
  );
  const projectStepIds = open
    .filter(
      (task) =>
        task.projectId &&
        nowProjectIds.has(task.projectId) &&
        nextStepKeys.has(`${task.projectId}:${task.title.trim().toLowerCase()}`),
    )
    .map((task) => task.id);
  const leadIds = [
    ...projectStepIds,
    ...outcomes.filter((outcome) => !outcome.done && openById.has(outcome.id)).map((o) => o.id),
    ...suggested.map((task) => task.id),
  ];
  const ordered = [
    ...new Set([...leadIds.filter((id) => openById.has(id)), ...open.map((task) => task.id)]),
  ];
  const carriedIds = new Set(outcomes.filter((outcome) => !outcome.done).map((o) => o.id));
  const candidates: ReviewCandidate[] = ordered.map((id) => {
    const task = openById.get(id)!;
    return {
      id,
      title: task.title,
      detail: [
        projectStepIds.includes(id) ? "Next step" : carriedIds.has(id) ? "Carried over" : null,
        task.lane === "today" ? "Today" : null,
      ]
        .filter(Boolean)
        .join(" · "),
      projectName: task.projectName,
    };
  });
  // What could come off first. A week mostly off says nothing about what's stuck.
  const weekOff = daysEnding(new Date(week.end.getTime() - 12 * 3_600_000), 7).filter((day) => restDays.has(localDayKey(day))).length >= 4;
  const reviewHabitId = findWeeklyReviewHabit(habits)?.id;
  const keepIds = new Set([...projectStepIds, ...(saved?.priorities ?? []).map((pick) => pick.id)]);
  const targets = new Set(boardProjects.filter((project) => project.targetDate).map((project) => project.id));
  const offRows = takeOffRows({
    projects: weekOff ? [] : projectRows.map((row) => ({ id: row.id, name: row.name, minutes: row.minutes, dated: targets.has(row.id) })),
    habits: weekOff ? [] : habitReview.rows.filter((row) => row.id !== reviewHabitId),
    tasks: open
      .filter((task) => !keepIds.has(task.id))
      .map((task) => ({
        id: task.id,
        title: task.title,
        lane: task.effectiveLane,
        createdAt: task.createdAt,
        dated: Boolean(task.dueOn || task.startOn || task.repeat),
      })),
    now,
  });
  const suggestedCount = Math.min(ordered.length, Math.max(8, leadIds.length));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly review"
        eyebrow={`${week.label}${week.isCurrent ? " · this week so far" : ""}`}
        subtitle={<span className="block max-w-[38rem] leading-[1.5]">{headline}</span>}
      />

      <StatGrid columns={4} className="fade-in-delay-1" aria-label="The week in numbers">
        <StatTile
          label="Days used"
          value={`${usedDays.size}`}
          unit={`of ${elapsedDayCount(week)}`}
          hint="Days you logged something"
        />
        <StatTile
          label="Time tracked"
          value={time.totalMinutes > 0 ? minutesLabel(time.totalMinutes) : "None"}
          hint={time.daysTracked > 0 ? `Across ${plural(time.daysTracked, "day")}` : "No timers ran"}
        />
        <StatTile
          label="Habit check-ins"
          value={`${habitReview.done}`}
          unit={habitReview.due > 0 ? `of ${habitReview.due}` : undefined}
          hint={habitReview.focusOnly ? "Focus habits" : "Active habits"}
        />
        <StatTile
          label="Tasks finished"
          value={`${tasks.count}`}
          hint={tasks.count > 0 ? "From the Do List" : "None marked done"}
        />
      </StatGrid>

      {previous && outcomes.length > 0 ? (
        <div className="fade-in-delay-1">
          <SectionCard eyebrow="Last time you picked" title={lastTimeTitle(outcomes)}>
            <OutcomeList outcomes={outcomes} />
          </SectionCard>
        </div>
      ) : null}

      {lastShip ? (
        <Card
          padding="sm"
          className="fade-in-delay-1 text-[0.875rem]"
          style={{ color: "var(--text)" }}
          data-testid="review-last-ship"
        >
          {lastShip.shipped
            ? `You shared "${lastShip.title}". One more thing out in the world.`
            : `You planned to share "${lastShip.title}" and it didn't go out. Make this week's smaller.`}
        </Card>
      ) : null}

      {offRows.length > 0 || tookOff.length > 0 ? (
        <div className="fade-in-delay-1">
          <TakeOff rows={offRows} off={tookOff} why={<Why id="take-off" label="Why take something off?" />} />
        </div>
      ) : null}

      <div className="fade-in-delay-1">
        <ReviewForm
          nextWeekLabel={nextWeekLabel(week)}
          candidates={candidates}
          suggestedCount={suggestedCount}
          initialIds={saved?.priorities.map((pick) => pick.id).filter((id) => openById.has(id)) ?? []}
          initialNote={saved?.note ?? ""}
          initialShip={saved?.ship ?? ""}
          initialShipTo={saved?.shipTo ?? ""}
          why={<Why id="someone-expecting" label="Why tell someone?" className="mt-1" />}
          savedAt={saved ? saved.at.toISOString() : null}
        />
      </div>

      <SectionLabel as="h2" className="pt-2">
        The week in detail
      </SectionLabel>

      <Suspense fallback={<WeekLedgerFallback eyebrow="Tracked, phone and Mac" />}>
        <WeekLedgerCard userId={userId} days={ledgerDays} before={ledgerBefore} eyebrow="Tracked, phone and Mac" />
      </Suspense>
      {budget ? (
        <div className="fade-in-delay-1">
          <SectionCard
            eyebrow="Goals"
            title={budgetHeadline(budget)}
            aside={
              <Link
                href={week.isCurrent ? "/app/goals" : "/app/goals?week=last"}
                className="text-[0.75rem] underline underline-offset-2"
                style={{ color: "var(--text-muted)" }}
              >
                Change the hours
              </Link>
            }
          >
            <GoalRows view={budget} />
            {budgetPhone ? (
              <p className="mt-4 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                {budgetPhone}
              </p>
            ) : null}
            {book ? (
              <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--border-faint)" }}>
                <BookHour key={`${book.goalName}:${book.title}`} {...book} />
              </div>
            ) : null}
          </SectionCard>
        </div>
      ) : null}

      <div className="fade-in-delay-2 grid gap-6 lg:grid-cols-2">
        <SectionCard eyebrow="Time" title="What you tracked">
          <TimeBreakdown time={time} />
        </SectionCard>
        <SectionCard
          eyebrow="Habits"
          title={habitReview.focusOnly ? "Your focus habits" : "Your habits"}
        >
          <HabitRows review={habitReview} />
        </SectionCard>
        <SectionCard eyebrow="Done" title={tasks.count > 0 ? plural(tasks.count, "task") + " finished" : "Finished tasks"}>
          {tasks.count > 0 ? (
            <ul className="space-y-1.5">
              {tasks.titles.map((title, index) => (
                <TaskRow
                  key={`${title}-${index}`}
                  as="li"
                  size="sm"
                  done
                  check={<TaskCheck as="span" checked />}
                  title={<span className="whitespace-normal break-words">{title}</span>}
                />
              ))}
              {tasks.count > tasks.titles.length ? (
                <li className="pl-7 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
                  and {tasks.count - tasks.titles.length} more
                </li>
              ) : null}
            </ul>
          ) : (
            <EmptyNote>Nothing was marked done on the Do List this week.</EmptyNote>
          )}
        </SectionCard>
        {money ? (
          <SectionCard eyebrow="Money" title="What went out">
            <MoneyBreakdown money={money} />
          </SectionCard>
        ) : null}
      </div>

      <div className="fade-in-delay-2">
        <SectionCard
          eyebrow="Projects in Now"
          title={
            projectRows.length > 0
              ? `${projectRows.length} ${projectRows.length === 1 ? "project" : "projects"} this season`
              : "Nothing in Now"
          }
        >
          <ProjectReview
            rows={projectRows}
            days={nextWeekDays(week)}
            nextWeekLabel={nextWeekLabel(week)}
          />
        </SectionCard>
      </div>

      <p className="text-[0.75rem] leading-[1.6]" style={{ color: "var(--text-faint)" }}>
        {week.isCurrent
          ? "On the weekend this looks at the week now ending. From Monday it looks at the week before, so a late review still sees a whole week."
          : "Monday to Friday this looks at last week, so a late review still sees a whole week."}{" "}
        Days used counts entries you made yourself, not agents or syncs. See{" "}
        <Link href="/app/insights/usage" className="underline underline-offset-2">
          Usage
        </Link>{" "}
        for the longer view.
      </p>
    </div>
  );
}

function lastTimeTitle(outcomes: PriorityOutcome[]): string {
  const done = outcomes.filter((outcome) => outcome.done).length;
  if (done === outcomes.length) return `All ${outcomes.length} done`;
  return `${done} of ${outcomes.length} done`;
}

function OutcomeList({ outcomes }: { outcomes: PriorityOutcome[] }) {
  return (
    <ul className="space-y-1.5">
      {outcomes.map((outcome) => (
        <TaskRow
          key={outcome.id}
          as="li"
          size="sm"
          done={outcome.done}
          check={<TaskCheck as="span" checked={outcome.done} />}
          title={
            <span className="whitespace-normal break-words">
              {outcome.title}
              <span className="sr-only">{outcome.done ? " (done)" : " (not done)"}</span>
            </span>
          }
          meta={
            outcome.missing ? (
              <TaskMeta>deleted</TaskMeta>
            ) : !outcome.done ? (
              <TaskMeta>still open</TaskMeta>
            ) : null
          }
        />
      ))}
    </ul>
  );
}

/** Share bars: one row per category, its own colour, value in text ink. */
function ShareRows({
  rows,
  total,
  format,
  colorOf,
  labelOf,
}: {
  rows: Array<{ name: string; amount: number }>;
  total: number;
  format: (amount: number) => string;
  colorOf: (name: string) => string;
  labelOf: (name: string) => string;
}) {
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => {
        const share = total > 0 ? row.amount / total : 0;
        return (
          <li key={row.name}>
            <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
              <span className="min-w-0 truncate" style={{ color: "var(--text)" }}>
                {labelOf(row.name)}
              </span>
              <span className="shrink-0 tabular-nums" style={{ color: "var(--text-muted)" }}>
                {format(row.amount)}
                <span className="ml-1.5" style={{ color: "var(--text-faint)" }}>
                  {Math.round(share * 100)}%
                </span>
              </span>
            </div>
            <div
              className="mt-1 h-[6px] overflow-hidden rounded-full"
              style={{ background: "var(--bg-tint-strong)" }}
            >
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(2, share * 100)}%`, background: colorOf(row.name) }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const NEUTRAL_BAR = "var(--text-muted)";

function TimeBreakdown({ time }: { time: TimeReview }) {
  if (time.totalMinutes === 0) {
    return (
      <EmptyNote>
        No time was tracked. Even one timer a day makes next week&apos;s review worth reading.
      </EmptyNote>
    );
  }
  return (
    <ShareRows
      rows={time.byCategory}
      total={time.totalMinutes}
      format={minutesLabel}
      colorOf={(name) =>
        name === "Other" || name === "Uncategorized" ? NEUTRAL_BAR : categoryColor(name)
      }
      labelOf={(name) =>
        name === "Other" || name === "Uncategorized" ? name : categoryLabel(name)
      }
    />
  );
}

function MoneyBreakdown({ money }: { money: MoneyReview }) {
  if (money.entryCount === 0) {
    return <EmptyNote>No spending was logged this week.</EmptyNote>;
  }
  return (
    <div>
      <p className="mb-3 flex items-baseline gap-2" style={{ color: "var(--text)" }}>
        <span className="text-[1.5rem] font-bold tracking-tight tabular-nums">
          {formatCents(money.spentCents)}
        </span>
        <span className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          across {plural(money.entryCount, "purchase")}
        </span>
      </p>
      <ShareRows
        rows={money.byCategory}
        total={money.spentCents}
        format={formatCents}
        colorOf={(name) => (name === "Other" ? NEUTRAL_BAR : categoryColor(name))}
        labelOf={(name) => name}
      />
    </div>
  );
}

function HabitRows({ review }: { review: HabitReview }) {
  if (review.rows.length === 0) {
    return (
      <EmptyNote>
        No active habits yet.{" "}
        <Link href="/app/habits" className="underline underline-offset-2">
          Add one
        </Link>{" "}
        to see it here next week.
      </EmptyNote>
    );
  }
  // Habits with nothing logged share one line instead of an empty bar each.
  const logged = review.rows.filter((row) => row.done > 0);
  const empty = review.rows.filter((row) => row.done === 0);
  return (
    <ul className="space-y-2.5">
      {logged.map((row) => {
        const share = row.due > 0 ? row.done / row.due : 0;
        return (
          <li key={row.id}>
            <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
              <span className="min-w-0 truncate" style={{ color: "var(--text)" }}>
                {row.title}
              </span>
              <span className="shrink-0 tabular-nums" style={{ color: "var(--text-muted)" }}>
                {row.due > 0 ? `${row.done} of ${row.due}` : "Not due"}
              </span>
            </div>
            <div
              className="mt-1 h-[6px] overflow-hidden rounded-full"
              style={{ background: "var(--bg-tint-strong)" }}
            >
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(4, share * 100)}%`, background: "var(--text)", opacity: 0.7 }}
              />
            </div>
          </li>
        );
      })}
      {empty.length > 0 ? (
        <li className="text-[0.8125rem] leading-[1.5]" style={{ color: "var(--text-muted)" }}>
          Nothing logged: {empty.map((row) => row.title).join(", ")}
        </li>
      ) : null}
    </ul>
  );
}
