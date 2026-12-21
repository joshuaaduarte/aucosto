"use client";

// The day as one strip (rules: src/lib/day-ledger.ts): tracked time in its
// category colour, what a device saw (the Mac, a place, a watched phone app)
// in a lighter band, and unknown stretches left empty. Under it, what one tap
// can turn into tracked time: device evidence first, then the unknown gaps.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, SectionLabel } from "@/components/ui";
import { quickFillGap, undoQuickFill, type QuickFillUndo } from "./actions";
import { setMacRuleAction, stopMacRuleAction } from "./mac-rule-actions";

export type StripSegment = {
  kind: "tracked" | "mac" | "place" | "phone" | "unknown";
  label: string;
  color: string;
  startIso: string;
  endIso: string;
  minutes: number;
};

export type StripChip = { label: string; category: string | null; projectId?: string | null };

/** "Always log Claude on weekday mornings as Dash": offered once you've given that answer before. */
export type StripAlways = {
  app: string;
  part: "morning" | "afternoon" | "evening";
  weekend: boolean;
  /** "Claude on weekday mornings" */
  scope: string;
  label: string;
  category: string | null;
};

export type StripRow = {
  key: string;
  kind: "mac" | "place" | "unknown";
  /** "On the Mac: Claude, Chrome" / "Costco Newark" / "Unknown" */
  title: string;
  /** "Maybe Dash (planned then)": why the first choice leads. */
  why: string | null;
  startIso: string;
  endIso: string;
  minutes: number;
  chips: StripChip[];
  always: StripAlways | null;
};

export type DayStripProps = {
  headline: string;
  /** "Awake since 6:40 AM" plus where that came from. */
  since: string;
  segments: StripSegment[];
  totals: { label: string; minutes: number; color: string; faint: boolean }[];
  rows: StripRow[];
  /** Mac time that logs itself. */
  rules: { key: string; scope: string; label: string }[];
  /** Shown when the Mac job hasn't sent device activity yet. */
  hint: string | null;
};

