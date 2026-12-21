// Shared authentication for the assistant (external agent) API surface.
//
// Accepts EITHER the existing Auth.js session OR a bearer token
// (ASSISTANT_API_SECRET) that resolves to the owner user — mirroring the
// /api/location/ingest precedent (env secret, Authorization: Bearer,
// constant-time comparison).
//
// Security note: the bearer key is owner-equivalent. Like a logged-in
// session, it resolves to the owner userId directly and bypasses viewer
// context (demo mode, the app privacy lock, and the finance visibility gate
// are NOT enforced on assistant routes). Treat ASSISTANT_API_SECRET like a
// password: long random value, server env only, never logged or committed.

import "server-only";

import { auth } from "@/auth";
import { bearerMatches, bearerMatchesAny, parseSecrets } from "@/lib/bearer";
import { isPartnerUser } from "@/lib/household";
import { resolveOwnerUserId } from "@/lib/owner";
import { ensureOwnerZone } from "@/lib/owner-zone";

// Re-exported for existing callers/tests.
export { bearerMatches };

export type AssistantAuthVia = "session" | "bearer";

export interface AssistantAuth {
  userId: string;
  via: AssistantAuthVia;
}

/**
 * Resolve the acting user for an assistant route.
 *
 * Session cookie wins (existing behavior unchanged). Otherwise, when a
 * request is provided and ASSISTANT_API_SECRET / ASSISTANT_API_SECRETS is
 * configured, accept `Authorization: Bearer <secret>` for any configured
 * secret and resolve to the owner user.
 * Returns null when neither authenticates.
 */
export async function resolveAssistantAuth(
  request?: Request,
): Promise<AssistantAuth | null> {
  const session = await auth();
  if (session?.user?.id) {
    // The assistant surface is owner-only: a household partner's session
    // never authenticates here (finance writes stay excluded regardless).
    if (await isPartnerUser(session.user.id)) return null;
    await ensureOwnerZone(session.user.id);
    return { userId: session.user.id, via: "session" };
  }

  // ASSISTANT_API_SECRET is the original shared key; ASSISTANT_API_SECRETS
  // holds extra comma-separated per-agent keys (all owner-equivalent).
  const secrets = parseSecrets(
    process.env.ASSISTANT_API_SECRET,
    process.env.ASSISTANT_API_SECRETS,
  );
  if (secrets.length === 0 || !request) return null;
  if (!bearerMatchesAny(request.headers.get("authorization"), secrets)) {
    return null;
  }

  const userId = await resolveOwnerUserId();
  if (!userId) return null;
  await ensureOwnerZone(userId);
  return { userId, via: "bearer" };
}
