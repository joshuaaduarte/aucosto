"use client";

import Link from "@/components/app-link";
import { useState, useTransition } from "react";
import {
  addPersonFromMentionNameAction,
  dismissMentionNameAction,
  snoozeLearnedNudgeAction,
} from "@/app/app/rolodex/people-actions";
import { mentionGroupLine } from "@/lib/person-names";

// The two tappable rows on the People card: a learned keep-in-touch nudge
// ("Not now" quiets it for 30 days) and a name that keeps coming up in
// @mentions ("Add" makes the person and links every mention).

export function LearnedNudgeRow({ personId, text }: { personId: string; text: string }) {
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (hidden) return null;
  return (
    <li className="-mx-2 flex items-center gap-2 rounded-md px-2 py-1">
      <span aria-hidden className="w-4 shrink-0 text-center text-[0.875rem]">
        👋
      </span>
      <Link href={`/app/rolodex/${personId}`} className="min-w-0 flex-1 text-[0.875rem]" style={{ color: "var(--text)" }}>
        {text}
        {error ? (
          <span role="alert" className="block text-[0.75rem]" style={{ color: "var(--attention)" }}>
            {error}
          </span>
        ) : null}
      </Link>
      <button
        type="button"
        className="btn-ghost shrink-0 px-2 py-1 text-[0.75rem]"
        style={{ color: "var(--text-faint)" }}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await snoozeLearnedNudgeAction(personId);
            if (result.ok) setHidden(true);
            else setError(result.error);
          })
        }
      >
        Not now
      </button>
    </li>
  );
}

export function MentionNameRow({ name, count }: { name: string; count: number }) {
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (done) {
    return (
      <li className="-mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
        <span aria-hidden className="w-4 shrink-0 text-center">
          ✓
        </span>
        {done}
      </li>
    );
  }
  return (
    <li className="-mx-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-1">
      <span aria-hidden className="w-4 shrink-0 text-center text-[0.875rem]">
        @
      </span>
      <span className="min-w-0 flex-1 text-[0.875rem]" style={{ color: "var(--text)" }}>
        {mentionGroupLine({ name, count })}
        {error ? (
          <span role="alert" className="block text-[0.75rem]" style={{ color: "var(--attention)" }}>
            {error}
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          className="btn-ghost px-2 py-1 text-[0.8125rem] font-medium"
          style={{ color: "var(--accent)" }}
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const result = await addPersonFromMentionNameAction(name);
              if (result.ok) setDone(`Added ${result.name}. Linked ${result.linked} ${result.linked === 1 ? "mention" : "mentions"}.`);
              else setError(result.error);
            })
          }
        >
          Add
        </button>
        <button
          type="button"
          className="btn-ghost px-2 py-1 text-[0.75rem]"
          style={{ color: "var(--text-faint)" }}
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const result = await dismissMentionNameAction(name);
              if (result.ok) setDone(`Okay. ${name} won't come up here again.`);
              else setError(result.error);
            })
          }
        >
          Not a person
        </button>
      </span>
    </li>
  );
}
