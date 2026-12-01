import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  Object.assign(globalThis, { window: new EventTarget() });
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
