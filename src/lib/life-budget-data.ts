// Loads one week of the hours budget (rules: src/lib/life-budget.ts).
// Composes services only. Reads are cosmetic: they never throw.

import "server-only";
import { buildDayLedger, type LedgerSource } from "@/lib/day-ledger";
import { macAppNames, macBlocks } from "@/lib/device-activity";
import {
  BOOK_DAYS_AHEAD,
  HISTORY_WEEKS,
  buildBudgetWeek,
  openSlots,
  weekStart,
  type BudgetWeek,
  type GoalPlan,
  type MaybeStretch,
  type OpenSlot,
} from "@/lib/life-budget";
import { evidenceFor } from "@/lib/project-evidence";
import { loadDayEvidence } from "@/lib/project-evidence-data";
import { listCalendarItems } from "@/lib/services/calendar";
import { getDeviceActivitySince } from "@/lib/services/device-activity";
import { getGoalSettings } from "@/lib/services/goals";
import { listPhoneSessionsSince } from "@/lib/services/phone";
import { listProjectPickerOptions } from "@/lib/services/projects";
import { listRestDays } from "@/lib/services/streaks";
import { listEntriesBetween } from "@/lib/services/time";

export type BudgetView = {
  /** Null until goals are saved. */
  week: BudgetWeek | null;
  /** Newest save first. */
  plans: GoalPlan[];
};

const shiftDays = (date: Date, days: number) => {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
};

/**
 * The week holding `day`. `light` leaves out history, phone time and the
 * Mac's "maybe" stretches (Today only needs the hours).
 */
export async function loadBudgetWeek(
  userId: string,
  day: Date,
  now: Date = new Date(),
  options: { light?: boolean } = {},
): Promise<BudgetView> {
  try {
    const { light = false } = options;
    const from = weekStart(day);
    const to = shiftDays(from, 7);
    const historyWeeks = light ? 0 : HISTORY_WEEKS;
    const [{ plans, countedAs }, entries, projects, restDays, phone, activity, evidence] = await Promise.all([
      getGoalSettings(userId),
      listEntriesBetween(userId, { from: shiftDays(from, -7 * historyWeeks), to }),
      listProjectPickerOptions(userId),
      listRestDays(userId, from),
      light ? [] : listPhoneSessionsSince(userId, from, now),
      light ? null : getDeviceActivitySince(userId, from),
      light ? null : loadDayEvidence(userId, from, to),
    ]);
    if (plans.length === 0) return { week: null, plans };

    const until = now < to ? now : to;
    let maybes: MaybeStretch[] = [];
    if (activity && evidence) {
      const sources: LedgerSource[] = [
        ...entries.map((entry): LedgerSource => ({
          kind: "tracked",
          label: entry.label,
          start: entry.startedAt,
          end: entry.endedAt ?? now,
        })),
        ...macBlocks(activity.mac, from, until).map((block): LedgerSource => ({
          kind: "mac",
          label: macAppNames(block, 2),
          start: block.start,
          end: block.end,
        })),
      ];
      maybes = buildDayLedger({ from, to: until, sources }).drafts.flatMap((draft) => {
        const guess = evidenceFor(draft, evidence, 1)[0];
        return guess ? [{ label: guess.label, category: guess.category, why: guess.why, minutes: draft.minutes }] : [];
      });
    }

    const projectNames = new Map(projects.map((project) => [project.id, project.name]));
    return {
      plans,
      week: buildBudgetWeek({
        day,
        now,
        plans,
        countedAs,
        entries: entries.map((entry) => ({
          label: entry.label,
          category: entry.category,
          project: entry.projectId ? (projectNames.get(entry.projectId) ?? null) : null,
          startedAt: entry.startedAt,
          endedAt: entry.endedAt,
        })),
        maybes,
        restDays,
        phone,
        historyWeeks,
      }),
    };
  } catch (error) {
    console.error("[life-budget] load failed", error);
    return { week: null, plans: [] };
  }
}

/** Open hours in the next week to give a goal. Empty on failure. */
export async function loadOpenSlots(userId: string, now: Date = new Date()): Promise<OpenSlot[]> {
  try {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const [items, restDays] = await Promise.all([
      listCalendarItems(userId, { from, to: shiftDays(from, BOOK_DAYS_AHEAD) }),
      listRestDays(userId, from),
    ]);
    return openSlots(
      items.filter((item) => !item.allDay && item.status !== "cancelled"),
      now,
      restDays,
    );
  } catch (error) {
    console.error("[life-budget] open slots failed", error);
    return [];
  }
}
