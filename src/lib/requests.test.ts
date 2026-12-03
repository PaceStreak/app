/**
 * The body-write queue (weigh-ins, measures made with no signal), against a
 * real IndexedDB (fake-indexeddb). Only the network layer is faked.
 *
 * The property that matters: a queued write is dropped only when the server
 * refuses it for good. A server error, a rate limit or a session that lapsed
 * while offline must leave it queued for the next try, or the weigh-in is
 * silently lost.
 */
import * as fakeIndexedDB from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ send: vi.fn() }));

vi.hoisted(() => {
  Object.assign(globalThis, { window: new EventTarget() });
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
    api: (path: string, opts: { method: string; body?: unknown }) => net.send(path, opts),
  };
});

import { ApiError, NetworkError } from "./api";
import { db } from "./db";
import { bindSyncHalt, flushQueue, queued, sendOrQueue } from "./requests";

async function enqueue(...paths: string[]) {
  const d = await db();
  for (const [i, path] of paths.entries()) {
    await d.put("requests", { path, method: "PUT", body: { kg: 80 }, queued_at: `2026-11-30T07:00:0${i}.000Z` });
  }
}

const paths = async () => (await queued()).map((r) => r.path);

/** Sign-out's halt, as sync.ts binds it; a fresh one each case. */
let halt = new AbortController();

beforeEach(async () => {
  net.send.mockReset();
  halt = new AbortController();
  bindSyncHalt(() => halt.signal);
  await (await db()).clear("requests");
});

describe("sendOrQueue", () => {
  it("queues a write made with no signal", async () => {
    net.send.mockRejectedValue(new NetworkError());
    expect(await sendOrQueue("/weigh-ins/a", "PUT", { kg: 80 })).toBe("queued");
    expect(await paths()).toEqual(["/weigh-ins/a"]);
  });

  it("does not queue a refusal", async () => {
    net.send.mockRejectedValue(new ApiError(422, "kg: too heavy"));
    await expect(sendOrQueue("/weigh-ins/a", "PUT", { kg: 9000 })).rejects.toThrow("too heavy");
    expect(await paths()).toEqual([]);
  });
});

/**
 * A server that keeps what it is sent, path by path, and answers a DELETE of
 * nothing with a 404, as the API does. `down` drops every request.
 */
function server() {
  const kept = new Map<string, unknown>();
  const state = { down: false, kept };
  net.send.mockImplementation(async (path: string, opts: { method: string; body?: unknown }) => {
    if (state.down) throw new NetworkError();
    if (opts.method === "DELETE") {
      if (!kept.delete(path)) throw new ApiError(404, "Not found");
      return {};
    }
    kept.set(path, opts.body);
    return {};
  });
  return state;
}

describe("a write to a path that already has one queued", () => {
  it("takes the queued one's place, so the older value never lands over it", async () => {
    // Ticked on a weak signal (queued), then unticked once it came back
    // without an `online` event: the untick goes straight through.
    const s = server();
    s.down = true;
    expect(await sendOrQueue("/habits/h/days/2026-11-30", "PUT", { amount: 1 })).toBe("queued");
    s.down = false;
    expect(await sendOrQueue("/habits/h/days/2026-11-30", "PUT", { amount: 0 })).toBe("sent");
    await flushQueue();
    expect(s.kept.get("/habits/h/days/2026-11-30")).toEqual({ amount: 0 });
    expect(await paths()).toEqual([]);
  });

  it("deletes a weigh-in saved offline without an error, and the flush doesn't bring it back", async () => {
    const s = server();
    s.down = true;
    await sendOrQueue("/weigh-ins/w", "PUT", { kg: 80 });
    s.down = false;
    await expect(sendOrQueue("/weigh-ins/w", "DELETE")).resolves.toBe("sent");
    await flushQueue();
    expect(s.kept.has("/weigh-ins/w")).toBe(false);
    expect(await paths()).toEqual([]);
  });

  it("sends the older one first, so a refusal of the newer one leaves the older in place", async () => {
    const s = server();
    s.down = true;
    await sendOrQueue("/weigh-ins/w", "PUT", { kg: 80 });
    s.down = false;
    const accept = net.send.getMockImplementation()!;
    net.send.mockImplementation(async (path: string, opts: { method: string; body?: unknown }) => {
      if ((opts.body as { kg?: number } | undefined)?.kg === 9000) throw new ApiError(422, "kg: too heavy");
      return accept(path, opts);
    });
    await expect(sendOrQueue("/weigh-ins/w", "PUT", { kg: 9000 })).rejects.toThrow("too heavy");
    expect(s.kept.get("/weigh-ins/w")).toEqual({ kg: 80 });
    expect(await paths()).toEqual([]);
  });

  it("takes the queued one's place when that still can't go", async () => {
    const s = server();
    s.down = true;
    await sendOrQueue("/habits/h/days/2026-11-30", "PUT", { amount: 1 });
    expect(await sendOrQueue("/habits/h/days/2026-11-30", "PUT", { amount: 0 })).toBe("queued");
    expect((await queued()).map((r) => r.body)).toEqual([{ amount: 0 }]);
  });

  it("is not dropped by a flush that was sending the older one", async () => {
    const s = server();
    s.down = true;
    await sendOrQueue("/journal/2026-11-30", "PUT", { mood: 1 });
    s.down = false;
    // The flush is out with the older write when the newer one is made.
    let release!: () => void;
    net.send.mockImplementationOnce(async (path: string, opts: { body?: unknown }) => {
      await new Promise<void>((r) => (release = r));
      s.kept.set(path, opts.body);
      return {};
    });
    const flushing = flushQueue();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    const newer = sendOrQueue("/journal/2026-11-30", "PUT", { mood: 5 });
    await new Promise((r) => setTimeout(r, 5));
    release();
    await flushing;
    await newer;
    await flushQueue();
    expect(s.kept.get("/journal/2026-11-30")).toEqual({ mood: 5 });
    expect(await paths()).toEqual([]);
  });
});

