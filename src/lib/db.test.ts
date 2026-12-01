/**
 * Opening the on-device database: an upgrade another tab needs, and a
 * connection that fails or dies. Against fake-indexeddb.
 */
import * as fakeIndexedDB from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";

Object.assign(globalThis, fakeIndexedDB);
const reload = vi.fn();
vi.stubGlobal("location", { reload });

import { db } from "./db";

describe("opening the database", () => {
  it("a failure to open is not remembered", async () => {
    const real = globalThis.indexedDB;
    globalThis.indexedDB = {
      open: () => {
        throw new DOMException("The user denied permission", "UnknownError");
      },
    } as unknown as IDBFactory;
    await expect(db()).rejects.toThrow();
    globalThis.indexedDB = real;
    expect((await db()).name).toBe("pacestreak");
  });

  it("a newer build's upgrade in another tab is not blocked by this one", async () => {
    await db();
    const upgraded = await new Promise<string>((resolve) => {
      const req = indexedDB.open("pacestreak", 4);
      req.onsuccess = () => {
        req.result.close();
        resolve("opened");
      };
      req.onerror = () => resolve("error");
      setTimeout(() => resolve("still blocked"), 500);
    });
    expect(upgraded).toBe("opened");
    expect(reload).toHaveBeenCalled();
  });
});