function words(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 && m > 0 ? `${h}h ${m}m` : h > 0 ? `${h}h` : `${m}m`;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const ROWS_SHOWN = 4;

export function DayStrip({ headline, since, segments, totals, rows, rules, hint }: DayStripProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<Record<string, { label: string; undo: QuickFillUndo; always: StripAlways | null }>>({});
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  // "Other": the one row whose name is being typed.
  const [typing, setTyping] = useState<{ key: string; text: string } | null>(null);
  const total = segments.reduce((sum, segment) => sum + segment.minutes, 0);

  const log = (row: StripRow, chip: StripChip) => {
    setError(null);
    startTransition(async () => {
      const result = await quickFillGap({
        label: chip.label,
        category: chip.category,
        startedAt: row.startIso,
        endedAt: row.endIso,
        estimated: true,
        projectId: chip.projectId ?? null,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDone((prev) => ({ ...prev, [row.key]: { label: chip.label, undo: result.undo, always: row.always?.label === chip.label ? row.always : null } }));
      router.refresh();
    });
  };

  const setAlways = (key: string, always: StripAlways) => {
    setError(null);
    startTransition(async () => {
      const { app, part, weekend, label, category } = always;
      const result = await setMacRuleAction({ app, part, weekend, label, category });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDone((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], always: null } } : prev));
      router.refresh();
    });
  };

  const stopRule = (key: string) => {
    setError(null);
    startTransition(async () => {
      const result = await stopMacRuleAction(key);
      if (!result.ok) setError(result.error);
      router.refresh();
    });
  };

  const undo = (key: string) => {
    const entry = done[key];
    if (!entry) return;
    startTransition(async () => {
      const result = await undoQuickFill(entry.undo);
      if (!result.ok) {
        setError(result.error ?? "Could not undo that.");
        return;
      }
      setDone((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      router.refresh();
    });
  };

  const doneRows = Object.entries(done);
  const open = rows.filter((row) => !done[row.key]);
  const shown = expanded ? open : open.slice(0, ROWS_SHOWN);

  return (
    <Card data-testid="day-strip">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[1rem] font-semibold" style={{ color: "var(--text)" }}>
          {headline}
        </p>
        <p className="text-[0.75rem] tabular" style={{ color: "var(--text-faint)" }}>
          {since}
        </p>
      </div>

      {total > 0 ? (
        <div
          className="mt-3 flex h-5 w-full overflow-hidden rounded"
          style={{ background: "var(--paper-well)", border: "1px solid var(--border-faint)" }}
          role="img"
          aria-label={headline}
        >
          {segments.map((segment, index) => (
            <span
              key={`${segment.startIso}-${index}`}
              title={`${segment.label} · ${clock(segment.startIso)} to ${clock(segment.endIso)} · ${words(segment.minutes)}`}
              style={{
                width: `${(segment.minutes / total) * 100}%`,
                background: segment.kind === "unknown" ? "transparent" : segment.color,
                opacity: segment.kind === "tracked" ? 1 : 0.45,
              }}
            />
          ))}
        </div>
      ) : null}

      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {totals
          .filter((item) => item.minutes > 0)
          .map((item) => (
            <li key={item.label} className="flex items-center gap-1.5 text-[0.75rem] tabular" style={{ color: "var(--text-muted)" }}>
              <span
                aria-hidden
                className="inline-block h-2 w-2 rounded-sm"
                style={{
                  background: item.color,
                  opacity: item.faint ? 0.45 : 1,
                  border: item.color === "transparent" ? "1px solid var(--border)" : undefined,
                }}
              />
              {item.label} {words(item.minutes)}
            </li>
          ))}
      </ul>

      {doneRows.length > 0 ? (
        <ul className="mt-3 space-y-1">
          {doneRows.map(([key, entry]) => (
            <li key={key} className="flex items-center justify-between gap-3 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              <span className="min-w-0">
                Logged {entry.label} as an estimate.
                {entry.always ? ` Log ${entry.always.scope} as ${entry.always.label} without asking?` : ""}
              </span>
              <span className="flex shrink-0 gap-1.5">
                {entry.always ? (
                  <button
                    type="button"
                    className="btn-ink h-8 px-2.5 text-[0.75rem]"
                    onClick={() => entry.always && setAlways(key, entry.always)}
                    disabled={pending}
                  >
                    Always
                  </button>
                ) : null}
                <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={() => undo(key)} disabled={pending}>
                  Undo
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {shown.length > 0 ? (
        <div className="mt-4">
          <SectionLabel>One tap to log</SectionLabel>
          <ul className="mt-1">
            {shown.map((row, index) => (
              <li
                key={row.key}
                className="py-2.5"
                style={index > 0 ? { borderTop: "1px solid var(--border-faint)" } : undefined}
                data-testid="day-strip-row"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="min-w-0 text-[0.875rem]" style={{ color: "var(--text)" }}>
                    {row.title}
                  </p>
                  <p className="text-[0.75rem] tabular" style={{ color: "var(--text-faint)" }}>
                    {clock(row.startIso)} to {clock(row.endIso)} · {words(row.minutes)}
                  </p>
                </div>
                {row.why ? (
                  <p className="mt-0.5 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                    {row.why}
                  </p>
                ) : null}
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {row.chips.map((chip, index) => (
                    <button
                      key={chip.label}
                      type="button"
                      className={`${index === 0 && (row.why || row.kind !== "unknown") ? "btn-ink" : "btn-ghost"} h-8 px-2.5 text-[0.75rem]`}
                      onClick={() => log(row, chip)}
                      disabled={pending}
                    >
                      {chip.label}
                    </button>
                  ))}
                  {typing?.key === row.key ? (
                    <form
                      className="flex min-w-0 flex-1 gap-1.5"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const label = typing.text.trim();
                        if (!label) return;
                        setTyping(null);
                        log(row, { label, category: null });
                      }}
                    >
                      <input
                        autoFocus
                        className="field h-8 min-w-0 flex-1 px-2"
                        value={typing.text}
                        maxLength={200}
                        placeholder="What was it?"
                        aria-label="What was it?"
                        onChange={(event) => setTyping({ key: row.key, text: event.target.value })}
                      />
                      <button type="submit" className="btn-ink h-8 px-2.5 text-[0.75rem]" disabled={pending || !typing.text.trim()}>
                        Log
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                      onClick={() => setTyping({ key: row.key, text: "" })}
                      disabled={pending}
                    >
                      Other
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {open.length > shown.length ? (
            <button type="button" className="btn-ghost mt-1 text-[0.8125rem]" onClick={() => setExpanded(true)}>
              Show {open.length - shown.length} more
            </button>
          ) : null}
        </div>
      ) : null}

      {rules.length > 0 ? (
        <div className="mt-4" data-testid="mac-rules">
          <SectionLabel>Logs itself the next day</SectionLabel>
          <ul className="mt-1 space-y-1">
            {rules.map((rule) => (
              <li key={rule.key} className="flex items-center justify-between gap-3 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                <span className="min-w-0">
                  {rule.scope}: {rule.label}
                </span>
                <button
                  type="button"
                  className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                  onClick={() => stopRule(rule.key)}
                  disabled={pending}
                  aria-label={`Stop logging ${rule.scope} as ${rule.label}`}
                >
                  Stop
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {error ? (
        <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--attention)" }} role="alert">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p className="mt-3 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {hint}
        </p>
      ) : null}
    </Card>
  );
}
