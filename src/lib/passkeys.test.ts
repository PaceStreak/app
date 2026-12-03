import { afterEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./api", () => ({
  api: net.api,
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string, public data?: unknown) {
      super(message);
    }
  },
}));

import { ApiError } from "./api";
import { creationOptions, fromB64url, requestOptions, signInWithPasskey, toB64url } from "./passkeys";

describe("base64url", () => {
  it("round-trips every byte value", () => {
    const bytes = new Uint8Array(256).map((_, i) => i);
    expect(new Uint8Array(fromB64url(toB64url(bytes)))).toEqual(bytes);
  });

  it("uses the URL-safe alphabet with no padding", () => {
    const encoded = toB64url(new Uint8Array([0xfb, 0xff, 0xfe, 0x01]));
    expect(encoded).toBe("-__-AQ");
    expect(encoded).not.toMatch(/[+/=]/);
  });
});

describe("options", () => {
  it("decodes the challenge, user id and excluded credentials", () => {
    const o = creationOptions({
      challenge: "AQID",
      rp: { id: "app.pacestreak.com", name: "PaceStreak" },
      user: { id: "BAUG", name: "a@b.c", displayName: "a@b.c" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      excludeCredentials: [{ id: "BwgJ", type: "public-key", transports: ["internal"] }],
    });
    expect(new Uint8Array(o.challenge as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect(new Uint8Array(o.user.id as ArrayBuffer)).toEqual(new Uint8Array([4, 5, 6]));
    expect(new Uint8Array(o.excludeCredentials![0].id as ArrayBuffer)).toEqual(new Uint8Array([7, 8, 9]));
  });

  it("leaves a usernameless request without an allow-list", () => {
    const o = requestOptions({ challenge: "AQID", rpId: "app.pacestreak.com", userVerification: "required" });
    expect(o.allowCredentials).toBeUndefined();
    expect(o.userVerification).toBe("required");
  });
});

describe("signInWithPasskey", () => {
  const DIDNT_WORK = "That passkey didn't work. Try again or use your password.";
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const cred = {
    id: "Y3JlZA",
    rawId: bytes,
    type: "public-key",
    response: { clientDataJSON: bytes, authenticatorData: bytes, signature: bytes, userHandle: null },
  };

  async function refusedWith(data: unknown) {
    const signal = vi.fn(async () => undefined);
    vi.stubGlobal("PublicKeyCredential", { signalUnknownCredential: signal });
    vi.stubGlobal("navigator", { credentials: { get: async () => cred } });
    net.api.mockReset();
    net.api.mockResolvedValueOnce({ challenge_id: "c", options: { challenge: "AQID", rpId: "app.pacestreak.com" } });
    net.api.mockRejectedValueOnce(new ApiError(401, DIDNT_WORK, data));
    await expect(signInWithPasskey()).rejects.toThrow(DIDNT_WORK);
    return signal;
  }

  afterEach(() => vi.unstubAllGlobals());

  it("tells the browser to forget a passkey the server does not know", async () => {
    const signal = await refusedWith({ detail: DIDNT_WORK, code: "unknown_credential" });
    expect(signal).toHaveBeenCalledWith({ rpId: "app.pacestreak.com", credentialId: "Y3JlZA" });
  });

  it("keeps a passkey refused for any other reason (an inactive account, a failed check)", async () => {
    expect(await refusedWith({ detail: DIDNT_WORK })).not.toHaveBeenCalled();
    expect(await refusedWith(null)).not.toHaveBeenCalled();
  });
});
