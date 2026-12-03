import { rememberRest, rememberedRest } from "../../lib/persist";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { TagInput } from "../../components/TagsGear";
import { ExercisePicker } from "../../components/ExercisePicker";
import {
  ArrowDown,
  ArrowUp,
  ArrowsClockwise,
  Barbell,
  Check,
  DotsThreeVertical,
  Info,
  Keyboard,
  Link as Link2,
  LinkBreak,
  Plus,
  PushPin,
  Thermometer,
  Timer,
  Trash,
  Trophy,
  X,
} from "../../components/phosphor";
import { PlateCalculator } from "../../components/PlateCalculator";
import { RestBar, useRestTimer } from "../../components/RestTimer";
import { Sheet } from "../../components/Sheet";
import { ErrorState, FieldError } from "../../components/ui";
import { toast } from "../../components/toast";
import { localDateOf, uuid } from "../../lib/dates";
import { api } from "../../lib/api";
import { kvGet, kvSet } from "../../lib/db";
import { haptic, prefs } from "../../lib/prefs";
import { queryClient, readWorkout, useExerciseNotes, useGyms, useLibrary, useLibraryQuery, useRoutines, useWorkouts, type LibraryIndex } from "../../lib/queries";
import { sendOrQueue } from "../../lib/requests";
import { useMe } from "../../lib/session";
import { saveWorkout } from "../../lib/sync";
import { EFFORT, FEEL, adjustRoutineItems, blankWorkout, parseShorthand, sessionTops, setsBySlot, suggestNext, volumeNudge, warmupSets } from "../../lib/training";
import type { BlockWeek, Exercise, SetKind, TrainingBlock, Workout, WorkoutSet } from "../../lib/types";
import { clock, e1rm, fromKg, parseDuration, parseNumber, toKg, weight as fmtWeight, weightField, type DistanceUnit, type WeightUnit } from "../../lib/units";
import { FeelIcon } from "./FeelIcon";
import { t, type MessageKey } from "../../lib/i18n";
import { LIMITS, setProblems, workoutProblems } from "../../lib/limits";

const DRAFT_KEY = "active-workout";

const SET_ORDER: SetKind[] = ["work", "warmup", "drop", "failure"];
/** Spelled out when the kind changes, since a lone letter is easy to misread. */
const KIND_NAMES: Record<SetKind, MessageKey> = {
  work: "log.live.kind.work",
  warmup: "log.live.kind.warmup",
  drop: "log.live.kind.drop",
  failure: "log.live.kind.failure",
};
const SORENESS: MessageKey[] = ["log.live.soreness0", "log.live.soreness1", "log.live.soreness2", "log.live.soreness3"];
const PUMP: MessageKey[] = ["log.live.pump0", "log.live.pump1", "log.live.pump2"];

interface DraftSet {
  key: string;
  kind: SetKind;
  weight: string;
  reps: string;
  rpe: number | null;
  time: string;
  done: boolean;
}
interface DraftExercise {
  key: string;
  exercise_id: string;
  rest_sec: number;
  reps_min: number | null;
  reps_max: number | null;
  target_rpe: number | null;
  /** The routine's starting weight in kg; drafts saved before it have none. */
  target_kg?: number | null;
  /** The routine's load step in kg for progression. */
  step_kg?: number | null;
  note: string | null;
  sets: DraftSet[];
  /** Same number = superset with the neighbouring exercises. */
  superset?: number | null;
}
interface Draft {
  id: string;
  started_at: string;
  title: string | null;
  routine_id: string | null;
  editing: boolean;
  notes: string | null;
  /** Optional: drafts saved before tags existed have none. */
  tags?: string[];
  gear_id?: string | null;
  gym_id?: string | null;
  effort: number | null;
  feel: number | null;
  soreness?: number | null;
  pump?: number | null;
  duration_sec: number | null;
  exercises: DraftExercise[];
  /** An edit's starting point: the session's client_updated_at when it was opened. */
  base?: string;
}

const blankSet = (from?: DraftSet): DraftSet => ({
  key: uuid(),
  kind: "work",
  weight: from?.weight ?? "",
  reps: from?.reps ?? "",
  rpe: null,
  time: from?.time ?? "",
  done: false,
});

function fromWorkout(w: Workout, unit: WeightUnit): Draft {
  const exercises = setsBySlot(w.sets).map(({ exercise_id, sets }) => {
    const ex = { key: uuid(), exercise_id, rest_sec: 90, reps_min: null, reps_max: null, target_rpe: null, note: null, sets: [] } as DraftExercise;
    for (const s of sets) {
      if (s.superset != null) ex.superset = s.superset;
      ex.sets.push({
        key: uuid(),
        kind: s.kind,
        // Exact, not rounded to a plate: 61.25 kg must not become 61.5 on an edit.
        weight: s.weight_kg != null ? weightField(s.weight_kg, unit) : "",
        reps: s.reps != null ? String(s.reps) : "",
        rpe: s.rpe,
        time: s.duration_sec != null ? String(s.duration_sec) : "",
        done: s.completed,
      });
    }
    return ex;
  });
  return {
    id: w.id,
    started_at: w.started_at,
    title: w.title,
    routine_id: w.routine_id,
    editing: true,
    notes: w.notes,
    tags: w.tags ?? [],
    gear_id: w.gear_id ?? null,
    gym_id: w.gym_id ?? null,
    effort: w.effort,
    feel: w.feel,
    soreness: w.soreness ?? null,
    pump: w.pump ?? null,
    duration_sec: w.duration_sec,
    exercises,
    base: w.client_updated_at,
  };
}

/** Last completed performance of an exercise, from this device's history. */
function lastTime(workouts: Workout[], exerciseId: string, excludeId: string) {
  for (const w of workouts) {
    if (w.id === excludeId) continue;
    const sets = w.sets.filter((s) => s.exercise_id === exerciseId && s.completed);
    if (sets.length) return { date: w.local_date, sets };
  }
  return null;
}

