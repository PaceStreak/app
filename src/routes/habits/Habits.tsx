import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { AddHabit } from "../../components/HabitForm";
import { HabitImport, importHint } from "../../components/HabitImport";
import { HabitOrder } from "../../components/HabitOrder";
import { HabitRoutines } from "../../components/HabitRoutines";
import { HabitRow } from "../../components/HabitRow";
import { Fire, Plus, Sparkle } from "../../components/phosphor";
import { Empty, ErrorState, Loading, PageHeader, Section } from "../../components/ui";
import { api } from "../../lib/api";
import { localToday } from "../../lib/dates";
import { TIMES } from "../../lib/habits";
import { useHabitCatalog, useHabits, useStats } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Habit } from "../../lib/types";
import { t } from "../../lib/i18n";

/**
 * Every habit, grouped by when in the day it happens, each doable from here.
 * The list starts empty on purpose: a few habits chosen well beat a screen
 * of defaults nobody picked.
 */
export default function Habits() {
  const me = useMe();
  const today = localToday(me.profile.timezone);
  const habits = useHabits();
  const stats = useStats();
  const catalog = useHabitCatalog();
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const archived = useQuery({ queryKey: ["habits", "archived"], queryFn: () => { return api<Habit[]>("/habits?archived=true"); }, enabled: showArchived });

  if (habits.isError && !habits.data) return <ErrorState error={habits.error} onRetry={() => void habits.refetch()} />;
  const list = habits.data ?? [];
  const breaking = list.filter((h) => h.kind === "quit");
  const doing = list.filter((h) => h.kind !== "quit");
  const life = stats.data?.life;

  return (
    <div>
      <PageHeader
        title={t("habits.list.title")}
        back="/you"
        subtitle={t("habits.list.subtitle")}
        action={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>
            <Plus size={16} /> {t("habits.list.add")}
          </button>
        }
      />

      {life && (
        <Link to="/settings/training#life" className="press card mt-4 flex items-center gap-3 p-4">
          <Fire size={24} weight="fill" className="shrink-0 text-flame" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{t("habits.list.life", { count: life.current, n: String(life.current) })}</span>
            <span className="block text-sm text-dim">
              {t("habits.list.lifeWeek", { days: String(life.this_week_days), target: String(life.target) })}
            </span>
          </span>
        </Link>
      )}

      {!habits.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty
          icon={<Sparkle size={26} />}
          title={t("habits.list.emptyTitle")}
          body={t("habits.list.emptyBody")}
        />
      ) : (
        <>
          {TIMES.map((time) => {
            const group = doing.filter((h) => h.time_of_day === time.value);
            if (!group.length) return null;
            return (
              <Section key={time.value} title={time.label}>
                <div className="card divide-y divide-line">
                  {group.map((h) => (
                    <HabitRow key={h.id} habit={h} today={today} />
                  ))}
                </div>
              </Section>
            );
          })}
          <HabitRoutines habits={list} today={today} />
          {breaking.length > 0 && (
            <Section title={t("habits.group.quit")}>
              <div className="card divide-y divide-line">
                {breaking.map((h) => (
                  <HabitRow key={h.id} habit={h} today={today} />
                ))}
              </div>
              <p className="field-hint">{t("habits.list.breakingHint")}</p>
            </Section>
          )}
        </>
      )}

      <button type="button" className="btn btn-secondary mt-6 w-full" onClick={() => setAdding(true)}>
        <Plus size={18} /> {t("habits.list.addHabit")}
      </button>
      {list.length > 1 && (
        <button type="button" className="btn btn-secondary mt-2 w-full" onClick={() => setOrdering(true)}>
          {t("habits.list.reorder")}
        </button>
      )}
      <HabitImport />
      <p className="field-hint text-center">{importHint()}</p>
      <button type="button" className="btn btn-ghost mt-2 w-full text-dim" onClick={() => setShowArchived(!showArchived)}>
        {showArchived ? t("habits.list.hideArchived") : t("habits.list.showArchived")}
      </button>
      {showArchived && (
        <ul className="card mt-2 divide-y divide-line">
          {(archived.data ?? [])
            .filter((h) => h.archived)
            .map((h) => (
              <li key={h.id}>
                <Link to={`/habits/${h.id}`} className="press flex items-center gap-3 px-4 py-3 text-dim">
                  <span aria-hidden>{h.emoji}</span> {h.name}
                </Link>
              </li>
            ))}
          {archived.data && !archived.data.some((h) => h.archived) && <li className="px-4 py-3 text-sm text-dim">{t("habits.list.noArchived")}</li>}
        </ul>
      )}
      <HabitOrder habits={list} open={ordering} onClose={() => setOrdering(false)} />
      {catalog.data && <AddHabit open={adding} onClose={() => setAdding(false)} />}
    </div>
  );
}
