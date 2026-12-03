/** The inbox's read marks. */

import { api } from "./api";
import type { Notification } from "./types";

/** The most ids POST /notifications/read takes at once. */
const MAX_IDS = 200;

/**
 * Opening the inbox reads what it shows: the unread notes on screen, by id. Not "all" (`{}`), which would also
 * take a note that arrived after the list was loaded and has never been seen.
 */
export async function markShownRead(items: readonly Notification[]): Promise<void> {
  const ids = items.filter((n) => !n.read).map((n) => n.id);
  for (let i = 0; i < ids.length; i += MAX_IDS) await api("/notifications/read", { body: { ids: ids.slice(i, i + MAX_IDS) } });
}
