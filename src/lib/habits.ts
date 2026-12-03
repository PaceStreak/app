import { addDays } from "./dates";
import { kvGet, kvSet } from "./db";
import { queryClient } from "./queries";
import { sendOrQueue } from "./requests";
import { toast } from "../components/toast";
import { t } from "./i18n";
import type { Habit, TimeOfDay } from "./types";

// Labels are getters so they're read in the current language, not frozen at load.
export const TIMES: { value: TimeOfDay; readonly label: string }[] = [
  { value: "morning", get label() { return t("habits.time.morning"); } },
  { value: "afternoon", get label() { return t("habits.time.afternoon"); } },
  { value: "evening", get label() { return t("habits.time.evening"); } },
  { value: "anytime", get label() { return t("habits.time.anytime"); } },
];

/**
 * A habit or routine icon cut to what the API takes: 8 code points
 * (habits/schemas.ts cpString), not the 8 UTF-16 units an input's maxLength
 * counts. Cut between whole graphemes, so a family emoji or a flag is kept or
 * dropped whole, never left as half a sequence.
 */
export function fitIcon(value: string, max = 8): string {
  const parts = typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter().segment(value), (g) => g.segment) : Array.from(value);
  let out = "";
  let points = 0;
  for (const part of parts) {
    points += Array.from(part).length;
    if (points > max) break;
    out += part;
  }
  return out;
}

/** Which part of the day it is now, to put those habits first. */
export function partOfDay(hour: number): TimeOfDay {
  if (hour >= 4 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 || hour < 4) return "evening";
  return "anytime";
}

/** Today's habits in a sensible order: the current part of the day, then
 * any time, then the rest; unfinished before finished within each. */
export function orderForToday(habits: Habit[], now: TimeOfDay, today: string): Habit[] {
  const rank = (h: Habit) => (h.time_of_day === now ? 0 : h.time_of_day === "anytime" ? 1 : 2);
  return [...habits].sort((a, b) => rank(a) - rank(b) || Number(doneToday(a, today)) - Number(doneToday(b, today)) || a.position - b.position);
}

/** Every habit being built is done today; habits being broken don't count. */
function allDoneToday(habits: Habit[], today: string): boolean {
  const doing = habits.filter((h) => h.kind !== "quit" && !h.archived);
  return doing.length > 1 && doing.every((h) => doneToday(h, today));
}

export function isDone(h: Pick<Habit, "kind" | "daily_goal">, amount: number): boolean {
  if (h.kind === "quit") return amount <= 0;
  if (h.kind === "check") return amount > 0;
  return amount >= (h.daily_goal ?? 1);
}

/**
 * Today's amount. `h.today` is the server's today when the list was fetched;
 * a copy kept from before midnight (offline, or before the refetch lands)
 * carries yesterday's amount there, and + on today's row added to it. The
 * seven `recent` days end on the day the copy was made, so that tells.
 */
export function amountToday(h: Pick<Habit, "today" | "recent">, today: string): number {
  const recent = h.recent ?? [];
  const last = recent[recent.length - 1];
  if (!last || last.date === today) return h.today.amount;
  return recent.find((d) => d.date === today)?.amount ?? 0;
}

/** Whether today is done, read the way amountToday reads it: `h.today.done`
 * on a copy kept from before midnight is yesterday's. */
export function doneToday(h: Pick<Habit, "kind" | "daily_goal" | "today" | "recent">, today: string): boolean {
  return isDone(h, amountToday(h, today));
}

/**
 * A focus timer's running total. `now` is the last tick, which is stale the
 * moment Start is pressed (the clock isn't ticking while stopped), so a
 * start later than it counts as no time yet rather than minus the wait.
 */
export function focusElapsed(s: { startedAt: number | null; banked: number }, now: number): number {
  return s.banked + (s.startedAt != null ? Math.max(0, now - s.startedAt) : 0);
}

