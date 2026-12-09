"use client";

// "Did this happen?" — ended calendar events, place visits, Apple Health
// sessions and phone-detected drives / walks waiting to become time entries.
// One tap logs an event with its own times (linked to the event), "Different
// times" logs what really happened (and counts toward learned durations),
// "Skip" remembers it didn't happen. Shown on the hub and the Time page.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { wallClockWindow } from "@/lib/wall-clock";
import {
  confirmEventAtTimesAction,
  confirmEventsAction,
  confirmTaskCloseAction,
  dismissTaskCloseAction,
  skipEventAction,
} from "./confirm-events-actions";

/** Tracked work that looks like an open Today task: "Done with …?" */
export type TaskCloseRow = {
  taskId: string;
  taskTitle: string;
  trackedLabel: string;
  minutes: number;
};

export type ConfirmRow = {
  id: string;
  title: string;
  /** Pre-formatted local range, e.g. "9:00–9:30 AM · Yesterday". */
  when: string;
  minutes: number;
  linked: boolean;
  /** Drafted from arrive/leave signals at a place, not from the calendar. */
  fromPlace?: boolean;
  /** A workout or meditation the iPhone app read from Apple Health. */
  fromHealth?: boolean;
  /** Drive / walk / ride read from the iPhone's motion history. */
  fromMotion?: boolean;
  /** Entries running across a phone-detected trip: logging it takes its minutes out of them. */
  carves?: string;
  /** The event's own window, for "Different times" (calendar rows only). */
  startsAtIso?: string;
  endsAtIso?: string;
  /**
   * When the phone saw this planned block happen (a drive during "Commute"):
   * "Log it" logs the block at these times instead of the plan's.
   */
  actual?: { startsAtIso: string; endsAtIso: string; when: string; minutes: number };
};

