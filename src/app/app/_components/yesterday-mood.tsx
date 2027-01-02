"use client";

// Yesterday's mood on five faces, inside its "For you" row on Today. The row
// used to open the full reflection form, and nobody ever got as far as
// picking a face there. Saving refreshes the hub, which drops the row.

import Link from "@/components/app-link";
import { useState, useTransition } from "react";
import { MOOD_SCALE } from "@/lib/reflect";
import { quickMoodAction } from "../reflect/actions";

export function YesterdayMood({ dateKey }: { dateKey: string }) {
  const [pending, startTransition] = useTransition();
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = (value: number) => {
    setPicked(value);
    setError(null);
    startTransition(async () => {
      const result = await quickMoodAction(value, dateKey);
      if (!result.ok) {
        setPicked(null);
        setError(result.error);
      }
    });
  };

  return (
    <div>
      <div className="flex gap-1.5" role="group" aria-label="Yesterday's mood">
        {MOOD_SCALE.map((step) => (
          <button
            key={step.value}
            type="button"
            disabled={pending}
            onClick={() => pick(step.value)}
            className="btn-icon h-11 w-11 rounded-full border text-[1.5rem]"
            style={{
              borderColor: picked === step.value ? "var(--accent)" : "var(--border-faint)",
              background: "var(--bg-page)",
            }}
            aria-label={step.label}
            title={step.label}
          >
            {step.emoji}
          </button>
        ))}
      </div>
      <Link
        href={`/app/reflect?date=${dateKey}`}
        className="mt-2 inline-block text-[0.8125rem] underline underline-offset-2"
        style={{ color: "var(--text-muted)" }}
      >
        Write more
      </Link>
      {error ? (
        <p className="mt-2 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
