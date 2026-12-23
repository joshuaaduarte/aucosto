"use client";

// Log a meal: what it was, up to three tags, and when (now unless you say
// otherwise). Used on the Health page's Food card and in the "+" sheet.
// Meals you've logged before are one tap. The tags tick themselves from the
// words until you touch them (rules: src/lib/meals.ts). No calories.

import { useState, useTransition } from "react";
import { guessMealTags, mealKindAt, mealTimeFromClock, MEAL_LABELS, MEAL_TEXT_MAX, type UsualMeal } from "@/lib/meals";
import { logDrinkAction, logMealAction, type MealActionInput } from "../actions";

type TagKey = "protein" | "plants" | "out";
const TAGS: Array<{ key: TagKey; label: string; emoji: string }> = [
  { key: "protein", label: "Protein", emoji: "🥚" },
  { key: "plants", label: "Veg or fruit", emoji: "🥦" },
  { key: "out", label: "Ate out", emoji: "🥡" },
];

/** A meal being changed: its values fill the form. */
export type MealDraft = {
  id: string;
  text: string | null;
  /** "HH:MM" and the date it stays on. */
  clock: string;
  atIso: string;
  protein: boolean | null;
  plants: boolean | null;
  out: boolean | null;
};

export function MealForm({
  usual,
  drinks = false,
  editing = null,
  onLogged,
}: {
  usual: UsualMeal[];
  /** Show the water and coffee buttons too (the "+" sheet; the Food card has its own). */
  drinks?: boolean;
  editing?: MealDraft | null;
  onLogged?: (log: { id: string; message: string }) => void;
}) {
  const [text, setText] = useState(editing?.text ?? "");
  // Only the tags you tapped; the rest follow the words.
  const [picked, setPicked] = useState<Partial<Record<TagKey, boolean>>>(() =>
    editing
      ? {
          ...(editing.protein !== null ? { protein: editing.protein } : {}),
          ...(editing.plants !== null ? { plants: editing.plants } : {}),
          ...(editing.out !== null ? { out: editing.out } : {}),
        }
      : {},
  );
  /** null = now (or, when changing a meal, its own time). */
  const [clock, setClock] = useState<string | null>(editing?.clock ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const guess = guessMealTags(text);
  const isOn = (key: TagKey) => picked[key] ?? guess[key];

  const send = (input: MealActionInput) => {
    setError(null);
    start(async () => {
      const result = await logMealAction(input).catch(() => ({ ok: false as const, error: "Couldn't log it. Try again." }));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setText("");
      setPicked({});
      setClock(null);
      onLogged?.({ id: result.id, message: result.message });
    });
  };

  const submit = () => {
    let at: string | undefined;
    if (editing && clock) {
      const when = new Date(editing.atIso);
      const [hours, minutes] = clock.split(":").map(Number);
      when.setHours(hours ?? 0, minutes ?? 0, 0, 0);
      at = when.toISOString();
    } else if (clock) {
      const when = mealTimeFromClock(clock, new Date());
      if (!when) {
        setError("Pick a time.");
        return;
      }
      at = when.toISOString();
    }
    const said = text.trim().length > 0 || Object.keys(picked).length > 0;
    send({
      id: editing?.id,
      at,
      text: text.trim() || null,
      // Nothing typed or ticked: "I ate", and the tags stay unknown.
      protein: said ? isOn("protein") : null,
      plants: said ? isOn("plants") : null,
      out: said ? isOn("out") : null,
    });
  };

  const drink = (kind: "water" | "coffee") => {
    setError(null);
    start(async () => {
      const result = await logDrinkAction(kind).catch(() => ({ ok: false as const, error: "Couldn't log it. Try again." }));
      if (!result.ok) setError(result.error);
      else onLogged?.({ id: result.id, message: result.message });
    });
  };

  const typedLate = clock && !editing ? mealTimeFromClock(clock, new Date()) : null;
  const yesterday = typedLate !== null && typedLate.toDateString() !== new Date().toDateString();

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="space-y-3"
      data-testid="meal-form"
    >
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="What did you eat? (optional)"
        aria-label="What did you eat?"
        maxLength={MEAL_TEXT_MAX}
        enterKeyHint="done"
        autoComplete="off"
        className="field w-full"
      />
      {!editing && usual.length > 0 && text === "" ? (
        <div className="flex flex-wrap gap-1.5" aria-label="Meals you've had before" data-testid="usual-meals">
          {usual.map((meal) => (
            <button
              key={meal.text}
              type="button"
              disabled={pending}
              className="chip max-w-full"
              onClick={() => {
                const at = clock ? mealTimeFromClock(clock, new Date())?.toISOString() : undefined;
                send({ at, text: meal.text, protein: meal.protein, plants: meal.plants, out: meal.out });
              }}
            >
              <span className="truncate">{meal.text}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="What it had">
        {TAGS.map((tag) => {
          const on = isOn(tag.key);
          return (
            <button
              key={tag.key}
              type="button"
              aria-pressed={on}
              onClick={() => setPicked((current) => ({ ...current, [tag.key]: !on }))}
              className="rounded-full border px-3 py-1.5 text-[0.8125rem] font-medium [@media(pointer:coarse)]:min-h-10"
              style={{
                borderColor: on ? "var(--accent)" : "var(--border)",
                background: on ? "var(--accent-tint)" : "transparent",
                color: on ? "var(--accent-strong)" : "var(--text-muted)",
              }}
            >
              <span aria-hidden className="mr-1">
                {tag.emoji}
              </span>
              {tag.label}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-ink" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save" : "Log meal"}
        </button>
        {clock === null ? (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              const now = new Date();
              setClock(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
            }}
          >
            Earlier
          </button>
        ) : (
          <label className="flex items-center gap-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            <span className="sr-only">When you ate</span>
            <input
              type="time"
              value={clock}
              onChange={(event) => setClock(event.target.value)}
              className="field w-32"
              required
            />
            {typedLate ? `${yesterday ? "Yesterday, " : ""}${MEAL_LABELS[mealKindAt(typedLate)].toLowerCase()}` : null}
          </label>
        )}
        {drinks ? (
          <span className="flex gap-2">
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => drink("water")}>
              💧 Water
            </button>
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => drink("coffee")}>
              ☕ Coffee
            </button>
          </span>
        ) : null}
      </div>
      {error ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--attention)" }} role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
