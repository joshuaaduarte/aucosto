// Mini Josh's parts shop. A purchase is one "mini.item_bought" event (meta:
// item, cost); nothing here needs a table. Rules: src/lib/mini-me-focus.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { ITEM_BOUGHT_EVENT, purchasesFromEvents, type Purchase, type ShopItemKey } from "@/lib/mini-me-focus";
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
