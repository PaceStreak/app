import { describe, expect, it, vi } from "vitest";
import { dayWatcher } from "./useDay";

describe("dayWatcher", () => {
  it("fires once when the day moves on, and not again until the next one", () => {
    let today = "2026-12-01";
    const onChange = vi.fn();
    const w = dayWatcher(() => today, onChange);
    w.check();
    expect(onChange).not.toHaveBeenCalled();
    today = "2026-12-02";
    w.check();
    w.check();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith("2026-12-02");
    today = "2026-12-03";
    w.check();
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
