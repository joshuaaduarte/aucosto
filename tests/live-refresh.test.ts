import { describe, expect, it } from "vitest";
import { isBusy, nextLiveAction } from "@/lib/live-refresh";

describe("nextLiveAction", () => {
  it("takes the first answer as the baseline", () => {
    expect(nextLiveAction({ known: undefined, latest: "1:a", busy: false })).toBe("baseline");
    expect(nextLiveAction({ known: undefined, latest: null, busy: true })).toBe("baseline");
  });
  it("does nothing when the marker hasn't moved", () => {
    expect(nextLiveAction({ known: "1:a", latest: "1:a", busy: false })).toBe("none");
    expect(nextLiveAction({ known: null, latest: null, busy: false })).toBe("none");
  });
  it("refreshes when something new was written", () => {
    expect(nextLiveAction({ known: "1:a", latest: "2:b", busy: false })).toBe("refresh");
    expect(nextLiveAction({ known: null, latest: "2:b", busy: false })).toBe("refresh");
  });
  it("waits while the person is busy", () => {
    expect(nextLiveAction({ known: "1:a", latest: "2:b", busy: true })).toBe("defer");
  });
});

describe("isBusy", () => {
  const idle = { activeTag: "BODY", activeEditable: false, bodyPosition: "" };
  it("is idle with nothing focused", () => {
    expect(isBusy(idle)).toBe(false);
    expect(isBusy({ ...idle, activeTag: "button" })).toBe(false);
  });
  it("is busy while typing", () => {
    expect(isBusy({ ...idle, activeTag: "input" })).toBe(true);
    expect(isBusy({ ...idle, activeTag: "TEXTAREA" })).toBe(true);
    expect(isBusy({ ...idle, activeTag: "SELECT" })).toBe(true);
    expect(isBusy({ ...idle, activeEditable: true })).toBe(true);
  });
  it("is busy while a sheet holds the scroll lock", () => {
    expect(isBusy({ ...idle, bodyPosition: "fixed" })).toBe(true);
  });
});
