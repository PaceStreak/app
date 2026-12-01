import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, errorText } from "../lib/api";
import { queryClient } from "../lib/queries";
import { CalendarBlank, Minus, Plus } from "./phosphor";
import { toast } from "./toast";
import { t } from "../lib/i18n";

interface Goal {
  month: string;
  goal: number | null;
  done: number;
  days_in_month: number;
  days_left: number;
  reachable: boolean;
}

/** A private target of active days for this month. Never ranked, never in
 * the streak - a shape for a quiet month. */
export function MonthlyGoalCard() {
  const q = useQuery({ queryKey: ["monthly-goal"], queryFn: () => { return api<Goal>("/me/monthly-goal"); } });
  const [editing, setEditing] = useState<number | null>(null);
  if (!q.data) return null;
  const g = q.data;
  const name = new Date(`${g.month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "long", timeZone: "UTC" });
  const save = async (days: number | null) => {
    try {
      if (days == null) await api(`/me/monthly-goal/${g.month}`, { method: "DELETE" });
      else await api("/me/monthly-goal", { method: "PUT", body: { month: g.month, days } });
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["monthly-goal"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  if (editing != null) {
    return (
      <section className="ruled" aria-label={t("today.monthGoal.label", { month: name })}>
        <p className="font-semibold">{t("today.monthGoal.editTitle", { month: name })}</p>
        <div className="mt-3 flex items-center justify-between rounded-md bg-surface-2 p-3">
          <button type="button" className="btn btn-secondary btn-icon" aria-label={t("today.monthGoal.fewer")} onClick={() => setEditing(Math.max(1, editing - 1))}>
            <Minus size={16} />
          </button>
          <span className="num text-3xl font-semibold" aria-live="polite">
            {editing}
          </span>
          <button type="button" className="btn btn-secondary btn-icon" aria-label={t("today.monthGoal.more")} onClick={() => setEditing(Math.min(g.days_in_month, editing + 1))}>
            <Plus size={16} />
          </button>
        </div>
        <div className="mt-3 flex gap-2">
          {g.goal != null && (
            <button type="button" className="btn btn-ghost" onClick={() => void save(null)}>
              {t("today.monthGoal.remove")}
            </button>
          )}
          <button type="button" className="btn btn-secondary flex-1" onClick={() => setEditing(null)}>
            {t("today.monthGoal.cancel")}
          </button>
          <button type="button" className="btn btn-primary flex-1" onClick={() => void save(editing)}>
            {t("today.monthGoal.save")}
          </button>
        </div>
      </section>
    );
  }

  if (g.goal == null) {
    return (
      <button type="button" className="ruled press flex w-full items-center gap-3 pb-1 text-left" onClick={() => setEditing(Math.min(12, g.days_in_month))}>
        <CalendarBlank size={22} className="text-dim" aria-hidden />
        <span className="flex-1">
          <span className="block font-semibold">{t("today.monthGoal.set", { month: name })}</span>
          <span className="block text-sm text-dim">
            {t("today.monthGoal.soFar", { count: g.done })}
          </span>
        </span>
      </button>
    );
  }

  const pct = Math.min(100, (g.done / g.goal) * 100);
  const met = g.done >= g.goal;
  return (
    <section className="ruled" aria-label={t("today.monthGoal.label", { month: name })}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold">{name}</p>
        <button type="button" className="text-sm font-semibold text-accent-text" onClick={() => setEditing(g.goal)}>
          {t("today.monthGoal.edit")}
        </button>
      </div>
      <p className="num mt-1 text-2xl font-semibold tracking-tight">
        {g.done}
        <span className="text-base font-normal text-dim"> {t("today.monthGoal.of", { goal: String(g.goal) })}</span>
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={g.goal} aria-valuenow={g.done} aria-label={t("today.monthGoal.progress", { done: String(g.done), goal: String(g.goal) })}>
        <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm text-dim">
        {met ? t("today.monthGoal.met") : g.reachable ? t("today.monthGoal.toGo", { left: String(g.goal - g.done), days: String(g.days_left) }) : t("today.monthGoal.outOfReach")}
      </p>
    </section>
  );
}
