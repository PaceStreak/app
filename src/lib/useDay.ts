import { useEffect, useState } from "react";
import { localToday } from "./dates";
import { queryClient } from "./queries";

/**
 * Calls `onChange` once whenever `getDay()` moves on. Pure, so the rollover is testable without rendering.
 */
export function dayWatcher(getDay: () => string, onChange: (day: string) => void) {
  let last = getDay();
  return {
    check() {
      const day = getDay();
      if (day !== last) {
        last = day;
        onChange(day);
      }
    },
  };
}

/**
 * Today's date in `tz`, re-rendering the screen when it changes: a screen left open across midnight (or a phone
 * woken the next morning, whose timers were frozen) otherwise kept showing yesterday's ring and filing ticks there
 * until something else redrew it. On a new day the server's numbers are refetched too, since they carry `today`.
 */
export function useDayRollover(tz?: string): string {
  const [day, setDay] = useState(() => localToday(tz));
  useEffect(() => {
    const watcher = dayWatcher(
      () => localToday(tz),
      (next) => {
        setDay(next);
        void queryClient.invalidateQueries();
      },
    );
    const onVisible = () => {
      if (document.visibilityState === "visible") watcher.check();
    };
    const timer = setInterval(watcher.check, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", watcher.check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", watcher.check);
    };
  }, [tz]);
  return day;
}
