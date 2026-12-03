import { afterEach, describe, expect, it, vi } from "vitest";
import { currentDay, fmtMonthDay, instantFromInput, isDay, localDateOf, timeAgo, zonedTime } from "./dates";

describe("instantFromInput", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  it("is null for a cleared field, which would otherwise throw on save", () => {
    expect(instantFromInput("", now)).toBeNull();
    expect(instantFromInput("not a time", now)).toBeNull();
    expect(() => new Date("").toISOString()).toThrow(RangeError);
  });
  it("is null for a time typed into the future", () => {
    expect(instantFromInput("2027-01-01T09:00", now)).toBeNull();
  });
  it("reads a past time", () => {
    expect(instantFromInput("2026-11-29T09:00", now)).toBeInstanceOf(Date);
  });
});

describe("zonedTime", () => {
  it("is the hour on that day in the profile's zone, whatever the device says", () => {
    const tz = "Asia/Kolkata";
    const at = zonedTime("2026-11-29", 18, tz);
    expect(at.toISOString()).toBe("2026-11-29T12:30:00.000Z");
    expect(localDateOf(at, tz)).toBe("2026-11-29");
    expect(zonedTime("2026-11-29", 18, "America/Los_Angeles").toISOString()).toBe("2026-11-30T02:00:00.000Z");
  });
  it("holds across a DST change", () => {
    // Clocks went back in Los Angeles on 2026-11-01 and forward on 2026-03-08.
    expect(zonedTime("2026-11-01", 18, "America/Los_Angeles").toISOString()).toBe("2026-11-02T02:00:00.000Z");
    expect(zonedTime("2026-03-08", 18, "America/Los_Angeles").toISOString()).toBe("2026-03-09T01:00:00.000Z");
    expect(zonedTime("2026-03-08", 1, "America/Los_Angeles").toISOString()).toBe("2026-03-08T09:00:00.000Z");
  });
  it("the old device-clock version filed it on the wrong day", () => {
    // A phone set to Los Angeles, a profile in India: 18:00 yesterday on the
    // phone is the next morning in India - "yesterday" logged as today.
    const deviceEvening = Date.parse("2026-11-30T02:00:00Z");
    expect(localDateOf(new Date(deviceEvening), "Asia/Kolkata")).toBe("2026-11-30");
    expect(localDateOf(zonedTime("2026-11-29", 18, "Asia/Kolkata"), "Asia/Kolkata")).toBe("2026-11-29");
  });
});

describe("timeAgo", () => {
  const tz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = tz;
    vi.useRealTimers();
  });
  it("names an older event by the reader's day, not UTC's", () => {
    process.env.TZ = "Asia/Kolkata";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    // 20:00 UTC on the 20th is 01:30 on the 21st in India.
    expect(timeAgo("2026-11-20T20:00:00Z")).toBe(fmtMonthDay("2026-11-21"));
  });
});

describe("currentDay", () => {
  afterEach(() => vi.useRealTimers());
  it("moves on at midnight even when the kept stats still say yesterday", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T19:15:00Z")); // 00:45 on Dec 1 in India
    expect(currentDay("2026-11-30", "Asia/Kolkata")).toBe("2026-12-01");
  });
  it("trusts the server when the device clock is behind", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
    expect(currentDay("2026-11-30", "UTC")).toBe("2026-11-30");
    expect(currentDay(undefined, "UTC")).toBe("2026-11-29");
  });
});

describe("relative times", () => {
  it("read the same in labels and in sentences, from the catalog", async () => {
    const { ago, relativeDay, timeAgo } = await import("./dates");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    const before = (sec: number) => new Date(Date.now() - sec * 1000).toISOString();
    expect([timeAgo(before(30)), ago(before(30))]).toEqual(["just now", "just now"]);
    expect([timeAgo(before(5 * 60)), ago(before(5 * 60))]).toEqual(["5m", "5m ago"]);
    expect([timeAgo(before(3 * 3600)), ago(before(3 * 3600))]).toEqual(["3h", "3h ago"]);
    expect([timeAgo(before(2 * 86400)), ago(before(2 * 86400))]).toEqual(["2d", "2d ago"]);
    expect(ago(before(10 * 86400))).toMatch(/^on \S/);
    expect(relativeDay("2026-12-01", "2026-12-01")).toBe("Today");
    expect(relativeDay("2026-11-30", "2026-12-01")).toBe("Yesterday");
    vi.useRealTimers();
  });
});

describe("isDay", () => {
  it("takes a real day and nothing else", () => {
    expect(isDay("2026-11-30")).toBe(true);
    expect(isDay("2024-02-29")).toBe(true);
    for (const bad of [null, undefined, "", "foo", "2026-1", "2026-02-30", "2026-13-01", "2026-11-30x"]) expect(isDay(bad)).toBe(false);
  });
});
