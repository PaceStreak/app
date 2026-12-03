/**
 * The leaderboard scope is remembered on this device, group boards as `group:<id>`. Once the person has left that
 * group (or it was deleted, or someone else signs in here) the API answers 404 for it on every visit, so the screen
 * falls back to the boards of the people they follow.
 */
import { describe, expect, it } from "vitest";
import { boardScope } from "./leaderboards";

const mine = [{ id: "g1" }, { id: "g2" }];

describe("boardScope", () => {
  it("keeps the fixed scopes", () => {
    for (const s of ["following", "global", "similar"]) expect(boardScope(s, mine)).toBe(s);
  });

  it("keeps a group the person is in, and waits for the list before judging", () => {
    expect(boardScope("group:g2", mine)).toBe("group:g2");
    expect(boardScope("group:g2", undefined)).toBe("group:g2");
  });

  it("falls back to following for a group they are no longer in", () => {
    expect(boardScope("group:gone", mine)).toBe("following");
    expect(boardScope("group:g1", [])).toBe("following");
  });
});
