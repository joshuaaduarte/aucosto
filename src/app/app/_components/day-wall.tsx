"use client";

import { useState, type CSSProperties } from "react";
import { cellLine, type DayCell, type DayLevel } from "@/lib/day-score";
import { categoryColor } from "@/lib/time-categories";

// The wall of days: one square each, Monday at the top, newest week on the
// right. Tap a square to read that day. Blank days are only an outline; a
// miss is never marked.

const GREEN = categoryColor("do");
const STRENGTH: Record<DayLevel, number> = { 0: 0, 1: 22, 2: 45, 3: 78, 4: 100 };

export function levelColor(level: DayLevel): string {
  return level === 4 ? GREEN : `color-mix(in srgb, ${GREEN} ${STRENGTH[level]}%, var(--bg-page))`;
}

function cellStyle(cell: DayCell, isToday: boolean, picked: boolean): CSSProperties {
  if (cell.state === "future") return { visibility: "hidden" };
  const outline = picked
    ? "0 0 0 1.5px var(--text)"
    : isToday
      ? `0 0 0 1.5px var(--bg-page), 0 0 0 3px ${GREEN}`
      : null;
  if (cell.level > 0) return { background: levelColor(cell.level), boxShadow: outline ?? undefined };
  if (cell.state === "rest") {
    return {
      background: "color-mix(in srgb, var(--text-faint) 22%, transparent)",
      boxShadow: outline ?? undefined,
    };
  }
  return {
    background: "var(--bg-tint)",
    boxShadow: outline ?? "inset 0 0 0 1px color-mix(in srgb, var(--text-faint) 22%, transparent)",
  };
}

export function DayWall({
  weeks,
  todayKey,
  todayLevel,
  line,
  scroll = false,
}: {
  weeks: DayCell[][];
  todayKey: string;
  /** Today's shade as ticked on screen, ahead of the server. */
  todayLevel?: DayLevel;
  /** What the line under the wall says until a day is tapped. */
  line: string;
  /** Scroll sideways to older weeks; otherwise only the weeks that fit show. */
  scroll?: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const shown = weeks.map((week) =>
    week.map((cell) => (cell.key === todayKey && todayLevel !== undefined ? { ...cell, level: todayLevel } : cell)),
  );
  const pickedCell = picked ? shown.flat().find((cell) => cell.key === picked) : undefined;
  return (
    <div className="min-w-0">
      <div
        // rtl starts the scroller at the newest week, and clips the oldest.
        className={`${scroll ? "overflow-x-auto" : "overflow-hidden"} py-1 pr-1`}
        dir="rtl"
        role="img"
        aria-label={`Green days. ${line}`}
        data-testid="day-wall"
        onClick={(event) => {
          const key = (event.target as HTMLElement).dataset.day;
          if (key) setPicked((current) => (current === key ? null : key));
        }}
      >
        <div className="flex w-max gap-[3px]" dir="ltr">
          {shown.map((week, index) => {
            // A month's name sits over the week its 1st falls in.
            const first = week.find((cell) => cell.key.endsWith("-01"));
            const month = first
              ? new Date(`${first.key}T12:00:00`).toLocaleDateString("en-US", { month: "short" })
              : null;
            return (
              <div key={week[0]!.key} className="flex w-[14px] flex-col gap-[3px]">
                <span className="h-3 whitespace-nowrap text-[0.625rem] leading-3" style={{ color: "var(--text-faint)" }}>
                  {month && index < shown.length - 1 ? month : ""}
                </span>
                {week.map((cell) => (
                  <span
                    key={cell.key}
                    data-day={cell.state === "future" ? undefined : cell.key}
                    data-level={cell.level}
                    title={cell.state === "future" ? undefined : cellLine(cell)}
                    className="block h-[14px] w-[14px] cursor-pointer rounded-[3px] transition-colors duration-300"
                    style={cellStyle(cell, cell.key === todayKey, cell.key === picked)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <p
        className="mt-1.5 text-[0.75rem] leading-[1.45]"
        style={{ color: "var(--text-muted)" }}
        aria-live="polite"
        data-testid="day-wall-line"
      >
        {pickedCell ? cellLine(pickedCell) : line}
      </p>
    </div>
  );
}
