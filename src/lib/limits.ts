/**
 * What the API accepts for a session (api/src/modules/training/schemas.ts:
 * WorkoutIn and SetIn), checked in the forms before anything is saved.
 *
 * A session past one of these was saved on the device, sent, refused with a
 * 422 and parked as unsynced, so the person found out later, if at all. The
 * forms now say what is wrong next to the field, in the person's units, and
 * save nothing until it is fixed.
 */

import { t } from "./i18n";
import type { Workout, WorkoutSet } from "./types";
import { fromKg, fromMetres, parseDuration, parseNumber, type DistanceUnit, type WeightUnit } from "./units";

export const LIMITS = {
  durationSec: 172_800,
  distanceM: 1_000_000,
  elevationM: 20_000,
  hrMin: 30,
  hrMax: 240,
  title: 80,
  notes: 1000,
  sets: 400,
  tags: 8,
  set: { weightKg: 2000, reps: 1000, durationSec: 86_400, position: 200, index: 100 },
} as const;

export type Field = "duration" | "distance" | "elevation" | "avgHr" | "maxHr" | "title" | "notes" | "sets";
export type Problems = Partial<Record<Field, string>>;

/** Rounded down, so the limit shown is one the API takes when typed back. */
const down = (v: number, digits: number) => Math.floor(v * 10 ** digits + 1e-9) / 10 ** digits;

/** The most a distance field can hold, in the person's unit. */
export const maxDistance = (unit: DistanceUnit) => down(fromMetres(LIMITS.distanceM, unit), 1);

/**
 * A typed value that can't be read, or is below zero. A field that was
 * typed in but unreadable used to be saved as empty, losing what was there.
 */
export function numberProblem(text: string): string | undefined {
  if (!text.trim()) return undefined;
  const v = parseNumber(text);
  if (v == null) return t("log.limits.number");
  if (v < 0) return t("log.limits.negative");
  return undefined;
}

export function durationProblem(text: string): string | undefined {
  if (!text.trim()) return undefined;
  return parseDuration(text) == null ? t("log.limits.durationFormat") : undefined;
}

type Checked = Pick<Workout, "duration_sec" | "distance_m" | "elevation_m" | "title" | "notes" | "sets" | "avg_hr" | "max_hr">;

/** The session-level fields past what the API accepts, by field. */
export function workoutProblems(w: Checked, unit: DistanceUnit): Problems {
  const out: Problems = {};
  if (w.duration_sec != null && w.duration_sec > LIMITS.durationSec) out.duration = t("log.limits.duration", { max: LIMITS.durationSec / 3600 });
  if (w.distance_m != null && w.distance_m > LIMITS.distanceM) out.distance = t("log.limits.distance", { max: maxDistance(unit), unit });
  if (w.elevation_m != null && w.elevation_m > LIMITS.elevationM) out.elevation = t("log.limits.elevation", { max: LIMITS.elevationM });
  const hr = (v: number | null | undefined) => v != null && (v < LIMITS.hrMin || v > LIMITS.hrMax);
  if (hr(w.avg_hr)) out.avgHr = t("log.limits.hr", { min: LIMITS.hrMin, max: LIMITS.hrMax });
  if (hr(w.max_hr)) out.maxHr = t("log.limits.hr", { min: LIMITS.hrMin, max: LIMITS.hrMax });
  if ((w.title ?? "").length > LIMITS.title) out.title = t("log.limits.title", { max: LIMITS.title });
  if ((w.notes ?? "").length > LIMITS.notes) out.notes = t("log.limits.notes", { max: LIMITS.notes });
  if (w.sets.length > LIMITS.sets) out.sets = t("log.limits.sets", { max: LIMITS.sets });
  return out;
}

/** Each set past what the API accepts, as a sentence naming the exercise and set. */
export function setProblems(sets: WorkoutSet[], name: (exerciseId: string) => string, unit: WeightUnit): string[] {
  const out: string[] = [];
  const L = LIMITS.set;
  for (const s of sets) {
    const vars = { exercise: name(s.exercise_id), n: String(s.set_index + 1) };
    if (s.position > L.position) out.push(t("log.limits.exercises", { max: L.position + 1 }));
    else if (s.set_index > L.index) out.push(t("log.limits.setIndex", { exercise: vars.exercise, max: L.index + 1 }));
    if (s.weight_kg != null && s.weight_kg > L.weightKg) out.push(t("log.limits.setWeight", { ...vars, max: down(fromKg(L.weightKg, unit), 0), unit }));
    if (s.reps != null && s.reps > L.reps) out.push(t("log.limits.setReps", { ...vars, max: L.reps }));
    if (s.duration_sec != null && s.duration_sec > L.durationSec) out.push(t("log.limits.setTime", { ...vars, max: L.durationSec / 3600 }));
  }
  return [...new Set(out)];
}
