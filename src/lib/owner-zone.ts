// Applies the owner's current zone where no viewer context is loaded: crons,
// agent and device calls, and a household partner's pages. Infra-level User
// read, like src/lib/owner.ts. Never throws: a failed read keeps the zone the
// process already has.

import "server-only";
import { prisma } from "@/lib/prisma";
import { resolveOwnerUserId } from "@/lib/owner";
import { applyServerZone } from "@/lib/server-zone";

export async function ensureOwnerZone(ownerUserId?: string): Promise<void> {
  try {
    const id = ownerUserId ?? (await resolveOwnerUserId());
    if (!id) return;
    const owner = await prisma.user.findUnique({ where: { id }, select: { timezone: true } });
    if (owner) applyServerZone(owner.timezone);
  } catch (error) {
    console.error("[owner-zone] could not read the owner's zone", error);
  }
}