/** "Superset A", "B"... for grouped exercises, in order of appearance. */
function supersetLabel(list: DraftExercise[], index: number): string | undefined {
  const group = list[index].superset;
  if (group == null) return undefined;
  const groups: number[] = [];
  for (const e of list) if (e.superset != null && !groups.includes(e.superset)) groups.push(e.superset);
  return t("log.live.superset", { letter: String.fromCharCode(65 + groups.indexOf(group)) });
}

type MenuItem = { icon: typeof Link2; label: string; run: () => void; danger?: boolean; keep?: boolean };

function supersetActions(list: DraftExercise[], key: string, update: (fn: (d: Draft) => Draft) => void): MenuItem[] {
  const i = list.findIndex((e) => e.key === key);
  const ex = list[i];
  const next = list[i + 1];
  const items: MenuItem[] = [];
  if (next && (ex.superset == null || ex.superset !== next.superset)) {
    items.push({
      icon: Link2,
      label: t("log.live.supersetNext"),
      run: () =>
        update((d) => {
          const used = d.exercises.map((e) => e.superset ?? -1);
          const group = d.exercises[i].superset ?? d.exercises[i + 1].superset ?? Math.max(0, ...used) + 1;
          const old = d.exercises[i + 1].superset;
          return {
            ...d,
            exercises: d.exercises.map((e, j) => (j === i || j === i + 1 || (old != null && e.superset === old) ? { ...e, superset: group } : e)),
          };
        }),
    });
  }
  if (ex.superset != null) {
    items.push({
      icon: LinkBreak,
      label: t("log.live.supersetLeave"),
      run: () =>
        update((d) => {
          const exercises = d.exercises.map((e) => (e.key === key ? { ...e, superset: null } : e));
          // A group of one isn't a superset.
          const left = exercises.filter((e) => e.superset === ex.superset);
          return { ...d, exercises: left.length === 1 ? exercises.map((e) => (e.superset === ex.superset ? { ...e, superset: null } : e)) : exercises };
        }),
    });
  }
  return items;
}

function warmupAction(ex: DraftExercise | undefined, lib: NonNullable<ReturnType<typeof useLibrary>>, unit: WeightUnit, workouts: Workout[], workoutId: string, change: (fn: (e: DraftExercise) => DraftExercise) => void): MenuItem[] {
  if (!ex) return [];
  const meta = lib.byId.get(ex.exercise_id);
  if (meta?.load_type !== "weight" || ex.sets.some((s) => s.kind === "warmup")) return [];
  // The working weight: the first filled work set, else last time's top set.
  const typed = ex.sets.find((s) => s.kind === "work" && parseNumber(s.weight))?.weight;
  const last = lastTime(workouts, ex.exercise_id, workoutId)?.sets.filter((s) => s.kind !== "warmup" && s.weight_kg);
  const working = typed ? toKg(parseNumber(typed)!, unit) : last?.length ? Math.max(...last.map((s) => s.weight_kg ?? 0)) : (ex.target_kg ?? null);
  if (!working) return [];
  const ramp = warmupSets(working, unit);
  if (!ramp.length) return [];
  return [
    {
      icon: Thermometer,
      label: t("log.live.warmup", { count: ramp.length, weight: fmtWeight(working, unit) }),
      run: () =>
        change((e) => ({
          ...e,
          sets: [...ramp.map((r) => ({ key: uuid(), kind: "warmup" as SetKind, weight: fmtWeight(r.weight_kg, unit, false), reps: String(r.reps), rpe: null, time: "", done: false })), ...e.sets],
        })),
    },
  ];
}

function bestKnown(workouts: Workout[], exerciseId: string, excludeId: string) {
  let best = 0;
  for (const w of workouts) {
    if (w.id === excludeId) continue;
    for (const s of w.sets) {
      if (s.exercise_id === exerciseId && s.completed && s.kind !== "warmup" && s.weight_kg && s.reps) best = Math.max(best, e1rm(s.weight_kg, s.reps));
    }
  }
  return best;
}

