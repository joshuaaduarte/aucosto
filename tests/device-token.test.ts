import { describe, expect, it } from "vitest";
import {
  createDeviceToken,
  deviceTokenFromHeader,
  newDeviceId,
  verifyDeviceToken,
} from "@/lib/device-token";

const SECRET = "test-secret-please-ignore";

describe("device tokens", () => {
  const payload = { userId: "user_1", deviceId: "dev_ABCDEFGH12", issuedAt: new Date("2026-12-08T08:00:00Z") };

  it("round-trips", () => {
    const token = createDeviceToken(payload, SECRET);
    expect(token.startsWith("adt1.")).toBe(true);
    expect(verifyDeviceToken(token, SECRET)).toEqual(payload);
  });

  it("rejects a token signed with another secret", () => {
    const token = createDeviceToken(payload, SECRET);
    expect(verifyDeviceToken(token, "other-secret")).toBeNull();
  });

  it("rejects a tampered payload", () => {
    const token = createDeviceToken(payload, SECRET);
    const [prefix, , signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "someone_else", d: payload.deviceId, i: 1 })).toString("base64url");
    expect(verifyDeviceToken(`${prefix}.${forged}.${signature}`, SECRET)).toBeNull();
  });

  it("rejects junk without throwing", () => {
    expect(verifyDeviceToken("", SECRET)).toBeNull();
    expect(verifyDeviceToken("adt1.x", SECRET)).toBeNull();
    expect(verifyDeviceToken("adt1.!!.??", SECRET)).toBeNull();
    expect(verifyDeviceToken("Bearer abc", SECRET)).toBeNull();
    expect(verifyDeviceToken(createDeviceToken(payload, SECRET), null)).toBeNull();
  });

  it("reads the bearer header", () => {
    const token = createDeviceToken(payload, SECRET);
    expect(deviceTokenFromHeader(`Bearer ${token}`)).toBe(token);
    expect(deviceTokenFromHeader("Bearer some-assistant-key")).toBeNull();
    expect(deviceTokenFromHeader(null)).toBeNull();
  });

  it("makes url-safe device ids", () => {
    const id = newDeviceId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(newDeviceId()).not.toBe(id);
  });
});
