import { uuid } from "./dates";
/**
 * Offline-first sync for workouts.
 *
 * Every save lands in IndexedDB first and the UI reads from there, so a log
 * is instant and survives a dead connection, a closed tab or a crashed
 * phone. The outbox then pushes to /workouts/batch whenever it can; the API
 * is idempotent per workout id and last-write-wins on client_updated_at, so
 * retrying is always safe.
 *
 * Pulling uses the API's sequence cursor (/workouts/changes?since=N), which
 * includes deletions, so another device's edits and deletes arrive here too.
 */

import { ApiError, NetworkError, api, isAuthenticated } from "./api";
import { db, kvGet, kvSet, notifyWorkoutsChanged, type OutboxOp } from "./db";
import { bindSyncHalt, flushQueue } from "./requests";
import type { Outcome, Workout } from "./types";
import { t } from "./i18n";

const CURSOR_KEY = "sync.cursor";

type Listener = (state: SyncState) => void;
export interface SyncState {
  pending: number;
  syncing: boolean;
  lastError: string | null;
  lastSyncedAt: number | null;
  failed: { id: string; error: string }[];
}

let state: SyncState = { pending: 0, syncing: false, lastError: null, lastSyncedAt: null, failed: [] };
const listeners = new Set<Listener>();
const outcomeListeners = new Set<(o: Outcome) => void>();

function set(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
}

export function subscribeSync(fn: Listener) {
  listeners.add(fn);
  fn(state);
  return () => void listeners.delete(fn);
}

/** Fired with the game outcome (XP, PRs, badges) after a successful push. */
export function onOutcome(fn: (o: Outcome) => void) {
  outcomeListeners.add(fn);
  return () => void outcomeListeners.delete(fn);
}

async function refreshPending() {
  let ops: OutboxOp[];
  try {
    ops = await (await db()).getAll("outbox");
  } catch {
    // No IndexedDB (storage disabled, a lost connection to it): nothing is
    // queued here, and a push or sign-out must not fail over the count.
    return;
  }
  set({ pending: ops.length, failed: ops.filter((o) => o.error).map((o) => ({ id: o.id, error: o.error! })) });
}

/** Save locally, queue for the server, and try to send straight away. */
export async function saveWorkout(workout: Workout) {
  const now = new Date().toISOString();
  const record: Workout = { ...workout, client_updated_at: now, deleted_at: null, _pending: true, _error: null };
  const d = await db();
  const tx = d.transaction(["workouts", "outbox"], "readwrite");
  await tx.objectStore("workouts").put(record);
  await tx.objectStore("outbox").put({ id: record.id, op: "put", workout: record, client_updated_at: now, attempts: 0 });
  await tx.done;
  notifyWorkoutsChanged();
  await refreshPending();
  schedulePush(0);
  return record;
}

export async function deleteWorkout(id: string) {
  const now = new Date().toISOString();
  const d = await db();
  const existing = await d.get("workouts", id);
  const tx = d.transaction(["workouts", "outbox"], "readwrite");
  if (existing) await tx.objectStore("workouts").put({ ...existing, deleted_at: now, client_updated_at: now, _pending: true });
  await tx.objectStore("outbox").put({ id, op: "delete", client_updated_at: now, attempts: 0 });
  await tx.done;
  notifyWorkoutsChanged();
  await refreshPending();
  schedulePush(0);
}

/**
 * Change several sessions at once. Each goes through saveWorkout, so it is
 * offline-safe and syncs like any edit. A change that returns null leaves
 * that session alone. Returns the sessions changed, as they were, for undo
 * (restoreWorkouts).
 */
export async function updateWorkouts(ids: string[], change: (w: Workout) => Workout | null): Promise<Workout[]> {
  const d = await db();
  const before: Workout[] = [];
  for (const id of ids) {
    const w = await d.get("workouts", id);
    if (!w || w.deleted_at) continue;
    const next = change(w);
    if (!next) continue;
    before.push(w);
    await saveWorkout(next);
  }
  return before;
}

/** Delete several sessions. Returns them, for undo. */
export async function deleteWorkouts(ids: string[]): Promise<Workout[]> {
  const d = await db();
  const before: Workout[] = [];
  for (const id of ids) {
    const w = await d.get("workouts", id);
    if (!w || w.deleted_at) continue;
    before.push(w);
    await deleteWorkout(id);
  }
  return before;
}

