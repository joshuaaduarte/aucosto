"use client";

// Settings → This iPhone → Places. Save where you are as "Home", "Office",
// "Gym"; the phone then notices arrivals and departures and Aucosto starts
// and stops timers from them (src/lib/place-timers.ts). Saved places are
// kept in Aucosto too (the map at /app/places); stays that weren't saved
// stay on the phone unless "Send my stops for Your day" is on.
// Renders nothing on an app build without places.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PlacesState } from "@/lib/native/bridge";
import { suggestPlaces, suggestionDetail, type PlaceSuggestion } from "@/lib/place-suggestions";
import { isHomePlace } from "@/lib/location-visits";
import { StopsSwitch } from "../day/_components/stops-switch";

const bridgeModule = () => import("@/lib/native/bridge");
const QUICK_NAMES = ["Home", "Office", "Gym"];
const DISMISSED_KEY = "aucosto.places.dismissed";

type Suggestion = PlaceSuggestion & { label: string };

function loadDismissed(): string[] {
  try {
    return JSON.parse(window.localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export function PlacesPanel({
  bare = false,
  onStateChange,
}: {
  /** Inside a Settings row that already shows the "Places" name. */
  bare?: boolean;
  /** Told what the phone says after every read or change (for a status line). */
  onStateChange?: (state: PlacesState | null) => void;
} = {}) {
  const router = useRouter();
  const [state, setStateOnly] = useState<PlacesState | null>(null);
  // Held in a ref so an inline callback doesn't re-run the phone read.
  const onStateChangeRef = useRef(onStateChange);
  useEffect(() => {
    onStateChangeRef.current = onStateChange;
  }, [onStateChange]);
  const setState = useCallback((next: PlacesState | null) => {
    setStateOnly(next);
    onStateChangeRef.current?.(next);
  }, []);
  const [name, setName] = useState("");
  const [starts, setStarts] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [learning, setLearning] = useState(false);

  // Suggestions are worked out here, on the phone, from the stays iOS
  // noticed; nothing about them is sent anywhere. An app build without
  // visits rejects, which just leaves the list empty.
  const loadSuggestions = useCallback(async (places: PlacesState) => {
    const { getBridge } = await bridgeModule();
    const bridge = getBridge();
    if (!bridge || places.status !== "always") return;
    const result = await bridge.placeVisits().catch(() => null);
    if (!result) return;
    setLearning(true);
    const found = suggestPlaces({
      stays: result.visits.map((visit) => ({
        latitude: visit.latitude,
        longitude: visit.longitude,
        arrivedAt: new Date(visit.arrivedAt),
        departedAt: visit.departedAt ? new Date(visit.departedAt) : null,
        saved: visit.saved,
      })),
      now: new Date(),
      savedNames: places.places.map((place) => place.name),
      dismissed: loadDismissed(),
      limit: Math.max(0, Math.min(5, places.max - places.places.length)),
    });
    const named = await Promise.all(
      found.map(async (item) => {
        if (item.name) return { ...item, label: item.name };
        const looked = await bridge
          .describePlace({ latitude: item.latitude, longitude: item.longitude })
          .catch(() => ({ name: null }));
        return { ...item, label: looked.name ?? "A place you go to" };
      }),
    );
    setSuggestions(named);
  }, []);

  const load = useCallback(async () => {
    const { getBridge } = await bridgeModule();
    const next = await getBridge()
      ?.placesStatus()
      .catch(() => null);
    setState(next ?? null);
    if (next) await loadSuggestions(next);
  }, [loadSuggestions, setState]);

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

  const addSuggestion = (item: Suggestion) =>
    run(async (bridge) => {
      const next = await bridge.savePlaceAt({
        name: item.label,
        latitude: item.latitude,
        longitude: item.longitude,
        ...(item.starts ? { startsLabel: item.starts.label, startsCategory: item.starts.category } : {}),
      });
      setState(next);
      await loadSuggestions(next);
      router.refresh();
      return `Saved ${item.label}.`;
    });

  const dismiss = (item: Suggestion) => {
    try {
      window.localStorage.setItem(DISMISSED_KEY, JSON.stringify([...loadDismissed(), item.key].slice(-100)));
    } catch {
      // Private mode or full storage: it just comes back next time.
    }
    setSuggestions((current) => current.filter((other) => other.key !== item.key));
  };

  const rename = (item: Suggestion, label: string) =>
    setSuggestions((current) => current.map((other) => (other.key === item.key ? { ...other, label } : other)));

  const remove = (id: string, placeName: string) =>
    run(async (bridge) => {
      setState(await bridge.removePlace({ id }));
      return `Removed ${placeName}.`;
    });

  const allowed = state.status === "always";
  const isHome = isHomePlace(name.trim());

  return (
    <div
      className={bare ? "" : "border-t py-3"}
      style={bare ? undefined : { borderColor: "var(--border-faint)" }}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          {bare ? null : (
            <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
              Places
            </p>
          )}
          <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {allowed
              ? "Arriving starts the block you planned, or what you set below. Leaving stops it. Home starts nothing, and makes walks from home count as Arlo's. Saved places show on the Places map."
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

      <Link href="/app/places" className="mt-2 inline-block text-[0.8125rem] underline" style={{ color: "var(--text-muted)" }}>
        See and add places on a map
      </Link>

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

      {allowed && suggestions.length > 0 ? (
        <div className="mt-3">
          <p className="text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
            Suggested from where you&apos;ve been
          </p>
          <ul className="mt-1 flex flex-col">
            {suggestions.map((item) => (
              <li key={item.key} className="flex flex-col gap-1.5 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <input
                    className="field"
                    value={item.label}
                    onChange={(event) => rename(item, event.target.value)}
                    maxLength={60}
                    aria-label="Name for this place"
                  />
                  <p className="mt-0.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {item.kind === "home"
                      ? "Where you spend your nights"
                      : item.kind === "work"
                        ? "Where you spend weekdays"
                        : "You keep coming back here"}
                    {" · "}
                    {suggestionDetail(item)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    className="btn-ink h-8 px-2.5 text-[0.75rem]"
                    disabled={busy || !item.label.trim()}
                    onClick={() => addSuggestion(item)}
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                    disabled={busy}
                    onClick={() => dismiss(item)}
                  >
                    Not now
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : allowed && learning ? (
        <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
          Aucosto is learning where you stay. Home shows up here after a night, Work after a workday, and other
          places once you&apos;ve been twice.
        </p>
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

      {allowed ? <StopsSwitch mode="setting" /> : null}

      {message ? (
        <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }} role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
