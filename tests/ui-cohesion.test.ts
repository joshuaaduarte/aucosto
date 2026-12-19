// UI cohesion guard: keeps every page on the shared components in
// src/components/ui so the app keeps feeling like one product.
// Pure fs + regex — no DB, no rendering. See CLAUDE.md "Shared UI".
//
// Rules:
//   a. Every page.tsx under src/app/app opens with <PageHeader> (directly or
//      through a known header component) and never hand-writes an <h1>.
//   b. A top-level tool page's PageHeader title is its nav label.
//   c. Hand-written small uppercase labels (uppercase + tracking-wider in a file
//      that doesn't use @/components/ui) can only go down. Ratchet.
//   d. Off-scale text-[…rem] sizes can only go down. Ratchet.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ROOT = join(__dirname, "..");
const APP_DIR = join(ROOT, "src/app/app");

/** Every file under `dir` (recursive) whose name passes `keep`. */
function walk(dir: string, keep: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, keep));
    else if (keep(name)) out.push(full);
  }
  return out;
}

const read = (file: string) => readFileSync(file, "utf8");
const rel = (file: string) => relative(ROOT, file);
/** Route directory of a page.tsx, relative to src/app/app ("" for the hub). */
const routeOf = (pageFile: string) => relative(APP_DIR, pageFile).replace(/\/?page\.tsx$/, "");

const isTsx = (name: string) => name.endsWith(".tsx");
const isTsOrTsx = (name: string) => /\.tsx?$/.test(name);
const tsxUnder = (...dirs: string[]) => dirs.flatMap((d) => walk(join(ROOT, d), isTsx));
/** .ts too: class strings also live in style modules (e.g. stat-tile-styles.ts). */
const sourceUnder = (...dirs: string[]) => dirs.flatMap((d) => walk(join(ROOT, d), isTsOrTsx));

const importsSharedUi = (src: string) => /from\s+["']@\/components\/ui(\/[^"']*)?["']/.test(src);

/** `title="…"` of the first <PageHeader …> in `src`, or null (missing / expression). */
function pageHeaderTitle(src: string): string | null {
  const open = src.indexOf("<PageHeader");
  if (open === -1) return null;
  const tag = src.slice(open, open + 600);
  return tag.match(/\btitle="([^"]*)"/)?.[1] ?? null;
}

/** href → label from NAV_TOOLS in nav-model.tsx. */
function navLabels(): Map<string, string> {
  const src = read(join(APP_DIR, "_components/nav-model.tsx"));
  const body = src.slice(src.indexOf("export const NAV_TOOLS"));
  const labels = new Map<string, string>();
  for (const m of body.matchAll(/href:\s*"([^"]+)",\s*label:\s*"([^"]+)"/g)) labels.set(m[1]!, m[2]!);
  return labels;
}

// ---------------------------------------------------------------------------
// a. PageHeader on every page
// ---------------------------------------------------------------------------

/** Pages with no standard header, and why. Keep this list short. */
const NO_PAGE_HEADER: Record<string, string> = {
  "": "Today (hub) opens with its own greeting header (_components/hub-header.tsx).",
  pause: "Full-screen phone pause interstitial, not a tool page.",
  rhythms: "Redirects to /app; renders nothing.",
};

/** Pages whose PageHeader lives in a component, route → component file. */
const HEADER_COMPONENT: Record<string, string> = {
  calendar: "calendar/_components/calendar-header.tsx",
};

const pages = walk(APP_DIR, (n) => n === "page.tsx");

