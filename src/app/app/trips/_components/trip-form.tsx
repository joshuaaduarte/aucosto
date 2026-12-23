"use client";

import { useState } from "react";
import { TRIP_ZONES, type Trip } from "@/lib/trips";
import { useSettledRefresh } from "../../_components/use-settled-refresh";
import { removeTripAction, saveTripAction, startPackingAction, type TripState } from "../actions";

const label = "block space-y-1 text-[0.75rem]";
const muted = { color: "var(--text-muted)" };

/** Plain pending state: transitions around a save can sit unfinished until the next tap. */
function useSave(setError: (error: string | null) => void) {
  const refresh = useSettledRefresh();
  const [pending, setPending] = useState(false);
  async function run(save: () => Promise<TripState>, done?: () => void) {
    setPending(true);
    try {
      const result = await save();
      setError(result.ok ? null : result.error);
      if (result.ok) {
        done?.();
        refresh();
      }
    } catch {
      setError("Could not save that.");
    } finally {
      setPending(false);
    }
  }
  return { pending, run };
}

export function TripForm({ trip, open = false }: { trip?: Trip; open?: boolean }) {
  const [shown, setShown] = useState(open);
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useSave(setError);

  if (!shown) {
    return (
      <button type="button" className="btn-ghost" onClick={() => setShown(true)}>
        {trip ? "Edit trip" : "Add another trip"}
      </button>
    );
  }
  const zones: ReadonlyArray<{ value: string; label: string }> =
    trip?.zone && !TRIP_ZONES.some((zone) => zone.value === trip.zone)
      ? [...TRIP_ZONES, { value: trip.zone, label: trip.zone }]
      : TRIP_ZONES;
  return (
    <form
      // Not `action=`: React would clear the fields when a save is refused.
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run(() => saveTripAction(form), () => setShown(false));
      }}
      className="space-y-3 rounded-lg border p-4" style={{ borderColor: "var(--border-soft)" }}>
      {trip ? <input type="hidden" name="id" value={trip.id} /> : null}
      <label className={label} style={muted}>
        Where to
        <input name="name" required maxLength={34} defaultValue={trip?.name} placeholder="Texas" className="field w-full" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label} style={muted}>
          Leave
          <input type="date" name="startOn" required defaultValue={trip?.startOn} className="field w-full min-w-0" />
        </label>
        <label className={label} style={muted}>
          Back
          <input type="date" name="endOn" required defaultValue={trip?.endOn} className="field w-full min-w-0" />
        </label>
        <label className={label} style={muted}>
          Time there
          <select name="zone" defaultValue={trip?.zone ?? ""} className="field w-full">
            <option value="">Same as home</option>
            {zones.map((zone) => (
              <option key={zone.value} value={zone.value}>
                {zone.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label} style={muted}>
          Budget
          <input
            name="budget"
            inputMode="decimal"
            defaultValue={trip?.budgetCents ? String(trip.budgetCents / 100) : ""}
            placeholder="$ optional"
            className="field w-full"
          />
        </label>
      </div>
      {error ? (
        <p className="text-[0.75rem]" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={pending} className="btn-ink">
          {pending ? "Saving…" : "Save trip"}
        </button>
        {!open ? (
          <button type="button" className="btn-ghost" onClick={() => setShown(false)}>
            Cancel
          </button>
        ) : null}
        {trip ? (
          <button
            type="button"
            className="btn-ghost ml-auto"
            disabled={pending}
            onClick={() => {
              if (confirm(`Remove the ${trip.name} trip? Its packing list stays on Home.`)) {
                void run(() => removeTripAction(trip.id));
              }
            }}
          >
            Remove
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function StartPacking({ tripId }: { tripId: string }) {
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useSave(setError);
  return (
    <div className="space-y-2">
      <button type="button" className="btn-ink" disabled={pending} onClick={() => void run(() => startPackingAction(tripId))}>
        Start the packing list
      </button>
      {error ? (
        <p className="text-[0.75rem]" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
