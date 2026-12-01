import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { api, errorText } from "../lib/api";
import { weekdayNames } from "../lib/dates";
import { fitIcon, TIMES } from "../lib/habits";
import { queryClient, useHabitCatalog } from "../lib/queries";
import type { Habit, HabitKind, HabitTemplate, TimeOfDay } from "../lib/types";
import { MagnifyingGlass, Plus } from "./phosphor";
import { Sheet } from "./Sheet";
import { toast } from "./toast";
import { Field, Segmented } from "./ui";
import { t, type MessageKey } from "../lib/i18n";

const KINDS: { value: HabitKind; label: MessageKey; hint: MessageKey }[] = [
  { value: "check", label: "habits.kind.check", hint: "habits.kind.checkHint" },
  { value: "duration", label: "habits.kind.duration", hint: "habits.kind.durationHint" },
  { value: "count", label: "habits.kind.count", hint: "habits.kind.countHint" },
  { value: "quit", label: "habits.kind.quit", hint: "habits.kind.quitHint" },
];

export interface HabitDraft {
  name: string;
  emoji: string;
  category: string;
  kind: HabitKind;
  unit: string;
  daily_goal: string;
  weekly_target: number;
  time_of_day: TimeOfDay;
  cue: string;
  why: string;
  total_goal: string;
  remind_hour: number | null;
  /** Planned weekdays, Monday = bit 0; null = any day. */
  days_mask: number | null;
}

/** weekdayNames() is Monday-first, matching days_mask's bit order. */
const countDays = (mask: number | null) => (mask == null ? 7 : mask.toString(2).split("1").length - 1);

/** "Mon, Wed, Fri" for a schedule, or null for any day. */
export function scheduleLabel(mask: number | null | undefined): string | null {
  if (mask == null) return null;
  return weekdayNames("short").filter((_, i) => mask & (1 << i)).join(", ");
}

export function draftFrom(h?: Partial<Habit> | HabitTemplate): HabitDraft {
  const goal = h && "total_goal" in h && h.total_goal ? h.total_goal : null;
  return {
    name: h?.name ?? "",
    emoji: h?.emoji ?? "✨",
    category: h?.category ?? "other",
    kind: (h?.kind as HabitKind) ?? "check",
    unit: h?.unit ?? "",
    daily_goal: h?.daily_goal != null ? String(h.daily_goal) : "",
    weekly_target: h?.weekly_target ?? 7,
    time_of_day: (h?.time_of_day as TimeOfDay) ?? "anytime",
    cue: (h && "cue" in h && h.cue) || "",
    why: (h && "why" in h && (h as Habit).why) || "",
    // Long goals are stored in the habit's unit; minutes are shown as hours.
    total_goal: goal != null ? String(h?.kind === "duration" ? goal / 60 : goal) : "",
    remind_hour: h && "remind_hour" in h ? ((h as Habit).remind_hour ?? null) : null,
    days_mask: h && "days_mask" in h ? ((h as Habit).days_mask ?? null) : null,
  };
}

export function payloadFrom(d: HabitDraft) {
  const n = (v: string) => {
    const x = Number(v.replace(",", "."));
    return v.trim() && Number.isFinite(x) && x > 0 ? x : null;
  };
  const total = n(d.total_goal);
  return {
    name: d.name.trim(),
    emoji: d.emoji.trim() || "✨",
    category: d.kind === "quit" ? "break" : d.category,
    unit: d.kind === "count" ? d.unit.trim() || null : d.kind === "duration" ? "minutes" : null,
    daily_goal: d.kind === "count" || d.kind === "duration" ? (n(d.daily_goal) ?? 1) : null,
    weekly_target: d.weekly_target,
    time_of_day: d.time_of_day,
    cue: d.cue.trim() || null,
    why: d.why.trim() || null,
    total_goal: d.kind === "count" || d.kind === "duration" ? (total != null ? (d.kind === "duration" ? total * 60 : total) : null) : null,
    remind_hour: d.kind === "quit" ? null : d.remind_hour,
    days_mask: d.kind === "quit" ? null : d.days_mask,
  };
}

/** The fields of a habit, shared by "custom" and "edit". The kind is fixed
 * once a habit exists, so editing hides it. */
