import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import coreMessages from "../locales/en/core";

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

/**
 * Screens shown before the catalog beyond `core` has loaded: the signed-out
 * routes, the error screen, the splash and toasts. Anything they import
 * statically may only use `core` keys, or it renders empty.
 */
const BEFORE_LOAD = [
  ...readdirSync("src/routes/auth").map((f) => join("src/routes/auth", f)),
  "src/routes/RouteError.tsx",
  "src/shell/Splash.tsx",
  "src/components/toast.tsx",
];

function staticImports(file: string): string[] {
  const out: string[] = [];
  const source = readFileSync(file, "utf8");
  for (const m of source.matchAll(/^\s*import\s+(?!type\b)[^;]*?from\s+"(\.[^"]+)"|^\s*import\s+"(\.[^"]+)"/gm)) {
    const base = join(dirname(file), m[1] ?? m[2]);
    const found = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((c) => existsSync(c) && statSync(c).isFile());
    if (found) out.push(found);
  }
  return out;
}

describe("screens shown before the catalog loads", () => {
  it("use only core keys, through everything they import", () => {
    const core = Object.keys(coreMessages);
    const seen = new Set<string>();
    const stack = BEFORE_LOAD.filter((f) => f.endsWith(".tsx"));
    while (stack.length) {
      const file = stack.pop()!;
      if (seen.has(file) || file.startsWith("src/locales/") || file === "src/lib/i18n.ts") continue;
      seen.add(file);
      stack.push(...staticImports(file));
    }
    const strays: string[] = [];
    for (const file of seen) {
      for (const m of readFileSync(file, "utf8").matchAll(/\b(?:t|rich)\(\s*"([a-zA-Z][\w.]*)"/g)) {
        if (!core.includes(m[1])) strays.push(`${file}: ${m[1]}`);
      }
    }
    expect(seen.size).toBeGreaterThan(10);
    expect(strays).toEqual([]);
  });
});