/** Put sessions back exactly as they were; a newer save wins everywhere. */
export async function restoreWorkouts(previous: Workout[]) {
  for (const w of previous) await saveWorkout({ ...w, deleted_at: null });
}

let pushTimer: ReturnType<typeof setTimeout> | undefined;
let pushAgain = false;
export function schedulePush(delay = 400) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void push(), delay);
}

function strip(w: Workout) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _pending, _error, seq, local_date, source, deleted_at, id, ...body } = w;
  return body;
}

/** The push in flight, so settlePush can wait for it. */
let current: Promise<void> | null = null;

/**
 * Aborted at sign-out. Until the next sign-in no push or pull starts, and the
 * request of one already running is cut off, so nothing the previous
 * person's session sends or receives lands in the next person's store.
 */
let halt = new AbortController();
// The body-write queue's flushes follow it too, including one a write starts.
bindSyncHalt(() => halt.signal);

export function push(): Promise<void> {
  if (halt.signal.aborted) return Promise.resolve();
  if (current) {
    // A save landed while a push was in flight: go again once it finishes,
    // rather than leaving it for the next periodic sync.
    pushAgain = true;
    return Promise.resolve();
  }
  if (!isAuthenticated() || !navigator.onLine) return Promise.resolve();
  current = pushOnce().finally(() => {
    current = null;
  });
  return current;
}

/**
 * Sign-out's last push: wait out the one in flight, send whatever is still
 * queued, then stop syncing until the next sign-in. A dead connection gets
 * `ms` before its request is aborted, so it can't hold sign-out hostage.
 * Whatever didn't go stays in the outbox, which sign-out parks.
 */
