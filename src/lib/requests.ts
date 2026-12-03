/**
 * Body writes that work with no signal. A weigh-in in a basement gym, or a
 * measure logged on a plane, is kept on the device and sent when the
 * connection is back. Only idempotent writes go through here - a PUT to an
 * id the client chose, or a DELETE - so resending is always safe.
 */

import { ApiError, NetworkError, api } from "./api";
import { db, type QueuedRequest } from "./db";

type Listener = (pending: QueuedRequest[]) => void;
const listeners = new Set<Listener>();

async function notify() {
  const pending = await queued();
  listeners.forEach((fn) => fn(pending));
}

export function onQueueChange(fn: Listener) {
  listeners.add(fn);
  void queued().then(fn);
  return () => void listeners.delete(fn);
}

export async function queued(): Promise<QueuedRequest[]> {
  try {
    const rows = await (await db()).getAll("requests");
    return rows.sort((a, b) => (a.queued_at < b.queued_at ? -1 : 1));
  } catch {
    return [];
  }
}

/**
 * Send now if possible. With no connection, queue and resolve "queued" -
 * the caller shows the entry as waiting. A refusal from the server (a 4xx)
 * is not queued: retrying a bad request would only fail again.
 */
export async function sendOrQueue(path: string, method: "PUT" | "DELETE", body?: unknown): Promise<"sent" | "queued"> {
  return (await sendOrQueueWithResult(path, method, body)).status;
}

/** As sendOrQueue, with the server's response when it was sent. */
export async function sendOrQueueWithResult<T = unknown>(
  path: string,
  method: "PUT" | "DELETE",
  body?: unknown,
): Promise<{ status: "sent"; data: T } | { status: "queued"; data: null }> {
  // An older write to this path is still queued. Sent straight past it, this
  // one would be overwritten when the queue next flushed (a day ticked
  // again, a deleted weigh-in back). Send the queue first, so the two land
  // in order; if the older one still can't go, this one takes its place.
  if (await isQueued(path)) {
    const halt = syncHalt();
    await flushQueue();
    // Signed out while the flush was out: the person who made this write is
    // gone, and sending or queueing it now would put it in the next one's
    // account.
    if (halt?.aborted) throw new DOMException("Signed out", "AbortError");
    if (await isQueued(path)) return queue(path, method, body);
  }
  try {
    return { status: "sent", data: await api<T>(path, { method, body }) };
  } catch (err) {
    if (!(err instanceof NetworkError)) throw err;
    return queue(path, method, body);
  }
}

async function isQueued(path: string): Promise<boolean> {
  try {
    return (await (await db()).get("requests", path)) !== undefined;
  } catch {
    return false;
  }
}

async function queue(path: string, method: "PUT" | "DELETE", body: unknown) {
  await (await db()).put("requests", { path, method, body, queued_at: new Date().toISOString() });
  await notify();
  return { status: "queued" as const, data: null };
}

/**
 * Answers that will be the same however often the write is resent: a bad
 * body, an entry that no longer exists, a conflict. Anything else (an expired
 * session, a rate limit, a server error) may pass later, so the write stays.
 */
const PERMANENT = new Set([400, 404, 409, 410, 422]);

/**
 * The sync halt, which sign-out aborts (sync.ts binds it). Every flush
 * follows it, whoever started the flush: one a write starts has no signal of
 * its own, and a request of it stalled through sign-out would otherwise come
 * back after the next person signed in and send the rest of the previous
 * person's writes with the new session.
 */
let syncHalt: () => AbortSignal | undefined = () => undefined;

export function bindSyncHalt(get: () => AbortSignal) {
  syncHalt = get;
}

interface Flush {
  done: Promise<number>;
  /** Aborted when any signal the flush follows aborts. */
  stop: AbortController;
  unfollow: (() => void)[];
}

let flushing: Flush | null = null;

/**
 * Send everything queued, oldest first. Stops at the first failure that may
 * pass later - no signal, a 401/403 because the session lapsed offline, a
 * 429, a 5xx - and keeps that entry for the next try. Only a permanent
 * refusal drops an entry, so a weigh-in is never lost to a server hiccup.
 * Called while a flush is running, it waits for that one, which from then on
 * also stops when `signal` aborts.
 */
export function flushQueue(signal?: AbortSignal): Promise<number> {
  const signals = [syncHalt(), signal].filter((s): s is AbortSignal => s !== undefined);
  if (flushing?.stop.signal.aborted && !signals.some((s) => s.aborted)) {
    // The one running was stopped by a halt since lifted (the previous
    // person's): let it end, then send this session's queue.
    return flushing.done.then(() => flushQueue(signal));
  }
  if (flushing) {
    follow(flushing, signals);
    return flushing.done;
  }
  const run: Flush = { done: Promise.resolve(0), stop: new AbortController(), unfollow: [] };
  flushing = run;
  follow(run, signals);
  run.done = flushOnce(run.stop.signal).finally(() => {
    for (const off of run.unfollow) off();
    if (flushing === run) flushing = null;
  });
  return run.done;
}

function follow(run: Flush, signals: AbortSignal[]) {
  for (const s of signals) {
    if (s.aborted) {
      run.stop.abort();
      continue;
    }
    const abort = () => run.stop.abort();
    s.addEventListener("abort", abort, { once: true });
    run.unfollow.push(() => s.removeEventListener("abort", abort));
  }
}

async function flushOnce(signal: AbortSignal): Promise<number> {
  let sent = 0;
  for (const r of await queued()) {
    // Signed out meanwhile: what's left belongs to that person, and is parked.
    if (signal.aborted) break;
    try {
      await api(r.path, { method: r.method, body: r.body, signal });
    } catch (err) {
      if (!(err instanceof ApiError && PERMANENT.has(err.status))) break;
      // Refused for good: drop it rather than retry forever.
    }
    // Only this write: a newer one to the same path, queued while it was
    // out, still has to go.
    const tx = (await db()).transaction("requests", "readwrite");
    if ((await tx.store.get(r.path))?.queued_at === r.queued_at) await tx.store.delete(r.path);
    await tx.done;
    sent++;
  }
  if (sent) {
    await notify();
    window.dispatchEvent(new Event("ps:body-synced"));
  }
  return sent;
}
