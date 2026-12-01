/**
 * Signing out: it always finishes, a dead connection can't hold it up, and
 * the device lets go of the person (push, badge, shared files) while the
 * session can still tell the server.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const m = vi.hoisted(() => ({
  api: vi.fn(),
  wipe: vi.fn(),
  forgetDevice: vi.fn(),
}));

vi.mock("./api", () => ({
  api: (path: string, opts: { signal?: AbortSignal }) => {
    calls.push(path);
    return m.api(path, opts);
  },
  clearSession: () => calls.push("clearSession"),
}));
vi.mock("./db", () => ({
  kvGet: async () => ({ user: { id: "alice" } }),
  wipe: (id?: string) => {
    calls.push(`wipe:${id}`);
    return m.wipe(id);
  },
}));
vi.mock("./pwa", () => ({
  forgetDevice: (o: { withSession: boolean }) => {
    calls.push(`forget:${o.withSession}`);
    return m.forgetDevice(o);
  },
}));
vi.mock("./queries", () => ({ queryClient: { clear: () => calls.push("queries") } }));
vi.mock("./sync", () => ({ finalPush: async () => void calls.push("finalPush") }));

import { endSession } from "./signout";

/** A request on a dead connection: it ends only when aborted. */
const hang = (_: string, opts: { signal?: AbortSignal }) =>
  new Promise((_r, reject) => opts.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));

beforeEach(() => {
  calls.length = 0;
  m.api.mockReset().mockResolvedValue(null);
  m.wipe.mockReset().mockResolvedValue(undefined);
  m.forgetDevice.mockReset().mockResolvedValue(undefined);
});

describe("endSession", () => {
  it("lets go of the device before the session ends, then clears it", async () => {
    await endSession();
    expect(calls).toEqual(["finalPush", "forget:true", "/auth/logout", "clearSession", "wipe:alice", "queries"]);
  });

  it("finishes when storage fails, so the app doesn't stay signed in on screen", async () => {
    m.wipe.mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    await expect(endSession()).resolves.toBeUndefined();
    expect(calls).toContain("clearSession");
    expect(calls.at(-1)).toBe("queries");
  });

  it("gives a logout on a dead connection a limit", async () => {
    m.api.mockImplementation(hang);
    const started = Date.now();
    await endSession(true, 50);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(calls).toContain("/auth/logout-all");
    expect(calls).toContain("clearSession");
  });
});