export async function finalPush(ms = 5000): Promise<void> {
  const work = (async () => {
    await settlePush();
    await push();
    await settlePush();
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A push that fails (no storage, say) leaves it in the outbox all the
  // same; sign-out goes on to log out either way.
  await Promise.race([work.catch(() => undefined), new Promise((r) => (timer = setTimeout(r, ms)))]);
  clearTimeout(timer);
  haltSync();
  // An aborted request fails at once; wait for each to let go of the store.
  await Promise.allSettled([work, current, pulling]);
}

/**
 * Stop syncing until the next sign-in, sending nothing more. Sign-out does
 * it after its last push; a session that ended on its own (expired, revoked
 * from another device, signed out in another tab) does it straight away.
 * Otherwise the next person's sign-in made this page authenticated again
 * before it had set the previous person's outbox and queued writes aside,
 * and the periodic sync firing in that gap sent them to the wrong account.
 */
export function haltSync() {
  halt.abort();
  clearTimeout(pushTimer);
  pushAgain = false;
}

if (typeof window !== "undefined") window.addEventListener("ps:signed-out", haltSync);

/**
 * Cancel any scheduled push and wait out the one in flight, including the
 * follow-up it schedules. The tests call it between cases: the retry one
 * case schedules must not fire inside the next case and send that case's
 * writes (or its own stale ones) to the wrong mock.
 */
export async function settlePush(): Promise<void> {
  for (;;) {
    clearTimeout(pushTimer);
    pushAgain = false;
    if (!current) return;
    await current;
  }
}

type BatchResult = { results: { id: string; ok: boolean; applied?: boolean; workout?: Workout; detail?: string; status?: number }[]; outcome: Outcome | null };

/**
 * Send ops to /workouts/batch. The API validates the whole request before
 * looking at any op, so one write it can't accept (a value out of range)
 * fails them all with a 422, and sent as is it would hold back every write
 * queued after it, for good. On a 422 the batch is halved until that write
 * is alone; it comes back as refused, to be parked with the reason like any
 * other refusal, and the rest go. A batch over the API's body limit (413:
 * many big sessions at once) is halved the same way until it fits.
 */
async function sendBatch(ops: OutboxOp[]): Promise<BatchResult> {
  try {
    return await api<BatchResult>("/workouts/batch", {
      method: "POST",
      signal: halt.signal,
      body: {
        ops: ops.map((o) => ({
          op: o.op,
          id: o.id,
          client_updated_at: o.client_updated_at,
          workout: o.op === "put" && o.workout ? strip(o.workout) : undefined,
        })),
      },
    });
  } catch (err) {
    if (!(err instanceof ApiError && (err.status === 422 || err.status === 413))) throw err;
    if (ops.length === 1) return { results: [{ id: ops[0].id, ok: false, detail: err.message, status: err.status }], outcome: null };
    const mid = Math.ceil(ops.length / 2);
    const first = await sendBatch(ops.slice(0, mid));
    const second = await sendBatch(ops.slice(mid));
    return { results: [...first.results, ...second.results], outcome: second.outcome ?? first.outcome };
  }
}

async function pushOnce(): Promise<void> {
  pushAgain = false;
  set({ syncing: true });
  try {
    const d = await db();
    const ops = (await d.getAll("outbox")).filter((o) => !o.error).slice(0, 100);
    if (!ops.length) return;
    const res = await sendBatch(ops);
    const byId = new Map(ops.map((o) => [o.id, o]));
    const tx = d.transaction(["workouts", "outbox"], "readwrite");
    for (const r of res.results) {
      const op = byId.get(r.id);
      if (!op) continue;
      // Only clear the queue entry if nothing newer was queued meanwhile.
      const current = (await tx.objectStore("outbox").get(r.id)) as OutboxOp | undefined;
      const superseded = current && current.client_updated_at !== op.client_updated_at;
      if (r.ok) {
        if (!superseded) await tx.objectStore("outbox").delete(r.id);
        // A delete the server didn't apply because its copy is newer comes
        // back with that copy: keep it, as a pull may already be past it.
        if (op.op === "delete" && !(r.applied === false && r.workout)) {
          if (!superseded) await tx.objectStore("workouts").delete(r.id);
        } else if (r.workout && !superseded) {
          await tx.objectStore("workouts").put({ ...r.workout, _pending: false });
        }
      } else if (!superseded) {
        // A 4xx will fail the same way forever. Park it with the reason so
        // the person can fix or discard it, instead of retrying silently.
        const error = r.detail ?? t("app.sync.rejected");
        await tx.objectStore("outbox").put({ ...op, error, attempts: op.attempts + 1 });
        const w = await tx.objectStore("workouts").get(r.id);
        if (w) await tx.objectStore("workouts").put({ ...w, _error: error });
      }
    }
    await tx.done;
    notifyWorkoutsChanged();
    set({ lastError: null, lastSyncedAt: Date.now() });
    if (res.outcome) outcomeListeners.forEach((l) => l(res.outcome!));
    window.dispatchEvent(new Event("ps:synced"));
    // Anything still sendable (queued during this push, or past the batch
    // size) goes straight away. Parked errors wait for the person.
    if ((await d.getAll("outbox")).some((o) => !o.error)) pushAgain = true;
  } catch (err) {
    if (halt.signal.aborted) return;
    // 409 on the whole batch: another device wrote one of these sessions at the same moment. Nothing is wrong
    // with the writes, so say nothing and send them again shortly.
    const raced = err instanceof ApiError && err.status === 409;
    set({ lastError: err instanceof NetworkError || raced ? null : err instanceof ApiError ? err.message : t("app.sync.failed") });
    if (raced || !(err instanceof ApiError && err.status < 500)) schedulePush(15_000);
  } finally {
    set({ syncing: false });
    await refreshPending();
    if (pushAgain) {
      pushAgain = false;
      schedulePush(0);
    }
  }
}

/** Retry a parked op after the person edited it, or drop it. */
export async function discardFailed(id: string) {
  const d = await db();
  const op = await d.get("outbox", id);
  await d.delete("outbox", id);
  const w = await d.get("workouts", id);
  // A never-synced workout that the server refused simply goes away.
  if (w && op?.op === "put" && w.seq == null) await d.delete("workouts", id);
  // A synced one goes back to the server's copy: the local row holds the refused change.
  else if (w && w.seq != null) await restoreFromServer(id, w.seq);
  else if (w) await d.put("workouts", { ...w, _pending: false, _error: null });
  notifyWorkoutsChanged();
  await refreshPending();
}

/**
 * Put the server's copy of a synced session back on this device (gone there: drop it). Unreachable, the changes
 * cursor goes back to before the row's seq, so the next pull brings it down; until then the row stays as it is.
 */
async function restoreFromServer(id: string, seq: number) {
  const d = await db();
  try {
    const server = await api<Workout>(`/workouts/${id}`);
    if (await d.get("outbox", id)) return; // edited again meanwhile: that edit stands
    if (server.deleted_at) await d.delete("workouts", id);
    else await d.put("workouts", { ...server, _pending: false });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) await d.delete("workouts", id);
    else {
      const w = await d.get("workouts", id);
      if (w) await d.put("workouts", { ...w, _pending: false, _error: null });
      await kvSet(CURSOR_KEY, Math.min((await kvGet<number>(CURSOR_KEY)) ?? 0, seq - 1));
    }
  }
}

let pulling: Promise<void> | null = null;
export function pull(): Promise<void> {
  if (pulling || halt.signal.aborted || !isAuthenticated() || !navigator.onLine) return Promise.resolve();
  pulling = pullOnce().finally(() => {
    pulling = null;
  });
  return pulling;
}

async function pullOnce(): Promise<void> {
  try {
    let cursor = (await kvGet<number>(CURSOR_KEY)) ?? 0;
    const d = await db();
    for (let page = 0; page < 50; page++) {
      const res = await api<{ workouts: Workout[]; cursor: number; more: boolean }>(`/workouts/changes?since=${cursor}`, { signal: halt.signal });
      if (halt.signal.aborted) return;
      const tx = d.transaction(["workouts", "outbox"], "readwrite");
      for (const w of res.workouts) {
        // A local edit still waiting to go up wins over what the server has.
        const queued = await tx.objectStore("outbox").get(w.id);
        if (queued && queued.client_updated_at >= w.client_updated_at) continue;
        // A refused write older than this copy would lose to it if it went;
        // parked, it would sit behind the copy with nothing to show it.
        if (queued?.error) await tx.objectStore("outbox").delete(w.id);
        if (w.deleted_at) await tx.objectStore("workouts").delete(w.id);
        else await tx.objectStore("workouts").put({ ...w, _pending: false });
      }
      await tx.done;
      cursor = res.cursor;
      await kvSet(CURSOR_KEY, cursor);
      if (!res.more) break;
    }
    notifyWorkoutsChanged();
    await refreshPending();
  } catch {
    /* next trigger retries */
  }
}

export async function syncNow() {
  await push();
  await pull();
  if (!halt.signal.aborted) await flushQueue(halt.signal);
}

/** Lift the sign-out halt. True if sync had been halted. */
export function resumeSync(): boolean {
  if (!halt.signal.aborted) return false;
  halt = new AbortController();
  return true;
}

/**
 * Call `attempt` until it resolves true: when the connection comes back,
 * when the page is shown again, and every `everyMs`. One attempt at a time;
 * a throw counts as "not yet". Returns a function that stops it.
 */
export function retryUntil(attempt: () => Promise<boolean>, everyMs = 30_000): () => void {
  let busy = false;
  let done = false;
  const run = async () => {
    if (busy || done) return;
    busy = true;
    try {
      if (await attempt()) stop();
    } catch {
      /* still unreachable */
    } finally {
      busy = false;
    }
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") void run();
  };
  const timer = setInterval(() => void run(), everyMs);
  window.addEventListener("online", run);
  document.addEventListener("visibilitychange", onVisible);
  function stop() {
    done = true;
    clearInterval(timer);
    window.removeEventListener("online", run);
    document.removeEventListener("visibilitychange", onVisible);
  }
  return stop;
}

let started = false;
/** Wire the triggers once, after sign-in. */
export function startSync() {
  // Signed in again after a sign-out on this page: catch up straight away.
  if (resumeSync()) {
    void refreshPending();
    void syncNow();
  }
  if (started) return;
  started = true;
  void refreshPending();
  void syncNow();
  window.addEventListener("online", () => void syncNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncNow();
  });
  setInterval(() => {
    if (document.visibilityState === "visible") return void syncNow();
    // A tab nobody is looking at still sends what's waiting (each costs a
    // request only when there is something), but doesn't pull: that is a
    // request every 90 s against the account's daily cap, all day. Being
    // shown again catches up.
    void push();
    if (!halt.signal.aborted) void flushQueue(halt.signal);
  }, 90_000);
}

/**
 * The same session again, today: a new id, every set marked done. Used by
 * "Log again" on a session and in the log sheet. Returns the copy so the
 * caller can offer Undo (deleteWorkout(copy.id)).
 */
export async function repeatWorkout(w: Workout, today: string): Promise<Workout> {
  const copy: Workout = {
    ...w,
    id: uuid(),
    started_at: new Date().toISOString(),
    local_date: today,
    sets: w.sets.map((set) => ({ ...set, completed: true })),
    seq: undefined,
    source: "app",
    deleted_at: null,
  };
  await saveWorkout(copy);
  return copy;
}
