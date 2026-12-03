import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { HabitFields, draftFrom, payloadFrom, scheduleLabel, type HabitDraft } from "../../components/HabitForm";
import { HabitDaySheet } from "../../components/HabitDaySheet";
import { HabitRow } from "../../components/HabitRow";
import { HabitTrend } from "../../components/HabitTrend";
import { Archive, CaretLeft, CaretRight, PauseCircle, PencilSimple, PlayCircle, Trash } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { FocusTimer } from "../../components/FocusTimer";
import { kvSet } from "../../lib/db";
import { deleteWithUndo } from "../../lib/undo";
import { ErrorState, Loading, PageHeader, Section, Stat } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { addDays, weekdayNames, weekday, fmtFullDay, fmtMonthDay, fmtMonthYear, fmtProjected, localToday, weekStart } from "../../lib/dates";
import { isDone, markerFor, setHabitDay, skillProjection } from "../../lib/habits";
import { MarkerRing, MarkerSlash, MarkerX } from "../../components/Marker";
import { queryClient, useHabitCatalog } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Habit, HabitStats } from "../../lib/types";
import { t } from "../../lib/i18n";

const BACKFILL_DAYS = 60;

/**
 * One habit: its streak and strength, a calendar where any recent day can be
 * filled in or corrected (the thing people most often ask of these apps),
 * progress towards a long goal for a skill, and its settings.
 */
