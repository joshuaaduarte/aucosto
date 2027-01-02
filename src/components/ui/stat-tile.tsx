// StatTile + StatGrid — "the day/week in a few numbers" rows (Today's glance
// row look). Always put tiles inside a StatGrid: the grid draws the hairline
// dividers and the rounded frame; a tile alone has no border.
//
//   <StatGrid columns={4} aria-label="Health today">
//     <StatTile label="Steps" value="8,214" hint="usual 7,900" href="/app/health" />
//     …
//   </StatGrid>
//
// `columns` is the count on wider screens; phones show two per row. Server-
// component safe.

import Link from "@/components/app-link";
import type { ReactNode } from "react";
import {
  statCellStyle,
  statGridClass,
  statGridStyle,
  statLabelClass,
  statTileClass,
  statTileLinkClass,
  statValueClass,
  statValueStyle,
} from "./stat-tile-styles";

export type StatTileProps = {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  hint?: ReactNode;
  href?: string;
  muted?: boolean;
  "data-testid"?: string;
};

export function StatTile({ label, value, unit, hint, href, muted = false, "data-testid": testId }: StatTileProps) {
  const body = (
    <>
      <span className={statLabelClass} style={{ color: "var(--text-faint)" }}>
        {label}
      </span>
      <span className="mt-1 flex items-baseline gap-1">
        <span className={statValueClass} style={muted ? { ...statValueStyle, color: "var(--text-muted)" } : statValueStyle}>
          {value}
        </span>
        {unit ? (
          <span className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
            {unit}
          </span>
        ) : null}
      </span>
      {hint ? (
        <span className="mt-0.5 block text-[0.6875rem] leading-[1.4] sm:text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {hint}
        </span>
      ) : null}
    </>
  );
  return (
    <div style={statCellStyle} className="min-w-0">
      {href ? (
        <Link href={href} className={statTileLinkClass} data-testid={testId}>
          {body}
        </Link>
      ) : (
        <div className={statTileClass} data-testid={testId}>
          {body}
        </div>
      )}
    </div>
  );
}

const COLUMNS = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-4",
  5: "grid-cols-2 sm:grid-cols-5",
  6: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
} as const;

export type StatGridProps = {
  children: ReactNode;
  columns?: 2 | 3 | 4 | 5 | 6;
  className?: string;
  "aria-label"?: string;
  "data-testid"?: string;
};

export function StatGrid({ children, columns = 4, className = "", ...rest }: StatGridProps) {
  return (
    <section {...rest} className={`${statGridClass} ${COLUMNS[columns]} ${className}`} style={statGridStyle}>
      {children}
    </section>
  );
}
