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
  // settings (src/locales/en/settings.ts)
  "src/routes/Admin.tsx",
  "src/routes/settings/ActivityImport.tsx",
  "src/routes/settings/AppSettings.tsx",
  "src/routes/settings/Data.tsx",
  "src/routes/settings/GearSettings.tsx",
  "src/routes/settings/GymSettings.tsx",
  "src/routes/settings/NotificationSettings.tsx",
  "src/routes/settings/PasskeySection.tsx",
  "src/routes/settings/PauseSection.tsx",
  "src/routes/settings/Privacy.tsx",
  "src/routes/settings/ProfileSettings.tsx",
  "src/routes/settings/Security.tsx",
  "src/routes/settings/Settings.tsx",
  "src/routes/settings/Training.tsx",

  // social (src/locales/en/social.ts)
  "src/components/Encourage.tsx",
  "src/components/social.tsx",
  "src/routes/Notifications.tsx",
  "src/routes/Search.tsx",
  "src/routes/Welcome.tsx",
  "src/routes/You.tsx",
  "src/routes/social/Buddies.tsx",
  "src/routes/social/ChallengeDetail.tsx",
  "src/routes/social/Challenges.tsx",
  "src/routes/social/Coaching.tsx",
  "src/routes/social/EventDetail.tsx",
  "src/routes/social/Feed.tsx",
  "src/routes/social/FollowList.tsx",
  "src/routes/social/GroupDetail.tsx",
  "src/routes/social/Groups.tsx",
  "src/routes/social/Leaderboards.tsx",
  "src/routes/social/People.tsx",
  "src/routes/social/Profile.tsx",
  "src/routes/social/SocialNav.tsx",
  "src/shell/Shell.tsx",
  "src/shell/Splash.tsx",

  // progress (src/locales/en/progress.ts)
  "src/components/BarChart.tsx",
  "src/components/CustomExerciseForm.tsx",
  "src/components/ExercisePicker.tsx",
  "src/components/Heatmap.tsx",
  "src/components/LineChart.tsx",
  "src/components/LoadCard.tsx",
  "src/components/PlateCalculator.tsx",
  "src/components/ProgressPhotos.tsx",
  "src/components/RaceAndBlocks.tsx",
  "src/components/Standards.tsx",
  "src/routes/library/ExerciseDetail.tsx",
  "src/routes/library/Exercises.tsx",
  "src/routes/library/RoutineEditor.tsx",
  "src/routes/library/Routines.tsx",
  "src/routes/plans/PlanDetail.tsx",
  "src/routes/plans/Plans.tsx",
  "src/routes/progress/Achievements.tsx",
  "src/routes/progress/Body.tsx",
  "src/routes/progress/Food.tsx",
  "src/routes/progress/Progress.tsx",
  "src/routes/progress/RecordHistory.tsx",
  "src/routes/progress/Records.tsx",
  "src/routes/progress/Xp.tsx",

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

  // general (src/locales/en/general.ts)
  "src/App.tsx",
  "src/components/CommandPalette.tsx",
  "src/components/Confirm.tsx",
  "src/components/Engagement.tsx",
  "src/components/GettingStarted.tsx",
  "src/components/InstallBanner.tsx",
  "src/components/Reflection.tsx",
  "src/components/Share.tsx",
  "src/components/Sheet.tsx",
  "src/components/Turnstile.tsx",
  "src/components/toast.tsx",
  "src/components/ui.tsx",
  "src/lib/i18n-rich.tsx",
  "src/lib/session.tsx",
  "src/routes/History.tsx",
  "src/routes/Insights.tsx",
  "src/routes/Journal.tsx",
  "src/routes/MonthRecap.tsx",
  "src/routes/NotFound.tsx",
  "src/routes/Recap.tsx",
  "src/routes/Review.tsx",
  "src/routes/RouteError.tsx",
  "src/routes/Share.tsx",
  "src/routes/Tools.tsx",
  "src/routes/Trash.tsx",
]);

// Brand and product names are not translated.
const ALLOWED = new Set(["PaceStreak"]);

function offenders(source: string): string[] {
  const found: string[] = [];
  // JSX text between tags: >Some words<
  for (const m of source.matchAll(/>\s*([A-Za-z][^<>{}]*[A-Za-z.!?…])\s*</g)) {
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
