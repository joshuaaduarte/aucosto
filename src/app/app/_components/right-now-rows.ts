// What the "Right now" list needs from each pick (plain values for the client).

import type { RightNowPick } from "@/lib/right-now";
import type { RightNowRow } from "./right-now-list";

export function toRightNowRows(picks: RightNowPick[]): RightNowRow[] {
  return picks.map(({ item, area, why }) => ({
    id: item.id,
    title: item.title,
    area,
    why,
    status: item.status,
    actualMinutes: item.actualMinutes ?? null,
  }));
}
