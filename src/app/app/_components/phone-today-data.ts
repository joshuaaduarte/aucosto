import "server-only";
import type { PhoneDaySummary, PhoneEntryLike } from "@/lib/app-usage";
import type { PhoneHeadline } from "@/lib/phone-nudges";
import { getPhoneDaySummary, getPhoneNudgeView } from "@/lib/services/phone";

export type PhoneToday = { summary: PhoneDaySummary | null; headline: PhoneHeadline | null };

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
): Promise<PhoneToday | null> {
  try {
    const tomorrow = new Date(todayStart);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const todayEntries = entries.filter(
      (entry) => entry.startedAt < tomorrow && (entry.endedAt ?? now) > todayStart,
    );
    const [summary, view] = await Promise.all([
      getPhoneDaySummary(userId, todayEntries, todayStart, tomorrow, now),
      getPhoneNudgeView(userId, now),
    ]);
    if (!view?.headline) return null;
    return { summary: summary && summary.totalMinutes > 0 ? summary : null, headline: view.headline };
  } catch (error) {
    console.error("[hub] phone today failed", error);
    return null;
  }
}
