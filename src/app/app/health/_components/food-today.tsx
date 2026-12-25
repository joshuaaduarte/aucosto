"use client";

// The live part of the Food card: the meal form, today's meals (tap one to
// change it), and water and coffee in one tap. Every log can be undone.

import { useState, useTransition } from "react";
import type { UsualMeal } from "@/lib/meals";
import { UndoToast, type UndoToastState } from "../../finance/_components/undo-toast";
import { logDrinkAction, removeHealthLogAction } from "../actions";
import { MealForm, type MealDraft } from "./meal-form";

export type FoodRow = MealDraft & {
  title: string;
  /** "8:10 AM" */
  timeLabel: string;
  tags: string | null;
  fromTime: boolean;
};

export type DrinkCount = { count: number; lastLabel: string | null };

export function FoodToday({
  rows,
  usual,
  water,
  coffee,
  lastCoffee,
}: {
  rows: FoodRow[];
  usual: UsualMeal[];
  water: DrinkCount;
  coffee: DrinkCount;
  /** "12:00 PM": when a cup starts to cost sleep. */
  lastCoffee: string;
}) {
  const [toast, setToast] = useState<UndoToastState>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const showLogged = (log: { id: string; message: string }) =>
    setToast((current) => ({
      id: (current?.id ?? 0) + 1,
      message: log.message,
      onUndo: async () => {
        await removeHealthLogAction(log.id);
      },
    }));

  const drink = (kind: "water" | "coffee") => {
    setError(null);
    start(async () => {
      const result = await logDrinkAction(kind).catch(() => ({ ok: false as const, error: "Couldn't log it. Try again." }));
      if (result.ok) showLogged(result);
      else setError(result.error);
    });
  };

  const remove = (id: string) => {
    setError(null);
    start(async () => {
      const result = await removeHealthLogAction(id).catch(() => ({ ok: false as const, error: "Couldn't remove it. Try again." }));
      if (result.ok) setOpenId(null);
      else setError(result.error);
    });
  };

  return (
    <div className="space-y-4">
      <MealForm usual={usual} onLogged={showLogged} />

      {rows.length > 0 ? (
        <ul data-testid="meals-today">
          {rows.map((row) => (
            <li key={row.id} className="border-t py-2" style={{ borderColor: "var(--border-soft)" }}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between gap-3 text-left"
                aria-expanded={openId === row.id}
                onClick={() => setOpenId(openId === row.id ? null : row.id)}
              >
                <span className="min-w-0">
                  <span className="block text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                    {row.title}
                  </span>
                  <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {[row.tags, row.fromTime ? "from your time" : null].filter(Boolean).join(" · ") ||
                      (row.text ? "Tap to change" : "Tap to add what it was")}
                  </span>
                </span>
                <span className="tabular shrink-0 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                  {row.timeLabel}
                </span>
              </button>
              {openId === row.id ? (
                <div className="mt-3 space-y-2">
                  <MealForm usual={[]} editing={row} onLogged={() => setOpenId(null)} />
                  <button type="button" className="btn-ghost" disabled={pending} onClick={() => remove(row.id)}>
                    Remove
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ["water", "💧", "Water", water],
            ["coffee", "☕", "Coffee", coffee],
          ] as const
        ).map(([kind, emoji, label, count]) => (
          <button
            key={kind}
            type="button"
            disabled={pending}
            onClick={() => drink(kind)}
            className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left hover:bg-bg-hover"
            style={{ borderColor: "var(--border-soft)" }}
            aria-label={`Log ${kind === "water" ? "a glass of water" : "a coffee"}`}
            data-testid={`log-${kind}`}
          >
            <span className="min-w-0">
              <span className="block text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                <span aria-hidden>{emoji}</span> {label} {count.count > 0 ? count.count : ""}
              </span>
              <span className="block truncate text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
                {count.lastLabel ? `last ${count.lastLabel}` : kind === "coffee" ? `best before ${lastCoffee}` : "none today"}
              </span>
            </span>
            <span aria-hidden className="text-[1.125rem]" style={{ color: "var(--text-faint)" }}>
              +
            </span>
          </button>
        ))}
      </div>
      {error ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--attention)" }} role="alert">
          {error}
        </p>
      ) : null}
      <UndoToast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
