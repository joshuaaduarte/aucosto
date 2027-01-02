// Segmented — the one switcher for views, ranges and filters, LINK mode.
// Each option is a next/link with its own href (e.g. `?range=30`), so it
// works in server components and the URL carries the choice.
//
//   <Segmented aria-label="Range" value={range}
//     options={[{ value: "7", label: "7d", href: "?range=7" }, …]} />
//
// For in-page state (no navigation) use SegmentedButtons from
// "./segmented-client". Both share the look in ./segmented-styles.

import Link from "@/components/app-link";
import {
  segmentedItemClass,
  segmentedItemStyle,
  segmentedTrackClass,
  segmentedTrackStyle,
  type SegmentedOption,
} from "./segmented-styles";

export type SegmentedProps<V extends string = string> = {
  options: Array<SegmentedOption<V> & { href: string }>;
  value: V;
  "aria-label": string;
  /** Pass false to keep the scroll position when switching (default: Link's default). */
  scroll?: boolean;
  className?: string;
  "data-testid"?: string;
};

export function Segmented<V extends string>({
  options,
  value,
  scroll,
  className = "",
  "aria-label": ariaLabel,
  "data-testid": testId,
}: SegmentedProps<V>) {
  return (
    <nav
      aria-label={ariaLabel}
      data-testid={testId}
      className={`${segmentedTrackClass} ${className}`}
      style={segmentedTrackStyle}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Link
            key={option.value}
            href={option.href}
            scroll={scroll}
            aria-current={active ? "page" : undefined}
            className={segmentedItemClass}
            style={segmentedItemStyle(active)}
          >
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}
