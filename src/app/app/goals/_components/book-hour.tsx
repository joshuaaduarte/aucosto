"use client";

// One small choice for the goal that is furthest behind: an hour for it, in
// one of up to three open slots.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { bookGoalHour, undoGoalHour } from "../actions";

export type SlotChoice = { iso: string; label: string };

export function BookHour({ goalName, title, slots }: { goalName: string; title: string; slots: SlotChoice[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [booked, setBooked] = useState<{ id: string; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (booked) {
    return (
      <p className="flex flex-wrap items-center gap-3 text-[0.875rem]" style={{ color: "var(--text)" }} role="status">
        Booked: {title}, {booked.label}.
        <button
          type="button"
          className="btn-ghost"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await undoGoalHour(booked.id);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              setBooked(null);
              router.refresh();
            })
          }
        >
          Undo
        </button>
        {error ? <span role="alert" style={{ color: "var(--attention)" }}>{error}</span> : null}
      </p>
    );
  }

  return (
    <div data-testid="book-hour">
      <p className="text-[0.875rem]" style={{ color: "var(--text)" }}>
        Give <strong>{goalName}</strong> one hour?
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {slots.map((slot) => (
          <button
            key={slot.iso}
            type="button"
            className="btn-ghost"
            disabled={pending}
            onClick={() => {
              setError(null);
              startTransition(async () => {
                const result = await bookGoalHour({ title, startsAtIso: slot.iso });
                if (!result.ok) {
                  setError(result.error);
                  return;
                }
                setBooked({ id: result.id, label: slot.label });
                router.refresh();
              });
            }}
          >
            {slot.label}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-[0.8125rem]" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
