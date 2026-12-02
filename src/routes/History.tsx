import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { DisciplineIcon } from "../components/icons";
import { CalendarBlank, CheckCircle, Circle, MagnifyingGlass, Tag, Trash, Warehouse } from "../components/phosphor";
import { toast } from "../components/toast";
import { useConfirm } from "../components/Confirm";
import { Sheet } from "../components/Sheet";
import { deleteWorkouts, restoreWorkouts, updateWorkouts } from "../lib/sync";
import type { Workout } from "../lib/types";
import { Empty, ErrorState, PageHeader } from "../components/ui";
import { WorkoutRow } from "../components/WorkoutRow";
import { addDays, currentDay, fmtMonthDay, weekStart } from "../lib/dates";
import { useDayRollover } from "../lib/useDay";
import { useGyms, useLibrary, useStats, useWorkoutList } from "../lib/queries";
import { useMe } from "../lib/session";
import { cleanTag, searchWorkouts } from "../lib/training";
import { LIMITS } from "../lib/limits";
import { useLog } from "../shell/LogContext";
import { t } from "../lib/i18n";

export default function History() {
  const me = useMe();
  const lib = useLibrary();
  const stats = useStats();
  const list = useWorkoutList();
  const workouts = list.rows;
  const { openLog } = useLog();
  const [params, setParams] = useSearchParams();
  const filter = params.get("filter");
  const query = params.get("q") ?? "";
  const setQuery = (q: string) => {
    const next = new URLSearchParams(params);
    if (q) next.set("q", q);
    else next.delete("q");
    setParams(next, { replace: true });
  };
  const [shown, setShown] = useState(60);
  const gyms = useGyms();
  const [confirmSheet, ask] = useConfirm();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [tagging, setTagging] = useState(false);
  const [tag, setTag] = useState("");
  const [placing, setPlacing] = useState(false);
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const offerUndo = (message: string, before: Workout[]) =>
    toast(message, { duration: 8000, action: { label: t("history.undo"), onClick: () => void restoreWorkouts(before).then(() => toast.success(t("history.undone"))) } });
  const n = picked.size;
  const bulkDelete = async () => {
    if (!(await ask({ title: t("history.bulk.deleteTitle", { count: n, n: String(n) }), body: t("history.bulk.deleteBody"), confirm: t("history.bulk.delete"), danger: true }))) return;
    let before: Workout[];
    try {
      before = await deleteWorkouts([...picked]);
    } catch {
      return void toast.error(t("log.delete.failed"));
    }
    stopSelecting();
    offerUndo(t("history.bulk.deleted", { count: before.length, n: String(before.length) }), before);
  };
  const bulkTag = async () => {
    // The API's own rule (cleanTags: a 24-character slug, 8 tags at most), so
    // the tag and the count shown are what the server keeps.
    const slug = cleanTag(tag);
    if (!slug) return;
    let before: Workout[];
    let full = 0;
    try {
      before = await updateWorkouts([...picked], (w) => {
        const tags = w.tags ?? [];
        if (tags.includes(slug)) return null;
        if (tags.length >= LIMITS.tags) {
          full++;
          return null;
        }
        return { ...w, tags: [...tags, slug] };
      });
    } catch {
      return void toast.error(t("log.save.failed"));
    }
    setTagging(false);
    setTag("");
    stopSelecting();
    const message = t("history.bulk.tagged", { tag: slug, count: before.length, n: String(before.length) });
    const body = full ? t("history.bulk.tagsFull", { count: full, n: String(full) }) : undefined;
    if (before.length) toast(message, { body, duration: 8000, action: { label: t("history.undo"), onClick: () => void restoreWorkouts(before).then(() => toast.success(t("history.undone"))) } });
    else toast(message, { body });
  };
  const bulkGym = async (gymId: string | null) => {
    let before: Workout[];
    try {
      before = await updateWorkouts([...picked], (w) => ({ ...w, gym_id: gymId }));
    } catch {
      return void toast.error(t("log.save.failed"));
    }
    setPlacing(false);
    stopSelecting();
    const name = gymId ? (gyms.data?.find((g) => g.id === gymId)?.name ?? t("history.bulk.thatGym")) : t("history.bulk.noGymName");
    offerUndo(t("history.bulk.placed", { count: before.length, n: String(before.length), gym: name }), before);
  };
  // Re-renders at midnight, so "today" below moves on with the clock.
  useDayRollover(me.profile.timezone);
  const today = currentDay(stats.data?.today, me.profile.timezone);
  const cells = new Map((stats.data?.chains[0]?.weeks ?? []).map((w) => [w.week_start, w]));

  const disciplines = useMemo(() => [...new Set((workouts ?? []).map((w) => w.discipline))], [workouts]);
  const rows = useMemo(() => {
    const filtered = (workouts ?? []).filter((w) => (filter === "unsaved" ? w._error : !filter || w.discipline === filter));
    return query.trim()
      ? searchWorkouts(filtered, query, (id) => lib?.byId.get(id)?.name, (id) => lib?.discipline(id)?.name)
      : filtered;
  }, [workouts, filter, query, lib]);

  const groups = useMemo(() => {
    const out: { week: string; items: typeof rows }[] = [];
    for (const w of rows.slice(0, shown)) {
      const wk = weekStart(w.local_date, me.profile.week_starts_on);
      const last = out[out.length - 1];
      if (last?.week === wk) last.items.push(w);
      else out.push({ week: wk, items: [w] });
    }
    return out;
  }, [rows, shown, me.profile.week_starts_on]);

  const thisWeek = weekStart(today, me.profile.week_starts_on);
  const label = (wk: string) =>
    wk === thisWeek ? t("history.thisWeek") : wk === addDays(thisWeek, -7) ? t("history.lastWeek") : t("history.range", { from: fmtMonthDay(wk), to: fmtMonthDay(addDays(wk, 6)) });

  return (
    <div>
      <PageHeader
        title={t("history.title")}
        subtitle={workouts ? t("history.logged", { n: String(workouts.length) }) : undefined}
        back="/you"
        action={
          workouts && workouts.length > 0 ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
              {selecting ? t("ui.done") : t("history.select")}
            </button>
          ) : undefined
        }
      />
      <div className="relative mb-4">
        <MagnifyingGlass size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-dim" aria-hidden />
        <input
          type="search"
          className="input pl-10"
          placeholder={t("history.searchPlaceholder")}
          aria-label={t("history.search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {query.trim() && (
        <p className="mb-3 px-1 text-sm text-dim" role="status">
          {t("history.matches", { count: rows.length, n: String(rows.length) })}
        </p>
      )}
      {disciplines.length > 1 && (
        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6">
          <button type="button" className={`chip h-9 px-3.5 ${!filter ? "chip-accent" : ""}`} onClick={() => setParams(query ? { q: query } : {})}>
            {t("history.all")}
          </button>
          {disciplines.map((d) => (
            <button key={d} type="button" className={`chip h-9 px-3.5 ${filter === d ? "chip-accent" : ""}`} onClick={() => setParams({ ...(filter === d ? {} : { filter: d }), ...(query ? { q: query } : {}) })}>
              <DisciplineIcon id={d} size={16} /> {lib?.discipline(d)?.name ?? d}
            </button>
          ))}
        </div>
      )}

      {list.error && workouts?.length === 0 ? (
        <ErrorState error={list.error} onRetry={list.retry} />
      ) : workouts && rows.length === 0 ? (
        <Empty
          icon={<CalendarBlank size={26} />}
          title={filter || query ? t("history.empty.filteredTitle") : t("history.empty.title")}
          body={query ? t("history.empty.search") : filter ? t("history.empty.filter") : t("history.empty.body")}
          action={
            !filter && !query && (
              <button type="button" className="btn btn-primary" onClick={() => openLog()}>
                {t("nav.log")}
              </button>
            )
          }
        />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => {
            const cell = cells.get(g.week);
            const days = new Set(g.items.map((w) => w.local_date)).size;
            return (
              <section key={g.week}>
                <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                  <h2 className="font-semibold">{label(g.week)}</h2>
                  {cell && (
                    <span className={`chip h-6 ${cell.status === "kept" ? "chip-accent" : cell.status === "missed" || cell.status === "open" || cell.status === "paused" ? "" : "chip-flame"}`}>
                      {cell.status === "open" ? t("history.week.of", { days: Math.max(days, cell.days), target: cell.target }) : cell.status === "kept" ? t("history.week.kept") : cell.status === "frozen" ? t("history.week.frozen") : cell.status === "repaired" ? t("history.week.repaired") : cell.status === "paused" ? t("history.week.paused") : t("history.week.of", { days: cell.days, target: cell.target })}
                    </span>
                  )}
                </div>
                <div className="card divide-y divide-line overflow-hidden">
                  {g.items.map((w) =>
                    selecting ? (
                      <div key={w.id} className="relative">
                        <div aria-hidden className="pointer-events-none pr-10">
                          <WorkoutRow w={w} lib={lib} profile={me.profile} today={today} />
                        </div>
                        <button
                          type="button"
                          className="absolute inset-0 flex items-center justify-end pr-4"
                          aria-pressed={picked.has(w.id)}
                          aria-label={t("history.selectOne", { name: lib?.discipline(w.discipline)?.name ?? w.discipline, date: fmtMonthDay(w.local_date) })}
                          onClick={() => toggle(w.id)}
                        >
                          {picked.has(w.id) ? <CheckCircle size={24} weight="fill" className="text-accent-text" /> : <Circle size={24} className="text-dim" />}
                        </button>
                      </div>
                    ) : (
                      <WorkoutRow key={w.id} w={w} lib={lib} profile={me.profile} today={today} />
                    ),
                  )}
                </div>
              </section>
            );
          })}
          {selecting && n > 0 && (
            <div className="sticky bottom-24 z-10 card-raised flex items-center gap-2 p-2" role="toolbar" aria-label={t("history.selected")}>
              <span className="num flex-1 px-2 text-sm font-semibold">{t("history.selectedCount", { n: String(n) })}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTagging(true)}>
                <Tag size={16} /> {t("history.bulk.tag")}
              </button>
              {(gyms.data?.length ?? 0) > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPlacing(true)}>
                  <Warehouse size={16} /> {t("history.bulk.gym")}
                </button>
              )}
              <button type="button" className="btn btn-danger btn-sm" onClick={() => void bulkDelete()}>
                <Trash size={16} /> {t("history.bulk.delete")}
              </button>
            </div>
          )}
          {rows.length > shown && (
            <button type="button" className="btn btn-secondary w-full" onClick={() => setShown(shown + 60)}>
              {t("history.showMore")}
            </button>
          )}
        </div>
      )}
      <Sheet
        open={tagging}
        onClose={() => setTagging(false)}
        title={t("history.bulk.tagTitle", { count: n, n: String(n) })}
        footer={
          <button type="button" className="btn btn-primary w-full" disabled={!tag.trim()} onClick={() => void bulkTag()}>
            {t("history.bulk.addTag")}
          </button>
        }
      >
        <label className="field-label" htmlFor="bulk-tag">{t("history.bulk.tag")}</label>
        <input id="bulk-tag" className="input" placeholder={t("history.bulk.tagPlaceholder")} value={tag} maxLength={30} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void bulkTag()} />
        <p className="field-hint">{t("history.bulk.tagHint")}</p>
      </Sheet>
      <Sheet open={placing} onClose={() => setPlacing(false)} title={t("history.bulk.gymTitle", { count: n, n: String(n) })}>
        <div className="flex flex-col gap-2">
          {gyms.data?.map((g) => (
            <button key={g.id} type="button" className="btn btn-secondary w-full" onClick={() => void bulkGym(g.id)}>
              {g.name}
            </button>
          ))}
          <button type="button" className="btn btn-ghost w-full" onClick={() => void bulkGym(null)}>
            {t("history.bulk.noGym")}
          </button>
        </div>
      </Sheet>
      {confirmSheet}
    </div>
  );
}
