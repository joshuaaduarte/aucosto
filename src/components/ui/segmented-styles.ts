// Shared look for Segmented (links) and SegmentedButtons (client buttons).
// One style for every view switch, range picker and filter row: a tinted
// track, the active option raised on the page surface. The track scrolls
// sideways without a scrollbar when options overflow (never wraps).

export type SegmentedOption<V extends string = string> = {
  value: V;
  label: string;
  /** Link mode only. */
  href?: string;
};

export const segmentedTrackClass =
  "no-scrollbar inline-flex max-w-full overflow-x-auto rounded-lg p-0.5";
export const segmentedTrackStyle = { background: "var(--bg-tint-strong)" } as const;
export const segmentedItemClass =
  "inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-3 text-[0.75rem] font-semibold transition-colors [@media(pointer:coarse)]:h-10";

export function segmentedItemStyle(active: boolean) {
  return {
    background: active ? "var(--bg-page)" : "transparent",
    color: active ? "var(--text)" : "var(--text-muted)",
    boxShadow: active ? "0 1px 2px rgb(0 0 0 / 0.08)" : undefined,
  } as const;
}
