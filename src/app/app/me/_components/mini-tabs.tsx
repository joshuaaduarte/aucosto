"use client";

// The tabs under Mini Josh's room: Today (what helps and hurts him), Builds
// (what he makes from finished tasks), Shop (looks for parts), Journey (every
// step, open and to come). One Segmented switch, so the page stays short.

import { useState, type ReactNode } from "react";
import { SegmentedButtons } from "@/components/ui";

export type MiniTab = { value: string; label: string; content: ReactNode };

export function MiniTabs({ tabs, initial }: { tabs: MiniTab[]; initial?: string }) {
  const [value, setValue] = useState(initial ?? tabs[0]?.value ?? "");
  const active = tabs.find((tab) => tab.value === value) ?? tabs[0];
  return (
    <section className="space-y-4" data-testid="mini-tabs">
      <SegmentedButtons
        aria-label="Mini Josh"
        value={active?.value ?? ""}
        onChange={setValue}
        options={tabs.map(({ value: v, label }) => ({ value: v, label }))}
        className="w-full [&>button]:flex-1"
        data-testid="mini-tab-switch"
      />
      <div data-testid={`mini-tab-${active?.value}`}>{active?.content}</div>
    </section>
  );
}
