"use client";

// One thing to watch or read instead of the app (src/lib/better-picks.ts).
// "Another" goes round a handful, never an endless list.

import { useState } from "react";
import type { PickOffer } from "@/lib/better-picks";

export function PickOfferRow({
  offers,
  disabled,
  onChoose,
}: {
  offers: PickOffer[];
  disabled: boolean;
  onChoose: (pick: PickOffer) => void;
}) {
  const [at, setAt] = useState(0);
  const pick = offers[at % Math.max(1, offers.length)];
  if (!pick) return null;
  return (
    <div
      className="rounded-xl border py-3 pl-4 pr-3 text-left"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      data-testid="pause-pick"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className="line-clamp-2 text-[0.9375rem] font-semibold leading-snug" style={{ color: "var(--text)" }}>
            {pick.title}
          </p>
          <p className="mt-0.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {pick.detail}
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost shrink-0 justify-center border px-3"
          style={{ borderColor: "var(--border)" }}
          onClick={() => onChoose(pick)}
          disabled={disabled}
          aria-label={`${pick.kind === "watch" ? "Watch" : "Read"} ${pick.title}`}
          data-testid="pause-pick-open"
        >
          {pick.kind === "watch" ? "Watch" : "Read"}
        </button>
      </div>
      {offers.length > 1 ? (
        <button
          type="button"
          className="mt-1 text-[0.75rem] underline underline-offset-2 [@media(pointer:coarse)]:min-h-9"
          style={{ color: "var(--text-muted)" }}
          onClick={() => setAt((n) => n + 1)}
          disabled={disabled}
          data-testid="pause-pick-another"
        >
          Another one
        </button>
      ) : null}
    </div>
  );
}
