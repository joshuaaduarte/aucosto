"use client";

// The focus project on Mini Josh's page: the drone on his bench while a
// focus timer runs (ticking here, from when the drone was started), what
// he's built, his parts, and the shop. Rules: src/lib/mini-me-focus.ts.

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { DRONE_MINUTES, PARTS_PER_DRONE, type FocusView } from "@/lib/mini-me-focus";
import { buyMiniItemAction, miniMeFixAction } from "../actions";

function useMinutesSince(startMs: number | null): number {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (startMs === null) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, [startMs]);
  if (startMs === null || now === null) return 0;
  return Math.max(0, (now - startMs) / 60_000);
}

export function FocusProject({ focus }: { focus: FocusView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const since = useMinutesSince(focus.buildStartMs);
  const minutes = focus.buildStartMs !== null ? since : focus.buildMinutes;
  const into = Math.min(DRONE_MINUTES, minutes % DRONE_MINUTES);
  const pct = Math.round((into / DRONE_MINUTES) * 100);

  const run = (fn: () => Promise<{ ok: boolean; note?: string; error?: string }>) => {
    setNote(null);
    startTransition(async () => {
      const result = await fn();
      setNote(result.ok ? (result.note ?? null) : (result.error ?? null));
      if (result.ok) router.refresh();
    });
  };

  return (
    <section className="space-y-4 rounded-xl border p-4" style={{ borderColor: "var(--border-soft)" }} data-testid="focus-project">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[0.8125rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
          Focus project
        </h2>
        <span className="text-[0.8125rem] font-semibold" style={{ color: "var(--text)" }} data-testid="focus-parts">
          ⚙️ {focus.parts} {focus.parts === 1 ? "part" : "parts"}
        </span>
      </div>

      {focus.building ? (
        <div className="space-y-1.5" data-testid="focus-building">
          <p className="text-[0.9375rem]" style={{ color: "var(--text)" }}>
            Building a drone at his bench{focus.timerLabel ? ` while you do ${focus.timerLabel}` : ""}.
          </p>
          <div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--bg-hover)" }}>
            <div className="h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: "#5D9A6B" }} />
          </div>
          <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {Math.floor(into)} of {DRONE_MINUTES} min. Stay off your watched apps and it&apos;s done, worth {PARTS_PER_DRONE} parts.
          </p>
        </div>
      ) : focus.distracted ? (
        <p className="text-[0.9375rem]" style={{ color: "var(--text)" }} data-testid="focus-dropped">
          He dropped the drone when {focus.lastDrop?.app ?? "a watched app"} opened. Close it and he starts a new one.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-[0.9375rem]" style={{ color: "var(--text)" }}>
            Start a focus timer and he builds a drone. {DRONE_MINUTES} minutes off your watched apps earns {PARTS_PER_DRONE} parts.
          </p>
          <button
            type="button"
            className="btn-ghost text-[0.8125rem]"
            disabled={pending}
            onClick={() => run(() => miniMeFixAction("start_focus"))}
            data-testid="focus-start"
          >
            Start a focus timer
          </button>
        </div>
      )}

      <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        {`${focus.dronesBuilt} ${focus.dronesBuilt === 1 ? "drone" : "drones"} built in the last 30 days.`} Opening a watched app mid-timer makes him drop the one he&apos;s on.
      </p>

      <div className="space-y-2">
        <h3 className="text-[0.8125rem] font-semibold" style={{ color: "var(--text)" }}>
          Parts shop
        </h3>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {focus.shop.map((item) => (
            <li
              key={item.key}
              className="flex flex-col gap-1.5 rounded-lg border px-3 py-2.5"
              style={{ borderColor: "var(--border-soft)" }}
              data-testid={`shop-${item.key}`}
            >
              <span className="flex items-center gap-2">
                <span className="text-[1.25rem]" aria-hidden>
                  {item.icon}
                </span>
                <span className="text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                  {item.name}
                </span>
              </span>
              <span className="text-[0.6875rem] leading-snug" style={{ color: "var(--text-faint)" }}>
                {item.blurb}
              </span>
              {item.owned ? (
                <span className="text-[0.75rem] font-medium" style={{ color: "#2f6b3a" }}>
                  {item.kind === "outfit" ? "He's wearing it" : "In his room"}
                </span>
              ) : (
                <button
                  type="button"
                  className="btn-ghost self-start text-[0.75rem]"
                  disabled={pending || !item.affordable}
                  onClick={() => run(() => buyMiniItemAction(item.key))}
                  data-testid={`buy-${item.key}`}
                >
                  ⚙️ {item.cost}
                </button>
              )}
            </li>
          ))}
        </ul>
        {note ? (
          <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }} role="status">
            {note}
          </p>
        ) : null}
      </div>
    </section>
  );
}
