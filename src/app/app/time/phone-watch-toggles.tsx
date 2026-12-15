"use client";

// Which apps get the iPhone interrupts, right where the phone time shows
// (not in Settings). Two switches per app: the "10 min on …" alert, and the
// 5-second pause before it opens. Lockable apps get a third: locked until the
// day's picked tasks are closed (src/lib/app-lock.ts).

import { useState, useTransition } from "react";
import { includesApp, DEFAULT_WATCHED_APPS, LOCKABLE_APPS, type PhoneWatchSettings } from "@/lib/phone-nudges";
import { setPhoneWatchAction } from "../_components/phone-nudge-actions";

function toggle(list: string[], app: string): string[] {
  return includesApp(list, app) ? list.filter((a) => a.toLowerCase() !== app.toLowerCase()) : [...list, app];
}

export function PhoneWatchToggles({ settings, seenApps }: { settings: PhoneWatchSettings; seenApps: string[] }) {
  const [current, setCurrent] = useState(settings);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const apps: string[] = [];
  for (const app of [...DEFAULT_WATCHED_APPS, ...settings.nudge, ...settings.pause, ...seenApps]) {
    if (!includesApp(apps, app)) apps.push(app);
  }

  const save = (next: PhoneWatchSettings) => {
    const before = current;
    setCurrent(next);
    setError(null);
    startTransition(async () => {
      const result = await setPhoneWatchAction(next);
      if (!result.ok) {
        setCurrent(before);
        setError(result.error);
      }
    });
  };

  return (
    <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--border-faint)" }} data-testid="phone-watch">
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
        Interrupt me on the iPhone
      </p>
      <ul className="mt-2 space-y-1.5">
        {apps.map((app) => {
          const nudge = includesApp(current.nudge, app);
          const pause = includesApp(current.pause, app);
          const lock = includesApp(current.lock, app);
          return (
            <li key={app} className="flex flex-wrap items-center gap-1.5 text-[0.8125rem]">
              <span className="w-[5.5rem] shrink-0 truncate" style={{ color: "var(--text)" }}>
                {app}
              </span>
              <button
                type="button"
                className="pill"
                aria-pressed={nudge}
                disabled={pending}
                onClick={() => save({ ...current, nudge: toggle(current.nudge, app) })}
                style={nudge ? { background: "var(--accent-tint)", borderColor: "var(--accent-strong)" } : undefined}
              >
                {nudge ? "✓ " : ""}10-min alert
              </button>
              <button
                type="button"
                className="pill"
                aria-pressed={pause}
                disabled={pending}
                onClick={() => save({ ...current, pause: toggle(current.pause, app) })}
                style={pause ? { background: "var(--accent-tint)", borderColor: "var(--accent-strong)" } : undefined}
              >
                {pause ? "✓ " : ""}Pause first
              </button>
              {includesApp([...LOCKABLE_APPS], app) ? (
                <button
                  type="button"
                  className="pill"
                  aria-pressed={lock}
                  disabled={pending}
                  onClick={() => save({ ...current, lock: toggle(current.lock, app) })}
                  style={lock ? { background: "var(--accent-tint)", borderColor: "var(--accent-strong)" } : undefined}
                >
                  {lock ? "✓ " : ""}Lock until tasks are done
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        Needs the iPhone app&apos;s &quot;Log … opened&quot; automations. Alerts repeat at 25 and 45 min and stop when you close the app.
      </p>
      {error ? (
        <p className="mt-1 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
