import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { toolForEventType, toolsForEventTypes } from "@/lib/event-tool";
import { createPastDaysCache } from "@/lib/past-days-cache";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "generated") return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("toolForEventType", () => {
  it("reads the tool off the type, with the odd ones mapped", () => {
    expect(toolForEventType("time.stopped")).toBe("time");
    expect(toolForEventType("project.work_set")).toBe("projects");
    expect(toolForEventType("plan.saved")).toBe("calendar");
    expect(toolForEventType("user.login_failed")).toBe("events");
    expect(toolForEventType("odd")).toBeNull();
  });

  it("gives distinct tools, or null when one can't be told", () => {
    expect(toolsForEventTypes(["do.tidied", "do.completed", "plan.saved"])).toEqual(["do", "calendar"]);
    expect(toolsForEventTypes(["do.tidied", "odd"])).toBeNull();
    expect(toolsForEventTypes([])).toBeNull();
  });

  // Reads by type filter on this tool, so a writer that disagrees would have
  // its events silently go missing.
  it("matches the tool every recordEvent call writes", () => {
    const files = sourceFiles("src").map((path) => ({ path, text: readFileSync(path, "utf8") }));
    const constants = new Map<string, string>();
    for (const { text } of files) {
      for (const m of text.matchAll(/const (\w+)(?:: \w+)? =\s*"([a-z]+\.[a-z_]+)"/g)) constants.set(m[1]!, m[2]!);
    }
    const wrong: string[] = [];
    let checked = 0;
    for (const { path, text } of files) {
      for (const m of text.matchAll(/recordEvent\(\{([\s\S]*?)\}\s*\)/g)) {
        const tool = /\btool: "(\w+)"/.exec(m[1]!)?.[1];
        const raw = /\btype: ([^,\n]+)/.exec(m[1]!)?.[1]?.trim();
        if (!tool || !raw) continue;
        const types = [...raw.matchAll(/"([a-z]+\.[a-z_]+)"/g)].map((t) => t[1]!);
        const named = constants.get(raw);
        if (named) types.push(named);
        for (const type of types) {
          checked += 1;
          if (toolForEventType(type) !== tool) wrong.push(`${path}: ${type} written as ${tool}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(100);
  });
});

describe("createPastDaysCache", () => {
  it("reuses an answer until it expires", async () => {
    const cache = createPastDaysCache<number>({ ttlMs: 100, maxEntries: 5 });
    const load = vi.fn(async () => 1);
    await cache.get("a", load, 0);
    await cache.get("a", load, 99);
    expect(load).toHaveBeenCalledTimes(1);
    await cache.get("a", load, 100);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("forgets a failed read and drops the oldest past its size", async () => {
    const cache = createPastDaysCache<number>({ ttlMs: 100, maxEntries: 1 });
    await expect(cache.get("a", async () => { throw new Error("down"); }, 0)).rejects.toThrow("down");
    expect(await cache.get("a", async () => 2, 1)).toBe(2);
    await cache.get("b", async () => 3, 1);
    const again = vi.fn(async () => 4);
    expect(await cache.get("a", again, 1)).toBe(4);
  });
});
