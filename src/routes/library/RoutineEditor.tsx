import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { ExercisePicker } from "../../components/ExercisePicker";
import { ArrowDown, ArrowUp, Play, Plus, Trash, X } from "../../components/phosphor";
import { toast } from "../../components/toast";
import { PageHeader } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { queryClient, useLibrary, useRoutines } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Routine, RoutineItem } from "../../lib/types";
import { weight as fmtWeight, parseNumber, toKg, type WeightUnit } from "../../lib/units";
import { t, type MessageKey } from "../../lib/i18n";

export default function RoutineEditor() {
  const { id = "new" } = useParams();
  const isNew = id === "new";
  const lib = useLibrary();
  const unit = useMe().profile.weight_unit as WeightUnit;
  const routines = useRoutines();
  const navigate = useNavigate();
  const [confirmSheet, ask] = useConfirm();
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<RoutineItem[]>([]);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  // The RPE being typed, as typed: a half point ("8.5") passes through "8.", which a number can't hold.
  const [rpeText, setRpeText] = useState<{ i: number; text: string } | null>(null);

  // Filled from each newer copy of the routine (the device's, then the server's a moment later, a refetch on
  // focus) until something is edited here. A stale copy must not be what Save sends back over a newer one, and
  // once something is typed, a refetch must not overwrite it.
  const filled = useRef<{ id: string; copy: string } | null>(null);
  const editedFor = useRef<string | null>(null);
  // Bumped on each fill, so the uncontrolled weight inputs show the copy just filled rather than the first one.
  const [fill, setFill] = useState(0);
  useEffect(() => {
    if (editedFor.current === id) return;
    const r = routines.data?.find((x) => x.id === id);
    if (!r) return;
    const copy = JSON.stringify(r);
    if (filled.current?.id === id && filled.current.copy === copy) return;
    filled.current = { id, copy };
    setName(r.name);
    setNotes(r.notes ?? "");
    setItems(r.items);
    setFill((n) => n + 1);
  }, [routines.data, id]);
  const edit = () => {
    editedFor.current = id;
  };
  const editItems = (next: RoutineItem[]) => {
    edit();
    setItems(next);
  };

  const patchItem = (i: number, patch: Partial<RoutineItem>) => editItems(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    editItems(next);
  };

  const save = async (start = false) => {
    setBusy(true);
    try {
      const body = { name: name.trim() || "Routine", discipline: "strength", notes: notes.trim() || null, items };
      const saved = isNew ? await api<Routine>("/routines", { body }) : await api<Routine>(`/routines/${id}`, { method: "PUT", body });
      await queryClient.invalidateQueries({ queryKey: ["routines"] });
      if (start) navigate(`/workouts/live?routine=${saved.id}`);
      else {
        toast.success(t("library.routine.saved"));
        navigate("/routines");
      }
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await ask({ title: t("library.routine.delete.title"), body: t("library.routine.delete.body"), confirm: t("library.routine.delete.confirm"), danger: true }))) return;
    try {
      await api(`/routines/${id}`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: ["routines"] });
      navigate("/routines", { replace: true });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const num = (v: string) => (v === "" ? null : Number(v.replace(/\D/g, "")));

  return (
    <div>
      <PageHeader
        title={isNew ? t("library.routine.new") : t("library.routine.edit")}
        back="/routines"
        action={
          !isNew && (
            <button type="button" className="btn btn-ghost btn-icon text-danger" aria-label={t("library.routine.deleteLabel")} onClick={remove}>
              <Trash size={20} />
            </button>
          )
        }
      />
      <input className="input text-lg font-semibold" placeholder={t("library.routine.namePlaceholder")} value={name} maxLength={60} onChange={(e) => { edit(); setName(e.target.value); }} aria-label={t("library.routine.name")} />
      <div className="mt-4 space-y-3">
        {items.map((it, i) => (
          <div key={`${fill}-${it.exercise_id}-${i}`} className="card p-4">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate font-semibold">{lib?.byId.get(it.exercise_id)?.name ?? t("library.exercise.fallback")}</p>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("library.routine.moveUp")} onClick={() => move(i, -1)}>
                <ArrowUp size={16} />
              </button>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("library.routine.moveDown")} onClick={() => move(i, 1)}>
                <ArrowDown size={16} />
              </button>
              <button type="button" className="btn btn-ghost btn-icon btn-sm text-dim" aria-label={t("library.routine.remove")} onClick={() => editItems(items.filter((_, j) => j !== i))}>
                <X size={16} />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {(
                [
                  ["library.routine.sets", "sets"],
                  ["library.routine.repsMin", "reps_min"],
                  ["library.routine.repsMax", "reps_max"],
                  ["library.routine.rpe", "target_rpe"],
                ] as const satisfies readonly (readonly [MessageKey, string])[]
              ).map(([label, key]) => (
                <label key={key} className="text-xs text-dim">
                  {t(label)}
                  {key === "target_rpe" ? (
                    <input
                      className="set-input num mt-1"
                      inputMode="decimal"
                      value={rpeText?.i === i ? rpeText.text : (it.target_rpe ?? "")}
                      onChange={(e) => {
                        setRpeText({ i, text: e.target.value });
                        patchItem(i, { target_rpe: parseNumber(e.target.value) });
                      }}
                      onBlur={() => setRpeText(null)}
                    />
                  ) : (
                    <input
                      className="set-input num mt-1"
                      inputMode="numeric"
                      value={it[key] ?? ""}
                      onChange={(e) => patchItem(i, { [key]: key === "sets" ? Math.max(1, num(e.target.value) ?? 1) : num(e.target.value) } as Partial<RoutineItem>)}
                    />
                  )}
                </label>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {lib?.byId.get(it.exercise_id)?.load_type === "weight" && (
                <label className="text-xs text-dim">
                  {t("library.routine.startWeight", { unit })}
                  <input
                    className="set-input num mt-1"
                    inputMode="decimal"
                    placeholder={t("library.routine.optional")}
                    // Uncontrolled: typing "2.5" must not be re-rounded through kg mid-keystroke.
                    defaultValue={it.weight_kg != null ? fmtWeight(it.weight_kg, unit, false) : ""}
                    onChange={(e) => {
                      const v = parseNumber(e.target.value);
                      patchItem(i, { weight_kg: v == null || v < 0 ? null : Math.round(toKg(v, unit) * 100) / 100 });
                    }}
                  />
                </label>
              )}
              {lib?.byId.get(it.exercise_id)?.load_type === "weight" && (
                <label className="text-xs text-dim">
                  {t("library.routine.step", { unit })}
                  <input
                    className="set-input num mt-1"
                    inputMode="decimal"
                    placeholder={unit === "kg" ? "2.5" : "5"}
                    defaultValue={it.increment_kg != null ? fmtWeight(it.increment_kg, unit, false) : ""}
                    onChange={(e) => {
                      const v = parseNumber(e.target.value);
                      patchItem(i, { increment_kg: v == null || v <= 0 ? null : Math.round(toKg(v, unit) * 100) / 100 });
                    }}
                  />
                </label>
              )}
              <label className="col-span-2 text-xs text-dim">
                {t("library.routine.rest")}
                <input
                  className="set-input num mt-1"
                  inputMode="numeric"
                  placeholder={String(lib?.byId.get(it.exercise_id)?.rest_sec ?? 90)}
                  value={it.rest_sec ?? ""}
                  onChange={(e) => {
                    const v = num(e.target.value);
                    patchItem(i, { rest_sec: v == null ? null : Math.min(900, v) });
                  }}
                />
              </label>
            </div>
            <input
              className="input mt-2 text-sm"
              placeholder={t("library.routine.notePlaceholder")}
              maxLength={140}
              value={it.note ?? ""}
              onChange={(e) => patchItem(i, { note: e.target.value || null })}
              aria-label={t("library.routine.noteFor", { name: lib?.byId.get(it.exercise_id)?.name ?? t("library.routine.exerciseLower") })}
            />
          </div>
        ))}
      </div>
      <button type="button" className="btn btn-secondary mt-4 w-full" onClick={() => setPicker(true)}>
        <Plus size={18} /> {t("library.routine.addExercise")}
      </button>
      <textarea className="input mt-4" placeholder={t("library.routine.notes")} value={notes} maxLength={500} onChange={(e) => { edit(); setNotes(e.target.value); }} aria-label={t("library.routine.notes")} />
      <div className="mt-6 flex gap-3">
        <button type="button" className="btn btn-secondary flex-1" disabled={busy || !items.length} onClick={() => void save()}>
          {t("library.routine.save")}
        </button>
        <button type="button" className="btn btn-primary flex-1" disabled={busy || !items.length} onClick={() => void save(true)}>
          <Play size={16} weight="fill" /> {t("library.routine.saveAndStart")}
        </button>
      </div>
      <ExercisePicker
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(e) => {
          editItems([...items, { exercise_id: e.id, sets: 3, reps_min: 8, reps_max: 12, rest_sec: e.rest_sec, target_rpe: 8, note: null }]);
          setPicker(false);
        }}
      />
      {confirmSheet}
    </div>
  );
}
