import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { Bell, Checks, Gear } from "../components/phosphor";
import { Avatar, Empty, ErrorState, Loading, PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { timeAgo } from "../lib/dates";
import { t } from "../lib/i18n";
import { markShownRead } from "../lib/inbox";
import { queryClient } from "../lib/queries";
import type { Notification } from "../lib/types";

export default function Notifications() {
  const navigate = useNavigate();
  const q = useInfiniteQuery({
    queryKey: ["notifications"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ items: Notification[]; next: string | null }>(`/notifications${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`),
    getNextPageParam: (l) => l.next,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = items.filter((n) => !n.read).length;
  const unreadIds = items.filter((n) => !n.read).map((n) => n.id).join();

  // Opening the inbox reads what it shows, and the bell and the app badge drop by that much. A note that arrives
  // meanwhile, or sits on a page not loaded yet (past the first 30), stays unread until the list shows it ("Older")
  // or the mark-all button is used. A failed auto-read is not a crash: the notes simply stay unread.
  useEffect(() => {
    if (!unreadIds) return;
    const timer = setTimeout(() => {
      markShownRead(items)
        .then(() => queryClient.invalidateQueries({ queryKey: ["unread"] }))
        .catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unreadIds stands for items here
  }, [unreadIds]);

  return (
    <div>
      <PageHeader
        title={t("nav.notifications")}
        action={
          <div className="flex">
            {unread > 0 && (
              <button type="button" className="btn btn-ghost btn-icon" aria-label={t("notifications.markRead")} onClick={() => void api("/notifications/read", { body: {} }).then(() => q.refetch())}>
                <Checks size={20} />
              </button>
            )}
            <Link to="/settings/notifications" className="btn btn-ghost btn-icon" aria-label={t("notifications.settings")}>
              <Gear size={20} />
            </Link>
          </div>
        }
      />
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty icon={<Bell size={26} />} title={t("notifications.emptyTitle")} body={t("notifications.emptyBody")} />
      ) : (
        <ul className="card divide-y divide-line overflow-hidden">
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" className={`press flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-surface-2/60 ${n.read ? "" : "bg-accent-soft/40"}`} onClick={() => n.url && navigate(n.url)}>
                {n.actor ? (
                  <Avatar name={n.actor.display_name ?? n.actor.handle} hue={n.actor.avatar_hue} size={36} />
                ) : (
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-muted">
                    <Bell size={18} />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{n.title}</span>
                  {n.body && <span className="mt-0.5 line-clamp-2 block text-sm whitespace-pre-line text-muted">{n.body}</span>}
                </span>
                <span className="shrink-0 text-xs text-dim">{timeAgo(n.created_at)}</span>
                {!n.read && <span className="mt-2 size-2 shrink-0 rounded-full bg-flame" aria-label={t("notifications.unread")} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.hasNextPage && (
        <button type="button" className="btn btn-secondary mt-4 w-full" onClick={() => void q.fetchNextPage()}>
          {t("social.older")}
        </button>
      )}
    </div>
  );
}
