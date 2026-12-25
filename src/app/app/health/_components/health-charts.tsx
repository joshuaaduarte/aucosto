// Hand-rolled SVG/CSS charts for the Health page, in the app's palette. All
// server-rendered: no chart library, no client JS. Each chart reads at phone
// width (390px) and stretches on desktop.
//
// Tone (plan, 2026-12-14): one colour per measure, no red or green verdicts.
// The person's usual and their own targets are faint dashed guides.

import { formatClock, shortDate, weekdayInitial } from "@/lib/health-trends";

const faint = "var(--text-faint)";

/** Which dates get an axis label: every day for a week, about five for longer ranges. */
function labelEvery(count: number): number {
  if (count <= 7) return 1;
  if (count <= 31) return 7;
  return 14;
}

function axisLabel(date: string, count: number): string {
  return count <= 7 ? weekdayInitial(date) : shortDate(date);
}

/**
 * One bar per day, with an optional dashed guide (your usual). Days with no
 * value show a faint stub so a gap reads as "nothing sent", not zero.
 */
export function DayBars({
  points,
  color,
  guide,
  format,
  height = 120,
  testId,
}: {
  /** `estimated` bars are drawn lighter. */
  points: Array<{ date: string; value: number | null; estimated?: boolean }>;
  color: string;
  guide?: number | null;
  format: (value: number) => string;
  height?: number;
  testId?: string;
}) {
  const values = points.map((point) => point.value ?? 0);
  const max = Math.max(...values, guide ?? 0, 1) * 1.08;
  const every = labelEvery(points.length);
  const gap = points.length > 45 ? "1px" : points.length > 14 ? "2px" : "6px";
  return (
    <div data-testid={testId}>
      <div className="relative" style={{ height }}>
        {guide ? (
          <div
            className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed"
            style={{ bottom: `${(guide / max) * 100}%`, borderColor: "var(--text-faint)" }}
          >
          </div>
        ) : null}
        <div className="flex h-full items-end" style={{ gap }}>
          {points.map((point) => (
            <div
              key={point.date}
              className="min-w-0 flex-1 rounded-t-[2px]"
              title={`${shortDate(point.date)} · ${point.value === null ? "nothing sent" : format(point.value)}${point.estimated ? " (est.)" : ""}`}
              style={{
                height: point.value === null ? "2px" : `${Math.max(2, (point.value / max) * 100)}%`,
                background: point.value === null ? "var(--bg-tint-strong)" : color,
                opacity: point.value === null ? 1 : point.estimated ? 0.4 : 0.85,
              }}
            />
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex" style={{ gap }}>
        {points.map((point, index) => (
          <span
            key={point.date}
            className="flex min-w-0 flex-1 overflow-visible whitespace-nowrap text-[0.625rem] last:justify-end"
            style={{ color: faint }}
          >
            {(points.length - 1 - index) % every === 0 ? axisLabel(point.date, points.length) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * When you slept: one vertical span per night from bedtime to wake time on a
 * clock running 6 PM (top) to noon (bottom), with your targets as dashed
 * lines. Consistency shows as spans lining up.
 */
export function SleepTiming({
  nights,
  dates,
  targets,
  color,
}: {
  nights: Array<{ date: string; bed: number; wake: number; estimated?: boolean }>;
  /** Every date in the window, so missing nights leave a gap. */
  dates: string[];
  targets: { bedtime: number; wake: number };
  color: string;
}) {
  // Clock position: minutes after 6 PM, over an 18-hour window (6 PM → noon).
  const span = 18 * 60;
  const pos = (minutes: number) => (((minutes - 18 * 60 + 1440) % 1440) / span) * 100;
  const byDate = new Map(nights.map((night) => [night.date, night]));
  const every = labelEvery(dates.length);
  const gap = dates.length > 45 ? "1px" : dates.length > 14 ? "2px" : "6px";
  const marks = [18 * 60, 21 * 60, 0, 3 * 60, 6 * 60, 9 * 60];
  return (
    <div className="flex gap-2" data-testid="sleep-timing">
      <div className="relative w-11 shrink-0 text-right" style={{ height: 168 }} aria-hidden>
        {marks.map((mark) => (
          <span
            key={mark}
            className="absolute right-0 -translate-y-1/2 text-[0.625rem]"
            style={{ top: `${pos(mark)}%`, color: faint }}
          >
            {formatClock(mark).replace(":00", "")}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative" style={{ height: 168 }}>
          {[targets.bedtime, targets.wake].map((target) => (
            <div
              key={target}
              className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed"
              style={{ top: `${pos(target)}%`, borderColor: "var(--text-faint)" }}
            >
            </div>
          ))}
          <div
            className="absolute inset-0 rounded-sm"
            style={{ background: "var(--bg-tint)" }}
            aria-hidden
          />
          <div className="relative flex h-full" style={{ gap }}>
            {dates.map((date) => {
              const night = byDate.get(date);
              if (!night) return <div key={date} className="min-w-0 flex-1" />;
              const top = pos(night.bed);
              const bottom = Math.max(top + 1.5, pos(night.wake));
              return (
                <div key={date} className="relative min-w-0 flex-1">
                  <div
                    className="absolute inset-x-0 rounded-[2px]"
                    title={`${shortDate(date)} · ${formatClock(night.bed)} to ${formatClock(night.wake)}${night.estimated ? " (est.)" : ""}`}
                    style={{ top: `${top}%`, height: `${bottom - top}%`, background: color, opacity: night.estimated ? 0.4 : 0.8 }}
                  />
                </div>
              );
            })}
          </div>
        </div>
        <div className="mt-1.5 flex" style={{ gap }}>
          {dates.map((date, index) => (
            <span
              key={date}
              className="flex min-w-0 flex-1 overflow-visible whitespace-nowrap text-[0.625rem] last:justify-end"
              style={{ color: faint }}
            >
              {(dates.length - 1 - index) % every === 0 ? axisLabel(date, dates.length) : ""}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * When you ate: one dot per meal on a clock running 4 AM (top) to midnight
 * (bottom), a column per day. Late dinners and skipped breakfasts show
 * without a word about them.
 */
export function MealTimes({
  meals,
  dates,
  color,
}: {
  meals: Array<{ id: string; date: string; minutes: number; title: string }>;
  dates: string[];
  color: string;
}) {
  const from = 4 * 60;
  const span = 20 * 60;
  // A bite after midnight sits at the top edge of its own date.
  const pos = (minutes: number) => (Math.min(span, Math.max(0, minutes - from)) / span) * 100;
  const every = labelEvery(dates.length);
  const size = dates.length > 45 ? 3 : dates.length > 14 ? 6 : 10;
  const marks = [6 * 60, 12 * 60, 18 * 60];
  return (
    <div className="flex gap-2" data-testid="meal-times">
      <div className="relative w-11 shrink-0 text-right" style={{ height: 132 }} aria-hidden>
        {marks.map((mark) => (
          <span
            key={mark}
            className="absolute right-0 -translate-y-1/2 text-[0.625rem]"
            style={{ top: `${pos(mark)}%`, color: faint }}
          >
            {formatClock(mark).replace(":00", "")}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative rounded-sm" style={{ height: 132, background: "var(--bg-tint)" }}>
          {marks.map((mark) => (
            <div
              key={mark}
              className="pointer-events-none absolute inset-x-0 border-t"
              style={{ top: `${pos(mark)}%`, borderColor: "var(--border-faint)" }}
            />
          ))}
          <div className="relative flex h-full">
            {dates.map((date) => (
              <div key={date} className="relative min-w-0 flex-1">
                {meals
                  .filter((meal) => meal.date === date)
                  .map((meal) => (
                    <span
                      key={meal.id}
                      className="absolute left-1/2 rounded-full"
                      title={`${shortDate(date)}, ${formatClock(meal.minutes)} · ${meal.title}`}
                      style={{
                        top: `${pos(meal.minutes)}%`,
                        width: size,
                        height: size,
                        marginLeft: -size / 2,
                        marginTop: -size / 2,
                        background: color,
                      }}
                    />
                  ))}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-1.5 flex">
          {dates.map((date, index) => (
            <span
              key={date}
              className={`flex min-w-0 flex-1 overflow-visible whitespace-nowrap text-[0.625rem] ${dates.length <= 7 ? "justify-center" : "last:justify-end"}`}
              style={{ color: faint }}
            >
              {(dates.length - 1 - index) % every === 0 ? axisLabel(date, dates.length) : ""}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * A measure over the window as dots (each reading) and a line (the smoothed
 * value, e.g. weight's 7-day average). The y-axis fits the data, since a
 * weight trend lives in a few pounds, not from zero.
 */
export function TrendLine({
  points,
  dates,
  color,
  format,
  testId,
}: {
  points: Array<{ date: string; value: number; smooth?: number }>;
  dates: string[];
  color: string;
  format: (value: number) => string;
  testId?: string;
}) {
  const last = points[points.length - 1];
  if (!last) return null;
  const width = 420;
  const height = 130;
  const pad = { top: 10, bottom: 20, left: 4, right: 44 };
  const all = points.flatMap((point) => [point.value, point.smooth ?? point.value]);
  const low = Math.min(...all);
  const high = Math.max(...all);
  const spread = Math.max(high - low, Math.abs(high) * 0.01, 0.5);
  const yMin = low - spread * 0.25;
  const yMax = high + spread * 0.25;
  const index = new Map(dates.map((date, i) => [date, i]));
  const x = (date: string) =>
    pad.left + ((index.get(date) ?? 0) / Math.max(1, dates.length - 1)) * (width - pad.left - pad.right);
  const y = (value: number) => pad.top + (1 - (value - yMin) / (yMax - yMin)) * (height - pad.top - pad.bottom);
  const smooth = points.filter((point) => point.smooth !== undefined);
  const every = labelEvery(dates.length);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Trend" data-testid={testId}>
      {[yMax - (yMax - yMin) * 0.2, yMin + (yMax - yMin) * 0.2].map((tick) => (
        <g key={tick}>
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={y(tick)}
            y2={y(tick)}
            stroke="var(--border-soft)"
            strokeWidth="1"
          />
          <text x={width - pad.right + 6} y={y(tick) + 4} fontSize="11.5" fill={faint}>
            {format(tick)}
          </text>
        </g>
      ))}
      {smooth.length > 1 ? (
        <polyline
          points={smooth.map((point) => `${x(point.date)},${y(point.smooth!)}`).join(" ")}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : null}
      {points.map((point) => (
        <circle
          key={point.date}
          cx={x(point.date)}
          cy={y(point.value)}
          r={smooth.length > 1 ? 2.5 : 3.5}
          fill={smooth.length > 1 ? "var(--bg-page)" : color}
          stroke={color}
          strokeWidth="1.5"
        >
          <title>{`${shortDate(point.date)} · ${format(point.value)}`}</title>
        </circle>
      ))}
      <circle cx={x(last.date)} cy={y(last.smooth ?? last.value)} r="4" fill={color} />
      {dates.map((date, i) =>
        (dates.length - 1 - i) % every === 0 ? (
          <text
            key={date}
            x={x(date)}
            y={height - 6}
            fontSize="11.5"
            fill={faint}
            textAnchor={i === dates.length - 1 ? "end" : "middle"}
          >
            {axisLabel(date, dates.length)}
          </text>
        ) : null,
      )}
    </svg>
  );
}

/** Last night's stages as one proportional bar with a legend. */
export function StageBar({
  stages,
  colors,
}: {
  stages: { deep: number; rem: number; core: number };
  colors: { deep: string; rem: string; core: string };
}) {
  const total = stages.deep + stages.rem + stages.core;
  if (total <= 0) return null;
  const parts = [
    { key: "deep" as const, label: "Deep", minutes: stages.deep },
    { key: "rem" as const, label: "REM", minutes: stages.rem },
    { key: "core" as const, label: "Light", minutes: stages.core },
  ];
  return (
    <div data-testid="sleep-stages">
      <div className="flex h-2.5 overflow-hidden rounded-full" style={{ background: "var(--bg-tint-strong)" }}>
        {parts.map((part) => (
          <div
            key={part.key}
            style={{ width: `${(part.minutes / total) * 100}%`, background: colors[part.key] }}
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        {parts.map((part) => (
          <span key={part.key} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: colors[part.key] }} />
            {part.label} {Math.floor(part.minutes / 60) > 0 ? `${Math.floor(part.minutes / 60)}h ` : ""}
            {part.minutes % 60}m
          </span>
        ))}
      </div>
    </div>
  );
}
