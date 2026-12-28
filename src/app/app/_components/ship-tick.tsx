"use client";

// The week's "share one thing" on Today's review card: one line and a tick.
// Plain promise, no useTransition around router.refresh (hub buttons got stuck).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { shipMessage } from "@/lib/weekly-review";
import { TellSomeone } from "./tell-someone";
import { markShippedAction } from "../review/actions";

export function ShipTick({ title, shipped, forWeek, to }: { title: string; shipped: boolean; forWeek: string; to: string | null }) {
  const router = useRouter();
  const [done, setDone] = useState(shipped);
  const [busy, setBusy] = useState(false);

  const toggle = () => {
    const next = !done;
    setBusy(true);
    setDone(next);
    void markShippedAction({ forWeek, shipped: next }).then((result) => {
      setBusy(false);
      if (!result.ok) setDone(!next);
      else router.refresh();
    });
  };

  return (
    <div
      className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t pt-2 text-[0.875rem]"
      style={{ borderColor: "var(--border-faint)" }}
      data-testid="review-ship-line"
    >
      <p className="min-w-0 flex-1 basis-[8rem]" style={{ color: done ? "var(--text-muted)" : "var(--text)" }}>
        <span className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {to ? `For ${to}:` : "Share:"}{" "}
        </span>
        {title}
      </p>
      <div className="flex shrink-0 gap-1.5">
        {to && !done ? <TellSomeone name={to} message={shipMessage(title)} className="btn-ghost h-8 shrink-0 px-2.5 text-[0.8rem]" /> : null}
        <button
          type="button"
          className={done ? "btn-ghost h-8 shrink-0 px-2.5 text-[0.8rem]" : "btn-ink h-8 shrink-0 px-2.5 text-[0.8rem]"}
          onClick={toggle}
          disabled={busy}
          data-testid="review-ship-tick"
        >
          {done ? "Shared ✓" : "Shared it"}
        </button>
      </div>
    </div>
  );
}