export function HabitFields({ draft, onChange, categories, editing }: { draft: HabitDraft; categories: Record<string, string>; onChange: (d: HabitDraft) => void; editing?: boolean }) {
  const set = (patch: Partial<HabitDraft>) => onChange({ ...draft, ...patch });
  const measured = draft.kind === "count" || draft.kind === "duration";
  const kindHint = KINDS.find((k) => k.value === draft.kind)?.hint;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[72px_1fr] gap-3">
        <Field label={t("habits.form.icon")} value={draft.emoji} onChange={(e) => set({ emoji: fitIcon(e.target.value) })} />
        <Field label={t("habits.form.name")} value={draft.name} maxLength={60} placeholder={t("habits.form.namePlaceholder")} onChange={(e) => set({ name: e.target.value })} />
      </div>
      {!editing && (
        <fieldset>
          <legend className="field-label">{t("habits.form.kind")}</legend>
          <Segmented label={t("habits.form.kind")} value={draft.kind} onChange={(kind) => set({ kind })} options={KINDS.map((k) => ({ value: k.value, label: t(k.label) }))} />
          <p className="field-hint">{kindHint && t(kindHint)}</p>
        </fieldset>
      )}
      {measured && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={draft.kind === "duration" ? t("habits.form.minutesADay") : t("habits.form.dailyGoal")} inputMode="decimal" value={draft.daily_goal} onChange={(e) => set({ daily_goal: e.target.value })} />
          {draft.kind === "count" ? <Field label={t("habits.form.unit")} value={draft.unit} maxLength={20} placeholder={t("habits.form.unitPlaceholder")} onChange={(e) => set({ unit: e.target.value })} /> : <span />}
        </div>
      )}
      <fieldset>
        <legend className="field-label">{draft.kind === "quit" ? t("habits.form.cleanDays") : t("habits.form.daysAWeek")}</legend>
        <div className="grid grid-cols-7 gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={draft.weekly_target === n}
              // A habit being broken has no schedule (its days are hidden and
              // dropped on save), so one picked before switching kind can't cap it.
              disabled={draft.kind !== "quit" && n > countDays(draft.days_mask)}
              className={`chip num h-10 justify-center px-0 ${draft.weekly_target === n ? "chip-accent" : ""}`}
              onClick={() => set({ weekly_target: n })}
            >
              {n}
            </button>
          ))}
        </div>
        <p className="field-hint">{t("habits.form.targetHint")}</p>
      </fieldset>
      {draft.kind !== "quit" && (
        <fieldset>
          <legend className="field-label">{t("habits.form.whichDays")}</legend>
          <div className="grid grid-cols-7 gap-1.5">
            {weekdayNames("short").map((day, i) => {
              const on = draft.days_mask == null || (draft.days_mask & (1 << i)) !== 0;
              return (
                <button
                  key={i}
                  type="button"
                  aria-pressed={draft.days_mask != null && on}
                  aria-label={weekdayNames("long")[i]}
                  className={`chip h-10 justify-center px-0 ${draft.days_mask != null && on ? "chip-accent" : ""}`}
                  onClick={() => {
                    const current = draft.days_mask ?? 0;
                    const next = current ^ (1 << i);
                    // All days off means "any day", not "never".
                    const mask = next === 0 ? null : next;
                    // A target that matched the old day count follows the new
                    // one; a deliberately smaller target is only capped.
                    const following = draft.weekly_target === countDays(draft.days_mask);
                    set({ days_mask: mask, weekly_target: following ? countDays(mask) : Math.min(draft.weekly_target, countDays(mask)) });
                  }}
                >
                  {day[0]}
                </button>
              );
            })}
          </div>
          <p className="field-hint">
            {draft.days_mask == null
              ? t("habits.form.anyDay")
              : t("habits.form.planned", { days: scheduleLabel(draft.days_mask) ?? "" })}
          </p>
        </fieldset>
      )}
      {draft.kind !== "quit" && (
        <>
          <fieldset>
            <legend className="field-label">{t("habits.form.when")}</legend>
            <Segmented label={t("habits.form.when")} value={draft.time_of_day} onChange={(time_of_day) => set({ time_of_day })} options={TIMES} />
          </fieldset>
          <Field label={t("habits.form.cue")} value={draft.cue} maxLength={120} placeholder={t("habits.form.cuePlaceholder")} hint={t("habits.form.cueHint")} onChange={(e) => set({ cue: e.target.value })} />
          <div>
            <label className="field-label" htmlFor="remind">{t("habits.form.reminder")}</label>
            <select id="remind" className="input" value={draft.remind_hour ?? ""} onChange={(e) => set({ remind_hour: e.target.value === "" ? null : Number(e.target.value) })}>
              <option value="">{t("habits.form.noReminder")}</option>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" })}
                </option>
              ))}
            </select>
            <p className="field-hint">{t("habits.form.reminderHint")}</p>
          </div>
        </>
      )}
      {measured && (
        <Field
          label={draft.kind === "duration" ? t("habits.form.longGoalHours") : t("habits.form.longGoalUnit", { unit: draft.unit || t("habits.form.units") })}
          inputMode="decimal"
          value={draft.total_goal}
          placeholder={draft.kind === "duration" ? "100" : ""}
          hint={t("habits.form.longGoalHint")}
          onChange={(e) => set({ total_goal: e.target.value })}
        />
      )}
      <Field label={t("habits.form.why")} value={draft.why} maxLength={200} placeholder={t("habits.form.whyPlaceholder")} hint={t("habits.form.whyHint")} onChange={(e) => set({ why: e.target.value })} />
      {draft.kind !== "quit" && (
        <div>
          <label className="field-label" htmlFor="cat">{t("habits.form.area")}</label>
          <select id="cat" className="input" value={draft.category} onChange={(e) => set({ category: e.target.value })}>
            {Object.entries(categories)
              .filter(([id]) => id !== "break")
              .map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
          </select>
        </div>
      )}
    </div>
  );
}