export default function HabitDetail() {
  const { id = "" } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const today = localToday(me.profile.timezone);
  const q = useQuery({ queryKey: ["habit", id], queryFn: () => api<Habit>(`/habits/${id}?days=365`) });
  const trend = useQuery({ queryKey: ["habit", id, "stats"], queryFn: () => api<HabitStats>(`/habits/${id}/stats?weeks=26`) });
  const catalog = useHabitCatalog();
  const [editing, setEditing] = useState<HabitDraft | null>(null);
  const [sheetDay, setSheetDay] = useState<string | null>(null);
  // The month on show, as its first day.
  const [month, setMonth] = useState(() => `${today.slice(0, 8)}01`);
  const [confirmSheet, ask] = useConfirm();
  // Several days at once: select them on the calendar, then mark or clear.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pausing, setPausing] = useState(false);
  const [pauseUntil, setPauseUntil] = useState("");

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const h = q.data;
  if (!h) return <Loading />;

  const amounts = new Map((h.days ?? []).map((d) => [d.date, d.amount]));
  const notes = (h.days ?? []).filter((d) => d.note).reverse();
  const noted = new Set(notes.map((d) => d.date));
  const skill = skillProjection(h.total, h.total_goal, h.days ?? [], today);
  const refresh = () => Promise.all(["habit", "habits", "stats"].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  const save = async () => {
    if (!editing) return;
    try {
      const body = payloadFrom(editing) as Record<string, unknown>;
      delete body.kind;
      await api(`/habits/${h.id}`, { method: "PATCH", body });
      setEditing(null);
      await refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const pause = async () => {
    try {
      await api(`/habits/${h.id}/pause`, { body: { until: pauseUntil || null } });
      setPausing(false);
      setPauseUntil("");
      await refresh();
      toast.success(pauseUntil ? t("habits.detail.pausedUntil", { date: fmtMonthDay(pauseUntil) }) : t("habits.detail.pausedToast"));
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const resume = async () => {
    try {
      await api(`/habits/${h.id}/resume`, { method: "POST" });
      await refresh();
      toast.success(t("habits.detail.resumed"));
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const archive = async () => {
    try {
      await api(`/habits/${h.id}/${h.archived ? "unarchive" : "archive"}`, { method: "POST" });
      await refresh();
      toast.success(h.archived ? t("habits.detail.unarchived") : t("habits.detail.archived"));
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const remove = async () => {
    if (!(await ask({ title: t("habits.detail.deleteTitle", { name: h.name }), body: t("habits.detail.deleteBody"), confirm: t("habits.detail.deleteConfirm"), danger: true }))) return;
    // Not "habit": this page is still mounted and would refetch a habit that
    // no longer exists. Its cached detail is dropped once we've left.
    if (await deleteWithUndo({ path: `/habits/${h.id}`, label: h.name, refresh: ["habits", "stats", "habit-routines"] })) {
      // Gone from the list at once, not after the refetch lands.
      const remaining = queryClient.setQueryData<Habit[]>(["habits"], (old) => old?.filter((x) => x.id !== h.id));
      // The list also opens from this device's saved copy; keep it in step.
      if (remaining) await kvSet(`q:${JSON.stringify(["habits"])}`, remaining);
      navigate("/habits", { replace: true });
      queryClient.removeQueries({ queryKey: ["habit", h.id] });
    }
  };

  const applyPicked = async (done: boolean) => {
    const goal = h.kind === "check" ? 1 : (h.daily_goal ?? 1);
    // Done means at least the goal: a day already past it keeps its amount.
    const amountOn = (date: string) => (done ? Math.max(amounts.get(date) ?? 0, goal) : 0);
    try {
      await api(`/habits/${h.id}/days`, { method: "PUT", body: { days: [...picked].sort().map((date) => ({ date, amount: amountOn(date) })) } });
      await refresh();
      toast.success(done ? t("habits.detail.pickedDone", { count: picked.size }) : t("habits.detail.pickedCleared", { count: picked.size }));
      setPicked(new Set());
      setSelecting(false);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const tapDay = (date: string) => {
    if (today < date || date < addDays(today, -BACKFILL_DAYS)) return;
    if (selecting) {
      setPicked((prev) => {
        const next = new Set(prev);
        if (next.has(date)) next.delete(date);
        else next.add(date);
        return next;
      });
      return;
    }
    const current = amounts.get(date) ?? 0;
    if (h.kind === "check") {
      // "Done" only once it's saved (or queued): a refused day is put back.
      setHabitDay(h, date, current > 0 ? 0 : 1, today).then(
        (result) => {
          if (result === "queued") toast(t("habits.day.queued"));
          else if (!current) toast.success(t("habits.detail.dayDone", { date: fmtMonthDay(date) }), { action: { label: t("habits.row.addNote"), onClick: () => setSheetDay(date) }, duration: 5000 });
        },
        (err) => toast.error(errorText(err)),
      );
      return;
    }
    setSheetDay(date);
  };

  // The month as whole weeks, starting on the person's first day of the week.
  const startsOn = me.profile.week_starts_on;
  const monthEnd = addDays(`${addDays(month, 32).slice(0, 8)}01`, -1);
  const gridStart = weekStart(month, startsOn);
  const cells = Array.from({ length: Math.ceil((dayIndex(gridStart, monthEnd) + 1) / 7) * 7 }, (_, i) => addDays(gridStart, i));
  const heads = Array.from({ length: 7 }, (_, i) => (startsOn + i) % 7);
  const earliest = `${addDays(today, -365).slice(0, 8)}01`;
  const prevMonth = `${addDays(month, -1).slice(0, 8)}01`;
  const nextMonth = `${addDays(monthEnd, 1).slice(0, 8)}01`;
  const monthDone = cells.filter((d) => d.slice(0, 7) === month.slice(0, 7) && today >= d && d >= h.started_on && (h.kind === "quit" ? (amounts.get(d) ?? 0) <= 0 : isDone(h, amounts.get(d) ?? 0))).length;
  const weeks = (h.weeks ?? []).slice(-12);
  const s = h.streak;
  const nudge =
    h.kind === "quit"
      ? null
      : s.this_week_days >= s.this_week_target
        ? t("habits.detail.weekKept", { days: String(s.this_week_days), target: String(s.this_week_target) })
        : s.days_left != null && s.needed > s.days_left + (h.today.done ? 0 : 1)
          ? t("habits.detail.weekLost", { target: String(s.this_week_target) })
          : t("habits.detail.nudge", {
              needed: t("habits.detail.needed", { count: s.needed }),
              left: s.days_left != null ? t("habits.detail.daysLeft", { count: s.days_left }) : "",
            });

  return (
    <div>
      <PageHeader
        title={`${h.emoji} ${h.name}`}
        back="/habits"
        subtitle={h.cue ? `${h.cue}.` : undefined}
        action={
          <button type="button" className="btn btn-ghost btn-icon" aria-label={t("habits.detail.edit")} onClick={() => setEditing(draftFrom(h))}>
            <PencilSimple size={20} />
          </button>
        }
      />
      {!h.archived && (
        <div className="card mt-4">
          <HabitRow habit={h} today={today} strip={false} />
        </div>
      )}
      {!h.archived && h.kind === "duration" && <FocusTimer habit={h} today={today} />}
      {!h.archived && h.kind !== "quit" && h.remind_hour != null && !h.today.done && <SnoozeRow habit={h} onChange={refresh} />}
      {h.why && <p className="mt-3 rounded-md bg-surface-2 px-4 py-3 text-sm text-muted">{t("habits.detail.why", { why: h.why })}</p>}

      <div className="mt-5 grid grid-cols-3 divide-x divide-line border-y border-line [&>*]:px-3 [&>*]:py-3 [&>*:first-child]:pl-0">
        {h.kind === "quit" ? (
          <>
            <Stat label={t("habits.detail.cleanDays")} value={h.clean_run ?? 0} sub={t("habits.detail.best", { n: String(h.best_clean_run ?? 0) })} />
            <Stat label={t("habits.detail.weekStreak")} value={t("habits.detail.weeks", { n: String(h.streak.current) })} />
            <Stat label={t("habits.detail.strength")} value={`${h.strength}%`} />
          </>
        ) : (
          <>
            <Stat label={t("habits.detail.streak")} value={t("habits.detail.weeks", { n: String(h.streak.current) })} sub={t("habits.detail.bestWeeks", { n: String(h.streak.longest) })} />
            <Stat label={t("habits.detail.thisWeek")} value={`${h.streak.this_week_days}/${h.streak.this_week_target}`} />
            <Stat label={t("habits.detail.strength")} value={`${h.strength}%`} />
          </>
        )}
      </div>
      {nudge && <p className="mt-3 border-l-0 text-[0.95rem] font-semibold text-accent-text">{nudge}</p>}
      {weeks.length > 1 && (
        <div className="mt-3">
          <div className="flex gap-1" aria-label={t("habits.detail.weeksLabel")}>
            {weeks.map((w) => (
              <span
                key={w.week_start}
                title={t("habits.trend.bar", { week: fmtMonthDay(w.week_start), days: String(w.days), target: String(w.target), status: w.status })}
                className={`h-2 flex-1 rounded-none ${w.status === "kept" || w.status === "repaired" ? "bg-accent" : w.status === "open" ? "bg-accent/35" : w.status === "missed" ? "bg-flame/60" : "bg-surface-2"}`}
              />
            ))}
          </div>
          <p className="mt-1.5 text-xs text-dim">
            {t("habits.detail.weeksHint", { target: h.weekly_target === 7 ? t("habits.detail.everyDay") : t("habits.detail.nDays", { n: String(h.weekly_target) }) })}
          </p>
        </div>
      )}

      {skill && (
        <Section title={t("habits.detail.longGoal")}>
          <div className="card p-4">
            <p className="num font-semibold">
              {h.kind === "duration"
                ? t("habits.detail.goalHours", { total: String(Math.round(h.total / 6) / 10), goal: String(Math.round(h.total_goal! / 60)) })
                : t("habits.detail.goalUnits", { total: String(h.total), goal: String(h.total_goal), unit: h.unit ?? "" })}
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-none bg-surface-2" role="progressbar" aria-valuenow={skill.pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("habits.detail.goalProgress")}>
              <div className="h-full rounded-none bg-accent" style={{ width: `${skill.pct}%` }} />
            </div>
            <p className="mt-2 text-sm text-dim">
              {skill.pct >= 100
                ? t("habits.detail.goalDone")
                : skill.eta
                  ? t("habits.detail.goalPace", {
                      rate: h.kind === "duration" ? t("habits.detail.hours", { n: String(Math.round(skill.perWeek / 6) / 10) }) : `${skill.perWeek} ${h.unit ?? ""}`,
                      when: fmtProjected(skill.eta, today),
                    })
                  : t("habits.detail.goalNoPace")}
            </p>
          </div>
        </Section>
      )}

      {trend.data && (
        <Section title={t("habits.detail.trend")}>
          <div className="card p-4">
            <HabitTrend stats={trend.data} />
          </div>
        </Section>
      )}

      <Section
        title={t("habits.detail.calendar")}
        action={
          h.kind !== "quit" && (
            <button
              type="button"
              className="text-sm font-semibold text-accent-text"
              aria-pressed={selecting}
              onClick={() => {
                setSelecting(!selecting);
                setPicked(new Set());
              }}
            >
              {selecting ? t("habits.detail.cancel") : t("habits.detail.select")}
            </button>
          )
        }
      >
        <div className="card p-4">
          <div className="mx-auto max-w-sm">
            <div className="mb-3 flex items-center justify-between">
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("habits.detail.prevMonth")} disabled={prevMonth < earliest} onClick={() => setMonth(prevMonth)}>
                <CaretLeft size={18} />
              </button>
              <p className="text-center">
                <span className="block font-semibold">{fmtMonthYear(month)}</span>
                <span className="num block text-xs text-dim">{h.kind === "quit" ? t("habits.detail.monthClean", { n: String(monthDone) }) : t("habits.detail.monthDone", { n: String(monthDone) })}</span>
              </p>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("habits.detail.nextMonth")} disabled={nextMonth > today} onClick={() => setMonth(nextMonth)}>
                <CaretRight size={18} />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[0.7rem] font-medium text-dim" aria-hidden>
              {heads.map((d) => (
                <span key={d} className={d === 6 ? "text-accent-text" : ""}>{weekdayNames("short")[d].slice(0, 2)}</span>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-px overflow-hidden rounded-sm border border-line bg-line [&>*]:bg-surface" role="grid" aria-label={t("habits.detail.gridLabel", { month: fmtMonthYear(month) })}>
              {cells.map((date) => {
                if (date.slice(0, 7) !== month.slice(0, 7)) return <span key={date} />;
                const amount = amounts.get(date) ?? 0;
                const future = today < date;
                const before = date < h.started_on;
                const done = !future && !before && (h.kind === "quit" ? amount <= 0 : isDone(h, amount));
                const slipped = h.kind === "quit" && amount > 0;
                const partial = !done && !slipped && amount > 0;
                const editable = !future && date >= addDays(today, -BACKFILL_DAYS);
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={!editable}
                    onClick={() => tapDay(date)}
                    aria-pressed={selecting ? picked.has(date) : undefined}
                    aria-label={t("habits.detail.cell", {
                      date: fmtFullDay(date),
                      selected: selecting && picked.has(date) ? t("habits.detail.selected") : "",
                      state: slipped ? t("habits.state.slipped") : done ? t("habits.state.done") : partial ? t("habits.detail.partly", { amount: String(amount) }) : t("habits.state.notDone"),
                      note: noted.has(date) ? t("habits.detail.hasNote") : "",
                    })}
                    className={`press num relative grid aspect-square place-items-center text-sm transition-colors hover:bg-surface-2 ${
                      future || before ? "text-dim/45" : done || slipped || partial ? "text-dim/50" : weekday(date) === 6 ? "text-accent-text" : "text-ink"
                    } ${date === today ? "ring-2 ring-accent" : ""} ${picked.has(date) ? "bg-accent-soft! ring-2 ring-inset ring-accent" : ""} disabled:cursor-default`}
                  >
                    {Number(date.slice(8))}
                    {done && h.kind !== "quit" && <MarkerX tone={markerFor(h.category)} />}
                    {partial && <MarkerSlash tone={markerFor(h.category)} />}
                    {slipped && <MarkerRing />}
                    {noted.has(date) && <span className="absolute bottom-1 size-1 rounded-full bg-current" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </div>
          {selecting ? (
            <div className="mt-4 flex gap-2">
              <button type="button" className="btn btn-primary flex-1" disabled={!picked.size} onClick={() => void applyPicked(true)}>
                {t("habits.detail.markDone", { n: String(picked.size || "") })}
              </button>
              <button type="button" className="btn flex-1" disabled={!picked.size} onClick={() => void applyPicked(false)}>
                {t("habits.detail.clear", { n: String(picked.size || "") })}
              </button>
            </div>
          ) : (
          <p className="mt-4 text-center text-xs text-dim">
            {t("habits.detail.tapHint", {
              action: h.kind === "check" ? t("habits.detail.tapCheck") : h.kind === "quit" ? t("habits.detail.tapQuit") : t("habits.detail.tapAmount"),
              days: String(BACKFILL_DAYS),
            })}
          </p>
          )}
        </div>
      </Section>
      <Section title={t("habits.detail.notes")} action={
        <button type="button" className="text-sm font-semibold text-accent-text" onClick={() => setSheetDay(today)}>
          {t("habits.detail.noteToday")}
        </button>
      }>
        {notes.length === 0 ? (
          <p className="card p-4 text-sm text-dim">{t("habits.detail.noNotes")}</p>
        ) : (
          <ul className="card divide-y divide-line">
            {notes.slice(0, 30).map((d) => (
              <li key={d.date}>
                <button type="button" className="press w-full px-4 py-3 text-left" disabled={d.date < addDays(today, -BACKFILL_DAYS)} onClick={() => setSheetDay(d.date)}>
                  <span className="block text-xs text-dim">{fmtFullDay(d.date)}</span>
                  <span className="mt-0.5 block text-sm whitespace-pre-line">{d.note}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <p className="mt-3 text-xs text-dim">
        {t("habits.detail.strengthHint", { strength: String(h.strength) })}
      </p>

      {!h.archived && (
        <div className="card mt-8 p-4">
          {h.paused ? (
            <>
              <p className="font-semibold">{h.paused_until ? t("habits.detail.pausedUntil", { date: fmtMonthDay(h.paused_until) }) : t("habits.detail.paused")}</p>
              <p className="mt-1 text-sm text-dim">{t("habits.detail.pausedBody")}</p>
              <button type="button" className="btn btn-secondary mt-3 w-full" onClick={() => void resume()}>
                <PlayCircle size={18} /> {t("habits.detail.resume")}
              </button>
            </>
          ) : pausing ? (
            <>
              <label className="field-label" htmlFor="pause-until">{t("habits.detail.pauseUntil")}</label>
              <input id="pause-until" type="date" className="input" min={today} max={addDays(today, 180)} value={pauseUntil} onChange={(e) => setPauseUntil(e.target.value)} />
              <div className="mt-3 flex gap-2">
                <button type="button" className="btn btn-primary flex-1" onClick={() => void pause()}>{t("habits.detail.pause")}</button>
                <button type="button" className="btn btn-ghost" onClick={() => setPausing(false)}>{t("habits.detail.cancel")}</button>
              </div>
            </>
          ) : (
            <>
              {scheduleLabel(h.days_mask) && <p className="mb-2 text-sm text-dim">{t("habits.detail.planned", { days: scheduleLabel(h.days_mask) ?? "" })}</p>}
              <button type="button" className="btn btn-secondary w-full" onClick={() => setPausing(true)}>
                <PauseCircle size={18} /> {t("habits.detail.pauseHabit")}
              </button>
              <p className="field-hint">{t("habits.detail.pauseHint")}</p>
            </>
          )}
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <button type="button" className="btn btn-secondary flex-1" onClick={() => void archive()}>
          <Archive size={18} /> {h.archived ? t("habits.detail.unarchive") : t("habits.detail.archive")}
        </button>
        <button type="button" className="btn btn-ghost text-danger" onClick={() => void remove()}>
          <Trash size={18} /> {t("habits.detail.delete")}
        </button>
      </div>
      <p className="mt-3 text-center text-xs text-dim">{t("habits.detail.started", { date: fmtMonthDay(h.started_on) })}</p>

      <HabitDaySheet habit={h} day={sheetDay} today={today} onClose={() => setSheetDay(null)} />

      <Sheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={t("habits.detail.editTitle")}
        size="lg"
        footer={
          <button type="button" className="btn btn-primary w-full" disabled={!editing?.name.trim()} onClick={() => void save()}>
            {t("habits.detail.save")}
          </button>
        }
      >
        {editing && <HabitFields draft={editing} onChange={setEditing} categories={catalog.data?.categories ?? {}} editing />}
      </Sheet>
      {confirmSheet}
    </div>
  );
}

const snoozeLength = (minutes: number) => (minutes >= 60 ? t("habits.snooze.hours", { n: String(minutes / 60) }) : t("habits.snooze.minutes", { n: String(minutes) }));

const dayIndex = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Push today's reminder back, or bring it forward again. The worker sends
 * it once when the snooze runs out, and only if the habit still isn't done. */
function SnoozeRow({ habit, onChange }: { habit: Habit; onChange(): Promise<unknown> }) {
  const until = habit.snoozed_until ? new Date(habit.snoozed_until) : null;
  const active = until && until.getTime() > Date.now();
  const snooze = async (minutes: number | null) => {
    try {
      if (minutes == null) await api(`/habits/${habit.id}/snooze`, { method: "DELETE" });
      else await api(`/habits/${habit.id}/snooze`, { method: "POST", body: { minutes } });
      await onChange();
      toast.success(minutes == null ? t("habits.snooze.cancelled") : t("habits.snooze.again", { time: snoozeLength(minutes) }));
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-dim">{active ? t("habits.snooze.until", { time: until!.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) }) : t("habits.snooze.prompt")}</span>
      {active ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void snooze(null)}>
          {t("habits.snooze.cancel")}
        </button>
      ) : (
        [30, 60, 180].map((m) => (
          <button key={m} type="button" className="btn btn-ghost btn-sm border border-line" onClick={() => void snooze(m)}>
            {snoozeLength(m)}
          </button>
        ))
      )}
    </div>
  );
}
