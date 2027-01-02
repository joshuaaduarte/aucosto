import Link from "@/components/app-link";
import type { ReactNode } from "react";
import type { StreakView } from "@/lib/app-streak";
import type { PhoneDaySummary } from "@/lib/app-usage";
import type { HealthGlance } from "@/lib/health-history";
import { formatDuration, formatNumber } from "@/lib/health-trends";
import { fmtMinutes, usualPhrase, type PhoneHeadline } from "@/lib/phone-nudges";
import { categoryColor } from "@/lib/time-categories";
import type { DailyDigestLine } from "../_lib/daily-digest";
import { orderGlance, type DayMoment } from "../_lib/today-moment";
import type { DayGrid } from "@/lib/day-score";
import { GreenWeekTile } from "./green-day-card";
import { StreakTile } from "./streak-line";
import {
  statCellStyle,
  statGridClass,
  statGridStyle,
  statLabelClass,
  statTileLinkClass,
  statValueClass,
} from "@/components/ui";

// Today's glance row: the day in a few numbers, under the plan. A phone shows
// the three that matter at this hour (today-moment.ts); wider screens show all.
//
// Oura's Today tab and Apple Fitness both open on a short row of numbers
// before anything else; the hub had the same facts spread over a sentence,
// three stacked streak lines, a phone line and a Time/Habits card near the
// bottom. Here they are one row of tiles (three across on a phone): time
// tracked, habits, this week's streak, then phone time on days the phone
// reported it, and money when it's visible. Each tile links to its page.

const LINE_COLOR: Record<DailyDigestLine["key"], string> = {
  time: categoryColor("work"),
  habits: categoryColor("habit"),
  finance: "var(--accent)",
};

// Tile frame, label and value styles are shared with StatTile/StatGrid
// (src/components/ui) so every stat row in the app looks like this one.
const labelClass = statLabelClass;
const valueClass = statValueClass;
const detailClass = "mt-1 hidden text-[0.75rem] leading-[1.45] sm:line-clamp-2";

function TileLink({
  href,
  id,
  testId,
  subtle = false,
  children,
}: {
  href: string;
  id?: string;
  testId?: string;
  subtle?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      id={id}
      href={href}
      data-testid={testId}
      className={statTileLinkClass}
      style={{ opacity: subtle ? 0.65 : 1 }}
    >
      {children}
    </Link>
  );
}

function DigestTile({ line }: { line: DailyDigestLine }) {
  return (
    <TileLink href={line.href} subtle={line.subtle} testId={`glance-${line.key}`}>
      <span className={labelClass} style={{ color: "var(--text-faint)" }}>
        {line.label}
      </span>
      <span className="mt-1 flex items-center gap-2">
        {line.key === "habits" && line.progress !== null ? (
          <ProgressRing ratio={line.progress} color={LINE_COLOR[line.key]} />
        ) : null}
        <span className={valueClass} style={{ color: "var(--text)", letterSpacing: "-0.02em" }}>
          {line.value}
        </span>
      </span>
      {line.key !== "habits" && line.progress !== null ? (
        <ProgressBar ratio={line.progress} color={LINE_COLOR[line.key]} />
      ) : null}
      <span className={detailClass} style={{ color: "var(--text-muted)" }}>
        {line.detail}
      </span>
    </TileLink>
  );
}

function PhoneTile({ headline, summary }: { headline: PhoneHeadline; summary: PhoneDaySummary | null }) {
  const usual = usualPhrase(headline.minutes, headline.usualMinutes);
  const over =
    headline.usualMinutes !== null &&
    headline.usualMinutes >= 5 &&
    headline.minutes / headline.usualMinutes >= 1.3;
  const detail = [
    headline.opens > 0 ? `opened ${headline.opens}×` : null,
    usual,
    headline.pausesShown > 0 ? `skipped ${headline.pausesSkipped} of ${headline.pausesShown} at the pause` : null,
    summary && summary.duringTrackedMinutes > 0
      ? `${fmtMinutes(summary.duringTrackedMinutes)} while a timer ran`
      : null,
  ].filter(Boolean);
  return (
    // #phone-today is linked from the phone setup flow; keep the anchor here.
    <TileLink href="/app/time#phone" id="phone-today" testId="phone-today-line">
      <span className={`${labelClass} truncate`} style={{ color: "var(--text-faint)" }}>
        <span className="hidden sm:inline">Phone · </span>
        {headline.app}
      </span>
      <span className="mt-1 block">
        <span
          className={valueClass}
          style={{ color: over ? "var(--accent-strong)" : "var(--text)", letterSpacing: "-0.02em" }}
        >
          {fmtMinutes(headline.minutes)}
        </span>
      </span>
      {/* On a phone the one fact that matters is shown; the rest on wider screens. */}
      {usual ? (
        <span
          className="mt-0.5 block truncate text-[0.6875rem] sm:hidden"
          style={{ color: over ? "var(--accent-strong)" : "var(--text-faint)" }}
        >
          {usual}
        </span>
      ) : null}
      {detail.length > 0 ? (
        <span className={detailClass} style={{ color: "var(--text-muted)" }}>
          {detail.join(" · ")}
        </span>
      ) : null}
    </TileLink>
  );
}

