// Mini Josh's parts shop. A purchase is one "mini.item_bought" event (meta:
// item, cost); picking his everyday fit is one "mini.fit_worn" event (meta:
// fit, newest wins). Nothing here needs a table. Rules: src/lib/mini-me-focus.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { FIT_WORN_EVENT, ITEM_BOUGHT_EVENT, purchasesFromEvents, type Purchase, type ShopItemKey } from "@/lib/mini-me-focus";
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
