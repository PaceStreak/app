import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link } from "react-router";
import { Trophy } from "../../components/phosphor";
import { PersonRow } from "../../components/social";
import { toast } from "../../components/toast";
import { Banner, Empty, ErrorState, Loading, Segmented } from "../../components/ui";
import { ApiError, api, errorText } from "../../lib/api";
import { t, type MessageKey } from "../../lib/i18n";
import { useMe, useSession } from "../../lib/session";
import type { Group, Person } from "../../lib/types";
import { SocialGate, SocialHeader } from "./SocialNav";
import { boardScope } from "../../lib/leaderboards";
import { usePersistentState } from "../../lib/persist";

type Board = "consistency" | "streak" | "season_xp" | "season_prs" | "life_streak";
type Row = Person & { value: number; rank: number; me: boolean };

/** `label` and `about` are catalog keys; `unit` runs at render time. */
const BOARDS: Record<Board, { label: MessageKey; unit: (v: number) => string; about: MessageKey }> = {
  consistency: { label: "social.boards.consistency", unit: (v) => t("social.boards.percent", { value: String(v) }), about: "social.boards.consistencyAbout" },
  streak: { label: "social.boards.streak", unit: (v) => t("social.boards.weeks", { value: String(v) }), about: "social.boards.streakAbout" },
  season_xp: { label: "social.boards.seasonXp", unit: (v) => `${v}`, about: "social.boards.seasonXpAbout" },
  life_streak: { label: "social.boards.lifeStreak", unit: (v) => t("social.boards.weeks", { value: String(v) }), about: "social.boards.lifeStreakAbout" },
  season_prs: { label: "social.boards.records", unit: (v) => `${v}`, about: "social.boards.recordsAbout" },
};

export default function Leaderboards() {
  const me = useMe();
  const { reloadMe } = useSession();
  const [board, setBoard] = usePersistentState<Board>("leaderboards.board", "consistency");
  const [stored, setScope] = usePersistentState<string>("leaderboards.scope", "following");
  const groups = useQuery({ queryKey: ["groups"], queryFn: () => api<Group[]>("/groups") });
  const scope = boardScope(stored, groups.data);
  const groupId = scope.startsWith("group:") ? scope.slice(6) : null;
  const q = useQuery({
    queryKey: ["leaderboard", board, scope],
    queryFn: () => api<{ rows: Row[]; me: Row | null; participants: number; opted_in: boolean }>(`/leaderboards/${board}?scope=${groupId ? "group" : scope}${groupId ? `&group_id=${groupId}` : ""}`),
    enabled: me.social_allowed,
  });
  // No longer in that group, though the cached list still had it: the same fall-back.
  const gone = groupId !== null && q.error instanceof ApiError && q.error.status === 404;
  useEffect(() => {
    if (gone) {
      setScope("following");
      void groups.refetch();
    }
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  const optIn = async () => {
    try {
      await api("/me/profile", { method: "PATCH", body: { leaderboard_opt_in: true } });
      await reloadMe();
      await q.refetch();
      toast.success(t("social.boards.joined"), { body: t("social.boards.joinedBody") });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const meta = BOARDS[board];
  return (
    <div>
      <SocialHeader title={t("nav.leaderboards")} />
      <SocialGate>
        {!me.profile.gamification_enabled ? (
          <Empty icon={<Trophy size={26} />} title={t("social.boards.offTitle")} body={t("social.boards.offBody")} action={<Link to="/settings/privacy" className="btn btn-secondary">{t("nav.settings")}</Link>} />
        ) : (
          <>
            <Segmented label={t("social.boards.board")} value={board} onChange={setBoard} options={(Object.keys(BOARDS) as Board[]).map((b) => ({ value: b, label: t(BOARDS[b].label) }))} />
            <div className="mt-3 flex items-center gap-2">
              <select className="input h-10 min-h-0 flex-1 rounded-full py-0 text-sm" value={scope} onChange={(e) => setScope(e.target.value)} aria-label={t("social.boards.who")}>
                <option value="following">{t("social.boards.following")}</option>
                <option value="global">{t("social.boards.global")}</option>
                <option value="similar">{t("social.boards.similar")}</option>
                {(groups.data ?? []).map((g) => (
                  <option key={g.id} value={`group:${g.id}`}>{g.name}</option>
                ))}
              </select>
            </div>
            <p className="mt-3 text-sm text-dim">
              {t(meta.about)}
              {scope === "similar" && ` ${t("social.boards.similarAbout")}`}
            </p>

            {(scope === "global" || scope === "similar") && q.data && !q.data.opted_in && (
              <div className="mt-4">
                <Banner tone="accent" action={<button type="button" className="btn btn-primary btn-sm" onClick={optIn}>{t("social.boards.join")}</button>}>
                  {t("social.boards.notJoined")}
                </Banner>
              </div>
            )}

            <div className="mt-5">
              {q.isError ? (
                <ErrorState error={q.error} onRetry={() => void q.refetch()} />
              ) : !q.data ? (
                <Loading />
              ) : q.data.rows.length === 0 ? (
                <Empty icon={<Trophy size={26} />} title={t("social.boards.emptyTitle")} body={scope === "global" || scope === "similar" ? t("social.boards.emptyGlobal") : t("social.boards.emptyFollowing")} />
              ) : (
                <>
                  <ol className="card divide-y divide-line overflow-hidden">
                    {q.data.rows.map((r) => (
                      <li key={r.id} className={r.me ? "bg-accent-soft" : ""}>
                        <PersonRow
                          p={r}
                          right={
                            <span className="num flex items-center gap-3">
                              <span className="font-semibold">{meta.unit(r.value)}</span>
                              <span className={`w-8 text-right text-sm ${r.rank <= 3 ? "text-accent-text font-semibold" : "text-dim"}`}>#{r.rank}</span>
                            </span>
                          }
                        />
                      </li>
                    ))}
                  </ol>
                  {q.data.me && !q.data.rows.some((r) => r.me) && (
                    <div className="card mt-3 bg-accent-soft">
                      <PersonRow p={q.data.me} right={<span className="num font-semibold">{meta.unit(q.data.me.value)} · #{q.data.me.rank}</span>} />
                    </div>
                  )}
                  <p className="mt-3 text-center text-xs text-dim">{t("social.boards.participants", { count: String(q.data.participants) })}</p>
                </>
              )}
            </div>
          </>
        )}
      </SocialGate>
    </div>
  );
}
