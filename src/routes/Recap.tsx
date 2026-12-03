import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { CalendarBlank, CaretLeft, CaretRight, Medal, Trophy } from "../components/phosphor";
import { ReflectionBox } from "../components/Reflection";
import { ShareWeekButton } from "../components/Share";
import { WeekDots } from "../components/WeekDots";
import { Empty, ErrorState, Loading, PageHeader, Section, Stat } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { addDays, fmtMonthDay, isDay, localToday, weekStart } from "../lib/dates";
import { useMe } from "../lib/session";
import type { Recap as RecapData } from "../lib/types";
import { t } from "../lib/i18n";
import { rich } from "../lib/i18n-rich";

/**
 * One week, summed up - the screen the Monday digest opens. Attendance only:
 * days against the target, the verdict, the streak, records against your own
 * history, badges. No tonnage, no distance totals, no calories, for the same
 * reason there is no leaderboard for them.
 */
export default function Recap() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const today = localToday(me.profile.timezone);
  const thisWeek = weekStart(today, me.profile.week_starts_on);
  // A hand-edited or cut-off link (?week=2026-1) falls back to last week.
  const asked = params.get("week");
  const week = weekStart(isDay(asked) ? asked : addDays(thisWeek, -7), me.profile.week_starts_on);
  const q = useQuery({
    queryKey: ["recap", week],
    queryFn: () => {
      return api<RecapData>(`/me/recap?week=${week}`);
    },
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });
  const go = (w: string) => setParams({ week: w }, { replace: true });
  const canNext = addDays(week, 7) <= thisWeek;
  const title = week === thisWeek ? t("recap.thisWeek") : week === addDays(thisWeek, -7) ? t("recap.lastWeek") : t("recap.weekOf", { date: fmtMonthDay(week) });

  return (
    <div>
      <PageHeader
        title={title}
        back="/progress"
        subtitle={t("recap.range", { from: fmtMonthDay(week), to: fmtMonthDay(addDays(week, 6)) })}
        action={
          <div className="flex gap-1">
            <button type="button" className="btn btn-ghost btn-icon" aria-label={t("recap.previous")} onClick={() => go(addDays(week, -7))}>
              <CaretLeft size={20} />
            </button>
            <button type="button" className="btn btn-ghost btn-icon" aria-label={t("recap.next")} disabled={!canNext} onClick={() => go(addDays(week, 7))}>
              <CaretRight size={20} />
            </button>
          </div>
        }
      />
      {q.isError ? (
        q.error instanceof ApiError && q.error.status === 404 ? (
          <Empty icon={<CalendarBlank size={26} />} title={t("recap.emptyTitle")} body={t("recap.emptyBody")} />
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        )
      ) : !q.data ? (
        <Loading rows={4} />
      ) : (
        <RecapBody recap={q.data} today={today} />
      )}
    </div>
  );
}

function RecapBody({ recap, today }: { recap: RecapData; today: string }) {
  const trend =
    recap.previous_days === null
      ? null
      : recap.days > recap.previous_days
        ? t("recap.trend.more", { count: recap.days - recap.previous_days })
        : recap.days < recap.previous_days
          ? t("recap.trend.fewer", { count: recap.previous_days - recap.days })
          : t("recap.trend.same");
  return (
    <>
      <div className="card p-5">
        <p className={`text-sm font-semibold ${recap.status === "kept" ? "text-accent-text" : "text-muted"}`}>{recap.verdict}</p>
        <p className="num mt-2 text-4xl font-semibold tracking-tight">
          {recap.days}
          <span className="text-lg font-normal text-dim">{t("recap.ofTarget", { count: recap.target })}</span>
        </p>
        <div className="mt-4">
          <WeekDots
            dots={Array.from({ length: 7 }, (_, i) => {
              const date = addDays(recap.week_start, i);
              return { date, trained: recap.trained_on.includes(date), today: date === today, future: date > today };
            })}
          />
        </div>
        {trend && <p className="mt-3 text-sm text-dim">{trend}</p>}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3">
        <Stat label={t("recap.sessions")} value={recap.sessions} />
        <Stat label={t("recap.streak")} value={t("recap.weeks", { weeks: String(recap.streak) })} sub={t("recap.best", { weeks: String(recap.longest) })} />
        <Stat label={t("recap.freezes")} value={recap.freezes_available} />
      </div>

      {recap.disciplines.length > 0 && (
        <Section title={t("recap.whatYouDid")}>
          <ul className="card divide-y divide-line">
            {recap.disciplines.map((d) => (
              <li key={d.id} className="flex items-center justify-between px-4 py-3">
                <span>{d.name}</span>
                <span className="num text-dim">{d.sessions}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(recap.records.length > 0 || recap.badges.length > 0) && (
        <Section title={t("recap.newThisWeek")}>
          <ul className="card divide-y divide-line">
            {recap.records.map((r) => (
              <li key={`${r.label}-${r.day}`} className="flex items-center gap-3 px-4 py-3">
                <Trophy size={18} className="text-accent-text" />
                <span className="flex-1">{r.label}</span>
                <span className="text-sm text-dim">{fmtMonthDay(r.day)}</span>
              </li>
            ))}
            {recap.badges.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                <Medal size={18} className="text-accent-text" />
                <span className="flex-1">{b.title}</span>
                {b.tier && <span className="text-sm text-dim capitalize">{b.tier}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <ReflectionBox week={recap.week_start} />
      <ShareWeekButton recap={recap} />

      <p className="mt-8 text-center text-sm text-dim">
        {rich(
          "recap.nextTarget",
          {
            log: (text) => (
              <Link to="/log" className="text-accent-text">
                {text}
              </Link>
            ),
          },
          { target: String(recap.this_week_target) },
        )}
      </p>
    </>
  );
}
