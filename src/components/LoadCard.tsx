import { useMemo } from "react";
import { fmtMonthDay } from "../lib/dates";
import { trainingLoad } from "../lib/load";
import { useWorkouts } from "../lib/queries";
import { BarChart } from "./BarChart";
import { Section } from "./ui";
import { t, type MessageKey } from "../lib/i18n";

const STATE = {
  new: { title: "charts.load.new", body: "charts.load.newBody" },
  easing: { title: "charts.load.easing", body: "charts.load.easingBody" },
  steady: { title: "charts.load.steady", body: "charts.load.steadyBody" },
  building: { title: "charts.load.building", body: "charts.load.buildingBody" },
  spike: { title: "charts.load.spike", body: "charts.load.spikeBody" },
} as const satisfies Record<string, { title: MessageKey; body: MessageKey }>;

/**
 * Training load: minutes x effort per week, and this week against the last
 * four. It's for spotting sudden jumps, not for chasing a bigger number, so
 * it has no target, no record and no leaderboard.
 */
export function LoadCard({ today }: { today: string }) {
  const workouts = useWorkouts();
  const load = useMemo(() => (workouts ? trainingLoad(workouts, today) : null), [workouts, today]);
  if (!load || load.weeks.every((w) => w.load === 0)) return null;
  const state = STATE[load.state];
  const current = load.weeks.length - 1;
  return (
    <Section title={t("charts.load.title")}>
      <div id="load" className="card p-4">
        <p className="font-semibold">{t(state.title)}</p>
        <p className="text-sm text-muted">
          {t(state.body)}
          {load.ratio != null && t("charts.load.ratio", { pct: String(Math.round(load.ratio * 100)) })}
        </p>
        <div className="mt-4">
          <BarChart
            title={t("charts.load.chart")}
            bars={load.weeks.map((w, i) => ({ key: w.start, label: fmtMonthDay(w.start), value: w.load, display: t("charts.load.value", { load: String(w.load) }), dim: i === current }))}
            target={load.chronic || null}
            targetLabel={t("charts.load.average")}
          />
        </div>
        <p className="mt-3 text-xs text-dim">{t("charts.load.note")}</p>
      </div>
    </Section>
  );
}
