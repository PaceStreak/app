import { daysBetween, fmtMonthDay, weekday, weekdayNames } from "./dates";
import { conflictFor, trainingLoad } from "./load";
import type { Challenge, CoachNote, Exercise, Me, Plan, Stats, Workout } from "./types";
import { e1rm } from "./units";
import { t } from "./i18n";

export type CardTone = "flame" | "accent" | "neutral" | "danger";
export type CardAction =
  | { kind: "log"; label: string; discipline?: string }
  | { kind: "link"; label: string; to: string }
  | { kind: "repair"; label: string; chainId: string; week: string }
  | { kind: "install"; label: string }
  | { kind: "push"; label: string }
  | { kind: "resend"; label: string }
  | { kind: "cancel-deletion"; label: string }
  | { kind: "timezone"; label: string; timezone: string }
  | { kind: "adjust"; label: string };

export interface CoachCard {
  id: string;
  tone: CardTone;
  icon: "flame" | "check" | "warning" | "repair" | "trophy" | "users" | "bell" | "download" | "play" | "sparkle" | "mail" | "sun" | "chart" | "globe" | "calendar";
  title: string;
  body: string;
  primary?: CardAction;
  secondary?: CardAction;
  dismissible?: boolean;
}

export interface CoachContext {
  me: Me;
  stats: Stats | undefined;
  workouts: Workout[];
  today: string;
  week: { count: number; trainedToday: boolean };
  challenges: Challenge[] | undefined;
  /** The running training plan, if any. */
  plan?: Plan | null;
  failed: number;
  activeWorkout: { startedAt: string; title: string } | null;
  canInstall: boolean;
  pushOffer: boolean;
  dismissed: (id: string) => boolean;
  /** The device's IANA timezone, when the browser will say. */
  deviceTimezone?: string | null;
  /** Exercise names, for cards that talk about a lift. */
  exerciseName?: (id: string) => string | undefined;
  /** The exercise library, for cards about which muscles did what. */
  exercises?: Map<string, Exercise>;
  /** Whether a routine works the legs, for hybrid-training conflicts. */
  routineLegs?: (routineId: string) => boolean;
  /** Notes from the server's rule-based coach (GET /coach/today). */
  serverNotes?: CoachNote[];
}

/**
 * The server coach also covers streaks and readiness, which the cards above
 * already handle with richer actions. Only what this file can't see - the
 * food log - is taken from it, so nothing is said twice.
 */
const FOOD_NOTES = new Set(["protein_low", "kcal_low", "kcal_high", "food_on_target"]);

export function foodCards(notes: CoachNote[], today: string): CoachCard[] {
  return notes
    .filter((n) => FOOD_NOTES.has(n.kind))
    .map((n) => ({
      id: `food:${n.kind}:${today}`,
      tone: n.tone === "praise" ? "accent" : "neutral",
      icon: n.tone === "praise" ? "check" : "chart",
      title: n.title,
      body: n.body,
      primary: { kind: "link", label: t("coach.food.open"), to: "/food" },
      dismissible: true,
    }));
}

/**
 * Whether two IANA zones keep the same clock. Browsers report legacy
 * aliases ("Asia/Calcutta" for "Asia/Kolkata", "Europe/Kiev" for
 * "Europe/Kyiv"), so comparing names would call a person who never moved a
 * traveller. Same wall-clock time now and in six months (either side of
 * any daylight-saving change) means same zone, for everything the app does.
 */
