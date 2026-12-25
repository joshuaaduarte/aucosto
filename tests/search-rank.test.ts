import { describe, expect, it } from "vitest";
import { rankSearch, searchScore } from "@/lib/search-rank";

const items = [
  { label: "Call the florist" },
  { label: "Alina Florez" },
  { label: "Florist budget" },
  { label: "Money", keywords: "finance budget" },
];
const labels = (query: string) => rankSearch(query, items).map((item) => item.label);

describe("search ranking", () => {
  it("puts names that start with the query first, then word starts", () => {
    expect(labels("flor")).toEqual(["Florist budget", "Call the florist", "Alina Florez"]);
  });
  it("finds a page by an older name, after direct matches", () => {
    expect(labels("budget")).toEqual(["Florist budget", "Money"]);
  });
  it("takes several words in any order", () => {
    expect(labels("florez ali")).toEqual(["Alina Florez"]);
  });
  it("does not skip letters", () => {
    expect(searchScore("clfl", { label: "Call the florist" })).toBeNull();
  });
  it("ignores accents and keeps everything for an empty query", () => {
    expect(searchScore("jose", { label: "José" })).toBe(4);
    expect(rankSearch("  ", items)).toHaveLength(4);
  });
  it("stops at the limit", () => {
    expect(rankSearch("flor", items, 1)).toHaveLength(1);
  });
});
