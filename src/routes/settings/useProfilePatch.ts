import { useCallback, useRef, useState } from "react";
import { toast } from "../../components/toast";
import { api, errorText } from "../../lib/api";
import { queryClient } from "../../lib/queries";
import { useSession } from "../../lib/session";
import type { Me, Profile } from "../../lib/types";

/** Save a profile change and update the session copy in place. */
export function useProfilePatch() {
  const { me, setMe } = useSession();
  return useCallback(
    async (patch: Partial<Profile> & { weekly_target?: number }, done?: string) => {
      try {
        const res = await api<{ profile: Profile }>("/me/profile", { method: "PATCH", body: patch });
        if (me) setMe({ ...me, profile: res.profile } as Me);
        if (done) toast.success(done);
        void queryClient.invalidateQueries({ queryKey: ["stats"] });
        return true;
      } catch (err) {
        toast.error(errorText(err));
        return false;
      }
    },
    [me, setMe],
  );
}

/**
 * A day-of-week bitmask setting (planned days, quiet days), toggled a day at a
 * time. Each tap applies to the newest value, shown straight away, and the
 * saves go out one after another: toggling from the saved value instead lost
 * every quick tap but the last, and parallel saves could land out of order.
 */
export function useMaskSetting(saved: number, send: (mask: number) => Promise<boolean>) {
  const [pending, setPending] = useState<number | null>(null);
  const latest = useRef<number | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const toggle = (bit: number) => {
    const next = (latest.current ?? saved) ^ (1 << bit);
    latest.current = next;
    setPending(next);
    waiting.current += 1;
    chain.current = chain.current.then(async () => {
      await send(next);
      waiting.current -= 1;
      // Settled: show what the server holds (the last save, or the last one that worked).
      if (waiting.current === 0) {
        latest.current = null;
        setPending(null);
      }
    });
  };
  return [pending ?? saved, toggle] as const;
}
