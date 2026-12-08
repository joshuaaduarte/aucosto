import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const setKeepInTouch = vi.fn().mockResolvedValue(undefined);
const addGift = vi.fn().mockResolvedValue("gift-new");
const updateGift = vi.fn();

function mockServices(gifts: Array<Record<string, unknown>> = []) {
  vi.doMock("@/lib/services/rolodex", () => ({
    findPersonByName: vi.fn().mockImplementation((_u: string, name: string) =>
      Promise.resolve(
        [
          { id: "mom", displayName: "Mom" },
          { id: "troy", displayName: "Troy" },
        ].filter((p) => p.displayName.toLowerCase().includes(name.toLowerCase())),
      ),
    ),
  }));
  vi.doMock("@/lib/services/rolodex-reminders", () => ({ setKeepInTouch }));
  vi.doMock("@/lib/services/rolodex-gifts", () => ({
    addGift,
    updateGift,
    listGifts: vi.fn().mockResolvedValue(gifts),
    getGift: vi.fn().mockImplementation((_u: string, id: string) =>
      Promise.resolve(gifts.find((g) => g.id === id) ?? null),
    ),
  }));
}

const SCARF = {
  id: "g1",
  occasion: "Texas Christmas",
  occasionKey: "texas christmas",
  personId: "mom",
  personName: "Mom",
  idea: "Scarf",
  priceCents: 4000,
  status: "idea",
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("set_keep_in_touch", () => {
  it("resolves the person and records the cadence", async () => {
    mockServices();
    const { previewAction, executeAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "set_keep_in_touch", { personName: "Troy", days: 14 });
    expect(preview.ok).toBe(true);
    expect(preview.previewText).toBe('Keep in touch with "Troy": every 2 weeks');
    const result = await executeAction("u", "set_keep_in_touch", preview.normalizedInput);
    expect(result.ok).toBe(true);
    expect(setKeepInTouch).toHaveBeenCalledWith("u", "troy", 14, "Troy");
  });

  it("turns it off with null", async () => {
    mockServices();
    const { previewAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "set_keep_in_touch", { personName: "Mom", days: null });
    expect(preview.previewText).toBe('Stop keep-in-touch reminders for "Mom"');
  });

  it("refuses a cadence over a year", async () => {
    mockServices();
    const { previewAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "set_keep_in_touch", { personName: "Mom", days: 400 });
    expect(preview.ok).toBe(false);
  });
});

describe("add_gift_to_list", () => {
  it("warns when it starts a new list", async () => {
    mockServices([]);
    const { previewAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "add_gift_to_list", {
      occasion: "Texas Christmas",
      personName: "Mom",
      idea: "Scarf",
      priceCents: 4000,
    });
    expect(preview.ok).toBe(true);
    expect(preview.previewText).toBe('Gift list "Texas Christmas": Scarf for "Mom" ($40)');
    expect(preview.warnings[0]).toContain("starts a new one");
  });

  it("warns about a duplicate on the same list", async () => {
    mockServices([SCARF]);
    const { previewAction, executeAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "add_gift_to_list", {
      occasion: "texas christmas",
      personName: "Mom",
      idea: "scarf",
    });
    expect(preview.warnings[0]).toContain("already on that list");
    const result = await executeAction("u", "add_gift_to_list", preview.normalizedInput);
    expect(result.recordId).toBe("gift-new");
    expect(addGift).toHaveBeenCalledWith("u", expect.objectContaining({ personId: "mom", idea: "scarf", priceCents: null }));
  });
});

describe("update_gift", () => {
  it("marks bought and reminds that money goes through suggest_purchase", async () => {
    mockServices([SCARF]);
    updateGift.mockResolvedValue({ ...SCARF, status: "bought" });
    const { previewAction, executeAction } = await import("@/lib/assistant-action-executor");
    const preview = await previewAction("u", "update_gift", { giftId: "g1", status: "bought" });
    expect(preview.ok).toBe(true);
    expect(preview.previewText).toBe('Scarf for "Mom" (Texas Christmas): mark bought');
    expect(preview.warnings[0]).toContain("suggest_purchase");
    await executeAction("u", "update_gift", preview.normalizedInput);
    expect(updateGift).toHaveBeenCalledWith("u", "g1", { status: "bought" });
  });

  it("rejects an unknown gift and an empty patch", async () => {
    mockServices([SCARF]);
    const { previewAction } = await import("@/lib/assistant-action-executor");
    expect((await previewAction("u", "update_gift", { giftId: "nope", status: "bought" })).ok).toBe(false);
    expect((await previewAction("u", "update_gift", { giftId: "g1" })).error).toBe("No changes specified");
  });
});
