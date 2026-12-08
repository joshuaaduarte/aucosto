"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BOARD_SECTIONS,
  BOARD_STATUSES,
  NOW_LIMIT,
  boardStatusMeta,
  groupBoard,
  momentumDotColor,
  type BoardSectionKey,
} from "@/lib/projects";
import {
  archiveProjectAction,
  startProjectTimerAction,
  updateProjectAction,
} from "../actions";
import { useBodyScrollLock } from "../../_components/use-body-scroll-lock";
import { openPageAdd } from "../../_components/page-add-button";
import { ProjectCard, type ProjectCardView } from "./project-card";
import { ProjectFocusCard } from "./project-focus-card";
import { ProjectRow } from "./project-row";
import { TimeAllocationBar, type AllocationSegmentView } from "./time-allocation-bar";
import { EditProjectSheet, type ProjectEditView } from "./edit-project-sheet";
import type { AreaView } from "./area-badge";

function toEditView(view: ProjectCardView): ProjectEditView {
  return {
    id: view.id,
    name: view.name,
    intent: view.intent,
    areaId: view.areaId,
    status: view.status,
    energyType: view.energyType,
    timeBudgetHours: view.timeBudgetHours,
    targetDateValue: view.targetDateValue,
  };
}

/** Higher = more momentum; used only to break ties when picking the focus card. */
function momentumRank(view: ProjectCardView): number {
  switch (view.momentum?.level) {
    case "alive":
      return 3;
    case "slowing":
      return 2;
    case "stalled":
      return 1;
    default:
      return 0;
  }
}

/** The most recently-worked active project (momentum breaks ties), or null. */
function pickFocus(active: ProjectCardView[]): ProjectCardView | null {
  if (active.length === 0) return null;
  return active.reduce((best, candidate) => {
    if (candidate.lastWorkedMs !== best.lastWorkedMs) {
      return candidate.lastWorkedMs > best.lastWorkedMs ? candidate : best;
    }
    return momentumRank(candidate) > momentumRank(best) ? candidate : best;
  });
}

