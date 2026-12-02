/**
 * The only way this app talks to api.pacestreak.com.
 *
 * Auth model (see api/src/modules/auth/routes.ts and service.ts):
 * - The access token lives in memory only. It is never written to storage,
 *   so an XSS bug cannot lift a long-lived credential from localStorage.
 * - The refresh token is an httpOnly cookie on the API's /v1/auth path; this
 *   code never sees it.
 * - The CSRF token is returned in the login/refresh body (the cookie copy is
 *   unreadable from this origin) and is kept in localStorage so a reload can
 *   refresh. It is useless without the cookie, which is the point of it.
 */

import { t } from "./i18n";

export const API_BASE =
  import.meta.env.PUBLIC_API_BASE_URL ??
  (import.meta.env.PROD ? "https://api.pacestreak.com" : "http://localhost:8787");

const CSRF_KEY = "ps.csrf";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: unknown,
  ) {
    super(message);
  }
}

/** The request never reached the server: offline, DNS, CORS, timeout. */
export class NetworkError extends Error {
  constructor() {
    super(t("errors.offline"));
    // Named, so the crash reporter (errors.ts) can tell an offline failure
    // from a real one; a subclass is otherwise just "Error".
    this.name = "NetworkError";
  }
}

type Tokens = { access_token: string; expires_in: number; csrf_token?: string | null };

let accessToken: string | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let refreshing: Promise<boolean> | null = null;
/**
 * Bumped whenever the session is replaced or ended. A refresh that started
 * under an older one must not touch the current one: a rotation landing
 * after sign-out would put the CSRF token back (and with it, on the next
 * reload, the person who just signed out), and a late 401 would sign out
 * whoever signed in since.
 */
let generation = 0;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasSession(): boolean {
  return Boolean(storage()?.getItem(CSRF_KEY));
}

/** A new session from sign-in, a password change or a new second factor. */
export function setTokens(tokens: Tokens) {
  generation++;
  apply(tokens);
}

function apply(tokens: Tokens) {
  accessToken = tokens.access_token;
  if (tokens.csrf_token) storage()?.setItem(CSRF_KEY, tokens.csrf_token);
  clearTimeout(refreshTimer);
  // Refresh a minute early so a request never races an expiring token.
  // Offline, it fails; the next request's 401 refreshes instead.
  const ms = Math.max(30, tokens.expires_in - 60) * 1000;
  refreshTimer = setTimeout(() => void refresh().catch(() => undefined), ms);
}

export function clearSession() {
  generation++;
  accessToken = null;
  clearTimeout(refreshTimer);
  storage()?.removeItem(CSRF_KEY);
}

export function isAuthenticated() {
  return accessToken !== null;
}

/**
 * One refresh at a time across every tab of this app. They share the cookie
 * jar, so two rotations in flight at once can leave the jar holding the
 * token the other one retired (whichever response lands last wins), and the
 * API treats that token's next use as theft and revokes the session. Each
 * rotation also replaces the CSRF token, which must be read only after the
 * previous rotation has stored it. Browsers without Web Locks run it as is.
 */
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks?.request) return fn();
  return locks.request("ps.auth.refresh", fn) as Promise<T>;
}

/** Rotate the refresh cookie for a new access token. Concurrent callers share
 * one request - two parallel rotations would trip the API's reuse detection
 * and burn the whole session. */
export function refresh(): Promise<boolean> {
  if (refreshing) return refreshing;
  if (!hasSession()) return Promise.resolve(false);
  const gen = generation;
  refreshing = exclusive(async () => {
    try {
      for (let attempt = 0; ; attempt++) {
        // Read under the lock: another tab may have just rotated it.
        const csrf = storage()?.getItem(CSRF_KEY);
        if (!csrf || gen !== generation) return false;
        const res = await fetch(`${API_BASE}/v1/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers: { "X-CSRF-Token": csrf },
        });
        // Signed out, or in as someone else, while this was in flight.
        if (gen !== generation) return false;
        if (!res.ok) {
          // A 403 is the CSRF check. If another tab rotated the token while
          // this request was on its way, try once more with the new one.
          if (res.status === 403 && attempt === 0 && storage()?.getItem(CSRF_KEY) !== csrf) continue;
          if (res.status === 401 || res.status === 403) {
            clearSession();
            window.dispatchEvent(new Event("ps:signed-out"));
          }
          return false;
        }
        const tokens = (await res.json()) as Tokens;
        if (gen !== generation) return false;
        apply(tokens);
        return true;
      }
    } catch {
      throw new NetworkError();
    }
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

// Another tab signed out, or found the session over: the cookie is shared,
// so this tab's session is gone too. Say so now, instead of failing every
// request until a reload, and stop this tab syncing into the next person's
// store (lib/sync.ts listens for the event).
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if ((e.key !== CSRF_KEY && e.key !== null) || hasSession()) return;
    clearSession();
    window.dispatchEvent(new Event("ps:signed-out"));
  });
}

function message(status: number, data: unknown): string {
  const detail = (data as { detail?: unknown })?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length) {
    // Validation errors keep the FastAPI shape, [{loc, msg}]. Show the first, readably.
    const first = detail[0] as { loc?: string[]; msg?: string };
    const field = first.loc?.filter((p) => p !== "body").join(" ");
    const msg = (first.msg ?? "is invalid").replace(/^Value error, /, "");
    return field ? `${field}: ${msg}` : msg;
  }
  if (status === 429) return t("errors.tooMany");
  if (status >= 500) return t("errors.server");
  return t("errors.generic");
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  form?: FormData;
  /** Raw bytes, sent with the blob's own type (a photo upload). */
  blob?: Blob;
  auth?: boolean;
  csrf?: boolean;
  raw?: boolean;
  signal?: AbortSignal;
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = opts.body || opts.form || opts.blob ? "POST" : "GET", auth = true } = opts;
  const send = async () => {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.blob) headers["Content-Type"] = opts.blob.type;
    if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (opts.csrf) {
      const csrf = storage()?.getItem(CSRF_KEY);
      if (csrf) headers["X-CSRF-Token"] = csrf;
    }
    try {
      return await fetch(`${API_BASE}/v1${path}`, {
        method,
        headers,
        credentials: "include",
        body: opts.blob ?? opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
        signal: opts.signal,
      });
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      throw new NetworkError();
    }
  };

  if (auth && !accessToken && hasSession()) await refresh();
  let res = await send();
  if (res.status === 401 && auth && hasSession()) {
    if (await refresh()) res = await send();
  }
  if (opts.raw) {
    if (!res.ok) throw new ApiError(res.status, message(res.status, await res.json().catch(() => null)));
    return res as T;
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, message(res.status, data), data);
  }
  if (res.status === 204) return null as T;
  // A success whose body didn't arrive whole (cut off by a proxy or a dropped
  // connection, or empty) is a failed answer, not "nothing": read as null it
  // signed the person out on a reload, and was kept as the screen's data.
  // As a 502 it is retried, and the app runs on what the device has meanwhile.
  try {
    return JSON.parse(await res.text()) as T;
  } catch {
    throw new ApiError(502, t("errors.server"));
  }
}

export const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: body ?? {} });
export const put = <T,>(path: string, body?: unknown) => api<T>(path, { method: "PUT", body: body ?? {} });

export function errorText(err: unknown): string {
  if (err instanceof ApiError || err instanceof NetworkError) return err.message;
  return t("errors.unknown");
}
