"use client";

// SegmentedButtons — the one switcher, BUTTON mode, for in-page state that
// doesn't change the URL (calendar Both/Plan/Actual, a local filter). Same
// look as the link version (./segmented); renders a radiogroup.
//
//   <SegmentedButtons aria-label="Show" value={layer} onChange={setLayer}
//     options={[{ value: "both", label: "Both" }, …]} />

import {
  segmentedItemClass,
  segmentedItemStyle,
  segmentedTrackClass,
  segmentedTrackStyle,
  type SegmentedOption,
} from "./segmented-styles";

export type SegmentedButtonsProps<V extends string = string> = {
  options: Array<SegmentedOption<V>>;
  value: V;
  onChange: (value: V) => void;
  "aria-label": string;
  className?: string;
  "data-testid"?: string;
};

export function SegmentedButtons<V extends string>({
  options,
  value,
  onChange,
  className = "",
  "aria-label": ariaLabel,
  "data-testid": testId,
}: SegmentedButtonsProps<V>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-testid={testId}
      className={`${segmentedTrackClass} ${className}`}
      style={segmentedTrackStyle}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={segmentedItemClass}
            style={segmentedItemStyle(active)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
