"use client";

// Projects → Timeline: one row per project, a bar per stage, months across the
// top and a line for today. Everything fits the width (no sideways scrolling),
// so a phone shows the same picture. A tap on a row opens its dates.

import { useState } from "react";
import { Card, EmptyState, SectionLabel } from "@/components/ui";
import {
  placeDay,
  placeStage,
  stageDates,
  stageState,
  type TimelineStage,
  type TimelineWindow,
} from "@/lib/project-timeline";
import { TimelineSheet } from "./timeline-sheet";

export type TimelineRow = {
  id: string;
  name: string;
  color: string;
  stages: TimelineStage[];
  /** An unanswered decide-by date, YYYY-MM-DD. */
  decideBy: string | null;
};

const GRID = "sm:grid sm:grid-cols-[13rem_minmax(0,1fr)] sm:items-center sm:gap-4";

function StageLine({ stages, today }: { stages: TimelineStage[]; today: string }) {
  const live = stages.find((stage) => stage.end >= today);
  if (!live) return "All stages are past";
  return (
    <>
      {stageState(live, today) === "now" ? "Now" : "Next"}: {live.name},{" "}
      <span className="whitespace-nowrap">{stageDates(live)}</span>
    </>
  );
}

export function ProjectTimeline({
  rows,
  undated,
  window: span,
  today,
}: {
  rows: TimelineRow[];
  undated: TimelineRow[];
  window: TimelineWindow;
  today: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = [...rows, ...undated].find((row) => row.id === openId) ?? null;
  const todayLeft = placeDay(today, span);
  const inWindow = (day: string | null): day is string => day !== null && day >= span.start && day <= span.end;
  const hasDecideBy = rows.some((row) => inWindow(row.decideBy));

  return (
    <div className="space-y-6" data-testid="project-timeline">
      {rows.length === 0 ? (
        <EmptyState
          title="No dates yet"
          body={
            undated.length > 0
              ? "Give a project a first and last day and it shows up here as a bar."
              : "Add a project first, then give it dates here."
          }
        />
      ) : (
        <Card padding="none">
          <div className={`px-4 pt-3 ${GRID}`} aria-hidden>
            <span className="hidden sm:block" />
            <div className="relative h-5 text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
              {span.months.map((month) => (
                <span key={month.left} className="absolute" style={{ left: `${month.left}%` }}>
                  {month.label}
                </span>
              ))}
            </div>
          </div>
          <ul>
            {rows.map((row) => (
              <li key={row.id} className="border-t first:border-t-0" style={{ borderColor: "var(--border-faint)" }}>
                <button
                  type="button"
                  className={`block w-full px-4 py-3 text-left transition-colors hover:bg-bg-tint ${GRID}`}
                  onClick={() => setOpenId(row.id)}
                  data-testid="timeline-row"
                >
                  <span className="block min-w-0">
                    <span
                      className="block text-[0.875rem] font-medium [overflow-wrap:anywhere]"
                      style={{ color: "var(--text)" }}
                    >
                      {row.name}
                    </span>
                    <span className="block text-[0.75rem] [overflow-wrap:anywhere]" style={{ color: "var(--text-muted)" }}>
                      <StageLine stages={row.stages} today={today} />
                    </span>
                  </span>
                  <span className="relative mt-2 block h-7 sm:mt-0">
                    {span.months.map((month) => (
                      <span
                        key={month.left}
                        className="absolute inset-y-0 w-px"
                        style={{ left: `${month.left}%`, background: "var(--border-faint)" }}
                        aria-hidden
                      />
                    ))}
                    {row.stages.map((stage, index) => {
                      const place = placeStage(stage, span);
                      if (!place) return null;
                      const past = stageState(stage, today) === "past";
                      return (
                        <span
                          key={index}
                          title={`${stage.name}, ${stageDates(stage)}`}
                          className="absolute top-1.5 block h-4 rounded"
                          style={{
                            left: `${place.left}%`,
                            // A 2px gap keeps back-to-back stages apart; one day still shows.
                            width: `max(0.375rem, calc(${place.width}% - 2px))`,
                            background: row.color,
                            opacity: past ? 0.35 : 1,
                          }}
                        >
                          <span className="sr-only">{`${stage.name}, ${stageDates(stage)}. `}</span>
                        </span>
                      );
                    })}
                    {inWindow(row.decideBy) ? (
                      <span
                        title={`Decide by ${stageDates({ start: row.decideBy, end: row.decideBy })}`}
                        className="absolute top-2 block h-3 w-3 -translate-x-1/2 rotate-45 border-2"
                        style={{
                          left: `${placeDay(row.decideBy, span)}%`,
                          background: "var(--text)",
                          borderColor: "var(--bg-page)",
                        }}
                      >
                        <span className="sr-only">{`Decide by ${stageDates({ start: row.decideBy, end: row.decideBy })}. `}</span>
                      </span>
                    ) : null}
                    <span
                      className="absolute -inset-y-1 w-0.5"
                      style={{ left: `${todayLeft}%`, background: "var(--accent-strong)" }}
                      aria-hidden
                    />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div
            className="flex flex-wrap gap-x-4 gap-y-1 border-t px-4 py-2.5 text-[0.75rem]"
            style={{ borderColor: "var(--border-faint)", color: "var(--text-muted)" }}
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="block h-3 w-0.5" style={{ background: "var(--accent-strong)" }} aria-hidden />
              Today
            </span>
            {hasDecideBy ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="block h-2 w-2 rotate-45" style={{ background: "var(--text)" }} aria-hidden />
                Decide-by date
              </span>
            ) : null}
            <span>Tap a project to change its dates</span>
          </div>
        </Card>
      )}

      {undated.length > 0 ? (
        <section className="space-y-2">
          <SectionLabel>Without dates</SectionLabel>
          <Card padding="none" as="ul">
            {undated.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-3 border-t px-4 py-2 first:border-t-0"
                style={{ borderColor: "var(--border-faint)" }}
              >
                <span className="flex min-w-0 items-center gap-2 text-[0.875rem]" style={{ color: "var(--text)" }}>
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: row.color }} aria-hidden />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{row.name}</span>
                </span>
                <button
                  type="button"
                  className="btn-ghost shrink-0"
                  aria-label={`Add dates to ${row.name}`}
                  onClick={() => setOpenId(row.id)}
                >
                  Add dates
                </button>
              </li>
            ))}
          </Card>
        </section>
      ) : null}

      {open ? <TimelineSheet key={open.id} project={open} today={today} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

/** The project page's own line: its stages in words, with a way to change them. */
export function ProjectTimelineCard({
  project,
  today,
}: {
  project: { id: string; name: string; stages: TimelineStage[] };
  today: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-start justify-between gap-3" data-testid="project-timeline-card">
      <div className="min-w-0">
        <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
          Timeline
        </p>
        {project.stages.length === 0 ? (
          <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
            Give it a first and last day to see it next to your other projects.
          </p>
        ) : (
          <ul className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
            {project.stages.map((stage, index) => {
              const state = stageState(stage, today);
              return (
                <li
                  key={index}
                  className="[overflow-wrap:anywhere]"
                  style={{ color: state === "now" ? "var(--text)" : state === "past" ? "var(--text-faint)" : undefined }}
                >
                  {stage.name}, {stageDates(stage)}
                  {state === "now" ? " (now)" : ""}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <button type="button" className="btn-ghost shrink-0" onClick={() => setOpen(true)}>
        {project.stages.length === 0 ? "Add dates" : "Change"}
      </button>
      {open ? <TimelineSheet project={project} today={today} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}
