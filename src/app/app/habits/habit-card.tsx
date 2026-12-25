"use client";

// Compact habit card: one-tap logging is the whole point.
//   check   → ✓ Done (instant, with a pop animation)
//   count   → +1 tap counter (water-style), shows today's count
//   minutes → Start timer as the primary path; custom log in details
// Streak is the hero number. Tapping the card opens the detail modal
// (history, stats, schedule, edit, archive).

import { useState, useTransition } from "react";
import { categoryColor } from "@/lib/time-categories";
import { splitLeadingEmoji } from "@/lib/habit-templates";
import {
  formatHabitQuantity,
  habitStrengthLabel,
  type HabitGoalUnit,
} from "@/lib/habits";
import type { HabitSummary } from "@/lib/services/habits";
import {
  quickLogHabitAction,
  salvageHabitAction,
  startHabitTimerAction,
  undoQuickLogHabitAction,
} from "./actions";
import { NOT_SAVED, showToast } from "../_components/app-toast";
import { HabitDetailModal } from "./_components/habit-detail-modal";
import { LogProgressModal } from "./_components/log-progress-modal";

// Done-today chip: still tappable — opens the detail modal so a finished
// habit can be edited (add more) or undone, not locked away for the day.
export function DoneHabitChip({ habit }: { habit: HabitSummary }) {
  const [detailOpen, setDetailOpen] = useState(false);
  const { emoji, rest } = splitLeadingEmoji(habit.title);
  return (
    <>
      <button
        type="button"
        onClick={() => setDetailOpen(true)}
        className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.75rem] font-medium transition-colors hover:bg-bg-hover"
        style={{ background: "var(--bg-tint)", color: "var(--text-muted)" }}
        title="Tap to view, edit, or undo today's log"
      >
        <span className="min-w-0 truncate">
          {emoji ? `${emoji} ` : ""}
          {rest}
        </span>{" "}
        ✓
      </button>
      {detailOpen ? (
        <HabitDetailModal habit={habit} onClose={() => setDetailOpen(false)} />
      ) : null}
    </>
  );
}

