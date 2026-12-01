/**
 * The router's paths (src/App.tsx) and the Pages rewrite prefixes
 * (src/routes.json, turned into _redirects by vite.config.ts) are two lists
 * of the same thing. A route with no prefix is a 404 on a reload or a shared
 * link, though it works when reached by tapping around; a prefix with no
 * route serves the app shell, with a 200, for a page that doesn't exist.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import routes from "../routes.json" with { type: "json" };

const app = readFileSync(resolve(import.meta.dirname, "../App.tsx"), "utf8");
const paths = [...app.matchAll(/\bpath:\s*"([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "*");
/** "/workouts/:id/edit" is served by the "/workouts" prefix (as "/workouts/*"). */
const prefixOf = (path: string) => `/${path.split("/")[1]}`;

describe("client routes and Pages rewrites", () => {
  it("finds the router's paths", () => {
    expect(paths).toContain("/");
    expect(paths).toContain("/workouts/:id/edit");
    expect(paths.length).toBeGreaterThan(40);
  });

  it("every route path is served by a prefix in routes.json", () => {
    const missing = paths.filter((p) => !routes.prefixes.includes(prefixOf(p)));
    expect(missing).toEqual([]);
  });

  it("every prefix in routes.json leads to a route", () => {
    const served = new Set(paths.map(prefixOf));
    const orphaned = routes.prefixes.filter((p) => !served.has(p));
    expect(orphaned).toEqual([]);
  });

  it("prefixes are single segments, listed once", () => {
    for (const p of routes.prefixes) expect(p).toMatch(/^\/[a-z-]*$/);
    expect(new Set(routes.prefixes).size).toBe(routes.prefixes.length);
  });
});