describe("ui cohesion: page headers", () => {
  it("finds the pages", () => {
    expect(pages.length).toBeGreaterThan(20);
  });

  it("every page under src/app/app uses PageHeader, not a raw <h1>", () => {
    const problems: string[] = [];
    for (const file of pages) {
      const route = routeOf(file);
      const src = read(file);
      if (/<h1[\s>]/.test(src)) {
        problems.push(`${rel(file)}: hand-written <h1>. Use <PageHeader title="…"> from "@/components/ui".`);
      }
      if (route in NO_PAGE_HEADER) continue;
      const headerSrc = HEADER_COMPONENT[route] ? read(join(APP_DIR, HEADER_COMPONENT[route])) : src;
      if (!headerSrc.includes("<PageHeader")) {
        problems.push(
          `${rel(file)}: no <PageHeader>. Open the page with <PageHeader> from "@/components/ui" ` +
            `(or, if it truly can't have one, add it to NO_PAGE_HEADER in tests/ui-cohesion.test.ts with a reason).`,
        );
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("allowlist entries still exist", () => {
    const routes = new Set(pages.map(routeOf));
    const stale = [...Object.keys(NO_PAGE_HEADER), ...Object.keys(HEADER_COMPONENT)].filter((r) => !routes.has(r));
    expect(stale, `Remove stale entries from tests/ui-cohesion.test.ts: ${stale.join(", ")}`).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// b. Page title = nav label
// ---------------------------------------------------------------------------

/** Top-level pages that aren't in NAV_TOOLS, with their expected title. */
const EXTRA_TITLES: Record<string, string> = {
  "/app/settings": "Settings",
  "/app/assistant": "Assistant",
};

describe("ui cohesion: page title is the nav label", () => {
  const expected = new Map([...navLabels(), ...Object.entries(EXTRA_TITLES)]);

  it("reads NAV_TOOLS", () => {
    expect(expected.get("/app/do")).toBe("Do List");
  });

  it("each top-level tool page's PageHeader title matches its nav label", () => {
    const problems: string[] = [];
    for (const [href, label] of expected) {
      const route = href.replace(/^\/app\/?/, "");
      if (route in NO_PAGE_HEADER) continue;
      const file = join(APP_DIR, HEADER_COMPONENT[route] ?? join(route, "page.tsx"));
      const title = pageHeaderTitle(read(file));
      if (title === null) {
        problems.push(`${rel(file)}: PageHeader needs a literal title="${label}" (the nav label for ${href}).`);
      } else if (title !== label) {
        problems.push(
          `${rel(file)}: PageHeader title "${title}" ≠ nav label "${label}" for ${href}. ` +
            `Use the nav label (nav-model.tsx); put extra context in eyebrow/subtitle.`,
        );
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// c + d. Ratchets
// ---------------------------------------------------------------------------

// Lower this number when you convert more; never raise it. (65 on 2026-12-19.)
// Hand-written uppercase+tracking-wider labels in .tsx files under src/app/app
// and src/lib/widgets that don't import "@/components/ui" — use SectionLabel
// (or sectionLabelClass) instead.
const MAX_HANDWRITTEN_SECTION_LABELS = 65;

// Lower this number when you convert more; never raise it. (212 on 2026-12-19.)
// text-[…rem] sizes outside TEXT_SCALE under src/app/app, src/lib/widgets and
// src/components.
const MAX_OFF_SCALE_TEXT_SIZES = 212;

const TEXT_SCALE = new Set([0.625, 0.6875, 0.75, 0.8125, 0.875, 1, 1.125, 1.25, 1.5, 1.875]);

function handWrittenSectionLabels(): Array<{ file: string; count: number }> {
  const hits: Array<{ file: string; count: number }> = [];
  for (const file of tsxUnder("src/app/app", "src/lib/widgets")) {
    const src = read(file);
    if (importsSharedUi(src)) continue;
    // One hit per line holding both tokens (class strings sit on one line).
    const count = src.split("\n").filter((l) => /\buppercase\b/.test(l) && /\btracking-wider\b/.test(l)).length;
    if (count) hits.push({ file: rel(file), count });
  }
  return hits;
}

function offScaleTextSizes(): Array<{ file: string; sizes: string[] }> {
  const hits: Array<{ file: string; sizes: string[] }> = [];
  for (const file of sourceUnder("src/app/app", "src/lib/widgets", "src/components")) {
    const sizes = [...read(file).matchAll(/text-\[([\d.]+)rem\]/g)]
      .filter((m) => !TEXT_SCALE.has(Number(m[1])))
      .map((m) => `${m[1]}rem`);
    if (sizes.length) hits.push({ file: rel(file), sizes });
  }
  return hits;
}

const top = (lines: string[]) => lines.slice(0, 15).join("\n  ");

describe("ui cohesion: ratchets", () => {
  it("no new hand-written section labels", () => {
    const hits = handWrittenSectionLabels().sort((a, b) => b.count - a.count);
    const total = hits.reduce((n, h) => n + h.count, 0);
    expect(
      total,
      `${total} hand-written uppercase+tracking-wider labels (ceiling ${MAX_HANDWRITTEN_SECTION_LABELS}). ` +
        `Use <SectionLabel> / sectionLabelClass from "@/components/ui" for new ones. ` +
        `If you converted some, lower MAX_HANDWRITTEN_SECTION_LABELS to ${total}.\n  ` +
        top(hits.map((h) => `${h.file}: ${h.count}`)),
    ).toBeLessThanOrEqual(MAX_HANDWRITTEN_SECTION_LABELS);
  });

  it("no new off-scale text sizes", () => {
    const hits = offScaleTextSizes().sort((a, b) => b.sizes.length - a.sizes.length);
    const total = hits.reduce((n, h) => n + h.sizes.length, 0);
    expect(
      total,
      `${total} text-[…rem] sizes off the scale (ceiling ${MAX_OFF_SCALE_TEXT_SIZES}). ` +
        `Pick from ${[...TEXT_SCALE].join(", ")} rem. ` +
        `If you converted some, lower MAX_OFF_SCALE_TEXT_SIZES to ${total}.\n  ` +
        top(hits.map((h) => `${h.file}: ${h.sizes.join(", ")}`)),
    ).toBeLessThanOrEqual(MAX_OFF_SCALE_TEXT_SIZES);
  });
});
