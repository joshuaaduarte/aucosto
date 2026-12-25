"use client";

// The phone's side of "Your day": may it send the places you stop at? The
// choice lives on the phone (AucostoBridge stopsStatus / setStopsSharing).
// `offer` is the one-time ask (Today, the empty page); `setting` is the
// switch on the Places page, with "Erase". An older app build shows nothing.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { eraseStopsAction } from "../actions";

const NOT_NOW_KEY = "aucosto.stops.notNow";
type State = { sharing: boolean | null; location: string };

const readBridge = async () => (await import("@/lib/native/bridge")).getBridge;

export function StopsSwitch({ mode }: { mode: "offer" | "setting" }) {
  const router = useRouter();
  const [state, setState] = useState<State | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const getBridge = await readBridge();
    const bridge = getBridge();
    if (!bridge) return;
    const next = await bridge.stopsStatus().catch(() => null);
    if (!next) return;
    try {
      setHidden(window.localStorage.getItem(NOT_NOW_KEY) === "1");
    } catch {
      // Private mode: it just asks again.
    }
    setState({ sharing: next.sharing ?? null, location: next.location });
  }, []);

  useEffect(() => {
    // Reads the phone once on mount; the setters run after awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function set(on: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      const getBridge = await readBridge();
      const bridge = getBridge();
      if (!bridge) return;
      if (on && state?.location !== "always") {
        const places = await bridge.requestPlacesAccess();
        if (places.status !== "always") {
          setMessage('Choose "Always" in iPhone Settings → Aucosto → Location first.');
          return;
        }
      }
      const next = await bridge.setStopsSharing({ on });
      setState({ sharing: next.sharing ?? null, location: next.location });
      if (!on) {
        setMessage("Off. New stops stay on this phone.");
        return;
      }
      setMessage("Looking up where you've been…");
      const result = await bridge.syncPlaces();
      setMessage(result.ok ? "On. Your recent days are ready." : "On. Your stops show up after the next sync.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  async function erase() {
    setBusy(true);
    const result = await eraseStopsAction().catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    setMessage(result.ok ? "Erased. Time you logged is still there." : result.error);
    setErasing(false);
    setBusy(false);
    router.refresh();
  }

  if (!state || state.location === "unavailable") return null;

  if (mode === "offer") {
    if ((state.sharing !== null || hidden) && !message) return null;
    return (
      <Card tone="accent" padding="sm" id="day-offer">
        <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
          See your day without tracking it
        </p>
        <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {message ??
            "Your iPhone sends the places you stop at. Aucosto names them, and one tap logs the time. Exact spots you don't confirm are deleted after 30 days."}
        </p>
        {state.sharing === null ? (
          <div className="mt-2 flex gap-1.5">
            <button type="button" className="btn-ink h-9 px-4 text-[0.8125rem]" disabled={busy} onClick={() => void set(true)}>
              Turn on
            </button>
            <button
              type="button"
              className="btn-ghost h-9 px-2.5 text-[0.8125rem]"
              disabled={busy}
              onClick={() => {
                try {
                  window.localStorage.setItem(NOT_NOW_KEY, "1");
                } catch {
                  // Private mode: it just asks again.
                }
                setHidden(true);
              }}
            >
              Not now
            </button>
          </div>
        ) : null}
      </Card>
    );
  }

  return (
    <div className="mt-4 border-t pt-3" style={{ borderColor: "var(--border-faint)" }}>
      <label className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            Send my stops for Your day
          </span>
          <span className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
            Every place you stop at, saved or not. Exact spots you don&apos;t confirm are deleted after 30 days.
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="h-5 w-5 shrink-0"
          checked={state.sharing === true}
          disabled={busy}
          onChange={(event) => void set(event.target.checked)}
        />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        {erasing ? (
          <>
            <span>Erase every stop and what Aucosto learned from them?</span>
            <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" disabled={busy} onClick={() => void erase()}>
              Erase
            </button>
            <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" disabled={busy} onClick={() => setErasing(false)}>
              Keep them
            </button>
          </>
        ) : (
          <button type="button" className="underline" disabled={busy} onClick={() => setErasing(true)}>
            Erase my stops
          </button>
        )}
        {message ? <span role="status">{message}</span> : null}
      </div>
    </div>
  );
}
