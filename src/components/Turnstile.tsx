import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { t } from "../lib/i18n";

/**
 * Cloudflare Turnstile: proves a form submission isn't a script, before it
 * reaches an endpoint that sends email (signup, forgot-password,
 * resend-verification) or checks a password/recovery code (login, recover).
 * See api/src/lib/turnstile.ts for why: a free SMTP tier empties its daily quota
 * fast without this.
 *
 * Renders nothing when PUBLIC_TURNSTILE_SITE_KEY is unset, so local
 * development needs no Cloudflare account - the same shape as the API's
 * TURNSTILE_SECRET_KEY, which is unset by default too.
 */

const SITE_KEY = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY as string | undefined;
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      remove: (id: string) => void;
      reset: (id: string) => void;
    };
  }
}

const LOAD_TIMEOUT_MS = 15_000;

/**
 * Shared by every widget on the page. A failure (no connection, or a content
 * blocker stopping challenges.cloudflare.com) clears it, removing the dead
 * script tag, so the next attempt really loads again.
 */
let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = SCRIPT_SRC;
    el.async = true;
    el.defer = true;
    const fail = () => {
      clearTimeout(timer);
      el.remove();
      scriptPromise = null;
      reject(new Error("Turnstile failed to load"));
    };
    const timer = setTimeout(fail, LOAD_TIMEOUT_MS);
    el.onload = () => {
      clearTimeout(timer);
      if (window.turnstile) resolve();
      else fail();
    };
    el.onerror = fail;
    document.head.appendChild(el);
  });
  return scriptPromise;
}

export type TurnstileHandle = {
  /** Resets the widget and resolves with a fresh token once solved - used
   * where one page makes two guarded requests in a row (Signup's immediate
   * auto-login), since a Turnstile token can only be redeemed once. */
  getFreshToken(): Promise<string>;
};

export const Turnstile = forwardRef<TurnstileHandle, { onToken: (token: string | null) => void }>(
  function Turnstile({ onToken }, ref) {
    const elRef = useRef<HTMLDivElement>(null);
    const widgetId = useRef<string | null>(null);
    const pending = useRef<{ resolve: (t: string) => void; reject: (e: Error) => void } | null>(null);
    const [ready, setReady] = useState(false);
    // The script didn't load, or the widget reported an error: the form can't
    // be sent without a token, so say why and offer another go.
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
      if (!SITE_KEY || ready) return;
      let cancelled = false;
      setFailed(false);
      loadScript().then(
        () => {
          if (!cancelled) setReady(true);
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
      return () => {
        cancelled = true;
      };
    }, [attempt, ready]);

    // Coming back online is the most common fix; don't make the person find the button.
    useEffect(() => {
      if (!failed) return;
      const again = () => retry();
      window.addEventListener("online", again);
      return () => window.removeEventListener("online", again);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [failed]);

    const retry = () => {
      setFailed(false);
      if (ready && window.turnstile && widgetId.current) window.turnstile.reset(widgetId.current);
      else setAttempt((n) => n + 1);
    };

    useEffect(() => {
      if (!ready || !SITE_KEY || !elRef.current || !window.turnstile) return;
      const turnstile = window.turnstile;
      const id = turnstile.render(elRef.current, {
        sitekey: SITE_KEY,
        callback: (token: string) => {
          setFailed(false);
          onToken(token);
          pending.current?.resolve(token);
          pending.current = null;
        },
        "expired-callback": () => onToken(null),
        "error-callback": () => {
          onToken(null);
          setFailed(true);
          pending.current?.reject(new Error("Turnstile error"));
          pending.current = null;
          // Handled: returning true stops Turnstile logging it as uncaught.
          return true;
        },
        // An interactive challenge left unanswered: start a new one.
        "timeout-callback": () => {
          onToken(null);
          if (widgetId.current) window.turnstile?.reset(widgetId.current);
        },
      });
      widgetId.current = id;
      return () => turnstile.remove(id);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready]);

    useImperativeHandle(ref, () => ({
      getFreshToken: (): Promise<string> =>
        new Promise((resolve, reject) => {
          const turnstile = window.turnstile;
          if (!turnstile || !widgetId.current) {
            reject(new Error("Turnstile not ready"));
            return;
          }
          pending.current = { resolve, reject };
          turnstile.reset(widgetId.current);
          setTimeout(() => {
            if (pending.current?.resolve === resolve) {
              pending.current = null;
              reject(new Error("Turnstile timed out"));
            }
          }, 10_000);
        }),
    }));

    if (!SITE_KEY) return null;
    return (
      <div>
        <div ref={elRef} className="flex justify-center" />
        {failed && (
          <div role="alert" className="mt-2 text-center text-sm text-muted">
            <p>{t("auth.turnstile.failed")}</p>
            <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={retry}>
              {t("ui.tryAgain")}
            </button>
          </div>
        )}
      </div>
    );
  },
);
