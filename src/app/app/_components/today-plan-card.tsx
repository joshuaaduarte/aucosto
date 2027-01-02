"use client";

// The day's plan and calendar, on the hub, as one timeline.
//
// The plan is the one thing that should be readable without scrolling or
// navigating: it's what the morning nudge asked about, and each block is a
// one-tap timer start. When there's no plan it becomes a single prompt rather
// than another empty card.

import Link from "@/components/app-link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startPlannedBlockAction } from "../plan/actions";
import { setBlockFixedAction } from "./live-day-actions";
import { LiveShiftLine, type LiveShiftView } from "./live-shift-line";

import type { TimelineItem } from "../_lib/hub-now";
import { FitTasksCard } from "./fit-tasks-card";
import type { FitTasksView } from "./fit-tasks-view";

/** Fold the blocks behind you once there are more than this many. */
const EARLIER_FOLD_MIN = 2;

/** A plan block or a calendar event on today's timeline. */
export type HubPlanBlock = TimelineItem;

export function TodayPlanCard({
  blocks,
  runningLabel,
  canPlanToday,
  fit,
  live,
}: {
  /** The "running behind" line and the last shift's Undo, or null. */
  live?: LiveShiftView | null;
  blocks: HubPlanBlock[];
  runningLabel: string | null;
  /** Before the late-day cutoff — an empty plan is still worth shaping. */
  canPlanToday: boolean;
  /** "N Today tasks have no time yet": proposed slots, or null. */
  fit?: FitTasksView | null;
}) {
  // The fit line sits right under the plan, in the same spot whichever plan
  // shape shows, so its Undo survives the refresh that adds the blocks.
  const fitLine = fit && canPlanToday ? <FitTasksCard key={fit.day} plan={fit} variant="hub" /> : null;
  return (
    <div className="space-y-2">
      <PlanBody blocks={blocks} runningLabel={runningLabel} canPlanToday={canPlanToday} live={live ?? null} />
      {fitLine}
    </div>
  );
}

