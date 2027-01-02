import { Suspense } from "react";
import Link from "@/components/app-link";
import {
  RANGE_OPTIONS,
  type RangeKey,
  buildDayFacts,
  deriveAllPatterns,
  deriveEstimationAccuracy,
  deriveHabitConsistency,
  derivePlanVsActual,
  deriveRhythmConsistency,
  deriveSpendTrends,
  deriveTimeAllocation,
  deriveWellbeingTrends,
  isRangeKey,
  rangeStart,
} from "@/lib/insights";
import { formatHM } from "@/lib/time";
import { listCalendarItems } from "@/lib/services/calendar";
import { listDoItems } from "@/lib/services/do";
import { listTransactions } from "@/lib/services/finance";
import { listHabitEntriesBetween, listHabits } from "@/lib/services/habits";
import { listReflections } from "@/lib/services/reflect";
import { listRecentRhythms } from "@/lib/services/rhythms";
import { listEntriesBetween } from "@/lib/services/time";
import { listRecentInsights } from "@/lib/services/captured-insights";
import { listTrials } from "@/lib/services/trials";
import { OWN_LINE_MAX, OWN_LINE_TOOL } from "@/lib/own-lines";
import { TRIAL_DAYS, openTrial, trialProgress } from "@/lib/trials";
import { OwnLinesCard } from "./_components/own-lines-card";
import { Why } from "@/components/ui/why";
import { requireViewerContext } from "@/lib/viewer-context";
import {
  EmptyNote,
  MiniBars,
  SectionCard,
  SimpleColumns,
  StackedColumns,
} from "./_components/charts";
import { WeekLedgerCard, WeekLedgerFallback } from "./_components/week-ledger-card";
import { WellbeingChart } from "./_components/wellbeing-chart";
import { daysEnding } from "@/lib/week-ledger";
import { PageHeader, Segmented, SectionLabel } from "@/components/ui";

export const dynamic = "force-dynamic";

