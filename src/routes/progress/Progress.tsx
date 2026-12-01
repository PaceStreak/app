import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { BarChart } from "../../components/BarChart";
import { MonthlyGoalCard } from "../../components/MonthlyGoal";
import { LoadCard } from "../../components/LoadCard";
import { Recovery } from "../../components/Recovery";
import { ShareGridButton } from "../../components/Share";
import { Heatmap, HeatLegend } from "../../components/Heatmap";
import { TickBox } from "../../components/Marker";
import { ArrowCounterClockwise, Barbell, CalendarCheck, CalendarStar, CaretDown, Medal, Scales, Snowflake, Sparkle, Trophy } from "../../components/phosphor";
import { toast } from "../../components/toast";
import { ErrorState, List, Loading, PageHeader, RowLink, Section, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { fmtMonthDay } from "../../lib/dates";
import { queryClient, useLibrary, useRestDays, useStats } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Chain } from "../../lib/types";
import { compact, fromKg, fromMetres } from "../../lib/units";
import { usePersistentState } from "../../lib/persist";
import { t, type MessageKey } from "../../lib/i18n";

interface ProgressData {
  weeks: {
    week_start: string;
    sessions: number;
    active_days: number;
    minutes: number;
    distance_km: number;
    tonnage_kg: number;
    sets: number;
    feel: number | null;
    target: number | null;
    status: string | null;
  }[];
  muscles: { id: string; name: string; last_7_days: number; weekly_avg_4w: number }[];
}

type Metric = "days" | "minutes" | "distance" | "volume";

const METRIC_TITLE: Record<Metric, MessageKey> = {
  days: "progress.week.chart.days",
  minutes: "progress.week.chart.minutes",
  distance: "progress.week.chart.distance",
  volume: "progress.week.chart.volume",
};

