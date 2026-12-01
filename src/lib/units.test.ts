import { describe, expect, it } from "vitest";
import { distanceField, duration, durationField, parseDuration, parseNumber, toKg, toMetres, weightField } from "./units";

// What an edit screen shows must parse back to what was stored: editing a
// session's title used to rewrite its distance, duration and set weights.
describe("input round trips", () => {
  it("keeps a session's seconds", () => {
    expect(durationField(323)).toBe("0:05:23");
    expect(parseDuration(durationField(323))).toBe(323);
    expect(parseDuration(durationField(1537))).toBe(1537);
    expect(durationField(2700)).toBe("0:45");
    expect(durationField(5400)).toBe("1:30");
  });

  it("keeps a distance to the metre", () => {
    expect(distanceField(21097.5, "km")).toBe("21.098");
    expect(Math.abs(toMetres(parseNumber(distanceField(21097.5, "km"))!, "km") - 21097.5)).toBeLessThan(1);
    expect(Math.abs(toMetres(parseNumber(distanceField(5123, "mi"))!, "mi") - 5123)).toBeLessThan(1);
    expect(distanceField(5000, "km")).toBe("5");
  });

  it("keeps a weight off the plate step", () => {
    expect(weightField(61.25, "kg")).toBe("61.25");
    expect(toKg(parseNumber(weightField(61.25, "kg"))!, "kg")).toBe(61.25);
    expect(weightField(toKg(100, "lb"), "lb")).toBe("100");
    expect(weightField(toKg(102.5, "lb"), "lb")).toBe("102.5");
  });
});

describe("duration", () => {
  it("carries a rounded-up second into the minute", () => {
    expect(duration(119.6)).toBe("2 min");
    expect(duration(3599.6)).toBe("1h 00m");
    expect(duration(65)).toBe("1m 5s");
  });
});