const ALL_TIME_DAYS = 3 * 365;

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const context = await requireViewerContext();
  const userId = context.effectiveUserId;
  const params = await searchParams;
  const range: RangeKey = isRangeKey(params.range) ? params.range : "30d";

  const now = new Date();
  const from =
    rangeStart(range, now) ??
    (() => {
      const start = new Date(now);
      start.setDate(start.getDate() - ALL_TIME_DAYS);
      start.setHours(0, 0, 0, 0);
      return start;
    })();
  const to = new Date(now);
  to.setHours(23, 59, 59, 999);
  const sinceKey = from.toLocaleDateString("en-CA");

  const [
    entries,
    reflections,
    habits,
    habitEntries,
    tasks,
    calendarItems,
    transactions,
    rhythmSessions,
    trials,
    ownLines,
  ] = await Promise.all([
    listEntriesBetween(userId, { from, to }),
    listReflections(userId, { sinceKey, limit: 1100 }),
    listHabits(userId),
    listHabitEntriesBetween(userId, { from, to }),
    listDoItems(userId, { includeDone: true }),
    listCalendarItems(userId, { from, to }),
    context.financeVisible
      ? listTransactions(context.financeUserId, { since: from, limit: 5000 })
      : Promise.resolve([]),
    listRecentRhythms(userId, { sinceKey, limit: 2000 }),
    listTrials(userId),
    listRecentInsights(userId, { limit: 300 }),
  ]);

  const trial = openTrial(trials);
  const trialState = trial ? trialProgress(trial, now.toLocaleDateString("en-CA")) : null;

  const allocation = deriveTimeAllocation(entries, { from, to, now });
  const wellbeing = deriveWellbeingTrends(reflections, { from, to });
  const habitLites = habits.map((habit) => ({
    id: habit.id,
    title: habit.title,
    completionRate30d: habit.completionRate30d,
    currentStreak: habit.currentStreak,
    longestStreak: habit.longestStreak,
  }));
  const estimation = deriveEstimationAccuracy(
    tasks.map((task) => ({
      completedAt: task.completedAt,
      estimatedMinutes: task.estimatedMinutes,
      actualMinutes: task.effectiveActualMinutes,
      bucket: task.bucket,
    })),
    { from, to },
  );
  const plan = derivePlanVsActual(calendarItems, entries, { from, to, now });
  const spend = deriveSpendTrends(transactions);
  const dayFacts = buildDayFacts({ entries, reflections, from, to, now });
  const patterns = deriveAllPatterns(dayFacts);
  const habitWeekly = deriveHabitConsistency(habitLites, habitEntries, {
    from,
    to,
  });
  const rhythmConsistency = deriveRhythmConsistency(
    rhythmSessions.map((session) => ({
      type: session.type,
      startedAt: session.startedAt,
    })),
    { from, to },
  );

  const renderHabit = (habit: (typeof habitWeekly.perHabit)[number]) => (
    <div
      key={habit.id}
      className="rounded-md border px-3 py-2.5"
      style={{ borderColor: "var(--border-faint)" }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p
          className="truncate text-[0.85rem] font-medium"
          style={{ color: "var(--text)" }}
        >
          {habit.title}
        </p>
        <p className="tabular text-[0.72rem]" style={{ color: "var(--text-muted)" }}>
          {Math.min(100, Math.round(habit.completionRate30d))}% · 30d
        </p>
      </div>
      <div
        className="mt-1.5 h-[4px] rounded-full"
        style={{ background: "var(--bg-tint-strong)" }}
      >
        <div
          className="h-[4px] rounded-full"
          style={{
            width: `${Math.min(100, Math.max(2, Math.round(habit.completionRate30d)))}%`,
            background: "#14b8a6",
          }}
        />
      </div>
      <p className="mt-1 text-[0.7rem]" style={{ color: "var(--text-faint)" }}>
        streak {habit.currentStreak} · longest {habit.longestStreak}
      </p>
    </div>
  );
  // Charts with nothing to draw are left out and named in one line at the end.
  const waiting = [
    allocation.totalMs === 0 ? "tracked time" : null,
    wellbeing.sampleCount < 3 ? "mood (three reflections)" : null,
    estimation.sampleCount < 3 ? "estimates (three finished tasks with one)" : null,
    plan.days.length === 0 ? "plan against actual (a planned day)" : null,
  ].filter((line): line is string => line !== null);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Insights"
        subtitle={
          <>
            <Link
              href="/app/insights/usage"
              className="font-medium underline-offset-2 hover:underline"
              style={{ color: "var(--text-muted)" }}
            >
              How much you use the app →
            </Link>{" "}
            <Link
              href="/app/insights/research"
              className="font-medium underline-offset-2 hover:underline"
              style={{ color: "var(--text-muted)" }}
            >
              Why Aucosto says that →
            </Link>
          </>
        }
        actions={
          <Segmented
            aria-label="Time range"
            value={range}
            options={RANGE_OPTIONS.map((option) => ({
              value: option.key,
              label: option.label,
              href: `/app/insights?range=${option.key}`,
            }))}
          />
        }
      />

      <Link
        href="/app/insights/trial"
        className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[0.875rem] hover:bg-bg-hover"
        style={{ borderColor: "var(--border-soft)", color: "var(--text)" }}
        data-testid="trial-link"
      >
        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{trial ? trial.idea : "Try one idea for two weeks"}</span>
        <span className="shrink-0" style={{ color: "var(--text-muted)" }}>
          {trialState
            ? trialState.over
              ? "See what it did"
              : trialState.day < 1
                ? "Starts tomorrow"
                : `Day ${trialState.day} of ${TRIAL_DAYS}`
            : "Pick one"}
        </span>
      </Link>

      {/* The whole week, phone and Mac time included. Always the last 7 days, whatever the range. */}
      <Suspense fallback={<WeekLedgerFallback eyebrow="Last 7 days" />}>
        <WeekLedgerCard
          userId={userId}
          days={daysEnding(now, 7)}
          before={daysEnding(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7), 7)}
          eyebrow="Last 7 days"
        />
      </Suspense>

      {/* Patterns first — the findings are the payoff. */}
      {patterns.length > 0 ? (
        <section className="fade-in-delay-1">
          <SectionLabel className="mb-3">Patterns</SectionLabel>
          <div className="grid gap-3 sm:grid-cols-2">
            {patterns.map((pattern) => (
              <article
                key={pattern.key}
                className="rounded-md border p-4"
                style={{
                  borderColor: "var(--border-faint)",
                  background: "var(--bg-page)",
                  borderLeft: "3px solid var(--accent)",
                }}
              >
                <p
                  className="text-[0.9rem] font-semibold leading-snug"
                  style={{ color: "var(--text)" }}
                >
                  {pattern.finding}
                </p>
                <p
                  className="mt-1 text-[0.78rem] leading-[1.5]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {pattern.detail}
                </p>
                <div className="mt-3">
                  <MiniBars bars={pattern.bars} unit={pattern.unit} />
                </div>
              </article>
            ))}
          </div>
          <Why id="your-patterns" label="Why are some of these guesses?" className="mt-2" />
        </section>
      ) : null}

      <div className="fade-in-delay-2 grid gap-4">
        {allocation.totalMs > 0 ? (
          <SectionCard
            eyebrow="Time allocation"
            title="What you tracked, by week"
            aside={
              allocation.topCategory ? (
                <p className="text-[0.78rem]" style={{ color: "var(--text-muted)" }}>
                  Most: <strong style={{ color: allocation.topCategory.color }}>{allocation.topCategory.label}</strong>{" "}
                  ({formatHM(allocation.topCategory.ms)})
                  {allocation.leastCategory
                    ? ` · least: ${allocation.leastCategory.label} (${formatHM(allocation.leastCategory.ms)})`
                    : ""}
                </p>
              ) : undefined
            }
          >
            <StackedColumns
              columns={allocation.weeks.map((week) => ({
                key: week.weekKey,
                label: week.label,
                total: week.totalMs,
                segments: week.segments.map((segment) => ({
                  key: segment.category,
                  value: segment.ms,
                  color: segment.color,
                })),
              }))}
              formatTotal={(total) => formatHM(total)}
            />
          </SectionCard>
        ) : null}

        {wellbeing.sampleCount >= 3 ? (
          <SectionCard
            eyebrow="Mood & wellbeing"
            title="How the days have felt"
            aside={
              wellbeing.bestWeek && wellbeing.worstWeek ? (
                <p className="text-[0.78rem]" style={{ color: "var(--text-muted)" }}>
                  Best week of {wellbeing.bestWeek.label} ({wellbeing.bestWeek.avg.toFixed(1)}) · toughest{" "}
                  {wellbeing.worstWeek.label} ({wellbeing.worstWeek.avg.toFixed(1)})
                </p>
              ) : undefined
            }
          >
            <WellbeingChart series={wellbeing.series} />
          </SectionCard>
        ) : null}

        {habitLites.length > 0 ? (
          <SectionCard eyebrow="Habits" title="Consistency over time">
            <div className="space-y-5">
              {habitWeekly.weekly.length > 1 ? (
                <SimpleColumns
                  columns={habitWeekly.weekly.map((week) => ({
                    key: week.weekKey,
                    label: week.label,
                    value: Math.round(week.rate * 100),
                  }))}
                  suffix="%"
                  color="#14b8a6"
                />
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2">
                {habitWeekly.perHabit.slice(0, 6).map(renderHabit)}
              </div>
              {habitWeekly.perHabit.length > 6 ? (
                <details>
                  <summary
                    className="cursor-pointer list-none text-[0.8125rem] font-medium"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Show {habitWeekly.perHabit.length - 6} more
                  </summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">{habitWeekly.perHabit.slice(6).map(renderHabit)}</div>
                </details>
              ) : null}
            </div>
          </SectionCard>
        ) : null}

        {rhythmConsistency.totalSessions > 0 ? (
          <SectionCard
            eyebrow="Rhythms"
            title="Daily rhythm consistency"
            aside={
              rhythmConsistency.totalSessions > 0 ? (
                <p className="text-[0.78rem]" style={{ color: "var(--text-muted)" }}>
                  {rhythmConsistency.activeDays} of {rhythmConsistency.rangeDays} days had a rhythm
                  {rhythmConsistency.busiestType
                    ? ` · most run: ${rhythmConsistency.busiestType.name}`
                    : ""}
                </p>
              ) : undefined
            }
          >
            <div className="space-y-4">
              {rhythmConsistency.weekly.length > 1 ? (
                <SimpleColumns
                  columns={rhythmConsistency.weekly.map((week) => ({
                    key: week.weekKey,
                    label: week.label,
                    value: week.count,
                  }))}
                  suffix=" sessions"
                  color="#f59e0b"
                />
              ) : null}
              <div className="flex flex-wrap gap-2">
                {rhythmConsistency.perType
                  .filter((entry) => entry.count > 0)
                  .map((entry) => (
                    <span
                      key={entry.type}
                      className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[0.78rem]"
                      style={{
                        borderColor: "var(--border-faint)",
                        color: "var(--text-muted)",
                      }}
                    >
                      <span aria-hidden>{entry.icon}</span>
                      {entry.name}
                      <span className="tabular" style={{ color: "var(--text)" }}>
                        {entry.count}
                      </span>
                    </span>
                  ))}
              </div>
            </div>
          </SectionCard>
        ) : null}

        {estimation.sampleCount >= 3 ? (
          <SectionCard
            eyebrow="Estimation accuracy"
            title="Is the gap between estimate and actual closing?"
            aside={
              estimation.trend ? (
                <span
                  className="rounded px-2 py-0.5 text-[0.72rem] font-semibold uppercase tracking-wider"
                  style={{
                    background: "var(--bg-tint)",
                    color:
                      estimation.trend === "improving"
                        ? "#10b981"
                        : estimation.trend === "getting worse"
                          ? "var(--accent-strong)"
                          : "var(--text-muted)",
                  }}
                >
                  {estimation.trend}
                </span>
              ) : undefined
            }
          >
            <div className="space-y-4">
              <SimpleColumns
                columns={estimation.weekly.map((week) => ({
                  key: week.weekKey,
                  label: week.label,
                  value: week.accuracy,
                }))}
                suffix="% accurate"
                color="#8b5cf6"
              />
              {estimation.best && estimation.worst ? (
                <p className="text-[0.8rem]" style={{ color: "var(--text-muted)" }}>
                  You estimate <strong style={{ color: "var(--text)" }}>{estimation.best.bucket}</strong> work
                  best ({estimation.best.accuracy}%) and{" "}
                  <strong style={{ color: "var(--text)" }}>{estimation.worst.bucket}</strong> worst (
                  {estimation.worst.accuracy}%).
                </p>
              ) : null}
            </div>
          </SectionCard>
        ) : null}

        {plan.days.length > 0 ? (
          <SectionCard
            eyebrow="Plan vs actual"
            title="How much planned time becomes tracked time"
            aside={
              plan.trend ? (
                <span
                  className="rounded px-2 py-0.5 text-[0.72rem] font-semibold uppercase tracking-wider"
                  style={{
                    background: "var(--bg-tint)",
                    color:
                      plan.trend === "improving"
                        ? "#10b981"
                        : plan.trend === "getting worse"
                          ? "var(--accent-strong)"
                          : "var(--text-muted)",
                  }}
                >
                  {plan.trend}
                </span>
              ) : undefined
            }
          >
            <div className="space-y-2">
              <SimpleColumns
                columns={plan.weekly.map((week) => ({
                  key: week.weekKey,
                  label: week.label,
                  value: week.pct,
                }))}
                suffix="%"
                color="#f43f5e"
              />
              {plan.overallPct !== null ? (
                <p className="text-[0.8rem]" style={{ color: "var(--text-muted)" }}>
                  Across {plan.days.length} planned day{plan.days.length === 1 ? "" : "s"}, you tracked
                  about <strong style={{ color: "var(--text)" }}>{plan.overallPct}%</strong> of the time you planned.
                </p>
              ) : null}
            </div>
          </SectionCard>
        ) : null}

        {context.financeVisible ? (
          <SectionCard
            eyebrow="Spending"
            title="Monthly spend"
            aside={
              spend.months.length > 0 ? (
                <p className="text-[0.78rem]" style={{ color: "var(--text-muted)" }}>
                  This month is so far
                </p>
              ) : undefined
            }
          >
            {spend.months.length === 0 ? (
              <EmptyNote>No spending recorded in this range.</EmptyNote>
            ) : (
              <SimpleColumns
                columns={spend.months.map((month) => ({
                  key: month.monthKey,
                  label: month.label,
                  value: Math.round(month.totalCents / 100),
                }))}
                color="var(--accent)"
                suffix=" USD"
              />
            )}
          </SectionCard>
        ) : null}
      </div>

      <OwnLinesCard
        lines={ownLines
          .filter((line) => line.text.length <= OWN_LINE_MAX)
          .map((line) => ({
            id: line.id,
            text: line.text,
            occurredAt: new Date(line.occurredAt).toISOString(),
            day: new Date(line.occurredAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
            removeId: line.sourceTool === OWN_LINE_TOOL ? line.sourceRecordId : null,
          }))}
        why={<Why id="own-lines" />}
      />

      {waiting.length > 0 ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Still waiting for enough data: {waiting.join(", ")}.
        </p>
      ) : null}
    </div>
  );
}
