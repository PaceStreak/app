import { describe, expect, it } from "vitest";
import { amountToday, fitIcon, focusElapsed, isDone, moveItem, orderForToday, orderGroups, partOfDay, progressText, skillProjection, stepFor } from "./habits";
import type { Habit } from "./types";

const h = (over: Partial<Habit>) => ({ id: "x", kind: "check", daily_goal: null, unit: null, time_of_day: "anytime", position: 0, today: { amount: 0, done: false }, ...over }) as Habit;

describe("habit helpers", () => {
  it("knows when a day is done, per kind", () => {
    expect(isDone(h({ kind: "check" }), 1)).toBe(true);
    expect(isDone(h({ kind: "count", daily_goal: 6 }), 5)).toBe(false);
    expect(isDone(h({ kind: "count", daily_goal: 6 }), 6)).toBe(true);
    expect(isDone(h({ kind: "quit" }), 0)).toBe(true);
    expect(isDone(h({ kind: "quit" }), 1)).toBe(false);
  });

  it("formats progress and picks a sensible step", () => {
    expect(progressText(h({ kind: "count", daily_goal: 6, unit: "glasses" }), 3)).toBe("3 / 6 glasses");
    expect(progressText(h({ kind: "duration", daily_goal: 20 }), 12.5)).toBe("12.5 / 20 min");
    expect(progressText(h({ kind: "check" }), 1)).toBeNull();
    expect(stepFor(h({ kind: "duration", daily_goal: 60 }))).toBe(10);
    expect(stepFor(h({ kind: "count", daily_goal: 300 }))).toBe(10);
    expect(stepFor(h({ kind: "count", daily_goal: 6 }))).toBe(1);
  });

  it("orders today's list by the part of the day, unfinished first", () => {
    const list = [
      h({ id: "eve", time_of_day: "evening" }),
      h({ id: "done", time_of_day: "morning", today: { amount: 1, done: true } }),
      h({ id: "any", time_of_day: "anytime" }),
      h({ id: "morn", time_of_day: "morning" }),
    ];
    expect(orderForToday(list, partOfDay(8), "2026-11-30").map((x) => x.id)).toEqual(["morn", "done", "any", "eve"]);
  });

  it("projects a skill goal from the last four weeks", () => {
    const days = Array.from({ length: 28 }, (_, i) => ({ date: `2026-09-${String(i + 1).padStart(2, "0")}`, amount: 30 }));
    const p = skillProjection(840, 6000, days, "2026-09-28")!;
    expect(p.pct).toBe(14);
    expect(p.perWeek).toBe(210);
    expect(p.eta).toBe("2027-03-19"); // 5160 min left at 30 a day
    expect(skillProjection(100, null, days, "2026-09-28")).toBeNull();
    expect(skillProjection(0, 100, [], "2026-09-28")!.eta).toBeNull();
  });
});

describe("reordering", () => {
  it("moves one item up or down and stops at the ends", () => {
    expect(moveItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
    expect(moveItem(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moveItem(["a", "b", "c"], 2, 5)).toEqual(["a", "b", "c"]);
  });

  it("groups habits as the screen shows them, in position order", () => {
    const groups = orderGroups([
      h({ id: "e1", time_of_day: "evening", position: 2 }),
      h({ id: "m2", time_of_day: "morning", position: 3 }),
      h({ id: "q", kind: "quit", time_of_day: "morning", position: 0 }),
      h({ id: "m1", time_of_day: "morning", position: 1 }),
    ]);
    expect(groups.map((g) => [g.key, g.habits.map((x) => x.id)])).toEqual([
      ["morning", ["m1", "m2"]],
      ["evening", ["e1"]],
      ["quit", ["q"]],
    ]);
  });
});

describe("amountToday", () => {
  const recent = (last: string, amount: number) => [{ date: "2026-11-29", amount: 0 }, { date: last, amount }];
  it("is the server's today when the copy is from today", () => {
    expect(amountToday({ today: { amount: 4, done: false }, recent: recent("2026-11-30", 4) }, "2026-11-30")).toBe(4);
  });
  it("is 0, not yesterday's amount, for a copy kept from before midnight", () => {
    // Yesterday's 6 glasses used to show on today's row, and + saved 7 for today.
    expect(amountToday({ today: { amount: 6, done: true }, recent: recent("2026-11-30", 6) }, "2026-12-01")).toBe(0);
  });
  it("falls back to today when there are no recent days", () => {
    expect(amountToday({ today: { amount: 2, done: false } }, "2026-12-01")).toBe(2);
  });
});

describe("focusElapsed", () => {
  it("counts nothing, not minus the wait, when Start is newer than the last tick", () => {
    // Opened at 0, Start pressed five minutes later: the old sum showed -5:00.
    expect(focusElapsed({ startedAt: 300_000, banked: 0 }, 0)).toBe(0);
    expect(focusElapsed({ startedAt: 300_000, banked: 60_000 }, 0)).toBe(60_000);
  });
  it("adds the running stretch to what was banked", () => {
    expect(focusElapsed({ startedAt: 1_000, banked: 60_000 }, 61_000)).toBe(120_000);
    expect(focusElapsed({ startedAt: null, banked: 60_000 }, 999_999)).toBe(60_000);
  });
});

describe("the icon field", () => {
  // The API allows 8 code points (habits/schemas.ts cpString(1, 8)); the
  // input's maxLength counted UTF-16 units, so a family emoji (7 code points,
  // 11 units) could not be entered and a longer paste was cut mid-sequence.
  it("takes anything the API takes", () => {
    for (const icon of ["✨", "👨‍👩‍👧‍👦", "🇮🇳", "🏳️‍🌈", "🛏️", "🇮🇳🇬🇧🇺🇸🇯🇵"]) expect(fitIcon(icon)).toBe(icon);
  });

  it("cuts only between whole emoji, within the API's 8 code points", () => {
    expect(fitIcon("👨‍👩‍👧‍👦👨‍👩‍👧‍👦")).toBe("👨‍👩‍👧‍👦");
    expect(fitIcon("🏃👨‍👩‍👧‍👦")).toBe("🏃👨‍👩‍👧‍👦");
    expect(fitIcon("🇮🇳🇬🇧🇺🇸🇯🇵🇫🇷")).toBe("🇮🇳🇬🇧🇺🇸🇯🇵");
    expect(fitIcon("abcdefghij")).toBe("abcdefgh");
    for (const s of ["👨‍👩‍👧‍👦🏳️‍🌈", "a🏳️‍🌈🏳️‍🌈", "🛏️🛏️🛏️🛏️🛏️"]) {
      const out = fitIcon(s);
      expect(Array.from(out).length).toBeLessThanOrEqual(8);
      expect(s.startsWith(out)).toBe(true);
      const cut = s.slice(out.length);
      // What was dropped starts a new grapheme, so nothing kept is half an emoji.
      expect([...new Intl.Segmenter().segment(s)].some((g) => g.index === out.length) || cut === "").toBe(true);
    }
  });
});
