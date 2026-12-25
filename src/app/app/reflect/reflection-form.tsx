"use client";

// The reflection form: four emoji-anchored 1–5 scales, three optional prose
// fields, full-width save on mobile. Pre-filled and editable when today's
// reflection already exists.

import { useActionState, useState } from "react";
import {
  MOOD_SCALE,
  RATING_FIELDS,
  type ReflectionRatingField,
} from "@/lib/reflect";
import { MentionTextarea } from "@/components/mention-textarea";
import { saveReflectionAction, type ReflectionFormState } from "./actions";
import { SectionLabel } from "@/components/ui";

const initialState: ReflectionFormState = undefined;

type Ratings = Record<ReflectionRatingField, number | null>;

export function ReflectionForm({
  existing,
  dateKey,
  dayLabel,
}: {
  existing: {
    mood: number | null;
    energyLevel: number | null;
    productivityRating: number | null;
    dayRating: number | null;
    wentWell: string | null;
    carryForward: string | null;
    freeNotes: string | null;
  } | null;
  /** The day being reflected on ("YYYY-MM-DD"); submitted so saving targets it. */
  dateKey: string;
  /** Natural phrase for that day ("today"/"yesterday"/"that day") — drives the
   *  question + status copy so they match the day instead of assuming today. */
  dayLabel: string;
}) {
  const [state, formAction, pending] = useActionState(
    saveReflectionAction,
    initialState,
  );
  const [ratings, setRatings] = useState<Ratings>({
    mood: existing?.mood ?? null,
    energyLevel: existing?.energyLevel ?? null,
    productivityRating: existing?.productivityRating ?? null,
    dayRating: existing?.dayRating ?? null,
  });
  const saved = state && "ok" in state && state.ok;
  // Mood is the one rating a reflection needs. The other scales are there
  // for days worth a closer look; left blank they follow the mood, the same
  // rule as the one-tap check-in on Today.
  const allRated = ratings.mood !== null;

  const hasMore = Boolean(existing?.wentWell || existing?.carryForward || existing?.freeNotes);

  const renderScale = ({ field, label, question }: (typeof RATING_FIELDS)[number]) => (
    <fieldset key={field}>
      <legend className="flex items-baseline gap-2">
        <SectionLabel as="span">{label}</SectionLabel>
        <span
          className="text-[0.8125rem]"
          style={{ color: "var(--text-muted)" }}
        >
          {field === "mood" ? `How did ${dayLabel} feel?` : question}
        </span>
      </legend>
      <input type="hidden" name={field} value={ratings[field] ?? ""} />
      <div className="mt-2 flex gap-1.5">
        {MOOD_SCALE.map((step) => {
          const active = ratings[field] === step.value;
          return (
            <button
              key={step.value}
              type="button"
              onClick={() =>
                setRatings((prev) => ({ ...prev, [field]: step.value }))
              }
              aria-pressed={active}
              aria-label={`${label}: ${step.label}`}
              title={step.label}
              className="flex h-11 flex-1 items-center justify-center rounded-md text-[1.25rem] transition-transform sm:max-w-[4.5rem]"
              style={{
                background: active ? "var(--bg-tint-strong)" : "var(--bg-tint)",
                boxShadow: active ? `inset 0 0 0 2px ${step.color}` : undefined,
                transform: active ? "scale(1.06)" : undefined,
                opacity: active || ratings[field] === null ? 1 : 0.6,
              }}
            >
              {step.emoji}
            </button>
          );
        })}
      </div>
    </fieldset>
  );

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="dateKey" value={dateKey} />
      {RATING_FIELDS.filter(({ field }) => field === "mood").map(renderScale)}

      {/* Mood is the whole job; the rest is for days worth a closer look. */}
      <details className="group" open={hasMore || undefined}>
        <summary
          className="cursor-pointer list-none text-[0.875rem] font-medium"
          style={{ color: "var(--text-muted)" }}
        >
          <span className="group-open:hidden">＋ Add energy, focus or a note</span>
          <span className="hidden group-open:inline">More about {dayLabel}</span>
        </summary>
        <div className="mt-4 space-y-6">
          {RATING_FIELDS.filter(({ field }) => field !== "mood").map(renderScale)}

          <TextField
            id="reflect-went-well"
            name="wentWell"
            label="What went well?"
            placeholder="Even one small thing counts..."
            defaultValue={existing?.wentWell ?? ""}
          />
          <TextField
            id="reflect-carry-forward"
            name="carryForward"
            label="What to carry forward?"
            placeholder="Something to bring into the days ahead..."
            defaultValue={existing?.carryForward ?? ""}
          />
          <TextField
            id="reflect-free-notes"
            name="freeNotes"
            label="Anything else?"
            placeholder="Free space..."
            defaultValue={existing?.freeNotes ?? ""}
          />
        </div>
      </details>

      {state && "error" in state && state.error ? (
        <p
          className="rounded-md px-3 py-2 text-[0.8125rem]"
          style={{
            background: "var(--accent-tint)",
            color: "var(--accent-strong)",
            border: "1px solid var(--accent-tint-strong)",
          }}
        >
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[0.78rem]" style={{ color: "var(--text-faint)" }}>
          {saved
            ? "Saved. Edit it any time today."
            : existing
              ? `Editing ${dayLabel}'s reflection.`
              : allRated
                ? "Ready to save."
                : "Pick a mood, then save."}
        </p>
        <button
          type="submit"
          disabled={pending || !allRated}
          className="btn-ink w-full sm:w-auto"
        >
          {pending
            ? "Saving..."
            : existing || saved
              ? "Update reflection"
              : "Save reflection"}
        </button>
      </div>
    </form>
  );
}

function TextField({
  id,
  name,
  label,
  placeholder,
  defaultValue,
}: {
  id: string;
  name: string;
  label: string;
  placeholder: string;
  defaultValue: string;
}) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className="block text-[0.75rem] font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        {label}
      </label>
      <MentionTextarea
        id={id}
        name={name}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="field min-h-[88px] resize-y"
        helperText="Type @ to link a Rolodex person."
      />
    </div>
  );
}
