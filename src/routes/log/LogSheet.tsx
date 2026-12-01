import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { DisciplineIcon } from "../../components/icons";
import { ArrowCounterClockwise, ArrowLeft, Barbell, CaretDown, ListBullets, Moon, Play } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { FieldError, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { addDays, fmtMonthDay, instantFromInput, localDateOf, localToday, toLocalInput, uuid, zonedTime } from "../../lib/dates";
import { haptic } from "../../lib/prefs";
import { queryClient, useGear, useLibrary, useRoutines, useWorkouts } from "../../lib/queries";
import { useMe } from "../../lib/session";
import { deleteWorkout, repeatWorkout, saveWorkout } from "../../lib/sync";
import { EFFORT, FEEL, blankWorkout, defaultGear, localWeek } from "../../lib/training";
import { GearPicker, TagInput } from "../../components/TagsGear";
import { parseDuration, parseNumber, pace, toMetres, type DistanceUnit } from "../../lib/units";
import type { Workout } from "../../lib/types";
import type { LogRequest } from "../../shell/LogContext";
import { FeelIcon } from "./FeelIcon";
import { t } from "../../lib/i18n";
import { durationProblem, numberProblem, workoutProblems } from "../../lib/limits";

const DURATIONS = [20, 30, 45, 60, 90];

export function LogSheet({ request, onClose }: { request: LogRequest | null; onClose: () => void }) {
  const [discipline, setDiscipline] = useState<string | null>(null);
  useEffect(() => {
    if (request) setDiscipline(request.discipline ?? null);
  }, [request]);
  return (
    <Sheet
      open={request !== null}
      onClose={onClose}
      title={discipline ? undefined : t("log.sheet.title")}
      size="md"
    >
      {request &&
        (discipline ? (
          <Details key={discipline} discipline={discipline} when={request.when} prefill={request} onBack={() => setDiscipline(null)} onDone={onClose} />
        ) : (
          <Chooser onPick={setDiscipline} onClose={onClose} />
        ))}
    </Sheet>
  );
}

function Chooser({ onPick, onClose }: { onPick: (d: string) => void; onClose: () => void }) {
  const lib = useLibrary();
  const workouts = useWorkouts();
  const routines = useRoutines();
  const navigate = useNavigate();
  const me = useMe();

  // Most-used first: what you did recently, then what you said you do.
  const ordered = useMemo(() => {
    const all = lib?.lib.disciplines ?? [];
    const score = new Map<string, number>();
    (workouts ?? []).slice(0, 60).forEach((w, i) => score.set(w.discipline, (score.get(w.discipline) ?? 0) + (60 - i)));
    (me.profile.favourite_disciplines ?? []).forEach((d) => score.set(d, (score.get(d) ?? 0) + 30));
    return [...all].sort((a, b) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0));
  }, [lib, workouts, me.profile.favourite_disciplines]);

  const recentRoutines = (routines.data ?? [])
    .filter((r) => r.items.length)
    .sort((a, b) => (b.last_used_at ?? "").localeCompare(a.last_used_at ?? ""))
    .slice(0, 3);

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  // The most recent session, repeatable in one tap.
  const today = localToday(me.profile.timezone);
  const last = (workouts ?? []).find((w) => !w.deleted_at);
  const again = async () => {
    if (!last) return;
    onClose();
    let copy: Workout;
    try {
      copy = await repeatWorkout(last, today);
    } catch {
      return void toast.error(t("log.save.failed"));
    }
    toast.success(t("log.sheet.again"), { body: t("log.sheet.againBody"), action: { label: t("log.sheet.undo"), onClick: () => void deleteWorkout(copy.id) } });
  };

  return (
    <div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {ordered.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => {
              haptic(6);
              onPick(d.id);
            }}
            className="press flex aspect-[1.1] flex-col items-center justify-center gap-2 rounded-md border border-line bg-surface-2 text-sm font-semibold"
          >
            <DisciplineIcon id={d.id} size={28} />
            <span className="px-1 text-center leading-tight">{d.name}</span>
          </button>
        )) ?? null}
      </div>

      <div className="mt-5 space-y-2">
        {last && (
          <button type="button" onClick={() => void again()} className="press flex w-full items-center gap-3 rounded-md border border-line px-4 py-3 text-left">
            <span className="grid size-10 place-items-center rounded-md bg-surface-2">
              <ArrowCounterClockwise size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{t("log.sheet.logAgain", { name: last.title || lib?.discipline(last.discipline)?.name || last.discipline })}</span>
              <span className="block text-sm text-dim">{t("log.sheet.sameAs", { when: last.local_date === today ? t("log.sheet.earlierToday") : fmtMonthDay(last.local_date) })}</span>
            </span>
          </button>
        )}
        <button type="button" onClick={() => go("/workouts/live")} className="press flex w-full items-center gap-3 rounded-md bg-accent-soft px-4 py-3.5 text-left">
          <span className="grid size-10 place-items-center rounded-md bg-accent text-accent-ink">
            <Play size={20} weight="fill" />
          </span>
          <span className="flex-1">
            <span className="block font-semibold">{t("log.sheet.start")}</span>
            <span className="block text-sm text-muted">{t("log.sheet.startBody")}</span>
          </span>
        </button>
        {recentRoutines.map((r) => (
          <button key={r.id} type="button" onClick={() => go(`/workouts/live?routine=${r.id}`)} className="press flex w-full items-center gap-3 rounded-md border border-line px-4 py-3 text-left">
            <span className="grid size-10 place-items-center rounded-md bg-surface-2">
              <Barbell size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{r.name}</span>
              <span className="block text-sm text-dim">{t("log.sheet.exercises", { n: String(r.items.length) })}</span>
            </span>
          </button>
        ))}
        <button type="button" onClick={() => go("/routines")} className="btn btn-ghost w-full">
          <ListBullets size={18} /> {t("log.sheet.routines")}
        </button>
        <RestToday onDone={onClose} />
      </div>
    </div>
  );
}

