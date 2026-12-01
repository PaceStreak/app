import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every screen's text comes from the catalog (src/locales/en/). A hard-coded
 * English string is a string a future translation silently misses, so the
 * build fails instead. The check is deliberately simple: JSX text between
 * tags, and the visible props below given a literal.
 *
 * NOT_YET lists the files still being moved, by catalog area; take a file
 * off when it is migrated. The list only ever shrinks.
 */
const NOT_YET = new Set([

  // log (src/locales/en/log.ts)
  "src/components/AdjustToday.tsx",
  "src/components/FocusTimer.tsx",
  "src/components/HabitDaySheet.tsx",
  "src/components/HabitForm.tsx",
  "src/components/HabitImport.tsx",
  "src/components/HabitOrder.tsx",
  "src/components/HabitRoutines.tsx",
  "src/components/HabitTrend.tsx",
  "src/components/HabitsToday.tsx",
  "src/components/IntervalTimer.tsx",
  "src/components/MonthlyGoal.tsx",
  "src/components/Mood.tsx",
  "src/components/Readiness.tsx",
  "src/components/Recovery.tsx",
  "src/components/RestTimer.tsx",
  "src/components/TagsGear.tsx",
  "src/components/TodayChecklist.tsx",
  "src/components/WeekDots.tsx",
  "src/components/WorkoutRow.tsx",
  "src/routes/Day.tsx",
  "src/routes/Today.tsx",
  "src/routes/habits/HabitDetail.tsx",
  "src/routes/habits/Habits.tsx",
  "src/routes/log/EditWorkout.tsx",
  "src/routes/log/LiveWorkout.tsx",
  "src/routes/log/LogSheet.tsx",
  "src/routes/log/QuickEdit.tsx",
  "src/routes/log/WorkoutDetail.tsx",
]);

// Brand and product names are not translated.
const ALLOWED = new Set(["PaceStreak"]);

function offenders(source: string): string[] {
  const found: string[] = [];
  // JSX text between tags: >Some words<. Not an arrow's `=>` or a `->`, and
  // not a `<=` comparison: `() => api<T>(` is code, not text.
  for (const m of source.matchAll(/(?<![=-])>\s*([A-Za-z][^<>{}]*[A-Za-z.!?…])\s*<(?!=)/g)) {
    if (!ALLOWED.has(m[1].trim())) found.push(m[1].trim());
  }
  // Visible props given a literal: title="Words", label="Words", etc.
  for (const m of source.matchAll(/\b(title|subtitle|label|hint|placeholder|error|aria-label)="([^"]*[A-Za-z]{2}[^"]*)"/g)) {
    found.push(`${m[1]}="${m[2]}"`);
  }
  return found;
}

function tsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return tsx(path);
    return e.name.endsWith(".tsx") && !e.name.endsWith(".test.tsx") ? [path] : [];
  });
}

describe("the guard's own check", () => {
  it("catches text between tags and literal visible props", () => {
    expect(offenders(`<p>Hello there</p>`)).toEqual(["Hello there"]);
    expect(offenders(`<b>{n}</b> sessions <i />`)).toEqual(["sessions"]);
    expect(offenders(`<input placeholder="Your name" />`)).toEqual(['placeholder="Your name"']);
  });
  it("leaves arrows, generics and comparisons alone", () => {
    expect(offenders(`queryFn: () => api<Me>("/me"),`)).toEqual([]);
    expect(offenders(`fn: () => Promise<unknown>; if (a >= b && c <= d) x();`)).toEqual([]);
  });
});

describe("translation guard", () => {
  const files = tsx("src");
  for (const file of files.filter((f) => !NOT_YET.has(f))) {
    it(`${file} has no hard-coded text`, () => {
      expect(offenders(readFileSync(file, "utf8"))).toEqual([]);
    });
  }

  it("NOT_YET names only files that exist and still need moving", () => {
    for (const file of NOT_YET) {
      expect(files, file).toContain(file);
      expect(offenders(readFileSync(file, "utf8")), `${file} is clean: take it off NOT_YET`).not.toEqual([]);
    }
  });
});
