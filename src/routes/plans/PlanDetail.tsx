import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { DisciplineIcon } from "../../components/icons";
import { CalendarCheck, CheckCircle, Circle, ShareNetwork, Copy, MinusCircle, PencilSimple, Plus, Trash, XCircle } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Empty, ErrorState, Field, Loading, PageHeader, Section, Segmented, Switch } from "../../components/ui";
import { usePersistentState } from "../../lib/persist";
import { ApiError, api, errorText } from "../../lib/api";
import { fmtMonthDay, weekdayNames } from "../../lib/dates";
import { queryClient, useLibrary, useRoutines } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Plan, PlanSession } from "../../lib/types";
import { useLog } from "../../shell/LogContext";
import { t, type MessageKey } from "../../lib/i18n";
import { rich } from "../../lib/i18n-rich";

type Editing = { week: number; index: number | null; session: PlanSession };

const STATUS: Record<NonNullable<PlanSession["status"]>, { label: MessageKey; Icon: typeof CheckCircle; className: string }> = {
  done: { label: "plans.status.done", Icon: CheckCircle, className: "text-accent-text" },
  today: { label: "plans.status.today", Icon: Circle, className: "text-flame-text" },
  upcoming: { label: "plans.status.upcoming", Icon: Circle, className: "text-dim" },
  skipped: { label: "plans.status.skipped", Icon: MinusCircle, className: "text-dim" },
};

/**
 * The whole plan at a glance: a row per week, a column per day of the
 * person's week, each session as its activity icon coloured by how it went.
 * Tapping a week opens it in the list below.
 */
