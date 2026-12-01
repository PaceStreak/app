import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import { prefs } from "../lib/prefs";
import { useLibrary } from "../lib/queries";
import { LEVELS, STANDARD_LIFTS, standing, type StandardsSet } from "../lib/standards";
import type { RecordRow, WeighIn } from "../lib/types";
import { weight, type WeightUnit } from "../lib/units";
import { dailySeries } from "../lib/weight";
import { t, type MessageKey } from "../lib/i18n";
import { rich } from "../lib/i18n-rich";

const LEVEL_LABEL: Record<(typeof LEVELS)[number], MessageKey> = {
  Beginner: "progress.standards.level.beginner",
  Novice: "progress.standards.level.novice",
  Intermediate: "progress.standards.level.intermediate",
  Advanced: "progress.standards.level.advanced",
  Elite: "progress.standards.level.elite",
};

/**
 * Where the big four sit against published strength standards, at your
 * current bodyweight. Off until the person picks a table, private, and framed
 * as a rough guide - the levels are about the bar, never about the scale.
 */
export function Standards({ records, unit }: { records: RecordRow[]; unit: WeightUnit }) {
  const [set, setSet] = useState<StandardsSet | null>(prefs.standards());
  const lib = useLibrary();
  const weighs = useQuery({ queryKey: ["weigh-ins", 60], queryFn: () => { return api<WeighIn[]>("/weigh-ins?days=60"); }, enabled: set !== null });
  const series = dailySeries(weighs.data ?? []);
  const bodyweight = series.length ? series[series.length - 1].avg : null;
  const choose = (v: StandardsSet | null) => {
    prefs.setStandards(v);
    setSet(v);
  };

  if (set === null) {
    return (
      <div className="card p-4 text-sm">
        <p className="text-muted">
          {t("progress.standards.offer")}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => choose("men")}>
            {t("progress.standards.men")}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => choose("women")}>
            {t("progress.standards.women")}
          </button>
        </div>
      </div>
    );
  }

  const rows = STANDARD_LIFTS.map((id) => {
    const best = records.find((r) => r.kind === "e1rm" && r.subject === id);
    return { id, name: lib?.byId.get(id)?.name ?? id, best, s: best && bodyweight ? standing(id, best.value, bodyweight, set) : null };
  });

  return (
    <div className="card p-4">
      {!bodyweight ? (
        <p className="text-sm text-muted">
          {rich("progress.standards.needWeight", { weigh: (x) => <Link to="/body" className="underline">{x}</Link> })}
        </p>
      ) : (
        <ul className="space-y-4">
          {rows.map(({ id, name, best, s }) => (
            <li key={id}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{name}</span>
                <span className="num text-dim">{best ? t("progress.standards.best", { weight: weight(best.value, unit), ratio: String(s?.ratio.toFixed(2)) }) : t("progress.standards.notLogged")}</span>
              </div>
              {s && (
                <>
                  <div className="mt-1.5 grid grid-cols-5 gap-1" aria-hidden>
                    {LEVELS.map((l, i) => {
                      const reached = s.level != null && LEVELS.indexOf(s.level) >= i;
                      const current = s.next?.level === l;
                      return (
                        <span key={l} className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                          {(reached || current) && <span className="block h-full rounded-full bg-accent" style={{ width: reached ? "100%" : `${s.within * 100}%` }} />}
                        </span>
                      );
                    })}
                  </div>
                  <p className="mt-1 text-xs text-dim">
                    {s.level ? t(LEVEL_LABEL[s.level]) : t("progress.standards.below")}
                    {s.next ? t("progress.standards.next", { level: t(LEVEL_LABEL[s.next.level]), weight: weight(s.next.kg, unit) }) : t("progress.standards.top")}
                  </p>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-dim">
        {rich(
          "progress.standards.footer",
          {
            swap: (x) => (
              <button type="button" className="underline" onClick={() => choose(set === "men" ? "women" : "men")}>
                {x}
              </button>
            ),
            hide: (x) => (
              <button type="button" className="underline" onClick={() => choose(null)}>
                {x}
              </button>
            ),
          },
          { other: set === "men" ? t("progress.standards.womens") : t("progress.standards.mens") },
        )}
      </p>
    </div>
  );
}