const REST_KINDS = [
  { value: "rest", label: "log.rest.rest" },
  { value: "sleep", label: "log.rest.sleep" },
  { value: "mobility", label: "log.rest.mobility" },
  { value: "sick", label: "log.rest.sick" },
] as const;

/** Log today as a rest day on purpose. It shows on the grid as a choice and
 * never counts toward the streak - rest is already free here. */
function RestToday({ onDone }: { onDone: () => void }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<(typeof REST_KINDS)[number]["value"]>("rest");
  const today = localToday(me.profile.timezone);
  const save = async () => {
    try {
      await api(`/me/rest-days/${today}`, { method: "PUT", body: { kind } });
      await queryClient.invalidateQueries({ queryKey: ["rest-days"] });
      toast.success(t("log.rest.logged"), { body: t("log.rest.loggedBody") });
      onDone();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn btn-ghost w-full">
        <Moon size={18} /> {t("log.rest.open")}
      </button>
    );
  }
  return (
    <div className="rounded-md border border-line p-3">
      <Segmented label={t("log.rest.kind")} value={kind} onChange={setKind} options={REST_KINDS.map((k) => ({ value: k.value, label: t(k.label) }))} />
      <button type="button" className="btn btn-secondary mt-3 w-full" onClick={() => void save()}>
        {t("log.rest.save")}
      </button>
    </div>
  );
}

const WHEN = [
  { id: "now", label: "log.when.now" },
  { id: "earlier", label: "log.when.earlier" },
  { id: "yesterday", label: "log.when.yesterday" },
  { id: "custom", label: "log.when.custom" },
] as const;