function PlanCalendar({ plan, weekStartsOn, shown, onPick }: { plan: Plan; weekStartsOn: number; shown: number; onPick: (week: number) => void }) {
  const heads = Array.from({ length: 7 }, (_, d) => weekdayNames("long")[(weekStartsOn + d) % 7]);
  return (
    <div className="card mt-3 overflow-x-auto p-3">
      <table className="w-full border-separate border-spacing-1 text-center" aria-label={t("plans.cal.label")}>
        <thead>
          <tr>
            <th scope="col" className="w-14 text-left text-xs font-semibold text-dim">
              <span className="sr-only">{t("plans.cal.week")}</span>
            </th>
            {heads.map((h) => (
              <th key={h} scope="col" className="text-xs font-semibold text-dim" abbr={h}>
                {h.slice(0, 1)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {plan.weeks.map((w, wi) => (
            <tr key={wi}>
              <th scope="row" className="text-left">
                <button
                  type="button"
                  className={`num text-xs font-semibold ${wi === shown ? "text-accent-text" : "text-dim"} ${wi === plan.current_week ? "underline" : ""}`}
                  aria-label={wi === plan.current_week ? t("plans.cal.openThisWeek", { week: String(wi + 1) }) : t("plans.cal.openWeek", { week: String(wi + 1) })}
                  onClick={() => onPick(wi)}
                >
                  {t("plans.cal.wk", { week: String(wi + 1) })}
                </button>
              </th>
              {heads.map((h, d) => {
                const here = w.filter((x) => x.day === d);
                const label = here.length
                  ? t("plans.cal.cell", { week: String(wi + 1), day: h, sessions: here.map((x) => `${x.title}${x.status ? `, ${t(STATUS[x.status].label).toLowerCase()}` : ""}`).join("; ") })
                  : t("plans.cal.cellRest", { week: String(wi + 1), day: h });
                return (
                  <td key={d} className="p-0">
                    <button
                      type="button"
                      className={`grid h-9 w-full place-items-center rounded-md ${here.length ? "bg-surface-2" : ""} ${wi === shown ? "ring-1 ring-line-lit" : ""}`}
                      aria-label={label}
                      title={label}
                      onClick={() => onPick(wi)}
                    >
                      {here.slice(0, 1).map((x, k) => (
                        <span key={k} className={x.status ? STATUS[x.status].className : "text-muted"}>
                          <DisciplineIcon id={x.discipline} size={16} />
                        </span>
                      ))}
                      {here.length > 1 && <span className="num text-[0.6rem] text-dim">+{here.length - 1}</span>}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-dim">
        {rich("plans.cal.legend", { done: (x) => <span className="text-accent-text">{x}</span>, today: (x) => <span className="text-flame-text">{x}</span> })}
      </p>
    </div>
  );
}

/** Strip the server's per-session status before sending a plan back. */
function clean(weeks: PlanSession[][]): PlanSession[][] {
  return weeks.map((w) =>
    w.map(({ day, discipline, title, minutes, distance_km, routine_id, note }) => ({
      day,
      discipline,
      title,
      minutes: minutes ?? null,
      distance_km: distance_km ?? null,
      routine_id: routine_id ?? null,
      note: note ?? null,
    })),
  );
}

export default function PlanDetail() {
  const { id = "" } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const lib = useLibrary();
  const { openLog } = useLog();
  const [confirmSheet, ask] = useConfirm();
  const q = useQuery({
    queryKey: ["plan", id],
    queryFn: () => api<Plan>(`/plans/${id}`),
  });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [renaming, setRenaming] = useState<{
    name: string;
    description: string;
  } | null>(null);
  const [shownWeek, setShownWeek] = useState<number | null>(null);
  const [view, setView] = usePersistentState<"list" | "calendar">("plan.view", "list", ["list", "calendar"]);

  const refresh = async (plan?: Plan) => {
    if (plan) queryClient.setQueryData(["plan", id], plan);
    await Promise.all(["plans", "plan-active"].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  };
  /** Runs a change and says how it went; false when it failed, so a sheet stays open with what was typed. */
  const act = async (fn: () => Promise<Plan | null>, success?: string) => {
    try {
      const plan = await fn();
      await refresh(plan ?? undefined);
      if (success) toast.success(success);
      return true;
    } catch (err) {
      toast.error(errorText(err));
      return false;
    }
  };

  if (q.isError) {
    return q.error instanceof ApiError && q.error.status === 404 ? (
      <Empty
        icon={<CalendarCheck size={26} />}
        title={t("plans.detail.missing.title")}
        body={t("plans.detail.missing.body")}
        action={
          <Link to="/plans" className="btn btn-primary">
            {t("plans.detail.missing.all")}
          </Link>
        }
      />
    ) : (
      <ErrorState error={q.error} onRetry={() => void q.refetch()} />
    );
  }
  if (!q.data) return <Loading />;
  const plan = q.data;
  const week = shownWeek ?? plan.current_week ?? 0;
  const sessions = plan.weeks[week] ?? [];
  const dayName = (d: number) => weekdayNames("long")[(me.profile.week_starts_on + d) % 7];

  const save = (weeks: PlanSession[][], repeat = plan.repeat, success?: string) =>
    act(() => {
      return api<Plan>(`/plans/${id}`, {
        method: "PUT",
        body: {
          name: plan.name,
          description: plan.description,
          weeks: clean(weeks),
          repeat,
        },
      });
    }, success);
  const length = plan.weeks_count === 1 ? t("plans.detail.lengthOne") : t("plans.detail.lengthMany", { weeks: String(plan.weeks_count) });

  const saveSession = () => {
    if (!editing) return;
    const weeks = plan.weeks.map((w) => [...w]);
    if (editing.index === null) weeks[editing.week].push(editing.session);
    else weeks[editing.week][editing.index] = editing.session;
    weeks[editing.week].sort((a, b) => a.day - b.day);
    void save(weeks).then((ok) => ok && setEditing(null));
  };
  const removeSession = (i: number) => void save(plan.weeks.map((w, wi) => (wi === week ? w.filter((_, si) => si !== i) : w)));
  const addWeek = (copy: boolean) => {
    const weeks = [...plan.weeks, copy ? plan.weeks[week].map((s) => ({ ...s })) : []];
    void save(weeks).then((ok) => ok && setShownWeek(weeks.length - 1));
  };
  const removeWeek = async () => {
    if (plan.weeks.length <= 1) return;
    if (
      !(await ask({
        title: t("plans.detail.removeWeek.title", { week: String(week + 1) }),
        body: t("plans.detail.removeWeek.body"),
        confirm: t("plans.detail.removeWeek.confirm"),
        danger: true,
      }))
    )
      return;
    if (await save(plan.weeks.filter((_, i) => i !== week))) setShownWeek(Math.max(0, week - 1));
  };
  /** Download the plan as a file anyone can import. Uses the share sheet
   * where the browser can share files, a plain download otherwise. */
  const share = async () => {
    try {
      const data = await api<object>(`/plans/${id}/export`);
      const name = `${plan.name.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "plan"}.pacestreak-plan.json`;
      const file = new File([JSON.stringify(data, null, 2)], name, { type: "application/json" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: plan.name }).catch(() => {});
        return;
      }
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const remove = async () => {
    if (
      !(await ask({
        title: t("plans.detail.delete.title", { name: plan.name }),
        body: t("plans.detail.delete.body"),
        confirm: t("plans.detail.delete"),
        danger: true,
      }))
    )
      return;
    try {
      await api(`/plans/${id}`, { method: "DELETE" });
      await refresh();
      navigate("/plans", { replace: true });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <div>
      <PageHeader
        title={plan.name}
        back="/plans"
        subtitle={
          plan.active && plan.started_on
            ? plan.repeat
              ? plan.weeks_count === 1
                ? t("plans.detail.everyWeekSince", { date: fmtMonthDay(plan.started_on) })
                : t("plans.detail.weekOfRound", { week: String((plan.current_week ?? 0) + 1), total: String(plan.weeks_count), round: String(plan.cycle ?? 1), date: fmtMonthDay(plan.started_on) })
              : t("plans.detail.weekOfStarted", { week: String((plan.current_week ?? 0) + 1), total: String(plan.weeks_count), date: fmtMonthDay(plan.started_on) })
            : plan.finished_at
              ? t("plans.detail.finished")
              : plan.repeat
                ? t("plans.detail.notStartedRepeat", { length })
                : t("plans.detail.notStarted", { count: plan.weeks_count })
        }
        action={
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={t("plans.detail.rename")}
            onClick={() =>
              setRenaming({
                name: plan.name,
                description: plan.description ?? "",
              })
            }
          >
            <PencilSimple size={20} />
          </button>
        }
      />
      {plan.description && <p className="text-muted">{plan.description}</p>}

      {plan.progress && (
        <div className="card mt-4 p-4">
          <p className="num text-3xl font-semibold tracking-tight">
            {plan.progress.done}
            <span className="text-base font-normal text-dim">{t("plans.detail.dueSoFar", { due: String(plan.progress.due) })}</span>
          </p>
          <p className="mt-1 text-sm text-dim">
            {plan.repeat ? t("plans.detail.totalRepeat", { count: plan.progress.total }) : t("plans.detail.totalOnce", { count: plan.progress.total })}
          </p>
        </div>
      )}

      <div className="mt-4 flex gap-2">
        {plan.active ? (
          <button type="button" className="btn btn-secondary flex-1" onClick={() => void act(() => api<Plan>(`/plans/${id}/stop`, { method: "POST" }), t("plans.detail.stopped"))}>
            <XCircle size={18} /> {t("plans.detail.stop")}
          </button>
        ) : (
          <>
            <button type="button" className="btn btn-primary flex-1" onClick={() => void act(() => api<Plan>(`/plans/${id}/start`, { body: { when: "this" } }), t("plans.detail.started"))}>
              {t("plans.detail.startThis")}
            </button>
            <button type="button" className="btn btn-secondary flex-1" onClick={() => void act(() => api<Plan>(`/plans/${id}/start`, { body: { when: "next" } }), t("plans.detail.startsNext"))}>
              {t("plans.detail.startNext")}
            </button>
          </>
        )}
      </div>

      <div className="card mt-4">
        <Switch
          checked={plan.repeat}
          onChange={(v) => void save(plan.weeks, v, v ? t("plans.detail.repeatsEvery", { length }) : t("plans.detail.runsOnce"))}
          label={t("plans.detail.repeatEvery", { length })}
          description={plan.repeat ? t("plans.detail.keepsGoing") : t("plans.detail.stopsAfter", { week: String(plan.weeks_count) })}
        />
      </div>

      <Section title={t("plans.detail.weeks")}>
        <div className="mb-3 max-w-xs">
          <Segmented
            label={t("plans.detail.view")}
            value={view}
            onChange={setView}
            options={[
              { value: "list", label: t("plans.detail.viewList") },
              { value: "calendar", label: t("plans.detail.viewCalendar") },
            ]}
          />
        </div>
        {view === "calendar" && <PlanCalendar plan={plan} weekStartsOn={me.profile.week_starts_on} shown={week} onPick={(i) => { setShownWeek(i); setView("list"); }} />}
        <div className={`-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 ${view === "calendar" ? "hidden" : ""}`} role="tablist" aria-label={t("plans.detail.weeksTabs")}>
          {plan.weeks.map((w, i) => {
            const allDone = w.length > 0 && w.every((s) => s.status === "done");
            return (
              <button key={i} type="button" role="tab" aria-selected={i === week} className={`chip h-9 shrink-0 px-3.5 ${i === week ? "chip-accent" : ""}`} onClick={() => setShownWeek(i)}>
                {allDone && <CheckCircle size={14} weight="fill" aria-hidden />}
                {t("plans.detail.week", { week: String(i + 1) })}
                {i === plan.current_week && <span className="sr-only">{t("plans.detail.thisWeek")}</span>}
              </button>
            );
          })}
        </div>

        <ul className="card mt-3 divide-y divide-line" aria-label={t("plans.detail.week", { week: String(week + 1) })}>
          {sessions.length === 0 && <li className="px-4 py-6 text-center text-muted">{t("plans.detail.noSessions")}</li>}
          {sessions.map((s, i) => {
            const st = s.status ? STATUS[s.status] : null;
            return (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <DisciplineIcon id={s.discipline} size={20} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{s.title}</span>
                  <span className="block text-sm text-dim">
                    {dayName(s.day)}
                    {s.date ? `, ${fmtMonthDay(s.date)}` : ""}
                    {s.minutes ? t("plans.detail.minutes", { minutes: String(s.minutes) }) : ""}
                    {s.note ? ` · ${s.note}` : ""}
                  </span>
                  {st && (
                    <span className={`mt-0.5 flex items-center gap-1 text-sm ${st.className}`}>
                      <st.Icon size={14} weight={s.status === "done" ? "fill" : "regular"} aria-hidden />
                      {t(st.label)}
                      {s.moved ? t("plans.detail.moved") : ""}
                    </span>
                  )}
                </span>
                {s.status === "today" &&
                  (s.routine_id ? (
                    <Link to={`/workouts/live?routine=${s.routine_id}`} className="btn btn-primary btn-sm">
                      {t("plans.detail.start")}
                    </Link>
                  ) : (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => openLog({ discipline: s.discipline })}>
                      {t("plans.detail.log")}
                    </button>
                  ))}
                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("plans.detail.editSession", { title: s.title })} onClick={() => setEditing({ week, index: i, session: { ...s } })}>
                  <PencilSimple size={16} />
                </button>
                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("plans.detail.removeSession", { title: s.title })} onClick={() => removeSession(i)}>
                  <Trash size={16} />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={sessions.length >= 14}
            onClick={() =>
              setEditing({
                week,
                index: null,
                session: {
                  day: 0,
                  discipline: sessions[0]?.discipline ?? "run",
                  title: "",
                  minutes: 30,
                },
              })
            }
          >
            <Plus size={14} /> {t("plans.detail.addSession")}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={plan.weeks.length >= 26} onClick={() => addWeek(true)}>
            <Copy size={14} /> {t("plans.detail.copyWeek")}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={plan.weeks.length >= 26} onClick={() => addWeek(false)}>
            <Plus size={14} /> {t("plans.detail.emptyWeek")}
          </button>
          {plan.weeks.length > 1 && (
            <button type="button" className="btn btn-ghost btn-sm text-danger" onClick={() => void removeWeek()}>
              <Trash size={14} /> {t("plans.detail.removeWeekButton", { week: String(week + 1) })}
            </button>
          )}
        </div>
      </Section>

      <button type="button" className="btn btn-secondary mt-8 w-full" onClick={() => void share()}>
        <ShareNetwork size={18} /> {t("plans.detail.share")}
      </button>
      <p className="field-hint">{t("plans.detail.shareHint")}</p>

      <button type="button" className="btn btn-ghost mt-4 w-full text-danger" onClick={() => void remove()}>
        {t("plans.detail.delete")}
      </button>

      <SessionSheet editing={editing} setEditing={setEditing} onSave={saveSession} dayName={dayName} disciplines={lib?.lib.disciplines ?? []} />

      <Sheet open={renaming !== null} onClose={() => setRenaming(null)} title={t("plans.detail.details")}>
        {renaming && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => {
                return api<Plan>(`/plans/${id}`, {
                  method: "PUT",
                  body: {
                    name: renaming.name.trim(),
                    description: renaming.description.trim() || null,
                    weeks: clean(plan.weeks),
                    repeat: plan.repeat,
                  },
                });
              }).then((ok) => ok && setRenaming(null));
            }}
          >
            <Field label={t("plans.detail.name")} required maxLength={60} value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} />
            <div>
              <label className="field-label" htmlFor="plan-desc">
                {t("plans.detail.description")}
              </label>
              <textarea id="plan-desc" className="input" maxLength={500} value={renaming.description} onChange={(e) => setRenaming({ ...renaming, description: e.target.value })} />
            </div>
            <button className="btn btn-primary w-full" disabled={!renaming.name.trim()}>
              {t("plans.detail.save")}
            </button>
          </form>
        )}
      </Sheet>
      {confirmSheet}
    </div>
  );
}

function SessionSheet({
  editing,
  setEditing,
  onSave,
  dayName,
  disciplines,
}: {
  editing: Editing | null;
  setEditing: (e: Editing | null) => void;
  onSave: () => void;
  dayName: (d: number) => string;
  disciplines: { id: string; name: string }[];
}) {
  const routines = useRoutines();
  return (
    <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing?.index === null ? t("plans.session.add") : t("plans.session.edit")}>
      {editing && <SessionForm editing={editing} setEditing={setEditing} onSave={onSave} dayName={dayName} disciplines={disciplines} routines={routines.data ?? []} />}
    </Sheet>
  );
}

function SessionForm({
  editing,
  setEditing,
  onSave,
  dayName,
  disciplines,
  routines,
}: {
  editing: Editing;
  setEditing: (e: Editing | null) => void;
  onSave: () => void;
  dayName: (d: number) => string;
  disciplines: { id: string; name: string }[];
  routines: { id: string; name: string }[];
}) {
  const s = editing.session;
  const set = (patch: Partial<PlanSession>) => setEditing({ ...editing, session: { ...s, ...patch } });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <div>
        <label className="field-label" htmlFor="ps-day">
          {t("plans.session.day")}
        </label>
        <select id="ps-day" className="input" value={s.day} onChange={(e) => set({ day: Number(e.target.value) })}>
          {Array.from({ length: 7 }, (_, d) => (
            <option key={d} value={d}>
              {dayName(d)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor="ps-disc">
          {t("plans.session.activity")}
        </label>
        <select
          id="ps-disc"
          className="input"
          value={s.discipline}
          onChange={(e) =>
            set({
              discipline: e.target.value,
              routine_id: e.target.value === "strength" ? s.routine_id : null,
            })
          }
        >
          {disciplines.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>
      <Field label={t("plans.session.what")} required maxLength={80} placeholder={t("plans.session.whatPlaceholder")} value={s.title} onChange={(e) => set({ title: e.target.value })} />
      <Field label={t("plans.session.minutes")} inputMode="numeric" value={s.minutes ? String(s.minutes) : ""} onChange={(e) => set({ minutes: Number(e.target.value.replace(/\D/g, "")) || null })} />
      {s.discipline === "strength" && routines.length > 0 && (
        <div>
          <label className="field-label" htmlFor="ps-routine">
            {t("plans.session.routine")}
          </label>
          <select id="ps-routine" className="input" value={s.routine_id ?? ""} onChange={(e) => set({ routine_id: e.target.value || null })}>
            <option value="">{t("plans.session.none")}</option>
            {routines.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <Field label={t("plans.session.note")} maxLength={200} value={s.note ?? ""} onChange={(e) => set({ note: e.target.value || null })} />
      <button className="btn btn-primary w-full" disabled={!s.title.trim()}>
        {t("plans.detail.save")}
      </button>
    </form>
  );
}
