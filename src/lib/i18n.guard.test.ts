import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every screen's text comes from the catalog (src/locales/en/). A hard-coded
 * English string is a string a future translation silently misses, so the
 * build fails instead. The check is deliberately simple: JSX text between
 * tags, and the visible props below given a literal.
 */
// Brand and product names are not translated.
const ALLOWED = new Set(["PaceStreak"]);

function offenders(source: string): string[] {
  const found: string[] = [];
  // JSX text between tags: >Some words<. Not an arrow's `=>` or a `->`, and
  // not a `<=` comparison: `() => api<T>(` is code, not text.
  for (const m of source.matchAll(/(?<![=-])>\s*([A-Za-z][^<>{}]*[A-Za-z.!?…])\s*<(?!=)/g)) {
    if (!ALLOWED.has(m[1].trim())) found.push(m[1].trim());
  }
  // Visible props given a literal: title="Words", label="Words", etc.
  for (const m of source.matchAll(/\b(title|subtitle|label|hint|placeholder|error|aria-label)="([^"]*[A-Za-z]{2}[^"]*)"/g)) {
    found.push(`${m[1]}="${m[2]}"`);
  }
  return found;
}

function tsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return tsx(path);
    return e.name.endsWith(".tsx") && !e.name.endsWith(".test.tsx") ? [path] : [];
  });
}

describe("the guard's own check", () => {
  it("catches text between tags and literal visible props", () => {
    expect(offenders(`<p>Hello there</p>`)).toEqual(["Hello there"]);
    expect(offenders(`<b>{n}</b> sessions <i />`)).toEqual(["sessions"]);
    expect(offenders(`<input placeholder="Your name" />`)).toEqual(['placeholder="Your name"']);
  });
  it("leaves arrows, generics and comparisons alone", () => {
    expect(offenders(`queryFn: () => api<Me>("/me"),`)).toEqual([]);
    expect(offenders(`fn: () => Promise<unknown>; if (a >= b && c <= d) x();`)).toEqual([]);
  });
});

describe("translation guard", () => {
  const files = tsx("src");
  for (const file of files) {
    it(`${file} has no hard-coded text`, () => {
      expect(offenders(readFileSync(file, "utf8"))).toEqual([]);
    });
  }
});
