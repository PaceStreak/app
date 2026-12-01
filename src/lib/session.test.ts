import { describe, expect, it } from "vitest";
import { safeNext } from "./session";

describe("safeNext", () => {
  it("keeps a path on this app", () => {
    expect(safeNext("/habits?tab=2#x")).toBe("/habits?tab=2#x");
    expect(safeNext(null)).toBe("/");
  });

  it("refuses anything a browser reads as another site", () => {
    // Each starts with "/" and not "//", which is all the old check asked.
    for (const next of ["/\\evil.example", "/\t/evil.example", "/\\/evil.example", "//evil.example", "https://evil.example", "evil.example"]) {
      expect(safeNext(next), next).toBe("/");
    }
  });
});
