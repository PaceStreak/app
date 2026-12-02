/**
 * The session's lifecycle across tabs. Two tabs are two copies of this module
 * sharing one localStorage, one cookie jar and one Web Locks manager, as two
 * real tabs do. The fake server below rotates refresh tokens the way the API
 * does (api/src/modules/auth/service.ts `refresh`): a token rotated away less
 * than 30 s ago rotates from the session's live tip, and any later reuse
 * revokes the whole session.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  const target = new EventTarget();
  Object.assign(globalThis, { window: Object.assign(target, { localStorage }) });
  // A minimal Web Locks manager: callers of one name run one after another.
  const tails = new Map<string, Promise<unknown>>();
  const locks = {
    request: (name: string, fn: () => Promise<unknown>) => {
      const run = (tails.get(name) ?? Promise.resolve()).then(() => fn());
      tails.set(
        name,
        run.catch(() => undefined),
      );
      return run;
    },
  };
  const nav = { onLine: true, locks: locks as unknown };
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  return { store, target, nav, locks };
});

type Api = typeof import("./api");

/** A fresh copy of the module: one more tab. */
async function openTab(): Promise<Api> {
  vi.resetModules();
  return import("./api");
}

/** The API's refresh rotation, and the browser's cookie jar. */
function fakeServer() {
  const s = {
    now: 0,
    n: 0,
    revoked: false,
    tip: "R0",
    tokens: new Map<string, { replacedBy: string | null; usedAt: number | null }>([["R0", { replacedBy: null, usedAt: null }]]),
    jar: { refresh: "R0", csrf: "X0" },
    /** Response latency for each next refresh, in ms. */
    delays: [] as number[],
    calls: 0,
  };
  const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const fetch = vi.fn(async (_url: string, init: { headers: Record<string, string> }) => {
    s.calls++;
    const delay = s.delays.shift() ?? 0;
    const sent = { ...s.jar };
    if (init.headers["X-CSRF-Token"] !== sent.csrf) {
      await later(delay);
      return new Response(JSON.stringify({ detail: "Invalid CSRF token" }), { status: 403 });
    }
    const row = s.tokens.get(sent.refresh);
    if (!row || s.revoked) {
      await later(delay);
      return new Response("{}", { status: 401 });
    }
    let from = sent.refresh;
    if (row.replacedBy !== null) {
      if (row.usedAt === null || s.now - row.usedAt > 30) {
        s.revoked = true;
        await later(delay);
        return new Response("{}", { status: 401 });
      }
      from = s.tip;
    }
    const next = `R${++s.n}`;
    const csrf = `X${s.n}`;
    s.tokens.set(from, { replacedBy: next, usedAt: s.now });
    s.tokens.set(next, { replacedBy: null, usedAt: null });
    s.tip = next;
    await later(delay);
    // Set-Cookie applies when the response arrives.
    s.jar = { refresh: next, csrf };
    return new Response(JSON.stringify({ access_token: `A${s.n}`, expires_in: 900, csrf_token: csrf }), { status: 200 });
  });
  return { s, fetch };
}

const tabs: Api[] = [];
async function tab() {
  const t = await openTab();
  tabs.push(t);
  return t;
}

beforeEach(() => {
  env.store.clear();
  env.store.set("ps.csrf", "X0");
  env.nav.locks = env.locks;
});

afterEach(() => {
  for (const t of tabs.splice(0)) t.clearSession();
  vi.unstubAllGlobals();
});

