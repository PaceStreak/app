import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart } from "../../components/BarChart";
import { LineChart } from "../../components/LineChart";
import { ProgressPhotos } from "../../components/ProgressPhotos";
import { Lock, Trash } from "../../components/phosphor";
import { toast } from "../../components/toast";
import { Banner, Empty, ErrorState, Loading, PageHeader, Section, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { addDays, fmtMonthDay, fmtProjected, instantFromInput, localDateOf, localToday, timeOfDay, toLocalInput, uuid } from "../../lib/dates";
import type { QueuedRequest } from "../../lib/db";
import { queryClient, useBodyMetrics } from "../../lib/queries";
import { useMe } from "../../lib/session";
import { onQueueChange, sendOrQueue } from "../../lib/requests";
import type { BodyMetric, WeighIn, WeighInMoment, WeightGoal } from "../../lib/types";
import { fromCm, fromKg, parseNumber, toCm, toKg, type LengthUnit } from "../../lib/units";
import { MOMENTS, changeOver, dailySeries, daySwing, goalView, guessMoment, momentLabel, signed } from "../../lib/weight";
import { usePersistentState } from "../../lib/persist";
import { t, type MessageKey } from "../../lib/i18n";

type Tape = "neck_cm" | "shoulders_cm" | "chest_cm" | "waist_cm" | "arm_cm" | "forearm_cm" | "hips_cm" | "thigh_cm" | "calf_cm";
type Field = "body_fat_pct" | "resting_hr" | "sleep_hours" | Tape;
const TAPE: { key: Tape; label: MessageKey; hint?: MessageKey }[] = [
  { key: "waist_cm", label: "body.tape.waist", hint: "body.tape.waistHint" },
  { key: "chest_cm", label: "body.tape.chest" },
  { key: "hips_cm", label: "body.tape.hips" },
  { key: "shoulders_cm", label: "body.tape.shoulders" },
  { key: "neck_cm", label: "body.tape.neck" },
  { key: "arm_cm", label: "body.tape.arm", hint: "body.tape.armHint" },
  { key: "forearm_cm", label: "body.tape.forearm" },
  { key: "thigh_cm", label: "body.tape.thigh" },
  { key: "calf_cm", label: "body.tape.calf" },
];
const DAILY: { key: Field; label: MessageKey; suffix: string }[] = [
  { key: "sleep_hours", label: "body.daily.sleep", suffix: "h" },
  { key: "resting_hr", label: "body.daily.restingHr", suffix: "bpm" },
  { key: "body_fat_pct", label: "body.daily.bodyFat", suffix: "%" },
];
const FIELDS: Field[] = [...DAILY.map((d) => d.key), ...TAPE.map((tape) => tape.key)];
const isTape = (f: Field): f is Tape => f.endsWith("_cm");
const labelOf = (f: Field) => t(DAILY.find((d) => d.key === f)?.label ?? TAPE.find((tape) => tape.key === f)!.label);

export default function Body() {
  const me = useMe();
  const wu = me.profile.weight_unit;
  const today = localToday(me.profile.timezone);
  const weighs = useQuery({ queryKey: ["weigh-ins"], queryFn: () => api<WeighIn[]>("/weigh-ins?days=730") });
  // Kept on the device: a day's measures are saved whole, so saving needs this copy even with no signal.
  const q = useBodyMetrics();
  const [measureDay, setMeasureDay] = useState(today);
  const lu: LengthUnit = me.profile.distance_unit === "mi" ? "in" : "cm";
  const goalQ = useQuery({ queryKey: ["weight-goal"], queryFn: () => api<WeightGoal | null>("/weight-goal") });
  // Writes made with no signal, shown straight away and sent later.
  const [queue, setQueue] = useState<QueuedRequest[]>([]);
  useEffect(() => { return onQueueChange(setQueue); }, []);
  // The day as it will be once the queue is sent: the newest queued write for it wins over the server's copy.
  const queuedDay = queue.findLast((r) => r.path === `/body-metrics/${measureDay}`);
  const onDay: Partial<BodyMetric> | undefined = queuedDay
    ? queuedDay.method === "PUT"
      ? (queuedDay.body as Partial<BodyMetric>)
      : undefined
    : q.data?.find((m) => m.date === measureDay);

  const [kg, setKg] = useState("");
  const [moment, setMoment] = useState<WeighInMoment>(() => { return guessMoment(new Date().getHours()); });
  const [when, setWhen] = useState<string | null>(null);
  const [filter, setFilter] = useState<WeighInMoment | "all">("all");
  const [range, setRange] = usePersistentState<30 | 90 | 365>("body.range", 90, [30, 90, 365]);
  const [form, setForm] = useState<Partial<Record<Field, string>>>({});
  const [chart, setChart] = usePersistentState<Field>("body.chart", "sleep_hours", FIELDS);
  const [busy, setBusy] = useState(false);
  const weighing = useRef(false);

  const kgText = (v: number, digits = 1) => `${fromKg(v, wu).toFixed(digits)} ${wu}`;

  const weighIn = async () => {
    const value = parseNumber(kg);
    // Enter in the field skips the disabled button: one weigh-in per press.
    if (value == null || value <= 0 || weighing.current) return;
    const at = when == null ? new Date() : instantFromInput(when);
    if (!at) return void toast.error(t("body.weighIn.badTime"));
    weighing.current = true;
    setBusy(true);
    try {
      const result = await sendOrQueue(`/weigh-ins/${uuid()}`, "PUT", {
        weighed_at: at.toISOString(),
        moment,
        weight_kg: toKg(value, wu),
      });
      setKg("");
      setWhen(null);
      await queryClient.invalidateQueries({ queryKey: ["weigh-ins"] });
      toast.success(result === "queued" ? t("body.savedOffline") : t("body.weighIn.saved", { moment: momentLabel(moment).toLowerCase() }));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      weighing.current = false;
      setBusy(false);
    }
  };

  const removeWeighIn = async (id: string) => {
    try {
      await sendOrQueue(`/weigh-ins/${id}`, "DELETE");
      await queryClient.invalidateQueries({ queryKey: ["weigh-ins"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      // The server replaces the whole day, so carry over what isn't being changed (and saving waits for the
      // day's measures to load, or it would wipe them).
      const body = Object.fromEntries(
        FIELDS.map((f) => {
          const typed = parseNumber(form[f] ?? "");
          const value = typed == null ? (onDay?.[f] ?? null) : isTape(f) ? Math.round(toCm(typed, lu) * 10) / 10 : typed;
          return [f, value];
        }),
      );
      const result = await sendOrQueue(`/body-metrics/${measureDay}`, "PUT", { ...body, note: onDay?.note ?? null });
      setForm({});
      await queryClient.invalidateQueries({ queryKey: ["body"] });
      toast.success(result === "queued" ? t("body.savedOffline") : measureDay === today ? t("body.measure.savedToday") : t("body.measure.savedFor", { date: fmtMonthDay(measureDay) }));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (date: string) => {
    try {
      await sendOrQueue(`/body-metrics/${date}`, "DELETE");
      await queryClient.invalidateQueries({ queryKey: ["body"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const tz = me.profile.timezone;
  const all = useMemo(() => {
    const deleted = new Set(queue.filter((r) => r.method === "DELETE" && r.path.startsWith("/weigh-ins/")).map((r) => r.path.slice(11)));
    const pending: WeighIn[] = queue
      .filter((r) => r.method === "PUT" && r.path.startsWith("/weigh-ins/"))
      .map((r) => {
        const b = r.body as { weighed_at: string; moment: WeighInMoment; weight_kg: number };
        return { id: r.path.slice(11), weighed_at: b.weighed_at, date: localDateOf(new Date(b.weighed_at), tz), moment: b.moment, weight_kg: b.weight_kg, note: null, pending: true };
      });
    const known = new Set(pending.map((w) => w.id));
    return [...(weighs.data ?? []).filter((w) => !deleted.has(w.id) && !known.has(w.id)), ...pending].sort((x, y) => (x.weighed_at < y.weighed_at ? -1 : 1));
  }, [weighs.data, queue, tz]);
  const series = useMemo(() => dailySeries(all, filter), [all, filter]);
  // Goals are measured on every reading, the same basis the server starts them from.
  const allSeries = useMemo(() => dailySeries(all), [all]);
  const shown = series.filter((p) => p.date > addDays(today, -range));
  const todaysWeighs = all.filter((w) => w.date === today);
  const swing = daySwing(all, today);
  const changes = ([7, 30, 90] as const).map((d) => ({ days: d, c: changeOver(series, d) }));
  const usedMoments = new Set(all.map((w) => w.moment));

  const metricSeries = (q.data ?? []).filter((m) => m[chart] != null).slice(-30);
  const len = (cm: number) => Math.round(fromCm(cm, lu) * 10) / 10;
  const show = (f: Field, v: number) => (isTape(f) ? len(v) : v);
  const fmt = (m: BodyMetric, f: Field, named = false) => {
    const v = m[f];
    if (v == null) return "";
    if (f === "body_fat_pct") return t("body.fmt.fat", { value: String(v) });
    if (f === "resting_hr") return `${v} bpm`;
    if (f === "sleep_hours") return t("body.fmt.sleep", { value: String(v) });
    return `${named ? `${labelOf(f).toLowerCase()} ` : ""}${len(v)} ${lu}`;
  };
  // Latest value of each field, for placeholders and the progress table.
  const latest = (f: Field) => [...(q.data ?? [])].reverse().find((m) => m[f] != null);
  const first = (f: Field) => (q.data ?? []).find((m) => m[f] != null);

  const input = (f: Field, label: string, suffix: string, hint?: string) => {
    const known = onDay?.[f] ?? latest(f)?.[f];
    return (
      <div>
        <label className="field-label" htmlFor={`b-${f}`}>
          {label} {hint && <span className="font-normal text-dim">· {hint}</span>}
        </label>
        <div className="relative">
          <input id={`b-${f}`} className="input num pr-12" inputMode="decimal" placeholder={known != null ? String(show(f, known)) : ""} value={form[f] ?? ""} onChange={(e) => setForm({ ...form, [f]: e.target.value })} />
          <span className="absolute inset-y-0 right-4 flex items-center text-sm text-dim">{suffix}</span>
        </div>
      </div>
    );
  };
  const tapeProgress = TAPE.map((tape) => ({ ...tape, last: latest(tape.key), first: first(tape.key) })).filter((tape) => tape.last);

  return (
    <div>
      <PageHeader title={t("body.title")} back="/progress" />
      <Banner icon={<Lock size={18} />}>
        {t("body.private")}
      </Banner>

      <Section title={t("body.weighIn.title")}>
        <div className="card space-y-4 p-4">
          <div>
            <label className="field-label" htmlFor="w-kg">{t("body.weighIn.weight")}</label>
            <div className="relative">
              <input id="w-kg" className="input num pr-12 text-lg" inputMode="decimal" autoComplete="off" value={kg} onChange={(e) => setKg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void weighIn()} />
              <span className="absolute inset-y-0 right-4 flex items-center text-sm text-dim">{wu}</span>
            </div>
          </div>
          <div>
            <p className="field-label">{t("body.weighIn.when")}</p>
            <Segmented label={t("body.weighIn.when")} value={moment} onChange={setMoment} options={MOMENTS.map((m) => ({ value: m.value, label: t(m.short) }))} />
          </div>
          {when == null ? (
            <button type="button" className="text-sm text-dim underline underline-offset-2" onClick={() => setWhen(toLocalInput(new Date().toISOString()))}>
              {t("body.weighIn.earlier")}
            </button>
          ) : (
            <div>
              <label className="field-label" htmlFor="w-when">{t("body.weighIn.time")}</label>
              <input id="w-when" type="datetime-local" className="input" value={when} min={toLocalInput(new Date(Date.now() - 30 * 86_400_000).toISOString())} max={toLocalInput(new Date().toISOString())} onChange={(e) => setWhen(e.target.value)} />
            </div>
          )}
          <button type="button" className="btn btn-primary w-full" disabled={busy || !parseNumber(kg)} onClick={() => void weighIn()}>
            {t("body.weighIn.save")}
          </button>
          {todaysWeighs.length > 0 && (
            <div className="border-t border-line pt-3">
              <ul className="space-y-1.5 text-sm">
                {todaysWeighs.map((w) => (
                  <li key={w.id} className="flex items-center gap-3">
                    <span className="w-16 shrink-0 text-dim">{timeOfDay(w.weighed_at)}</span>
                    <span className="flex-1 truncate text-muted">{momentLabel(w.moment)}</span>
                    <span className="num">{kgText(w.weight_kg)}</span>
                    {w.pending && <span className="chip h-5 px-1.5 text-[0.7rem]" title={t("body.weighIn.pendingTitle")}>{t("body.weighIn.pending")}</span>}
                    <button type="button" className="btn btn-ghost btn-icon btn-sm text-dim" aria-label={t("body.weighIn.delete", { time: timeOfDay(w.weighed_at) })} onClick={() => void removeWeighIn(w.id)}>
                      <Trash size={16} />
                    </button>
                  </li>
                ))}
              </ul>
              {swing != null && (
                <p className="mt-2 text-xs text-dim">
                  {t("body.weighIn.swing", { swing: kgText(swing) })}
                </p>
              )}
            </div>
          )}
        </div>
      </Section>

      {weighs.isError ? (
        <ErrorState error={weighs.error} onRetry={() => void weighs.refetch()} />
      ) : !weighs.data ? (
        <Loading />
      ) : all.length > 0 ? (
        <Section title={t("body.trend.title")}>
          <div className="card space-y-4 p-4">
            <Segmented
              label={t("body.trend.which")}
              value={filter}
              onChange={setFilter}
              options={[{ value: "all" as const, label: t("body.trend.all") }, ...MOMENTS.filter((m) => m.value !== "other" && usedMoments.has(m.value)).map((m) => ({ value: m.value, label: t(m.short) }))]}
            />
            {series.length === 0 ? (
              <p className="py-8 text-center text-sm text-dim">{t("body.trend.noneAtTime")}</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                  <div>
                    <p className="text-sm text-dim">{t("body.trend.average")}</p>
                    <p className="num mt-0.5 text-2xl font-semibold tracking-tight">{kgText(series[series.length - 1].avg)}</p>
                  </div>
                  {changes.map(({ days, c }) => (
                    <div key={days}>
                      <p className="text-sm text-dim">{t("body.trend.days", { days })}</p>
                      {c ? (
                        <>
                          <p className="num mt-0.5 text-lg font-semibold">{signed(fromKg(c.kg, wu))} {wu}</p>
                          <p className="num text-sm text-muted">{signed(c.pct, 2)}%</p>
                        </>
                      ) : (
                        <p className="mt-0.5 text-sm text-dim">{t("body.trend.notEnough")}</p>
                      )}
                    </div>
                  ))}
                </div>
                <Segmented label={t("body.trend.range")} value={range} onChange={setRange} options={[{ value: 30 as const, label: t("body.trend.range30") }, { value: 90 as const, label: t("body.trend.range90") }, { value: 365 as const, label: t("body.trend.range365") }]} />
                {shown.length ? (
                  <LineChart
                    title={t("body.trend.chart")}
                    unit={wu}
                    points={shown.map((p) => ({ key: p.date, label: fmtMonthDay(p.date), value: fromKg(p.kg, wu), trend: fromKg(p.avg, wu), display: kgText(p.kg), trendDisplay: kgText(p.avg) }))}
                  />
                ) : (
                  <p className="py-8 text-center text-sm text-dim">{t("body.trend.emptyRange")}</p>
                )}
                <p className="text-xs text-dim">
                  {t("body.trend.note")}
                </p>
              </>
            )}
          </div>
        </Section>
      ) : null}

      {all.length > 0 && (
        <Section title={t("body.goal.title")}>
          <GoalCard goal={goalQ.data ?? null} loading={!goalQ.isFetched} series={allSeries} today={today} unit={wu} />
        </Section>
      )}

      <Section title={t("body.photos")}>
        <ProgressPhotos today={today} />
      </Section>

      <Section title={t("body.measure.title")}>
        <div className="card space-y-5 p-4">
          <div>
            <label className="field-label" htmlFor="m-day">{t("body.measure.day")}</label>
            <input id="m-day" type="date" className="input" value={measureDay} max={today} min={addDays(today, -365)} onChange={(e) => { setMeasureDay(e.target.value || today); setForm({}); }} />
          </div>
          <div className="grid grid-cols-3 gap-3">{DAILY.map((d) => <div key={d.key}>{input(d.key, t(d.label), d.suffix)}</div>)}</div>
          <div>
            <p className="font-semibold">{t("body.measure.tape")}</p>
            <p className="field-hint mt-0.5">{t("body.measure.tapeHint")}</p>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{TAPE.map((tape) => <div key={tape.key}>{input(tape.key, t(tape.label), lu, tape.hint && t(tape.hint))}</div>)}</div>
          </div>
          <button type="button" className="btn btn-primary w-full" disabled={busy || !q.data || Object.values(form).every((v) => !v)} onClick={() => void save()}>
            {measureDay === today ? t("body.measure.saveToday") : t("body.measure.saveFor", { date: fmtMonthDay(measureDay) })}
          </button>
          {!q.data && q.isError && <p className="text-xs text-dim">{t("body.measure.waiting")}</p>}
          <p className="text-xs text-dim">{t("body.measure.note")}</p>
        </div>
      </Section>

      {tapeProgress.length > 0 && (
        <Section title={t("body.tapeProgress.title")}>
          <ul className="card divide-y divide-line">
            {tapeProgress.map((tape) => {
              const now = tape.last![tape.key]!;
              const was = tape.first![tape.key]!;
              const delta = len(now) - len(was);
              return (
                <li key={tape.key}>
                  <button type="button" className="press flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => setChart(tape.key)}>
                    <span className="flex-1 font-medium">{t(tape.label)}</span>
                    <span className="num font-semibold">{len(now)} {lu}</span>
                    <span className={`num w-24 text-right text-sm ${delta === 0 ? "text-dim" : "text-muted"}`}>
                      {tape.first!.date === tape.last!.date ? t("body.tapeProgress.first") : t("body.tapeProgress.since", { delta: signed(delta), date: fmtMonthDay(tape.first!.date) })}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {q.isError && !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading />
      ) : q.data.length === 0 && all.length === 0 ? (
        <Empty title={t("body.empty.title")} body={t("body.empty.body")} />
      ) : (
        <>
          {q.data.length > 0 && (
            <Section title={t("body.measures.title")}>
              <div className="card p-4">
                <label className="sr-only" htmlFor="m-chart">{t("body.measures.measure")}</label>
                <select id="m-chart" className="input" value={chart} onChange={(e) => setChart(e.target.value as Field)}>
                  {FIELDS.filter((f) => (q.data ?? []).some((m) => m[f] != null)).map((f) => (
                    <option key={f} value={f}>{labelOf(f)}</option>
                  ))}
                </select>
                <div className="mt-5">
                  {metricSeries.length ? (
                    <BarChart title={t("body.measures.chart")} bars={metricSeries.map((m) => ({ key: m.date, label: fmtMonthDay(m.date), value: show(chart, m[chart]!), display: fmt(m, chart) }))} />
                  ) : (
                    <p className="py-8 text-center text-sm text-dim">{t("body.measures.empty")}</p>
                  )}
                </div>
              </div>
            </Section>
          )}
          <Section title={t("body.history")}>
            <ul className="card divide-y divide-line">
              {historyDays(all, q.data).slice(0, 60).map((day) => {
                const dayWeighs = all.filter((w) => w.date === day);
                const m = q.data?.find((x) => x.date === day);
                const parts = [
                  ...dayWeighs.map((w) => `${kgText(w.weight_kg)} ${t(MOMENTS.find((x) => x.value === w.moment)!.short).toLowerCase()}`),
                  ...(m ? FIELDS.map((f) => fmt(m, f, true)) : []),
                ].filter(Boolean);
                return (
                  <li key={day} className="flex items-center gap-3 px-4 py-3 text-sm">
                    <span className="w-16 shrink-0 text-dim">{fmtMonthDay(day)}</span>
                    <span className="num flex-1 truncate">{parts.join(" · ")}</span>
                    {m && (
                      <button type="button" className="btn btn-ghost btn-icon btn-sm text-dim" aria-label={t("body.history.delete", { date: fmtMonthDay(day) })} onClick={() => void remove(day)}>
                        <Trash size={16} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}

function historyDays(weighs: WeighIn[], metrics: BodyMetric[]): string[] {
  return [...new Set([...weighs.map((w) => w.date), ...metrics.map((m) => m.date)])].sort().reverse();
}

function GoalCard({ goal, loading, series, today, unit }: { goal: WeightGoal | null; loading: boolean; series: ReturnType<typeof dailySeries>; today: string; unit: "kg" | "lb" }) {
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState("");
  const [step, setStep] = useState(unit === "kg" ? 2 : 5);
  const view = goal ? goalView(series, goal, today) : null;
  const fmt = (kg: number) => `${fromKg(kg, unit).toFixed(1)} ${unit}`;

  const save = async () => {
    const value = parseNumber(target);
    if (value == null) return;
    try {
      await api("/weight-goal", { method: "PUT", body: { target_kg: toKg(value, unit), milestone_kg: toKg(step, unit) } });
      setEditing(false);
      setTarget("");
      await queryClient.invalidateQueries({ queryKey: ["weight-goal"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const clear = async () => {
    try {
      await api("/weight-goal", { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: ["weight-goal"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  if (loading) return <Loading rows={1} />;
  if (!goal || editing) {
    return (
      <div className="card space-y-4 p-4">
        <p className="text-sm text-muted">
          {t("body.goal.intro")}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="field-label" htmlFor="goal-target">{t("body.goal.target")}</label>
            <div className="relative">
              <input id="goal-target" className="input num pr-12" inputMode="decimal" value={target} placeholder={goal ? fromKg(goal.target_kg, unit).toFixed(1) : ""} onChange={(e) => setTarget(e.target.value)} />
              <span className="absolute inset-y-0 right-4 flex items-center text-sm text-dim">{unit}</span>
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="goal-step">{t("body.goal.step")}</label>
            <select id="goal-step" className="input" value={step} onChange={(e) => setStep(Number(e.target.value))}>
              {(unit === "kg" ? [1, 2, 5] : [2, 5, 10]).map((v) => (
                <option key={v} value={v}>{v} {unit}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex gap-2">
          {goal && (
            <button type="button" className="btn btn-ghost flex-1" onClick={() => setEditing(false)}>
              {t("body.goal.cancel")}
            </button>
          )}
          <button type="button" className="btn btn-secondary flex-1" disabled={parseNumber(target) == null} onClick={() => void save()}>
            {goal ? t("body.goal.update") : t("body.goal.set")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold">
          {fmt(goal.target_kg)} <span className="text-sm font-normal text-dim">{t("body.goal.from", { from: fmt(goal.start_kg), date: fmtMonthDay(goal.set_on) })}</span>
        </p>
        <button type="button" className="text-sm text-dim underline underline-offset-2" onClick={() => setEditing(true)}>
          {t("body.goal.change")}
        </button>
      </div>
      {view && (
        <>
          <div className="h-2 overflow-hidden rounded-none bg-surface-2" role="progressbar" aria-valuenow={Math.round(view.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={t("body.goal.progress")}>
            <div className="h-full rounded-none bg-accent" style={{ width: `${view.progress * 100}%` }} />
          </div>
          <p className="text-sm text-muted">
            {view.reached
              ? t("body.goal.reached", { current: fmt(view.current) })
              : t("body.goal.now", { current: fmt(view.current), passed: String(view.milestonesPassed), total: String(view.milestonesTotal), next: fmt(view.nextMilestone!) })}
          </p>
          {!view.reached && (
            <p className="text-sm text-dim">
              {view.eta
                ? t("body.goal.eta", { rate: signed(fromKg(view.rate!, unit)), unit, date: fmtProjected(view.eta, today) })
                : view.rate == null
                  ? t("body.goal.noPace")
                  : t("body.goal.wrongWay")}
            </p>
          )}
        </>
      )}
      <button type="button" className="text-xs text-dim underline underline-offset-2" onClick={() => void clear()}>
        {t("body.goal.clear")}
      </button>
    </div>
  );
}
