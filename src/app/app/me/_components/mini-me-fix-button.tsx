"use client";

// One way back: a link, or a one-tap action (log a meal, brushed, start a
// walk). After an action the page refreshes so Mini Josh perks up at once.

import Link from "@/components/app-link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { VitalFix } from "@/lib/mini-me";
import { miniMeFixAction } from "../actions";

type Props = { fix: VitalFix; variant?: "ink" | "ghost"; testId?: string };

export function MiniMeFixButton({ fix, variant = "ink", testId }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const cls = variant === "ink" ? "btn-ink" : "btn-ghost";

  if (fix.kind === "link") {
    return (
      <Link href={fix.href} className={`${cls} text-[0.8125rem]`} data-testid={testId}>
        {fix.label}
      </Link>
    );
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className={`${cls} text-[0.8125rem]`}
        disabled={pending}
        data-testid={testId}
        onClick={() => {
          setNote(null);
          startTransition(async () => {
            const result = await miniMeFixAction(fix.action);
            setNote(result.ok ? result.note : result.error);
            if (result.ok) router.refresh();
          });
        }}
      >
        {pending ? "…" : fix.label}
      </button>
      {note ? (
        <span className="text-[0.75rem]" style={{ color: "var(--text-muted)" }} role="status">
          {note}
        </span>
      ) : null}
    </span>
  );
}
