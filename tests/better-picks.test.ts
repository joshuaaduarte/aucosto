// Watch and read: links, folding the event log, and what a pause offers.
import { describe, expect, it } from "vitest";
import { OFFER_MAX, SHORT_MINUTES, STARTER_PICKS, cleanPickUrl, foldPicks, offersForPause, pickDetail, youtubeId } from "@/lib/better-picks";

const at = (n: number) => new Date(2026, 11, 29, n);
const added = { type: "pick.added", refId: "mine", meta: { title: "Mine", url: "https://example.com/a", topic: "dash" }, at: at(1) };

describe("links", () => {
  it("finds the video in every ordinary YouTube link", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=UAQJJAQSg_g&t=10s",
      "https://m.youtube.com/watch?v=UAQJJAQSg_g",
      "https://youtu.be/UAQJJAQSg_g?si=abc",
      "https://youtube.com/shorts/UAQJJAQSg_g",
    ]) {
      expect(youtubeId(url)).toBe("UAQJJAQSg_g");
      expect(cleanPickUrl(url)).toBe("https://www.youtube.com/watch?v=UAQJJAQSg_g");
    }
    expect(youtubeId("https://www.youtube.com/@ycombinator")).toBeNull();
    expect(youtubeId("https://notyoutube.com/watch?v=UAQJJAQSg_g")).toBeNull();
  });
  it("only takes web links", () => {
    expect(cleanPickUrl("paulgraham.com/ds.html")).toBe("https://paulgraham.com/ds.html");
    for (const bad of ["", "hello", "two words.com", "javascript:alert(1)", "file:///etc/passwd", "https://a@b.com"]) {
      expect(cleanPickUrl(bad)).toBeNull();
    }
  });
});

describe("starter set", () => {
  it("has unique, well-formed entries, most of them short", () => {
    expect(new Set(STARTER_PICKS.map((pick) => pick.id)).size).toBe(STARTER_PICKS.length);
    for (const pick of STARTER_PICKS) {
      expect(cleanPickUrl(pick.url)).toBe(pick.url);
      expect(youtubeId(pick.url) !== null).toBe(pick.kind === "watch");
    }
    expect(STARTER_PICKS.filter((pick) => pick.minutes! <= SHORT_MINUTES).length).toBeGreaterThan(STARTER_PICKS.length / 2);
  });
});

describe("the list", () => {
  it("puts added ones first and keeps the newest state", () => {
    const events = [
      { type: "pick.finished", refId: "mine", meta: null, at: at(2) },
      { type: "pick.restored", refId: "mine", meta: null, at: at(3) },
      { type: "pick.hidden", refId: "pg-schlep", meta: null, at: at(2) },
      added,
    ];
    const picks = foldPicks(events);
    expect(picks[0]).toMatchObject({ id: "mine", state: "open", added: true, kind: "read", topic: "dash" });
    expect(picks.find((pick) => pick.id === "pg-schlep")?.state).toBe("hidden");
    expect(pickDetail(picks[0]!)).toBe("Read");
  });
  it("ignores an added row that can't be opened", () => {
    expect(foldPicks([{ ...added, meta: { title: "x", url: "javascript:alert(1)" } }])).toHaveLength(STARTER_PICKS.length);
  });
});

describe("what a pause offers", () => {
  const offer = (events: Parameters<typeof foldPicks>[0], pausesToday = 0, dayKey = "2026-12-29") =>
    offersForPause({ picks: foldPicks(events), dayKey, pausesToday });
  it("leads with his own, then moves along with each pause and day", () => {
    expect(offer([added])[0]?.id).toBe("mine");
    expect(offer([])).toHaveLength(OFFER_MAX);
    expect(offer([], 1)[0]?.id).toBe(offer([], 0)[1]?.id);
    expect(offer([], 0, "2026-12-30")[0]?.id).not.toBe(offer([])[0]?.id);
  });
  it("skips finished and hidden, and falls back to long ones", () => {
    const shut = STARTER_PICKS.filter((pick) => pick.minutes! <= SHORT_MINUTES).map((pick, i) => ({
      type: i % 2 ? "pick.hidden" : "pick.finished",
      refId: pick.id,
      meta: null,
      at: at(2),
    }));
    const long = offer(shut);
    expect(long.length).toBeGreaterThan(0);
    const all = STARTER_PICKS.map((pick) => ({ type: "pick.finished", refId: pick.id, meta: null, at: at(2) }));
    expect(offer(all)).toEqual([]);
  });
});
