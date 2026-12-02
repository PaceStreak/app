import { describe, expect, it } from "vitest";
import { durationProblem, maxDistance, numberProblem, setProblems, workoutProblems } from "./limits";
import { blankWorkout } from "./training";
import type { WorkoutSet } from "./types";

const base = blankWorkout("w1", "run");

describe("workoutProblems", () => {
  it("passes a session at every limit, as the API does", () => {
    expect(workoutProblems({ ...base, duration_sec: 172_800, distance_m: 1_000_000, elevation_m: 20_000, avg_hr: 30, max_hr: 240, title: "x".repeat(80), notes: "x".repeat(1000) }, "km")).toEqual({});
  });

  it("names each field one past its limit, distance in the person's unit", () => {
    const p = workoutProblems({ ...base, duration_sec: 172_801, distance_m: 1_000_001, elevation_m: 20_001, avg_hr: 29, max_hr: 241, title: "x".repeat(81), notes: "x".repeat(1001) }, "mi");
    expect(Object.keys(p).sort()).toEqual(["avgHr", "distance", "duration", "elevation", "maxHr", "notes", "title"]);
    expect(p.distance).toBe("Distance can be up to 621.3 mi.");
  });

  it("shows a distance limit that the API takes when typed back", () => {
    expect(maxDistance("km")).toBe(1000);
    expect(maxDistance("mi") * 1609.344).toBeLessThanOrEqual(1_000_000);
  });
});

describe("typed values", () => {
  it("flags unreadable and negative numbers, not empty ones", () => {
    expect(numberProblem("")).toBeUndefined();
    expect(numberProblem("5,5")).toBeUndefined();
    expect(numberProblem("5.5.5")).toBe("Type a number.");
    expect(numberProblem("-3")).toBe("This can't be below zero.");
    expect(durationProblem("1:15")).toBeUndefined();
    expect(durationProblem("half an hour")).toBe("Type a length like 45 or 1:15.");
  });
});

describe("setProblems", () => {
  const set = (patch: Partial<WorkoutSet>): WorkoutSet => ({ exercise_id: "back-squat", position: 0, set_index: 0, kind: "work", weight_kg: 100, reps: 5, rpe: null, duration_sec: null, distance_m: null, completed: true, superset: null, ...patch });
  const name = () => "Back squat";
  it("names the exercise and set, weight in the person's unit", () => {
    expect(setProblems([set({ weight_kg: 2001 }), set({ set_index: 1, reps: 1001 })], name, "lb")).toEqual([
      "Back squat, set 1: weight can be up to 4,409 lb.",
      "Back squat, set 2: reps can be up to 1,000.",
    ]);
    expect(setProblems([set({ weight_kg: 2000, reps: 1000 })], name, "kg")).toEqual([]);
  });
});
