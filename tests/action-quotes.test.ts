import { describe, expect, it } from "vitest";
import {
  ACTION_QUOTES,
  DRIFTING_STAGE,
  pickQuote,
  quoteCredit,
  quoteForLowDay,
  quoteForPause,
  quotesFor,
  quoteWhenDrifting,
  type QuoteTheme,
} from "@/lib/action-quotes";
import { stageLabel } from "@/lib/mini-me";

const THEMES: QuoteTheme[] = ["start", "focus", "discipline", "growth", "courage", "body", "build", "faith", "gentle"];

describe("the quote list", () => {
  it("is long, with no repeats", () => {
    expect(ACTION_QUOTES.length).toBeGreaterThanOrEqual(150);
    const texts = ACTION_QUOTES.map((quote) => quote.text.toLowerCase());
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("credits every quote and gives it a theme", () => {
    for (const quote of ACTION_QUOTES) {
      expect(quote.text.trim()).toBe(quote.text);
      expect(quote.by.trim().length).toBeGreaterThan(0);
      expect(quote.themes.length).toBeGreaterThan(0);
      expect(quote.text).not.toMatch(/\u2014/);
    }
  });

  it("has enough of every theme to rotate", () => {
    for (const theme of THEMES) expect(quotesFor([theme]).length, theme).toBeGreaterThanOrEqual(8);
  });

  it("keeps the usual misattributions out", () => {
    const banned = [/eat a live frog/i, /be the change/i, /success is not final/i, /definition of insanity/i];
    for (const quote of ACTION_QUOTES) for (const pattern of banned) expect(quote.text).not.toMatch(pattern);
  });
});

describe("pickQuote", () => {
  it("gives the same quote for the same seed and turn", () => {
    expect(pickQuote({ seed: "a", turn: 3 })).toBe(pickQuote({ seed: "a", turn: 3 }));
  });

  it("walks the whole pool before repeating", () => {
    const pool = quotesFor(["gentle"]);
    const seen = new Set(pool.map((_, turn) => pickQuote({ themes: ["gentle"], seed: "2026-12-21", turn }).text));
    expect(seen.size).toBe(pool.length);
  });

  it("only picks from the themes asked for", () => {
    for (let turn = 0; turn < 30; turn++) {
      expect(pickQuote({ themes: ["faith"], seed: "x", turn }).themes).toContain("faith");
    }
  });
});

describe("where quotes show", () => {
  it("shows on Today from Drifting down, matching Mini Josh's mood names", () => {
    expect(stageLabel(DRIFTING_STAGE)).toBe("Drifting");
    expect(stageLabel(DRIFTING_STAGE - 0.01)).toBe("Good");
    const base = { focusBuilding: false, dayKey: "2026-12-21", hour: 14 };
    expect(quoteWhenDrifting({ ...base, stage: 1 })).toBeNull();
    expect(quoteWhenDrifting({ ...base, stage: 2 })).not.toBeNull();
    expect(quoteWhenDrifting({ ...base, stage: 3, focusBuilding: true })).toBeNull();
  });

  it("changes on Today each hour", () => {
    const at = (hour: number) => quoteWhenDrifting({ stage: 2, focusBuilding: false, dayKey: "2026-12-21", hour });
    expect(at(14)?.text).not.toBe(at(15)?.text);
  });

  it("gives each pause today a new line, gentle on a low day", () => {
    const a = quoteForPause({ dayKey: "2026-12-21", pausesToday: 0, lowDay: false });
    const b = quoteForPause({ dayKey: "2026-12-21", pausesToday: 1, lowDay: false });
    expect(a.text).not.toBe(b.text);
    expect(quoteForPause({ dayKey: "2026-12-21", pausesToday: 4, lowDay: true }).themes).toContain("gentle");
    expect(quoteForLowDay("2026-12-21").themes).toContain("gentle");
  });

  it("credits with the source when there is one", () => {
    expect(quoteCredit({ text: "x", by: "Seneca", source: "Letters", themes: ["start"] })).toBe("Seneca, Letters");
    expect(quoteCredit({ text: "x", by: "Seneca", themes: ["start"] })).toBe("Credited to Seneca");
    expect(quoteCredit({ text: "x", by: "Colossians 3:23", themes: ["faith"] })).toBe("Colossians 3:23");
    expect(quoteCredit({ text: "x", by: "Proverb", themes: ["start"] })).toBe("Proverb");
  });
});
