// Loads several day strips and adds them up (rules: src/lib/week-ledger.ts).
// Cosmetic: never throws (a day whose reads fail counts as nothing known).

import "server-only";
import { loadDayLedgers } from "@/lib/day-ledger-data";
import { buildWeekLedger, type WeekLedger } from "@/lib/week-ledger";

/** One total per list of days. */
export async function loadWeekLedgers(userId: string, weeks: Date[][], now: Date = new Date()): Promise<WeekLedger[]> {
  const views = await loadDayLedgers(userId, weeks.flat(), now);
  let at = 0;
  return weeks.map((days) =>
    buildWeekLedger(
      days.map((day) => ({ key: day.toLocaleDateString("en-CA"), ledger: views[at++]?.ledger ?? null })),
    ),
  );
}
