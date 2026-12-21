import type { ReactNode } from "react";
import { resolveActiveUserId } from "@/lib/viewer-context";
import {
  DO_LANE_DESCRIPTIONS,
  DO_LANE_LABELS,
  DO_LANES,
  formatMinutes,
} from "@/lib/do";
import { listDoItems, type DoItemSummary } from "@/lib/services/do";
import { listProjects } from "@/lib/services/projects";
import { getWorkContextForDoItems } from "@/lib/services/work";
import { estimationSparkline } from "@/lib/insights";
import { Sparkline } from "../insights/_components/charts";
import { todayKeyNow } from "@/lib/do-dates";
import { findDurationStat } from "@/lib/learned-durations";
import { getLearnedDurations } from "@/lib/services/time-durations";
import { LATER_CAP } from "@/lib/do-tidy";
import { loadTidyNotice, previewLaterCap } from "@/lib/services/do/tidy";
import { TidyTasksCard } from "../_components/tidy-tasks-card";
import { LaterCapCard } from "../_components/later-cap-card";
import { DoCreateForm } from "./create-form";
import { DoItemCard } from "./do-item-card";
import { Card, EmptyState, PageHeader, SectionLabel, Segmented } from "@/components/ui";

export const dynamic = "force-dynamic";

function SectionCard({
  eyebrow,
  title,
  children,
  collapsed = false,
  count,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
  /** Render as a closed <details> — used for low-priority lanes so the
      page stays scannable, especially on phones. */
  collapsed?: boolean;
  count?: number;
}) {
  const header = (
    <>
      <SectionLabel count={count}>{eyebrow}</SectionLabel>
      <h2
        className="mt-1 text-[1rem] font-semibold tracking-tight"
        style={{ color: "var(--text)" }}
      >
        {title}
      </h2>
    </>
  );

  if (collapsed) {
    return (
      <Card as="details" className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          <div>{header}</div>
          <span
            className="text-[0.75rem] transition-transform group-open:rotate-180"
            style={{ color: "var(--text-faint)" }}
            aria-hidden
          >
            v
          </span>
        </summary>
        <div className="mt-4">{children}</div>
      </Card>
    );
  }

  return (
    <Card as="section">
      {header}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

function OverflowList<T>({
  items,
  renderItem,
  initialCount = 4,
}: {
  items: T[];
  renderItem: (item: T) => ReactNode;
  initialCount?: number;
}) {
  const visible = items.slice(0, initialCount);
  const overflow = items.slice(initialCount);

  return (
    <div className="space-y-3">
      <ol className="space-y-3">{visible.map(renderItem)}</ol>
      {overflow.length > 0 ? (
        <details
          className="rounded-md border px-3 py-2.5"
          style={{ borderColor: "var(--border-faint)" }}
        >
          <summary
            className="cursor-pointer list-none text-[0.75rem] font-medium"
            style={{ color: "var(--text-muted)" }}
          >
            Show {overflow.length} more
          </summary>
          <ol className="mt-3 space-y-3">{overflow.map(renderItem)}</ol>
        </details>
      ) : null}
    </div>
  );
}

export default async function DoPage({
  searchParams,
}: {
  searchParams: Promise<{ context?: string }>;
}) {
  const { context: rawContext } = await searchParams;
  const userId = await resolveActiveUserId();
  const [allItems, projects, workContext, durations, tidyNotice, laterCap] = await Promise.all([
    listDoItems(userId, { includeDone: true }),
    listProjects(userId),
    getWorkContextForDoItems(userId),
    getLearnedDurations(userId),
    loadTidyNotice(userId),
    previewLaterCap(userId),
  ]);
  const todayKey = todayKeyNow();
  // The usual length learned from tracked time, for tasks with no estimate.
  const learnedFor = (item: DoItemSummary) =>
    item.estimatedMinutes ? null : (findDurationStat(durations, item.title)?.usualMinutes ?? null);

  // Optional work-context filter: work tasks are ordinary DoItems linked into
  // a Work workspace; the pills only appear once such links exist.
  const context =
    workContext.size > 0 && (rawContext === "work" || rawContext === "personal")
      ? rawContext
      : "all";
  const items = allItems.filter((item) =>
    context === "work"
      ? workContext.has(item.id)
      : context === "personal"
        ? !workContext.has(item.id)
        : true,
  );
  // Tasks from two jobs: the filter covers both, so it just says Work.
  const workspaceNames = new Set([...workContext.values()].map((entry) => entry.workspaceName));
  const workspaceName =
    workspaceNames.size > 1 ? "Work" : ([...workspaceNames][0] ?? null);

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
  // Only the things worth acting on; nothing is listed when all is well.
  const attention = [
    unscheduledTodayCount > 0
      ? `${unscheduledTodayCount} Today task${unscheduledTodayCount === 1 ? " still needs" : "s still need"} calendar time.`
      : null,
    overEstimateCount > 0
      ? `${overEstimateCount} task${overEstimateCount === 1 ? " has" : "s have"} run past the estimate.`
      : null,
    waitingCount > 0 ? `${waitingCount} waiting on someone or something.` : null,
    inProgressCount > 0 ? `${inProgressCount} in progress.` : null,
  ].filter((line): line is string => line !== null);
  const activeProjectCount = new Set(
    activeItems.map((item) => item.projectId).filter(Boolean),
  ).size;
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
    <div className="space-y-10">
      <PageHeader
        title="Do List"
        subtitle={
          <>
            {activeFeedCount} active
            {unscheduledTodayCount > 0
              ? ` · ${unscheduledTodayCount} unscheduled today`
              : " · today is covered"}
            {activeProjectCount > 0
              ? ` · ${activeProjectCount} linked project${
                  activeProjectCount === 1 ? "" : "s"
                }`
              : ""}
          </>
        }
        actions={
          <DoCreateForm
            projects={projects.map((project) => ({ id: project.id, name: project.name }))}
          />
        }
      />

      {tidyNotice ? <TidyTasksCard eventId={tidyNotice.eventId} rows={tidyNotice.rows} job={tidyNotice.job} /> : null}
      {laterCap ? (
        <LaterCapCard
          keep={LATER_CAP}
          rows={laterCap.map((move) => ({ id: move.id, title: move.title }))}
        />
      ) : null}

      {workspaceName ? (
        <Segmented
          className="fade-in"
          aria-label="Task context"
          value={context}
          options={[
            { value: "all", label: "All", href: "/app/do" },
            { value: "work", label: workspaceName, href: "/app/do?context=work" },
            { value: "personal", label: "Personal", href: "/app/do?context=personal" },
          ]}
        />
      ) : null}

      {activeFeedCount === 0 ? (
        <EmptyState
          className="fade-in"
          icon="✓"
          title="Nothing on your list."
          body="Add a task with New task, or press + from any page. Habits stay on the Habits page."
        />
      ) : (
      <section className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        {DO_LANES.map((lane) => (
          <SectionCard
            key={lane}
            eyebrow={DO_LANE_LABELS[lane]}
            title={DO_LANE_DESCRIPTIONS[lane]}
            collapsed={lane === "later" || lane === "someday"}
            count={byLane[lane].tasks.length}
          >
            {byLane[lane].tasks.length === 0 ? (
              <p
                className="text-[0.875rem]"
                style={{ color: "var(--text-muted)" }}
              >
                Nothing here yet.
              </p>
            ) : (
              <div className="space-y-4">
                {byLane[lane].tasks.length > 0 ? (
                  <div className="space-y-3">
                    <SectionLabel>One-off tasks</SectionLabel>
                    <OverflowList
                      items={byLane[lane].tasks}
                      renderItem={(item) => (
                        <DoItemCard
                          key={item.id}
                          item={item}
                          projects={projects}
                          todayKey={todayKey}
                          learnedMinutes={learnedFor(item)}
                        />
                      )}
                    />
                  </div>
                ) : null}
              </div>
            )}
          </SectionCard>
        ))}
      </section>
      )}

      {upcomingItems.length > 0 ? (
        <SectionCard
          eyebrow="Upcoming"
          title="Waiting for their day."
          collapsed
          count={upcomingItems.length}
        >
          <OverflowList
            items={upcomingItems}
            initialCount={8}
            renderItem={(item) => (
              <DoItemCard key={item.id} item={item} projects={projects} todayKey={todayKey} />
            )}
          />
        </SectionCard>
      ) : null}

      {activeItems.length > 0 ? (
        <section className="space-y-3">
          <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {[
              `${activeItems.length} open`,
              estimatedOpenMinutes > 0 ? `${formatMinutes(estimatedOpenMinutes)} estimated` : null,
              scheduledOpenMinutes > 0 ? `${formatMinutes(scheduledOpenMinutes)} on the calendar` : null,
              trackedOpenMinutes > 0 ? `${formatMinutes(trackedOpenMinutes)} tracked so far` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {attention.length > 0 ? (
            <Card
              as="ul"
              padding="sm"
              className="space-y-1.5 text-[0.8125rem]"
              style={{ color: "var(--text-muted)" }}
            >
              {attention.map((line) => (
                <li key={line} className="flex gap-2">
                  <span aria-hidden style={{ color: "var(--attention)" }}>
                    •
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
                </li>
              ))}
            </Card>
          ) : null}
        </section>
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
        eyebrow="Done"
        title="Recently closed loops."
        collapsed
        count={doneItems.length}
      >
        {doneItems.length === 0 ? (
          <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
            Nothing completed yet.
          </p>
        ) : (
          <OverflowList
            items={doneItems}
            renderItem={(item) => (
              <DoItemCard
                          key={item.id}
                          item={item}
                          projects={projects}
                          todayKey={todayKey}
                          learnedMinutes={learnedFor(item)}
                        />
            )}
          />
        )}
      </SectionCard>
    </div>
  );
}
