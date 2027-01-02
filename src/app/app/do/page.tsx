import type { ReactNode } from "react";
import { resolveActiveUserId } from "@/lib/viewer-context";
import {
  DO_LANE_LABELS,
  DO_LANES,
  formatMinutes,
} from "@/lib/do";
import { listDoItems, type DoItemSummary } from "@/lib/services/do";
import { listProjects } from "@/lib/services/projects";
import { loadRightNow } from "@/lib/right-now";
import { loadAreaTest } from "@/lib/services/work-hours";
import { AREA_LABEL, TASK_AREAS, countAreas, isTaskArea } from "@/lib/task-areas";
import { estimationSparkline } from "@/lib/insights";
import { Sparkline } from "../insights/_components/charts";
import { todayKeyNow } from "@/lib/do-dates";
import { findDurationStat } from "@/lib/learned-durations";
import { getLearnedDurations } from "@/lib/services/time-durations";
import { LATER_CAP } from "@/lib/do-tidy";
import { loadTidyNotice, previewLaterCap } from "@/lib/services/do/tidy";
import { TidyTasksCard } from "../_components/tidy-tasks-card";
import { LaterCapCard } from "../_components/later-cap-card";
import { RightNowList } from "../_components/right-now-list";
import { toRightNowRows } from "../_components/right-now-rows";
import { Why } from "@/components/ui/why";
import { DoCreateForm } from "./create-form";
import { DoItemCard } from "./do-item-card";
import { Card, EmptyState, PageHeader, SectionLabel, Segmented } from "@/components/ui";

export const dynamic = "force-dynamic";

function Chevron() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 11 11"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0 transition-transform group-open:rotate-180"
      style={{ color: "var(--text-faint)" }}
    >
      <path d="m3 4 2.5 2.5L8 4" />
    </svg>
  );
}

function SectionCard({
  title,
  children,
  collapsed = false,
  count,
}: {
  title: string;
  children: ReactNode;
  /** Render as a closed <details>: low-priority lanes stay out of the way. */
  collapsed?: boolean;
  count?: number;
}) {
  const header = (
    <h2 className="flex items-baseline gap-2 text-[1rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
      {title}
      {count !== undefined ? (
        <span className="tabular text-[0.8125rem] font-normal tracking-normal" style={{ color: "var(--text-faint)" }}>
          {count}
        </span>
      ) : null}
    </h2>
  );

  if (collapsed) {
    return (
      <Card as="details" className="group self-start">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          {header}
          <Chevron />
        </summary>
        <div className="mt-2">{children}</div>
      </Card>
    );
  }

  return (
    <Card as="section">
      {header}
      <div className="mt-2">{children}</div>
    </Card>
  );
}

const listStyle = { borderColor: "var(--border-faint)" } as const;

function OverflowList<T>({
  items,
  renderItem,
  initialCount = 6,
}: {
  items: T[];
  renderItem: (item: T) => ReactNode;
  initialCount?: number;
}) {
  const visible = items.slice(0, initialCount);
  const overflow = items.slice(initialCount);

  return (
    <>
      <ol className="divide-y" style={listStyle}>
        {visible.map(renderItem)}
      </ol>
      {overflow.length > 0 ? (
        <details className="border-t" style={listStyle}>
          <summary
            className="cursor-pointer list-none py-2.5 text-[0.8125rem] font-medium"
            style={{ color: "var(--text-muted)" }}
          >
            Show {overflow.length} more
          </summary>
          <ol className="divide-y border-t" style={listStyle}>
            {overflow.map(renderItem)}
          </ol>
        </details>
      ) : null}
    </>
  );
}

