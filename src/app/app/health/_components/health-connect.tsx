"use client";

// The Health page's link to Apple Health, asked for here where the numbers
// show (navigation rule: no trip to Settings).
//
// - In the iPhone app before the extra measures are on: a card that asks for
//   calories, distance, heart rate and weight, then reads 30 days so the
//   trends fill at once.
// - In the iPhone app after: a small "Sync now" button.
// - In a browser with nothing synced yet: one line saying to open the app.
// Renders nothing until mounted (whether this is the app is only known then).

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  HEALTH_DISABLED_KEY,
  HEALTH_EXTENDED_KEY,
  HEALTH_LAST_SYNC_KEY,
  extendedHealthOn,
  isNativeApp,
  readAndSendAppleHealth,
} from "../../_components/apple-health-read";

type Mode = "unknown" | "browser" | "app-basic" | "app-extended";

export function HealthConnect({ variant, hasSynced }: { variant: "card" | "button"; hasSynced: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("unknown");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  useEffect(() => {
    // Reads the device once after mount; there's no external store to subscribe to.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMode(!isNativeApp() ? "browser" : extendedHealthOn() ? "app-extended" : "app-basic");
  }, []);

  const run = async (extended: boolean, lookbackDays: number) => {
    setBusy(true);
    setStatus(lookbackDays > 3 ? "Reading the last 30 days from Apple Health…" : "Syncing…");
    try {
      if (extended) localStorage.setItem(HEALTH_EXTENDED_KEY, "1");
      localStorage.removeItem(HEALTH_DISABLED_KEY);
      const result = await readAndSendAppleHealth({ lookbackDays, extended });
      if (result.disabled) {
        setStatus("Apple Health isn't available on this phone.");
        return;
      }
      localStorage.setItem(HEALTH_LAST_SYNC_KEY, String(Date.now()));
      setMode(extended || extendedHealthOn() ? "app-extended" : "app-basic");
      setStatus(lookbackDays > 3 ? "Done. Anything you didn't allow stays off; change it in the Health app." : "Up to date.");
      startTransition(() => router.refresh());
    } catch (error) {
      console.warn("[health] sync from the Health page failed", error);
      setStatus("That didn't go through. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  if (mode === "unknown") return null;

  if (variant === "button") {
    if (mode !== "app-extended") return null;
    return (
      <div className="flex items-center gap-2">
        {status ? (
          <span className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
            {status}
          </span>
        ) : null}
        <button type="button" className="btn-ghost text-[0.8125rem]" onClick={() => run(true, 2)} disabled={busy}>
          {busy ? "Syncing…" : "Sync now"}
        </button>
      </div>
    );
  }

  if (mode === "browser") {
    if (hasSynced) return null;
    return (
      <p
        className="rounded-xl border px-4 py-3 text-[0.875rem]"
        style={{ borderColor: "var(--border-soft)", color: "var(--text-muted)" }}
        data-testid="health-open-app"
      >
        Health fills in from Apple Health through the Aucosto app on your iPhone. Open the app once and this page
        picks up your sleep, steps and workouts.
      </p>
    );
  }

  if (mode !== "app-basic") return null;
  return (
    <section
      className="rounded-xl border px-4 py-4 sm:px-5"
      style={{ borderColor: "var(--border)", background: "var(--bg-page)" }}
      data-testid="health-connect"
    >
      <p className="text-[0.95rem] font-semibold" style={{ color: "var(--text)" }}>
        Bring in calories, distance, heart rate and weight
      </p>
      <p className="mt-1 text-[0.8125rem] leading-[1.5]" style={{ color: "var(--text-muted)" }}>
        Sleep, steps and workouts already come from Apple Health. Allow these too and the page reads the last 30
        days, so the trends start full. Oura shares calories, heart rate and breathing rate through Apple Health.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ink" onClick={() => run(true, 30)} disabled={busy}>
          {busy ? "Reading Apple Health…" : "Allow in Apple Health"}
        </button>
        {status ? (
          <span className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {status}
          </span>
        ) : null}
      </div>
    </section>
  );
}
