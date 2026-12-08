import { describe, expect, it } from "vitest";
import { isNativeAppUserAgent } from "@/lib/native-app";

describe("isNativeAppUserAgent", () => {
  it("spots the iPhone app's user agent", () => {
    expect(
      isNativeAppUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 27_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 AucostoApp/1",
      ),
    ).toBe(true);
  });

  it("leaves Safari and other browsers alone", () => {
    expect(
      isNativeAppUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 27_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(false);
    expect(isNativeAppUserAgent("")).toBe(false);
    expect(isNativeAppUserAgent(null)).toBe(false);
    expect(isNativeAppUserAgent(undefined)).toBe(false);
  });
});
