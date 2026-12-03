/**
 * Photo backup is an account setting with a per-device mirror. The account wins on sync; the one exception is the
 * one-time move of an old device-only "on" that had already uploaded.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  clear: () => store.clear(),
});

const net = vi.hoisted(() => ({ api: vi.fn(), photos: [] as { id?: string; synced?: boolean }[] }));

vi.mock("./api", () => ({
  api: net.api,
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string, public data?: unknown) {
      super(message);
    }
  },
}));
vi.mock("./db", () => ({
  db: async () => ({
    getAll: async () => [...net.photos],
    put: async (_: string, row: { id: string }) => {
      net.photos = [...net.photos.filter((p) => p.id !== row.id), row];
    },
    delete: async (_: string, id: string) => {
      net.photos = net.photos.filter((p) => p.id !== id);
    },
  }),
}));

import { ApiError } from "./api";
import { resolveBackup, startPhotoBackup, stopPhotoBackup, syncBackupSetting, syncPhotos } from "./photos";
import { prefs } from "./prefs";

const me = (photo_backup: boolean) => ({ profile: { photo_backup } });
const patches = () => net.api.mock.calls.filter(([, o]) => o?.method === "PATCH").map(([p, o]) => [p, o.body]);

beforeEach(() => {
  localStorage.clear();
  net.api.mockReset();
  net.photos = [];
});

describe("resolveBackup", () => {
  it("follows the account when it says on", () => {
    expect(resolveBackup(true, false, false, true)).toEqual({ on: true, migrate: false });
  });
  it("migrates a device-only on once, and only after an upload", () => {
    expect(resolveBackup(false, true, true, false)).toEqual({ on: true, migrate: true });
    expect(resolveBackup(false, true, false, false)).toEqual({ on: false, migrate: false });
    expect(resolveBackup(false, true, true, true)).toEqual({ on: false, migrate: false });
    expect(resolveBackup(false, false, true, false)).toEqual({ on: false, migrate: false });
  });
});

describe("syncBackupSetting", () => {
  it("a new device defaults off, and turns on when the account is on", async () => {
    expect(await syncBackupSetting(me(false) as never)).toBe(false);
    expect(prefs.photoBackup()).toBe(false);
    net.api.mockResolvedValueOnce(me(true));
    expect(await syncBackupSetting()).toBe(true);
    expect(prefs.photoBackup()).toBe(true);
    expect(patches()).toEqual([]);
  });

  it("the account's off wins over a stale device on that never uploaded", async () => {
    prefs.setPhotoBackup(true);
    expect(await syncBackupSetting(me(false) as never)).toBe(false);
    expect(prefs.photoBackup()).toBe(false);
    expect(patches()).toEqual([]);
  });

  it("moves an old device on that uploaded to the account, once", async () => {
    prefs.setPhotoBackup(true);
    net.photos = [{ synced: true }];
    net.api.mockResolvedValue(undefined);
    expect(await syncBackupSetting(me(false) as never)).toBe(true);
    expect(patches()).toEqual([["/me/profile", { photo_backup: true }]]);
    // Later turned off on another phone: the account wins, no second migration.
    expect(await syncBackupSetting(me(false) as never)).toBe(false);
    expect(patches()).toHaveLength(1);
  });

  it("keeps the mirror offline", async () => {
    prefs.setPhotoBackup(true);
    net.api.mockRejectedValueOnce(new Error("offline"));
    expect(await syncBackupSetting()).toBe(true);
  });
});

describe("toggling updates the account", () => {
  it("on and off are PATCHes of photo_backup; off no longer calls DELETE /body-photos", async () => {
    net.api.mockResolvedValue(undefined);
    await startPhotoBackup();
    expect(prefs.photoBackup()).toBe(true);
    await stopPhotoBackup();
    expect(prefs.photoBackup()).toBe(false);
    expect(patches()).toEqual([
      ["/me/profile", { photo_backup: true }],
      ["/me/profile", { photo_backup: false }],
    ]);
    expect(net.api.mock.calls.some(([p, o]) => p === "/body-photos" && o?.method === "DELETE")).toBe(false);
  });
});

describe("syncPhotos", () => {
  const BACKUP_OFF = "Photo backup is off for this account. Turn it on to upload photos.";
  const FULL = "You have 500 photos backed up. Delete some old ones first.";
  const local = (id: string, synced = false) => ({ id, date: "2026-11-01", pose: "front", blob: new Blob(["x"]), created_at: "", synced });

  /** The account is on, holds photo `r` only, and refuses uploads of `refuse` with `error`. */
  function account(refuse: string, error: ApiError) {
    net.api.mockImplementation(async (path: string, opts?: { method?: string; raw?: boolean }) => {
      if (path === "/me") return me(true);
      if (path === "/body-photos") return [{ id: "r", date: "2026-11-02", pose: "side" }];
      if (path === "/body-photos/r" && opts?.raw) return { blob: async () => new Blob(["r"]) };
      if (path.startsWith(`/body-photos/${refuse}?`) && opts?.method === "PUT") throw error;
      if (opts?.method === "PUT") return { ok: true };
      throw new Error(`unexpected ${path}`);
    });
  }

  it("a photo refused at the 500-photo cap leaves backup on, and the rest of the sync still runs", async () => {
    prefs.setPhotoBackup(true);
    prefs.setPhotoBackupMigrated();
    net.photos = [local("full"), local("next"), local("gone", true)];
    account("full", new ApiError(409, FULL, { detail: FULL }));
    // The refusal is still reported, once the rest has run.
    await expect(syncPhotos()).rejects.toThrow(FULL);
    expect(prefs.photoBackup()).toBe(true);
    const byId = Object.fromEntries(net.photos.map((p) => [p.id, p.synced]));
    expect(byId).toEqual({ full: false, next: true, r: true }); // uploaded, downloaded, and "gone" dropped
  });

  it("the backup-off refusal turns this device's mirror off", async () => {
    prefs.setPhotoBackup(true);
    prefs.setPhotoBackupMigrated();
    net.photos = [local("a")];
    account("a", new ApiError(409, BACKUP_OFF, { detail: BACKUP_OFF, code: "backup_off" }));
    await expect(syncPhotos()).rejects.toThrow(BACKUP_OFF);
    expect(prefs.photoBackup()).toBe(false);
  });
});