/**
 * Add a habit: browse ready-made ones by area of life, search, or make your
 * own. Picking a template adds it straight away; every field can be changed
 * afterwards on the habit's page.
 */
export function AddHabit({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const catalog = useHabitCatalog();
  const [cat, setCat] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [custom, setCustom] = useState<HabitDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const categories = catalog.data?.categories ?? {};

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (catalog.data?.templates ?? []).filter((tpl) => (!cat || tpl.category === cat) && (!term || `${tpl.name} ${tpl.blurb} ${categories[tpl.category] ?? ""}`.toLowerCase().includes(term)));
  }, [catalog.data, cat, q, categories]);

  const create = async (body: object) => {
    setBusy(true);
    try {
      const habit = await api<Habit>("/habits", { body });
      await Promise.all(["habits", "stats"].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
      toast.success(t("habits.add.added", { emoji: habit.emoji, name: habit.name }));
      setCustom(null);
      onClose();
      navigate(`/habits/${habit.id}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet open={open && !custom} onClose={onClose} title={t("habits.add.title")} size="full">
        <div className="sticky top-0 z-10 -mx-5 bg-surface px-5 pb-3">
          <div className="relative">
            <MagnifyingGlass size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-dim" aria-hidden />
            <input className="input pl-11" placeholder={t("habits.add.searchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("habits.add.search")} />
          </div>
          <div className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1">
            <button type="button" className={`chip h-8 ${cat === null ? "chip-accent" : ""}`} onClick={() => setCat(null)}>
              {t("habits.add.all")}
            </button>
            {Object.entries(categories).filter(([id]) => id !== "other").map(([id, name]) => (
              <button key={id} type="button" className={`chip h-8 whitespace-nowrap ${cat === id ? "chip-accent" : ""}`} onClick={() => setCat(cat === id ? null : id)}>
                {name}
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="btn btn-secondary mb-3 w-full" onClick={() => setCustom({ ...draftFrom(), name: q.trim() })}>
          <Plus size={18} /> {q.trim() ? t("habits.add.ownNamed", { name: q.trim() }) : t("habits.add.own")}
        </button>
        <ul className="divide-y divide-line">
          {shown.map((tpl) => (
            <li key={tpl.id}>
              <button type="button" disabled={busy} className="press flex w-full items-start gap-3 py-3 text-left" onClick={() => void create({ template_id: tpl.id })}>
                <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-2 text-xl" aria-hidden>
                  {tpl.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{tpl.name}</span>
                  <span className="block text-sm text-dim">{tpl.blurb}</span>
                  <span className="mt-0.5 block text-xs text-dim">
                    {categories[tpl.category]} · {tpl.kind === "quit" ? t("habits.add.cleanDays", { n: String(tpl.weekly_target) }) : tpl.weekly_target === 7 ? t("habits.add.daily") : t("habits.add.daysAWeek", { n: String(tpl.weekly_target) })}
                    {tpl.daily_goal ? t("habits.add.goal", { goal: String(tpl.daily_goal), unit: tpl.kind === "duration" ? t("habits.unit.min") : (tpl.unit ?? "") }) : ""}
                  </span>
                </span>
                <Plus size={18} className="mt-1 shrink-0 text-dim" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p className="py-8 text-center text-muted">{t("habits.add.empty")}</p>}
      </Sheet>
      <Sheet
        open={custom !== null}
        onClose={() => setCustom(null)}
        title={t("habits.add.customTitle")}
        size="lg"
        footer={
          <button type="button" className="btn btn-primary w-full" disabled={busy || !custom?.name.trim()} onClick={() => custom && void create(payloadFrom(custom))}>
            {t("habits.add.submit")}
          </button>
        }
      >
        {custom && <HabitFields draft={custom} onChange={setCustom} categories={categories} />}
      </Sheet>
    </>
  );
}
