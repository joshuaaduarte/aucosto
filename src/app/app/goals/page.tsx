// Goals: a weekly budget of hours for what matters, filled by tracked time.
// Rules in src/lib/life-budget.ts. Owner only.

import { redirect } from "next/navigation";
import { formatMinutes } from "@/lib/learned-durations";
import { STARTER_GOALS, budgetHeadline, mondayLabel, phoneLine, weekStart } from "@/lib/life-budget";
import { loadBudgetWeek } from "@/lib/life-budget-data";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { requireViewerContext } from "@/lib/viewer-context";
import { weekKey } from "@/lib/weekly-review";
import { Card, FoldChevron, PageHeader, SectionLabel, Segmented } from "@/components/ui";
import { BookHour } from "./_components/book-hour";
import { loadBookHour } from "./_components/book-hour-data";
import { IfThenPlans } from "./_components/if-then-plans";
import { getIfThenPlans } from "@/lib/services/goals";
import { Why } from "@/components/ui/why";
import { GoalEditor } from "./_components/goal-editor";
import { ActivityList, GoalRows } from "./_components/goal-rows";

export const dynamic = "force-dynamic";

const OTHER_SHOWN = 8;

export default async function GoalsPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const userId = context.effectiveUserId;
  const last = (await searchParams).week === "last";
  const now = new Date();
  const thisMonday = weekStart(now);
  const monday = (weeks: number) =>
    new Date(thisMonday.getFullYear(), thisMonday.getMonth(), thisMonday.getDate() + weeks * 7);
  const shown = last ? monday(-1) : now;

  const [{ week, plans }, ifThen] = await Promise.all([loadBudgetWeek(userId, shown, now), getIfThenPlans(userId)]);
  const book = last ? null : await loadBookHour(userId, week, now);

  const newest = plans[0] ?? null;
  const from = last ? monday(-1) : thisMonday;
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6);
  const short = (date: Date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  // Friday on, a change is for next week: this one is nearly spent.
  const lateInWeek = now.getDay() === 0 || now.getDay() >= 5;
  const mondays = [0, 1, 2, 3, 4].map((weeks) => ({
    value: weekKey(monday(weeks)),
    label: weeks === 0 ? "This week" : weeks === 1 ? "Next Monday" : mondayLabel(weekKey(monday(weeks))),
  }));
  const pendingStart =
    newest && newest.startsWeek > weekKey(now) && mondays.some((option) => option.value === newest.startsWeek)
      ? newest.startsWeek
      : null;
  const choices = newest?.goals.map((goal) => ({ id: goal.id, name: goal.name })) ?? [];
  const phone = week ? phoneLine(week) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Goals"
        eyebrow={week ? `${short(from)} to ${short(to)}` : undefined}
        subtitle={
          <span className="block max-w-[38rem] leading-[1.5]">
            {week
              ? budgetHeadline(week)
              : "Give each goal a number of hours a week. The time you track fills it, and on Sunday you see which goals got their hours."}
          </span>
        }
        actions={
          week ? (
            <Segmented
              aria-label="Week"
              value={last ? "last" : "this"}
              options={[
                { value: "this", label: "This week", href: "/app/goals" },
                { value: "last", label: "Last week", href: "/app/goals?week=last" },
              ]}
            />
          ) : undefined
        }
      />

      {week ? (
        <>
          <Card as="section" aria-label="Hours by goal">
            <GoalRows view={week} choices={choices} />
            {week.restDays > 0 && week.restDays < 7 && week.judged ? (
              <p className="mt-4 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                {week.restDays === 1 ? "1 rest day" : `${week.restDays} rest days`} this week, so it asks for less.
              </p>
            ) : null}
          </Card>

          {book ? (
            <Card as="section" aria-label="One small choice">
              <BookHour key={`${book.goalName}:${book.title}`} {...book} />
            </Card>
          ) : null}

          {phone ? (
            <Card padding="sm" className="text-[0.875rem]" style={{ color: "var(--text)" }} data-testid="goals-phone-line">
              {phone}
            </Card>
          ) : null}

          {week.other.length > 0 ? (
            <Card as="section" aria-label="Not toward a goal">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                  <SectionLabel>Not toward a goal · {formatMinutes(week.otherMinutes)}</SectionLabel>
                  <FoldChevron />
                </summary>
                <p className="mb-3 mt-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                  Fine for most of it. If something here is really for a goal, say so once and it always counts.
                </p>
                <ActivityList rows={week.other.slice(0, OTHER_SHOWN)} choices={choices} current={null} />
              </details>
            </Card>
          ) : null}
        </>
      ) : null}

      {newest ? (
        <Card as="section" aria-label="When something gets in the way" id="if-then">
          <SectionLabel>When something gets in the way</SectionLabel>
          <p className="mb-3 mt-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Decide once, now, what you&apos;ll do. When Aucosto sees it happen, it shows you your own words.
          </p>
          <IfThenPlans
            rows={newest.goals.map((goal) => ({
              goalId: goal.id,
              goalName: goal.name,
              plan: ifThen.plans.get(goal.id) ?? null,
            }))}
          />
          <Why id="if-then" className="mt-3" />
        </Card>
      ) : null}

      <Card as="section" aria-label="Your goals">
        <SectionLabel className="mb-3">{newest ? "Your goals" : "Start here"}</SectionLabel>
        {newest && week?.judged && newest.startsWeek > week.week && !last ? (
          <p className="mb-3 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Your changed hours start {mondayLabel(newest.startsWeek)}.
          </p>
        ) : null}
        <GoalEditor
          key={newest ? JSON.stringify(newest) : "new"}
          goals={newest?.goals ?? STARTER_GOALS}
          mondays={mondays}
          defaultMonday={pendingStart ?? mondays[lateInWeek ? 1 : 0]!.value}
          startOpen={!newest}
        />
      </Card>
    </div>
  );
}
