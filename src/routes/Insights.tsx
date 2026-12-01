import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Lightbulb, Lock } from "../components/phosphor";
import { Empty, ErrorState, Loading, PageHeader, Section } from "../components/ui";
import { api } from "../lib/api";
import { t, type MessageKey } from "../lib/i18n";
import type { Insights as InsightsData } from "../lib/types";

/** What to log for more patterns, and where. Only the ones still thin. */
const SOURCES: { key: string; label: MessageKey; to: string }[] = [
  { key: "mood", label: "insights.source.mood", to: "/journal" },
  { key: "sleep", label: "insights.source.sleep", to: "/" },
  { key: "sleep_hours", label: "insights.source.sleepHours", to: "/body" },
  { key: "kcal", label: "insights.source.food", to: "/food" },
  { key: "habits", label: "insights.source.habits", to: "/habits" },
  { key: "trained", label: "nav.log", to: "/log" },
];
const ENOUGH = 30;

export default function Insights() {
  const q = useQuery({ queryKey: ["insights"], queryFn: () => { return api<InsightsData>("/insights"); }, staleTime: 10 * 60_000 });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const data = q.data;
  const thin = data ? SOURCES.filter((s) => (data.coverage[s.key] ?? 0) < ENOUGH) : [];

  return (
    <div>
      <PageHeader
        title={t("insights.title")}
        back="/you"
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            <Lock size={14} aria-hidden /> {t("insights.subtitle")}
          </span>
        }
      />
      {!data ? (
        <Loading />
      ) : data.insights.length === 0 ? (
        <Empty
          icon={<Lightbulb size={26} />}
          title={t("insights.empty.title")}
          body={t("insights.empty.body")}
        />
      ) : (
        <Section title={t("insights.window", { days: String(data.window_days) })}>
          <ul className="space-y-3">
            {data.insights.map((i) => (
              <li key={`${i.driver}:${i.outcome}`} className="card p-4">
                <p className="text-[1.05rem] leading-snug">{i.text}</p>
                <p className="mt-2 text-sm text-dim">
                  {t("insights.compared", { high: String(i.days_high), low: String(i.days_low) })}
                </p>
              </li>
            ))}
          </ul>
          <p className="field-hint">{t("insights.caveat")}</p>
        </Section>
      )}
      {thin.length > 0 && (
        <Section title={t("insights.more")}>
          <ul className="card divide-y divide-line">
            {thin.map((s) => (
              <li key={s.key}>
                <Link to={s.to} className="press flex items-center justify-between px-4 py-3">
                  <span>{t(s.label)}</span>
                  <span className="num text-sm text-dim">
                    {t("insights.coverage", { have: String(data?.coverage[s.key] ?? 0), need: String(ENOUGH) })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
