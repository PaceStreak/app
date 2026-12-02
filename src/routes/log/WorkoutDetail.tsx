import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { DisciplineIcon } from "../../components/icons";
import { ArrowsClockwise, CloudArrowUp, Fire, Lock, PencilSimple, Sneaker, Trash, Trophy, WarningCircle } from "../../components/phosphor";
import { toast } from "../../components/toast";
import { Banner, ErrorState, PageHeader } from "../../components/ui";
import { workoutTitle } from "../../components/WorkoutRow";
import { api } from "../../lib/api";
import { currentDay, fmtFullDay, timeOfDay } from "../../lib/dates";
import { useDayRollover } from "../../lib/useDay";
import { onWorkoutsChanged } from "../../lib/db";
import { readWorkout, useGear, useLibrary, useStats, useWorkouts } from "../../lib/queries";
import { useMe } from "../../lib/session";
import { deleteWorkout, discardFailed, repeatWorkout, saveWorkout } from "../../lib/sync";
import { EFFORT, FEEL, exerciseOrder, localWeek, volumeKg } from "../../lib/training";
import type { RecordRow, Workout } from "../../lib/types";
import { clock, distance, duration, pace, speed, weight as fmtWeight, compact } from "../../lib/units";
import { FeelIcon } from "./FeelIcon";
import { t, type MessageKey } from "../../lib/i18n";

const SORENESS: MessageKey[] = ["log.detail.soreness0", "log.detail.soreness1", "log.detail.soreness2", "log.detail.soreness3"];
const PUMP: MessageKey[] = ["log.detail.pump0", "log.detail.pump1", "log.detail.pump2"];

