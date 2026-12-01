import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api, errorText } from "../lib/api";
import { addDays, fmtFullDay, fmtMonthDay, localToday } from "../lib/dates";
import { queryClient } from "../lib/queries";
import { useMe } from "../lib/session";
import type { Plan, TrainingBlock } from "../lib/types";
import { Flag, Stack } from "./phosphor";
import { Sheet } from "./Sheet";
import { toast } from "./toast";
import { Segmented } from "./ui";
import { t, type MessageKey } from "../lib/i18n";

const RACES = [
  { value: "5k", label: "plans.race.distance.5k", minWeeks: 4 },
  { value: "10k", label: "plans.race.distance.10k", minWeeks: 5 },
  { value: "half", label: "plans.race.distance.half", minWeeks: 8 },
  { value: "marathon", label: "plans.race.distance.marathon", minWeeks: 12 },
] as const satisfies readonly { value: string; label: MessageKey; minWeeks: number }[];

/** Train for a race: a date and a distance become a running plan, with a
 * taper and a recovery week, started straight away. */
export function RacePlanButton() {
  const me = useMe();
  const navigate = useNavigate();
  const today = localToday(me.profile.timezone);
  const [open, setOpen] = useState(false);
  const [race, setRace] = useState<(typeof RACES)[number]["value"]>("10k");
  const [date, setDate] = useState(addDays(today, 70));
  const [perWeek, setPerWeek] = useState(3);
  const [busy, setBusy] = useState(false);
  const spec = RACES.find((r) => r.value === race)!;
  const earliest = addDays(today, spec.minWeeks * 7);

  const create = async () => {
    setBusy(true);
    try {
      const plan = await api<Plan>("/plans/race", { body: { race, race_date: date, per_week: perWeek } });
      await Promise.all(["plans", "plan-active"].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
      toast.success(t("plans.race.started"), { body: t("plans.race.startedBody") });
      setOpen(false);
      navigate(`/plans/${plan.id}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn btn-secondary mt-4 w-full" onClick={() => setOpen(true)}>
        <Flag size={18} /> {t("plans.race.title")}
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t("plans.race.title")}
        footer={
          <button type="button" className="btn btn-primary w-full" disabled={busy || date < earliest} onClick={() => void create()}>
            {busy ? t("plans.race.building") : t("plans.race.build")}
          </button>
        }
      >
        <div className="space-y-5">
          <div>
            <p className="field-label">{t("plans.race.distance")}</p>
            <Segmented label={t("plans.race.distance")} value={race} onChange={setRace} options={RACES.map((r) => ({ value: r.value, label: t(r.label) }))} />
          </div>
          <div>
            <label className="field-label" htmlFor="race-date">{t("plans.race.day")}</label>
            <input id="race-date" type="date" className="input" value={date} min={earliest} onChange={(e) => setDate(e.target.value)} />
            <p className="field-hint">
              {date < earliest ? t("plans.race.tooSoon", { race: t(spec.label), weeks: String(spec.minWeeks), date: fmtFullDay(earliest) }) : t("plans.race.weeksAway", { weeks: String(Math.round((Date.parse(date) - Date.parse(today)) / (7 * 86_400_000))) })}
            </p>
          </div>
          <div>
            <p className="field-label">{t("plans.race.perWeek")}</p>
            <Segmented label={t("plans.race.perWeek")} value={perWeek} onChange={setPerWeek} options={[3, 4, 5].map((n) => ({ value: n, label: String(n) }))} />
          </div>
          <p className="text-sm text-muted">
            {t("plans.race.about")}
          </p>
          <p className="text-xs text-dim">{t("plans.race.disclaimer")}</p>
        </div>
      </Sheet>
    </>
  );
}

/**
 * Training blocks: reps in reserve step down each week, then a lighter week.
 * The live workout shows the week's target on every exercise and uses it for
 * suggestions when a routine doesn't set its own.
 */
export function BlockCard() {
  const q = useQuery({ queryKey: ["block-active"], queryFn: () => api<TrainingBlock | null>("/blocks/active") });
  const [open, setOpen] = useState(false);
  const [weeks, setWeeks] = useState(5);
  const [when, setWhen] = useState<"this" | "next">("this");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["block-active"] });

  const start = async () => {
    try {
      await api("/blocks", { body: { weeks, when, rir_start: 3, rir_end: 1 } });
      await refresh();
      setOpen(false);
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const end = async (id: string) => {
    try {
      await api(`/blocks/${id}/end`, { method: "POST" });
      await refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const b = q.data;
  return (
    <div className="card mt-6 p-4">
      <div className="flex items-start gap-3">
        <Stack size={22} className="mt-0.5 shrink-0 text-accent-text" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t("plans.block.title")}</p>
          {b ? (
            <p className="text-sm text-muted">
              {b.now
                ? b.now.deload
                  ? t("plans.block.deload", { week: String(b.now.week), weeks: String(b.now.weeks) })
                  : t("plans.block.week", { week: String(b.now.week), weeks: String(b.now.weeks), count: b.now.rir })
                : t("plans.block.starts", { date: fmtMonthDay(b.starts_on) })}
            </p>
          ) : (
            <p className="text-sm text-muted">
              {t("plans.block.about")}
            </p>
          )}
        </div>
      </div>
      {b ? (
        <button type="button" className="btn btn-ghost btn-sm mt-3 w-full text-dim" onClick={() => void end(b.id)}>
          {t("plans.block.end")}
        </button>
      ) : (
        <button type="button" className="btn btn-secondary btn-sm mt-3 w-full" onClick={() => setOpen(true)}>
          {t("plans.block.start")}
        </button>
      )}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t("plans.block.start")}
        footer={
          <button type="button" className="btn btn-primary w-full" onClick={() => void start()}>
            {t("plans.block.go")}
          </button>
        }
      >
        <div className="space-y-5">
          <div>
            <p className="field-label">{t("plans.block.length")}</p>
            <Segmented label={t("plans.block.weeks")} value={weeks} onChange={setWeeks} options={[4, 5, 6].map((n) => ({ value: n, label: t("plans.block.weeksOption", { count: n }) }))} />
          </div>
          <div>
            <p className="field-label">{t("plans.block.starting")}</p>
            <Segmented label={t("plans.block.starting")} value={when} onChange={setWhen} options={[{ value: "this", label: t("plans.block.thisWeek") }, { value: "next", label: t("plans.block.nextWeek") }]} />
          </div>
          <p className="text-sm text-muted">
            {t("plans.block.how")}
          </p>
        </div>
      </Sheet>
    </div>
  );
}
