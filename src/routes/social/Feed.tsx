import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { UsersThree } from "../../components/phosphor";
import { FeedCard } from "../../components/social";
import { Empty, ErrorState, Loading } from "../../components/ui";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { FeedEvent } from "../../lib/types";
import { SocialGate, SocialHeader } from "./SocialNav";

export default function Feed() {
  const q = useInfiniteQuery({
    queryKey: ["feed"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ events: FeedEvent[]; next: string | null }>(`/feed${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`),
    getNextPageParam: (last) => last.next,
  });
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <div>
      <SocialHeader title={t("nav.social")} />
      <SocialGate>
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isLoading ? (
          <Loading rows={3} />
        ) : events.filter((e) => !e.mine).length === 0 && !q.hasNextPage ? (
          // Empty only when there is nothing older either: a page of your own events can hide friends' behind it.
          <>
            <Empty
              icon={<UsersThree size={26} />}
              title={t("social.feed.emptyTitle")}
              body={t("social.feed.emptyBody")}
              action={<Link to="/people" className="btn btn-primary">{t("social.findPeople")}</Link>}
            />
            <div className="space-y-3">
              {events.map((e) => (
                <FeedCard key={e.id} e={e} />
              ))}
            </div>
          </>
        ) : (
          <div className="space-y-3">
            {events.map((e) => (
              <FeedCard key={e.id} e={e} />
            ))}
            {q.hasNextPage && (
              <button type="button" className="btn btn-secondary w-full" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                {q.isFetchingNextPage ? t("social.loadingMore") : t("social.older")}
              </button>
            )}
          </div>
        )}
      </SocialGate>
    </div>
  );
}
