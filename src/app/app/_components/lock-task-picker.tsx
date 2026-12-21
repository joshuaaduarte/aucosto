"use client";

// Pick the 1 to 3 tasks that unlock an app (src/lib/app-lock.ts). Opens in
// place from Today's "For you" list, in the evening for tomorrow.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LOCK_MAX_TASKS } from "@/lib/app-lock";
import { setLockTasksAction } from "./phone-nudge-actions";

export function LockTaskPicker({
  dayKey,
  options,
  pickedIds,
  fromToday = false,
}: {
  dayKey: string;
  options: { id: string; title: string }[];
  pickedIds: string[];
  /** Nobody picked these: they came from the Today list. */
  fromToday?: boolean;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(pickedIds);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const full = picked.length >= LOCK_MAX_TASKS;

  const toggle = (id: string) => {
    setNote(null);
    setPicked((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));
  };

  const save = () =>
    startTransition(async () => {
      const result = await setLockTasksAction(dayKey, picked);
      setNote(result.ok ? "Saved." : result.error);
      if (result.ok) router.refresh();
    });

  return (
    <div data-testid="lock-picker">
      <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        {fromToday
          ? "You didn't pick any, so these came from the top of your Today list. You can swap them once."
          : `Up to ${LOCK_MAX_TASKS}. After a short night, any one of them is enough.`}
      </p>
      <ul className="mt-2 space-y-1">
        {options.map((option) => {
          const on = picked.includes(option.id);
          return (
            <li key={option.id}>
              <button
                type="button"
                aria-pressed={on}
                disabled={pending || (!on && full)}
                onClick={() => toggle(option.id)}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left text-[0.875rem] disabled:opacity-50"
                style={{
                  color: "var(--text)",
                  background: on ? "var(--accent-tint)" : "var(--bg-page)",
                  borderColor: on ? "var(--accent-strong)" : "var(--border-faint)",
                }}
              >
                <span aria-hidden className="w-4 shrink-0 text-center">
                  {on ? "✓" : ""}
                </span>
                <span className="min-w-0 flex-1">{option.title}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="btn-ink mt-3 w-full justify-center py-2.5"
        onClick={save}
        disabled={pending || picked.length === 0}
        data-testid="lock-picker-save"
      >
        {picked.length === 0 ? "Pick at least one" : `Save ${picked.length}`}
      </button>
      {note ? (
        <p className="mt-2 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
