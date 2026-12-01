import { useMemo } from "react";
import { useLibrary, useWorkouts } from "../lib/queries";
import { muscleRecovery } from "../lib/training";
import { Section } from "./ui";
import { t } from "../lib/i18n";

const STATES = [
  { max: 1, label: "log.recovery.justWorked", cls: "bg-accent text-accent-ink" },
  { max: 3, label: "log.recovery.recovering", cls: "bg-accent-soft text-ink" },
  { max: Infinity, label: "log.recovery.fresh", cls: "bg-surface-2 text-muted" },
] as const;

/**
 * A rough recovery map: each muscle by how long since it last did primary
 * work, with this week's hard sets. It says what was trained when - not how
 * recovered anyone is; sleep, food and soreness decide that, and the copy
 * says so.
 */
export function Recovery({ today }: { today: string }) {
  const lib = useLibrary();
  const workouts = useWorkouts();
  const map = useMemo(() => (lib && workouts ? muscleRecovery(workouts, lib.byId, today) : null), [lib, workouts, today]);
  if (!lib || !map || map.size === 0) return null;
  const muscles = Object.entries(lib.lib.muscles).sort(([a], [b]) => (map.get(a)?.daysSince ?? 999) - (map.get(b)?.daysSince ?? 999));
  return (
    <Section title={t("log.recovery.title")}>
      <div className="card p-4">
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {muscles.map(([id, name]) => {
            const m = map.get(id);
            const state = m ? STATES.find((s) => s.max >= m.daysSince)! : null;
            return (
              <li key={id} className={`rounded-md px-3 py-2 ${state ? state.cls : "bg-surface-2 text-dim"}`}>
                <span className="block truncate text-sm font-medium">{name}</span>
                <span className="num block text-xs opacity-80">
                  {!m ? t("log.recovery.never") : m.daysSince === 0 ? t("log.recovery.today") : m.daysSince === 1 ? t("log.recovery.yesterday") : t("log.recovery.daysAgo", { days: String(m.daysSince) })}
                  {m && m.sets7 > 0 ? t("log.recovery.sets", { sets: String(m.sets7) }) : ""}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex flex-wrap gap-3 text-xs text-dim" aria-hidden>
          {STATES.map((s) => (
            <span key={s.label} className="flex items-center gap-1.5">
              <span className={`inline-block size-3 rounded ${s.cls}`} /> {t(s.label)}
            </span>
          ))}
        </div>
        <p className="mt-3 text-xs text-dim">{t("log.recovery.note")}</p>
      </div>
    </Section>
  );
}