export default function Progress() {
  const me = useMe();
  const stats = useStats();
  const restDays = useRestDays();
  const [range, setRange] = usePersistentState<number>("progress.range", 12);
  const [metric, setMetric] = usePersistentState<Metric>("progress.metric", "days", ["days", "minutes", "distance", "volume"]);
  const progress = useQuery({
    queryKey: ["progress", range],
    queryFn: () => { return api<ProgressData>(`/me/progress?weeks=${range}`); },
  });

  if (!stats.data && stats.isError) return <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />;
  const s = stats.data;
  const wu = me.profile.weight_unit;
  const du = me.profile.distance_unit;

  const weeks = progress.data?.weeks ?? [];
  const bars = weeks.map((w) => {
    const label = fmtMonthDay(w.week_start);
    const current = w.status === "open";
    switch (metric) {
      case "days":
        return { key: w.week_start, label, value: w.active_days, display: t("progress.week.daysOf", { days: String(w.active_days), target: String(w.target ?? "?") }), dim: current };
      case "minutes":
        return { key: w.week_start, label, value: w.minutes, display: t("progress.week.hours", { hours: String(Math.round(w.minutes / 6) / 10) }), dim: current };
      case "distance": {
        const v = fromMetres(w.distance_km * 1000, du);
        return { key: w.week_start, label, value: v, display: `${v.toFixed(1)} ${du}`, dim: current };
      }
      case "volume": {
        const v = fromKg(w.tonnage_kg, wu);
        return { key: w.week_start, label, value: v, display: `${compact(v)} ${wu}`, dim: current };
      }
    }
  });
  const targetNow = s?.chains[0]?.target ?? null;

  return (
    <div>
      <PageHeader title={t("progress.title")} subtitle={t("progress.subtitle")} />
      {!s ? (
        <Loading rows={4} />
      ) : (
        <>
          <div className="grid grid-cols-3 divide-x divide-line border-y border-line">
            {(
              [
                ["progress.totals.sessions", compact(s.totals.sessions)],
                ["progress.totals.days", compact(s.totals.active_days)],
                ["progress.totals.hours", compact(s.totals.hours)],
              ] satisfies [MessageKey, string][]
            ).map(([label, value]) => (
              <div key={label} className="px-3 py-3 first:pl-0">
                <p className="text-sm text-dim">{t(label)}</p>
                <p className="num mt-0.5 text-[2rem] leading-none font-extrabold">{value}</p>
              </div>
            ))}
          </div>

          <nav className="mt-4 flex flex-wrap gap-2" aria-label={t("progress.goTo")}>
            {(
              [
                ["/recap", "progress.links.recap"],
                ["/records", "progress.links.records"],
                ["/achievements", "progress.links.achievements"],
                ...(s.gamification_enabled ? ([["/progress/xp", "progress.links.xp"]] satisfies [string, MessageKey][]) : []),
                ["/body", "progress.links.body"],
              ] satisfies [string, MessageKey][]
            ).map(([to, label]) => (
              <Link key={to} to={to} className="chip press h-9 px-4 text-sm hover:text-ink">
                {t(label)}
              </Link>
            ))}
          </nav>

          <div className="mt-4">
            <MonthlyGoalCard />
          </div>

          <div className="progress-cols">

          <Section title={t("progress.streaks")} className="scroll-mt-20" action={<Link to="/settings/training" className="text-sm font-semibold text-accent-text">{t("progress.streaks.manage")}</Link>}>
            <div id="streaks" className="space-y-3">
              {s.chains.map((c) => (
                <ChainCard key={c.id} chain={c} repairAvailable={s.repair_available} />
              ))}
              <StreakRules />
            </div>
          </Section>

          <Section title={t("progress.grid")} action={<ShareGridButton days={s.heatmap} today={s.today} weekStartsOn={s.week_starts_on} activeDays={s.totals.active_days} longest={s.chains[0]?.longest ?? 0} />}>
            <div className="ruled">
              <div className="-mx-4 overflow-x-auto px-4">
                <div className="min-w-[640px]">
                  <Heatmap days={s.heatmap} weeks={s.chains[0]?.weeks} today={s.today} weekStartsOn={s.week_starts_on} span={53} plannedDays={s.training_days} pauses={s.pauses ?? []} restDays={restDays.data ?? []} />
                </div>
              </div>
              <div className="mt-3">
                <HeatLegend planned={Boolean(s.training_days)} paused={(s.pauses ?? []).length > 0} rested={(restDays.data ?? []).length > 0} />
              </div>
            </div>
          </Section>

          <Section
            title={t("progress.week.title")}
            action={
              <select className="input h-9 min-h-0 w-auto py-0 text-sm" value={range} onChange={(e) => setRange(Number(e.target.value))} aria-label={t("progress.week.range")}>
                <option value={12}>{t("progress.week.range12")}</option>
                <option value={26}>{t("progress.week.range26")}</option>
                <option value={52}>{t("progress.week.range52")}</option>
              </select>
            }
          >
            <div className="ruled">
              <Segmented
                label={t("progress.week.measure")}
                value={metric}
                onChange={setMetric}
                options={[
                  { value: "days", label: t("progress.week.metric.days") },
                  { value: "minutes", label: t("progress.week.metric.minutes") },
                  { value: "distance", label: t("progress.week.metric.distance") },
                  { value: "volume", label: t("progress.week.metric.volume") },
                ]}
              />
              <div className="mt-5">
                {progress.isLoading ? (
                  <div className="skeleton h-36" />
                ) : progress.isError ? (
                  <ErrorState error={progress.error} onRetry={() => void progress.refetch()} />
                ) : (
                  <BarChart
                    title={t(METRIC_TITLE[metric])}
                    bars={bars}
                    target={metric === "days" ? targetNow : null}
                    targetLabel={metric === "days" ? targetNow != null ? t("progress.week.target", { count: targetNow }) : undefined : undefined}
                  />
                )}
              </div>
              {metric === "volume" && <p className="mt-3 text-sm text-dim">{t("progress.week.volumeNote")}</p>}
            </div>
          </Section>

          {weeks.some((w) => w.feel) && (
            <Section title={t("progress.feel.title")}>
              <div className="ruled">
                <BarChart
                  title={t("progress.feel.chart")}
                  bars={weeks.map((w) => ({ key: w.week_start, label: fmtMonthDay(w.week_start), value: w.feel ?? 0, display: w.feel ? `${w.feel} / 5` : t("progress.feel.none") }))}
                />
                <p className="mt-3 text-sm text-dim">{t("progress.feel.note")}</p>
              </div>
            </Section>
          )}

          {progress.data && progress.data.muscles.some((m) => m.weekly_avg_4w > 0) && <Muscles muscles={progress.data.muscles} />}
          {s && <Recovery today={s.today} />}
          {s && <LoadCard today={s.today} />}
          </div>

          <Section title={t("progress.more")}>
            <List>
              <RowLink to="/recap" icon={<CalendarCheck size={20} />} title={t("progress.links.recap")} detail={t("progress.more.recap")} />
              <RowLink to="/recap/month" icon={<Barbell size={20} />} title={t("progress.more.month")} detail={t("progress.more.monthDetail")} />
              <RowLink to="/review" icon={<CalendarStar size={20} />} title={t("progress.more.year")} detail={t("progress.more.yearDetail")} />
              <RowLink to="/records" icon={<Trophy size={20} />} title={t("progress.records.title")} detail={t("progress.more.recordsDetail", { count: String(s.totals.records) })} />
              <RowLink to="/achievements" icon={<Medal size={20} />} title={t("progress.links.achievements")} />
              {s.gamification_enabled && <RowLink to="/progress/xp" icon={<Sparkle size={20} />} title={t("progress.links.xp")} detail={t("progress.more.xpDetail", { level: String(s.level.level), title: s.level.title })} />}
              <RowLink to="/body" icon={<Scales size={20} />} title={t("progress.links.body")} detail={t("progress.more.bodyDetail")} />
              <RowLink to="/exercises" icon={<Barbell size={20} />} title={t("progress.more.exercises")} />
            </List>
          </Section>
        </>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<string, MessageKey> = {
  kept: "progress.chain.status.kept",
  frozen: "progress.chain.status.frozen",
  repaired: "progress.chain.status.repaired",
  missed: "progress.chain.status.missed",
  open: "progress.chain.status.open",
  paused: "progress.chain.status.paused",
};
// A status this build doesn't know yet (a newer API) shows as it was sent.
const statusLabel = (status: string) => (STATUS_LABEL[status] ? t(STATUS_LABEL[status]) : status);

function ChainCard({ chain, repairAvailable }: { chain: Chain; repairAvailable: boolean }) {
  const lib = useLibrary();
  const [busy, setBusy] = useState(false);
  const repair = async () => {
    if (!chain.repairable_week) return;
    setBusy(true);
    try {
      await api(`/chains/${chain.id}/repair`, { body: { week_start: chain.repairable_week } });
      toast.success(t("progress.chain.repaired"));
      await queryClient.invalidateQueries({ queryKey: ["stats"] });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ruled">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{chain.name === "Everything" ? t("progress.chain.training") : chain.name}</p>
          <p className="text-sm text-dim">{t("progress.chain.target", { count: chain.target })}</p>
        </div>
        <div className="text-right">
          <p className="num text-[2rem] leading-none font-extrabold text-flame-text">
            {chain.current}
            <span className="ml-1 text-sm font-semibold text-muted">{t("progress.chain.wk")}</span>
          </p>
          <p className="text-xs text-dim">{t("progress.chain.best", { best: String(chain.longest) })}</p>
        </div>
      </div>
      <ol className="mt-4 grid grid-cols-[repeat(26,minmax(0,1fr))] gap-[3px]" aria-label={t("progress.chain.last26")}>
        {/* Always 26 wide: weeks before the history starts are faint
            placeholders, so a new streak isn't one stretched box. */}
        {Array.from({ length: Math.max(0, 26 - chain.weeks.length) }, (_, i) => (
          <li key={`pad${i}`} className="week-mark is-none" aria-hidden />
        ))}
        {chain.weeks.map((w) => (
          <li key={w.week_start} className={`week-mark is-${w.status}`} title={t("progress.chain.weekTitle", { date: fmtMonthDay(w.week_start), status: statusLabel(w.status), days: String(w.days), target: String(w.target) })}>
            <span className="sr-only">
              {t("progress.chain.weekSr", { date: fmtMonthDay(w.week_start), status: statusLabel(w.status), days: String(w.days), target: String(w.target) })}
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-dim">
        <span className="flex items-center gap-1.5">
          <Snowflake size={14} /> {t("progress.chain.freezes", { count: chain.freezes_available })}
        </span>
      </div>
      {chain.requirements.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm" aria-label={t("progress.chain.requirements")}>
          {chain.requirements.map((r, i) => {
            const met = r.done >= r.days;
            return (
              <li key={i} className="flex items-center gap-2">
                <TickBox done={met} size={16} />
                <span className={met ? "" : "text-muted"}>
                  {t("progress.chain.requirement", { disciplines: r.disciplines.map((d) => lib?.discipline(d)?.name ?? d).join(t("progress.chain.or")), done: String(r.done), days: String(r.days) })}
                  <span className="sr-only">{met ? t("progress.chain.met") : t("progress.chain.notMet")}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <dl className="mt-3 grid grid-cols-3 divide-x divide-line border-y border-line text-center" aria-label={t("progress.chain.consistency")}>
        {(
          [
            ["progress.chain.weeks4", chain.consistency],
            ["progress.chain.weeks12", chain.consistency_12],
            ["progress.chain.weeks52", chain.consistency_52],
          ] satisfies [MessageKey, number][]
        ).map(([label, value]) => (
          <div key={label} className="px-2 py-2">
            <dt className="text-xs text-dim">{t(label)}</dt>
            <dd className="num text-lg font-semibold">{value}%</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-xs text-dim">{t("progress.chain.consistencyNote")}</p>
      {chain.repairable_week && repairAvailable && (
        <button type="button" className="btn btn-secondary btn-sm mt-4" disabled={busy} onClick={repair}>
          <ArrowCounterClockwise size={16} /> {t("progress.chain.repair", { date: fmtMonthDay(chain.repairable_week) })}
        </button>
      )}
    </div>
  );
}

function StreakRules() {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-y border-line py-3">
      <button type="button" className="flex w-full items-center justify-between gap-3 text-left text-sm font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("progress.rules.title")}
        <CaretDown size={14} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="mt-3 space-y-2 text-sm text-muted">
          <li>{t("progress.rules.weeks")}</li>
          <li>{t("progress.rules.current")}</li>
          <li>{t("progress.rules.freeze")}</li>
          <li>{t("progress.rules.repair")}</li>
          <li>{t("progress.rules.target")}</li>
        </ul>
      )}
    </div>
  );
}

function Muscles({ muscles }: { muscles: ProgressData["muscles"] }) {
  const rows = [...muscles].sort((a, b) => b.weekly_avg_4w - a.weekly_avg_4w);
  const max = Math.max(22, ...rows.map((m) => m.weekly_avg_4w));
  return (
    <Section title={t("progress.muscles.title")}>
      <div className="ruled">
        <p className="mb-4 text-sm text-dim">{t("progress.muscles.note")}</p>
        <ul className="space-y-2.5">
          {rows.filter((m) => m.weekly_avg_4w > 0).map((m) => (
            <li key={m.id} className="grid grid-cols-[96px_1fr_40px] items-center gap-3 text-sm">
              <span className="truncate text-muted">{m.name}</span>
              <span className="muscle-track">
                <span className="muscle-band" style={{ left: `${(10 / max) * 100}%`, width: `${(10 / max) * 100}%` }} />
                <span className="muscle-fill" style={{ width: `${(m.weekly_avg_4w / max) * 100}%` }} />
              </span>
              <span className="num text-right">{m.weekly_avg_4w}</span>
            </li>
          ))}
        </ul>
        {rows.some((m) => m.weekly_avg_4w === 0) && (
          <p className="mt-4 text-sm text-muted">
            {t("progress.muscles.none", { muscles: rows.filter((m) => m.weekly_avg_4w === 0).map((m) => m.name.toLowerCase()).join(", ") })}
          </p>
        )}
      </div>
    </Section>
  );
}