describe("two tabs refreshing at once", () => {
  it("take turns, so the cookie jar never ends up holding a retired token", async () => {
    const { s, fetch } = fakeServer();
    vi.stubGlobal("fetch", fetch);
    const a = await tab();
    const b = await tab();
    // Tab A's response is the slower one, so with both in flight it lands
    // last and its (already retired) token wins the jar.
    s.delays = [20, 0];
    expect(await Promise.all([a.refresh(), b.refresh()])).toEqual([true, true]);

    // Fifteen minutes on, the next rotation must still work.
    s.now += 900;
    env.store.set("ps.csrf", s.jar.csrf);
    expect(await a.refresh()).toBe(true);
    expect(s.revoked).toBe(false);
  });

  it("a request that crossed another tab's rotation retries with the new CSRF token instead of signing out", async () => {
    const { s, fetch } = fakeServer();
    vi.stubGlobal("fetch", fetch);
    const a = await tab();
    // No Web Locks (or a storage write not yet visible to this tab): the
    // other tab rotates while this request is on its way.
    env.nav.locks = undefined;
    fetch.mockImplementationOnce(async () => {
      s.jar = { refresh: "R0", csrf: "X9" };
      env.store.set("ps.csrf", "X9");
      return new Response("{}", { status: 403 });
    });
    const signedOut = vi.fn();
    env.target.addEventListener("ps:signed-out", signedOut);
    expect(await a.refresh()).toBe(true);
    expect(signedOut).not.toHaveBeenCalled();
    expect(a.hasSession()).toBe(true);
    env.target.removeEventListener("ps:signed-out", signedOut);
  });
});

describe("a refresh still in flight at sign-out", () => {
  it("does not bring the session back when it lands", async () => {
    let release!: () => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            release = () => resolve(new Response(JSON.stringify({ access_token: "A1", expires_in: 900, csrf_token: "X1" }), { status: 200 }));
          }),
      ),
    );
    const a = await tab();
    const pending = a.refresh();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    a.clearSession();
    release();
    expect(await pending).toBe(false);
    expect(a.isAuthenticated()).toBe(false);
    expect(a.hasSession()).toBe(false);
  });

  it("does not sign out the person who signed in since with a late 401", async () => {
    let release!: () => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (release = () => resolve(new Response("{}", { status: 401 }))))),
    );
    const a = await tab();
    const pending = a.refresh();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    a.clearSession();
    a.setTokens({ access_token: "B", expires_in: 900, csrf_token: "Y" });
    release();
    expect(await pending).toBe(false);
    expect(a.isAuthenticated()).toBe(true);
    expect(env.store.get("ps.csrf")).toBe("Y");
  });
});

describe("signing out in another tab", () => {
  it("signs this tab out too", async () => {
    const a = await tab();
    a.setTokens({ access_token: "A", expires_in: 900, csrf_token: "X0" });
    const signedOut = vi.fn();
    env.target.addEventListener("ps:signed-out", signedOut);
    // The other tab's clearSession: the storage event reaches this one.
    env.store.delete("ps.csrf");
    env.target.dispatchEvent(Object.assign(new Event("storage"), { key: "ps.csrf", newValue: null }));
    expect(a.isAuthenticated()).toBe(false);
    expect(signedOut).toHaveBeenCalled();
    // A refresh elsewhere (a new value) is not a sign-out.
    signedOut.mockClear();
    a.setTokens({ access_token: "A", expires_in: 900, csrf_token: "X1" });
    env.target.dispatchEvent(Object.assign(new Event("storage"), { key: "ps.csrf", newValue: "X2" }));
    expect(a.isAuthenticated()).toBe(true);
    expect(signedOut).not.toHaveBeenCalled();
    env.target.removeEventListener("ps:signed-out", signedOut);
  });
});

describe("offline", () => {
  it("a NetworkError is named, so the crash reporter can skip it", async () => {
    const a = await tab();
    expect(new a.NetworkError().name).toBe("NetworkError");
  });
});

describe("a body that didn't arrive whole", () => {
  for (const [what, body] of [
    ["left empty", ""],
    ["cut short", '{"user":{"id":"u1","ema'],
  ] as const) {
    it(`a 200 with a body ${what} is a server failure, not null data`, async () => {
      const a = await tab();
      a.setTokens({ access_token: "A", expires_in: 900, csrf_token: "X1" });
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200, headers: { "content-type": "application/json" } })));
      const err = await a.api("/me").catch((e: unknown) => e);
      expect(err).toBeInstanceOf(a.ApiError);
      expect((err as InstanceType<Api["ApiError"]>).status).toBe(502);
    });
  }

  it("a 204, and a JSON null, are still fine", async () => {
    const a = await tab();
    a.setTokens({ access_token: "A", expires_in: 900, csrf_token: "X1" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect(await a.api("/x", { method: "DELETE" })).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("null", { status: 200 })));
    expect(await a.api("/blocks/active")).toBeNull();
  });
});
