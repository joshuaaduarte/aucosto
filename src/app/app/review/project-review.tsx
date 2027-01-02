"use client";

// The weekly review's projects step: each project in Now, its hours against
// the weekly budget, its next step (change it in place), and a home slot to
// book for the week ahead.

import { useState, useTransition } from "react";
import Link from "@/components/app-link";
import { useRouter } from "next/navigation";
import { wallClockWindow } from "@/lib/wall-clock";
import type { ProjectReviewRow } from "@/lib/weekly-review";
import { bookProjectSlot, setProjectNextStep } from "./actions";

function hours(minutes: number): string {
  if (minutes === 0) return "0h";
  const h = minutes / 60;
  return `${h >= 10 ? Math.round(h) : Math.round(h * 10) / 10}h`;
}

export function ProjectReview({
  rows,
  days,
  nextWeekLabel,
}: {
  rows: ProjectReviewRow[];
  days: Array<{ value: string; label: string }>;
  nextWeekLabel: string;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
        Nothing is in Now. Pick up to three projects on the{" "}
        <Link href="/app/projects" className="underline underline-offset-2">
          Projects board
        </Link>{" "}
        to give the week a direction.
      </p>
    );
  }
  return (
    <ul className="space-y-4">
      {rows.map((row) => (
        <ProjectReviewItem key={row.id} row={row} days={days} nextWeekLabel={nextWeekLabel} />
      ))}
    </ul>
  );
}

function ProjectReviewItem({
  row,
  days,
  nextWeekLabel,
}: {
  row: ProjectReviewRow;
  days: Array<{ value: string; label: string }>;
  nextWeekLabel: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editingStep, setEditingStep] = useState(!row.nextStep);
  const [stepText, setStepText] = useState("");
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const share = row.budgetMinutes ? Math.min(1, row.minutes / row.budgetMinutes) : 0;

  function saveStep() {
    setError(null);
    startTransition(async () => {
      const result = await setProjectNextStep({ projectId: row.id, title: stepText });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setStepText("");
      setEditingStep(false);
      router.refresh();
    });
  }

  function bookSlot(form: HTMLFormElement) {
    const read = (name: string) =>
      (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null)?.value ?? "";
    const window = wallClockWindow(read("date"), read("start"), read("end"));
    if (!window) {
      setError("Pick a day and times.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await bookProjectSlot({
        projectId: row.id,
        startsAtIso: window.startsAt.toISOString(),
        endsAtIso: window.endsAt.toISOString(),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setBooking(false);
      router.refresh();
    });
  }

  return (
    <li className="space-y-2" style={{ opacity: pending ? 0.7 : 1 }}>
      <div className="flex items-baseline justify-between gap-3">
        <Link
          href={`/app/projects/${row.id}`}
          className="min-w-0 truncate text-[0.9375rem] font-semibold hover:underline"
          style={{ color: "var(--text)" }}
        >
          {row.name}
        </Link>
        <span className="shrink-0 text-[0.8125rem] tabular-nums" style={{ color: "var(--text-muted)" }}>
          {hours(row.minutes)}
          {row.budgetMinutes ? (
            <span style={{ color: "var(--text-faint)" }}> of {hours(row.budgetMinutes)} budget</span>
          ) : (
            <span style={{ color: "var(--text-faint)" }}> logged</span>
          )}
        </span>
      </div>
      {row.budgetMinutes ? (
        <div className="h-[6px] overflow-hidden rounded-full" style={{ background: "var(--bg-tint-strong)" }}>
          {row.minutes > 0 ? (
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.max(4, share * 100)}%`, background: "var(--accent)" }}
            />
          ) : null}
        </div>
      ) : null}

      {/* Next step */}
      {editingStep ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            saveStep();
          }}
        >
          <input
            aria-label={`Next step for ${row.name}`}
            className="field min-w-0 flex-1"
            placeholder={row.nextStep ? "The new next step" : "What's the next concrete step?"}
            value={stepText}
            maxLength={200}
            onChange={(event) => setStepText(event.target.value)}
          />
          <button type="submit" className="btn-ink shrink-0" disabled={pending || !stepText.trim()}>
            Save
          </button>
          {row.nextStep ? (
            <button type="button" className="btn-ghost shrink-0" onClick={() => setEditingStep(false)}>
              Cancel
            </button>
          ) : null}
        </form>
      ) : (
        <p className="flex items-baseline gap-2 text-[0.875rem]" style={{ color: "var(--text)" }}>
          <span aria-hidden style={{ color: "var(--text-ghost)" }}>
            ▸
          </span>
          <span className="min-w-0 flex-1">{row.nextStep}</span>
          <button
            type="button"
            className="shrink-0 text-[0.75rem] underline underline-offset-2 [@media(pointer:coarse)]:min-h-[2.75rem]"
            style={{ color: "var(--text-muted)" }}
            onClick={() => setEditingStep(true)}
          >
            Change
          </button>
        </p>
      )}

      {/* Home slots for the week ahead */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        <span>
          {row.slotCount > 0
            ? `${row.slotCount} ${row.slotCount === 1 ? "slot" : "slots"} (${hours(row.slotMinutes)}) booked for ${nextWeekLabel}`
            : `No slot booked for ${nextWeekLabel}`}
        </span>
        {!booking ? (
          <button
            type="button"
            className="underline underline-offset-2 [@media(pointer:coarse)]:min-h-[2.75rem]"
            onClick={() => setBooking(true)}
          >
            Book a slot
          </button>
        ) : null}
      </div>
      {booking ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            bookSlot(event.currentTarget);
          }}
        >
          <select name="date" className="field w-auto" aria-label="Day" defaultValue={days[0]?.value}>
            {days.map((day) => (
              <option key={day.value} value={day.value}>
                {day.label}
              </option>
            ))}
          </select>
          <input name="start" type="time" className="field w-auto" aria-label="Start" defaultValue="19:00" />
          <input name="end" type="time" className="field w-auto" aria-label="End" defaultValue="20:00" />
          <button type="submit" className="btn-ink" disabled={pending}>
            Book
          </button>
          <button type="button" className="btn-ghost" onClick={() => setBooking(false)}>
            Cancel
          </button>
        </form>
      ) : null}

      {row.flags.length > 0 ? (
        <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {row.flags.join(" · ")}
        </p>
      ) : null}
      {error ? (
        <p className="text-[0.8125rem]" style={{ color: "#ef4444" }} role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}
