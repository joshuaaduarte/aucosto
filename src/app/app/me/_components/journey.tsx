// The whole way from the folding table to the house: what's open (with the
// day it opened and what it took), what's next, and what each later step
// takes. Then the scrapbook of builds and surprises. Server-safe.

import { Card, SectionLabel } from "@/components/ui";
import { hoursLabel, type EarningView, type StepView } from "@/lib/mini-me-earning";

const dayLabel = (at: Date) => at.toLocaleDateString("en-US", { month: "short", day: "numeric" });

function stepLine(step: StepView): string {
  switch (step.state) {
    case "open":
      return step.openedAt ? `Opened ${dayLabel(step.openedAt)}${step.receipt ? ` · ${step.receipt}` : ""}` : "At his place";
    case "ready":
      return "Ready to open";
    case "making":
      return "You got there. It's still being made, and it opens as soon as it's done.";
    case "next":
      return `${hoursLabel(step.hoursLeft)} to go`;
    case "later":
      return step.blurb;
  }
}

export function Journey({ earning }: { earning: EarningView }) {
  const extras = earning.scrapbook.filter((row) => !earning.steps.some((s) => s.key === row.key));
  return (
    <div className="space-y-4" data-testid="mini-journey">
      <Card as="section" padding="none" className="px-4 pb-2">
        <div className="flex items-baseline justify-between gap-3 pt-3">
          <SectionLabel as="h2">From a folding table to a house</SectionLabel>
          <span className="text-[0.8125rem] tabular-nums" style={{ color: "var(--text-faint)" }}>
            {hoursLabel(earning.hours)} so far
          </span>
        </div>
        <ol>
          {earning.steps.map((step, i) => {
            const reached = step.state === "open" || step.state === "ready" || step.state === "making";
            const lit = reached || step.state === "next";
            return (
              <li key={step.key} className="flex gap-3" data-testid={`step-${step.key}`} data-state={step.state}>
                <span className="flex w-8 shrink-0 flex-col items-center" aria-hidden>
                  <span className="h-3 w-0.5" style={{ background: i === 0 ? "transparent" : lit ? "var(--accent)" : "var(--border-soft)" }} />
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-full border text-[1rem]"
                    style={{
                      borderColor: lit ? "var(--accent)" : "var(--border-soft)",
                      background: reached ? "var(--accent-tint)" : "var(--bg-page)",
                      filter: lit ? undefined : "grayscale(1)",
                      opacity: lit ? 1 : 0.55,
                    }}
                  >
                    {step.icon}
                  </span>
                  <span
                    className="w-0.5 flex-1"
                    style={{ background: i === earning.steps.length - 1 ? "transparent" : reached ? "var(--accent)" : "var(--border-soft)" }}
                  />
                </span>
                <span className="min-w-0 flex-1 pb-2 pt-3">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`text-[0.875rem] ${step.chapter ? "font-semibold" : ""}`} style={{ color: lit ? "var(--text)" : "var(--text-muted)" }}>
                      {step.name}
                    </span>
                    <span className="shrink-0 text-[0.75rem] tabular-nums" style={{ color: "var(--text-faint)" }}>
                      {step.chapter ? `Chapter ${step.chapter} · ` : ""}
                      {step.hours < 1 ? "1 block" : `${step.hours} h`}
                    </span>
                  </span>
                  <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {stepLine(step)}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </Card>

      {extras.length > 0 ? (
        <Card as="section" padding="none" className="px-4" data-testid="mini-scrapbook">
          <SectionLabel as="h2" className="pt-3">
            Built and won
          </SectionLabel>
          <ul className="divide-y" style={{ borderColor: "var(--border-soft)" }}>
            {extras.map((row) => (
              <li key={row.key} className="flex items-center gap-3 py-3">
                <span className="text-[1.25rem]" aria-hidden>
                  {row.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                    {row.name}
                  </span>
                  <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {dayLabel(row.at)}
                    {row.receipt ? ` · ${row.receipt}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
