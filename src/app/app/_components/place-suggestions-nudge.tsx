"use client";

// Places worth saving, on Today, inside the iPhone app only: Home after a
// night, Work after a workday, spots you keep going back to. Worked out on
// the phone from the stays iOS noticed (src/lib/place-suggestions.ts);
// nothing is sent to the server. Each one is added or put off right here;
// renaming and removing stay in Settings → This iPhone → Places.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { suggestionDetail } from "@/lib/place-suggestions";
import {
  PHONE_SETUP_EVENT,
  announceSetupChange,
  dismissPlaceSuggestion,
  loadPlaceSuggestions,
  savePlaceSuggestion,
  type NamedPlaceSuggestion,
} from "./phone-actions";

function kindLine(item: NamedPlaceSuggestion) {
  return item.kind === "home"
    ? "Where you spend your nights"
    : item.kind === "work"
      ? "Where you spend weekdays"
      : "You keep coming back here";
}

export function PlaceSuggestionsNudge() {
  const router = useRouter();
  const [items, setItems] = useState<NamedPlaceSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await loadPlaceSuggestions());
    } catch {
      // An older app build has no places: show nothing.
      setItems([]);
    }
  }, []);

  useEffect(() => {
    // Reads the phone's stays on mount (and after places are allowed on
    // Today); the setter runs after an await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(PHONE_SETUP_EVENT, reload);
    return () => window.removeEventListener(PHONE_SETUP_EVENT, reload);
  }, [load]);

  if (items.length === 0 && !message) return null;

  const add = async (item: NamedPlaceSuggestion) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await savePlaceSuggestion(item);
      setMessage(result.message);
      setItems((current) => current.filter((other) => other.key !== item.key));
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(false);
      announceSetupChange();
    }
  };

  const notNow = (item: NamedPlaceSuggestion) => {
    dismissPlaceSuggestion(item.key);
    setItems((current) => current.filter((other) => other.key !== item.key));
  };

  return (
    <section
      id="place-suggestions"
      aria-label="Places to save"
      className="fade-in-delay-1 rounded-lg border px-4 py-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
          Places your phone found
        </p>
        <Link href="/app/settings#places" className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          Rename or manage
        </Link>
      </div>
      {items.length > 0 ? (
        <>
          <p className="mt-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Save {items.length === 1 ? "it" : "them"} so timers start and stop by themselves.
          </p>
          <ul className="mt-1 divide-y" style={{ borderColor: "var(--border-faint)" }}>
            {items.map((item) => (
              <li
                key={item.key}
                data-place-key={item.key}
                className="flex items-center justify-between gap-3 py-2"
                style={{ borderColor: "var(--border-faint)" }}
              >
                <div className="min-w-0">
                  <p className="truncate text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                    {item.label}
                  </p>
                  <p className="truncate text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {kindLine(item)} · {suggestionDetail(item)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    className="btn-ink h-8 px-2.5 text-[0.78rem]"
                    disabled={busy}
                    onClick={() => void add(item)}
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    className="btn-ghost h-8 px-2.5 text-[0.78rem]"
                    disabled={busy}
                    onClick={() => notNow(item)}
                  >
                    Not now
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {message ? (
        <p className="mt-1.5 text-[0.8125rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {message}
        </p>
      ) : null}
    </section>
  );
}
