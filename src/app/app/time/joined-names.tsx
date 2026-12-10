"use client";

// Names joined into an activity ("same as Commute"), each with an x that
// gives the name its own history back.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { unjoinActivityNameAction } from "../_components/activity-names-actions";

export function JoinedNames({ names }: { names: string[] }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  if (names.length === 0) return null;

  async function remove(name: string) {
    setPending(name);
    try {
      const result = await unjoinActivityNameAction(name);
      if (result.ok) router.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <span className="mt-0.5 flex flex-wrap gap-1">
      {names.map((name) => (
        <span
          key={name}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem]"
          style={{ background: "var(--bg-tint)", color: "var(--text-faint)" }}
        >
          also “{name}”
          <button
            type="button"
            aria-label={`Separate ${name}`}
            disabled={pending === name}
            onClick={() => remove(name)}
            className="leading-none"
            style={{ color: "var(--text-muted)" }}
          >
            ×
          </button>
        </span>
      ))}
    </span>
  );
}
