import { useEffect, useState } from "react";
import { Pause, Play, Stop } from "./phosphor";
import { toast } from "./toast";
import { t } from "../lib/i18n";
import { errorText } from "../lib/api";
import { amountToday, focusElapsed, setHabitDay } from "../lib/habits";
import type { Habit } from "../lib/types";

const KEY = (id: string) => `ps:focus:${id}`;

/**
 * `base` is the day's amount Stop first added to, kept until a Stop goes
 * through: a retry after a refused answer sends base + minutes again rather
 * than adding to a refetch that may already hold the minutes.
 */
type State = { startedAt: number | null; banked: number; base?: { date: string; amount: number } };

function load(id: string): State {
  try {
    const raw = localStorage.getItem(KEY(id));
    if (raw) return JSON.parse(raw) as State;
  } catch {
    // Private mode or blocked storage: the timer still works, it just won't survive a reload.
  }
  return { startedAt: null, banked: 0 };
}

function store(id: string, s: State | null) {
  try {
    if (s) localStorage.setItem(KEY(id), JSON.stringify(s));
    else localStorage.removeItem(KEY(id));
  } catch {
    // As above.
  }
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * A focus timer for a minutes habit. It keeps time from a stored start, not
 * a running count, so a locked phone or a closed tab loses nothing. Stop
 * adds the whole minutes to today.
 */
export function FocusTimer({ habit, today }: { habit: Habit; today: string }) {
  const [state, setState] = useState<State>(() => load(habit.id));
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const running = state.startedAt != null;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const update = (s: State) => {
    setState(s);
    store(habit.id, s);
  };
  const elapsed = focusElapsed(state, now);
  const goal = (habit.daily_goal ?? 0) * 60_000;
  const left = goal - habit.today.amount * 60_000 - elapsed;

  const stop = async () => {
    const minutes = Math.floor(focusElapsed(state, Date.now()) / 60_000);
    if (minutes < 1) {
      update({ startedAt: null, banked: 0 });
      store(habit.id, null);
      toast(t("timers.focus.underMinute"));
      return;
    }
    setBusy(true);
    try {
      // The day's new total, not "add this": sent twice (a lost answer, a
      // second press, a queued retry), an absolute amount still counts once.
      // The base is fixed at the first press, because a 5xx can still come
      // after the write: the refetch that follows shows the minutes already
      // added, and a second press must not add them to that.
      const base =
        state.base?.date === today
          ? state.base.amount
          : habit.days
            ? (habit.days.find((d) => d.date === today)?.amount ?? 0)
            : amountToday(habit, today);
      if (state.base?.date !== today) update({ ...state, base: { date: today, amount: base } });
      const result = await setHabitDay(habit, today, base + minutes, today);
      setState({ startedAt: null, banked: 0 });
      store(habit.id, null);
      if (result === "queued") toast(t("habits.day.queued"));
      else toast.success(t("timers.focus.added", { minutes: String(minutes) }));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card mt-4 flex items-center gap-4 p-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-dim">{t("timers.focus.title")}</p>
        <p className="num text-3xl font-semibold" aria-live="off">
          {clock(elapsed)}
        </p>
        {goal > 0 && <p className="text-sm text-dim">{left > 0 ? t("timers.focus.toGoal", { time: clock(left) }) : t("timers.focus.goalReached")}</p>}
      </div>
      {running ? (
        <button type="button" className="btn btn-icon" aria-label={t("timers.focus.pause")} onClick={() => update({ ...state, startedAt: null, banked: focusElapsed(state, Date.now()) })}>
          <Pause size={20} weight="fill" />
        </button>
      ) : (
        <button type="button" className="btn btn-primary btn-icon" aria-label={elapsed ? t("timers.focus.resume") : t("timers.focus.start")} onClick={() => {
          setNow(Date.now());
          update({ ...state, startedAt: Date.now() });
        }}>
          <Play size={20} weight="fill" />
        </button>
      )}
      {elapsed > 0 && (
        <button type="button" className="btn btn-icon" aria-label={t("timers.focus.stop")} disabled={busy} onClick={() => void stop()}>
          <Stop size={20} weight="fill" />
        </button>
      )}
    </div>
  );
}
