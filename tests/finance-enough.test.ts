import { describe, expect, it } from "vitest";
import { enoughView, parseEnough, parseEnoughAmount } from "@/lib/finance-enough";

const inputs = {
  downPaymentCents: 200_000_00,
  yearlySpendCents: 80_000_00,
  familySupportYearlyCents: 20_000_00,
  founderMonthlyCents: 8_000_00,
  partnerMonthlyCents: 7_000_00,
  companyMonthlyCents: 2_000_00,
};

describe("enoughView", () => {
  it("adds a down payment to 25x yearly needs, and 12 months of runway", () => {
    const view = enoughView(inputs, 102_000_00);
    expect(view.floorCents).toBe(200_000_00 + 25 * 100_000_00);
    expect(view.longFloorCents).toBe(200_000_00 + 29 * 100_000_00);
    expect(view.runwayCents).toBe(12 * 17_000_00);
    expect(view.runwayShare).toBe(0.5);
    expect(view.runwayLine).toBe("$102k to go (50% there).");
  });
  it("says covered once net worth passes it, and ignores negative net worth", () => {
    expect(enoughView(inputs, 300_000_00).runwayLine).toContain("covered");
    expect(enoughView(inputs, -5_000_00).floorShare).toBe(0);
  });
  it("asks for numbers when a side is empty", () => {
    const view = enoughView({ ...inputs, founderMonthlyCents: 0, partnerMonthlyCents: 0, companyMonthlyCents: 0 }, 0);
    expect(view.runwayLine).toBe("Fill in the numbers to see the runway.");
  });
});

describe("parsing", () => {
  it("reads shorthand amounts", () => {
    expect(parseEnoughAmount("$150k")).toBe(150_000_00);
    expect(parseEnoughAmount("1.2M")).toBe(1_200_000_00);
    expect(parseEnoughAmount("4,500")).toBe(4_500_00);
    expect(parseEnoughAmount("")).toBe(0);
    expect(parseEnoughAmount("lots")).toBeNull();
  });
  it("reads saved meta, dropping junk", () => {
    expect(parseEnough({ ...inputs, companyMonthlyCents: -4 })).toEqual({ ...inputs, companyMonthlyCents: 0 });
    expect(parseEnough({})).toBeNull();
    expect(parseEnough(null)).toBeNull();
  });
});