function HealthTile({ health }: { health: HealthGlance }) {
  const sleep =
    health.sleepMinutes !== null
      ? `${formatDuration(health.sleepMinutes)}${health.sleepEstimated ? " est." : ""}`
      : null;
  const steps = health.stepsToday !== null ? `${formatNumber(health.stepsToday)} steps` : null;
  const meals = health.mealsToday > 0 ? `${health.mealsToday} ${health.mealsToday === 1 ? "meal" : "meals"}` : null;
  const value = sleep ?? steps ?? meals;
  const rest = [steps, meals].filter((part) => part !== null && part !== value).join(" · ");
  return (
    <TileLink href="/app/health" testId="glance-health">
      <span className={labelClass} style={{ color: "var(--text-faint)" }}>
        {sleep ? "Slept" : steps ? "Steps" : "Food"}
      </span>
      <span className="mt-1 block">
        <span className={valueClass} style={{ color: "var(--text)", letterSpacing: "-0.02em" }}>
          {value}
        </span>
      </span>
      {rest ? (
        <span className="mt-0.5 block truncate text-[0.6875rem] sm:text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {rest}
        </span>
      ) : null}
    </TileLink>
  );
}

export function GlanceRow({
  lines,
  streak,
  phone,
  health = null,
  moment,
  green = null,
}: {
  /** Time, habits and (when visible) money, from the daily digest. */
  lines: DailyDigestLine[];
  streak: StreakView | null;
  phone: { headline: PhoneHeadline | null; summary: PhoneDaySummary | null } | null;
  /** Last night's sleep and steps so far; links to the Health page. */
  health?: HealthGlance | null;
  /** The part of the day: decides which tiles come first. */
  moment: DayMoment;
  /** Green days: this tile takes the place of the show-up streak. */
  green?: DayGrid | null;
}) {
  const time = lines.find((line) => line.key === "time");
  const habits = lines.find((line) => line.key === "habits");
  const finance = lines.find((line) => line.key === "finance");
  const showPhone = Boolean(phone?.headline && phone.headline.totalMinutes > 0);

  const found: Array<{ key: string; node: ReactNode }> = [];
  if (time) found.push({ key: "time", node: <DigestTile line={time} /> });
  if (habits) found.push({ key: "habits", node: <DigestTile line={habits} /> });
  if (green) found.push({ key: "streak", node: <GreenWeekTile grid={green} /> });
  else if (streak) found.push({ key: "streak", node: <StreakTile view={streak} href="/app/insights/usage" /> });
  if (health) found.push({ key: "health", node: <HealthTile health={health} /> });
  if (showPhone && phone?.headline) {
    found.push({ key: "phone", node: <PhoneTile headline={phone.headline} summary={phone.summary} /> });
  }
  if (finance) found.push({ key: "finance", node: <DigestTile line={finance} /> });

  if (found.length === 0) return null;
  const tiles = orderGlance(found, moment);

  const wide =
    tiles.length >= 6
      ? "sm:grid-cols-3 lg:grid-cols-6"
      : tiles.length === 5
        ? "sm:grid-cols-5"
        : tiles.length === 4
          ? "sm:grid-cols-4"
          : tiles.length === 3
            ? "sm:grid-cols-3"
            : "";
  return (
    <section className="fade-in-delay-1" aria-label="Today at a glance" data-testid="glance-row">
      <div
        className={`${statGridClass} ${tiles.length >= 3 ? "grid-cols-3" : "grid-cols-2"} ${wide}`}
        style={statGridStyle}
      >
        {tiles.map((tile, index) => (
          <div
            key={tile.key}
            className={index >= 3 ? "hidden sm:block" : undefined}
            style={statCellStyle}
          >
            {tile.node}
          </div>
        ))}
      </div>
    </section>
  );
}

function ProgressBar({ ratio, color }: { ratio: number; color: string }) {
  return (
    <span className="mt-1.5 block h-[3px] w-full rounded-full" style={{ background: "var(--bg-tint-strong)" }} aria-hidden>
      <span
        className="block h-[3px] rounded-full"
        style={{ width: `${Math.max(2, Math.round(ratio * 100))}%`, background: color }}
      />
    </span>
  );
}

function ProgressRing({ ratio, color }: { ratio: number; color: string }) {
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="shrink-0 -rotate-90">
      <circle cx="12" cy="12" r={radius} fill="none" stroke="var(--bg-tint-strong)" strokeWidth="2.5" />
      <circle
        cx="12"
        cy="12"
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={`${circumference * Math.max(0.02, ratio)} ${circumference}`}
      />
    </svg>
  );
}
