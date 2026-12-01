/**
 * Reading workouts when the browser won't open the on-device store (storage
 * disabled, some private modes, a broken profile). Every screen that lists
 * sessions read them only from IndexedDB, and a failed open left Today, the
 * log sheet, History and a session's page on their loading state for good.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ get: vi.fn() }));

vi.hoisted(() => {
  Object.assign(globalThis, { window: new EventTarget() });
});

vi.mock("./api", () => {
  class ApiError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  }
  class NetworkError extends Error {}
  return { ApiError, NetworkError, isAuthenticated: () => true, api: (path: string) => net.get(path) };
});

import { ApiError } from "./api";
import { queryClient, readWorkout, readWorkouts } from "./queries";
import type { Workout } from "./types";

const w = (id: string, started_at: string, extra: Partial<Workout> = {}) => ({ id, started_at, local_date: started_at.slice(0, 10), discipline: "run", sets: [], deleted_at: null, ...extra }) as unknown as Workout;

beforeEach(() => {
  // No IndexedDB at all, as with storage disabled: open() throws.
  globalThis.indexedDB = {
    open: () => {
      throw new DOMException("The user denied permission to access the database.", "SecurityError");
    },
  } as unknown as IDBFactory;
  queryClient.clear();
  net.get.mockReset();
});

afterEach(() => {
  delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

describe("with no on-device store", () => {
  it("reads the list from the server instead of failing, newest first, without deleted sessions", async () => {
    net.get.mockImplementation(async (path: string) => {
      if (path === "/workouts/changes?since=0") return { workouts: [w("a", "2026-11-01T07:00:00Z"), w("b", "2026-11-03T07:00:00Z")], cursor: 2, more: true };
      if (path === "/workouts/changes?since=2") return { workouts: [w("c", "2026-11-02T07:00:00Z"), w("a", "2026-11-01T07:00:00Z", { deleted_at: "2026-11-04T00:00:00Z" })], cursor: 4, more: false };
      throw new Error(`unexpected ${path}`);
    });
    expect((await readWorkouts()).map((x) => x.id)).toEqual(["b", "c"]);
  });

  it("shares one fetch between the screens that read the list", async () => {
    net.get.mockResolvedValue({ workouts: [w("a", "2026-11-01T07:00:00Z")], cursor: 1, more: false });
    await Promise.all([readWorkouts(), readWorkouts(), readWorkouts()]);
    await readWorkouts();
    expect(net.get).toHaveBeenCalledTimes(1);
  });

  it("rejects, rather than hanging, when the server can't be reached either", async () => {
    net.get.mockRejectedValue(new Error("offline"));
    await expect(readWorkouts()).rejects.toThrow("offline");
  });

  it("reads one session from the server, and a missing one as missing", async () => {
    net.get.mockImplementation(async (path: string) => {
      if (path === "/workouts/a") return w("a", "2026-11-01T07:00:00Z");
      throw new ApiError(404, "Not found");
    });
    expect((await readWorkout("a"))?.id).toBe("a");
    expect(await readWorkout("gone")).toBeUndefined();
  });
});
