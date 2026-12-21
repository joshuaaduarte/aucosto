// Loads several day strips and adds them up (rules: src/lib/week-ledger.ts).
// Cosmetic: never throws (loadDayLedger answers null on a failed read).

import "server-only";
import { loadDayLedger } from "@/lib/day-ledger-data";
import { buildWeekLedger, type WeekLedger } from "@/lib/week-ledger";

const DAY_MS = 24 * 3_600_000;

/** One total per list of days. Every day reads devices from the same moment, so those reads are shared. */
export async function loadWeekLedgers(userId: string, weeks: Date[][], now: Date = new Date()): Promise<WeekLedger[]> {
  const all = weeks.flat();
  if (all.length === 0) return weeks.map(() => buildWeekLedger([]));
  const devicesSince = new Date(Math.min(...all.map((day) => day.getTime())) - DAY_MS);
  return Promise.all(
    weeks.map(async (days) =>
      buildWeekLedger(
        await Promise.all(
          days.map(async (day) => ({
            key: day.toLocaleDateString("en-CA"),
            ledger: (await loadDayLedger(userId, day, now, { devicesSince }))?.ledger ?? null,
          })),
        ),
      ),
    ),
  );
}
