import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError, NetworkError, api, hasSession, refresh, setTokens } from "./api";
import { claimDevice, kvGet, kvSet, unpark } from "./db";
import { forgetDevice } from "./pwa";
import { queryClient, warmOfflineCache } from "./queries";
import { endSession } from "./signout";
import { retryUntil, schedulePush, startSync } from "./sync";
import type { Me } from "./types";

type Status = "loading" | "anon" | "ready";

interface SessionValue {
  status: Status;
  me: Me | null;
  /** True when we are running on cached data because the API is unreachable. */
  offline: boolean;
  reloadMe(): Promise<Me | null>;
  signIn(tokens: { access_token: string; expires_in: number; csrf_token?: string | null }): Promise<Me | null>;
  signOut(everywhere?: boolean): Promise<void>;
  setMe: (me: Me) => void;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMeState] = useState<Me | null>(null);
  const [offline, setOffline] = useState(false);

  const setMe = useCallback((value: Me) => {
    setMeState(value);
    void kvSet("me", value);
  }, []);

  const loadMe = useCallback(async (): Promise<Me | null> => {
    const fresh = await api<Me>("/me");
    // Another person signed in on this device: their data must not mingle.
    // The previous person's unsent writes are parked, not deleted, and
    // their notifications stop arriving here.
    if (await claimDevice(fresh.user.id)) {
      queryClient.clear();
      void forgetDevice({ withSession: false });
    }
    // Anything this person left unsent when they last signed out comes back.
    try {
      if ((await unpark(fresh.user.id)) > 0) schedulePush(0);
    } catch {
      /* storage unavailable; nothing to restore */
    }
    setMe(fresh);
    setOffline(false);
    void warmOfflineCache();
    return fresh;
  }, [setMe]);

  useEffect(() => {
    let cancelled = false;
    let stopRetry = () => {};
    // The API can't be reached, or answered with a server error: run on the
    // last known profile, and keep trying until it answers. The outbox
    // flushes once a refresh succeeds. False when there is nothing cached.
    const runOffline = async () => {
      const cached = await kvGet<Me>("me");
      if (cancelled || !cached) return false;
      setMeState(cached);
      setOffline(true);
      setStatus("ready");
      // Not only on "online": a phone on wifi with no internet, or an API
      // outage, never goes offline and back, and the app stayed on cached
      // data, its saves unsent, until it was reloaded.
      stopRetry = retryUntil(async () => {
        // Signed out meanwhile (here or in another tab): nothing to resume.
        if (!hasSession()) return true;
        if (!(await refresh())) return !hasSession();
        await loadMe();
        startSync();
        return true;
      });
      return true;
    };
    const unreachable = (err: unknown) => err instanceof NetworkError || (err instanceof ApiError && (err.status >= 500 || err.status === 429));
    (async () => {
      if (!hasSession()) {
        setStatus("anon");
        return;
      }
      try {
        const ok = await refresh();
        if (!ok) {
          // A refusal (401/403) ends the session; anything else that failed
          // (a 5xx, the daily request cap) leaves it, and the person with it.
          if (hasSession() && (await runOffline())) return;
          if (!cancelled) setStatus("anon");
          return;
        }
        await loadMe();
        if (!cancelled) setStatus("ready");
        startSync();
      } catch (err) {
        if (unreachable(err) && (await runOffline())) return;
        if (!cancelled) setStatus("anon");
      }
    })();
    const onSignedOut = () => {
      stopRetry();
      setMeState(null);
      setOffline(false);
      setStatus("anon");
    };
    window.addEventListener("ps:signed-out", onSignedOut);
    return () => {
      cancelled = true;
      stopRetry();
      window.removeEventListener("ps:signed-out", onSignedOut);
    };
  }, [loadMe]);

  const signIn = useCallback<SessionValue["signIn"]>(
    async (tokens) => {
      setTokens(tokens);
      const value = await loadMe();
      setStatus("ready");
      startSync();
      return value;
    },
    [loadMe],
  );

  const signOut = useCallback(async (everywhere = false) => {
    await endSession(everywhere);
    setMeState(null);
    setOffline(false);
    setStatus("anon");
  }, []);

  const reloadMe = useCallback(async () => {
    try {
      return await loadMe();
    } catch {
      return null;
    }
  }, [loadMe]);

  const value = useMemo(
    () => ({ status, me, offline, reloadMe, signIn, signOut, setMe }),
    [status, me, offline, reloadMe, signIn, signOut, setMe],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const value = useContext(Ctx);
  if (!value) throw new Error("useSession outside SessionProvider");
  return value;
}

/**
 * Where `?next=` may send someone after sign-in: a path on this app, else
 * "/". Starting with "/" is not enough: browsers read "/\\host" (and "/\t/host")
 * as "//host", another site.
 */
export function safeNext(next: string | null | undefined): string {
  if (!next?.startsWith("/")) return "/";
  try {
    const base = "https://app.invalid";
    return new URL(next, base).origin === base ? next : "/";
  } catch {
    return "/";
  }
}

/** The signed-in person. Only call inside the authenticated shell. */
export function useMe(): Me {
  const { me } = useSession();
  if (!me) throw new Error("useMe without a session");
  return me;
}
