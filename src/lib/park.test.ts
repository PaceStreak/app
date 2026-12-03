/**
 * Signing out, or someone else signing in, must never delete a session that
 * hasn't reached the server. It is parked under its owner and comes back
 * when they sign in again. Against a real IndexedDB (fake-indexeddb).
 */
import * as fakeIndexedDB from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

Object.assign(globalThis, fakeIndexedDB);

import { claimDevice, db, kvGet, kvSet, park, unpark, unsentCount, wipe, type OutboxOp } from "./db";
import type { Workout } from "./types";

const op = (id: string, title = "x"): OutboxOp => ({
  id,
  op: "put",
  workout: { id, title, local_date: "2026-10-02" } as unknown as Workout,
  client_updated_at: new Date().toISOString(),
  attempts: 0,
});

async function queue(...ops: OutboxOp[]) {
  const d = await db();
  for (const o of ops) await d.put("outbox", o);
}

beforeEach(async () => {
  const d = await db();
  await Promise.all(["workouts", "outbox", "kv", "requests", "photos", "parked"].map((s) => d.clear(s as "kv")));
});

describe("parking unsent writes", () => {
  it("a sign-out keeps the owner's unsent session and gives it back", async () => {
    await queue(op("w1"));
    await (await db()).put("requests", { path: "/weigh-ins/a", method: "PUT", body: { kg: 80 }, queued_at: "now" });
    expect(await unsentCount()).toBe(2);

    await wipe("alice");
    expect(await unsentCount()).toBe(0);

    expect(await unpark("bob")).toBe(0);
    expect(await unsentCount()).toBe(0);

    expect(await unpark("alice")).toBe(2);
    const d = await db();
    expect((await d.getAll("outbox")).map((o) => o.id)).toEqual(["w1"]);
    expect((await d.get("workouts", "w1"))?._pending).toBe(true);
    expect(await d.count("parked")).toBe(0);
  });

  it("a session the server refused comes back still marked as refused", async () => {
    // Without the mark it showed as pending forever: no Discard, missing
    // from History's "unsaved", and never sent again.
    await queue({ ...op("w1"), error: "Session starts in the future", attempts: 1 });
    await wipe("alice");
    await unpark("alice");
    expect((await (await db()).get("workouts", "w1"))?._error).toBe("Session starts in the future");
  });

  it("parking twice merges, newest edit wins", async () => {
    await queue(op("w1", "old"), op("w2"));
    await park("alice");
    await (await db()).clear("outbox");
    await queue(op("w1", "new"));
    await park("alice");
    await unpark("alice");
    const rows = await (await db()).getAll("outbox");
    expect(rows.map((o) => [o.id, o.workout?.title])).toEqual([
      ["w1", "new"],
      ["w2", "x"],
    ]);
  });

  it("a wipe with no known owner parks nothing, and nothing is parked when empty", async () => {
    await park("alice");
    expect(await (await db()).count("parked")).toBe(0);
    await queue(op("w1"));
    await wipe(undefined);
    expect(await (await db()).count("parked")).toBe(0);
  });
});

describe("whose data the device holds", () => {
  const me = (id: string) => ({ user: { id } });

  it("a write that lands after sign-out is cleared for the next person, and kept for its owner", async () => {
    await kvSet("me", me("alice"));
    await claimDevice("alice");
    await wipe("alice");
    // Alice's session, still in flight (another tab's pull, a query, a
    // queued write) lands after the wipe.
    const d = await db();
    await d.put("workouts", { id: "hers", local_date: "2026-10-02" } as unknown as Workout);
    await kvSet("sync.cursor", 41);
    await kvSet('q:["habits"]', [{ name: "No smoking" }]);
    await queue(op("w-late"));

    expect(await claimDevice("bob")).toBe(true);
    expect(await d.getAll("workouts")).toEqual([]);
    expect(await kvGet("sync.cursor")).toBeUndefined();
    expect(await kvGet('q:["habits"]')).toBeUndefined();
    expect(await unsentCount()).toBe(0);
    // Alice's late write is hers when she signs in again.
    expect(await claimDevice("alice")).toBe(true);
    expect(await unpark("alice")).toBe(1);
  });

  it("the same person signing in again keeps everything", async () => {
    await claimDevice("alice");
    await queue(op("w1"));
    await kvSet("sync.cursor", 7);
    expect(await claimDevice("alice")).toBe(false);
    expect(await kvGet("sync.cursor")).toBe(7);
    expect(await unsentCount()).toBe(1);
  });

  it("a sign-out that doesn't know who was signed in parks under the device's owner instead of dropping", async () => {
    await claimDevice("alice");
    await queue(op("w1"));
    await wipe(undefined);
    expect(await unsentCount()).toBe(0);
    expect(await unpark("alice")).toBe(1);
  });
});

