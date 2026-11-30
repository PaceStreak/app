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
import { flushQueue, queued, sendOrQueue } from "./requests";

async function enqueue(...paths: string[]) {
  const d = await db();
  for (const [i, path] of paths.entries()) {
    await d.put("requests", { path, method: "PUT", body: { kg: 80 }, queued_at: `2026-11-30T07:00:0${i}.000Z` });
  }
}

const paths = async () => (await queued()).map((r) => r.path);

beforeEach(async () => {
  net.send.mockReset();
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
