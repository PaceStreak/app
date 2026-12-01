/**
 * Code chunks that vanish under an open page.
 *
 * Every deploy replaces the hashed files in /assets. A page loaded before it
 * (a tab left open, a phone resumed from the background, a shell served by
 * the service worker) still asks for the old names, and gets a 404 the
 * moment it opens a screen it hasn't opened yet: "Failed to fetch
 * dynamically imported module". Reloading picks up the new build, so the
 * loaders below reload once, quietly. A guard in sessionStorage stops a loop
 * when the file is really missing; then the error reaches RouteError, which
 * offers the reload itself, and is reported.
 */

const KEY = "ps.chunk-reload";
const GUARD_MS = 30_000;

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading (CSS )?chunk .* failed/i;

export function isChunkError(err: unknown): boolean {
  return err instanceof Error && CHUNK_ERROR.test(err.message);
}

/** Reload into the new build, unless this tab already did in the last 30 s. */
export function reloadForNewBuild(now = Date.now()): boolean {
  // Offline, a reload only shows the same cached shell; the screen's own
  // error state is the honest answer.
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (now - last < GUARD_MS) return false;
    sessionStorage.setItem(KEY, String(now));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

/** `load()`, but a chunk lost to a deploy reloads the page instead of failing. */
export async function loadChunk<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    // Never settles: the page is going away.
    if (isChunkError(err) && reloadForNewBuild()) return new Promise<T>(() => {});
    throw err;
  }
}
