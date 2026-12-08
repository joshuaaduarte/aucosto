// Apple Push Notification service (APNs) client for the iPhone app: plain
// alerts with buttons, silent "refresh your widgets" pushes, and Live
// Activity start/update/end pushes. Token-based auth (a .p8 key from the
// Apple Developer site), HTTP/2 via node:http2, no extra dependency.
//
// Env (all optional; native push is simply off until they are set — see
// docs/ios-app.md):
//   APNS_KEY_ID       10-character key id of the .p8 key
//   APNS_TEAM_ID      10-character Apple Developer team id
//   APNS_PRIVATE_KEY  the .p8 file's contents (PEM; "\n" escapes are fine)
//   APNS_BUNDLE_ID    defaults to com.aucosto.app
//
// `buildApnsJwt` and `apnsRequestHeaders` are pure and tested in
// tests/apns.test.ts; `sendApns` does the network call and never throws.

import "server-only";
import { connect } from "node:http2";
import { createPrivateKey, sign } from "node:crypto";

export type ApnsEnvironment = "development" | "production";
export type ApnsPushType = "alert" | "background" | "liveactivity";

export type ApnsConfig = {
  keyId: string;
  teamId: string;
  privateKey: string;
  bundleId: string;
};

export function readApnsConfig(env: NodeJS.ProcessEnv = process.env): ApnsConfig | null {
  const keyId = env.APNS_KEY_ID?.trim();
  const teamId = env.APNS_TEAM_ID?.trim();
  const privateKey = env.APNS_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!keyId || !teamId || !privateKey) return null;
  return {
    keyId,
    teamId,
    privateKey,
    bundleId: env.APNS_BUNDLE_ID?.trim() || "com.aucosto.app",
  };
}

export function apnsHost(environment: ApnsEnvironment): string {
  return environment === "production"
    ? "https://api.push.apple.com"
    : "https://api.sandbox.push.apple.com";
}

/** ES256 provider token. Apple accepts one for up to an hour. */
export function buildApnsJwt(
  config: Pick<ApnsConfig, "keyId" | "teamId" | "privateKey">,
  now: Date = new Date(),
): string {
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid: config.keyId })).toString(
    "base64url",
  );
  const claims = Buffer.from(
    JSON.stringify({ iss: config.teamId, iat: Math.floor(now.getTime() / 1000) }),
  ).toString("base64url");
  const body = `${header}.${claims}`;
  const signature = sign("sha256", Buffer.from(body), {
    key: createPrivateKey(config.privateKey),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return `${body}.${signature}`;
}

export function apnsRequestHeaders(input: {
  jwt: string;
  bundleId: string;
  pushType: ApnsPushType;
  priority?: 5 | 10;
  collapseId?: string;
  expiration?: Date;
}): Record<string, string> {
  const topic =
    input.pushType === "liveactivity"
      ? `${input.bundleId}.push-type.liveactivity`
      : input.bundleId;
  const headers: Record<string, string> = {
    authorization: `bearer ${input.jwt}`,
    "apns-topic": topic,
    "apns-push-type": input.pushType,
    // Background pushes must use priority 5.
    "apns-priority": String(input.pushType === "background" ? 5 : (input.priority ?? 10)),
  };
  if (input.collapseId) headers["apns-collapse-id"] = input.collapseId.slice(0, 64);
  if (input.expiration) {
    headers["apns-expiration"] = String(Math.floor(input.expiration.getTime() / 1000));
  }
  return headers;
}

let cachedJwt: { token: string; at: number; keyId: string } | null = null;

function providerToken(config: ApnsConfig): string {
  const now = Date.now();
  // Refresh every 45 minutes (Apple: no more often than every 20, no older than 60).
  if (cachedJwt && cachedJwt.keyId === config.keyId && now - cachedJwt.at < 45 * 60_000) {
    return cachedJwt.token;
  }
  const token = buildApnsJwt(config, new Date(now));
  cachedJwt = { token, at: now, keyId: config.keyId };
  return token;
}

export type ApnsResult = {
  ok: boolean;
  status: number;
  /** Apple's reason string, e.g. "BadDeviceToken", "Unregistered". */
  reason: string | null;
  /** The environment that accepted the push (may differ from the one asked). */
  environment: ApnsEnvironment;
};

/** The device token is gone for good: delete it. */
export function isDeadDeviceToken(result: ApnsResult): boolean {
  return result.status === 410 || result.reason === "Unregistered";
}

function postOnce(
  environment: ApnsEnvironment,
  deviceToken: string,
  headers: Record<string, string>,
  body: string,
): Promise<ApnsResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: ApnsResult) => {
      if (settled) return;
      settled = true;
      try {
        client.close();
      } catch {
        // already closed
      }
      resolve(result);
    };
    const client = connect(apnsHost(environment));
    client.on("error", () => finish({ ok: false, status: 0, reason: "ConnectionError", environment }));
    const timer = setTimeout(
      () => finish({ ok: false, status: 0, reason: "Timeout", environment }),
      8_000,
    );
    const request = client.request({
      ":method": "POST",
      ":path": `/3/device/${deviceToken}`,
      "content-type": "application/json",
      ...headers,
    });
    let status = 0;
    let data = "";
    request.setEncoding("utf8");
    request.on("response", (responseHeaders) => {
      status = Number(responseHeaders[":status"] ?? 0);
    });
    request.on("data", (chunk: string) => {
      data += chunk;
    });
    request.on("end", () => {
      clearTimeout(timer);
      let reason: string | null = null;
      if (data) {
        try {
          reason = (JSON.parse(data) as { reason?: string }).reason ?? null;
        } catch {
          reason = null;
        }
      }
      finish({ ok: status === 200, status, reason, environment });
    });
    request.on("error", () => {
      clearTimeout(timer);
      finish({ ok: false, status: 0, reason: "RequestError", environment });
    });
    request.end(body);
  });
}

/**
 * Send one push. Retries once against the other APNs environment when Apple
 * says the token belongs there (Xcode builds use the sandbox, TestFlight uses
 * production), so a device that switched build types keeps working.
 */
export async function sendApns(input: {
  deviceToken: string;
  environment: ApnsEnvironment;
  pushType: ApnsPushType;
  payload: Record<string, unknown>;
  priority?: 5 | 10;
  collapseId?: string;
  expiration?: Date;
}): Promise<ApnsResult | null> {
  const config = readApnsConfig();
  if (!config) return null;
  let jwt: string;
  try {
    jwt = providerToken(config);
  } catch (error) {
    console.error("[apns] bad APNS_PRIVATE_KEY", error);
    return null;
  }
  const headers = apnsRequestHeaders({
    jwt,
    bundleId: config.bundleId,
    pushType: input.pushType,
    priority: input.priority,
    collapseId: input.collapseId,
    expiration: input.expiration,
  });
  const body = JSON.stringify(input.payload);
  const first = await postOnce(input.environment, input.deviceToken, headers, body);
  if (first.ok || first.reason !== "BadDeviceToken") {
    if (!first.ok) console.error("[apns] push refused", { status: first.status, reason: first.reason });
    return first;
  }
  const other: ApnsEnvironment = input.environment === "production" ? "development" : "production";
  const second = await postOnce(other, input.deviceToken, headers, body);
  if (!second.ok) console.error("[apns] push refused", { status: second.status, reason: second.reason });
  return second.ok ? second : first;
}
