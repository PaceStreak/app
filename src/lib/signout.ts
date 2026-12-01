/**
 * Signing out, in order. Kept out of session.tsx so it can be tested without
 * rendering anything.
 */

import { api, clearSession } from "./api";
import { kvGet, wipe } from "./db";
import { forgetDevice } from "./pwa";
import { queryClient } from "./queries";
import { finalPush } from "./sync";
import type { Me } from "./types";

/** An AbortSignal that fires after `ms`, where the browser has them. */
function within(ms: number): AbortSignal | undefined {
  return typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;
}

/**
 * Send what's still queued, let go of this device, end the session on the
 * server, and clear the device for the next person. Each network step gets
 * `ms` at most: a dead connection must not hold sign-out hostage. Never
 * rejects: the session is over locally whatever the server or the storage
 * says, and the caller shows the signed-out app.
 */
export async function endSession(everywhere = false, ms = 5000): Promise<void> {
  // Last chance to send anything still queued while the session is valid,
  // and no sync may run past this point: one finishing after the wipe
  // below would write this person's data into the next person's store.
  await finalPush(ms);
  // Before logout: dropping the push subscription on the server needs the session.
  await forgetDevice({ withSession: true, signal: within(ms) });
  try {
    const signal = within(ms);
    if (everywhere) await api("/auth/logout-all", { method: "POST", signal });
    else await api("/auth/logout", { method: "POST", csrf: true, auth: false, signal });
  } catch {
    /* sign out locally regardless */
  }
  clearSession();
  try {
    // Unsent writes are parked under this person, never thrown away.
    await wipe((await kvGet<Me>("me"))?.user.id);
  } catch {
    // Storage full or unavailable: their data stays as it is, still marked
    // as theirs, and the next sign-in by someone else clears it (or fails)
    // rather than inheriting it.
  }
  queryClient.clear();
}
