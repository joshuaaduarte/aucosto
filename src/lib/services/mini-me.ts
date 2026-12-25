// Mini Josh's own events (tool "mini"). Nothing here needs a table:
//   mini.reward_opened  refId = what (step, build or "gift-<monday>"), meta { kind, item, receipt }
//   mini.build_set      meta { build, base }: what he's building, newest wins
//   mini.start_set      meta { mode }: "before" brings back the room from before the fresh start, newest wins
//   mini.week_banked    refId = the week's Monday, meta { days }: a finished week's totals
//   mini.item_bought    meta { item, cost }
//   mini.fit_worn       meta { fit }, newest wins
//   mini.layout_set     meta { layout }, newest wins
// Rules: src/lib/mini-me-earning.ts, mini-me-focus.ts, mini-me-scenes.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { FIT_WORN_EVENT, ITEM_BOUGHT_EVENT, purchasesFromEvents, type Purchase, type ShopItemKey } from "@/lib/mini-me-focus";
import {
  BUILD_SET_EVENT,
  FRESH_START_DAY,
  REWARD_OPENED_EVENT,
  START_SET_EVENT,
  WEEK_BANKED_EVENT,
  bankedWeeks,
  buildPickFromEvents,
  openedFromEvents,
  startModeFromEvents,
  startOfDayKey,
  type BankedWeek,
  type BuildKey,
  type BuildPick,
  type OpenedReward,
  type StartMode,
} from "@/lib/mini-me-earning";
import { LAYOUT_EVENT, layoutFromEvents, type Layout } from "@/lib/mini-me-scenes";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";

export async function listMiniPurchases(userId: string): Promise<Purchase[]> {
  requireCan(userId, "mini", "read");
  const events = await listEventsOfTypeSince(userId, ITEM_BOUGHT_EVENT, new Date(0), { limit: 200 });
  return purchasesFromEvents(events);
}

export async function recordMiniPurchase(userId: string, item: ShopItemKey, cost: number): Promise<void> {
  requireCan(userId, "mini", "write");
  await recordEvent({ userId, tool: "mini", type: ITEM_BOUGHT_EVENT, refId: item, meta: { item, cost } });
}

export async function listMiniFitPicks(userId: string): Promise<Array<{ meta: unknown; at: Date }>> {
  requireCan(userId, "mini", "read");
  return listEventsOfTypeSince(userId, FIT_WORN_EVENT, new Date(0), { limit: 5 });
}

export async function recordMiniFitPick(userId: string, fit: string): Promise<void> {
  requireCan(userId, "mini", "write");
  await recordEvent({ userId, tool: "mini", type: FIT_WORN_EVENT, meta: { fit } });
}

/** Where the movable pieces of his room stand. Cosmetic: empty (everything at home) if the read fails. */
export async function getMiniLayout(userId: string): Promise<Layout> {
  requireCan(userId, "mini", "read");
  try {
    return layoutFromEvents(await listEventsOfTypeSince(userId, LAYOUT_EVENT, new Date(0), { limit: 1 }));
  } catch (error) {
    console.error("[mini-me] layout read failed", error);
    return {};
  }
}

export async function recordMiniLayout(userId: string, layout: Layout): Promise<void> {
  requireCan(userId, "mini", "write");
  await recordEvent({ userId, tool: "mini", type: LAYOUT_EVENT, meta: { layout } });
}

/** Presents opened so far. */
export async function listMiniOpened(userId: string): Promise<OpenedReward[]> {
  requireCan(userId, "mini", "read");
  return openedFromEvents(await listEventsOfTypeSince(userId, REWARD_OPENED_EVENT, startOfDayKey(FRESH_START_DAY), { limit: 500 }));
}

export async function recordMiniOpened(userId: string, reward: Pick<OpenedReward, "key" | "kind" | "item" | "receipt">): Promise<void> {
  requireCan(userId, "mini", "write");
  const { key, kind, item, receipt } = reward;
  await recordEvent({ userId, tool: "mini", type: REWARD_OPENED_EVENT, refId: key, meta: { kind, item, receipt } });
}

/** What he's building. */
export async function getMiniBuildPick(userId: string): Promise<BuildPick> {
  requireCan(userId, "mini", "read");
  return buildPickFromEvents(await listEventsOfTypeSince(userId, BUILD_SET_EVENT, startOfDayKey(FRESH_START_DAY), { limit: 1 }));
}

export async function recordMiniBuildPick(userId: string, build: BuildKey, base: number): Promise<void> {
  requireCan(userId, "mini", "write");
  await recordEvent({ userId, tool: "mini", type: BUILD_SET_EVENT, refId: build, meta: { build, base } });
}

/** Whether his room is the fresh start or has what he had before it too. */
export async function getMiniStartMode(userId: string): Promise<StartMode> {
  requireCan(userId, "mini", "read");
  return startModeFromEvents(await listEventsOfTypeSince(userId, START_SET_EVENT, startOfDayKey(FRESH_START_DAY), { limit: 1 }));
}

export async function recordMiniStartMode(userId: string, mode: StartMode): Promise<void> {
  requireCan(userId, "mini", "write");
  await recordEvent({ userId, tool: "mini", type: START_SET_EVENT, meta: { mode } });
}

/** Finished weeks saved so far, oldest first. */
export async function listMiniWeeks(userId: string): Promise<BankedWeek[]> {
  requireCan(userId, "mini", "read");
  return bankedWeeks(await listEventsOfTypeSince(userId, WEEK_BANKED_EVENT, startOfDayKey(FRESH_START_DAY), { limit: 500 }));
}

export async function recordMiniWeek(userId: string, week: BankedWeek): Promise<void> {
  requireCan(userId, "mini", "write");
  await recordEvent({ userId, tool: "mini", type: WEEK_BANKED_EVENT, refId: week.monday, meta: { days: week.days } });
}