export default function WorkoutDetail() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const me = useMe();
  // Re-renders at midnight, so "today" below moves on with the clock. A hook, so above every early return.
  useDayRollover(me.profile.timezone);
  const lib = useLibrary();
  const stats = useStats();
  const all = useWorkouts();
  const gearList = useGear();
  const navigate = useNavigate();
  const [w, setW] = useState<Workout | null | undefined>(undefined);
  const [confirmSheet, ask] = useConfirm();
  const done = params.get("done") === "1";
  const unit = me.profile.weight_unit;
  const dunit = me.profile.distance_unit;

  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void readWorkout(id).then(
        (x) => {
          if (!alive) return;
          setW(x && !x.deleted_at ? x : null);
          setError(null);
        },
        (err: unknown) => alive && setError(err),
      );
    load();
    const off = onWorkoutsChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, [id, attempt]);

  const records = useQuery({
    queryKey: ["records"],
    queryFn: () => {
      return api<{ current: RecordRow[]; recent: RecordRow[] }>("/me/records");
    },
  });
  const prs = useMemo(
    () => [...(records.data?.recent ?? []), ...(records.data?.current ?? [])].filter((r, i, arr) => r.workout_id === id && r.previous != null && arr.findIndex((x) => x.key === r.key && x.date === r.date) === i),
    [records.data, id],
  );

  const gear = w?.gear_id ? gearList.data?.find((g) => g.id === w.gear_id) : undefined;

  if (w === undefined) {
    if (error) return <ErrorState error={error} onRetry={() => setAttempt((n) => n + 1)} />;
    return <div className="skeleton mt-6 h-64" />;
  }
  if (w === null)
    return (
      <div className="pt-16 text-center">
        <p className="font-semibold">{t("log.detail.missing")}</p>
        <p className="mt-1 text-muted">{t("log.detail.missingBody")}</p>
        <Link to="/history" className="btn btn-secondary mt-6">
          {t("log.detail.all")}
        </Link>
      </div>
    );

  const order = exerciseOrder(w);
  const volume = volumeKg(w);
  const today = currentDay(stats.data?.today, me.profile.timezone);
  const week = localWeek(all ?? [], stats.data?.chains[0] ?? null, today, me.profile.week_starts_on);
  const target = stats.data?.chains[0]?.this_week_target ?? 3;

  const remove = async () => {
    if (!(await ask({ title: t("log.detail.deleteTitle"), body: t("log.detail.deleteBody"), confirm: t("log.detail.deleteConfirm"), danger: true }))) return;
    try {
      await deleteWorkout(w.id);
    } catch {
      return void toast.error(t("log.delete.failed"));
    }
    // Undo re-saves it: a newer save un-deletes it everywhere, offline or not,
    // and clears its trash entry on the server.
    toast(t("log.detail.deleted"), { duration: 7000, action: { label: t("log.detail.undo"), onClick: () => void saveWorkout(w).then(() => toast.success(t("log.detail.restored"))) } });
    navigate("/history", { replace: true });
  };

  const again = async () => {
    let copy: Workout;
    try {
      copy = await repeatWorkout(w, today);
    } catch {
      return void toast.error(t("log.save.failed"));
    }
    toast.success(t("log.detail.again"), { body: t("log.detail.againBody"), action: { label: t("log.detail.undo"), onClick: () => void deleteWorkout(copy.id) } });
    navigate(`/workouts/${copy.id}`, { replace: true });
  };

  const metric = (label: string, value: string | null | undefined) =>
    value ? (
      <div>
        <dt className="text-sm text-dim">{label}</dt>
        <dd className="num mt-0.5 text-xl font-semibold tracking-tight">{value}</dd>
      </div>
    ) : null;

  return (
    <div>
      <PageHeader
        back="/history"
        title={workoutTitle(w, lib)}
        subtitle={
          <>
            <Link to={`/day/${w.local_date}`} className="underline decoration-dotted underline-offset-4 hover:text-ink">
              {fmtFullDay(w.local_date)}
            </Link>
            {` · ${timeOfDay(w.started_at)}`}
          </>
        }
        action={
          <Link to={`/workouts/${w.id}/edit`} className="btn btn-secondary btn-sm">
            <PencilSimple size={16} /> {t("log.detail.edit")}
          </Link>
        }
      />

      {done && (
        <div className="card-raised coach-lead-done mb-5 p-5" data-tone="accent">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-md bg-accent text-accent-ink">
              <Fire size={22} weight="fill" />
            </span>
            <div>
              <p className="text-lg font-semibold tracking-tight">{week.count >= target ? t("log.detail.weekKept") : t("log.detail.saved")}</p>
              <p className="text-sm text-muted">
                {t(week.count >= target ? "log.detail.weekDoneBody" : "log.detail.weekBody", { days: String(week.count), target: String(target) })}
              </p>
            </div>
          </div>
        </div>
      )}

      {w._error ? (
        <Banner
          tone="danger"
          icon={<WarningCircle size={20} />}
          action={
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => void discardFailed(w.id)}>
              {t("log.detail.discard")}
            </button>
          }
        >
          {t("log.detail.error", { error: w._error })}
        </Banner>
      ) : w._pending ? (
        <Banner icon={<CloudArrowUp size={20} />}>{t("log.detail.pending")}</Banner>
      ) : null}

      <div className="card mt-4 p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-md bg-surface-2">
            <DisciplineIcon id={w.discipline} size={22} />
          </span>
          <span className="font-medium text-muted">{lib?.discipline(w.discipline)?.name}</span>
          {w.feel && (
            <span className="chip ml-auto">
              <FeelIcon value={w.feel} size={16} /> {FEEL[w.feel - 1]?.label}
            </span>
          )}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3">
          {metric(t("log.detail.duration"), duration(w.duration_sec))}
          {metric(t("log.detail.distance"), distance(w.distance_m, dunit))}
          {w.discipline === "ride" ? metric(t("log.detail.speed"), speed(w.duration_sec, w.distance_m, dunit)) : metric(t("log.detail.pace"), pace(w.duration_sec, w.distance_m, dunit))}
          {metric(t("log.detail.elevation"), w.elevation_m ? t("log.detail.metres", { n: String(Math.round(w.elevation_m)) }) : null)}
          {metric(t("log.detail.effort"), w.effort ? (EFFORT.find((e) => e.value >= (w.effort ?? 0))?.label ?? `${w.effort}/10`) : null)}
          {metric(t("log.detail.workingSets"), w.sets.filter((s) => s.completed && s.kind !== "warmup").length ? String(w.sets.filter((s) => s.completed && s.kind !== "warmup").length) : null)}
          {metric(t("log.detail.volume"), volume ? `${compact(unit === "kg" ? volume : volume / 0.45359237)} ${unit}` : null)}
          {metric(t("log.detail.avgHr"), w.avg_hr ? t("log.detail.bpm", { n: String(w.avg_hr) }) : null)}
          {metric(t("log.detail.maxHr"), w.max_hr ? t("log.detail.bpm", { n: String(w.max_hr) }) : null)}
          {metric(t("log.detail.soreness"), w.soreness != null && SORENESS[w.soreness] ? t(SORENESS[w.soreness]) : null)}
          {metric(t("log.detail.pump"), w.pump != null && PUMP[w.pump] ? t(PUMP[w.pump]) : null)}
        </dl>
      </div>

      {prs.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 flex items-center gap-2 font-semibold">
            <Trophy size={18} weight="fill" className="text-accent-text" /> {t("log.detail.prs")}
          </h2>
          <div className="card divide-y divide-line">
            {prs.map((r) => (
              <div key={r.key} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0 truncate">{r.label}</span>
                <span className="num shrink-0 text-sm text-accent-text">+{r.gain_pct?.toFixed(1)}%</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {order.length > 0 && (
        <section className="mt-5 space-y-3">
          {order.map((exId) => {
            const ex = lib?.byId.get(exId);
            const sets = w.sets.filter((s) => s.exercise_id === exId).sort((a, b) => a.set_index - b.set_index);
            let n = 0;
            return (
              <div key={exId} className="card p-4">
                <Link to={`/exercises/${exId}`} className="font-semibold hover:underline">
                  {ex?.name ?? t("log.detail.exercise")}
                </Link>
                <ol className="mt-2 space-y-1">
                  {sets.map((s) => {
                    if (s.kind === "work") n++;
                    return (
                      <li key={`${s.set_index}`} className={`num flex items-center gap-3 text-[0.95rem] ${s.completed ? "" : "text-dim line-through"}`}>
                        <span className="w-6 text-sm text-dim">{s.kind === "work" ? n : s.kind[0].toUpperCase()}</span>
                        <span className="flex-1">
                          {ex?.load_type === "time"
                            ? t("log.detail.seconds", { n: String(s.duration_sec ?? 0) })
                            : ex?.load_type === "bodyweight"
                              ? t("log.detail.reps", { n: String(s.reps ?? 0) })
                              : `${fmtWeight(s.weight_kg, unit) || "0"} × ${s.reps ?? 0}`}
                        </span>
                        {s.rpe && <span className="text-sm text-dim">{t("log.detail.rpe", { n: String(s.rpe) })}</span>}
                      </li>
                    );
                  })}
                </ol>
              </div>
            );
          })}
        </section>
      )}

      {(w.splits?.length ?? 0) > 0 && <Splits splits={w.splits!} />}
      {(w.hr_zones ?? []).some((z) => z > 0) && <Zones zones={w.hr_zones!} />}

      {((w.tags?.length ?? 0) > 0 || gear) && (
        <section className="mt-5 flex flex-wrap items-center gap-1.5" aria-label={t("log.detail.tagsGear")}>
          {w.tags?.map((tag) => (
            <Link key={tag} to={`/history?q=${encodeURIComponent(`#${tag}`)}`} className="press chip">
              #{tag}
            </Link>
          ))}
          {gear && (
            <Link to="/settings/gear" className="press chip">
              <Sneaker size={14} aria-hidden /> {gear.name}
            </Link>
          )}
          <span className="sr-only">{t("log.detail.tagsPrivate")}</span>
        </section>
      )}

      {w.notes && (
        <section className="card mt-5 p-4">
          <p className="mb-1 flex items-center gap-1.5 text-sm text-dim">
            <Lock size={14} /> {t("log.detail.notes")}
          </p>
          <p className="whitespace-pre-wrap">{w.notes}</p>
        </section>
      )}

      <div className="mt-8 flex gap-3">
        <button type="button" className="btn btn-secondary flex-1" onClick={again}>
          <ArrowsClockwise size={18} /> {t("log.detail.logAgain")}
        </button>
        <button type="button" className="btn btn-danger" onClick={remove} aria-label={t("log.detail.delete")}>
          <Trash size={18} />
        </button>
      </div>
      {confirmSheet}
    </div>
  );
}

/** Per-kilometre times from an imported track. Private session detail:
 * the fastest kilometre is marked in text, not only by colour. */
function Splits({ splits }: { splits: { m: number; sec: number }[] }) {
  const whole = splits.filter((s) => s.m === 1000);
  const fastest = whole.length > 1 ? Math.min(...whole.map((s) => s.sec)) : null;
  let km = 0;
  return (
    <section className="card mt-5 p-4" aria-labelledby="splits-title">
      <h2 id="splits-title" className="font-semibold">{t("log.splits.title")}</h2>
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr className="text-left text-dim">
            <th scope="col" className="py-1 font-medium">{t("log.splits.km")}</th>
            <th scope="col" className="py-1 text-right font-medium">{t("log.splits.time")}</th>
            <th scope="col" className="py-1 text-right font-medium">{t("log.splits.pace")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {splits.map((s, i) => {
            km += s.m / 1000;
            const pace = s.sec / (s.m / 1000);
            const best = s.m === 1000 && s.sec === fastest;
            return (
              <tr key={i} className={best ? "font-semibold" : ""}>
                <th scope="row" className="num py-1.5 text-left font-normal">
                  {s.m === 1000 ? Math.round(km) : km.toFixed(2)}
                  {best && <span className="ml-1.5 text-accent-text">{t("log.splits.fastest")}</span>}
                </th>
                <td className="num py-1.5 text-right">{clock(s.sec)}</td>
                <td className="num py-1.5 text-right">{clock(Math.round(pace))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const ZONE_NAMES: MessageKey[] = ["log.zones.1", "log.zones.2", "log.zones.3", "log.zones.4", "log.zones.5"];

/** Time in each heart-rate zone, as bars and as text. Zones are shares of
 * max heart rate (50/60/70/80/90%), set in Settings or estimated from age. */
function Zones({ zones }: { zones: number[] }) {
  const total = zones.reduce((a, b) => a + b, 0) || 1;
  return (
    <section className="card mt-5 p-4" aria-labelledby="zones-title">
      <h2 id="zones-title" className="font-semibold">{t("log.zones.title")}</h2>
      <ul className="mt-3 space-y-2">
        {zones.map((sec, i) => (
          <li key={i} className="grid grid-cols-[92px_1fr_52px] items-center gap-3 text-sm">
            <span className="text-muted">
              {i + 1} · {ZONE_NAMES[i] ? t(ZONE_NAMES[i]) : ""}
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-surface-2">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${(sec / total) * 100}%` }} />
            </span>
            <span className="num text-right text-dim">{t("log.zones.minutes", { n: String(Math.round(sec / 60)) })}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-dim">{t("log.zones.note")}</p>
    </section>
  );
}
