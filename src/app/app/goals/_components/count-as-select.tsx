"use client";

// "This counts toward …": moves one activity to a goal, or to none. The
// answer sticks to the activity's name, so it's asked once.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { countActivityAs } from "../actions";

export type GoalChoice = { id: string; name: string };

const NONE = "";

export function CountAsSelect({
  activityKey,
  label,
  choices,
  current,
}: {
  activityKey: string;
  label: string;
  choices: GoalChoice[];
  current: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex shrink-0 flex-col items-end">
      <select
        aria-label={`${label} counts toward`}
        className="field w-[8.5rem] truncate"
        value={current ?? NONE}
        disabled={pending}
        onChange={(event) => {
          const goalId = event.target.value || null;
          setError(null);
          startTransition(async () => {
            const result = await countActivityAs({ activityKey, goalId });
            if (!result.ok) setError(result.error);
            else router.refresh();
          });
        }}
      >
        <option value={NONE}>No goal</option>
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name}
          </option>
        ))}
      </select>
      {error ? (
        <span role="alert" className="text-[0.75rem]" style={{ color: "var(--attention)" }}>
          {error}
        </span>
      ) : null}
    </span>
  );
}