export function sameClock(a: string, b: string, now = new Date()): boolean {
  if (a === b) return true;
  try {
    const at = (tz: string, d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
    const later = new Date(now.getTime() + 182 * 86_400_000);
    return at(a, now) === at(b, now) && at(a, later) === at(b, later);
  } catch {
    return false; // an unknown zone name: not provably the same
  }
}

/** "America/New_York" -> "New York". Good enough to recognise a place. */
export function placeName(tz: string): string {
  return (tz.split("/").pop() ?? tz).replace(/_/g, " ");
}


/**
 * Everything worth saying right now, most important first. The home screen
 * shows the first card large and the next three small; the order encodes the
 * product's priorities: account safety, then unsaved work, then the streak,
 * then everything else. Nothing here nags - every at-risk card carries the
 * off-ramp, because a streak is not worth training hurt for.
 */
export function buildCards(ctx: CoachContext): CoachCard[] {
  const { me, stats, today, week } = ctx;
  const cards: CoachCard[] = [];
  const main = stats?.chains[0];
  const target = main?.this_week_target ?? 3;
  const weekDays = Math.max(week.count, main?.this_week_days ?? 0);
  const weekEnd = weekdayNames("long")[(me.profile.week_starts_on + 6) % 7];

  if (me.profile.deletion_scheduled_at) {
    cards.push({
      id: "deletion",
      tone: "danger",
      icon: "warning",
      title: t("coach.deletion.title"),
      body: t("coach.deletion.body", { date: fmtMonthDay(me.profile.deletion_scheduled_at.slice(0, 10)) }),
      primary: { kind: "cancel-deletion", label: t("coach.deletion.keep") },
    });
  }

  if (ctx.activeWorkout) {
    cards.push({
      id: "active",
      tone: "accent",
      icon: "play",
      title: t("coach.active.title", { title: ctx.activeWorkout.title }),
      body: t("coach.active.body"),
      primary: { kind: "link", label: t("coach.active.resume"), to: "/workouts/live" },
    });
  }

  if (ctx.failed > 0) {
    cards.push({
      id: "failed",
      tone: "danger",
      icon: "warning",
      title: t("coach.failed.title", { count: ctx.failed, n: String(ctx.failed) }),
      body: t("coach.failed.body"),
      primary: { kind: "link", label: t("coach.review"), to: "/history?filter=unsaved" },
    });
  }

  // Travel: the phone moved timezone and the profile didn't. Switching keeps
  // "today", reminders and the week boundary where the person actually is;
  // days already logged keep the date they were logged on. Offered once per
  // destination, and never nagged.
  const tz = ctx.deviceTimezone;
  if (tz && !sameClock(tz, me.profile.timezone) && !ctx.dismissed(`tz:${tz}`)) {
    cards.push({
      id: `tz:${tz}`,
      tone: "neutral",
      icon: "globe",
      title: t("coach.tz.title", { place: placeName(tz) }),
      body: t("coach.tz.body", { home: placeName(me.profile.timezone) }),
      primary: { kind: "timezone", label: t("coach.tz.use", { place: placeName(tz) }), timezone: tz },
      secondary: { kind: "link", label: t("coach.tz.pause"), to: "/settings/training#pause" },
      dismissible: true,
    });
  }

  // The plan's session for today, if one is still to do. Paused days get no
  // plan nudge either: the pause card says rest.
  const planned = ctx.plan?.today.find((p) => p.status === "today");
  if (ctx.plan && planned && !stats?.paused_today) {
    const extra = [planned.minutes ? t("coach.plan.minutes", { minutes: String(planned.minutes) }) : null, planned.note].filter(Boolean).join(". ");
    const head =
      ctx.plan.repeat && ctx.plan.weeks_count === 1
        ? t("coach.plan.from", { name: ctx.plan.name })
        : t("coach.plan.week", { name: ctx.plan.name, week: String((ctx.plan.current_week ?? 0) + 1), weeks: String(ctx.plan.weeks_count) });
    cards.push({
      id: `plan:${ctx.plan.id}:${planned.date}:${planned.day}`,
      tone: "accent",
      icon: "calendar",
      title: planned.title,
      body: `${head}${extra ? ` ${extra}` : ""}`,
      primary: planned.routine_id
        ? { kind: "link", label: t("coach.plan.start"), to: `/workouts/live?routine=${planned.routine_id}` }
        : { kind: "log", label: t("coach.plan.log"), discipline: planned.discipline },
      // Not feeling it, too hot, short on time: a lighter version still
      // completes the plan day and keeps the week. The sheet also offers
      // another routine, or rest.
      secondary: { kind: "adjust", label: t("coach.plan.adjust") },
      dismissible: true,
    });
  }

  // Lifting and running in the same week: what yesterday did to today.
  if (planned && !stats?.paused_today && ctx.exercises) {
    const conflict = conflictFor(ctx.workouts, ctx.exercises, today, {
      discipline: planned.discipline,
      legs: planned.routine_id ? ctx.routineLegs?.(planned.routine_id) ?? false : /\b(leg|legs|lower|squat|deadlift)\b/i.test(planned.title),
    });
    if (conflict) {
      cards.push({
        id: `conflict:${today}`,
        tone: "neutral",
        icon: "sun",
        title: conflict.kind === "legs-then-hard-cardio" ? t("coach.conflict.legsTitle") : t("coach.conflict.runTitle"),
        body:
          conflict.kind === "legs-then-hard-cardio"
            ? t("coach.conflict.legsBody")
            : t("coach.conflict.runBody"),
        primary: { kind: "adjust", label: t("coach.conflict.adjust") },
        dismissible: true,
      });
    }
  }

  // A sudden jump in load: this week well above the last four.
  const load = ctx.workouts.length >= 8 ? trainingLoad(ctx.workouts, today, 1) : null;
  if (load?.state === "spike" && !stats?.paused_today) {
    cards.push({
      id: `load:${today.slice(0, 7)}:${Math.floor(Number(today.slice(8)) / 7)}`,
      tone: "neutral",
      icon: "chart",
      title: t("coach.load.title"),
      body: t("coach.load.body", { pct: String(Math.round((load.ratio! - 1) * 100)) }),
      primary: { kind: "link", label: t("coach.load.see"), to: "/progress#load" },
      dismissible: true,
    });
  }

  // --- the streak --------------------------------------------------------
  const sessions = stats?.totals.sessions ?? ctx.workouts.length;
  const daysSince = stats?.last_active ? daysBetween(stats.last_active, today) : null;

  if (sessions === 0 && ctx.workouts.length === 0) {
    cards.push({
      id: "first",
      tone: "accent",
      icon: "sparkle",
      title: t("coach.first.title"),
      body: t("coach.first.body"),
      primary: { kind: "log", label: t("nav.log") },
    });
  } else {
    const pause = stats?.paused_today ? (stats.pauses ?? []).find((p) => p.active) : undefined;
    if (pause) {
      cards.push({
        id: `paused:${pause.id}`,
        tone: "neutral",
        icon: "sun",
        title: t("coach.paused.title"),
        body: pause.ends_on ? t("coach.paused.bodyUntil", { date: fmtMonthDay(pause.ends_on) }) : t("coach.paused.body"),
        primary: { kind: "link", label: t("coach.paused.back"), to: "/settings/training#pause" },
      });
    }
    // Back from a long pause: suggest an easier first fortnight. Offered, never
    // applied - lowering the target is the person's call, and it only takes
    // effect from this week, so nothing in the past changes.
    if (!pause && main) {
      const back = (stats?.pauses ?? []).find(
        (p) => !p.active && !p.upcoming && daysBetween(p.starts_on, p.effective_end) >= 13 && daysBetween(p.effective_end, today) <= 14,
      );
      if (back && main.target > 1) {
        const easier = Math.max(1, main.target - 1);
        cards.push({
          id: `eased:${back.id}`,
          tone: "accent",
          icon: "sun",
          title: t("coach.eased.title"),
          body: t("coach.eased.body", { weeks: String(Math.round((daysBetween(back.starts_on, back.effective_end) + 1) / 7)), count: easier, target: main.target }),
          primary: { kind: "link", label: t("coach.adjustTarget"), to: "/settings/training" },
          dismissible: true,
        });
      }
    }
    // Just lost a streak worth having: start again gently, and never with a
    // guilt trip. Only when the week that broke it was a real miss, not a
    // pause, and only for the first fortnight after.
    if (!pause && main && main.current === 0 && main.longest >= 4 && main.target > 1) {
      const closed = main.weeks.slice(0, -1);
      const lastKept = closed.map((w) => w.status).lastIndexOf("kept");
      const broke = lastKept >= 0 && closed.length - 1 - lastKept <= 2 && closed[closed.length - 1]?.status === "missed";
      if (broke) {
        const easier = Math.max(1, main.target - 1);
        cards.push({
          id: `comeback:${closed[lastKept].week_start}`,
          tone: "neutral",
          icon: "sun",
          title: t("coach.comeback.title"),
          body: t("coach.comeback.body", { best: String(main.longest), count: easier }),
          primary: { kind: "log", label: t("nav.log") },
          secondary: { kind: "link", label: t("coach.adjustTarget"), to: "/settings/training" },
          dismissible: true,
        });
      }
    }
    // A lighter week after a hard block: suggested when the last four weeks'
    // sessions were rated hard on average, or felt rough. Suggestion only.
    const deload = deloadSignal(ctx.workouts, today);
    if (!pause && deload) {
      cards.push({
        id: `deload:${deload.week}`,
        tone: "neutral",
        icon: "sun",
        title: t("coach.deload.title"),
        body: deload.reason === "effort"
          ? t("coach.deload.effort", { sessions: String(deload.sessions), value: deload.value.toFixed(1) })
          : t("coach.deload.feel", { sessions: String(deload.sessions) }),
        primary: { kind: "link", label: t("coach.howStreaks"), to: "/progress#streaks" },
        dismissible: true,
      });
    }
    // One lift going nowhere: a lighter week on it, not on everything.
    const stall = !pause ? stalledLift(ctx.workouts, today) : null;
    const stallName = stall && ctx.exerciseName?.(stall.exerciseId);
    if (stall && stallName) {
      cards.push({
        id: `stall:${stall.exerciseId}:${stall.since}`,
        tone: "neutral",
        icon: "chart",
        title: t("coach.stall.title", { name: stallName }),
        body: t(stall.harder ? "coach.stall.bodyHarder" : "coach.stall.body", { sessions: String(stall.sessions), date: fmtMonthDay(stall.since) }),
        primary: { kind: "link", label: t("coach.stall.see", { name: stallName }), to: `/exercises/${encodeURIComponent(stall.exerciseId)}` },
        dismissible: true,
      });
    }

    for (const chain of stats?.chains ?? []) {
      if (!chain.at_risk || (chain.current === 0 && chain.this_week_days === 0)) continue;
      const needed = Math.max(0, chain.this_week_target - (chain === main ? weekDays : chain.this_week_days));
      if (needed === 0) continue;
      const main_ = chain === main;
      cards.push({
        id: `risk:${chain.id}:${today}`,
        tone: "flame",
        icon: "flame",
        title: chain.will_freeze
          ? t("coach.risk.frozen")
          : chain.current
            ? t("coach.risk.keepsWeek", { count: needed, week: String(chain.current + 1) })
            : main_
              ? t("coach.risk.toKeepWeek", { count: needed })
              : t("coach.risk.toKeepChain", { count: needed, name: chain.name }),
        body: chain.will_freeze
          ? t("coach.risk.frozenBody", { needed, day: weekEnd, weeks: String(chain.current) })
          : needed > chain.days_left
            ? t("coach.risk.outOfReach")
            : chain.freezes_available > 0 && chain.current > 0
              ? main_
                ? t("coach.risk.byFreeze", { day: weekEnd, count: chain.freezes_available })
                : t("coach.risk.byChainFreeze", { day: weekEnd, name: chain.name, count: chain.freezes_available })
              : main_
                ? t("coach.risk.bySkip", { day: weekEnd })
                : t("coach.risk.byChainSkip", { day: weekEnd, name: chain.name }),
        primary: { kind: "log", label: t("nav.log"), discipline: chain.disciplines.length === 1 ? chain.disciplines[0] : undefined },
        secondary: { kind: "link", label: t("coach.howStreaks"), to: "/progress#streaks" },
      });
    }

    if (stats?.repair_available) {
      for (const chain of stats.chains) {
        if (!chain.repairable_week) continue;
        cards.push({
          id: `repair:${chain.id}:${chain.repairable_week}`,
          tone: "neutral",
          icon: "repair",
          title: t("coach.repair.title", { date: fmtMonthDay(chain.repairable_week) }),
          body: t("coach.repair.body", { name: chain.name }),
          primary: { kind: "repair", label: t("coach.repair.action"), chainId: chain.id, week: chain.repairable_week },
          dismissible: true,
        });
        break;
      }
    }

    if (daysSince !== null && daysSince >= 14 && !week.trainedToday) {
      cards.push({
        id: `welcome-back:${stats?.last_active}`,
        tone: "accent",
        icon: "sun",
        title: t("coach.welcomeBack.title"),
        body: t("coach.welcomeBack.body"),
        primary: { kind: "log", label: t("nav.log") },
      });
    } else if (week.trainedToday) {
      const kept = weekDays >= target;
      cards.push({
        id: `done:${today}:${weekDays}`,
        tone: "accent",
        icon: "check",
        title: kept ? t("coach.done.keptTitle") : t("coach.done.title"),
        body: kept
          ? t("coach.done.keptBody", { days: weekDays, target })
          : t("coach.done.body", { days: weekDays, target, count: target - weekDays, day: weekEnd }),
        secondary: { kind: "log", label: t("coach.done.another") },
      });
    } else if (weekDays >= target) {
      cards.push({
        id: `kept:${today}`,
        tone: "accent",
        icon: "check",
        title: t("coach.kept.title"),
        body: t("coach.kept.body", { days: weekDays, target }),
        secondary: { kind: "log", label: t("nav.log") },
      });
    } else if (!cards.some((c) => c.tone === "flame")) {
      const left = target - weekDays;
      const planned = me.profile.training_days != null && (me.profile.training_days & (1 << weekday(today))) !== 0;
      cards.push({
        id: `today:${today}`,
        tone: "neutral",
        icon: "flame",
        title: planned ? t("coach.today.planned") : weekDays === 0 ? t("coach.today.fresh") : t("coach.today.progress", { days: weekDays, target }),
        body:
          left === 1
            ? main?.current
              ? t("coach.today.oneMoreRow", { run: String(main.current + 1) })
              : t("coach.today.oneMore")
            : t("coach.today.more", { count: left, day: weekEnd }),
        primary: { kind: "log", label: t("nav.log") },
      });
    }
  }

  // --- everything else ---------------------------------------------------
  const live = (ctx.challenges ?? []).filter((c) => c.status === "live" && c.joined);
  for (const c of live.slice(0, 1)) {
    const daysLeft = daysBetween(today, c.ends_on);
    cards.push({
      id: `challenge:${c.id}`,
      tone: "neutral",
      icon: "trophy",
      title: c.title,
      body: daysLeft <= 0 ? t("coach.challenge.lastDay") : t("coach.challenge.left", { count: daysLeft + 1, n: String(daysLeft + 1) }),
      primary: { kind: "link", label: t("coach.challenge.board"), to: `/challenges/${c.id}` },
    });
  }

  if (me.follow_requests > 0) {
    cards.push({
      id: `requests:${me.follow_requests}`,
      tone: "neutral",
      icon: "users",
      title: t("coach.requests.title", { count: me.follow_requests, n: String(me.follow_requests) }),
      body: t("coach.requests.body"),
      primary: { kind: "link", label: t("coach.review"), to: "/people?tab=requests" },
      dismissible: true,
    });
  }

  // Only while the server sends email: without it there is no code to confirm, and nothing waits on one.
  if (me.email_enabled === true && !me.user.is_verified) {
    cards.push({
      id: "verify",
      tone: "neutral",
      icon: "mail",
      title: t("coach.verify.title"),
      body: t("coach.verify.body", { email: me.user.email }),
      primary: { kind: "resend", label: t("coach.verify.resend") },
      dismissible: true,
    });
  }

  // What consistency did: the lift you've trained most during this streak,
  // from where it started to where it is. Framed as the reward for showing
  // up, because it is - no single session did it.
  const showing = main && main.current >= 4 && main.run_started ? consistencyGain(ctx.workouts, main.run_started, today) : null;
  const showingName = showing && ctx.exerciseName?.(showing.exerciseId);
  if (main && showing && showingName) {
    cards.push({
      id: `showing:${main.run_started}:${today.slice(0, 7)}`,
      tone: "accent",
      icon: "trophy",
      title: t("coach.showing.title"),
      body: t("coach.showing.body", { weeks: String(main.current), name: showingName, pct: showing.pct.toFixed(0) }),
      primary: { kind: "link", label: t("coach.showing.see"), to: `/exercises/${encodeURIComponent(showing.exerciseId)}` },
      dismissible: true,
    });
  }

  if (stats?.gamification_enabled && stats.level.to_next <= 60 && stats.level.to_next > 0) {
    cards.push({
      id: `level:${stats.level.level}`,
      tone: "neutral",
      icon: "chart",
      title: t("coach.level.title", { xp: String(stats.level.to_next), level: String(stats.level.level + 1) }),
      body: t("coach.level.body"),
      primary: { kind: "link", label: t("coach.level.where"), to: "/progress/xp" },
      dismissible: true,
    });
  }

  if (ctx.pushOffer && sessions > 0) {
    cards.push({
      id: "push",
      tone: "neutral",
      icon: "bell",
      title: t("coach.push.title"),
      body: t("coach.push.body"),
      primary: { kind: "push", label: t("coach.push.action") },
      dismissible: true,
    });
  }

  if (ctx.canInstall && sessions > 0) {
    cards.push({
      id: "install",
      tone: "neutral",
      icon: "download",
      title: t("coach.install.title"),
      body: t("coach.install.body"),
      primary: { kind: "install", label: t("ui.install.install") },
      dismissible: true,
    });
  }

  cards.push(...foodCards(ctx.serverNotes ?? [], today));
  return cards.filter((c) => !(c.dismissible && ctx.dismissed(c.id)));
}

/**
 * Four weeks of sessions rated hard (average effort 8+ of 10), or feeling
 * rough (average feel 2 or under of 5), with at least eight rated sessions
 * so a single bad week can't trigger it. Keyed by week so it's offered at
 * most once a week.
 */
export function deloadSignal(workouts: Workout[], today: string): { reason: "effort" | "feel"; value: number; sessions: number; week: string } | null {
  const since = addDaysIso(today, -28);
  const recent = workouts.filter((w) => !w.deleted_at && w.local_date > since && w.local_date <= today);
  const efforts = recent.map((w) => w.effort).filter((e): e is number => e != null);
  const feels = recent.map((w) => w.feel).filter((f): f is number => f != null);
  const week = addDaysIso(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  if (efforts.length >= 8 && mean(efforts) >= 8) return { reason: "effort", value: mean(efforts), sessions: efforts.length, week };
  if (feels.length >= 8 && mean(feels) <= 2) return { reason: "feel", value: mean(feels), sessions: feels.length, week };
  return null;
}

function addDaysIso(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * A lift that has stopped moving: at least four sessions of it in the last
 * eight weeks, spanning two weeks or more, where none of the last three beat
 * the first by more than 1%. "Harder" when the average RPE of the last two
 * is above the first two. The most-trained stalled lift wins.
 */
export function stalledLift(workouts: Workout[], today: string): { exerciseId: string; sessions: number; since: string; harder: boolean } | null {
  const since = addDaysIso(today, -56);
  const byExercise = new Map<string, { date: string; e1rm: number; rpe: number | null }[]>();
  for (const w of workouts) {
    if (w.deleted_at || w.local_date < since || w.local_date > today) continue;
    const per = new Map<string, { best: number; rpes: number[] }>();
    for (const s of w.sets) {
      if (!s.completed || s.kind === "warmup" || !s.weight_kg || !s.reps || s.reps > 12) continue;
      const cur = per.get(s.exercise_id) ?? { best: 0, rpes: [] };
      cur.best = Math.max(cur.best, e1rm(s.weight_kg, s.reps));
      if (s.rpe != null) cur.rpes.push(s.rpe);
      per.set(s.exercise_id, cur);
    }
    for (const [id, v] of per) {
      const list = byExercise.get(id) ?? [];
      list.push({ date: w.local_date, e1rm: v.best, rpe: v.rpes.length ? v.rpes.reduce((a, b) => a + b, 0) / v.rpes.length : null });
      byExercise.set(id, list);
    }
  }
  let found: { exerciseId: string; sessions: number; since: string; harder: boolean } | null = null;
  let most = 0;
  for (const [id, list] of byExercise) {
    const last4 = list.sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-4);
    if (last4.length < 4 || daysBetween(last4[0].date, last4[3].date) < 14) continue;
    const base = last4[0].e1rm;
    if (last4.slice(1).some((s) => s.e1rm > base * 1.01)) continue;
    if (list.length <= most) continue;
    const rpe = (xs: typeof last4) => {
      const r = xs.map((x) => x.rpe).filter((x): x is number => x != null);
      return r.length ? r.reduce((a, b) => a + b, 0) / r.length : null;
    };
    const early = rpe(last4.slice(0, 2));
    const late = rpe(last4.slice(2));
    most = list.length;
    found = { exerciseId: id, sessions: 4, since: last4[0].date, harder: early != null && late != null && late > early };
  }
  return found;
}

/** The most-trained lift since a streak began, and how much its best rose. */
export function consistencyGain(workouts: Workout[], from: string, today: string): { exerciseId: string; pct: number } | null {
  const sessions = new Map<string, { date: string; e1rm: number }[]>();
  for (const w of workouts) {
    if (w.deleted_at || w.local_date < from || w.local_date > today) continue;
    const best = new Map<string, number>();
    for (const s of w.sets) {
      if (!s.completed || s.kind === "warmup" || !s.weight_kg || !s.reps || s.reps > 12) continue;
      best.set(s.exercise_id, Math.max(best.get(s.exercise_id) ?? 0, e1rm(s.weight_kg, s.reps)));
    }
    for (const [id, v] of best) sessions.set(id, [...(sessions.get(id) ?? []), { date: w.local_date, e1rm: v }]);
  }
  let pick: [string, { date: string; e1rm: number }[]] | null = null;
  for (const entry of sessions) if (entry[1].length >= 4 && (!pick || entry[1].length > pick[1].length)) pick = entry;
  if (!pick) return null;
  const list = pick[1].sort((a, b) => (a.date < b.date ? -1 : 1));
  const start = list[0].e1rm;
  const best = Math.max(...list.slice(1).map((x) => x.e1rm));
  const pct = ((best - start) / start) * 100;
  return pct >= 2 ? { exerciseId: pick[0], pct } : null;
}
