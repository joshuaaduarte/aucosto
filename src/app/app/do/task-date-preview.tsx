"use client";

// Live date reading for a task title as it is typed: "Buy gifts by Dec 19"
// shows a "due Dec 19" chip with an x that keeps the words as plain title.
// Used by the Do page's New task form and the "+" sheet's task entry.

import { useMemo, useState } from "react";
import {
  dayLabel,
  dueLabel,
  localDayKey,
  parseTaskDates,
  repeatLabel,
  type ParsedTaskDates,
} from "@/lib/do-dates";

export type TaskTitleDates = {
  /** What to save as the title (date words removed unless turned off). */
  title: string;
  startOn: string | null;
  dueOn: string | null;
  repeat: string | null;
};

export function useTaskDateParse(raw: string) {
  // The words the person turned off; typing a different phrase brings it back.
  const [ignored, setIgnored] = useState<string | null>(null);
  const parsed: ParsedTaskDates | null = useMemo(() => parseTaskDates(raw, new Date()), [raw]);
  const active = parsed && parsed.matchedText !== ignored ? parsed : null;
  const result: TaskTitleDates = active
    ? {
        title: active.title,
        startOn: active.startOn ?? null,
        dueOn: active.dueOn ?? null,
        repeat: active.repeat ?? null,
      }
    : { title: raw.trim(), startOn: null, dueOn: null, repeat: null };
  return {
    parsed: active,
    result,
    turnOff: () => setIgnored(parsed?.matchedText ?? null),
    reset: () => setIgnored(null),
  };
}

/** Chips for what was read off the title, plus an x to keep it as text. */
export function TaskDateChips({
  parsed,
  onTurnOff,
}: {
  parsed: ParsedTaskDates | null;
  onTurnOff: () => void;
}) {
  if (!parsed) return null;
  const todayKey = localDayKey(new Date());
  const chips = [
    parsed.startOn ? dayLabel(parsed.startOn, todayKey) : null,
    parsed.dueOn ? dueLabel(parsed.dueOn, todayKey) : null,
    parsed.repeat ? repeatLabel(parsed.repeat) : null,
  ].filter((chip): chip is string => Boolean(chip));
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
      {chips.map((chip) => (
        <span key={chip} className="pill" data-testid="date-chip">
          {chip}
        </span>
      ))}
      <button
        type="button"
        className="btn-ghost h-7 px-2 text-[0.75rem]"
        onClick={onTurnOff}
        aria-label={`Keep "${parsed.matchedText}" as part of the title`}
        title="Keep these words in the title"
      >
        x
      </button>
      <span className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        from “{parsed.matchedText}”
      </span>
    </div>
  );
}

/** Hidden fields so a plain form posts the cleaned title and dates. */
export function TaskDateFields({ result }: { result: TaskTitleDates }) {
  return (
    <>
      <input type="hidden" name="title" value={result.title} />
      {result.startOn ? <input type="hidden" name="startOn" value={result.startOn} /> : null}
      {result.dueOn ? <input type="hidden" name="dueOn" value={result.dueOn} /> : null}
      {result.repeat ? <input type="hidden" name="repeat" value={result.repeat} /> : null}
    </>
  );
}