export function ProjectList({
  projects,
  areas,
  allocation,
}: {
  projects: ProjectCardView[];
  areas: AreaView[];
  allocation: { totalLabel: string; segments: AllocationSegmentView[] };
}) {
  const [areaFilter, setAreaFilter] = useState<string>("all");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [quickProject, setQuickProject] = useState<ProjectCardView | null>(null);
  const [editProject, setEditProject] = useState<ProjectCardView | null>(null);

  const hasUnassigned = projects.some((project) => !project.areaId);

  const filtered = useMemo(() => {
    if (areaFilter === "all") return projects;
    if (areaFilter === "none") return projects.filter((project) => !project.areaId);
    return projects.filter((project) => project.areaId === areaFilter);
  }, [projects, areaFilter]);

  const groups = groupBoard(filtered);
  const nowProjects = groups.now;

  if (projects.length === 0) {
    return <EmptyState />;
  }

  // Mobile: the most recently worked Now project as a focus card.
  const focus = pickFocus(nowProjects);
  const overLimit = groups.now.length > NOW_LIMIT;

  const sectionBody = (key: BoardSectionKey, list: ProjectCardView[]) => {
    if (key === "now") {
      return (
        <>
          <div className="space-y-2 md:hidden">
            {focus ? <ProjectFocusCard view={focus} /> : null}
            {list
              .filter((project) => project.id !== focus?.id)
              .map((project) => (
                <ProjectRow key={project.id} view={project} onQuickAction={setQuickProject} />
              ))}
          </div>
          <div className="hidden grid-cols-2 gap-3 md:grid lg:grid-cols-3">
            {list.map((project, index) => (
              <ProjectCard
                key={project.id}
                view={project}
                index={index}
                highlighted={highlightedId !== null && highlightedId === project.id}
                onQuickAction={setQuickProject}
              />
            ))}
          </div>
        </>
      );
    }
    return (
      <div className="grid gap-2 md:grid-cols-2">
        {list.map((project) => (
          <ProjectRow
            key={project.id}
            view={project}
            muted={key === "done"}
            onQuickAction={setQuickProject}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <TimeAllocationBar
        segments={allocation.segments}
        highlightedId={highlightedId}
        onHighlight={setHighlightedId}
      />

      {areas.length > 0 ? (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 no-scrollbar">
          <FilterPill label="All" active={areaFilter === "all"} onClick={() => setAreaFilter("all")} />
          {areas.map((area) => (
            <FilterPill
              key={area.id}
              label={area.name}
              color={area.color}
              active={areaFilter === area.id}
              onClick={() => setAreaFilter(area.id)}
            />
          ))}
          {hasUnassigned ? (
            <FilterPill label="No area" active={areaFilter === "none"} onClick={() => setAreaFilter("none")} />
          ) : null}
        </div>
      ) : null}

      {overLimit ? (
        <div
          className="rounded-xl px-4 py-3 text-[0.875rem]"
          style={{ background: "var(--accent-tint)", color: "var(--text)" }}
          role="status"
        >
          <strong>Now has {groups.now.length} projects.</strong> Three is the limit, so nothing new can
          join until some move out. Tap a project&apos;s ⋯ to park it, make it ongoing, or put it on the idea shelf.
        </div>
      ) : null}

      {BOARD_SECTIONS.map((section) => {
        const list = groups[section.key];
        if (section.key === "done") {
          if (list.length === 0) return null;
          return (
            <section key={section.key} className="space-y-2">
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setShowDone((value) => !value)}
                  className="text-[0.8125rem] font-medium transition-colors hover:underline [@media(pointer:coarse)]:min-h-[2.75rem]"
                  style={{ color: "var(--text-faint)" }}
                >
                  {showDone ? "Hide done" : `Show done (${list.length})`}
                </button>
              </div>
              {showDone ? sectionBody("done", list) : null}
            </section>
          );
        }
        // Empty sections other than Now stay out of the way.
        if (list.length === 0 && section.key !== "now") return null;
        return (
          <section key={section.key} className="space-y-2">
            <div className="flex items-baseline justify-between gap-3 px-0.5">
              <h2
                className="text-[0.6875rem] font-semibold uppercase tracking-wider"
                style={{ color: section.key === "now" ? "var(--text)" : "var(--text-faint)" }}
              >
                {section.title}
                {section.key === "now" ? (
                  <span className="ml-1.5 tabular" style={{ color: overLimit ? "var(--accent)" : "var(--text-faint)" }}>
                    {list.length} of {NOW_LIMIT}
                  </span>
                ) : (
                  <span className="ml-1.5 tabular" style={{ color: "var(--text-faint)" }}>{list.length}</span>
                )}
              </h2>
            </div>
            {list.length === 0 ? (
              <p className="px-0.5 py-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                {section.empty}
              </p>
            ) : (
              sectionBody(section.key, list)
            )}
          </section>
        );
      })}

      {quickProject ? (
        <QuickActionSheet
          view={quickProject}
          onClose={() => setQuickProject(null)}
          onEdit={(view) => {
            setQuickProject(null);
            setEditProject(view);
          }}
        />
      ) : null}

      {editProject ? (
        <EditProjectSheet
          project={toEditView(editProject)}
          areas={areas}
          open
          hideTrigger
          onOpenChange={(value) => {
            if (!value) setEditProject(null);
          }}
        />
      ) : null}
    </div>
  );
}

function FilterPill({
  label,
  color,
  active,
  onClick,
}: {
  label: string;
  color?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.8125rem] font-medium transition-colors [@media(pointer:coarse)]:min-h-[2.75rem]"
      style={{
        background: active ? "var(--text)" : "var(--bg-tint)",
        color: active ? "var(--bg-page)" : "var(--text-muted)",
      }}
    >
      {color ? (
        <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} aria-hidden />
      ) : null}
      {label}
    </button>
  );
}

/**
 * Bottom sheet of one-tap actions for a single project: change status, start a
 * timer, edit, or mark done. Mutations reuse the existing server actions —
 * status changes post a full project form so no other field is touched.
 */
function QuickActionSheet({
  view,
  onClose,
  onEdit,
}: {
  view: ProjectCardView;
  onClose: () => void;
  onEdit: (view: ProjectCardView) => void;
}) {
  useBodyScrollLock(true);
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [error, setError] = useState<string | null>(null);

  function setStatus(status: string) {
    const fd = new FormData();
    fd.set("id", view.id);
    fd.set("name", view.name);
    fd.set("areaId", view.areaId ?? "");
    fd.set("intent", view.intent ?? "");
    fd.set("status", status);
    fd.set("energyType", view.energyType);
    fd.set("timeBudgetHours", view.timeBudgetHours);
    fd.set("targetDate", view.targetDateValue);
    setError(null);
    startTransition(async () => {
      const result = await updateProjectAction(undefined, fd);
      if (result?.error) {
        setError(result.error);
        return;
      }
      onClose();
      router.refresh();
    });
  }

  function startTimer() {
    startTransition(async () => {
      await startProjectTimerAction(view.id);
      onClose();
      router.refresh();
    });
  }

  function markDone() {
    startTransition(async () => {
      await archiveProjectAction(view.id);
      onClose();
      router.refresh();
    });
  }

  return (
    <div className="calendar-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Actions for ${view.name}`}
        className="calendar-modal"
        onClick={(event) => event.stopPropagation()}
        style={{ opacity: pending ? 0.7 : 1 }}
      >
        <div className="flex items-center gap-2.5">
          <span
            className="inline-block h-3 w-3 shrink-0 rounded-full"
            style={{ background: momentumDotColor(view.momentum) }}
            aria-hidden
          />
          <h2 className="min-w-0 flex-1 truncate text-[1.0625rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
            {view.name}
          </h2>
          <button
            type="button"
            className="btn-icon h-8 w-8 rounded-full border"
            style={{ borderColor: "var(--border-faint)" }}
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* Status */}
        <p className="mt-5 text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
          Status
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {BOARD_STATUSES.map((value) => {
            const meta = boardStatusMeta(value);
            const selected = view.status === value;
            return (
              <button
                key={value}
                type="button"
                disabled={pending}
                onClick={() => setStatus(value)}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.8125rem] font-medium transition-colors [@media(pointer:coarse)]:min-h-[2.75rem]"
                style={{
                  background: selected ? meta.bg : "var(--bg-tint)",
                  color: selected ? meta.color : "var(--text-muted)",
                  boxShadow: selected ? `inset 0 0 0 1px ${meta.color}` : undefined,
                }}
              >
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: meta.color }} aria-hidden />
                {meta.label}
              </button>
            );
          })}
        </div>

        {error ? (
          <p className="mt-2 text-[0.8125rem]" style={{ color: "#ef4444" }} role="alert">
            {error}
          </p>
        ) : null}

        {/* Actions */}
        <div className="mt-5 space-y-1.5">
          <SheetAction icon="▶" label="Start timer" onClick={startTimer} disabled={pending} />
          <SheetAction icon="✎" label="Edit project" onClick={() => onEdit(view)} disabled={pending} />
          <SheetAction icon="✓" label="Mark done" onClick={markDone} disabled={pending} />
        </div>
      </div>
    </div>
  );
}

function SheetAction({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[2.75rem] w-full items-center gap-3 rounded-lg px-3 text-left text-[0.9375rem] font-medium transition-colors hover:bg-bg-hover disabled:opacity-50"
      style={{ color: "var(--text)" }}
    >
      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[0.8125rem]" style={{ background: "var(--bg-tint)", color: "var(--text-muted)" }} aria-hidden>
        {icon}
      </span>
      {label}
    </button>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <svg width="72" height="72" viewBox="0 0 72 72" fill="none" aria-hidden>
        <circle cx="36" cy="36" r="27" stroke="var(--border)" strokeWidth="2" />
        <circle cx="36" cy="36" r="3" fill="var(--accent)" />
        <path d="M36 17v6M36 49v6M17 36h6M49 36h6" stroke="var(--border)" strokeWidth="2" strokeLinecap="round" />
        <path d="M45 27L39 39l-12 6 6-12z" fill="var(--accent-tint)" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <h2 className="mt-5 text-[1.0625rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
        No projects yet
      </h2>
      <button
        type="button"
        className="btn-ink mt-4"
        onClick={() => openPageAdd("project")}
      >
        Create your first
      </button>
    </div>
  );
}
