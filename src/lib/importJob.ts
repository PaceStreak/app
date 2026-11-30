import type { FileImportJob } from "./types";

/**
 * Wait for a queued file import (`POST /workouts/import` answers `queued` for
 * files over 256 KiB) to finish. Polls every `everyMs` until the job is done
 * or failed; gives up quietly after `forMs` or when `signal` aborts, because
 * the inbox note says when it finishes. Transient errors keep polling.
 */
export async function waitForImport(
  jobId: string,
  get: (jobId: string) => Promise<FileImportJob>,
  { everyMs = 2000, forMs = 120_000, signal }: { everyMs?: number; forMs?: number; signal?: AbortSignal } = {},
): Promise<FileImportJob | null> {
  const until = Date.now() + forMs;
  while (!signal?.aborted && Date.now() < until) {
    await new Promise((r) => setTimeout(r, everyMs));
    if (signal?.aborted) break;
    try {
      const job = await get(jobId);
      if (job.status === "done" || job.status === "failed") return job;
    } catch {
      // A blip or a lapsed session: try again on the next tick.
    }
  }
  return null;
}
