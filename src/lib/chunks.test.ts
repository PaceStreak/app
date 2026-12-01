import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const reload = vi.fn();
vi.stubGlobal("sessionStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
});
vi.stubGlobal("location", { reload });
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });

const { isChunkError, loadChunk, reloadForNewBuild } = await import("./chunks");

beforeEach(() => {
  store.clear();
  reload.mockClear();
  (navigator as { onLine: boolean }).onLine = true;
});

describe("a chunk lost to a deploy", () => {
  it("is recognised in each browser's wording, and nothing else is", () => {
    expect(isChunkError(new TypeError("Failed to fetch dynamically imported module: https://app.pacestreak.com/assets/Login-4ZWqWkgW.js"))).toBe(true);
    expect(isChunkError(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isChunkError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkError(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
    expect(isChunkError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkError("Failed to fetch dynamically imported module")).toBe(false);
  });

  it("reloads once, then lets the error through instead of looping", () => {
    expect(reloadForNewBuild(1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadForNewBuild(1_010_000)).toBe(false);
    expect(reloadForNewBuild(1_031_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("doesn't reload offline, where it would only show the same cached shell", () => {
    (navigator as { onLine: boolean }).onLine = false;
    expect(reloadForNewBuild()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("loadChunk reloads for a lost chunk and passes any other failure on", async () => {
    const lost = loadChunk(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: x")));
    await new Promise((r) => setTimeout(r, 0));
    expect(reload).toHaveBeenCalledTimes(1);
    void lost;
    await expect(loadChunk(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(loadChunk(() => Promise.resolve(42))).resolves.toBe(42);
  });
});
