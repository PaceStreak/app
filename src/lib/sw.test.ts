/**
 * The service worker (sw/sw.js), run in a sandbox with fake caches.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

function worker(version: string, cacheNames: string[]) {
  const names = new Set(cacheNames);
  const listeners = new Map<string, (e: unknown) => void>();
  const caches = {
    keys: async () => [...names],
    delete: async (k: string) => names.delete(k),
    open: async (k: string) => (names.add(k), { addAll: async () => undefined, put: async () => undefined, keys: async () => [], delete: async () => true }),
    match: async () => undefined,
  };
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    clients: { claim: async () => undefined, matchAll: async () => [] },
    location: { origin: "https://app.pacestreak.com" },
  };
  const source = readFileSync(resolve(import.meta.dirname, "../../sw/sw.js"), "utf8").replace("__PRECACHE__", '["/"]').replace("__VERSION__", version);
  runInNewContext(source, { self, caches, URL, Response, fetch });
  const fire = async (type: string) => {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ waitUntil: (p: Promise<unknown>) => (work = p) });
    await work;
  };
  return { names, fire };
}

describe("activating a new version", () => {
  it("drops the old shell but keeps a photo shared into the app and not yet filed", async () => {
    const sw = worker("v2", ["pacestreak-shell-v1", "pacestreak-shell-v2", "pacestreak-share"]);
    await sw.fire("activate");
    expect([...sw.names].sort()).toEqual(["pacestreak-share", "pacestreak-shell-v2"]);
  });
});
