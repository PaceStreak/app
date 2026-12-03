/**
 * Sync on a device whose IndexedDB won't open (storage disabled, an old
 * private mode, iOS losing its connection to the database server). The app
 * runs signed in without it; sign-out's last push must still finish, or
 * sign-out stops before logout and the person stays signed in.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ api: vi.fn() }));

vi.hoisted(() => {
  Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { localStorage: undefined }),
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
  });
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
});

vi.mock("./api", () => {
  class ApiError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  }
  class NetworkError extends Error {}
  return { ApiError, NetworkError, isAuthenticated: () => true, api: net.api };
});

vi.mock("./db", () => ({
  db: () => Promise.reject(new DOMException("Connection to Indexed Database server lost", "UnknownError")),
  kvGet: async () => undefined,
  kvSet: async () => undefined,
  notifyWorkoutsChanged: () => undefined,
}));

vi.mock("./requests", () => ({ bindSyncHalt: () => undefined, flushQueue: async () => 0 }));

import { finalPush, push, resumeSync, settlePush } from "./sync";

afterEach(async () => {
  await settlePush();
  resumeSync();
});

describe("without IndexedDB", () => {
  it("a push settles instead of rejecting", async () => {
    await expect(push()).resolves.toBeUndefined();
  });

  it("sign-out's last push finishes, so sign-out goes on to log out", async () => {
    await expect(finalPush(50)).resolves.toBeUndefined();
  });
});
