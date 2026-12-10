"use client";

// While a block is typed: if it looks like an activity that already has
// history under another name, offer that name. One tap swaps it in, so the
// time lands in the same history instead of starting a new one.

import { useMemo } from "react";
import { suggestKnownName, type KnownActivity } from "@/lib/activity-names";

/** Serializable form of the known activities, for client props. */
export type KnownNames = {
  names: Array<{ key: string; label: string; sessions: number; lastAt: string }>;
  aliases: Array<[string, string]>;
};

export function useKnownName(typed: string, known: KnownNames | null | undefined) {
  const prepared = useMemo(() => {
    if (!known) return null;
    const names: KnownActivity[] = known.names.map((row) => ({
      ...row,
      lastAt: new Date(row.lastAt),
    }));
    return { names, aliases: new Map(known.aliases) };
  }, [known]);
  return useMemo(
    () => (prepared ? suggestKnownName(typed, prepared.names, prepared.aliases) : null),
    [typed, prepared],
  );
}

export function KnownNameHint({
  typed,
  known,
  onUse,
}: {
  typed: string;
  known: KnownNames | null | undefined;
  onUse: (label: string) => void;
}) {
  const match = useKnownName(typed, known);
  if (!match) return null;
  return (
    <button
      type="button"
      onClick={() => onUse(match.label)}
      className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-left text-[0.75rem]"
      style={{ background: "var(--bg-tint)", color: "var(--text-muted)" }}
    >
      <span className="truncate">
        Same as “{match.label}”? <span style={{ color: "var(--text)", fontWeight: 600 }}>Use that name</span>
      </span>
    </button>
  );
}
