import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Barbell, CaretLeft, CaretRight } from "../components/phosphor";
import { Empty, ErrorState, Loading, PageHeader, Section, Stat } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { localToday } from "../lib/dates";
import { useMe } from "../lib/session";
import type { MonthRecap as MonthData } from "../lib/types";
import { weight } from "../lib/units";
import { t } from "../lib/i18n";
import { signed } from "../lib/weight";

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

function shift(month: string, by: number): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

/**
 * A month of lifting against your own history: each main lift's best this
 * month next to its best before it. Like the weekly recap, no volume - the
 * point is getting a little better, not bigger totals.
 */
export default function MonthRecap() {
  const me = useMe();
  const wu = me.profile.weight_unit;
  const [params, setParams] = useSearchParams();
  const today = localToday(me.profile.timezone);
  const thisMonth = today.slice(0, 7);
  // Early in a month, last month is the one with something to say.
  const month = params.get("month") ?? (Number(today.slice(8)) > 7 ? thisMonth : shift(thisMonth, -1));
  const q = useQuery({
    queryKey: ["month-recap", month],
    queryFn: () => {
      return api<MonthData>(`/me/recap/month?month=${month}`);
    },
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });
  const go = (m: string) => setParams({ month: m }, { replace: true });
  const d = q.data;

  return (
    <div>
      <PageHeader
        title={monthName(month)}
        back="/progress"
        subtitle={t("recap.month.subtitle")}
        action={
          <div className="flex gap-1">
            <button type="button" className="btn btn-ghost btn-icon" aria-label={t("recap.month.previous")} onClick={() => go(shift(month, -1))}>
              <CaretLeft size={20} />
            </button>
            <button type="button" className="btn btn-ghost btn-icon" aria-label={t("recap.month.next")} disabled={month >= thisMonth} onClick={() => go(shift(month, 1))}>
              <CaretRight size={20} />
            </button>
          </div>
        }
      />
      {q.isError && q.error instanceof ApiError && q.error.status === 404 ? (
        <Empty icon={<Barbell size={26} />} title={t("recap.month.emptyTitle")} body={t("recap.month.emptyBody")} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <Loading />
      ) : (
        <>
          <div className="card mt-4 grid grid-cols-3 gap-4 p-4">
            <Stat label={t("recap.month.daysTrained")} value={d.active_days} />
            <Stat label={t("recap.month.weeksKept")} value={`${d.weeks_kept}/${d.weeks}`} />
            <Stat label={t("recap.month.records")} value={d.records} />
          </div>
          {!d.complete && <p className="mt-2 text-sm text-dim">{t("recap.month.incomplete")}</p>}

          {d.lifts.length > 0 ? (
            <Section title={t("recap.month.lifts")}>
              <ul className="card divide-y divide-line">
                {d.lifts.map((l) => (
                  <li key={l.exercise_id}>
                    <Link to={`/exercises/${encodeURIComponent(l.exercise_id)}`} className="press flex items-center gap-3 px-4 py-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{l.name}</span>
                        <span className="block text-sm text-dim">
                          {t("recap.month.liftLine", { count: l.sessions, best: weight(l.best_e1rm, wu) })}
                        </span>
                      </span>
                      <span className="num shrink-0 text-right text-sm">
                        {l.change_pct == null ? (
                          <span className="text-dim">{t("recap.month.first")}</span>
                        ) : (
                          <>
                            <span className={`block font-semibold ${l.change_pct > 0 ? "text-accent-text" : ""}`}>{signed(l.change_pct)}%</span>
                            <span className="block text-xs text-dim">{t("recap.month.versus", { weight: weight(l.previous_best!, wu) })}</span>
                          </>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-dim">{t("recap.month.liftsHint")}</p>
            </Section>
          ) : (
            <p className="mt-6 text-muted">{t("recap.month.noLifts")}</p>
          )}

          {(d.steadiest || d.pr_streak > 0) && (
            <Section title={t("recap.month.noticing")}>
              <ul className="card space-y-2 p-4 text-sm">
                {d.steadiest && <li>{t("recap.month.steadiest", { name: d.steadiest })}</li>}
                {d.pr_streak > 0 && <li>{t("recap.month.prStreak", { count: d.pr_streak })}</li>}
              </ul>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
