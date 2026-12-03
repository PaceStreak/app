import { describe, expect, it, vi } from "vitest";

const sw = vi.hoisted(() => new EventTarget());

vi.hoisted(() => {
  Object.assign(globalThis, { window: new EventTarget() });
  Object.defineProperty(globalThis, "navigator", { value: { serviceWorker: sw }, configurable: true });
});

import { queryClient } from "./queries";

describe("the in-memory query cache", () => {
  it("is dropped when the session ends without a sign-out", () => {
    // Expired, revoked elsewhere, or signed out in another tab: whoever signs
    // in next on this page must not see the previous person's screens.
    queryClient.setQueryData(["habits"], [{ name: "No drinking" }]);
    window.dispatchEvent(new Event("ps:signed-out"));
    expect(queryClient.getQueryData(["habits"])).toBeUndefined();
  });
});

describe("a habit reminder's Done, tapped on the notification", () => {
  it("refreshes the habits an open tab shows", () => {
    // The service worker marks the day done on the server and tells open
    // tabs; until they refetch, Today and the app badge still show it open.
    for (const key of [["habits"], ["habit", "h1"], ["stats"]]) queryClient.setQueryData(key, { stale: false });
    sw.dispatchEvent(Object.assign(new Event("message"), { data: { type: "notification-action", action: "done", ok: true } }));
    for (const key of [["habits"], ["habit", "h1"], ["stats"]]) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it("leaves them alone when the action failed", () => {
    queryClient.setQueryData(["habits"], { stale: false });
    sw.dispatchEvent(Object.assign(new Event("message"), { data: { type: "notification-action", action: "done", ok: false } }));
    expect(queryClient.getQueryState(["habits"])?.isInvalidated).toBe(false);
  });
});
