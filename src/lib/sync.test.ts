/**
 * The offline outbox, against a real IndexedDB implementation (fake-indexeddb)
 * rather than a mock of one. Only the network layer is faked.
 *
 * The properties that matter, because each one is a way to lose or duplicate
 * a training session:
 *  - a save lands on the device first, whether or not the network works;
 *  - editing offline replaces the queued write instead of queueing twice;
 *  - an edit made while a push is in flight is not dropped when that push
 *    succeeds;
 *  - a rejected write is parked with its reason, not retried forever;
 *  - pulling never overwrites a newer local edit still waiting to go up, and
 *    it applies deletions from other devices.
 */
import * as fakeIndexedDB from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({
  batch: vi.fn(),
  changes: vi.fn(),
}));

vi.hoisted(() => {
  const target = new EventTarget();
  Object.assign(globalThis, {
    window: Object.assign(target, { localStorage: undefined }),
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
  });
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
});

// Installed on globalThis explicitly: fake-indexeddb/auto attaches to `window`
// when one exists, and the stub above creates one.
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

import { db, kvSet } from "./db";
import { deleteWorkout, discardFailed, finalPush, pull, push, resumeSync, retryUntil, saveWorkout, settlePush, subscribeSync, syncNow } from "./sync";
import type { Workout } from "./types";

function workout(id: string, extra: Partial<Workout> = {}): Workout {
  return {
    id,
    discipline: "run",
    title: null,
    notes: null,
    started_at: "2026-09-24T07:00:00.000Z",
    local_date: "2026-09-24",
    duration_sec: 1800,
    distance_m: 5000,
    elevation_m: null,
    effort: null,
    feel: null,
    routine_id: null,
    source: "app",
    client_updated_at: "2026-09-24T07:00:00.000Z",
    deleted_at: null,
    sets: [],
    ...extra,
  } as Workout;
}

/** The server accepts everything and echoes it back. */
function acceptAll() {
  net.batch.mockImplementation(async (body: { ops: { id: string; op: string; workout?: Workout }[] }) => ({
    results: body.ops.map((o) => ({ id: o.id, ok: true, workout: o.workout ? { ...o.workout, id: o.id, seq: 1 } : undefined })),
    outcome: null,
  }));
}

async function outbox() {
  return (await db()).getAll("outbox");
}

// Each case ends with no push scheduled or in flight. Without this, the
// follow-up push a case schedules (saveWorkout, or a push finding more to
// send) could fire after the next case's beforeEach had reset the mocks but
// before it cleared the outbox, and land in that case's call log: the
// in-flight test below then saw the stray push's ['a'] where it expected
// ['b'], about one full run in four.
afterEach(async () => {
  await settlePush();
});

beforeEach(async () => {
  net.batch.mockReset();
  net.changes.mockReset();
  const d = await db();
  await Promise.all([d.clear("workouts"), d.clear("outbox"), d.clear("kv")]);
});

describe("saving", () => {
  it("lands on the device even when the network is down", async () => {
    net.batch.mockRejectedValue(new TypeError("Failed to fetch"));
    await saveWorkout(workout("a"));
    await push();
    const stored = await (await db()).get("workouts", "a");
    expect(stored?._pending).toBe(true);
    expect(await outbox()).toHaveLength(1);
  });

  it("replaces the queued write when edited again offline", async () => {
    net.batch.mockRejectedValue(new TypeError("offline"));
    await saveWorkout(workout("a", { title: "first" }));
    await saveWorkout(workout("a", { title: "second" }));
    const ops = await outbox();
    expect(ops).toHaveLength(1);
    expect(ops[0].workout?.title).toBe("second");
  });

  it("clears the queue once the server confirms", async () => {
    acceptAll();
    await saveWorkout(workout("a"));
    await push();
    expect(await outbox()).toHaveLength(0);
    expect((await (await db()).get("workouts", "a"))?._pending).toBe(false);
  });
});