export default function LiveWorkout({ editId }: { editId?: string }) {
  const me = useMe();
  const unit = me.profile.weight_unit as WeightUnit;
  const lib = useLibrary();
  const libQuery = useLibraryQuery();
  const routines = useRoutines();
  const workouts = useWorkouts();
  const gyms = useGyms();
  const notes = useExerciseNotes();
  const [noteFor, setNoteFor] = useState<{ exerciseId: string; text: string } | null>(null);
  const block = useQuery({ queryKey: ["block-active"], queryFn: () => api<TrainingBlock | null>("/blocks/active"), staleTime: 300_000 });
  const blockWeek = block.data?.now ?? null;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [picker, setPicker] = useState<{ mode: "add" } | { mode: "swap"; key: string } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [plates, setPlates] = useState<{ key: string; exerciseId: string; weight: number } | null>(null);
  const [finishing, setFinishing] = useState(false);
  // Save was tried with something the API would refuse: the finish sheet lists it.
  const [tried, setTried] = useState(false);
  const [now, setNow] = useState(Date.now());
  const rest = useRestTimer();
  const [confirmSheet, ask] = useConfirm();
  const storeKey = editId ? `edit:${editId}` : DRAFT_KEY;

  // Load: resume a draft, open a workout for editing, or start fresh. Runs
  // until a draft exists, then never again - re-running would clobber edits.
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    let alive = true;
    (async () => {
      const saved = await kvGet<Draft>(storeKey);
      // An edit left without Save or Discard stays on the device. Once the
      // session has changed since (a bulk tag, another device), resuming it
      // and saving would put the old version back over the new one.
      const current = editId ? await readWorkout(editId).catch(() => undefined) : undefined;
      if (saved && (!current || saved.base === current.client_updated_at)) {
        if (alive) {
          loaded.current = true;
          setDraft(saved);
        }
        return;
      }
      if (editId) {
        const w = current;
        if (w && alive) {
          loaded.current = true;
          setDraft(fromWorkout(w, unit));
        }
        return;
      }
      const routineId = params.get("routine");
      const fresh: Draft = {
        id: uuid(),
        started_at: new Date().toISOString(),
        title: null,
        routine_id: null,
        editing: false,
        notes: null,
        effort: null,
        feel: null,
        duration_sec: null,
        // undefined = not chosen yet; filled from the default gym once gyms load.
        gym_id: gyms.data ? (gyms.data.find((g) => g.is_default)?.id ?? null) : undefined,
        exercises: [],
      };
      if (routineId) {
        const routine = routines.data?.find((r) => r.id === routineId);
        if (!routine && !routines.data) return; // wait for routines to load
        if (routine) {
          const easy = params.get("easy") === "1" || Boolean(blockWeek?.deload);
          const short = params.get("short") === "1";
          const tag = params.get("tag");
          fresh.title = easy || short ? t(short ? "log.live.titleShort" : "log.live.titleLighter", { name: routine.name }).slice(0, 80) : routine.name;
          fresh.routine_id = routine.id;
          if (tag && /^[a-z-]{1,24}$/.test(tag)) fresh.tags = [tag];
          fresh.exercises = adjustRoutineItems(routine.items, { easy, short }).map((it) => ({
            key: uuid(),
            exercise_id: it.exercise_id,
            rest_sec: it.rest_sec ?? lib?.byId.get(it.exercise_id)?.rest_sec ?? 90,
            reps_min: it.reps_min,
            reps_max: it.reps_max,
            target_rpe: it.target_rpe,
            target_kg: it.weight_kg ?? null,
            step_kg: it.increment_kg ?? null,
            note: it.note,
            sets: Array.from({ length: it.sets }, () => blankSet()),
          }));
        }
      }
      if (alive) {
        loaded.current = true;
        setDraft(fresh);
      }
    })();
    return () => {
      alive = false;
    };
    // gyms.data is read once when the draft is made; the effect below fills it in if it loads later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, storeKey, params, routines.data, lib, unit]);

  useEffect(() => {
    if (draft && draft.gym_id === undefined && gyms.data) {
      const fallback = gyms.data.find((g) => g.is_default)?.id ?? null;
      setDraft((d) => (d && d.gym_id === undefined ? { ...d, gym_id: fallback } : d));
    }
  }, [draft, gyms.data]);

  // Every change is on disk within a beat: a crash or a closed tab loses nothing.
  useEffect(() => {
    if (!draft) return;
    const id = setTimeout(() => void kvSet(storeKey, draft), 250);
    return () => clearTimeout(id);
  }, [draft, storeKey]);

  useEffect(() => {
    if (draft?.editing) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [draft?.editing]);

  // Keep the screen on between sets.
  useEffect(() => {
    if (!prefs.keepAwake() || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const acquire = async () => {
      try {
        lock = await navigator.wakeLock.request("screen");
      } catch {
        /* denied (battery saver); fine */
      }
    };
    void acquire();
    const onVis = () => document.visibilityState === "visible" && void acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release();
    };
  }, []);

  const update = useCallback((fn: (d: Draft) => Draft) => setDraft((d) => (d ? fn(d) : d)), []);
  const updateExercise = (key: string, fn: (e: DraftExercise) => DraftExercise) =>
    update((d) => ({ ...d, exercises: d.exercises.map((e) => (e.key === key ? fn(e) : e)) }));

  const addExercise = (e: Exercise) => {
    update((d) => ({
      ...d,
      exercises: [
        ...d.exercises,
        { key: uuid(), exercise_id: e.id, rest_sec: rememberedRest(e.id, e.rest_sec), reps_min: null, reps_max: null, target_rpe: null, note: null, sets: [blankSet()] },
      ],
    }));
    setPicker(null);
  };

  const toWorkout = (d: Draft): Workout => {
    const sets: WorkoutSet[] = [];
    d.exercises.forEach((ex, position) => {
      const meta = lib?.byId.get(ex.exercise_id);
      ex.sets.forEach((s, set_index) => {
        const reps = parseNumber(s.reps);
        const w = parseNumber(s.weight);
        const time = meta?.load_type === "time" ? parseDuration(s.time.includes(":") ? s.time : `0:${s.time || 0}`, "ms") : null;
        if (!s.done && reps == null && w == null && !time) return; // untouched rows are not sets
        sets.push({
          exercise_id: ex.exercise_id,
          position,
          set_index,
          kind: s.kind,
          weight_kg: w != null && meta?.load_type !== "bodyweight" && meta?.load_type !== "time" ? Math.round(toKg(w, unit) * 1000) / 1000 : null,
          reps: reps != null ? Math.round(reps) : null,
          rpe: s.rpe,
          duration_sec: time,
          distance_m: null,
          completed: s.done,
          superset: ex.superset ?? null,
        });
      });
    });
    const start = new Date(d.started_at);
    return {
      ...blankWorkout(d.id, "strength", start),
      local_date: localDateOf(start, me.profile.timezone),
      title: d.title?.trim() || null,
      notes: d.notes?.trim() || null,
      tags: d.tags ?? [],
      gear_id: d.gear_id ?? null,
      gym_id: d.gym_id ?? null,
      routine_id: d.routine_id,
      effort: d.effort,
      feel: d.feel,
      soreness: d.soreness ?? null,
      pump: d.pump ?? null,
      // Left open for days, the elapsed time is past what the API takes and
      // isn't the session's length anyway: saved without one (the finish
      // sheet says so) rather than refused.
      duration_sec: d.editing ? d.duration_sec : openFor(d) > LIMITS.durationSec ? null : openFor(d),
      sets,
    };
  };
  const openFor = (d: Draft) => Math.round((Date.now() - new Date(d.started_at).getTime()) / 1000);

  /** Everything in the draft the API would refuse, as sentences. */
  const problemsOf = (d: Draft, workout: Workout): string[] => {
    const name = (id: string) => lib?.byId.get(id)?.name ?? id;
    const unreadable: string[] = [];
    d.exercises.forEach((ex) =>
      ex.sets.forEach((s, i) => {
        if ((s.weight.trim() && parseNumber(s.weight) == null) || (s.reps.trim() && parseNumber(s.reps) == null)) {
          unreadable.push(t("log.limits.setNumber", { exercise: name(ex.exercise_id), n: String(i + 1) }));
        }
      }),
    );
    return [...Object.values(workoutProblems(workout, me.profile.distance_unit as DistanceUnit)), ...unreadable, ...setProblems(workout.sets, name, unit)];
  };

  const finish = async () => {
    if (!draft) return;
    const workout = toWorkout(draft);
    if (problemsOf(draft, workout).length) return void setTried(true);
    let previous: Workout | undefined;
    try {
      previous = draft.editing ? await readWorkout(draft.id) : undefined;
      await saveWorkout(workout);
    } catch {
      // Not saved; the draft stays on the device (or on screen) to try again.
      return void toast.error(t("log.save.failed"));
    }
    await kvSet(storeKey, undefined);
    if (previous) toast.success(t("log.live.saved"), { action: { label: t("log.live.undo"), onClick: () => void saveWorkout(previous).then(() => toast(t("log.live.undone"))) } });
    haptic([12, 30, 18]);
    navigate(`/workouts/${draft.id}${draft.editing ? "" : "?done=1"}`, { replace: true });
  };

  const discard = async () => {
    if (
      !(await ask({
        title: draft?.editing ? t("log.live.discardChanges") : t("log.live.discardWorkout"),
        body: draft?.editing ? t("log.live.discardChangesBody") : t("log.live.discardWorkoutBody"),
        confirm: t("log.live.discard"),
        danger: true,
      }))
    )
      return;
    await kvSet(storeKey, undefined);
    navigate(draft?.editing ? `/workouts/${draft.id}` : "/", { replace: true });
  };

  const blocked = tried && draft ? problemsOf(draft, toWorkout(draft)) : [];
  const completedSets = draft?.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0) ?? 0;
  const elapsed = draft ? (now - new Date(draft.started_at).getTime()) / 1000 : 0;

  // The exercise library never reached this device and the API is failing:
  // a retry, not a blank screen.
  if (!lib && libQuery.isError) return <ErrorState error={libQuery.error} onRetry={() => void libQuery.refetch()} />;
  if (!draft || !lib) {
    return (
      <div className="space-y-3 pt-6">
        <div className="skeleton h-10 w-48" />
        <div className="skeleton h-48" />
      </div>
    );
  }

  return (
    <div className="pt-3 pb-28">
      <header className="safe-top sticky top-0 z-30 -mx-4 mb-4 flex items-center gap-2 bg-bg/90 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6">
        <button type="button" className="btn btn-ghost btn-icon -ml-3" onClick={discard} aria-label={t("log.live.discard")}>
          <X size={22} />
        </button>
        <div className="min-w-0 flex-1">
          <input
            className="w-full truncate bg-transparent text-lg font-semibold tracking-tight outline-none placeholder:text-ink"
            placeholder={t("log.live.workout")}
            value={draft.title ?? ""}
            onChange={(e) => update((d) => ({ ...d, title: e.target.value }))}
            aria-label={t("log.live.name")}
            maxLength={80}
          />
          <p className="num text-sm text-dim">
            {draft.editing ? t("log.live.editing") : clock(elapsed)} · {t("log.live.sets", { count: completedSets })}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setFinishing(true)} disabled={completedSets === 0 && !draft.editing}>
          {draft.editing ? t("log.live.save") : t("log.live.finish")}
        </button>
      </header>

      {draft.exercises.length === 0 && (
        <div className="card flex flex-col items-center px-6 py-12 text-center">
          <span className="mb-4 grid size-14 place-items-center rounded-md bg-surface-2">
            <Barbell size={28} />
          </span>
          <p className="font-semibold">{t("log.live.emptyTitle")}</p>
          <p className="mt-1 text-[0.95rem] text-muted">{t("log.live.emptyBody")}</p>
        </div>
      )}

      <div className="space-y-4">
        {draft.exercises.map((ex, index) => (
          <ExerciseBlock
            key={ex.key}
            ex={ex}
            lib={lib}
            unit={unit}
            workouts={workouts ?? []}
            workoutId={draft.id}
            onChange={(fn) => updateExercise(ex.key, fn)}
            onMenu={() => setMenu(ex.key)}
            onPlates={(w) => setPlates({ key: ex.key, exerciseId: ex.exercise_id, weight: w })}
            pinned={notes.data?.[ex.exercise_id] ?? null}
            blockWeek={blockWeek}
            onSetDone={(restSec) => {
              haptic(14);
              // In a superset, go straight to the next exercise; rest comes
              // after the last one in the group.
              const next = draft.exercises[index + 1];
              const midSuperset = ex.superset != null && next?.superset === ex.superset;
              if (prefs.autoRest() && !draft.editing && !midSuperset) rest.start(restSec);
            }}
            first={index === 0}
            supersetLabel={supersetLabel(draft.exercises, index)}
          />
        ))}
      </div>

      <button type="button" className="btn btn-secondary mt-4 h-14 w-full" onClick={() => setPicker({ mode: "add" })}>
        <Plus size={20} /> {t("log.live.addExercise")}
      </button>
      {!draft.editing && !rest.running && (
        <button type="button" className="btn btn-ghost mt-2 w-full text-muted" onClick={() => rest.start(90)}>
          <Timer size={18} /> {t("log.live.restTimer")}
        </button>
      )}

      <RestBar timer={rest} />

      <ExercisePicker
        open={picker !== null}
        title={picker?.mode === "swap" ? t("log.live.swapFor") : t("log.live.addExercise")}
        similarTo={picker?.mode === "swap" ? draft.exercises.find((x) => x.key === picker.key)?.exercise_id : undefined}
        gymId={draft.gym_id}
        onClose={() => setPicker(null)}
        onPick={(e) => {
          if (picker?.mode === "swap") {
            updateExercise(picker.key, (x) => ({ ...x, exercise_id: e.id, rest_sec: rememberedRest(e.id, e.rest_sec) }));
            setPicker(null);
          } else addExercise(e);
        }}
      />

      <Sheet open={menu !== null} onClose={() => setMenu(null)} title={lib.byId.get(draft.exercises.find((e) => e.key === menu)?.exercise_id ?? "")?.name}>
        {menu && (
          <div className="-mx-2 flex flex-col">
            {[
              { icon: ArrowsClockwise, label: t("log.live.swap"), run: () => setPicker({ mode: "swap", key: menu }) },
              {
                icon: ArrowUp,
                label: t("log.live.moveUp"),
                run: () =>
                  update((d) => {
                    const i = d.exercises.findIndex((e) => e.key === menu);
                    if (i === -1 || i === 0) return d;
                    const list = [...d.exercises];
                    [list[i - 1], list[i]] = [list[i], list[i - 1]];
                    return { ...d, exercises: list };
                  }),
              },
              {
                icon: ArrowDown,
                label: t("log.live.moveDown"),
                run: () =>
                  update((d) => {
                    const i = d.exercises.findIndex((e) => e.key === menu);
                    if (i === -1 || i >= d.exercises.length - 1) return d;
                    const list = [...d.exercises];
                    [list[i + 1], list[i]] = [list[i], list[i + 1]];
                    return { ...d, exercises: list };
                  }),
              },
              ...supersetActions(draft.exercises, menu, update),
              {
                icon: PushPin,
                label: notes.data?.[draft.exercises.find((e) => e.key === menu)?.exercise_id ?? ""] ? t("log.live.editNote") : t("log.live.pinNote"),
                run: () => {
                  const id = draft.exercises.find((e) => e.key === menu)?.exercise_id ?? "";
                  setNoteFor({ exerciseId: id, text: notes.data?.[id] ?? "" });
                },
              },
              ...warmupAction(draft.exercises.find((e) => e.key === menu), lib, unit, workouts ?? [], draft.id, (fn) => updateExercise(menu, fn)),
              {
                icon: Timer,
                label: t("log.live.rest", { time: clock(draft.exercises.find((e) => e.key === menu)?.rest_sec ?? 90) }),
                run: () =>
                  updateExercise(menu, (e) => {
                    const steps = [45, 60, 90, 120, 150, 180, 240];
                    const next = steps[(steps.indexOf(e.rest_sec) + 1) % steps.length] ?? 90;
                    rememberRest(e.exercise_id, next);
                    return { ...e, rest_sec: next };
                  }),
                keep: true,
              },
              { icon: Trash, label: t("log.live.remove"), danger: true, run: () => update((d) => ({ ...d, exercises: d.exercises.filter((e) => e.key !== menu) })) },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                className={`press flex items-center gap-3 rounded-md px-3 py-3.5 text-left font-medium hover:bg-surface-2 ${item.danger ? "text-danger" : ""}`}
                onClick={() => {
                  item.run();
                  if (!item.keep) setMenu(null);
                }}
              >
                <item.icon size={20} /> {item.label}
              </button>
            ))}
          </div>
        )}
      </Sheet>

      <Sheet open={plates !== null} onClose={() => setPlates(null)} title={t("log.live.plates")}>
        {plates !== null && (() => {
          const gym = gyms.data?.find((g) => g.id === draft.gym_id);
          return (
            <PlateCalculator
              unit={unit}
              initial={plates.weight || undefined}
              barKey={plates.exerciseId}
              onUse={(total) => {
                // The next set not ticked yet; a finished exercise gets its last set corrected.
                updateExercise(plates.key, (e) => {
                  const i = e.sets.findIndex((st) => !st.done);
                  const at = i === -1 ? e.sets.length - 1 : i;
                  return at < 0 ? e : { ...e, sets: e.sets.map((st, j) => (j === at ? { ...st, weight: String(total) } : st)) };
                });
                setPlates(null);
              }}
              gymName={gym?.name}
              plates={gym?.plates_kg.map((p) => Math.round(fromKg(p, unit) * 100) / 100)}
              bar={gym ? Math.round(fromKg(gym.bar_kg, unit) * 100) / 100 : undefined}
            />
          );
        })()}
      </Sheet>

      <Sheet
        open={noteFor !== null}
        onClose={() => setNoteFor(null)}
        title={t("log.live.noteFor", { name: lib.byId.get(noteFor?.exerciseId ?? "")?.name ?? t("log.live.thisExercise") })}
        footer={
          <button
            type="button"
            className="btn btn-primary w-full"
            onClick={async () => {
              if (!noteFor) return;
              const text = noteFor.text.trim();
              queryClient.setQueryData<Record<string, string>>(["exercise-notes"], (old) => {
                const next = { ...(old ?? {}) };
                if (text) next[noteFor.exerciseId] = text;
                else delete next[noteFor.exerciseId];
                return next;
              });
              setNoteFor(null);
              try {
                await sendOrQueue(`/exercise-notes/${encodeURIComponent(noteFor.exerciseId)}`, "PUT", { note: text });
              } catch (err) {
                toast.error(err instanceof Error ? err.message : t("log.live.noteFailed"));
              }
            }}
          >
            {t("log.live.saveNote")}
          </button>
        }
      >
        <textarea
          className="input"
          rows={3}
          maxLength={500}
          placeholder={t("log.live.notePlaceholder")}
          value={noteFor?.text ?? ""}
          onChange={(e) => setNoteFor((n) => (n ? { ...n, text: e.target.value } : n))}
          aria-label={t("log.live.pinned")}
        />
        <p className="field-hint">{t("log.live.noteHint")}</p>
      </Sheet>

      <Sheet
        open={finishing}
        onClose={() => setFinishing(false)}
        title={draft.editing ? t("log.live.saveChanges") : t("log.live.niceWork")}
        footer={
          <>
            {blocked.map((p) => (
              <FieldError key={p} text={p} />
            ))}
            {blocked.length > 0 && <div className="h-2" />}
            <button type="button" className="btn btn-primary h-13 w-full" onClick={finish}>
              {draft.editing ? t("log.live.save") : t("log.live.saveWorkout")}
            </button>
          </>
        }
      >
        {!draft.editing && (
          <p className="num -mt-1 mb-5 text-muted">
            {clock(elapsed)} · {t("log.live.sets", { count: completedSets })} · {t("log.live.exercises", { count: draft.exercises.length })}
          </p>
        )}
        {!draft.editing && elapsed > LIMITS.durationSec && <p className="field-hint -mt-3 mb-5">{t("log.limits.openTooLong", { max: LIMITS.durationSec / 3600 })}</p>}
        <fieldset>
          <legend className="field-label">{t("log.live.effort")}</legend>
          <div className="seg" role="group" aria-label={t("log.live.effort")}>
            {EFFORT.map((e) => (
              <button key={e.value} type="button" aria-pressed={draft.effort === e.value} onClick={() => update((d) => ({ ...d, effort: d.effort === e.value ? null : e.value }))}>
                {e.label}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-5">
          <legend className="field-label">{t("log.live.feel")}</legend>
          <div className="grid grid-cols-5 gap-2">
            {FEEL.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={draft.feel === f.value}
                onClick={() => update((d) => ({ ...d, feel: d.feel === f.value ? null : f.value }))}
                className={`press flex flex-col items-center gap-1 rounded-md border py-2.5 text-xs font-semibold ${draft.feel === f.value ? "border-transparent bg-accent text-accent-ink" : "border-line text-muted"}`}
              >
                <FeelIcon value={f.value} size={24} weight={draft.feel === f.value ? "fill" : "regular"} />
                {f.label}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-5">
          <legend className="field-label">{t("log.live.sorenessOptional")}</legend>
          <div className="seg" role="group" aria-label={t("log.live.soreness")}>
            {SORENESS.map((label, v) => (
              <button key={label} type="button" aria-pressed={draft.soreness === v} onClick={() => update((d) => ({ ...d, soreness: d.soreness === v ? null : v }))}>
                {t(label)}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-4">
          <legend className="field-label">{t("log.live.pumpOptional")}</legend>
          <div className="seg" role="group" aria-label={t("log.live.pump")}>
            {PUMP.map((label, v) => (
              <button key={label} type="button" aria-pressed={draft.pump === v} onClick={() => update((d) => ({ ...d, pump: d.pump === v ? null : v }))}>
                {t(label)}
              </button>
            ))}
          </div>
          <p className="field-hint">{t("log.live.checkInHint")}</p>
        </fieldset>
        {(gyms.data?.length ?? 0) > 0 && (
          <fieldset className="mt-5">
            <legend className="field-label">{t("log.live.where")}</legend>
            <div className="flex flex-wrap gap-2">
              {gyms.data!.map((g) => (
                <button key={g.id} type="button" aria-pressed={draft.gym_id === g.id} className={`chip h-8 ${draft.gym_id === g.id ? "chip-accent" : ""}`} onClick={() => update((d) => ({ ...d, gym_id: d.gym_id === g.id ? null : g.id }))}>
                  {g.name}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        <textarea
          className="input mt-5"
          placeholder={t("log.live.notesPlaceholder")}
          value={draft.notes ?? ""}
          maxLength={1000}
          onChange={(e) => update((d) => ({ ...d, notes: e.target.value }))}
          aria-label={t("log.live.notes")}
        />
        <div className="mt-5">
          <TagInput value={draft.tags ?? []} onChange={(tags) => update((d) => ({ ...d, tags }))} />
        </div>
      </Sheet>
      {confirmSheet}
    </div>
  );
}

function ExerciseBlock({
  ex,
  lib,
  unit,
  workouts,
  workoutId,
  onChange,
  onMenu,
  onPlates,
  onSetDone,
  first,
  supersetLabel,
  pinned,
  blockWeek,
}: {
  ex: DraftExercise;
  lib: LibraryIndex;
  unit: WeightUnit;
  workouts: Workout[];
  workoutId: string;
  onChange: (fn: (e: DraftExercise) => DraftExercise) => void;
  onMenu: () => void;
  onPlates: (w: number) => void;
  onSetDone: (restSec: number) => void;
  first: boolean;
  supersetLabel?: string;
  pinned: string | null;
  blockWeek: BlockWeek | null;
}) {
  const meta = lib.byId.get(ex.exercise_id);
  const loadType = meta?.load_type ?? "weight";
  const last = useMemo(() => lastTime(workouts, ex.exercise_id, workoutId), [workouts, ex.exercise_id, workoutId]);
  const best = useMemo(() => bestKnown(workouts, ex.exercise_id, workoutId), [workouts, ex.exercise_id, workoutId]);
  const [cue, setCue] = useState(first && !last);
  const [rpeFor, setRpeFor] = useState<string | null>(null);
  const earlier = useMemo(() => sessionTops(workouts, ex.exercise_id, workoutId).slice(1, 3), [workouts, ex.exercise_id, workoutId]);
  const nudge = useMemo(() => volumeNudge(workouts, ex.exercise_id, workoutId), [workouts, ex.exercise_id, workoutId]);
  const [quick, setQuick] = useState("");
  const lastWork = last?.sets.filter((s) => s.kind !== "warmup") ?? [];
  const suggestion = last
    ? suggestNext(last.sets.map((s) => ({ weight_kg: s.weight_kg, reps: s.reps, rpe: s.rpe, kind: s.kind, duration_sec: s.duration_sec })), {
        repsMin: ex.reps_min,
        earlier,
        repsMax: ex.reps_max,
        // A block's reps in reserve stand in when the routine sets no RPE.
        targetRpe: ex.target_rpe ?? (blockWeek ? 10 - blockWeek.rir : null),
        stepKg: ex.step_kg,
        unit,
        exercise: meta,
      })
    : null;
  const blockRef = useRef<HTMLElement>(null);

  const setSet = (key: string, patch: Partial<DraftSet>) =>
    onChange((e) => ({ ...e, sets: e.sets.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));

  const toggleDone = (s: DraftSet, i: number) => {
    if (s.done) return setSet(s.key, { done: false });
    // An empty row + tick means "same as last time" - the fastest possible log.
    const ghost = lastWork[i] ?? lastWork[lastWork.length - 1];
    const patch: Partial<DraftSet> = { done: true };
    // Auto-fill: the suggestion stands in for last time on working sets.
    if (prefs.autofill() && suggestion && s.kind !== "warmup") {
      if (!s.weight && suggestion.weight_kg && loadType === "weight") patch.weight = fmtWeight(suggestion.weight_kg, unit, false);
      if (!s.reps && suggestion.reps != null && loadType !== "time") patch.reps = String(suggestion.reps);
    }
    if (!s.weight && !patch.weight && ghost?.weight_kg != null && loadType !== "bodyweight" && loadType !== "time") patch.weight = weightField(ghost.weight_kg, unit);
    if (!s.reps && !patch.reps && ghost?.reps != null) patch.reps = String(ghost.reps);
    // No history: the routine's own targets stand in for last time.
    if (!ghost && s.kind !== "warmup") {
      if (!s.weight && ex.target_kg != null && loadType === "weight") patch.weight = weightField(ex.target_kg, unit);
      const reps = ex.reps_max ?? ex.reps_min;
      if (!s.reps && reps != null && loadType !== "time") patch.reps = String(reps);
    }
    if (!s.time && ghost?.duration_sec != null) patch.time = String(ghost.duration_sec);
    setSet(s.key, patch);
    onSetDone(ex.rest_sec);
    const w = parseNumber(patch.weight ?? s.weight);
    const r = parseNumber(patch.reps ?? s.reps);
    if (w && r && best > 0 && s.kind !== "warmup" && e1rm(toKg(w, unit), r) > best) {
      haptic([20, 40, 20, 40, 60]);
      toast.celebrate(t("log.live.pr", { name: meta?.name ?? t("log.live.thisLift") }), { icon: <Trophy size={20} weight="fill" className="text-accent-text" />, body: t("log.live.prBody") });
    }
  };

  const cycleKind = (s: DraftSet) => {
    const next = SET_ORDER[(SET_ORDER.indexOf(s.kind) + 1) % SET_ORDER.length];
    toast(t(KIND_NAMES[next]), { duration: 1500 });
    setSet(s.key, { kind: next });
  };

  let workNumber = 0;
  return (
    <section ref={blockRef} className={`card overflow-hidden ${supersetLabel ? "superset-block" : ""}`} aria-label={supersetLabel ? t("log.live.blockLabel", { name: String(meta?.name), superset: supersetLabel }) : meta?.name}>
      <div className="flex items-start gap-2 p-4 pb-2">
        <div className="min-w-0 flex-1">
          {supersetLabel && (
            <p className="mb-1 flex items-center gap-1 text-xs font-semibold tracking-wide text-accent-text uppercase">
              <Link2 size={12} aria-hidden /> {supersetLabel}
            </p>
          )}
          <h2 className="text-[1.05rem] font-semibold tracking-tight">{meta?.name ?? t("log.live.exercise")}</h2>
          <p className="num mt-0.5 text-sm text-dim">
            {last
              ? t("log.live.last", {
                  sets: lastWork.map((s) => (loadType === "bodyweight" ? `${s.reps}` : loadType === "time" ? t("log.live.secondsShort", { n: String(s.duration_sec) }) : `${fmtWeight(s.weight_kg, unit, false)}×${s.reps}`)).join(", "),
                })
              : ex.target_kg != null && loadType === "weight"
                ? t("log.live.firstTimeAt", { weight: fmtWeight(ex.target_kg, unit) })
                : t("log.live.firstTime")}
          </p>
          {suggestion && (
            <p className={`mt-1 text-sm ${suggestion.reset ? "text-flame-text" : "text-accent-text"}`}>
              {t("log.live.try", {
                what: suggestion.duration_sec
                  ? clock(suggestion.duration_sec)
                  : !suggestion.weight_kg
                    ? t("log.live.reps", { n: String(suggestion.reps) })
                    : `${fmtWeight(suggestion.weight_kg, unit)}${suggestion.reps ? ` × ${suggestion.reps}` : ""}`,
                reason: suggestion.reason.toLowerCase(),
              })}
            </p>
          )}
          {ex.reps_min || ex.reps_max ? (
            <p className="mt-1 text-sm text-muted">
              {t("log.live.target", { reps: ex.reps_min && ex.reps_max && ex.reps_min !== ex.reps_max ? `${ex.reps_min}-${ex.reps_max}` : String(ex.reps_max ?? ex.reps_min) })}
              {ex.target_kg != null && loadType === "weight" ? t("log.live.targetAt", { weight: fmtWeight(ex.target_kg, unit) }) : ""}
              {ex.target_rpe ? t("log.live.targetRpe", { rpe: String(ex.target_rpe) }) : ""}
            </p>
          ) : null}
          {ex.note && <p className="mt-1 text-sm text-muted italic">{ex.note}</p>}
          {blockWeek && (
            <p className="mt-1 text-sm text-muted">
              {blockWeek.deload
                ? t("log.live.deload", { week: String(blockWeek.week), weeks: String(blockWeek.weeks), rir: String(blockWeek.rir) })
                : t("log.live.blockWeek", { week: String(blockWeek.week), weeks: String(blockWeek.weeks), count: blockWeek.rir })}
            </p>
          )}
          {nudge && (
            <p className="mt-1 text-sm text-muted">
              {nudge === "fewer" ? t("log.live.nudgeFewer") : t("log.live.nudgeMore")}
            </p>
          )}
          {pinned && (
            <p className="mt-1 flex items-start gap-1.5 text-sm text-muted">
              <PushPin size={14} className="mt-0.5 shrink-0 text-dim" aria-label={t("log.live.pinned")} /> {pinned}
            </p>
          )}
        </div>
        {meta?.cue && (
          <button type="button" className="btn btn-ghost btn-icon btn-sm text-dim" aria-expanded={cue} aria-label={t("log.live.howTo")} onClick={() => setCue(!cue)}>
            <Info size={18} />
          </button>
        )}
        {meta?.equipment === "barbell" && (
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm text-dim"
            aria-label={t("log.live.plates")}
            onClick={() => {
              // Open on the set about to be done, so the bar shows what's on it now.
              const next = ex.sets.find((s) => !s.done) ?? ex.sets[ex.sets.length - 1];
              onPlates(parseNumber(next?.weight || ex.sets.find((s) => s.weight)?.weight || "") ?? 0);
            }}
          >
            <Barbell size={18} />
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-icon btn-sm text-dim" aria-label={t("log.live.options")} onClick={onMenu}>
          <DotsThreeVertical size={20} weight="bold" />
        </button>
      </div>
      {cue && meta?.cue && <p className="mx-4 mb-2 rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">{meta.cue}</p>}

      <div className="px-2 pb-2">
        <div className="set-grid px-2 pb-1 text-[0.7rem] font-semibold tracking-wide text-dim uppercase">
          <span>{t("log.live.set")}</span>
          <span>{loadType === "bodyweight" ? "" : loadType === "time" ? "" : loadType === "weighted_bw" ? `+${unit}` : unit}</span>
          <span>{loadType === "time" ? t("log.live.seconds") : t("log.live.repsHeader")}</span>
          <span />
        </div>
        {ex.sets.map((s, i) => {
          if (s.kind === "work") workNumber++;
          const ghost = lastWork[i] ?? lastWork[lastWork.length - 1];
          return (
            <div key={s.key}>
              <div className={`set-grid set-row items-center rounded-md px-2 py-1 ${s.done ? "is-done" : ""}`}>
                <button type="button" onClick={() => cycleKind(s)} className="set-kind" data-kind={s.kind} aria-label={t("log.live.kindLabel", { kind: t(KIND_NAMES[s.kind]) })} title={t(KIND_NAMES[s.kind])}>
                  {s.kind === "work" ? workNumber : s.kind === "warmup" ? t("log.live.kindShort.warmup") : s.kind === "drop" ? t("log.live.kindShort.drop") : t("log.live.kindShort.failure")}
                </button>
                {loadType === "bodyweight" || loadType === "time" ? (
                  <span className="text-center text-sm text-dim">{loadType === "bodyweight" ? t("log.live.bodyweight") : ""}</span>
                ) : (
                  <input
                    className="set-input num"
                    inputMode="decimal"
                    placeholder={ghost?.weight_kg != null ? weightField(ghost.weight_kg, unit) : ex.target_kg != null && s.kind !== "warmup" ? weightField(ex.target_kg, unit) : "0"}
                    value={s.weight}
                    onChange={(e) => setSet(s.key, { weight: e.target.value.replace(/[^\d.,]/g, "") })}
                    aria-label={t("log.live.setWeight", { n: String(i + 1), unit })}
                  />
                )}
                {loadType === "time" ? (
                  <input
                    className="set-input num"
                    inputMode="numeric"
                    placeholder={ghost?.duration_sec != null ? String(ghost.duration_sec) : "30"}
                    value={s.time}
                    onChange={(e) => setSet(s.key, { time: e.target.value.replace(/[^\d]/g, "") })}
                    aria-label={t("log.live.setSeconds", { n: String(i + 1) })}
                  />
                ) : (
                  <input
                    className="set-input num"
                    inputMode="numeric"
                    placeholder={ghost?.reps != null ? String(ghost.reps) : String(ex.reps_max ?? 8)}
                    value={s.reps}
                    onChange={(e) => setSet(s.key, { reps: e.target.value.replace(/[^\d]/g, "") })}
                    aria-label={t("log.live.setReps", { n: String(i + 1) })}
                  />
                )}
                <button type="button" onClick={() => toggleDone(s, i)} className="set-check press" aria-pressed={s.done} aria-label={s.done ? t("log.live.setUndo", { n: String(i + 1) }) : t("log.live.setComplete", { n: String(i + 1) })}>
                  <Check size={20} weight="bold" />
                </button>
              </div>
              {s.done && (
                <div className="flex items-center gap-1.5 px-2 pb-1 pl-12">
                  {rpeFor === s.key ? (
                    <>
                      <span className="text-xs text-dim">{t("log.live.rpe")}</span>
                      {[6, 7, 8, 9, 10].map((v) => (
                        <button
                          key={v}
                          type="button"
                          className={`chip num h-7 px-2.5 ${s.rpe === v ? "chip-accent" : ""}`}
                          onClick={() => {
                            setSet(s.key, { rpe: s.rpe === v ? null : v });
                            setRpeFor(null);
                          }}
                        >
                          {v}
                        </button>
                      ))}
                    </>
                  ) : (
                    <button type="button" className="text-xs font-semibold text-dim" onClick={() => setRpeFor(s.key)}>
                      {s.rpe ? t("log.live.rpeValue", { rpe: String(s.rpe) }) : t("log.live.rpeAdd")}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        <div className="mt-1 flex gap-2 px-2">
          <button
            type="button"
            className="btn btn-ghost btn-sm flex-1 text-muted"
            onClick={() => onChange((e) => ({ ...e, sets: [...e.sets, blankSet(e.sets[e.sets.length - 1])] }))}
          >
            <Plus size={16} /> {t("log.live.addSet")}
          </button>
          {ex.sets.length > 1 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm text-dim"
              onClick={() => onChange((e) => ({ ...e, sets: e.sets.slice(0, -1) }))}
              aria-label={t("log.live.removeSet")}
            >
              {t("log.live.removeLast")}
            </button>
          )}
        </div>
        {loadType !== "time" && (
          <form
            className="mx-2 mt-1 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = parseShorthand(quick);
              if (!parsed) return toast.error(t("log.live.shorthandError"));
              const weight = loadType === "bodyweight" ? "" : parsed.weight != null ? String(parsed.weight) : "";
              onChange((cur) => {
                // Fill empty rows first, then add more.
                const sets = [...cur.sets];
                let left = parsed.sets;
                for (let i = 0; i < sets.length && left > 0; i++) {
                  if (!sets[i].done && !sets[i].weight && !sets[i].reps && sets[i].kind === "work") {
                    sets[i] = { ...sets[i], weight, reps: String(parsed.reps), done: true };
                    left--;
                  }
                }
                for (; left > 0; left--) sets.push({ ...blankSet(), weight, reps: String(parsed.reps), done: true });
                return { ...cur, sets };
              });
              setQuick("");
              onSetDone(ex.rest_sec);
            }}
          >
            <Keyboard size={16} className="shrink-0 text-dim" aria-hidden />
            <input
              className="input h-9 flex-1 py-1 text-sm"
              value={quick}
              onChange={(e) => setQuick(e.target.value)}
              placeholder={loadType === "bodyweight" ? t("log.live.typeReps") : t("log.live.typeSets", { unit })}
              aria-label={t("log.live.typeLabel", { name: meta?.name ?? t("log.live.setsWord") })}
              enterKeyHint="done"
              autoComplete="off"
            />
            {quick && (
              <button type="submit" className="btn btn-secondary btn-sm">
                {t("log.live.log")}
              </button>
            )}
          </form>
        )}
      </div>
    </section>
  );
}