describe("flushQueue", () => {
  it("sends everything oldest first and empties the queue", async () => {
    net.send.mockResolvedValue({});
    await enqueue("/weigh-ins/a", "/weigh-ins/b");
    expect(await flushQueue()).toBe(2);
    expect(net.send.mock.calls.map((c) => c[0])).toEqual(["/weigh-ins/a", "/weigh-ins/b"]);
    expect(await paths()).toEqual([]);
  });

  it.each([400, 404, 409, 410, 422])("drops an entry refused for good (%i) and carries on", async (status) => {
    net.send.mockRejectedValueOnce(new ApiError(status, "no")).mockResolvedValue({});
    await enqueue("/weigh-ins/a", "/weigh-ins/b");
    await flushQueue();
    expect(net.send).toHaveBeenCalledTimes(2);
    expect(await paths()).toEqual([]);
  });

  it.each([401, 403, 429, 500, 502, 503])("keeps the entry and stops on a %i, which may pass later", async (status) => {
    net.send.mockRejectedValueOnce(new ApiError(status, "later")).mockResolvedValue({});
    await enqueue("/weigh-ins/a", "/weigh-ins/b");
    expect(await flushQueue()).toBe(0);
    expect(net.send).toHaveBeenCalledTimes(1);
    expect(await paths()).toEqual(["/weigh-ins/a", "/weigh-ins/b"]);

    // The next flush (back online, signed in again) sends both.
    expect(await flushQueue()).toBe(2);
    expect(await paths()).toEqual([]);
  });

  it("stops at a network failure and keeps everything", async () => {
    net.send.mockResolvedValueOnce({}).mockRejectedValue(new NetworkError());
    await enqueue("/weigh-ins/a", "/weigh-ins/b", "/weigh-ins/c");
    expect(await flushQueue()).toBe(1);
    expect(await paths()).toEqual(["/weigh-ins/b", "/weigh-ins/c"]);
  });

  it("keeps the entry on an unexpected error", async () => {
    net.send.mockRejectedValue(new TypeError("boom"));
    await enqueue("/weigh-ins/a");
    expect(await flushQueue()).toBe(0);
    expect(await paths()).toEqual(["/weigh-ins/a"]);
  });
});

describe("a flush and sign-out", () => {
  /**
   * The first request hangs until `release`, and answers then whether or not
   * it was aborted: a request that comes back late on a bad connection.
   */
  function stallFirst() {
    let release!: () => void;
    const signals: AbortSignal[] = [];
    net.send.mockImplementation(async (_path: string, opts: { signal?: AbortSignal }) => {
      signals.push(opts.signal!);
      if (signals.length === 1) await new Promise<void>((r) => (release = r));
      return {};
    });
    return { release: () => release(), signals };
  }

  it("a flush a write starts stops at the sync halt, so the rest isn't sent with the next session", async () => {
    await enqueue("/weigh-ins/a", "/journal/2026-11-30", "/body/2026-11-30");
    const net = stallFirst();
    // A write to a queued path flushes first, with no signal of its own.
    const write = sendOrQueue("/weigh-ins/a", "PUT", { kg: 81 });
    await vi.waitFor(() => expect(net.signals).toHaveLength(1));
    // Signed out while that request hangs; the next person signs in.
    halt.abort();
    expect(net.signals[0].aborted).toBe(true);
    halt = new AbortController();
    net.release();
    // Nor is the write itself sent or queued once its session is over.
    await expect(write).rejects.toThrow("Signed out");
    // Only the request already out was made: the rest wait, parked.
    expect(net.signals).toHaveLength(1);
    expect(await paths()).toEqual(["/journal/2026-11-30", "/body/2026-11-30"]);
  });

  it("a caller that joins a running flush has its abort honoured", async () => {
    // As if nothing were bound: the flush follows only the signals it's given.
    bindSyncHalt(() => undefined as unknown as AbortSignal);
    await enqueue("/weigh-ins/a", "/weigh-ins/b");
    const net = stallFirst();
    const first = flushQueue();
    await vi.waitFor(() => expect(net.signals).toHaveLength(1));
    const stop = new AbortController();
    const joined = flushQueue(stop.signal);
    stop.abort();
    expect(net.signals[0].aborted).toBe(true);
    net.release();
    expect(await joined).toBe(1);
    expect(await first).toBe(1);
    expect(net.signals).toHaveLength(1);
    expect(await paths()).toEqual(["/weigh-ins/b"]);
  });

  it("a flush after the next sign-in waits out the halted one, then sends", async () => {
    await enqueue("/weigh-ins/a", "/weigh-ins/b");
    const net = stallFirst();
    const halted = flushQueue();
    await vi.waitFor(() => expect(net.signals).toHaveLength(1));
    halt.abort();
    halt = new AbortController();
    const next = flushQueue(halt.signal);
    net.release();
    await halted;
    expect(await next).toBe(1);
    expect(net.signals.at(-1)!.aborted).toBe(false);
    expect(await paths()).toEqual([]);
  });
});
