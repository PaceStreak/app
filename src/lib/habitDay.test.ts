import * as fakeIndexedDB from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";

Object.assign(globalThis, fakeIndexedDB);

const net = vi.hoisted(() => ({ fail: null as Error | null }));
vi.mock("./requests", () => ({
  bindSyncHalt: () => undefined,
  sendOrQueue: async () => {
    if (net.fail) throw net.fail;
    return "sent";
  },
}));
vi.mock("../components/toast", () => ({ toast: Object.assign(() => undefined, { celebrate: () => undefined, success: () => undefined, error: () => undefined }) }));

import { kvGet, kvSet } from "./db";
import { amountToday, doneToday, orderForToday, setHabitDay } from "./habits";
import { queryClient } from "./queries";
import type { Habit } from "./types";

const habit = { id: "h1", kind: "check", daily_goal: null, archived: false, today: { amount: 0, done: false }, recent: [{ date: "2026-11-30", amount: 0, note: null }], days: [] } as unknown as Habit;

describe("setHabitDay", () => {
  it("puts the day back when the server refuses it", async () => {
    queryClient.setQueryData(["habits"], [habit]);
    queryClient.setQueryData(["habit", "h1"], habit);
    net.fail = new Error("Amount too large");
    await expect(setHabitDay(habit, "2026-11-30", 1, "2026-11-30")).rejects.toThrow("Amount too large");
    expect(queryClient.getQueryData<Habit[]>(["habits"])?.[0].today).toEqual({ amount: 0, done: false });
    expect(queryClient.getQueryData<Habit>(["habit", "h1"])?.days).toEqual([]);
  });

  it("keeps the optimistic day when it's sent", async () => {
    queryClient.setQueryData(["habits"], [habit]);
    net.fail = null;
    await expect(setHabitDay(habit, "2026-11-30", 1, "2026-11-30")).resolves.toBe("sent");
    expect(queryClient.getQueryData<Habit[]>(["habits"])?.[0].today).toEqual({ amount: 1, done: true });
  });
});

describe("a habits list kept from before midnight", () => {
  // The API's `recent` is seven days ending on its today; a copy fetched
  // yesterday ends on yesterday and has no entry for today at all.
  const week = (amount: number) => Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-${24 + i}`, amount: i === 6 ? amount : 0, note: null }));
  const water = { id: "w", kind: "count", daily_goal: 8, archived: false, position: 0, time_of_day: "anytime", today: { amount: 8, done: true }, recent: week(8), days: [] } as unknown as Habit;
  const today = "2026-12-01";

  it("adds up taps of + on today", async () => {
    queryClient.setQueryData(["habits"], [water]);
    net.fail = null;
    for (let i = 0; i < 5; i++) {
      const h = queryClient.getQueryData<Habit[]>(["habits"])![0];
      await setHabitDay(h, today, amountToday(h, today) + 1, today);
    }
    const h = queryClient.getQueryData<Habit[]>(["habits"])![0];
    expect(amountToday(h, today)).toBe(5);
    expect(h.recent).toHaveLength(7);
    expect(h.recent!.at(-1)).toMatchObject({ date: today, amount: 5 });
  });

  it("adds up on a cold start with no signal, from the copy on the device", async () => {
    queryClient.removeQueries({ queryKey: ["habits"] });
    await kvSet('q:["habits"]', [water]);
    net.fail = null;
    for (let i = 0; i < 3; i++) {
      // The screen shows the device copy until a fetch lands; none does.
      const shown = queryClient.getQueryData<Habit[]>(["habits"]) ?? (await kvGet<Habit[]>('q:["habits"]'))!;
      await setHabitDay(shown[0], today, amountToday(shown[0], today) + 1, today);
    }
    expect(amountToday(queryClient.getQueryData<Habit[]>(["habits"])![0], today)).toBe(3);
    expect(amountToday((await kvGet<Habit[]>('q:["habits"]'))![0], today)).toBe(3);
  });

  it("isn't done today because it was done yesterday", () => {
    expect(doneToday(water, today)).toBe(false);
    expect(doneToday(water, "2026-11-30")).toBe(true);
    const read = { ...water, id: "r", kind: "check", daily_goal: null, position: 1, today: { amount: 0, done: false }, recent: week(0) } as unknown as Habit;
    // Unfinished first: yesterday's done water is not done today.
    expect(orderForToday([read, water], "anytime", today).map((h) => h.id)).toEqual(["w", "r"]);
  });
});