/** "3 / 6 glasses", "12 / 20 min", or nothing for a check. */
export function progressText(h: Pick<Habit, "kind" | "daily_goal" | "unit">, amount: number): string | null {
  if (h.kind !== "count" && h.kind !== "duration") return null;
  const unit = h.kind === "duration" ? t("habits.unit.min") : (h.unit ?? "");
  return `${fmt(amount)} / ${fmt(h.daily_goal ?? 1)} ${unit}`.trim();
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** A sensible step for the + button: a glass, a page... or 5 minutes. */
export function stepFor(h: Pick<Habit, "kind" | "daily_goal">): number {
  if (h.kind === "duration") return (h.daily_goal ?? 10) >= 30 ? 10 : 5;
  if (h.kind === "count") return (h.daily_goal ?? 1) >= 50 ? 10 : 1;
  return 1;
}

/**
 * Set a day's amount, optimistically. Sent as an absolute PUT, so a retry
 * after a dropped connection can never double-count; with no signal it's
 * queued and sent later.
 */
/** `note` left undefined keeps whatever note the day already has. */
export async function setHabitDay(habit: Habit, day: string, amount: number, today: string, note?: string | null): Promise<"sent" | "queued"> {
  // Opened with no signal, the list on screen is the copy kept on the device
  // and the query itself is empty, so an update to the query alone would
  // change nothing and every + would start again from that copy.
  const before = queryClient.getQueryData<Habit[]>(["habits"]) ?? (await kvGet<Habit[]>(HABITS_KV));
  const after = before?.map((h) => (h.id !== habit.id ? h : withDay(h, day, amount, today, note)));
  if (after) {
    queryClient.setQueryData<Habit[]>(["habits"], after);
    void kvSet(HABITS_KV, after);
  }
  if (day === today && before && after && allDoneToday(after, today) && !allDoneToday(before, today)) {
    toast.celebrate(t("habits.allDone.title"), { body: t("habits.allDone.body") });
  }
  const beforeDetail = queryClient.getQueryData<Habit>(["habit", habit.id]);
  queryClient.setQueryData<Habit>(["habit", habit.id], (old) => {
    if (!old) return old;
    const prev = (old.days ?? []).find((d) => d.date === day);
    const kept = note === undefined ? prev?.note : note;
    const days = (old.days ?? []).filter((d) => d.date !== day);
    if (amount > 0 || kept) days.push({ date: day, amount, note: kept ?? null });
    days.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ...old, days, today: day === today ? { amount, done: isDone(old, amount) } : old.today };
  });
  let result: "sent" | "queued";
  try {
    result = await sendOrQueue(`/habits/${habit.id}/days/${day}`, "PUT", note === undefined ? { amount } : { amount, note: note ?? "" });
  } catch (err) {
    // Refused (a 4xx, a 5xx): it isn't saved, so stop showing it as if it were.
    queryClient.setQueryData(["habits"], before);
    if (before) void kvSet(HABITS_KV, before);
    queryClient.setQueryData(["habit", habit.id], beforeDetail);
    for (const key of ["habits", "habit"]) void queryClient.invalidateQueries({ queryKey: [key] });
    throw err;
  }
  if (result === "sent") {
    for (const key of ["habits", "habit", "stats"]) void queryClient.invalidateQueries({ queryKey: [key] });
  }
  return result;
}

/** The device copy of the habits list useHabits starts from (useCachedQuery's key). */
const HABITS_KV = `q:${JSON.stringify(["habits"])}`;

/**
 * One day set on a list entry. A day missing from `recent` - today, on a copy
 * kept from before midnight - is added, so amountToday reads it back.
 */
function withDay(h: Habit, day: string, amount: number, today: string, note: string | null | undefined): Habit {
  const recent = h.recent ?? [];
  const has = recent.some((d) => d.date === day);
  const last = recent[recent.length - 1];
  const next = has
    ? recent.map((d) => (d.date === day ? { ...d, amount, note: note === undefined ? d.note : note } : d))
    : last && day > last.date
      ? [...recent, { date: day, amount, note: note ?? null }].slice(-recent.length)
      : recent;
  return { ...h, today: day === today ? { amount, done: isDone(h, amount) } : h.today, recent: h.recent ? next : h.recent };
}

/**
 * Where a skill is heading: total so far against its long goal, and the date
 * it's reached at the last four weeks' pace. Null without a goal or a pace.
 */
export function skillProjection(total: number, goal: number | null, days: { date: string; amount: number }[], today: string): { pct: number; eta: string | null; perWeek: number } | null {
  if (!goal) return null;
  const since = addDays(today, -27);
  const recent = days.filter((d) => d.date >= since && d.date <= today).reduce((n, d) => n + d.amount, 0);
  const perDay = recent / 28;
  const left = goal - total;
  const eta = left <= 0 ? today : perDay > 0 ? addDays(today, Math.ceil(left / perDay)) : null;
  return { pct: Math.min(100, Math.round((total / goal) * 100)), eta: eta && eta <= addDays(today, 3650) ? eta : null, perWeek: Math.round(perDay * 7 * 10) / 10 };
}

/** Which felt-tip a habit is drawn in, by what kind of habit it is. The
 * colour is a second cue only: done or not is always the X itself. */
export function markerFor(category: string | null | undefined): string {
  switch (category) {
    case "learning":
    case "creative":
      return "var(--marker-blue)";
    case "health":
    case "home":
      return "var(--marker-green)";
    case "mind":
    case "social":
      return "var(--marker-violet)";
    case "money":
    case "productivity":
      return "var(--marker-orange)";
    default:
      return "var(--marker-red)";
  }
}

/**
 * The habits as the Habits screen groups them - each part of the day, then
 * the ones being broken - in position order within a group. Reordering
 * happens inside a group: moving a morning habit below an evening one would
 * change nothing anyone sees.
 */
export function orderGroups(habits: Habit[]): { key: string; label: string; habits: Habit[] }[] {
  const sorted = [...habits].sort((a, b) => a.position - b.position);
  const doing = sorted.filter((h) => h.kind !== "quit");
  return [
    ...TIMES.map((time) => ({ key: time.value, label: time.label, habits: doing.filter((h) => h.time_of_day === time.value) })),
    { key: "quit", label: t("habits.group.quit"), habits: sorted.filter((h) => h.kind === "quit") },
  ].filter((g) => g.habits.length > 0);
}

/** A copy of `list` with the item at `index` moved by `delta`, clamped to the ends. */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = Math.max(0, Math.min(list.length - 1, index + delta));
  const next = [...list];
  if (index < 0 || index >= list.length || to === index) return next;
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}
