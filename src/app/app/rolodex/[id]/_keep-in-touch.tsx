"use client";

import { useState, useTransition } from "react";
import { KEEP_IN_TOUCH_CHOICES, cadenceLabel } from "@/lib/rolodex-reminders";
import { setKeepInTouchAction } from "../people-actions";

// "Keep in touch: every 2 weeks". When it's been longer than that since the
// last note, time entry or @mention, they show up in People on Today.

export function KeepInTouchControl({
  personId,
  days,
  lastContact,
  learned = null,
}: {
  personId: string;
  days: number | null;
  lastContact: string;
  /** "Usually every 2 weeks", learned from contact history; shown while the picker is Off. */
  learned?: string | null;
}) {
  const [value, setValue] = useState<number | null>(days);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const choices = KEEP_IN_TOUCH_CHOICES.some((choice) => choice.days === value) || value === null
    ? KEEP_IN_TOUCH_CHOICES
    : [...KEEP_IN_TOUCH_CHOICES, { days: value, label: cadenceLabel(value) }];

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
      <label htmlFor="keep-in-touch" className="font-medium">
        Keep in touch
      </label>
      <select
        id="keep-in-touch"
        className="field h-8 w-auto py-0 text-[0.8125rem]"
        value={value ?? ""}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.value ? Number(event.target.value) : null;
          const previous = value;
          setValue(next);
          setError(null);
          run(async () => {
            const result = await setKeepInTouchAction(personId, next);
            if (!result.ok) {
              setValue(previous);
              setError(result.error);
            }
          });
        }}
      >
        <option value="">Off</option>
        {choices.map((choice) => (
          <option key={choice.days} value={choice.days}>
            {choice.label}
          </option>
        ))}
      </select>
      {learned && value === null ? <span style={{ color: "var(--text-muted)" }}>· {learned}</span> : null}
      <span style={{ color: "var(--text-faint)" }}>· {lastContact}</span>
      {error ? (
        <span role="alert" style={{ color: "var(--attention)" }}>
          {error}
        </span>
      ) : null}
    </div>
  );
}
