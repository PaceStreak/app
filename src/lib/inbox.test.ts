/**
 * Opening the inbox marks read what it shows. A note that arrives after the list was loaded has not been seen, so
 * it must stay unread: "read everything" (`{}`) would take it too.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./api", () => ({ api: net.api }));

import { markShownRead } from "./inbox";
import type { Notification } from "./types";

const note = (i: number, read = false) => ({ id: `0190b8a0-0000-7000-8000-${String(i).padStart(12, "0")}`, read }) as Notification;
const bodies = () => net.api.mock.calls.map(([path, o]) => [path, o.body]);

beforeEach(() => {
  net.api.mockReset();
  net.api.mockResolvedValue({ ok: true });
});

describe("markShownRead", () => {
  it("names the unread notes on screen, never 'all'", async () => {
    await markShownRead([note(1), note(2, true), note(3)]);
    expect(bodies()).toEqual([["/notifications/read", { ids: [note(1).id, note(3).id] }]]);
  });

  it("sends nothing when everything shown is read", async () => {
    await markShownRead([note(1, true)]);
    expect(net.api).not.toHaveBeenCalled();
  });

  it("sends at most 200 ids a request", async () => {
    await markShownRead(Array.from({ length: 450 }, (_, i) => note(i)));
    expect(bodies().map(([, b]) => (b as { ids: string[] }).ids.length)).toEqual([200, 200, 50]);
  });
});
