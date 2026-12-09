import "server-only";
import type { PhoneDaySummary, PhoneEntryLike } from "@/lib/app-usage";
import { getPhoneDaySummary } from "@/lib/services/phone";

/**
 * Today's phone app time for the hub line. Null when app use was never set
 * up, when nothing arrived today, or on any failure: the hub must never
 * break over a cosmetic line.
 */
export async function loadPhoneToday(
  userId: string,
  entries: PhoneEntryLike[],
  todayStart: Date,
  now: Date,
): Promise<PhoneDaySummary | null> {
  try {
    const tomorrow = new Date(todayStart);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const todayEntries = entries.filter(
      (entry) => entry.startedAt < tomorrow && (entry.endedAt ?? now) > todayStart,
    );
    const summary = await getPhoneDaySummary(userId, todayEntries, todayStart, tomorrow, now);
    return summary && summary.totalMinutes > 0 ? summary : null;
  } catch (error) {
    console.error("[hub] phone today failed", error);
    return null;
  }
}