function Details({ discipline, when, prefill, onBack, onDone }: { discipline: string; when?: string; prefill?: LogRequest; onBack: () => void; onDone: () => void }) {
  const me = useMe();
  const lib = useLibrary();
  const workouts = useWorkouts();
  const navigate = useNavigate();
  const d = lib?.discipline(discipline);
  const metrics = new Set(d?.metrics ?? ["duration"]);
  const distanceUnit = me.profile.distance_unit as DistanceUnit;
  const today = localToday(me.profile.timezone);

  const [whenId, setWhenId] = useState<string>(when ?? "now");
  const [custom, setCustom] = useState(toLocalInput(new Date(Date.now() - 3600_000).toISOString()));
  const [minutes, setMinutes] = useState<number | null>(null);
  // An adjusted plan day arrives with its shorter duration already typed.
  const [durationText, setDurationText] = useState(prefill?.minutes ? `${Math.floor(prefill.minutes / 60)}:${String(prefill.minutes % 60).padStart(2, "0")}` : "");
  const [distanceText, setDistanceText] = useState("");
  const [elevationText, setElevationText] = useState("");
  const [effort, setEffort] = useState<number | null>(null);
  const [feel, setFeel] = useState<number | null>(null);
  const [title, setTitle] = useState(prefill?.title ?? "");
  const [notes, setNotes] = useState(prefill?.notes ?? "");
  const [tags, setTags] = useState<string[]>(prefill?.tags ?? []);
  const [avgHr, setAvgHr] = useState("");
  const gear = useGear();
  // The discipline's default gear, until the person picks otherwise.
  const [gearId, setGearId] = useState<string | null | undefined>(undefined);
  const chosenGear = gearId === undefined ? defaultGear(gear.data, discipline) : gearId;
  const [more, setMore] = useState(Boolean(prefill?.tags?.length));
  const [saving, setSaving] = useState(false);

  const durationSec = durationText ? parseDuration(durationText) : minutes ? minutes * 60 : null;
  const distanceM = (() => {
    const v = parseNumber(distanceText);
    return v != null && v > 0 ? toMetres(v, distanceUnit) : null;
  })();
  const elevationM = metrics.has("elevation") ? parseNumber(elevationText) : null;
  const hr = (() => {
    const v = parseNumber(avgHr);
    return v == null ? null : Math.round(v);
  })();

  // What the API would refuse, by field; shown once Save has been tried.
  const [tried, setTried] = useState(false);
  const range = workoutProblems(
    { duration_sec: durationSec, distance_m: metrics.has("distance") ? distanceM : null, elevation_m: elevationM, avg_hr: hr, max_hr: null, title: title.trim(), notes: notes.trim(), sets: [] },
    distanceUnit,
  );
  const problems = {
    duration: durationProblem(durationText) ?? range.duration,
    distance: metrics.has("distance") ? (numberProblem(distanceText) ?? range.distance) : undefined,
    elevation: metrics.has("elevation") ? (numberProblem(elevationText) ?? range.elevation) : undefined,
    avgHr: range.avgHr,
    title: range.title,
    notes: range.notes,
  };
  const shown: Partial<typeof problems> = tried ? problems : {};

  const startedAt = (): Date | null => {
    const now = Date.now();
    const back = durationSec ? durationSec * 1000 : 0;
    if (whenId === "earlier") return new Date(now - Math.max(back, 2 * 3600_000));
    if (whenId === "yesterday") return zonedTime(addDays(today, -1), 18, me.profile.timezone);
    if (whenId === "custom") return instantFromInput(custom);
    return new Date(now - back);
  };

  const save = async () => {
    const start = startedAt();
    // A cleared or future custom time: say so, rather than throw with the
    // button stuck disabled.
    if (!start) return void toast.error(t("log.sheet.badTime"));
    if (Object.values(problems).some(Boolean)) {
      setTried(true);
      if (problems.elevation || problems.avgHr || problems.title) setMore(true);
      return;
    }
    setSaving(true);
    const workout: Workout = {
      ...blankWorkout(uuid(), discipline, start),
      local_date: localDateOf(start, me.profile.timezone),
      duration_sec: durationSec,
      distance_m: metrics.has("distance") ? distanceM : null,
      elevation_m: elevationM,
      effort,
      feel,
      title: title.trim() || null,
      notes: notes.trim() || null,
      tags,
      gear_id: chosenGear,
      avg_hr: hr,
    };
    let saved: Workout;
    try {
      saved = await saveWorkout(workout);
    } catch {
      // The device store refused it (full, or turned off): say so, and
      // leave the sheet as it was so nothing typed is lost.
      setSaving(false);
      return void toast.error(t("log.save.failed"));
    }
    haptic([12, 30, 18]);
    const week = localWeek([saved, ...(workouts ?? [])], null, today, me.profile.week_starts_on);
    toast.success(t("log.sheet.saved", { verb: d?.verb ?? t("log.sheet.logged"), count: week.count }), {
      body: navigator.onLine ? undefined : t("log.sheet.offline"),
      action: { label: t("log.sheet.undo"), onClick: () => void deleteWorkout(saved.id) },
    });
    onDone();
  };

  return (
    <div className="pb-2">
      <div className="-mt-1 mb-5 flex items-center gap-3">
        <button type="button" className="btn btn-ghost btn-icon -ml-3" onClick={onBack} aria-label={t("log.sheet.back")}>
          <ArrowLeft size={20} />
        </button>
        <span className="grid size-11 place-items-center rounded-md bg-accent text-accent-ink">
          <DisciplineIcon id={discipline} size={24} weight="fill" />
        </span>
        <h2 className="text-xl font-semibold tracking-tight">{d?.name ?? discipline}</h2>
      </div>

      {discipline === "strength" && (
        <button
          type="button"
          onClick={() => {
            onDone();
            navigate("/workouts/live");
          }}
          className="press mb-5 flex w-full items-center gap-3 rounded-md bg-surface-2 px-4 py-3 text-left"
        >
          <Play size={20} weight="fill" className="text-accent-text" />
          <span className="flex-1 text-[0.95rem]">
            <span className="font-semibold">{t("log.sheet.track")}</span>
            <span className="block text-sm text-dim">{t("log.sheet.trackBody")}</span>
          </span>
        </button>
      )}

      <fieldset>
        <legend className="field-label">{t("log.sheet.when")}</legend>
        <div className="flex flex-wrap gap-2">
          {WHEN.map((o) => (
            <button key={o.id} type="button" aria-pressed={whenId === o.id} onClick={() => setWhenId(o.id)} className={`chip h-9 px-3.5 ${whenId === o.id ? "chip-accent" : ""}`}>
              {t(o.label)}
            </button>
          ))}
        </div>
        {whenId === "custom" && (
          <input
            type="datetime-local"
            className="input mt-3"
            value={custom}
            max={toLocalInput(new Date().toISOString())}
            min={toLocalInput(new Date(Date.now() - 30 * 86_400_000).toISOString())}
            onChange={(e) => setCustom(e.target.value)}
            aria-label={t("log.sheet.dateTime")}
          />
        )}
      </fieldset>

      {metrics.has("duration") && (
        <fieldset className="mt-5">
          <legend className="field-label">{t("log.sheet.howLong")}</legend>
          <div className="flex flex-wrap gap-2">
            {DURATIONS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={minutes === m && !durationText}
                onClick={() => {
                  setMinutes(minutes === m ? null : m);
                  setDurationText("");
                }}
                className={`chip num h-9 px-3.5 ${minutes === m && !durationText ? "chip-accent" : ""}`}
              >
                {m < 60 ? t("log.sheet.minutes", { n: String(m) }) : t("log.sheet.hours", { n: String(m / 60) })}
              </button>
            ))}
            <input
              className="input h-9 min-h-0 w-28 rounded-full text-sm"
              placeholder={t("log.sheet.durationPlaceholder")}
              inputMode="numeric"
              aria-label={t("log.sheet.duration")}
              value={durationText}
              aria-invalid={shown.duration ? true : undefined}
              onChange={(e) => setDurationText(e.target.value.replace(/[^\d:]/g, ""))}
            />
          </div>
          <FieldError text={shown.duration} />
        </fieldset>
      )}

      {metrics.has("distance") && (
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div>
            <label className="field-label" htmlFor="log-distance">
              {t("log.sheet.distance")}
            </label>
            <div className="relative">
              <input id="log-distance" className="input pr-12" inputMode="decimal" placeholder="0" value={distanceText} aria-invalid={shown.distance ? true : undefined} onChange={(e) => setDistanceText(e.target.value)} />
              <span className="absolute inset-y-0 right-4 flex items-center text-sm text-dim">{distanceUnit}</span>
            </div>
          </div>
          <div className="flex flex-col justify-end pb-3 text-sm text-muted">
            {durationSec && distanceM ? (discipline === "run" || discipline === "walk" ? pace(durationSec, distanceM, distanceUnit) : "") : ""}
          </div>
          {shown.distance && (
            <div className="col-span-2 -mt-3">
              <FieldError text={shown.distance} />
            </div>
          )}
        </div>
      )}

      <fieldset className="mt-5">
        <legend className="field-label">{t("log.sheet.effort")}</legend>
        <div className="seg" role="group" aria-label={t("log.sheet.effort")}>
          {EFFORT.map((e) => (
            <button key={e.value} type="button" aria-pressed={effort === e.value} onClick={() => setEffort(effort === e.value ? null : e.value)}>
              {e.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-5">
        <legend className="field-label">{t("log.sheet.feel")}</legend>
        <div className="grid grid-cols-5 gap-2">
          {FEEL.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={feel === f.value}
              onClick={() => setFeel(feel === f.value ? null : f.value)}
              className={`press flex flex-col items-center gap-1 rounded-md border py-2.5 text-xs font-semibold ${feel === f.value ? "border-transparent bg-accent text-accent-ink" : "border-line text-muted"}`}
            >
              <FeelIcon value={f.value} size={24} weight={feel === f.value ? "fill" : "regular"} />
              {f.label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-5">
        <label className="field-label" htmlFor="log-notes">{t("log.sheet.note")}</label>
        <textarea id="log-notes" className="input min-h-20" placeholder={t("log.sheet.notePlaceholder")} maxLength={1000} value={notes} aria-invalid={shown.notes ? true : undefined} onChange={(e) => setNotes(e.target.value)} />
        <FieldError text={shown.notes} />
      </div>
      <button type="button" className="mt-5 flex items-center gap-1.5 text-sm font-semibold text-muted" aria-expanded={more} onClick={() => setMore(!more)}>
        <CaretDown size={14} className={`transition-transform duration-200 ${more ? "rotate-180" : ""}`} /> {metrics.has("elevation") ? t("log.sheet.moreElevation") : t("log.sheet.more")}
      </button>
      {more && (
        <div className="mt-3 space-y-4">
          <div>
            <input className="input" placeholder={t("log.sheet.titlePlaceholder")} maxLength={80} value={title} aria-invalid={shown.title ? true : undefined} onChange={(e) => setTitle(e.target.value)} aria-label={t("log.sheet.titleLabel")} />
            <FieldError text={shown.title} />
          </div>
          {metrics.has("elevation") && (
            <div>
              <input className="input" inputMode="decimal" placeholder={t("log.sheet.elevationPlaceholder")} value={elevationText} aria-invalid={shown.elevation ? true : undefined} onChange={(e) => setElevationText(e.target.value)} aria-label={t("log.sheet.elevation")} />
              <FieldError text={shown.elevation} />
            </div>
          )}
          <div>
            <input className="input num" inputMode="numeric" placeholder={t("log.sheet.hrPlaceholder")} value={avgHr} aria-invalid={shown.avgHr ? true : undefined} onChange={(e) => setAvgHr(e.target.value.replace(/[^\d]/g, ""))} aria-label={t("log.sheet.hr")} />
            <FieldError text={shown.avgHr} />
          </div>
          <TagInput value={tags} onChange={setTags} />
        </div>
      )}
      <div className="mt-4">
        <GearPicker value={chosenGear} onChange={setGearId} discipline={discipline} />
      </div>

      <div className="sticky bottom-0 -mx-5 mt-6 bg-surface px-5 pt-3 pb-1">
        <button type="button" className="btn btn-primary h-14 w-full text-base" disabled={saving} onClick={save}>
          {t("log.sheet.save", { name: d?.name.toLowerCase() ?? t("log.sheet.session") })}
        </button>
      </div>
    </div>
  );
}
