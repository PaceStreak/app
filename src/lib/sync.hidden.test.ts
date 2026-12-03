/**
 * The timed sync in a tab nobody is looking at. Every pull is a request
 * against the account's 100,000 a day on the Workers Free plan; a tab left
 * open in the background all day must not spend ~960 of them on nothing.
 * Being shown again, or coming back online, catches up.
 */
import * as fakeIndexedDB from "fake-indexeddb";
import { afterAll, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ batch: vi.fn(), changes: vi.fn() }));

vi.hoisted(() => {
  Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { localStorage: undefined }),
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
  });
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
});

Object.assign(globalThis, fakeIndexedDB);

vi.mock("./api", () => {
  class ApiError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  }
  class NetworkError extends Error {}
  return {
    ApiError,
    NetworkError,
    isAuthenticated: () => true,
    api: (path: string, opts: { body?: unknown; signal?: AbortSignal } = {}) =>
      path.startsWith("/workouts/batch") ? net.batch(opts.body, opts.signal) : net.changes(path, opts.signal),
  };
});

import type { Workout } from "./types";
import { saveWorkout, settlePush, startSync } from "./sync";

const setVisibility = (v: "visible" | "hidden") => Object.assign(document, { visibilityState: v });

afterAll(async () => {
  await settlePush();
});

describe("the timed sync", () => {
  it("doesn't pull from a hidden tab, but still sends what's waiting", async () => {
    net.changes.mockResolvedValue({ workouts: [], cursor: 0, more: false });
    net.batch.mockImplementation(async (body: { ops: { id: string; workout?: Workout }[] }) => ({
      results: body.ops.map((o) => ({ id: o.id, ok: true, workout: { ...o.workout, id: o.id, seq: 1 } })),
      outcome: null,
    }));
    const spy = vi.spyOn(globalThis, "setInterval");
    startSync();
    const tick = spy.mock.calls.find((c) => c[1] === 90_000)?.[0] as () => void;
    spy.mockRestore();
    expect(tick).toBeTypeOf("function");
    await vi.waitFor(() => expect(net.changes).toHaveBeenCalledTimes(1));

    setVisibility("hidden");
    net.changes.mockClear();
    tick();
    await new Promise((r) => setTimeout(r, 30));
    expect(net.changes).not.toHaveBeenCalled();

    // A session saved just before the tab was hidden, whose first push failed.
    net.batch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await saveWorkout({ id: "a", discipline: "run", started_at: "2026-09-24T07:00:00.000Z", sets: [] } as unknown as Workout);
    await settlePush();
    net.batch.mockClear();
    tick();
    await vi.waitFor(() => expect(net.batch).toHaveBeenCalledTimes(1));
    expect(net.changes).not.toHaveBeenCalled();

    setVisibility("visible");
    tick();
    await vi.waitFor(() => expect(net.changes).toHaveBeenCalledTimes(1));
  });
});
