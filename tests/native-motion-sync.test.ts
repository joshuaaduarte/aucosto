// syncPhoneMotion with a fake phone: the app's own motion read is always sent,
// also when the phone's native catch-up (saved places) reported "ok".
import { beforeEach, describe, expect, it, vi } from "vitest";

const bridge = {
  motionStatus: vi.fn(async () => ({ status: "authorized" })),
  placesStatus: vi.fn(async () => ({ places: [{ name: "Home" }] })),
  syncPlaces: vi.fn(async () => ({ ok: true })),
  readMotion: vi.fn(async () => ({
    status: "authorized",
    segments: [{ activity: "automotive", start: "2026-12-10T18:34:00Z", end: "2026-12-10T18:55:00Z", confidence: 2 }],
  })),
};

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => bridge,
}));

import { syncPhoneMotion } from "@/lib/native/bridge";

const store = new Map<string, string>();
const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ newTrips: 0 }) }));

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
  });
  vi.stubGlobal("fetch", fetchMock);
});

describe("syncPhoneMotion", () => {
  it("still posts the motion history after the native catch-up said ok", async () => {
    expect(await syncPhoneMotion()).toBe(1);
    expect(bridge.syncPlaces).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe("/api/motion/app");
    expect(JSON.parse(init.body).segments).toHaveLength(1);
  });

  it("posts it when the native catch-up fails, and is throttled on the next open", async () => {
    bridge.syncPlaces.mockRejectedValueOnce(new Error("offline"));
    expect(await syncPhoneMotion()).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await syncPhoneMotion()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await syncPhoneMotion(true)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