const pad = (value: number) => String(value).padStart(2, "0");
/** Browser-local "YYYY-MM-DD" and "HH:mm" for an ISO time. */
function localParts(iso: string) {
  const date = new Date(iso);
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

function DifferentTimes({
  row,
  onDone,
  onCancel,
}: {
  row: ConfirmRow & { startsAtIso: string; endsAtIso: string };
  onDone: (error: string | null) => void;
  onCancel: () => void;
}) {
  const start = localParts(row.startsAtIso);
  const [from, setFrom] = useState(start.time);
  const [to, setTo] = useState(localParts(row.endsAtIso).time);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = () => {
    const window = wallClockWindow(start.date, from, to);
    if (!window) {
      setError("Add a start and an end.");
      return;
    }
    setSaving(true);
    setError(null);
    confirmEventAtTimesAction({
      id: row.id,
      startedAtIso: window.startsAt.toISOString(),
      endedAtIso: window.endsAt.toISOString(),
    })
      .then((result) => {
        if (!result.ok) {
          setError(result.error);
          setSaving(false);
        } else {
          onDone(null);
        }
      })
      .catch(() => {
        setError("Could not log those times.");
        setSaving(false);
      });
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1.5 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        From
        <input
          type="time"
          className="field h-8 w-[7.5rem] px-2 text-[0.8125rem]"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
      </label>
      <label className="flex items-center gap-1.5 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        to
        <input
          type="time"
          className="field h-8 w-[7.5rem] px-2 text-[0.8125rem]"
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
      </label>
      <button type="button" className="btn-ink h-8 px-3 text-[0.75rem]" disabled={saving} onClick={save}>
        {saving ? "Logging…" : "Log these times"}
      </button>
      <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={onCancel}>
        Cancel
      </button>
      {error ? (
        <p className="w-full text-[0.75rem]" role="alert" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

export function ConfirmEventsCard({
  rows,
  taskRows = [],
}: {
  rows: ConfirmRow[];
  taskRows?: TaskCloseRow[];
}) {
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [closedTasks, setClosedTasks] = useState<Set<string>>(() => new Set());
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // No transition around the refresh: on the hub it never settles, which
  // left every other button disabled after the first tap.

  const visible = rows.filter((row) => !hidden.has(row.id));
  const visibleTasks = taskRows.filter((row) => !closedTasks.has(row.taskId));
  if (visible.length === 0 && visibleTasks.length === 0 && !note) return null;

  const answerTask = (row: TaskCloseRow, done: boolean) => {
    setClosedTasks((current) => new Set([...current, row.taskId]));
    setNote(null);
    (done ? confirmTaskCloseAction(row.taskId) : dismissTaskCloseAction(row.taskId))
      .then((result) => {
        if (!result.ok) {
          setClosedTasks((current) => {
            const next = new Set(current);
            next.delete(row.taskId);
            return next;
          });
          setNote(result.error);
        } else {
          setNote(done ? `Marked “${row.taskTitle}” done.` : "OK, it stays open.");
        }
        router.refresh();
      })
      .catch(() => setNote("Could not save that."));
  };

  const hide = (ids: string[]) =>
    setHidden((current) => new Set([...current, ...ids]));

  const log = (ids: string[]) => {
    hide(ids);
    setNote(null);
    // Planned blocks the phone saw happen are logged at the phone's times.
    const withActual = rows.filter((row) => ids.includes(row.id) && row.actual);
    const plain = ids.filter((id) => !withActual.some((row) => row.id === id));
    const actualRuns = withActual.map((row) =>
      confirmEventAtTimesAction({
        id: row.id,
        startedAtIso: row.actual!.startsAtIso,
        endedAtIso: row.actual!.endsAtIso,
      }).then((result): number => (result.ok ? 1 : 0)),
    );
    const plainRun = plain.length > 0 ? confirmEventsAction(plain) : Promise.resolve(null);
    Promise.all([plainRun, Promise.all(actualRuns)])
      .then(([result, actuals]) => {
        if (result && !result.ok) {
          setNote(result.error);
        } else {
          const logged = (result?.logged ?? 0) + actuals.reduce((sum, ok) => sum + ok, 0);
          const failed = (result?.failed ?? 0) + actuals.filter((ok) => ok === 0).length;
          setNote(
            failed > 0
              ? `Logged ${logged}; ${failed} couldn't be logged.`
              : `Logged ${logged} as time.`,
          );
        }
        router.refresh();
      })
      .catch(() => setNote("Could not log that."));
  };

  const skip = (id: string) => {
    hide([id]);
    skipEventAction(id)
      .then(() => router.refresh())
      .catch(() => setNote("Could not skip that."));
  };

  return (
    <section
      id="confirm"
      className="fade-in-delay-1 rounded-lg border px-4 py-3.5"
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
            Did these happen?
          </p>
          <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {visible.length > 0
              ? "Tap to log them as time. No timers needed."
              : "You tracked time on these. Nothing closes until you say so."}
          </p>
        </div>
        {visible.length > 1 ? (
          <button
            type="button"
            className="btn-ghost text-[0.8125rem]"
            onClick={() => log(visible.map((row) => row.id))}
          >
            Log all {visible.length}
          </button>
        ) : null}
      </div>

      {visibleTasks.length > 0 ? (
        <ul className="mt-3 divide-y" style={{ borderColor: "var(--border-faint)" }}>
          {visibleTasks.map((row) => (
            <li key={row.taskId} className="flex items-center justify-between gap-3 py-2" data-testid="task-close-row">
              <p className="min-w-0 text-[0.875rem]" style={{ color: "var(--text)" }}>
                <span style={{ color: "var(--text-muted)" }}>
                  Tracked {formatMinutes(row.minutes)} on “{row.trackedLabel}”.
                </span>{" "}
                Done with “{row.taskTitle}”?
              </p>
              <div className="flex shrink-0 gap-1.5">
                <button type="button" className="btn-ink h-8 px-3 text-[0.75rem]" onClick={() => answerTask(row, true)}>
                  Done
                </button>
                <button
                  type="button"
                  className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                  onClick={() => answerTask(row, false)}
                >
                  Not yet
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {visible.length > 0 ? (
        <ul className="mt-3 divide-y" style={{ borderColor: "var(--border-faint)" }}>
          {visible.map((row) => (
            <li key={row.id} className="py-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[0.875rem]" style={{ color: "var(--text)" }}>
                    {row.title}
                  </p>
                  <p className="text-[0.75rem] tabular" style={{ color: "var(--text-faint)" }}>
                    {row.when} · {formatMinutes(row.minutes)}
                    {row.linked ? " · linked calendar" : ""}
                    {row.fromPlace ? " · from your location" : ""}
                    {row.fromHealth ? " · from Apple Health" : ""}
                    {row.fromMotion ? " · from your phone (est.)" : ""}
                  </p>
                  {row.carves ? (
                    <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                      Logging it takes these minutes out of {row.carves}.
                    </p>
                  ) : null}
                  {row.actual ? (
                    <p className="text-[0.75rem] tabular" style={{ color: "var(--text-muted)" }}>
                      Your phone saw {row.actual.when} · {formatMinutes(row.actual.minutes)} (est.)
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    className="btn-ink h-8 px-3 text-[0.75rem]"
                    onClick={() => log([row.id])}
                  >
                    Log it
                  </button>
                  <button
                    type="button"
                    className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                    onClick={() => skip(row.id)}
                    aria-label={`${row.title} didn't happen`}
                  >
                    Skip
                  </button>
                </div>
              </div>
              {row.startsAtIso && row.endsAtIso ? (
                editing === row.id ? (
                  <DifferentTimes
                    row={{
                      ...row,
                      startsAtIso: row.actual?.startsAtIso ?? row.startsAtIso,
                      endsAtIso: row.actual?.endsAtIso ?? row.endsAtIso,
                    }}
                    onCancel={() => setEditing(null)}
                    onDone={() => {
                      setEditing(null);
                      hide([row.id]);
                      setNote(`Logged ${row.title} with your times.`);
                      router.refresh();
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="mt-1 text-[0.75rem] underline-offset-2 hover:underline"
                    style={{ color: "var(--text-muted)" }}
                    onClick={() => setEditing(row.id)}
                  >
                    Different times?
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {note ? (
        <p className="mt-2 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </section>
  );
}
