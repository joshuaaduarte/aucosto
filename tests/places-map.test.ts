import { describe, expect, it } from "vitest";
import {
  DEFAULT_RADIUS_M,
  MAX_RADIUS_M,
  MIN_RADIUS_M,
  boundsFor,
  clampRadius,
  isValidPoint,
  parseAddressResults,
  radiusWords,
} from "@/lib/places-map";

describe("clampRadius", () => {
  it("keeps circles between the floor and ceiling, in 25 m steps", () => {
    expect(clampRadius(20)).toBe(MIN_RADIUS_M);
    expect(clampRadius(5000)).toBe(MAX_RADIUS_M);
    expect(clampRadius(162)).toBe(150);
    expect(clampRadius(163)).toBe(175);
    expect(clampRadius(Number.NaN)).toBe(DEFAULT_RADIUS_M);
  });
});

describe("radiusWords", () => {
  it("says the size in plain words", () => {
    expect(radiusWords(100)).toBe("About one building");
    expect(radiusWords(150)).toBe("A building and its lot");
    expect(radiusWords(250)).toBe("About a block");
    expect(radiusWords(400)).toBe("A few blocks");
  });
});

describe("isValidPoint", () => {
  it("rejects missing, out-of-range and null-island points", () => {
    expect(isValidPoint({ latitude: 37.5, longitude: -122 })).toBe(true);
    expect(isValidPoint({ latitude: 0, longitude: 0 })).toBe(false);
    expect(isValidPoint({ latitude: 95, longitude: 0 })).toBe(false);
    expect(isValidPoint(null)).toBe(false);
  });
});

describe("parseAddressResults", () => {
  it("reads Nominatim results and offers a short name", () => {
    const results = parseAddressResults([
      { lat: "37.5485", lon: "-121.9886", display_name: "Fremont, Alameda County, California", name: "Fremont" },
      { lat: "37.4", lon: "-122.1", display_name: "123 Main St, Palo Alto, CA", name: "" },
      { lat: "nope", lon: "-122", display_name: "Broken" },
      "junk",
    ]);
    expect(results).toEqual([
      { latitude: 37.5485, longitude: -121.9886, label: "Fremont, Alameda County, California", short: "Fremont" },
      { latitude: 37.4, longitude: -122.1, label: "123 Main St, Palo Alto, CA", short: "123 Main St" },
    ]);
    expect(parseAddressResults({})).toEqual([]);
  });
});

describe("boundsFor", () => {
  it("pads a single place to street level and returns null for none", () => {
    expect(boundsFor([])).toBeNull();
    const [[s, w], [n, e]] = boundsFor([{ latitude: 37.5, longitude: -122 }])!;
    expect(s).toBeLessThan(37.5);
    expect(n).toBeGreaterThan(37.5);
    expect(w).toBeLessThan(-122);
    expect(e).toBeGreaterThan(-122);
  });
});
