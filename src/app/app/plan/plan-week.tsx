"use client";

// The next seven days at once: each unplanned day with what would go on it,
// and the switch that lets tomorrow plan itself.

import { useState } from "react";
import Link from "@/components/app-link";
import { Card } from "@/components/ui";
import { useSave } from "../_components/use-save";
import { buildWeekAction, setAutoPlanAction, undoBuiltDaysAction } from "./actions";

export type PlanWeekDay = {
  day: string;
  /** "Mon, Jan 11". */
  label: string;
  count: number;
  summary: string;
};

export function PlanWeek({ days, auto }: { days: PlanWeekDay[]; auto: boolean }) {
  const { busy, save } = useSave();
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [on, setOn] = useState(auto);
  const picked = days.filter((day) => !off[day.day]);

  const add = () =>
    save(
      () => buildWeekAction(picked.map((day) => day.day)),
      `Planned ${picked.length} ${picked.length === 1 ? "day" : "days"}.`,
      (result) => undoBuiltDaysAction(result.days),
    );

  const flip = async (next: boolean) => {
    setOn(next);
    const saved = await save(
      () => setAutoPlanAction(next),
      next ? "Tomorrow plans itself from 8 PM." : "Tomorrow waits for you.",
    );
    if (!saved) setOn(!next);
  };

  return (
    <Card as="section" padding="none" className="px-4 py-3.5" data-testid="plan-week">
      <h2 className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
        The next few days
      </h2>
      {days.length === 0 ? (
        <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Nothing to add: every day ahead is planned, off, or has no pattern to go on yet.
        </p>
      ) : (
        <>
          <ul className="mt-1">
            {days.map((day, index) => (
              <li
                key={day.day}
                className="flex min-h-[2.75rem] items-start gap-3 py-2"
                style={index > 0 ? { borderTop: "1px solid var(--border-faint)" } : undefined}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ accentColor: "var(--text)" }}
                  aria-label={`Plan ${day.label}`}
                  checked={!off[day.day]}
                  disabled={busy}
                  onChange={(event) => {
                    const { checked } = event.target;
                    setOff((current) => ({ ...current, [day.day]: !checked }));
                  }}
                />
                <Link href={`/app/plan?day=${day.day}`} className="min-w-0 flex-1 hover:underline">
                  <span className="block text-[0.875rem]" style={{ color: "var(--text)" }}>
                    {day.label} · {day.count} {day.count === 1 ? "block" : "blocks"}
                  </span>
                  <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {day.summary}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn-ink mt-2 h-9 px-3.5 text-[0.8125rem]"
            disabled={busy || picked.length === 0}
            onClick={add}
          >
            {busy ? "Saving…" : picked.length === 0 ? "Tick a day to plan it" : `Plan ${picked.length} ${picked.length === 1 ? "day" : "days"}`}
          </button>
        </>
      )}
      <label
        className="mt-3 flex min-h-[2.75rem] cursor-pointer items-start gap-3 border-t pt-3"
        style={{ borderColor: "var(--border-faint)" }}
      >
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0"
          style={{ accentColor: "var(--text)" }}
          checked={on}
          disabled={busy}
          onChange={(event) => void flip(event.target.checked)}
        />
        <span className="min-w-0">
          <span className="block text-[0.875rem]" style={{ color: "var(--text)" }}>
            Plan tomorrow by itself
          </span>
          <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            If you haven&apos;t planned it by 8 PM, the blocks go on as drafts. Undo is on Today.
          </span>
        </span>
      </label>
    </Card>
  );
}
