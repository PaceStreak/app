import { useQuery } from "@tanstack/react-query";
import { BarChart } from "../../components/BarChart";
import { ErrorState, Loading, PageHeader, Section } from "../../components/ui";
import { api } from "../../lib/api";
import { fmtMonthDay, localToday, relativeDay } from "../../lib/dates";
import type { LevelInfo } from "../../lib/types";
import { t, type MessageKey } from "../../lib/i18n";

interface XpData {
  level: LevelInfo;
  by_source: Record<string, number>;
  season_xp: number;
  recent: { source: string; amount: number; date: string }[];
  weekly: [string, number][];
}

const SOURCES: Record<string, { label: MessageKey; why: MessageKey }> = {
  training_day: { label: "progress.xp.source.trainingDay", why: "progress.xp.source.trainingDayWhy" },
  kept_week: { label: "progress.xp.source.keptWeek", why: "progress.xp.source.keptWeekWhy" },
  milestone: { label: "progress.xp.source.milestone", why: "progress.xp.source.milestoneWhy" },
  detail: { label: "progress.xp.source.detail", why: "progress.xp.source.detailWhy" },
  second_session: { label: "progress.xp.source.secondSession", why: "progress.xp.source.secondSessionWhy" },
  pr: { label: "progress.xp.source.pr", why: "progress.xp.source.prWhy" },
  achievement: { label: "progress.xp.source.achievement", why: "progress.xp.source.achievementWhy" },
  habit_day: { label: "progress.xp.source.habitDay", why: "progress.xp.source.habitDayWhy" },
  habit_week: { label: "progress.xp.source.habitWeek", why: "progress.xp.source.habitWeekWhy" },
  quest: { label: "progress.xp.source.quest", why: "progress.xp.source.questWhy" },
};

export default function Xp() {
  const q = useQuery({ queryKey: ["xp"], queryFn: () => { return api<XpData>("/me/xp"); } });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const total = d ? Object.values(d.by_source).reduce((a, b) => a + b, 0) || 1 : 1;
  return (
    <div>
      <PageHeader title={t("progress.xp.title")} back="/progress" />
      {!d ? (
        <Loading />
      ) : (
        <>
          <div className="card-raised p-5">
            <p className="text-sm text-dim">{t("progress.xp.level", { level: String(d.level.level) })}</p>
            <p className="text-3xl font-semibold tracking-tight">{d.level.title}</p>
            <div className="mt-4 h-2.5 rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={d.level.level_span} aria-valuenow={d.level.into_level} aria-label={t("progress.xp.toNextLabel")}>
              <div className="h-full rounded-full bg-accent" style={{ width: `${(d.level.into_level / d.level.level_span) * 100}%` }} />
            </div>
            <p className="num mt-2 text-sm text-muted">
              {t("progress.xp.summary", { toNext: String(d.level.to_next), next: String(d.level.level + 1), total: String(d.level.total_xp), season: String(d.season_xp) })}
            </p>
          </div>

          <Section title={t("progress.xp.sources")}>
            <p className="mb-4 text-[0.95rem] text-muted">{t("progress.xp.sourcesIntro")}</p>
            <ul className="card divide-y divide-line">
              {Object.entries(SOURCES)
                .filter(([k]) => d.by_source[k])
                .sort((a, b) => (d.by_source[b[0]] ?? 0) - (d.by_source[a[0]] ?? 0))
                .map(([k, meta]) => (
                  <li key={k} className="px-4 py-3.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium">{t(meta.label)}</span>
                      <span className="num text-sm text-muted">{t("progress.xp.amount", { xp: String(d.by_source[k]) })}</span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-surface-3">
                      <div className="h-full rounded-full bg-[var(--chart)]" style={{ width: `${((d.by_source[k] ?? 0) / total) * 100}%` }} />
                    </div>
                    <p className="mt-1.5 text-sm text-dim">{t(meta.why)}</p>
                  </li>
                ))}
            </ul>
          </Section>

          {d.weekly.length > 1 && (
            <Section title={t("progress.xp.weekly")}>
              <div className="card p-4">
                <BarChart title={t("progress.xp.perWeek")} bars={d.weekly.map(([w, v]) => ({ key: w, label: fmtMonthDay(w), value: v, display: t("progress.xp.amount", { xp: String(v) }) }))} />
              </div>
            </Section>
          )}

          <Section title={t("progress.xp.recent")}>
            <ul className="card divide-y divide-line">
              {d.recent.slice(0, 15).map((r, i) => (
                <li key={i} className="flex items-center justify-between px-4 py-3 text-sm">
                  <span>{SOURCES[r.source] ? t(SOURCES[r.source].label) : r.source}</span>
                  <span className="num text-dim">
                    +{r.amount} · {relativeDay(r.date, localToday())}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}
