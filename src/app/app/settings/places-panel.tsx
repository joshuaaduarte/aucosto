"use client";

// Settings → This iPhone → Places. Save where you are as "Home", "Office",
// "Gym"; the phone then notices arrivals and departures and Aucosto starts
// and stops timers from them (src/lib/place-timers.ts). Where a place is
// stays on the phone: only its name and what it starts are shown here.
// Renders nothing on an app build without places.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { PlacesState } from "@/lib/native/bridge";
import { isHomePlace } from "@/lib/location-visits";

const bridgeModule = () => import("@/lib/native/bridge");
const QUICK_NAMES = ["Home", "Office", "Gym"];

export function PlacesPanel() {
  const router = useRouter();
  const [state, setState] = useState<PlacesState | null>(null);
  const [name, setName] = useState("");
  const [starts, setStarts] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { getBridge } = await bridgeModule();
    const next = await getBridge()
      ?.placesStatus()
      .catch(() => null);
    setState(next ?? null);
  }, []);

  useEffect(() => {
    // Reads the phone's state once on mount; the setter runs after an await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!state || state.status === "unavailable") return null;

  async function run(work: (bridge: NonNullable<ReturnType<Awaited<ReturnType<typeof bridgeModule>>["getBridge"]>>) => Promise<string | null>) {
    setBusy(true);
    setMessage(null);
    try {
      const { getBridge } = await bridgeModule();
      const bridge = getBridge();
      if (!bridge) return;
      const text = await work(bridge);
      if (text) setMessage(text);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  const allow = () =>
    run(async (bridge) => {
      const next = await bridge.requestPlacesAccess();
      setState(next);
      if (next.status === "always") return "On. Now save the places you want noticed.";
      return 'Choose "Always" in iPhone Settings → Aucosto → Location, so arrivals are noticed with the app closed.';
    });

  const save = () =>
    run(async (bridge) => {
      const placeName = name.trim();
      if (!placeName) return "Give the place a name first.";
      const startsLabel = isHomePlace(placeName) ? "" : starts.trim();
      const next = await bridge.savePlaceHere({
        name: placeName,
        ...(startsLabel ? { startsLabel } : {}),
      });
      setState(next);
      setName("");
      setStarts("");
      router.refresh();
      return `Saved ${placeName} here.`;
    });

  const remove = (id: string, placeName: string) =>
    run(async (bridge) => {
      setState(await bridge.removePlace({ id }));
      return `Removed ${placeName}.`;
    });

  const allowed = state.status === "always";
  const isHome = isHomePlace(name.trim());

  return (
    <div className="border-t py-3" style={{ borderColor: "var(--border-faint)" }}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            Places
          </p>
          <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {allowed
              ? "Arriving starts the block you planned, or what you set below. Leaving stops it. Home starts nothing, and makes walks from home count as Arlo's. Where a place is stays on this iPhone."
              : state.status === "denied"
                ? "Off. Set Location to Always in iPhone Settings → Aucosto."
                : "Let Aucosto notice when you arrive at or leave places you save, so timers start and stop by themselves."}
          </p>
        </div>
        {allowed ? null : (
          <button type="button" className="btn-ink shrink-0" disabled={busy} onClick={allow}>
            Allow
          </button>
        )}
      </div>

      {state.places.length > 0 ? (
        <ul className="mt-2 flex flex-col">
          {state.places.map((place) => (
            <li key={place.id} className="flex items-center justify-between gap-3 py-1.5">
              <p className="min-w-0 truncate text-[0.875rem]" style={{ color: "var(--text)" }}>
                {place.name}
                <span style={{ color: "var(--text-faint)" }}>
                  {" · "}
                  {isHomePlace(place.name)
                    ? "starts nothing"
                    : place.startsLabel
                      ? `starts ${place.startsLabel}`
                      : "starts your planned block"}
                </span>
              </p>
              <button
                type="button"
                className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
                disabled={busy}
                onClick={() => remove(place.id, place.name)}
                aria-label={`Remove ${place.name}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {allowed && state.places.length < state.max ? (
        <div className="mt-2 flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_NAMES.filter(
              (quick) => !state.places.some((place) => place.name.toLowerCase() === quick.toLowerCase()),
            ).map((quick) => (
              <button
                key={quick}
                type="button"
                className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                onClick={() => setName(quick)}
              >
                {quick}
              </button>
            ))}
          </div>
          <input
            className="field"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name of where you are now"
            maxLength={60}
            aria-label="Place name"
          />
          {isHome ? null : (
            <input
              className="field"
              value={starts}
              onChange={(event) => setStarts(event.target.value)}
              placeholder="When I arrive with nothing planned, start… (optional)"
              maxLength={120}
              aria-label="What arriving starts"
            />
          )}
          <button type="button" className="btn-ink self-start" disabled={busy || !name.trim()} onClick={save}>
            Save where I am now
          </button>
        </div>
      ) : null}

      {message ? (
        <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }} role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
