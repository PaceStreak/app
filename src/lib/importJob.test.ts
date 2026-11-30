import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitForImport } from "./importJob";
import type { FileImportJob } from "./types";

const job = (status: FileImportJob["status"], extra: Partial<FileImportJob> = {}): FileImportJob => ({
  id: "j1",
  status,
  error: null,
  result: null,
  created_at: "2026-12-01T00:00:00.000Z",
  finished_at: null,
  ...extra,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("waitForImport", () => {
  it("polls until the job is done and returns it", async () => {
    const done = job("done", { result: { format: "gpx", found: 3, imported: 3, duplicates: 0, problems: [], more_problems: 0 } });
    const get = vi.fn().mockResolvedValueOnce(job("queued")).mockResolvedValueOnce(job("running")).mockResolvedValueOnce(done);
    const p = waitForImport("j1", get, { everyMs: 10 });
    await vi.advanceTimersByTimeAsync(30);
    await expect(p).resolves.toBe(done);
    expect(get).toHaveBeenCalledTimes(3);
    expect(get).toHaveBeenCalledWith("j1");
  });

  it("returns a failed job with its error", async () => {
    const failed = job("failed", { error: "That GPX file could not be read." });
    const get = vi.fn().mockResolvedValue(failed);
    const p = waitForImport("j1", get, { everyMs: 10 });
    await vi.advanceTimersByTimeAsync(10);
    await expect(p).resolves.toEqual(failed);
  });

  it("keeps polling through a transient error", async () => {
    const done = job("done");
    const get = vi.fn().mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce(done);
    const p = waitForImport("j1", get, { everyMs: 10 });
    await vi.advanceTimersByTimeAsync(20);
    await expect(p).resolves.toBe(done);
  });

  it("gives up after the time limit", async () => {
    const get = vi.fn().mockResolvedValue(job("running"));
    const p = waitForImport("j1", get, { everyMs: 10, forMs: 50 });
    await vi.advanceTimersByTimeAsync(60);
    await expect(p).resolves.toBeNull();
  });

  it("stops when aborted", async () => {
    const get = vi.fn().mockResolvedValue(job("running"));
    const ctl = new AbortController();
    const p = waitForImport("j1", get, { everyMs: 10, signal: ctl.signal });
    await vi.advanceTimersByTimeAsync(25);
    ctl.abort();
    await vi.advanceTimersByTimeAsync(20);
    await expect(p).resolves.toBeNull();
    expect(get.mock.calls.length).toBeLessThanOrEqual(3);
  });
});
