import { useState } from "react";
import { useNavigate } from "react-router";
import { GearPicker, TagInput } from "../../components/TagsGear";
import { PageHeader } from "../../components/ui";
import { toast } from "../../components/toast";
import { instantFromInput, localDateOf, toLocalInput } from "../../lib/dates";
import { useLibrary } from "../../lib/queries";
import { useMe } from "../../lib/session";
import { saveWorkout } from "../../lib/sync";
import { EFFORT, FEEL } from "../../lib/training";
import type { Workout } from "../../lib/types";
import { distanceField, durationField, parseDuration, parseNumber, toMetres, type DistanceUnit } from "../../lib/units";
import { FeelIcon } from "./FeelIcon";
import { t } from "../../lib/i18n";

export function QuickEdit({ workout }: { workout: Workout }) {
  const me = useMe();
  const lib = useLibrary();
  const navigate = useNavigate();
  const unit = me.profile.distance_unit as DistanceUnit;
  const [discipline, setDiscipline] = useState(workout.discipline);
  const [start, setStart] = useState(toLocalInput(workout.started_at));
  // Shown exactly as stored, and kept as stored unless retyped: an edit to
  // the title must not round a half marathon to 21.1 km or drop a run's seconds.
  const initialDur = workout.duration_sec ? durationField(workout.duration_sec) : "";
  const initialDist = workout.distance_m ? distanceField(workout.distance_m, unit) : "";
  const [dur, setDur] = useState(initialDur);
  const [dist, setDist] = useState(initialDist);
  const [elev, setElev] = useState(workout.elevation_m ? String(workout.elevation_m) : "");
  const [effort, setEffort] = useState(workout.effort);
  const [feel, setFeel] = useState(workout.feel);
  const [title, setTitle] = useState(workout.title ?? "");
  const [notes, setNotes] = useState(workout.notes ?? "");
  const [tags, setTags] = useState<string[]>(workout.tags ?? []);
  const [gearId, setGearId] = useState<string | null>(workout.gear_id ?? null);
  const metrics = new Set(lib?.discipline(discipline)?.metrics ?? ["duration"]);

  const save = async () => {
    const started = instantFromInput(start);
    if (!started) return void toast.error(t("log.sheet.badTime"));
    const d = parseNumber(dist);
    try {
      await saveWorkout({
        ...workout,
        discipline,
        started_at: started.toISOString(),
        local_date: localDateOf(started, me.profile.timezone),
        duration_sec: dur === initialDur ? workout.duration_sec : parseDuration(dur),
        distance_m: metrics.has("distance") && d ? (dist === initialDist ? workout.distance_m : toMetres(d, unit)) : null,
        elevation_m: metrics.has("elevation") ? parseNumber(elev) : null,
        effort,
        feel,
        title: title.trim() || null,
        notes: notes.trim() || null,
        tags,
        gear_id: gearId,
      });
    } catch {
      return void toast.error(t("log.save.failed"));
    }
    // The version from before this edit, so a slip of the thumb is one tap back.
    toast.success(t("log.quickEdit.saved"), { action: { label: t("log.quickEdit.undo"), onClick: () => void saveWorkout(workout).then(() => toast(t("log.quickEdit.undone"))) } });
    navigate(`/workouts/${workout.id}`, { replace: true });
  };

  return (
    <div>
      <PageHeader title={t("log.quickEdit.title")} back />
      <div className="space-y-5">
        <div>
          <label className="field-label" htmlFor="qe-d">{t("log.quickEdit.activity")}</label>
          <select id="qe-d" className="input" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
            {lib?.lib.disciplines.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="qe-s">{t("log.quickEdit.started")}</label>
          <input id="qe-s" type="datetime-local" className="input" value={start} max={toLocalInput(new Date().toISOString())} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="field-label" htmlFor="qe-dur">{t("log.quickEdit.duration")}</label>
            <input id="qe-dur" className="input num" inputMode="numeric" value={dur} onChange={(e) => setDur(e.target.value)} placeholder="0:45" />
          </div>
          {metrics.has("distance") && (
            <div>
              <label className="field-label" htmlFor="qe-dist">{t("log.quickEdit.distance", { unit })}</label>
              <input id="qe-dist" className="input num" inputMode="decimal" value={dist} onChange={(e) => setDist(e.target.value)} />
            </div>
          )}
        </div>
        {metrics.has("elevation") && (
          <div>
            <label className="field-label" htmlFor="qe-el">{t("log.quickEdit.elevation")}</label>
            <input id="qe-el" className="input num" inputMode="decimal" value={elev} onChange={(e) => setElev(e.target.value)} />
          </div>
        )}
        <fieldset>
          <legend className="field-label">{t("log.quickEdit.effort")}</legend>
          <div className="seg" role="group" aria-label={t("log.quickEdit.effort")}>
            {EFFORT.map((e) => (
              <button key={e.value} type="button" aria-pressed={effort === e.value} onClick={() => setEffort(effort === e.value ? null : e.value)}>
                {e.label}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="field-label">{t("log.quickEdit.feel")}</legend>
          <div className="grid grid-cols-5 gap-2">
            {FEEL.map((f) => (
              <button key={f.value} type="button" aria-pressed={feel === f.value} onClick={() => setFeel(feel === f.value ? null : f.value)} className={`press flex flex-col items-center gap-1 rounded-md border py-2.5 text-xs font-semibold ${feel === f.value ? "border-transparent bg-accent text-accent-ink" : "border-line text-muted"}`}>
                <FeelIcon value={f.value} size={24} weight={feel === f.value ? "fill" : "regular"} />
                {f.label}
              </button>
            ))}
          </div>
        </fieldset>
        <input className="input" placeholder={t("log.quickEdit.titleField")} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} aria-label={t("log.quickEdit.titleField")} />
        <textarea className="input" placeholder={t("log.quickEdit.notes")} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} aria-label={t("log.quickEdit.notes")} />
        <TagInput value={tags} onChange={setTags} />
        <GearPicker value={gearId} onChange={setGearId} discipline={discipline} />
        <button type="button" className="btn btn-primary h-13 w-full" onClick={save}>
          {t("log.quickEdit.save")}
        </button>
      </div>
    </div>
  );
}

