import { describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ fail: null as Error | null }));
vi.mock("./requests", () => ({
  sendOrQueue: async () => {
    if (net.fail) throw net.fail;
    return "sent";
  },
}));
vi.mock("../components/toast", () => ({ toast: Object.assign(() => undefined, { celebrate: () => undefined, success: () => undefined, error: () => undefined }) }));

import { setHabitDay } from "./habits";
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