export function HabitCard({ habit }: { habit: HabitSummary }) {
  const [detailOpen, setDetailOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [logPending, startLogTransition] = useTransition();
  const [timerPending, startTimerTransition] = useTransition();
  const { emoji, rest } = splitLeadingEmoji(habit.title);
  const color = categoryColor(habit.bucket ?? "habit");
  const goalUnit = habit.goalUnit as HabitGoalUnit;
  const isWeekly = habit.cadence === "weekly";
  const progress = isWeekly ? habit.progressThisWeek : habit.progressToday;
  const done = isWeekly ? habit.completedThisWeek : habit.completedToday;
  const last7 = habit.recentDays.slice(-7);
  const streak = Math.max(habit.currentStreak, habit.keptAliveStreak);
  const adherence = habit.weekAdherence;
  const atRisk =
    habit.streakAtRisk && streak > 0 && !done && !habit.archivedAt && (isWeekly || habit.dueToday);
  const canSave = !habit.archivedAt && !done && habit.needsSaveToday && Boolean(habit.salvageLabel);
  // One short line under the name. A run that ended shows strength, not a
  // big 0: a broken streak pointed out lowers motivation more than none.
  const statusParts: string[] = [];
  if (streak > 0) {
    statusParts.push(`${streak > 1 ? "🔥 " : ""}${streak} ${isWeekly ? "wk" : streak === 1 ? "day" : "days"}`);
  } else if (habit.longestStreak > 0) {
    statusParts.push(`${habitStrengthLabel(habit.strength)} ${habit.strength}%`);
  }
  if (adherence.dueDays > 0) statusParts.push(`${adherence.ranDays} of ${adherence.dueDays}`);
  if (!done && goalUnit === "minutes" && progress > 0) {
    statusParts.push(`${formatHabitQuantity(progress, goalUnit)} so far`);
  } else if (goalUnit === "minutes" && done) {
    statusParts.push(formatHabitQuantity(progress, goalUnit));
  }
  if (statusParts.length === 0) statusParts.push(habit.cadence !== "daily" ? habit.cadenceLabel : habit.dayPartLabel);
  const statusLine = statusParts.join(" · ");

  const quickLog = (quantity?: number) => {
    if (logPending) return;
    startLogTransition(async () => {
      const formData = new FormData();
      formData.set("id", habit.id);
      if (quantity) formData.set("quantity", String(quantity));
      try {
        const logged = await quickLogHabitAction(formData);
        if (logged) {
          showToast({
            message: goalUnit === "count" ? `${rest}: +${quantity ?? 1}` : `Done: ${rest}`,
            onUndo: () => undoQuickLogHabitAction({ id: habit.id, loggedAt: logged.loggedAt }),
          });
        }
      } catch {
        showToast({ message: NOT_SAVED });
      }
    });
  };

  return (
    <>
      <li
        className="rounded-[0.9rem] border px-3 py-2.5 sm:px-4"
        style={{
          borderColor: "var(--border-faint)",
          background: "var(--bg-page)",
          borderLeft: `3px solid ${color}`,
          opacity: habit.archivedAt ? 0.6 : 1,
        }}
      >
        {/* One row: who it is and how it is going on the left (tap for
            details), the one action on the right. Strength, history and
            the cue live in the detail sheet. */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setDetailOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            title="History, schedule and edit"
          >
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[1rem]"
              style={{ background: `color-mix(in srgb, ${color} 16%, var(--bg-page))` }}
              aria-hidden
            >
              {emoji ?? "•"}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className="block truncate text-[0.92rem] font-semibold tracking-tight"
                style={{ color: "var(--text)" }}
              >
                {rest}
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[0.7rem]" style={{ color: "var(--text-faint)" }}>
                <span className="flex shrink-0 items-center gap-[3px]" aria-hidden>
                  {last7.map((day) => (
                    <span
                      key={day.dateKey}
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        background: day.completed
                          ? color
                          : day.keptAlive
                            ? "var(--accent)"
                            : day.due
                              ? "var(--bg-tint-strong)"
                              : "transparent",
                        border: day.due || day.completed || day.keptAlive ? "none" : "1px solid var(--border-faint)",
                      }}
                    />
                  ))}
                </span>
                <span className="min-w-0 truncate tabular">{statusLine}</span>
              </span>
            </span>
          </button>

          {!habit.archivedAt ? (
            <div className="flex shrink-0 items-center gap-1.5">
              {done ? (
                <span
                  key={`done-${progress}`}
                  className="habit-pop inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[0.78rem] font-semibold"
                  style={{
                    background: `color-mix(in srgb, ${color} 18%, var(--bg-page))`,
                    color: "var(--text)",
                  }}
                >
                  ✓ Done
                </span>
              ) : goalUnit === "count" ? (
                <>
                  <span
                    key={`count-${progress}`}
                    className="habit-pop tabular text-[0.78rem] font-semibold"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {progress.toLocaleString()}/{habit.targetCount.toLocaleString()}
                  </span>
                  {/* Big targets (steps) get a bulk-entry modal — tapping
                      +1 ten thousand times is nobody's habit. */}
                  {habit.targetCount > 20 ? (
                    <button
                      type="button"
                      onClick={() => setLogOpen(true)}
                      className="btn-ink h-9 rounded-full px-4 text-[0.8125rem]"
                    >
                      Log
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={logPending}
                      onClick={() => quickLog(1)}
                      className="btn-ink h-9 rounded-full px-4 text-[0.8125rem]"
                    >
                      {logPending ? "…" : "+1"}
                    </button>
                  )}
                </>
              ) : goalUnit === "minutes" ? (
                <button
                  type="button"
                  disabled={timerPending}
                  onClick={() =>
                    startTimerTransition(async () => {
                      const formData = new FormData();
                      formData.set("id", habit.id);
                      try {
                        await startHabitTimerAction(formData);
                      } catch {
                        showToast({ message: NOT_SAVED });
                      }
                    })
                  }
                  className="btn-ink h-9 rounded-full px-4 text-[0.8125rem]"
                >
                  {timerPending
                    ? "Starting…"
                    : `▶ ${habit.defaultDurationMinutes ?? habit.targetCount}m`}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={logPending}
                  onClick={() => quickLog()}
                  className="btn-ink h-9 rounded-full px-4 text-[0.8125rem]"
                >
                  {logPending ? "✓ …" : "✓ Done"}
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setDetailOpen(true)}
              className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
            >
              Restore or delete
            </button>
          )}
        </div>

        {/* Second line only when there is something to act on: a streak
            about to end, or a smaller version that still counts. */}
        {atRisk || canSave ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 pl-[2.625rem]">
            {atRisk ? (
              <p className="text-[0.72rem] font-medium" style={{ color: "var(--accent-strong)" }} data-testid="streak-at-risk">
                {isWeekly
                  ? `Missed last week. Do it this week to keep ${streak}.`
                  : `Missed last time. Do it today to keep ${streak === 1 ? "going" : `${streak} days`}.`}
              </p>
            ) : null}
            {canSave ? (
              <form action={salvageHabitAction} className="contents">
                <input type="hidden" name="id" value={habit.id} />
                <input type="hidden" name="mode" value={habit.fallbackTitle ? "fallback" : "recovery"} />
                <input
                  type="hidden"
                  name="notes"
                  value={habit.fallbackTitle ?? habit.rescuePrompt ?? "Recovery logged."}
                />
                <button
                  className="btn-ghost h-8 rounded-full px-2.5 text-[0.75rem]"
                  style={{ color: "var(--accent-strong)" }}
                  type="submit"
                  title="Smallest good move — keeps the streak alive"
                >
                  Or just: {habit.fallbackTitle ?? "recovery"}
                </button>
              </form>
            ) : null}
          </div>
        ) : null}
      </li>

      {detailOpen ? <HabitDetailModal habit={habit} onClose={() => setDetailOpen(false)} /> : null}
      {logOpen ? <LogProgressModal habit={habit} onClose={() => setLogOpen(false)} /> : null}
    </>
  );
}
