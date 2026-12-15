// A narrow key for the Mac Screen Time sync (scripts/mac-screen-time/): it
// only works on /api/phone/screen-time, so nothing broader has to sit on the
// Mac. `ast1.<signature>`, HMAC-SHA256 of the owner's id with a purpose-bound
// key derived from AUTH_SECRET. Shown to the owner at /app/time/mac-key.
// Pure (the caller passes the secret). Tested in tests/screen-time-key.test.ts.

import { createHmac, timingSafeEqual } from "node:crypto";

export const SCREEN_TIME_KEY_PREFIX = "ast1";

function sign(userId: string, secret: string): string {
  const key = createHmac("sha256", secret).update("aucosto-screen-time-key-v1").digest();
  return createHmac("sha256", key).update(userId).digest("base64url");
}

export function screenTimeKey(userId: string, secret: string): string {
  if (!secret) throw new Error("The Screen Time key needs AUTH_SECRET.");
  return `${SCREEN_TIME_KEY_PREFIX}.${sign(userId, secret)}`;
}

/** True when the Authorization header carries this user's Screen Time key. */
export function screenTimeKeyMatches(header: string | null, userId: string, secret: string): boolean {
  if (!header || !secret) return false;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return false;
  const given = Buffer.from(match[1]!);
  const expected = Buffer.from(screenTimeKey(userId, secret));
  return given.length === expected.length && timingSafeEqual(given, expected);
}
