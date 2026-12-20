"use client";

// The day as a line of stops. The ones Aucosto is asking about carry its
// best guess and the other places it could have been: Yes logs it, a chip
// picks another, "Something else" takes your words. Answers show at once
// and roll back if the save fails. Used on /app/day and inside Today's row.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { categoryColor } from "@/lib/time-categories";
import { durationWords, type StopView } from "../_lib";
import { StopSpot, type SpotPoint } from "./stop-spot";
import { confirmStopAction, confirmSureStopsAction, skipStopAction, undoStopAction } from "../actions";

type Local = { status: "logged" | "skipped" | "ask"; as?: string };

export function DayTimeline({
  stops,
  day,
  active = null,
  onActive,
  onlyAsks = false,
  home = null,
}: {
  stops: StopView[];
  /** YYYY-MM-DD */
  day: string;
  active?: string | null;
  onActive?: (id: string) => void;
  /** Today's row: just the questions. */
  onlyAsks?: boolean;
  /** Home's pin: a dot on each question's map, for bearings. */
  home?: SpotPoint | null;
}) {
  const router = useRouter();
  const [local, setLocal] = useState<Record<string, Local>>({});
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, start] = useTransition();

  // The server's word wins once it agrees an answer was given or undone.
  const shown = stops.map((stop) => {
    const mine = local[stop.id];
    if (!mine) return stop;
    if (mine.status === "ask") return stop.status === "logged" || stop.status === "skipped" ? { ...stop, status: "ask" as const, as: null } : stop;
    return stop.status === "ask" ? { ...stop, status: mine.status, as: mine.as ?? null } : stop;
  });
  const sure = shown.filter((stop) => stop.status === "ask" && stop.confidence !== "ask" && stop.label);
  const rows = onlyAsks ? shown.filter((stop) => stop.status === "ask" || local[stop.id]) : shown;

  function act(ids: string[], next: Local, work: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    setTyping(null);
    setText("");
    const before = local;
    setLocal((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, next])) }));
    start(async () => {
      const result = await work().catch(() => ({ ok: false, error: "No connection. Try again." }));
      if (!result.ok) {
        setLocal(before);
        setError(result.error ?? "That didn't work.");
        return;
      }
      router.refresh();
    });
  }

  const yes = (stop: StopView, name?: string) =>
    act([stop.id], { status: "logged", as: name ?? stop.label ?? stop.title }, () => confirmStopAction(stop.id, name));

  return (
    <div className="flex flex-col gap-3">
      {sure.length > 1 ? (
        <button
          type="button"
          className="btn-ink h-10 w-full justify-center px-4 text-[0.875rem]"
          disabled={busy}
          onClick={() => {
            setError(null);
            const ids = sure.map((stop) => stop.id);
            setLocal((prev) => ({
              ...prev,
              ...Object.fromEntries(sure.map((stop) => [stop.id, { status: "logged", as: stop.label ?? stop.title } as Local])),
            }));
            start(async () => {
              const result = await confirmSureStopsAction(day).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
              if (!result.ok) {
                setLocal((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
                setError(result.error);
                return;
              }
              router.refresh();
            });
          }}
        >
          Looks right, log all {sure.length}
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="text-[0.8125rem]" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
      <ol className="flex flex-col">
        {rows.map((stop, index) => {
          const asking = stop.status === "ask";
          const color = stop.status === "home" ? "var(--text-ghost)" : categoryColor(stop.category);
          const quiet = stop.status === "home" || stop.status === "skipped";
          return (
            <li key={stop.id} data-stop={stop.status} className="relative flex gap-3 pb-4 last:pb-0">
              {index < rows.length - 1 ? (
                <span aria-hidden className="absolute bottom-0 left-[1.0625rem] top-9 w-px" style={{ background: "var(--border)" }} />
              ) : null}
              <button
                type="button"
                aria-label={`Show ${stop.title} on the map`}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-[1rem] transition-transform"
                style={{
                  borderColor: color,
                  // White in dark mode too, like the map pins: dark emoji vanish otherwise.
                  background: "#fff",
                  opacity: quiet ? 0.6 : 1,
                  transform: active === stop.id ? "scale(1.15)" : undefined,
                }}
                onClick={() => onActive?.(stop.id)}
              >
                <span aria-hidden>{stop.emoji}</span>
              </button>
              <div className="min-w-0 flex-1 pt-0.5">
                {!onlyAsks && stop.leg ? (
                  <p className="mb-0.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {stop.leg.by === "drive" ? "🚗" : "🚶"} {stop.leg.text}
                  </p>
                ) : null}
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-[0.875rem] font-semibold" style={{ color: quiet ? "var(--text-muted)" : "var(--text)" }}>
                    {asking ? (stop.label ? `${stop.label}?` : `${stop.title}: ${stop.options.length > 1 ? "which was it?" : "what was this?"}`) : stop.status === "logged" ? (stop.as ?? stop.title) : stop.title}
                  </p>
                  <span className="shrink-0 text-[0.75rem] tabular" style={{ color: "var(--text-faint)" }}>
                    {durationWords(stop.minutes)}
                  </span>
                </div>
                <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                  {stop.when}
                  {asking && stop.why ? ` · ${stop.why}` : ""}
                  {stop.status === "tracked" ? ` · tracked as ${stop.as}` : ""}
                  {stop.status === "here" ? " · you're here now" : ""}
                  {stop.status === "skipped" ? " · skipped" : ""}
                  {stop.status === "logged" ? " · logged ✓" : ""}
                  {stop.status === "logged" || stop.status === "skipped" ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="underline [@media(pointer:coarse)]:min-h-[2rem]"
                        disabled={busy}
                        onClick={() => act([stop.id], { status: "ask" }, () => undoStopAction(stop.id))}
                      >
                        Undo
                      </button>
                    </>
                  ) : null}
                </p>
                {asking ? (
                  <Card tone="tint" padding="none" className="mt-2 p-2.5">
                    {onlyAsks ? <StopSpot spot={stop} label={stop.label ?? stop.title} home={home} /> : null}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {stop.label ? (
                        <button type="button" className="btn-ink h-9 px-4 text-[0.8125rem]" disabled={busy} onClick={() => yes(stop)}>
                          Yes
                        </button>
                      ) : null}
                      {stop.options.slice(0, 4).map((option) => (
                        <button
                          key={option.name}
                          type="button"
                          className="inline-flex min-h-[2.25rem] max-w-full items-center gap-1 rounded-full border px-3 text-[0.8125rem] transition-colors hover:bg-bg-hover"
                          style={{ borderColor: "var(--border)", background: "var(--bg-page)", color: "var(--text)" }}
                          disabled={busy}
                          onClick={() => yes(stop, option.name)}
                        >
                          <span aria-hidden>{option.emoji}</span>
                          <span className="truncate">{option.name}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        className="btn-ghost h-9 px-2.5 text-[0.8125rem]"
                        disabled={busy}
                        onClick={() => {
                          setTyping(typing === stop.id ? null : stop.id);
                          setText("");
                        }}
                      >
                        Something else
                      </button>
                      <button
                        type="button"
                        className="btn-ghost h-9 px-2.5 text-[0.8125rem]"
                        disabled={busy}
                        onClick={() => act([stop.id], { status: "skipped" }, () => skipStopAction(stop.id))}
                      >
                        Skip
                      </button>
                    </div>
                    {typing === stop.id ? (
                      <form
                        className="mt-2 flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (text.trim()) yes(stop, text.trim());
                        }}
                      >
                        <input
                          autoFocus
                          className="field min-w-0 flex-1"
                          aria-label="What was this stop?"
                          placeholder="Where were you, or what was it?"
                          maxLength={60}
                          value={text}
                          onChange={(event) => setText(event.target.value)}
                        />
                        <button type="submit" className="btn-ink h-10 px-4 text-[0.8125rem]" disabled={busy || !text.trim()}>
                          Log it
                        </button>
                      </form>
                    ) : null}
                  </Card>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
