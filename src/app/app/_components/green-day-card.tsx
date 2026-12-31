"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Card, TaskCheck } from "@/components/ui";
import { dayLevel, gridLine, todayLine, type DayCell, type DayGrid, type TodayCheck } from "@/lib/day-score";
import { categoryColor } from "@/lib/time-categories";
import { tickHabitAction, undoQuickLogHabitAction } from "../habits/actions";
import { DayWall, levelColor } from "./day-wall";
import { useSave } from "./use-save";
import { useSettledRefresh } from "./use-settled-refresh";

// The top of Today: how green the day is, what would make it green, and the
// wall of days it joins. A tick fills the square right away; the server's
// answer replaces it on the next refresh.

export function GreenDayCard({
  grid,
  today,
  checks,
  why,
}: {
  grid: DayGrid;
  today: DayCell;
  checks: TodayCheck[];
  why?: ReactNode;
}) {
  const { busy, save } = useSave();
  const refresh = useSettledRefresh();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const mark = (key: string, on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const isDone = (check: TodayCheck) => check.done || ticked.has(check.key);
  const done = checks.filter(isDone).length;
  // A finished low day is green on its own, whatever the checks say.
  const level = Math.max(today.level, dayLevel(done, checks.length)) as DayCell["level"];
  const wasGreen = today.level >= 3;
  const nowGreen = level >= 3;
  const live = { ...grid };
  if (nowGreen && !wasGreen) {
    live.greenThisWeek += 1;
    live.greenTotal += 1;
    live.run += 1;
    live.best = Math.max(live.best, live.run);
  }

  const tick = async (check: TodayCheck) => {
    mark(check.key, true);
    const saved = await save(
      () => tickHabitAction(check.key),
      `${check.title} done.`,
      async (result) => {
        await undoQuickLogHabitAction({ id: check.key, loggedAt: result.loggedAt });
        mark(check.key, false);
        refresh();
        return { ok: true };
      },
    );
    if (!saved) mark(check.key, false);
  };

  return (
    <Card
      as="section"
      padding="none"
      className="fade-in-delay-1 px-4 py-4 sm:px-5"
      style={
        nowGreen
          ? {
              background: `color-mix(in srgb, ${categoryColor("do")} 9%, var(--bg-page))`,
              borderColor: `color-mix(in srgb, ${categoryColor("do")} 40%, var(--border-soft))`,
            }
          : undefined
      }
      aria-label="Green day"
      data-testid="green-day"
      data-green={nowGreen ? "" : undefined}
    >
      <div className="gap-8 lg:flex lg:items-start">
        <div className="min-w-0 lg:flex-1">
          <div className="flex items-center gap-3">
            <span
              className="h-9 w-9 shrink-0 rounded-[8px] transition-colors duration-500"
              style={{
                background: level > 0 ? levelColor(level) : "var(--bg-tint)",
                boxShadow: level > 0 ? undefined : "inset 0 0 0 1px var(--border)",
              }}
              aria-hidden
            />
            <div className="min-w-0">
              <p className="text-[1.25rem] font-semibold leading-tight tracking-tight tabular" data-testid="green-day-count">
                {done} of {checks.length}
              </p>
              <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                {nowGreen && done < checks.length && dayLevel(done, checks.length) < 3
                  ? "Low day done, so today is green."
                  : todayLine(done, checks.length, today.state === "rest")}
              </p>
            </div>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {checks.map((check) => {
              const checked = isDone(check);
              const inside = (
                <>
                  <TaskCheck as="span" checked={checked} />
                  <span className="min-w-0 truncate">{check.title}</span>
                  {check.detail ? <span style={{ color: "var(--text-faint)" }}>{check.detail}</span> : null}
                </>
              );
              const chip =
                "inline-flex min-h-9 max-w-full items-center gap-2 rounded-full border px-3 py-1 text-[0.8125rem]";
              const style = {
                borderColor: "var(--border-soft)",
                color: checked ? "var(--text-muted)" : "var(--text)",
              };
              return (
                <li key={check.key} className="max-w-full">
                  {check.kind === "tick" && !checked ? (
                    <button
                      type="button"
                      className={`${chip} hover:bg-[var(--bg-tint)]`}
                      style={style}
                      disabled={busy}
                      onClick={() => void tick(check)}
                      aria-label={`Mark ${check.title} done`}
                    >
                      {inside}
                    </button>
                  ) : (
                    <Link href={check.href} className={`${chip} hover:bg-[var(--bg-tint)]`} style={style}>
                      {inside}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="mt-4 min-w-0 lg:mt-0 lg:shrink-0">
          <DayWall weeks={grid.weeks} todayKey={grid.todayKey} todayLevel={level} line={gridLine(live)} />
        </div>
      </div>
      {why}
    </Card>
  );
}