export default async function DoPage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; task?: string }>;
}) {
  const { area: rawArea, task: rawTask } = await searchParams;
  const userId = await resolveActiveUserId();
  const now = new Date();
  const [allItems, projects, areaOf, rightNow, durations, tidyNotice, laterCap] = await Promise.all([
    listDoItems(userId, { includeDone: true }),
    listProjects(userId),
    loadAreaTest(userId),
    loadRightNow(userId, now),
    getLearnedDurations(userId),
    loadTidyNotice(userId),
    previewLaterCap(userId),
  ]);
  const todayKey = todayKeyNow();
  // The usual length learned from tracked time, for tasks with no estimate.
  const learnedFor = (item: DoItemSummary) =>
    item.estimatedMinutes ? null : (findDurationStat(durations, item.title)?.usualMinutes ?? null);

  // One area at a time (Work, Home & Ana, Dash, Personal), or all of them.
  const area = isTaskArea(rawArea) ? rawArea : null;
  const items = area ? allItems.filter((item) => areaOf(item) === area) : allItems;
  const areaCounts = countAreas(
    allItems.filter((item) => item.status !== "done" && item.effectiveLane !== "upcoming").map(areaOf),
  );
  const areasShown = TASK_AREAS.filter((option) => areaCounts[option] > 0 || option === area);

  const openItems = items.filter((item) => item.status !== "done");
  // Tasks waiting for their day sit under Upcoming, out of the four lanes.
  const upcomingItems = openItems
    .filter((item) => item.effectiveLane === "upcoming")
    .sort((a, b) => (a.startOn ?? "").localeCompare(b.startOn ?? ""));
  const activeItems = openItems.filter((item) => item.effectiveLane !== "upcoming");
  const doneItems = items.filter((item) => item.status === "done");
  const activeFeedCount = activeItems.length;
  const byLane = Object.fromEntries(
    DO_LANES.map((lane) => [
      lane,
      {
        tasks: activeItems.filter((item) => item.effectiveLane === lane),
      },
    ]),
  ) as Record<
    (typeof DO_LANES)[number],
    { tasks: DoItemSummary[] }
  >;

  const estimatedOpenMinutes = activeItems.reduce(
    (total, item) => total + (item.estimatedMinutes ?? 0),
    0,
  );
  const scheduledOpenMinutes = activeItems.reduce(
    (total, item) => total + item.scheduledMinutes,
    0,
  );
  const trackedOpenMinutes = activeItems.reduce(
    (total, item) => total + item.trackedMinutes,
    0,
  );
  const waitingCount = activeItems.filter(
    (item) => item.status === "waiting",
  ).length;
  const inProgressCount = activeItems.filter(
    (item) => item.status === "in_progress",
  ).length;
  const unscheduledTodayCount = activeItems.filter(
    (item) =>
      item.effectiveLane === "today" &&
      item.scheduledMinutes === 0 &&
      item.status !== "waiting",
  ).length;
  const overEstimateCount = activeItems.filter(
    (item) =>
      item.estimatedMinutes !== null &&
      item.estimatedMinutes !== undefined &&
      item.trackedMinutes > item.estimatedMinutes,
  ).length;
  // One quiet line under the lanes: only the parts that have a number.
  const totals = [
    estimatedOpenMinutes > 0 ? `${formatMinutes(estimatedOpenMinutes)} estimated` : null,
    scheduledOpenMinutes > 0 ? `${formatMinutes(scheduledOpenMinutes)} on the calendar` : null,
    trackedOpenMinutes > 0 ? `${formatMinutes(trackedOpenMinutes)} tracked so far` : null,
    overEstimateCount > 0 ? `${overEstimateCount} past the estimate` : null,
    waitingCount > 0 ? `${waitingCount} waiting on someone` : null,
    inProgressCount > 0 ? `${inProgressCount} in progress` : null,
  ].filter((line): line is string => line !== null);
  const renderTask = (item: DoItemSummary) => (
    <DoItemCard
      key={item.id}
      item={item}
      projects={projects}
      todayKey={todayKey}
      learnedMinutes={learnedFor(item)}
      area={areaOf(item)}
      showArea={!area}
    />
  );
  // Opened from Search: that one task, on top, with its details showing.
  const found = rawTask ? (allItems.find((item) => item.id === rawTask) ?? null) : null;
  // Estimation sparkline: actual/estimate ratio for the last 10 completions.
  const estimateSpark = estimationSparkline(
    doneItems.map((item) => ({
      completedAt: item.completedAt,
      estimatedMinutes: item.estimatedMinutes,
      actualMinutes: item.effectiveActualMinutes,
      bucket: item.bucket,
    })),
    { limit: 10 },
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageHeader
        title="Do List"
        subtitle={
          <>
            {activeFeedCount} open
            {unscheduledTodayCount > 0
              ? ` · ${unscheduledTodayCount} for today ${unscheduledTodayCount === 1 ? "has" : "have"} no time set`
              : ""}
          </>
        }
        actions={
          <DoCreateForm
            projects={projects.map((project) => ({ id: project.id, name: project.name }))}
          />
        }
      />

      {found ? (
        <Card as="section" tone="accent">
          <ol>
            <DoItemCard
              key={`found-${found.id}`}
              item={found}
              projects={projects}
              todayKey={todayKey}
              learnedMinutes={learnedFor(found)}
              area={areaOf(found)}
              startOpen
            />
          </ol>
        </Card>
      ) : null}

      {!area && !found && (rightNow.picks.length > 0 || rightNow.busy || rightNow.windDown) ? (
        <SectionCard title="Right now">
          {rightNow.picks.length === 0 ? (
            <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
              {rightNow.busy
                ? `Your plan has ${rightNow.line.split(" · ").at(-1)}. Nothing here needs you before then.`
                : "Nothing here needs you tonight."}
            </p>
          ) : (
            <RightNowList
              rows={toRightNowRows(rightNow.picks)}
              line={rightNow.line}
              waiting={rightNow.waiting}
              why={<Why id="right-now" />}
            />
          )}
        </SectionCard>
      ) : null}

      {tidyNotice ? <TidyTasksCard eventId={tidyNotice.eventId} rows={tidyNotice.rows} job={tidyNotice.job} /> : null}
      {laterCap ? (
        <LaterCapCard
          keep={LATER_CAP}
          rows={laterCap.map((move) => ({ id: move.id, title: move.title }))}
        />
      ) : null}

      {areasShown.length > 1 ? (
        <Segmented
          className="fade-in"
          aria-label="Area"
          value={area ?? "all"}
          options={[
            { value: "all", label: "All", href: "/app/do" },
            ...areasShown.map((option) => ({
              value: option,
              label: `${AREA_LABEL[option]} ${areaCounts[option]}`,
              href: `/app/do?area=${option}`,
            })),
          ]}
        />
      ) : null}

      {activeFeedCount === 0 ? (
        <EmptyState
          className="fade-in"
          icon="✓"
          title={area ? `Nothing under ${AREA_LABEL[area]}.` : "Nothing on your list."}
          body="Add a task with New task, or press + from any page. Habits stay on the Habits page."
        />
      ) : (
      <section className="grid gap-4 sm:gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        {DO_LANES.map((lane) => (
          <SectionCard
            key={lane}
            title={DO_LANE_LABELS[lane]}
            collapsed={lane === "later" || lane === "someday"}
            count={byLane[lane].tasks.length}
          >
            {byLane[lane].tasks.length === 0 ? (
              <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
                Nothing here yet.
              </p>
            ) : (
              <OverflowList items={byLane[lane].tasks} initialCount={lane === "today" ? 10 : 6} renderItem={renderTask} />
            )}
          </SectionCard>
        ))}
      </section>
      )}

      {upcomingItems.length > 0 ? (
        <SectionCard
          title="Upcoming"
          collapsed
          count={upcomingItems.length}
        >
          <OverflowList
            items={upcomingItems}
            initialCount={8}
            renderItem={renderTask}
          />
        </SectionCard>
      ) : null}

      {totals.length > 0 ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {totals.join(" · ")}
        </p>
      ) : null}

      {estimateSpark.ratios.length >= 3 ? (
        <Card as="section" padding="sm" className="fade-in-delay-1 flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <SectionLabel>
              Estimation trend · last {estimateSpark.ratios.length} completed
            </SectionLabel>
            {/* 1.0 = perfect estimate; above = ran long, below = ran short. */}
            <Sparkline values={estimateSpark.ratios} color="#8b5cf6" />
          </div>
          {estimateSpark.latestAccuracy !== null ? (
            <p
              className="shrink-0 text-right text-[0.78rem] leading-snug"
              style={{ color: "var(--text-muted)" }}
            >
              <span className="font-semibold" style={{ color: "var(--text)" }}>
                {estimateSpark.latestAccuracy}%
              </span>
              <br />
              accuracy
            </p>
          ) : null}
        </Card>
      ) : null}

      <SectionCard
        title="Done"
        collapsed
        count={doneItems.length}
      >
        {doneItems.length === 0 ? (
          <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
            Nothing completed yet.
          </p>
        ) : (
          <OverflowList items={doneItems} renderItem={renderTask} />
        )}
      </SectionCard>
    </div>
  );
}
