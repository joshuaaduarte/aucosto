"use client";

// Settings → Phone app use: how to set up the iOS Shortcuts "App" automations
// that report opened/closed apps, plus a live view of what has arrived (polls
// while the page is visible) so setup can be checked on the spot.

import { useEffect, useState } from "react";
import { categoryColor } from "@/lib/time-categories";

export type PhoneAppUseSummary = {
  recent: { app: string | null; action: "opened" | "closed"; at: string }[];
  today: { app: string; minutes: number; sessions: number }[];
  todayMinutes: number;
  lastReceivedAt: string | null;
};

const POLL_MS = 10_000;

function formatTime(iso: string) {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function PhoneAppUsePanel({
  initial,
  endpoint,
}: {
  initial: PhoneAppUseSummary;
  endpoint: string;
}) {
  const [summary, setSummary] = useState(initial);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/phone/app-use", { cache: "no-store" });
        if (!res.ok) return;
        const next = (await res.json()) as PhoneAppUseSummary;
        if (!cancelled) setSummary(next);
      } catch {
        // offline: keep what we have
      }
    }
    const timer = window.setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
    }
  }

  const openedBody = '{"app":"Instagram","action":"opened"}';
  const closedBody = '{"action":"closed"}';

  return (
    <div className="space-y-5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
      <p>
        iPhone keeps Screen Time to itself, but Shortcuts can tell Aucosto when you open or close
        an app. Aucosto turns that into time per app, so your day shows where phone time went.
      </p>

      <div>
        <p className="font-semibold" style={{ color: "var(--text)" }}>
          Set it up (about 3 minutes)
        </p>
        <ol className="mt-2 list-decimal space-y-2 pl-5">
          <li>
            On your iPhone open <b>Shortcuts</b> → <b>Automation</b> → <b>+</b> → <b>App</b>.
          </li>
          <li>
            Pick <b>one</b> app you want tracked (say Instagram), tick only <b>Is Opened</b>, and
            choose <b>Run Immediately</b>.
          </li>
          <li>
            Search actions for <b>Log app use</b> and pick the one under <b>Aucosto</b> that reads
            “Log <b>App</b> <b>Opened</b>” (not the big tile). Tap <b>App</b> and type the app&apos;s
            name (Instagram); leave Event on <b>Opened</b>.
          </li>
          <li>
            Repeat steps 1–3 for each app you care about (duplicating the automation is quickest).
          </li>
          <li>
            Make <b>one more</b> automation: App → select <b>all</b> those apps → tick only{" "}
            <b>Is Closed</b> → Run Immediately → <b>Log app use</b> with App left <b>empty</b> and
            Event <b>Closed</b>. One close covers every app.
          </li>
          <li>
            Open one of the apps, close it, and watch it show up below. To see an error, open the
            automation in Shortcuts and tap ▶.
          </li>
        </ol>
        <p className="mt-3">
          No Aucosto iPhone app? Use <b>Get Contents of URL</b> instead of Log app use: the URL
          below, Method <b>POST</b>, a header <code>Authorization</code> = <code>Bearer</code> plus
          your location Shortcut secret, and Request Body <b>JSON</b> with <code>app</code> and{" "}
          <code>action</code> (<code>opened</code> or <code>closed</code>).
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" onClick={() => copy("url", endpoint)}>
            {copied === "url" ? "Copied" : "Copy URL"}
          </button>
          <button type="button" className="btn-ghost" onClick={() => copy("opened", openedBody)}>
            {copied === "opened" ? "Copied" : "Copy “opened” body"}
          </button>
          <button type="button" className="btn-ghost" onClick={() => copy("closed", closedBody)}>
            {copied === "closed" ? "Copied" : "Copy “closed” body"}
          </button>
        </div>
      </div>

      <div>
        <p className="font-semibold" style={{ color: "var(--text)" }}>
          Today{summary.todayMinutes > 0 ? ` · ${formatMinutes(summary.todayMinutes)}` : ""}
        </p>
        {summary.today.length === 0 ? (
          <p className="mt-1">No app time yet today.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {summary.today.map((t) => (
              <li key={t.app} className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ background: categoryColor(t.app) }}
                />
                <span style={{ color: "var(--text)" }}>{t.app}</span>
                <span className="ml-auto tabular-nums">
                  {formatMinutes(t.minutes)} · {t.sessions}×
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <p className="font-semibold" style={{ color: "var(--text)" }}>
          Last received
        </p>
        {summary.recent.length === 0 ? (
          <p className="mt-1">Nothing yet. Once an automation runs it appears here within seconds.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {summary.recent.map((r, i) => (
              <li key={`${r.at}-${i}`} className="flex gap-2">
                <span className="tabular-nums" style={{ color: "var(--text-faint)" }}>
                  {formatTime(r.at)}
                </span>
                <span style={{ color: "var(--text)" }}>
                  {r.action === "opened" ? `Opened ${r.app}` : r.app ? `Closed ${r.app}` : "Closed an app"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
