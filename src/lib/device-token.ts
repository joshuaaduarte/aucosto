// Signed device tokens for the iPhone app's native pieces (widgets, Live
// Activity buttons, Control Center, Siri/Shortcuts actions, the Share sheet).
//
// Those run outside the web view, so they can't use the sign-in cookie. When
// the signed-in web view starts inside the app it asks /api/device/link for a
// token, and the app keeps it in the iPhone keychain (shared with the widget
// extension). Every native call then sends `Authorization: Bearer <token>`.
//
// Format: `adt1.<payload>.<signature>`, base64url parts. The payload is
// `{ u: userId, d: deviceId, i: issuedAtSeconds }` and the signature is
// HMAC-SHA256 over `adt1.<payload>` with a key derived from AUTH_SECRET.
// A token is only honoured while its device is still linked (see
// src/lib/services/devices.ts), so "Sign out this iPhone" revokes it.
//
// Pure: no DB, no env reads (the caller passes the secret). Tested in
// tests/device-token.test.ts.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const DEVICE_TOKEN_PREFIX = "adt1";

export type DeviceTokenPayload = {
  userId: string;
  deviceId: string;
  issuedAt: Date;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function signingKey(secret: string): Buffer {
  // A purpose-bound key, so a device token can never double as any other
  // AUTH_SECRET-signed value (session JWTs, encrypted bank tokens).
  return createHmac("sha256", secret).update("aucosto-device-token-v1").digest();
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", signingKey(secret)).update(body).digest("base64url");
}

/** A fresh random device id (url-safe, 22 chars). */
export function newDeviceId(): string {
  return randomBytes(16).toString("base64url");
}

export function createDeviceToken(
  payload: DeviceTokenPayload,
  secret: string,
): string {
  if (!secret) throw new Error("Device tokens need AUTH_SECRET.");
  const body = `${DEVICE_TOKEN_PREFIX}.${b64url(
    JSON.stringify({
      u: payload.userId,
      d: payload.deviceId,
      i: Math.floor(payload.issuedAt.getTime() / 1000),
    }),
  )}`;
  return `${body}.${sign(body, secret)}`;
}

/** The payload when the signature checks out, else null. Never throws. */
export function verifyDeviceToken(
  token: string | null | undefined,
  secret: string | null | undefined,
): DeviceTokenPayload | null {
  if (!token || !secret) return null;
  const [prefix, payloadPart, signature, ...rest] = token.split(".");
  if (rest.length > 0 || prefix !== DEVICE_TOKEN_PREFIX || !payloadPart || !signature) return null;
  const body = `${prefix}.${payloadPart}`;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return null;
  }
  try {
    const raw = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as {
      u?: unknown;
      d?: unknown;
      i?: unknown;
    };
    if (typeof raw.u !== "string" || !raw.u) return null;
    if (typeof raw.d !== "string" || !raw.d) return null;
    if (typeof raw.i !== "number" || !Number.isFinite(raw.i)) return null;
    return { userId: raw.u, deviceId: raw.d, issuedAt: new Date(raw.i * 1000) };
  } catch {
    return null;
  }
}

/** The token from an `Authorization: Bearer adt1...` header, else null. */
export function deviceTokenFromHeader(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(adt1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\s*$/.exec(header);
  return match?.[1] ?? null;
}
