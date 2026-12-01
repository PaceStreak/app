import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Warning, UsersThree } from "../../components/phosphor";
import { Avatar, Empty, ErrorState, Loading, PageHeader } from "../../components/ui";
import { api } from "../../lib/api";
import { fmtMonthDay } from "../../lib/dates";
import { t } from "../../lib/i18n";

interface CoachedPerson {
  handle: string | null;
  display_name: string | null;
  avatar_hue: number;
  groups: { id: string; name: string }[];
  current_streak: number;
  this_week_days: number;
  this_week_target: number;
  at_risk: boolean;
  last_session: string | null;
  attention: boolean;
  plan: { name: string; week: number; weeks: number } | null;
}

/**
 * Everyone who shares their training with you, across every coaching group
 * you run, the ones who may need a word first. Only people who switched on
 * sharing appear; turning it off removes them at once.
 */
export default function Coaching() {
  const q = useQuery({ queryKey: ["coaching"], queryFn: () => { return api<{ groups: { id: string; name: string }[]; people: CoachedPerson[] }>("/coaching"); } });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const { groups, people } = q.data;
  const flagged = people.filter((p) => p.attention).length;
  return (
    <div>
      <PageHeader
        title={t("social.coaching.title")}
        back="/you"
        subtitle={groups.length ? t("social.coaching.subtitle", { people: String(people.length), count: groups.length }) : undefined}
      />
      {groups.length === 0 ? (
        <Empty icon={<UsersThree size={26} />} title={t("social.coaching.noGroupsTitle")} body={t("social.coaching.noGroupsBody")} />
      ) : people.length === 0 ? (
        <Empty icon={<UsersThree size={26} />} title={t("social.coaching.nobodyTitle")} body={t("social.coaching.nobodyBody")} />
      ) : (
        <>
          {flagged > 0 && (
            <p className="mb-3 flex items-center gap-2 text-sm text-flame-text">
              <Warning size={16} aria-hidden /> {t("social.coaching.flagged", { count: String(flagged) })}
            </p>
          )}
          <ul className="card divide-y divide-line">
            {people.map((p) => (
              <li key={p.handle ?? p.display_name}>
                <Link to={`/groups/${p.groups[0].id}?tab=coach`} className="press flex items-center gap-3 px-4 py-3 hover:bg-surface-2/60">
                  <Avatar name={p.display_name || `@${p.handle}`} hue={p.avatar_hue} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <span className="truncate">{p.display_name || `@${p.handle}`}</span>
                      {p.attention && <Warning size={14} weight="fill" className="shrink-0 text-flame-text" aria-label={t("social.coaching.attention")} />}
                    </span>
                    <span className="block text-sm text-dim">
                      {t("social.coaching.week", {
                        days: String(p.this_week_days),
                        target: String(p.this_week_target),
                        streak: String(p.current_streak),
                        last: p.last_session ? t("social.coaching.last", { date: fmtMonthDay(p.last_session) }) : t("social.coaching.nothingYet"),
                      })}
                    </span>
                    <span className="block truncate text-xs text-dim">
                      {p.groups.map((g) => g.name).join(", ")}
                      {p.plan ? ` · ${t("social.coaching.plan", { name: p.plan.name, week: String(p.plan.week), weeks: String(p.plan.weeks) })}` : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
