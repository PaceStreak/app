import type { Pause } from "./types";

/** A UUIDv7's creation time in ms, or null for any other id. */
export function uuid7Time(id: string): number | null {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return null;
  return Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
}

/** How long after declaring a pause it can still be undone outright. */
export const PAUSE_UNDO_MS = 24 * 60 * 60 * 1000;

/**
 * Whether DELETE /pauses/:id will accept this pause (api/src/modules/training/
 * chains.ts, deletePause): one that hasn't started yet, or one declared within
 * the last day, as an undo. A pause that has run longer can only be ended.
 * The API is the authority; this only decides whether to offer the button.
 */
export function canDeletePause(p: Pick<Pause, "id" | "upcoming">, now = Date.now()): boolean {
  if (p.upcoming) return true;
  const created = uuid7Time(p.id);
  return created !== null && created >= now - PAUSE_UNDO_MS;
}