describe("an edit made while a push is in flight", () => {
  it("is not dropped when the older push succeeds", async () => {
    const releases: (() => void)[] = [];
    net.batch.mockImplementation(
      (body: { ops: { id: string; workout?: Workout }[] }) =>
        new Promise((resolve) => {
          releases.push(() => resolve({ results: body.ops.map((o) => ({ id: o.id, ok: true, workout: o.workout })), outcome: null }));
        }),
    );
    await saveWorkout(workout("a", { title: "old" }));
    const inFlight = push();
    await vi.waitFor(() => expect(net.batch).toHaveBeenCalled());
    // A newer edit lands while the first request is still out.
    await new Promise((r) => setTimeout(r, 5));
    await saveWorkout(workout("a", { title: "new" }));
    releases[0]();
    await inFlight;
    const ops = await outbox();
    expect(ops).toHaveLength(1);
    expect(ops[0].workout?.title).toBe("new");
    // And the newer edit goes up next.
    await vi.waitFor(() => expect(net.batch).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(net.batch.mock.calls[1][0].ops[0].workout.title).toBe("new");
    releases[1]();
    await vi.waitFor(async () => expect(await outbox()).toHaveLength(0));
  });
});

describe("a different session saved while a push is in flight", () => {
  it("is sent as soon as that push finishes, not at the next periodic sync", async () => {
    const releases: (() => void)[] = [];
    net.batch.mockImplementation(
      (body: { ops: { id: string; workout?: Workout }[] }) =>
        new Promise((resolve) => {
          releases.push(() => resolve({ results: body.ops.map((o) => ({ id: o.id, ok: true, workout: o.workout })), outcome: null }));
        }),
    );
    await saveWorkout(workout("a"));
    const inFlight = push();
    await vi.waitFor(() => expect(net.batch).toHaveBeenCalledTimes(1));
    await saveWorkout(workout("b"));
    await push(); // returns at once: one push at a time
    releases[0]();
    await inFlight;
    await vi.waitFor(() => expect(net.batch).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(net.batch.mock.calls[1][0].ops.map((o: { id: string }) => o.id)).toEqual(["b"]);
    releases[1]();
    await vi.waitFor(async () => expect(await outbox()).toHaveLength(0));
  });
});

describe("rejections", () => {
  it("park the write with its reason instead of retrying forever", async () => {
    net.batch.mockResolvedValue({ results: [{ id: "a", ok: false, detail: "Unknown exercise" }], outcome: null });
    const states: { failed: unknown[] }[] = [];
    const stop = subscribeSync((s) => states.push(s));
    await saveWorkout(workout("a"));
    await push();
    stop();
    const [op] = await outbox();
    expect(op.error).toBe("Unknown exercise");
    expect((await (await db()).get("workouts", "a"))?._error).toBe("Unknown exercise");
    expect(states.at(-1)?.failed).toHaveLength(1);

    // A parked write is not sent again.
    net.batch.mockClear();
    await push();
    expect(net.batch).not.toHaveBeenCalled();
  });

  it("a batch refused as a lost race (409) stays queued, unflagged, for the next push", async () => {
    const { ApiError } = await import("./api");
    net.batch.mockRejectedValue(new ApiError(409, "That was saved twice at once. Try again."));
    const states: { lastError: string | null }[] = [];
    const stop = subscribeSync((s) => states.push(s));
    await saveWorkout(workout("a"));
    await push();
    stop();
    const [op] = await outbox();
    expect(op.error).toBeFalsy();
    expect(states.at(-1)?.lastError).toBeNull();
  });

  it("one write the API can't accept at all doesn't hold back the rest", async () => {
    // A value out of the API's range (2,000 km; 49 hours) fails validation of
    // the whole request, 422, before any op is looked at. Sent as is, every
    // later push carried it and failed the same way, for good.
    const { ApiError } = await import("./api");
    net.batch.mockImplementation(async (body: { ops: { id: string; workout?: Workout }[] }) => {
      if (body.ops.some((o) => o.id === "bad")) throw new ApiError(422, "distance_m: Input should be less than or equal to 1000000");
      return { results: body.ops.map((o) => ({ id: o.id, ok: true, workout: { ...o.workout, id: o.id, seq: 1 } })), outcome: null };
    });
    for (const id of ["a", "bad", "b", "c"]) await saveWorkout(workout(id, id === "bad" ? { distance_m: 2_000_000 } : {}));
    await settlePush();
    await push();
    await settlePush();
    const left = await outbox();
    expect(left.map((o) => o.id)).toEqual(["bad"]);
    expect(left[0].error).toBe("distance_m: Input should be less than or equal to 1000000");
    expect((await (await db()).get("workouts", "bad"))?._error).toBe("distance_m: Input should be less than or equal to 1000000");
  });

  it("a batch over the API's body limit (413) is split until it fits", async () => {
    // A long offline stretch, or a bulk tag across big sessions: a hundred
    // full sessions in one request can pass the API's 1 MiB. Resent whole,
    // it was refused again every 90 s and nothing from this device synced.
    const { ApiError } = await import("./api");
    net.batch.mockImplementation(async (body: { ops: { id: string; workout?: Workout }[] }) => {
      if (body.ops.length > 2 || body.ops.some((o) => o.id === "huge")) throw new ApiError(413, "That request is too large");
      return { results: body.ops.map((o) => ({ id: o.id, ok: true, workout: { ...o.workout, id: o.id, seq: 1 } })), outcome: null };
    });
    for (const id of ["a", "b", "c", "huge", "d", "e"]) await saveWorkout(workout(id));
    await settlePush();
    await push();
    await settlePush();
    const left = await outbox();
    // One session too big even alone is parked with the reason, like a refusal.
    expect(left.map((o) => o.id)).toEqual(["huge"]);
    expect(left[0].error).toBe("That request is too large");
  });

  it("discarding a never-synced write removes the local copy", async () => {
    net.batch.mockResolvedValue({ results: [{ id: "a", ok: false, detail: "nope" }], outcome: null });
    await saveWorkout(workout("a"));
    await push();
    await discardFailed("a");
    expect(await (await db()).get("workouts", "a")).toBeUndefined();
    expect(await outbox()).toHaveLength(0);
  });

  describe("discarding a refused edit of a synced session", () => {
    // Synced as "kept" (seq 1), then edited to "refused", which the server turns down (say, older than 30 days).
    async function refusedEdit() {
      acceptAll();
      await saveWorkout(workout("a", { title: "kept" }));
      await push();
      await settlePush();
      const synced = (await (await db()).get("workouts", "a"))!;
      expect(synced.seq).toBe(1);
      net.batch.mockReset();
      net.batch.mockResolvedValue({ results: [{ id: "a", ok: false, detail: "Sessions older than 30 days go through import" }], outcome: null });
      await saveWorkout({ ...synced, title: "refused" });
      await push();
      await settlePush();
      expect((await (await db()).get("workouts", "a"))?._error).toBeTruthy();
      return synced;
    }
    const server = workout("a", { title: "kept", seq: 1 } as Partial<Workout>);

    it("puts the server's copy back, not the refused edit", async () => {
      await refusedEdit();
      net.changes.mockImplementation(async (path: string) => {
        if (path === "/workouts/a") return server;
        throw new Error(`unexpected ${path}`);
      });
      await discardFailed("a");
      const row = await (await db()).get("workouts", "a");
      expect(row?.title).toBe("kept");
      expect(row?._pending).toBe(false);
      expect(row?._error ?? null).toBeNull();
      expect(await outbox()).toHaveLength(0);
    });

    it("drops it when the server no longer has it", async () => {
      await refusedEdit();
      const { ApiError } = await import("./api");
      net.changes.mockRejectedValue(new ApiError(404, "Not found"));
      await discardFailed("a");
      expect(await (await db()).get("workouts", "a")).toBeUndefined();
    });

    it("offline, lets the next pull bring the server's copy back", async () => {
      await kvSet("sync.cursor", 7);
      await refusedEdit();
      const { NetworkError } = await import("./api");
      net.changes.mockImplementation(async (path: string) => {
        if (path === "/workouts/a") throw new NetworkError();
        if (path === "/workouts/changes?since=0") return { workouts: [server], cursor: 7, more: false };
        return { workouts: [], cursor: 7, more: false };
      });
      await discardFailed("a");
      await pull();
      expect((await (await db()).get("workouts", "a"))?.title).toBe("kept");
    });
  });
});

describe("deleting", () => {
  it("queues a delete made offline and removes the row once confirmed", async () => {
    acceptAll();
    await saveWorkout(workout("a"));
    await push();
    // Offline, so the push that deleteWorkout schedules can't race the
    // assertion: the delete has to wait in the outbox.
    (navigator as { onLine: boolean }).onLine = false;
    try {
      await deleteWorkout("a");
      expect((await outbox())[0].op).toBe("delete");
    } finally {
      (navigator as { onLine: boolean }).onLine = true;
    }
    await push();
    expect(await (await db()).get("workouts", "a")).toBeUndefined();
    expect(await outbox()).toHaveLength(0);
  });

  it("keeps the session when the server's copy is newer and the delete isn't applied", async () => {
    // Deleted here, edited later on another device, and that edit already
    // pulled (cursor past it): dropping the row now loses it on this device
    // for good while it's live everywhere else.
    await deleteWorkout("a");
    await settlePush();
    const live = workout("a", { title: "edited elsewhere", client_updated_at: "2026-09-25T07:00:00.000Z", seq: 7 } as Partial<Workout>);
    net.batch.mockResolvedValue({ results: [{ id: "a", ok: true, applied: false, workout: live }], outcome: null });
    await push();
    const stored = await (await db()).get("workouts", "a");
    expect(stored?.title).toBe("edited elsewhere");
    expect(stored?.deleted_at).toBeNull();
    expect(stored?._pending).toBe(false);
    expect(await outbox()).toHaveLength(0);
  });

  it("drops the row when the server has nothing live to keep", async () => {
    await (await db()).put("workouts", workout("a"));
    (navigator as { onLine: boolean }).onLine = false;
    try {
      await deleteWorkout("a");
    } finally {
      (navigator as { onLine: boolean }).onLine = true;
    }
    net.batch.mockResolvedValue({ results: [{ id: "a", ok: true, applied: false }], outcome: null });
    await push();
    expect(await (await db()).get("workouts", "a")).toBeUndefined();
    expect(await outbox()).toHaveLength(0);
  });
});

describe("pulling", () => {
  it("applies other devices' edits and deletions, and advances the cursor", async () => {
    const d = await db();
    await d.put("workouts", workout("gone"));
    net.changes.mockResolvedValue({
      workouts: [workout("new"), workout("gone", { deleted_at: "2026-09-24T09:00:00Z" })],
      cursor: 42,
      more: false,
    });
    await pull();
    expect(await d.get("workouts", "new")).toBeDefined();
    expect(await d.get("workouts", "gone")).toBeUndefined();
    expect(await d.get("kv", "sync.cursor")).toBe(42);
  });

  it("never overwrites a newer local edit that is still queued", async () => {
    net.batch.mockRejectedValue(new TypeError("offline"));
    await saveWorkout(workout("a", { title: "mine, newer" }));
    await kvSet("sync.cursor", 0);
    net.changes.mockResolvedValue({
      workouts: [workout("a", { title: "theirs, older", client_updated_at: "2000-01-01T00:00:00Z" })],
      cursor: 1,
      more: false,
    });
    await pull();
    expect((await (await db()).get("workouts", "a"))?.title).toBe("mine, newer");
  });
});

describe("a refused session and a newer copy from another device", () => {
  it("the newer copy replaces the refused write, which would lose to it anyway", async () => {
    net.batch.mockResolvedValue({ results: [{ id: "a", ok: false, status: 422, detail: "Session starts in the future" }], outcome: null });
    await saveWorkout(workout("a", { title: "refused" }));
    await settlePush();
    await push();
    expect((await outbox())[0].error).toBe("Session starts in the future");
    await kvSet("sync.cursor", 0);
    net.changes.mockResolvedValue({
      workouts: [workout("a", { title: "edited elsewhere", client_updated_at: "2999-01-01T00:00:00.000Z", seq: 3 } as Partial<Workout>)],
      cursor: 3,
      more: false,
    });
    await pull();
    // Not a live row with no mark and a parked write behind it that never goes.
    expect((await (await db()).get("workouts", "a"))?.title).toBe("edited elsewhere");
    expect(await outbox()).toHaveLength(0);
  });
});

/** A request that never answers until its signal is aborted, like a dead connection. */
function hangUntilAborted(_body: unknown, signal?: AbortSignal) {
  return new Promise((_, reject) => signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
}

describe("signing out", () => {
  afterEach(() => {
    resumeSync();
  });

  it("waits for the push in flight, and nothing syncs after it", async () => {
    const releases: (() => void)[] = [];
    net.batch.mockImplementation(
      (body: { ops: { id: string; workout?: Workout }[] }) =>
        new Promise((resolve) => {
          releases.push(() => resolve({ results: body.ops.map((o) => ({ id: o.id, ok: true, workout: o.workout })), outcome: null }));
        }),
    );
    await saveWorkout(workout("a"));
    void push();
    await vi.waitFor(() => expect(net.batch).toHaveBeenCalledTimes(1));
    let done = false;
    const out = finalPush(2000).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    releases[0]();
    await out;
    expect(await outbox()).toHaveLength(0);
    // A save after sign-out stays on the device for whoever signs in next.
    await saveWorkout(workout("b"));
    await push();
    await new Promise((r) => setTimeout(r, 450));
    expect(net.batch).toHaveBeenCalledTimes(1);
    expect((await outbox()).map((o) => o.id)).toEqual(["b"]);
  });

  it("cuts a dead connection off after the limit and keeps the write", async () => {
    net.batch.mockImplementation(hangUntilAborted);
    await saveWorkout(workout("a"));
    const started = Date.now();
    await finalPush(60);
    expect(Date.now() - started).toBeLessThan(1000);
    expect((await outbox()).map((o) => o.id)).toEqual(["a"]);
  });

  it("drops what a pull in flight brings back instead of storing it", async () => {
    net.changes.mockImplementation(
      (_path: string, signal?: AbortSignal) =>
        new Promise((resolve) => signal?.addEventListener("abort", () => resolve({ workouts: [workout("theirs")], cursor: 9, more: false }))),
    );
    const pulling = pull();
    await vi.waitFor(() => expect(net.changes).toHaveBeenCalled());
    await finalPush(30);
    await pulling;
    expect(await (await db()).getAll("workouts")).toEqual([]);
  });

  it("a session that ends on its own stops every sync, queued body writes included", async () => {
    acceptAll();
    net.changes.mockResolvedValue({ workouts: [], cursor: 0, more: false });
    // Expired, revoked elsewhere, or signed out in another tab (lib/api.ts).
    window.dispatchEvent(new Event("ps:signed-out"));
    await saveWorkout(workout("a"));
    await (await db()).put("requests", { path: "/weigh-ins/w1", method: "PUT", body: { kg: 80 }, queued_at: "2026-09-24T07:00:00.000Z" });
    // The next sign-in authenticates the page before it has set this
    // person's writes aside; the periodic sync firing then sends nothing.
    await syncNow();
    expect(net.batch).not.toHaveBeenCalled();
    expect(net.changes).not.toHaveBeenCalled();
    expect((await outbox()).map((o) => o.id)).toEqual(["a"]);
    expect(await (await db()).count("requests")).toBe(1);
    await (await db()).clear("requests");
  });

  it("resumes on the next sign-in", async () => {
    acceptAll();
    await finalPush(30);
    await saveWorkout(workout("a"));
    await push();
    expect(net.batch).not.toHaveBeenCalled();
    resumeSync();
    await push();
    expect(await outbox()).toHaveLength(0);
  });
});

describe("an offline start", () => {
  it("keeps trying while the browser says it's online, and stops once it gets through", async () => {
    // A phone on wifi with no internet, or an API outage: no "online" event
    // ever comes. Being shown again, or time passing, retries.
    let reachable = false;
    const attempt = vi.fn(async () => {
      if (!reachable) throw new Error("unreachable");
      return true;
    });
    const stop = retryUntil(attempt, 20);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(attempt).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(attempt.mock.calls.length).toBeGreaterThan(1));
    reachable = true;
    const calls = attempt.mock.calls.length;
    await vi.waitFor(() => expect(attempt.mock.calls.length).toBeGreaterThan(calls));
    const final = attempt.mock.calls.length;
    await new Promise((r) => setTimeout(r, 80));
    window.dispatchEvent(new Event("online"));
    expect(attempt).toHaveBeenCalledTimes(final);
    stop();
  });
});

