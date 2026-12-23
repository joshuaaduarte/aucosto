import "server-only";
import { deriveStaleData, type StaleNotice } from "@/lib/data-freshness";
import { listCalendarFeeds } from "@/lib/services/calendar-feeds";
import { listTransactions } from "@/lib/services/finance";
import { moneyFreshness } from "@/lib/finance-freshness";
import { findLatestEvent } from "@/lib/services/events";

/**
 * Notices for outside data that stopped arriving (calendar links, Apple
 * Health, Money). Cosmetic: never throws, an unreadable source is skipped.
 */
export async function loadStaleNotices(input: {
  userId: string;
  financeUserId: string;
  financeVisible: boolean;
  accounts: Array<{ kind: string; balanceUpdatedAt: Date }>;
  /** Habits tied to an Apple Health measure (already loaded by the hub). */
  healthLinkedHabitCount: number;
  now: Date;
}): Promise<StaleNotice[]> {
  try {
    const [feeds, lastHealth, lastMoney] = await Promise.all([
      listCalendarFeeds(input.userId).catch(() => null),
      input.healthLinkedHabitCount > 0
        ? findLatestEvent(input.userId, "habit.health_synced").catch(() => null)
        : Promise.resolve(null),
      input.financeVisible && input.accounts.length > 0
        ? // Entries themselves, not Money's event log: sorting or an agent's
          // suggestion is activity, but it doesn't make the numbers current.
          listTransactions(input.financeUserId, { limit: 20 }).catch(() => null)
        : Promise.resolve([]),
    ]);
    return deriveStaleData({
      now: input.now,
      calendarFeeds: feeds,
      health: {
        linkedHabitCount: input.healthLinkedHabitCount,
        lastSyncedAt: lastHealth?.at ?? null,
      },
      money: {
        visible: input.financeVisible,
        accountCount: lastMoney ? input.accounts.length : 0,
        lastEntryAt: moneyFreshness({ accounts: input.accounts, history: lastMoney ?? [], now: input.now }).lastEntryAt,
      },
    });
  } catch (error) {
    console.error("[hub] stale data check failed", error);
    return [];
  }
}
