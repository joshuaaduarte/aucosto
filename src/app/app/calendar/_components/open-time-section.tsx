import { Card, SectionLabel } from "@/components/ui";
import type { CalendarGapSuggestion } from "../_lib/derive";
import { formatShortTime } from "../_lib/derive";

export function OpenTimeSection({
  gapSuggestions,
}: {
  gapSuggestions: CalendarGapSuggestion[];
}) {
  if (gapSuggestions.length === 0) return null;

  return (
    <Card as="section" padding="none" className="p-4 sm:p-5">
      <SectionLabel as="h2">Tasks that fit your open time</SectionLabel>
      <ol className="mt-1.5 divide-y" style={{ borderColor: "var(--border-faint)" }}>
        {gapSuggestions.map((suggestion) => (
          <li key={`${suggestion.taskId}-${suggestion.gapStart.toISOString()}`} className="py-2.5">
            <p className="text-[0.9375rem] font-medium" style={{ color: "var(--text)" }}>
              {suggestion.title}
            </p>
            <p className="mt-0.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              Open {formatShortTime(suggestion.gapStart)} to {formatShortTime(suggestion.gapEnd)}
              {suggestion.estimateMinutes ? ` · takes about ${suggestion.estimateMinutes}m` : ""}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  );
}
