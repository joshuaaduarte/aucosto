// Shared class strings for stat tiles: StatGrid/StatTile use them, and so do
// Today's glance-row tiles (which have extra content — progress bars, week
// dots — but must look the same). Plain constants: importable anywhere.

/** The hairline grid holding the tiles: 1px gaps over --border read as dividers. */
export const statGridClass = "grid gap-px overflow-hidden rounded-xl";
export const statGridStyle = { background: "var(--border)", border: "1px solid var(--border)" } as const;
/** Each cell's background inside the grid. */
export const statCellStyle = { background: "var(--bg-page)" } as const;
/** The tile's own padding (and hover when it is a link). */
export const statTileClass = "block h-full px-3 py-3 sm:px-4 sm:py-3.5";
export const statTileLinkClass = `${statTileClass} transition-colors hover:bg-bg-hover`;
export const statLabelClass =
  "block text-[0.625rem] font-semibold uppercase tracking-wider sm:text-[0.6875rem]";
export const statValueClass = "text-[1.05rem] font-semibold tracking-tight tabular sm:text-[1.2rem]";
export const statValueStyle = { color: "var(--text)", letterSpacing: "-0.02em" } as const;
