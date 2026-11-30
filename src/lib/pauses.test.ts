import { describe, expect, it } from "vitest";
import { PAUSE_UNDO_MS, canDeletePause, uuid7Time } from "./pauses";

/** A UUIDv7 minted at `ms`. */
const idAt = (ms: number) => {
  const hex = ms.toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8)}-7abc-8def-0123456789ab`;
};

describe("pauses", () => {
  const now = Date.UTC(2026, 10, 30, 12);

  it("reads a UUIDv7's creation time, and nothing else's", () => {
    expect(uuid7Time(idAt(now))).toBe(now);
    expect(uuid7Time("3f2b8c1e-1d2a-4b3c-8d4e-5f6a7b8c9d0e")).toBeNull();
  });

  it("offers delete before a pause starts, or within a day of declaring it", () => {
    expect(canDeletePause({ id: idAt(now - 3 * PAUSE_UNDO_MS), upcoming: true }, now)).toBe(true);
    expect(canDeletePause({ id: idAt(now - 60_000), upcoming: false }, now)).toBe(true);
    expect(canDeletePause({ id: idAt(now - PAUSE_UNDO_MS), upcoming: false }, now)).toBe(true);
    expect(canDeletePause({ id: idAt(now - PAUSE_UNDO_MS - 1), upcoming: false }, now)).toBe(false);
    expect(canDeletePause({ id: "3f2b8c1e-1d2a-4b3c-8d4e-5f6a7b8c9d0e", upcoming: false }, now)).toBe(false);
  });
});
