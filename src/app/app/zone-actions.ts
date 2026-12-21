"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { applyServerZone, isNamedZone, isPhoneUserAgent, sameClock, zoneOrHome } from "@/lib/server-zone";
import { setUserZone } from "@/lib/services/user";
import { getViewerContext } from "@/lib/viewer-context";

/** The owner's phone says which zone it is in; the whole app follows. */
export async function reportPhoneZoneAction(zone: string): Promise<{ changed: boolean }> {
  if (!isNamedZone(zone)) return { changed: false };
  const context = await getViewerContext();
  if (!context || context.role !== "owner" || context.isDemoMode) return { changed: false };
  if (!isPhoneUserAgent((await headers()).get("user-agent"))) return { changed: false };
  const current = zoneOrHome(context.timezone);
  if (sameClock(current, zone, new Date())) return { changed: false };
  await setUserZone(context.ownerUserId, { from: current, to: zone });
  applyServerZone(zone);
  revalidatePath("/app", "layout");
  return { changed: true };
}
