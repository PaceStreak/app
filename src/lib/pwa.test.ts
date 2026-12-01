/**
 * Letting go of a device at sign-out, or when someone else signs in on it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => {
  const sub = { endpoint: "https://push.example/alice", unsubscribe: vi.fn(async () => true) };
  const reg = { pushManager: { getSubscription: vi.fn(async () => sub as unknown) } };
  const nav = {
    userAgent: "test",
    serviceWorker: { getRegistration: async () => reg },
    setAppBadge: vi.fn(async () => undefined),
    clearAppBadge: vi.fn(async () => undefined),
  };
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  Object.assign(globalThis, { window: Object.assign(new EventTarget(), { PushManager: {}, Notification: {} }) });
  const caches = { delete: vi.fn(async () => true) };
  Object.assign(globalThis, { caches });
  return { sub, reg, nav, caches, api: vi.fn() };
});

vi.mock("./api", () => ({ api: env.api }));
vi.mock("../components/toast", () => ({ toast: () => undefined }));

import { forgetDevice } from "./pwa";

beforeEach(() => {
  env.api.mockReset().mockResolvedValue({ ok: true });
  env.sub.unsubscribe.mockClear();
  env.caches.delete.mockClear();
  env.nav.clearAppBadge.mockClear();
});

describe("forgetDevice", () => {
  it("at sign-out, drops the push subscription on the server and in the browser, the badge and any shared file", async () => {
    await forgetDevice({ withSession: true });
    expect(env.api).toHaveBeenCalledWith("/notifications/push/unsubscribe", expect.objectContaining({ body: { endpoint: env.sub.endpoint } }));
    expect(env.sub.unsubscribe).toHaveBeenCalled();
    expect(env.nav.clearAppBadge).toHaveBeenCalled();
    expect(env.caches.delete).toHaveBeenCalledWith("pacestreak-share");
  });

  it("when someone else signs in, only the browser's subscription goes, and what they just shared stays", async () => {
    await forgetDevice({ withSession: false });
    expect(env.api).not.toHaveBeenCalled();
    expect(env.sub.unsubscribe).toHaveBeenCalled();
    expect(env.caches.delete).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    env.sub.unsubscribe.mockRejectedValueOnce(new Error("push service down"));
    env.caches.delete.mockRejectedValueOnce(new Error("no caches"));
    await expect(forgetDevice({ withSession: true })).resolves.toBeUndefined();
  });
});