function PlanBody({
  blocks,
  runningLabel,
  canPlanToday,
  live,
}: {
  blocks: HubPlanBlock[];
  runningLabel: string | null;
  canPlanToday: boolean;
  live: LiveShiftView | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [showEarlier, setShowEarlier] = useState(false);

  function toggleFixed(block: HubPlanBlock) {
    startTransition(async () => {
      await setBlockFixedAction(block.id, !block.fixed);
      router.refresh();
    });
  }

  function start(block: HubPlanBlock) {
    startTransition(async () => {
      const formData = new FormData();
      formData.set("title", block.title);
      formData.set("blockId", block.id);
      await startPlannedBlockAction(formData);
      router.refresh();
    });
  }

  // Nothing planned, or the day is over: offer to shape the next one.
  if (blocks.length === 0 || (!canPlanToday && blocks.every((block) => block.past))) {
    return (
      <>
      {live ? <LiveShiftLine view={live} /> : null}
      <section
        className="fade-in flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
        style={{
          background: "var(--bg-page)",
          borderColor: "var(--border)",
        }}
      >
        <div className="min-w-0">
          <p
            className="text-[0.6875rem] font-semibold uppercase tracking-wider"
            style={{ color: "var(--text-faint)" }}
          >
            {canPlanToday ? "Today" : "Tomorrow"}
          </p>
          <p
            className="mt-0.5 text-[0.8125rem]"
            style={{ color: "var(--text-muted)" }}
          >
            {canPlanToday
              ? "No blocks yet — name two or three."
              : "Set tomorrow up before bed."}
          </p>
        </div>
        <Link href="/app/plan" className="btn-ink h-9 shrink-0 px-3.5 text-[0.8125rem]">
          {canPlanToday ? "Shape the day" : "Plan tomorrow"}
        </Link>
      </section>
      </>
    );
  }

  const doneCount = blocks.filter((block) => block.done).length;
  // Blocks already behind you fold away so the next thing sits at the top;
  // a short day shows whole.
  const isBehind = (block: HubPlanBlock) =>
    (block.past && !block.inProgress && !(block.kind === "plan" && runningLabel === block.title)) ||
    block.done ||
    block.deferred;
  const firstAhead = blocks.findIndex((block) => !isBehind(block));
  const earlierCount = firstAhead === -1 ? 0 : firstAhead;
  const foldEarlier = earlierCount > EARLIER_FOLD_MIN && !showEarlier;
  const isRunning = (block: HubPlanBlock) =>
    block.inProgress || (block.kind === "plan" && runningLabel === block.title);
  // The one block that leads the card: what's running, else what's next.
  const hero =
    blocks.find((block) => isRunning(block) && !block.done && !block.deferred) ??
    (firstAhead === -1 ? null : blocks[firstAhead]!);
  const shown = (foldEarlier ? blocks.slice(earlierCount) : blocks).filter((block) => block.id !== hero?.id);
  return (
    <section
      className="fade-in rounded-xl border px-4 py-3"
      style={{
        background: "var(--bg-page)",
        borderColor: "var(--border)",
      }}
      data-testid="today-plan"
    >
      <div className="flex items-center justify-between gap-3">
        <p
          className="text-[0.6875rem] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-faint)" }}
        >
          Today
          {doneCount > 0 ? (
            <span className="ml-2 normal-case tracking-normal tabular">
              {doneCount} of {blocks.length} done
            </span>
          ) : null}
        </p>
        <Link
          href="/app/plan"
          className="shrink-0 text-[0.75rem] font-medium"
          style={{ color: canPlanToday ? "var(--text-faint)" : "var(--accent-strong)" }}
        >
          {/* In the evening the plan page opens on tomorrow. */}
          {canPlanToday ? "Edit" : "Plan tomorrow"}
        </Link>
      </div>

      {live ? <LiveShiftLine view={live} variant="inline" /> : null}

      {hero ? (
        <NowHero
          block={hero}
          running={isRunning(hero)}
          pending={pending}
          onStart={() => start(hero)}
          onToggleFixed={() => toggleFixed(hero)}
        />
      ) : null}

      {earlierCount > EARLIER_FOLD_MIN ? (
        <button
          type="button"
          className="mt-2 flex h-8 w-full items-center gap-1.5 text-left text-[0.75rem]"
          style={{ color: "var(--text-faint)" }}
          onClick={() => setShowEarlier((open) => !open)}
          aria-expanded={showEarlier}
        >
          <span aria-hidden="true">{showEarlier ? "▾" : "▸"}</span>
          {showEarlier ? "Hide earlier" : `${earlierCount} earlier`}
        </button>
      ) : null}
      <ul className={earlierCount > EARLIER_FOLD_MIN ? "space-y-1" : "mt-2 space-y-1"}>
        {shown.map((block) => {
          const running =
            block.inProgress || (block.kind === "plan" && runningLabel === block.title);
          // Worked or done blocks are behind you, like ended ones.
          const behind = (block.past && !running) || block.done || block.deferred;
          const isNext =
            !behind &&
            blocks.find((b) => !((b.past && !b.inProgress) || b.done || b.deferred))?.id === block.id;
          const moved = block.change === "shift" || block.change === "shorten";
          return (
            <li key={block.id} className="flex items-center gap-3 py-1">
              <span className="w-[4.5rem] shrink-0 leading-tight">
                <span
                  className="block text-[0.8125rem] tabular"
                  style={{
                    color: isNext || moved ? "var(--text)" : behind ? "var(--text-faint)" : "var(--text-muted)",
                    fontWeight: isNext ? 600 : 400,
                  }}
                >
                  {block.change === "tomorrow" ? "Tomorrow" : block.timeLabel}
                </span>
                {block.plannedLabel || block.change === "tomorrow" ? (
                  <span className="block text-[0.6875rem] tabular" style={{ color: "var(--text-faint)" }}>
                    plan {block.plannedLabel ?? block.timeLabel}
                  </span>
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className="line-clamp-2 text-[0.875rem] leading-snug"
                  style={{
                    color: behind ? "var(--text-faint)" : "var(--text)",
                    textDecoration: behind && !block.deferred ? "line-through" : undefined,
                  }}
                >
                  {block.title}
                </span>
                {running && block.progress ? <RunningBar progress={block.progress} /> : null}
              </span>
              {!behind && (block.fixed || block.canToggleFixed) ? (
                <FixedPin
                  fixed={block.fixed}
                  title={block.title}
                  disabled={pending || !block.canToggleFixed}
                  onToggle={() => toggleFixed(block)}
                />
              ) : null}
              {block.deferred ? (
                <span className="shrink-0 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                  Moved to tomorrow
                </span>
              ) : block.done ? (
                <span
                  className="shrink-0 text-[0.75rem] tabular"
                  style={{ color: "var(--text-faint)" }}
                >
                  {block.workLabel ? `✓ ${block.workLabel}` : "✓ Done"}
                </span>
              ) : block.past ? null : running ? (
                <span
                  className="shrink-0 text-[0.75rem] font-medium"
                  style={{ color: "var(--accent-strong)" }}
                >
                  Running
                </span>
              ) : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => start(block)}
                  className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
                >
                  Start
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The block that matters now, large: what's running (with how far along it
 * is and when it should end) or, when nothing runs, what's next and a Start
 * button. Tiimo and Structured make "now" the biggest thing on the screen;
 * the rest of the day sits under it at normal size.
 */
function NowHero({
  block,
  running,
  pending,
  onStart,
  onToggleFixed,
}: {
  block: HubPlanBlock;
  running: boolean;
  pending: boolean;
  onStart: () => void;
  onToggleFixed: () => void;
}) {
  const label = running ? "Now" : "Next";
  return (
    <div
      className="-mx-4 mt-2 border-y px-4 py-3"
      style={{ borderColor: "var(--border-faint)", background: "var(--bg-tint)" }}
      data-testid="today-now"
    >
      <p className="text-[0.75rem] tabular" style={{ color: "var(--text-faint)" }}>
        <span
          className="font-semibold uppercase tracking-wider"
          style={{ color: running ? "var(--accent-strong)" : "var(--text-faint)" }}
        >
          {label}
        </span>
        {" · "}
        {block.change === "tomorrow" ? "Tomorrow" : block.timeLabel}
        {block.plannedLabel ? ` (plan ${block.plannedLabel})` : ""}
      </p>
      <div className="mt-1 flex items-center gap-3">
        <p
          className="min-w-0 flex-1 text-[1.125rem] font-semibold leading-snug sm:text-[1.25rem]"
          style={{ color: "var(--text)", letterSpacing: "-0.01em" }}
        >
          {block.title}
        </p>
        {block.fixed || block.canToggleFixed ? (
          <FixedPin
            fixed={block.fixed}
            title={block.title}
            disabled={pending || !block.canToggleFixed}
            onToggle={onToggleFixed}
          />
        ) : null}
        {running ? (
          <span
            className="shrink-0 rounded-full px-2.5 py-1 text-[0.75rem] font-medium"
            style={{ background: "var(--accent-tint)", color: "var(--accent-strong)" }}
          >
            Running
          </span>
        ) : block.past ? null : (
          <button
            type="button"
            disabled={pending}
            onClick={onStart}
            className="btn-ink h-9 shrink-0 px-4 text-[0.8125rem]"
          >
            Start
          </button>
        )}
      </div>
      {running && block.progress ? <RunningBar progress={block.progress} /> : null}
    </div>
  );
}

/** A pin: filled when the block is fixed and never moved by a shift. */
function FixedPin({
  fixed,
  title,
  disabled,
  onToggle,
}: {
  fixed: boolean;
  title: string;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={fixed}
      aria-label={fixed ? `${title} is fixed. Tap to let it move.` : `${title} can move. Tap to fix its time.`}
      title={fixed ? "Fixed: stays at this time" : "Flexible: can move if the day slips"}
      className="btn-icon h-8 w-8 shrink-0"
      style={{ color: fixed ? "var(--accent-strong)" : "var(--text-faint)", opacity: fixed ? 1 : 0.55 }}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M5.5 1.5h5l-.6 4.2 2.3 2.4v1.4H8.6V14L8 15.2 7.4 14V9.5H3.8V8.1l2.3-2.4z"
          fill={fixed ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** How far the running block is toward when it is expected to end. */
function RunningBar({ progress }: { progress: { startIso: string; endIso: string; endLabel: string } }) {
  const start = new Date(progress.startIso).getTime();
  const end = new Date(progress.endIso).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const share = now === null || end <= start ? 0 : Math.min(1, Math.max(0, (now - start) / (end - start)));
  const over = now !== null && now >= end;
  return (
    <span className="mt-1 flex items-center gap-2">
      <span
        className="h-1 flex-1 overflow-hidden rounded-full"
        style={{ background: "var(--bg-tint)" }}
        aria-hidden="true"
      >
        <span
          className="block h-full rounded-full"
          style={{
            width: `${Math.round(share * 100)}%`,
            background: over ? "var(--attention)" : "var(--accent)",
          }}
        />
      </span>
      <span className="shrink-0 text-[0.6875rem] tabular" style={{ color: "var(--text-faint)" }}>
        {over ? "past its usual end" : `to about ${progress.endLabel}`}
      </span>
    </span>
  );
}
