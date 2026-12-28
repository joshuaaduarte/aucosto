// Your own lines on the pause screen: @insight notes and lines saved on
// Insights, in place of a famous quote on every other pause. Each pause moves
// one line on, and each new day starts one further, so every line keeps
// coming back with days in between. Pure; tested in tests/own-lines.test.ts.

import { daysBetween } from "@/lib/trips";

export const OWN_LINE_MAX = 200;
/** Source of a line saved on Insights; anything else came from an @insight note. */
export const OWN_LINE_TOOL = "insight";

export type OwnLine = { id: string; text: string; occurredAt: string };

/** The line for this pause, or null when it's a famous quote's turn. */
export function ownLineForPause(input: {
  lines: readonly OwnLine[];
  dayKey: string;
  pausesToday: number;
}): OwnLine | null {
  const lines = input.lines
    .filter((line) => line.text.trim().length > 0 && line.text.length <= OWN_LINE_MAX)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  if (lines.length === 0 || input.pausesToday % 2 === 1) return null;
  return lines[(daysBetween("2026-01-01", input.dayKey) + input.pausesToday / 2) % lines.length] ?? null;
}
