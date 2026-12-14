"use client";

// "Quiet day so far": nothing logged by late morning and no plan, so the day
// is drafted for you from your usual day and what the phone saw (rules in
// src/lib/quiet-day.ts). Usual blocks come ticked; a stretch nobody knows
// about offers one-tap names from what you usually log. "Log these" saves
// the ticked rows, Undo takes them back, "Not today" hides the card. No
// transition wraps the refresh (on the hub that left buttons stuck).

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatMinutes } from "@/lib/learned-durations";
import type { QuietDayView, QuietLabel, QuietPhoneView, QuietRowView } from "@/lib/quiet-day";
import { dismissQuietDayAction, fillQuietDayAction, undoQuietDayAction } from "./quiet-day-actions";

type RowState = { checked: boolean; title: string; editing: boolean };

const cardStyle = {
  background: "var(--accent-tint)",
  borderColor: "var(--accent-tint-strong)",
  borderLeft: "3px solid var(--accent)",
} as const;

export function QuietDayCard({ view }: { view: QuietDayView }) {
  const router = useRouter();
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [filled, setFilled] = useState<{ count: number; minutes: number } | null>(
    view.state === "filled" ? { count: view.count, minutes: view.minutes } : null,
  );
  const [rows, setRows] = useState<RowState[]>(() =>
    view.state === "draft"
      ? view.rows.map((row) => ({
          checked: row.kind === "usual",
          title: row.kind === "usual" ? row.title : "",
          editing: false,
        }))
      : [],
  );

  const draft = view.state === "draft" ? view : null;
  const picked = useMemo(
    () =>
      draft
        ? draft.rows
            .map((row, index) => ({ row, state: rows[index]! }))
            .filter(({ state }) => state.checked && state.title.trim().length > 0)
        : [],
    [draft, rows],
  );
  const pickedMinutes = picked.reduce((sum, { row }) => sum + row.minutes, 0);

  if (hidden) return null;

  const update = (index: number, change: Partial<RowState>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...change } : row)));

  const hide = () => {
    setHidden(true);
    dismissQuietDayAction()
      .then(() => router.refresh())
      .catch(() => setHidden(false));
  };

  const log = () => {
    if (picked.length === 0) return;
    setBusy(true);
    setNote(null);
    fillQuietDayAction(
      picked.map(({ row, state }) => ({
        title: state.title.trim(),
        startsAtIso: row.startsAtIso,
        endsAtIso: row.endsAtIso,
      })),
    )
      .then((result) => {
        setBusy(false);
        if (!result.ok) {
          setNote(result.error);
          return;
        }
        setFilled({ count: result.created, minutes: result.minutes });
        if (result.skipped > 0) {
          setNote(`${result.skipped} skipped: something was logged there since.`);
        }
        router.refresh();
      })
      .catch(() => {
        setBusy(false);
        setNote("Could not log those.");
      });
  };

  const undo = () => {
    setBusy(true);
    undoQuietDayAction()
      .then((result) => {
        setBusy(false);
        if (!result.ok) {
          setNote(result.error);
          return;
        }
        setFilled(null);
        setNote(`Took back ${result.removed}.`);
        router.refresh();
      })
      .catch(() => {
        setBusy(false);
        setNote("Could not take them back.");
      });
  };

  if (filled) {
    return (
      <section
        id="quiet-day"
        data-testid="quiet-day-card"
        className="fade-in rounded-lg border px-4 py-3"
        style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
              Logged {filled.count} from your usual day ({formatMinutes(filled.minutes)})
            </p>
            <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {note ?? "Fix any of them on the Time page."}
            </p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={undo} disabled={busy}>
              Undo
            </button>
            <button type="button" className="btn-ink h-8 px-3 text-[0.75rem]" onClick={hide} disabled={busy}>
              OK
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!draft) return null;

  type Item =
    | { type: "row"; index: number; row: QuietRowView; at: string }
    | { type: "phone"; phone: QuietPhoneView; at: string };
  const items: Item[] = [
    ...draft.rows.map((row, index) => ({ type: "row" as const, index, row, at: row.startsAtIso })),
    ...draft.phone.map((phone) => ({ type: "phone" as const, phone, at: phone.startsAtIso })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <section id="quiet-day" data-testid="quiet-day-card" className="fade-in rounded-lg border px-4 py-4" style={cardStyle}>
      <p
        className="text-[0.6875rem] font-semibold uppercase tracking-wider"
        style={{ color: "var(--accent-strong)" }}
      >
        Quiet day so far
      </p>
      <p className="mt-1 text-[0.9375rem] font-semibold" style={{ color: "var(--text)" }}>
        {draft.headline}
      </p>
      <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        {draft.rows.some((row) => row.kind === "usual")
          ? "Here's your usual day around what your phone saw. Untick what didn't happen."
          : "Name what you were doing and it's logged."}
      </p>

      {items.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {items.map((item) =>
            item.type === "phone" ? (
              <li
                key={`phone-${item.at}`}
                className="flex items-center gap-2.5 py-1 text-[0.8125rem]"
                style={{ color: "var(--text-faint)" }}
              >
                <span className="w-5 shrink-0 text-center" aria-hidden>
                  ✓
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {item.phone.label} · from your phone
                </span>
                <span className="shrink-0 tabular-nums">{item.phone.when}</span>
              </li>
            ) : (
              <QuietRowItem
                key={`row-${item.index}`}
                row={item.row}
                state={rows[item.index]!}
                labels={draft.labels}
                onChange={(change) => update(item.index, change)}
              />
            ),
          )}
        </ul>
      ) : (
        <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Nothing to fill in yet.
        </p>
      )}

      {draft.learning && !draft.rows.some((row) => row.kind === "usual") ? (
        <p className="mt-2 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {draft.learning}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-ink h-9 px-3.5 text-[0.8125rem]"
          onClick={log}
          disabled={busy || picked.length === 0}
          data-testid="quiet-day-log"
        >
          {picked.length === 0
            ? "Pick what to log"
            : `Log ${picked.length} · ${formatMinutes(pickedMinutes)}`}
        </button>
        <button type="button" className="btn-ghost h-9 px-3 text-[0.8125rem]" onClick={hide} disabled={busy}>
          Not today
        </button>
      </div>
      {note ? (
        <p className="mt-1.5 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </section>
  );
}

function QuietRowItem({
  row,
  state,
  labels,
  onChange,
}: {
  row: QuietRowView;
  state: RowState;
  labels: QuietLabel[];
  onChange: (change: Partial<RowState>) => void;
}) {
  const named = state.title.trim().length > 0;
  return (
    <li className="py-1">
      <div className="flex items-center gap-2.5">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0"
          checked={state.checked && named}
          disabled={!named}
          onChange={(event) => onChange({ checked: event.target.checked })}
          aria-label={named ? `Log ${state.title}` : "Name this stretch first"}
        />
        <div className="min-w-0 flex-1">
          {state.editing ? (
            <input
              className="field h-8 w-full text-[0.8125rem]"
              value={state.title}
              autoFocus
              maxLength={80}
              placeholder="What were you doing?"
              onChange={(event) => onChange({ title: event.target.value, checked: true })}
              onBlur={() => onChange({ editing: false })}
              onKeyDown={(event) => {
                if (event.key === "Enter") onChange({ editing: false });
              }}
            />
          ) : named ? (
            <button
              type="button"
              className="max-w-full truncate text-left text-[0.875rem]"
              style={{ color: "var(--text)" }}
              onClick={() => onChange({ editing: true })}
              aria-label={`Rename ${state.title}`}
            >
              {state.title}
            </button>
          ) : (
            <span className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
              What was this?
            </span>
          )}
        </div>
        <span className="shrink-0 text-[0.75rem] tabular-nums" style={{ color: "var(--text-muted)" }}>
          {row.when}
          <span className="hidden sm:inline"> · {formatMinutes(row.minutes)}</span>
        </span>
      </div>
      {row.kind === "gap" && !state.editing ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5 pl-[1.875rem]">
          {labels.map((label) => {
            const active = state.title.trim().toLowerCase() === label.label.toLowerCase();
            return (
              <button
                key={label.label}
                type="button"
                className="btn-ghost h-7 rounded-full px-2.5 text-[0.75rem]"
                style={active ? { background: "var(--accent-tint-strong)", color: "var(--text)" } : undefined}
                aria-pressed={active}
                onClick={() =>
                  onChange(active ? { title: "", checked: false } : { title: label.label, checked: true })
                }
              >
                {label.label}
              </button>
            );
          })}
          <button
            type="button"
            className="btn-ghost h-7 rounded-full px-2.5 text-[0.75rem]"
            onClick={() => onChange({ editing: true })}
          >
            Other…
          </button>
        </div>
      ) : null}
    </li>
  );
}
