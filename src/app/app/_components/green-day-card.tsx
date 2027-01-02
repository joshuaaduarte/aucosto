"use client";

import Link from "@/components/app-link";
import { useState, type ReactNode } from "react";
import { Card, FoldChevron, StatTile, TaskCheck } from "@/components/ui";
import { STREAK_GOAL_DAYS } from "@/lib/app-streak";
import { dayLevel, gridLine, todayLine, type DayCell, type DayGrid, type TodayCheck } from "@/lib/day-score";
import { categoryColor } from "@/lib/time-categories";
import { tickHabitAction, undoQuickLogHabitAction } from "../habits/actions";
import { DaySquare, levelColor } from "./day-wall";
import { useSave } from "./use-save";
import { useSettledRefresh } from "./use-settled-refresh";

// The first line of Today: how green the day is and this week's squares. It
// opens in place to the checks that make it green; the year is on Habits. A
// tick fills the square right away; the server's answer replaces it on the
// next refresh.

export function GreenDayCard({
  grid,
  today,
  checks,
  yesterday,
  why,
}: {
  grid: DayGrid;
  today: DayCell;
  checks: TodayCheck[];
  yesterday: { cell: DayCell; open: TodayCheck[] } | null;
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
  const checksLevel = dayLevel(done, checks.length);
  // A finished low day is green on its own, whatever the checks say.
  const lowDone = today.level >= 3 && dayLevel(today.done, today.total) < 3;
  const level = (lowDone ? Math.max(3, checksLevel) : checksLevel) as DayCell["level"];
  const green = level >= 3;
  const gained = green && today.level < 3 ? 1 : 0;
  const live = { ...grid, greenThisWeek: grid.greenThisWeek + gained, greenTotal: grid.greenTotal + gained, run: grid.run + gained };

  const tick = async (check: TodayCheck, day: "today" | "yesterday") => {
    const key = day === "today" ? check.key : `yesterday:${check.key}`;
    mark(key, true);
    const saved = await save(
      () => tickHabitAction(check.key, day),
      day === "today" ? `${check.title} done.` : `${check.title} done yesterday.`,
      async (result) => {
        await undoQuickLogHabitAction({ id: check.key, loggedAt: result.loggedAt });
        mark(key, false);
        refresh();
        return { ok: true };
      },
    );
    if (!saved) mark(key, false);
  };

  const chips = (list: TodayCheck[], day: "today" | "yesterday") => (
    <ul className="flex flex-wrap gap-2">
      {list.map((check) => {
        const checked = day === "today" ? isDone(check) : ticked.has(`yesterday:${check.key}`);
        const inside = (
          <>
            <TaskCheck as="span" checked={checked} />
            <span className="min-w-0 truncate">{check.title}</span>
            {check.detail ? <span style={{ color: "var(--text-faint)" }}>{check.detail}</span> : null}
          </>
        );
        const chip = "inline-flex min-h-9 max-w-full items-center gap-2 rounded-full border px-3 py-1 text-[0.8125rem] hover:bg-[var(--bg-tint)]";
        const style = { borderColor: "var(--border-soft)", color: checked ? "var(--text-muted)" : "var(--text)" };
        return (
          <li key={check.key} className="max-w-full">
            {check.kind === "tick" && !checked ? (
              <button
                type="button"
                className={chip}
                style={style}
                disabled={busy}
                onClick={() => void tick(check, day)}
                aria-label={`Mark ${check.title} done${day === "yesterday" ? " yesterday" : ""}`}
              >
                {inside}
              </button>
            ) : (
              <Link href={check.href} className={chip} style={style}>
                {inside}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );

  const color = categoryColor("do");
  const week = grid.weeks.at(-1)!;
  const line = lowDone && checksLevel < 3 ? "Low day done, so today is green." : todayLine(done, checks.length, today.state === "rest");
  return (
    <Card
      as="details"
      padding="none"
      className="group fade-in-delay-1"
      style={
        green
          ? {
              background: `color-mix(in srgb, ${color} 9%, var(--bg-page))`,
              borderColor: `color-mix(in srgb, ${color} 40%, var(--border-soft))`,
            }
          : undefined
      }
      aria-label="Green day"
      data-testid="green-day"
      data-green={green ? "" : undefined}
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 px-3.5 py-2.5 [&::-webkit-details-marker]:hidden">
        <span
          className="h-7 w-7 shrink-0 rounded-[6px] transition-colors duration-500"
          style={{
            background: level > 0 ? levelColor(level) : "var(--bg-tint)",
            boxShadow: level > 0 ? undefined : "inset 0 0 0 1px var(--border)",
          }}
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[1rem] font-semibold leading-tight tabular" data-testid="green-day-count">
            {done} of {checks.length}
          </span>
          <span className="block text-[0.75rem] leading-[1.35]" style={{ color: "var(--text-muted)" }}>
            {line}
          </span>
        </span>
        <span className="flex shrink-0 gap-[3px]" aria-hidden data-testid="green-week">
          {week.map((cell) => (
            <DaySquare key={cell.key} cell={cell.key === grid.todayKey ? { ...cell, level } : cell} isToday={cell.key === grid.todayKey} showFuture />
          ))}
        </span>
        <FoldChevron />
      </summary>
      <div className="space-y-3 px-3.5 pb-3.5 pt-1">
        {chips(checks, "today")}
        {yesterday ? (
          <div className="space-y-1.5" data-testid="green-yesterday">
            <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              Yesterday was {yesterday.cell.done} of {yesterday.cell.total}. Did one and forgot to tick it?
            </p>
            {chips(yesterday.open, "yesterday")}
          </div>
        ) : null}
        <p className="flex flex-wrap gap-x-3 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          <span>{gridLine(live)}</span>
          <Link href="/app/habits#green-days" className="underline underline-offset-2">
            See your year
          </Link>
        </p>
        {why}
      </div>
    </Card>
  );
}

/** The week's green days as a tile in Today's numbers. */
export function GreenWeekTile({ grid }: { grid: DayGrid }) {
  return (
    <StatTile
      label="Green days"
      value={`${grid.greenThisWeek} of ${STREAK_GOAL_DAYS}`}
      hint={grid.run >= 2 ? `run of ${grid.run}` : "this week"}
      href="/app/habits#green-days"
      data-testid="green-week-tile"
    />
  );
}
