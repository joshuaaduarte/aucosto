"use client";

// "You keep going to Dave's": one tap puts it on the Places map.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { declineStopPlaceAction, saveStopPlaceAction } from "../actions";

export function SavePlaces({ places }: { places: Array<{ name: string; visits: number }> }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (places.length === 0) return null;
  const act = (work: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const result = await work().catch(() => ({ ok: false, error: "No connection. Try again." }));
      setError(result.ok ? null : (result.error ?? "That didn't work."));
      if (result.ok) router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      {places.slice(0, 3).map((place) => (
        <Card key={place.name} padding="sm" className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-[0.8125rem]" style={{ color: "var(--text)" }}>
            <strong>{place.name}</strong>: {place.visits} visits. Add it to your Places map?
          </p>
          <div className="flex gap-1.5">
            <button type="button" className="btn-ink h-8 px-3 text-[0.8125rem]" disabled={busy} onClick={() => act(() => saveStopPlaceAction(place.name))}>
              Save place
            </button>
            <button type="button" className="btn-ghost h-8 px-2.5 text-[0.8125rem]" disabled={busy} onClick={() => act(() => declineStopPlaceAction(place.name))}>
              Dismiss
            </button>
          </div>
        </Card>
      ))}
      {error ? <p role="alert" className="text-[0.75rem]" style={{ color: "var(--attention)" }}>{error}</p> : null}
    </div>
  );
}
