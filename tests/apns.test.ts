import { describe, expect, it } from "vitest";
import { generateKeyPairSync, verify } from "node:crypto";
import { apnsHost, apnsRequestHeaders, buildApnsJwt, readApnsConfig } from "@/lib/apns";

describe("APNs provider token", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  it("is a valid ES256 JWT with the key id and team", () => {
    const jwt = buildApnsJwt({ keyId: "ABC123DEFG", teamId: "TEAM123456", privateKey: pem }, new Date("2026-12-08T00:00:00Z"));
    const [header, claims, signature] = jwt.split(".");
    expect(JSON.parse(Buffer.from(header!, "base64url").toString())).toEqual({ alg: "ES256", kid: "ABC123DEFG" });
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toEqual({
      iss: "TEAM123456",
      iat: Math.floor(new Date("2026-12-08T00:00:00Z").getTime() / 1000),
    });
    const ok = verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature!, "base64url"),
    );
    expect(ok).toBe(true);
  });

  it("reads config with escaped newlines and a default bundle id", () => {
    const config = readApnsConfig({
      APNS_KEY_ID: "K",
      APNS_TEAM_ID: "T",
      APNS_PRIVATE_KEY: pem.replace(/\n/g, "\\n"),
    } as unknown as NodeJS.ProcessEnv);
    expect(config?.bundleId).toBe("com.aucosto.app");
    expect(config?.privateKey).toBe(pem.trim());
    expect(readApnsConfig({} as unknown as NodeJS.ProcessEnv)).toBeNull();
  });
});

describe("APNs request headers", () => {
  it("uses the Live Activity topic for liveactivity pushes", () => {
    const headers = apnsRequestHeaders({ jwt: "j", bundleId: "com.aucosto.app", pushType: "liveactivity" });
    expect(headers["apns-topic"]).toBe("com.aucosto.app.push-type.liveactivity");
    expect(headers["apns-push-type"]).toBe("liveactivity");
    expect(headers["apns-priority"]).toBe("10");
  });

  it("forces priority 5 for background pushes", () => {
    const headers = apnsRequestHeaders({ jwt: "j", bundleId: "b", pushType: "background", priority: 10 });
    expect(headers["apns-priority"]).toBe("5");
    expect(headers["apns-topic"]).toBe("b");
  });

  it("points at the right host", () => {
    expect(apnsHost("production")).toBe("https://api.push.apple.com");
    expect(apnsHost("development")).toBe("https://api.sandbox.push.apple.com");
  });
});
