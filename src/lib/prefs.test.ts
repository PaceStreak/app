import { beforeEach, describe, expect, it } from "vitest";
import { prefs } from "./prefs";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  });
});

describe("dismissed cards", () => {
  it("stay dismissed however many daily cards are hidden after them", () => {
    prefs.dismiss("getting-started");
    prefs.dismiss("stall:back-squat:2026-01-05");
    // "Not today" on the check-in every day for most of a year, and the weekly offer.
    for (let i = 0; i < 300; i++) {
      const day = new Date(Date.UTC(2026, 0, 6 + i)).toISOString().slice(0, 10);
      prefs.dismiss(`readiness:${day}`);
      if (i % 7 === 0) prefs.dismiss(`wager:${day}`);
    }
    expect(prefs.dismissed("getting-started")).toBe(true);
    expect(prefs.dismissed("readiness:2026-11-01")).toBe(true);
  });

  it("don't grow without end", () => {
    for (let i = 0; i < 1000; i++) prefs.dismiss(`readiness:${new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)}`);
    expect(JSON.parse(store.get("ps.dismissed")!).length).toBeLessThanOrEqual(201);
    expect(prefs.dismissed("readiness:2026-09-26")).toBe(true);
  });
});
