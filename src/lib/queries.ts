import { QueryClient, useQuery, type QueryKey } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ApiError, api } from "./api";
import { allWorkouts, getWorkout, kvGet, kvSet, onWorkoutsChanged } from "./db";
import { subscribeSync, type SyncState } from "./sync";
import type { BodyMetric, Exercise, Gear, Gym, Habit, HabitTemplate, Library, Routine, Stats, Workout } from "./types";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      networkMode: "offlineFirst",
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

// Refresh everything derived from workouts once a sync lands.
if (typeof window !== "undefined") {
  window.addEventListener("ps:synced", () => {
    for (const key of ["stats", "progress", "records", "achievements", "xp", "chains", "feed", "exercise-history", "plan-active", "plan", "gear", "review", "record-history", "monthly-goal"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  });
  // The session ended without a sign-out (expired, revoked elsewhere, or
  // signed out in another tab). Whoever signs in next on this page must not
  // be shown the previous person's cached screens; the on-device store is
  // checked separately (db.ts claimDevice).
  window.addEventListener("ps:signed-out", () => queryClient.clear());
  window.addEventListener("ps:body-synced", () => {
    for (const key of ["weigh-ins", "body", "stats", "habits", "habit"]) void queryClient.invalidateQueries({ queryKey: [key] });
  });
  // A habit reminder's Done or Snooze, tapped on the notification: the
  // service worker wrote it to the server, so open tabs (Today, the app
  // badge) refetch rather than show the habit as still open.
  const sw = typeof navigator === "undefined" ? undefined : navigator.serviceWorker;
  sw?.addEventListener("message", (e: MessageEvent) => {
    if (e.data?.type !== "notification-action" || !e.data.ok) return;
    for (const key of ["habits", "habit", "stats"]) void queryClient.invalidateQueries({ queryKey: [key] });
  });
}

/**
 * What logging needs with no signal: the library (disciplines and
 * exercises), routines, gyms, gear, habits and the body measures (a day's
 * measures are saved whole, so a new one carries over the rest of the day
 * from this copy). Fetched once as soon as
 * someone is signed in, into the same on-device cache useCachedQuery reads,
 * so the first time a screen opens offline it isn't empty. Failures are
 * ignored: this is a head start, not a requirement.
 */
const OFFLINE_ESSENTIALS: [string, string][] = [
  ["library", "/library"],
  ["custom-exercises", "/exercises/custom"],
  ["routines", "/routines"],
  ["gyms", "/gyms"],
  ["gear", "/gear"],
  ["habits", "/habits"],
  ["exercise-notes", "/exercise-notes"],
  ["body", "/body-metrics?days=365"],
];

export async function warmOfflineCache() {
  await Promise.all(
    OFFLINE_ESSENTIALS.map(async ([name, path]) => {
      try {
        const data = await api<unknown>(path);
        await kvSet(`q:${JSON.stringify([name])}`, data);
        queryClient.setQueryData([name], data);
      } catch {
        /* offline or failing: the screens fetch on their own later */
      }
    }),
  );
}

/**
 * A query whose last good result is kept on the device, so the screen
 * renders immediately (and offline) and then refreshes in place.
 */
function useCachedQuery<T>(key: QueryKey, path: string, opts: { enabled?: boolean } = {}) {
  const storeKey = `q:${JSON.stringify(key)}`;
  const [seed, setSeed] = useState<T | undefined>(undefined);
  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    let alive = true;
    void kvGet<T>(storeKey).then((v) => {
      if (alive) {
        setSeed(v);
        setSeeded(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [storeKey]);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const data = await api<T>(path);
      void kvSet(storeKey, data);
      return data;
    },
    enabled: seeded && opts.enabled !== false,
    placeholderData: seed as never,
  });
  return { ...query, data: query.data ?? seed, seeded };
}

export function useStats() {
  return useCachedQuery<Stats>(["stats"], "/me/stats");
}

export interface LibraryIndex {
  lib: Library;
  exercises: Exercise[];
  byId: Map<string, Exercise>;
  discipline: (id: string) => Library["disciplines"][number] | undefined;
}

/** The exercise library's query itself, for a screen that can't open without it and must show its failure. */
export function useLibraryQuery() {
  return useCachedQuery<Library>(["library"], "/library");
}

export function useLibrary(): LibraryIndex | null {
  const lib = useCachedQuery<Library>(["library"], "/library").data;
  const custom = useCachedQuery<Exercise[]>(["custom-exercises"], "/exercises/custom").data;
  return useMemo(() => {
    if (!lib) return null;
    const exercises = [...lib.exercises, ...(custom ?? [])];
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const disciplines = new Map(lib.disciplines.map((d) => [d.id, d]));
    return { lib, exercises, byId, discipline: (id: string) => disciplines.get(id) };
  }, [lib, custom]);
}

export function useRestDays() {
  return useCachedQuery<{ day: string; kind: string; note: string | null }[]>(["rest-days"], "/me/rest-days");
}

export function useGear() {
  return useCachedQuery<Gear[]>(["gear"], "/gear");
}

export function useGyms() {
  return useCachedQuery<Gym[]>(["gyms"], "/gyms");
}

/** Pinned notes, keyed by exercise id. */
export function useExerciseNotes() {
  return useCachedQuery<Record<string, string>>(["exercise-notes"], "/exercise-notes");
}

export function useHabits() {
  return useCachedQuery<Habit[]>(["habits"], "/habits");
}

export function useHabitCatalog() {
  return useCachedQuery<{ categories: Record<string, string>; templates: HabitTemplate[] }>(["habit-catalog"], "/habits/catalog");
}

/** The last year of body measures, kept on the device so a measure can be logged offline. */
export function useBodyMetrics() {
  return useCachedQuery<BodyMetric[]>(["body"], "/body-metrics?days=365");
}

export function useRoutines() {
  return useCachedQuery<Routine[]>(["routines"], "/routines");
}

/**
 * Every workout from the server, for a browser that won't open the
 * on-device store (storage disabled, some private modes, a broken profile).
 * The same feed the sync pulls, kept in memory for 30 seconds so the screens
 * that each read the list share one fetch.
 */
function serverWorkouts(): Promise<Workout[]> {
  return queryClient.fetchQuery({
    queryKey: ["workouts-server"],
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const rows = new Map<string, Workout>();
      let cursor = 0;
      for (let page = 0; page < 50; page++) {
        const res = await api<{ workouts: Workout[]; cursor: number; more: boolean }>(`/workouts/changes?since=${cursor}`);
        for (const w of res.workouts) {
          if (w.deleted_at) rows.delete(w.id);
          else rows.set(w.id, { ...w, _pending: false });
        }
        cursor = res.cursor;
        if (!res.more) break;
      }
      return [...rows.values()].sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
    },
  });
}

/** Every workout to show: this device's, or the server's when there is no device store. */
export async function readWorkouts(): Promise<Workout[]> {
  try {
    return await allWorkouts();
  } catch {
    return serverWorkouts();
  }
}

/** One workout, the same way. Undefined when it doesn't exist (or isn't this person's). */
export async function readWorkout(id: string): Promise<Workout | undefined> {
  try {
    return await getWorkout(id);
  } catch {
    try {
      return { ...(await api<Workout>(`/workouts/${id}`)), _pending: false };
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return undefined;
      throw err;
    }
  }
}

/**
 * Every workout, live: re-reads after any local or synced change. Null while
 * loading. With neither a device store nor a connection there is nothing to
 * read: `error` says so and the rows are empty, so no screen waits forever.
 */
export function useWorkoutList(): { rows: Workout[] | null; error: unknown; retry: () => void } {
  const [rows, setRows] = useState<Workout[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void readWorkouts().then(
        (w) => {
          if (!alive) return;
          setRows(w);
          setError(null);
        },
        (err: unknown) => {
          if (!alive) return;
          setRows((prev) => prev ?? []);
          setError(err);
        },
      );
    load();
    const off = onWorkoutsChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, [attempt]);
  return { rows, error, retry: () => setAttempt((n) => n + 1) };
}

/** Every workout, live. Null while loading; empty when they can't be read at all. */
export function useWorkouts(): Workout[] | null {
  return useWorkoutList().rows;
}

let syncState: SyncState = { pending: 0, syncing: false, lastError: null, lastSyncedAt: null, failed: [] };
export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (cb) =>
      subscribeSync((s) => {
        syncState = s;
        cb();
      }),
    () => syncState,
  );
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
  );
}
