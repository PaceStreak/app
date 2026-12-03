import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DisciplineIcon } from "../../components/icons";
import { Minus, Plus, Trash, X } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Section, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { weekdayNames } from "../../lib/dates";
import { queryClient, useLibrary } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Chain } from "../../lib/types";
import { PauseSection } from "./PauseSection";
import { useMaskSetting, useProfilePatch } from "./useProfilePatch";
import { t } from "../../lib/i18n";

export function Training() {
  const me = useMe();
  const save = useProfilePatch();
  const lib = useLibrary();
  const chains = useQuery({ queryKey: ["chains"], queryFn: () => api<{ chains: Chain[] }>("/chains") });
  const [editing, setEditing] = useState<Chain | "new" | null>(null);
  const [days, toggleDay] = useMaskSetting(me.profile.training_days ?? 0, (mask) => save({ training_days: mask }));

  return (
    <div>
      <Section title={t("settings.training.streaks")} className="mt-0">
        <p className="mb-3 text-sm text-dim">{t("settings.training.streaksIntro")}</p>
        <div className="card divide-y divide-line overflow-hidden">
          {(chains.data?.chains ?? []).map((c, i) => (
            <button key={c.id} type="button" className="press flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-surface-2/60" onClick={() => setEditing(c)}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {c.name}
                  {i === 0 && <span className="chip ml-2 h-5 px-1.5 text-[0.7rem]">{t("settings.training.main")}</span>}
                </span>
                <span className="block truncate text-sm text-dim">
                  {t("settings.training.summary", { count: c.target, counts: c.disciplines.length ? c.disciplines.map((d) => lib?.discipline(d)?.name ?? d).join(", ") : t("settings.training.everything") })}
                </span>
              </span>
              <span className="num text-sm text-muted">{t("settings.training.weeks", { n: String(c.current) })}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-secondary mt-3 w-full" onClick={() => setEditing("new")}>
          <Plus size={18} /> {t("settings.training.add")}
        </button>
      </Section>

      <Section title={t("settings.training.life")}>
        <div id="life">
          <p className="text-sm text-muted">
            {t("settings.training.lifeIntro")}
          </p>
          <p className="field-label mt-4">{t("settings.training.lifeDays")}</p>
          <div className="grid grid-cols-8 gap-1.5">
            <button type="button" aria-pressed={!me.profile.life_target} className={`chip h-10 justify-center px-0 text-xs ${!me.profile.life_target ? "chip-accent" : ""}`} onClick={() => void save({ life_target: null }, t("settings.training.lifeOff"))}>
              {t("settings.training.off")}
            </button>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <button key={n} type="button" aria-pressed={me.profile.life_target === n} className={`chip num h-10 justify-center px-0 ${me.profile.life_target === n ? "chip-accent" : ""}`} onClick={() => void save({ life_target: n }, t("settings.saved"))}>
                {n}
              </button>
            ))}
          </div>
        </div>
      </Section>

      <PauseSection />

      <Section title={t("settings.training.week")}>
        <p className="field-label">{t("settings.training.weeksStart")}</p>
        <Segmented label={t("settings.training.weekStarts")} value={me.profile.week_starts_on} onChange={(v) => void save({ week_starts_on: v }, t("settings.saved"))} options={[{ value: 0, label: t("settings.day.mon") }, { value: 6, label: t("settings.day.sun") }, { value: 5, label: t("settings.day.sat") }]} />
        <p className="field-label mt-5">{t("settings.training.planned")}</p>
        <div className="grid grid-cols-7 gap-1.5">
          {weekdayNames("short").map((d, i) => {
            const on = (days & (1 << i)) !== 0;
            return (
              <button key={d} type="button" aria-pressed={on} className={`chip h-10 justify-center px-0 ${on ? "chip-accent" : ""}`} onClick={() => toggleDay(i)}>
                {d.slice(0, 2)}
              </button>
            );
          })}
        </div>
        <p className="field-hint">{t("settings.training.plannedHint")}</p>
      </Section>

      <Section title={t("settings.training.heartRate")}>
        <MaxHrField value={me.profile.max_hr ?? null} birthYear={me.profile.birth_year} onSave={(v) => void save({ max_hr: v }, t("settings.saved"))} />
      </Section>

      <Section title={t("settings.training.units")}>
        <div className="grid grid-cols-2 gap-3">
          <Segmented label={t("settings.training.weight")} value={me.profile.weight_unit} onChange={(v) => void save({ weight_unit: v })} options={[{ value: "kg", label: "kg" }, { value: "lb", label: "lb" }]} />
          <Segmented label={t("settings.training.distance")} value={me.profile.distance_unit} onChange={(v) => void save({ distance_unit: v })} options={[{ value: "km", label: "km" }, { value: "mi", label: "mi" }]} />
        </div>
        <p className="field-hint">{t("settings.training.unitsHint")}</p>
      </Section>

      <Section title={t("settings.training.timezone")}>
        <p className="text-[0.95rem]">{me.profile.timezone}</p>
        <button
          type="button"
          className="btn btn-secondary btn-sm mt-2"
          onClick={() => void save({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }, t("settings.training.timezoneUpdated"))}
        >
          {t("settings.training.useDeviceTimezone")}
        </button>
        <p className="field-hint">{t("settings.training.timezoneHint")}</p>
      </Section>

      <ChainSheet chain={editing} onClose={() => setEditing(null)} onSaved={() => void chains.refetch()} isOnly={(chains.data?.chains.length ?? 0) <= 1} />
    </div>
  );
}

function ChainSheet({ chain, onClose, onSaved, isOnly }: { chain: Chain | "new" | null; onClose: () => void; onSaved: () => void; isOnly: boolean }) {
  const lib = useLibrary();
  const existing = chain && chain !== "new" ? chain : null;
  const [name, setName] = useState("");
  const [target, setTarget] = useState(3);
  const [disciplines, setDisciplines] = useState<string[]>([]);
  const [reqs, setReqs] = useState<{ disciplines: string[]; days: number }[]>([]);
  const [lastId, setLastId] = useState<string | null>(null);
  const key = chain === "new" ? "new" : (existing?.id ?? null);
  if (key !== lastId) {
    setLastId(key);
    setName(existing?.name ?? "");
    setTarget(existing?.target ?? 3);
    setDisciplines(existing?.disciplines ?? []);
    setReqs((existing?.requirements ?? []).map(({ disciplines, days }) => ({ disciplines, days })));
  }
  // Requirements can only name disciplines this streak counts.
  const countable = (lib?.lib.disciplines ?? []).filter((d) => !disciplines.length || disciplines.includes(d.id));
  const required = reqs.reduce((n, r) => n + r.days, 0);
  const reqsValid = reqs.every((r) => r.disciplines.length > 0) && required <= target;
  // One save at a time: a second tap while the first was on its way made the streak twice.
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const requirements = reqs.map((r) => ({ ...r, disciplines: r.disciplines.filter((d) => !disciplines.length || disciplines.includes(d)) }));
      if (existing) await api(`/chains/${existing.id}`, { method: "PATCH", body: { name, target, disciplines, requirements } });
      else await api("/chains", { body: { name: name || t("settings.training.new"), target, disciplines, requirements } });
      await queryClient.invalidateQueries({ queryKey: ["stats"] });
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!existing) return;
    try {
      await api(`/chains/${existing.id}`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: ["stats"] });
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  return (
    <Sheet
      open={chain !== null}
      onClose={onClose}
      title={existing ? t("settings.training.edit") : t("settings.training.new")}
      footer={
        <>
          {existing && !isOnly && (
            <button type="button" className="btn btn-danger btn-icon" aria-label={t("settings.training.archive")} onClick={remove}>
              <Trash size={18} />
            </button>
          )}
          <button type="button" className="btn btn-primary flex-1" disabled={saving || !reqsValid} onClick={submit}>{t("settings.save")}</button>
        </>
      }
    >
      <div className="space-y-5">
        <input className="input" placeholder={t("settings.training.namePlaceholder")} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label={t("settings.training.name")} />
        <div className="flex items-center justify-between rounded-md bg-surface-2 p-4">
          <div>
            <p className="num text-3xl font-semibold">{target}</p>
            <p className="text-sm text-dim">{t("settings.training.daysAWeek")}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary btn-icon" aria-label={t("settings.training.fewer")} onClick={() => setTarget(Math.max(1, target - 1))}>
              <Minus size={18} />
            </button>
            <button type="button" className="btn btn-secondary btn-icon" aria-label={t("settings.training.more")} onClick={() => setTarget(Math.min(7, target + 1))}>
              <Plus size={18} />
            </button>
          </div>
        </div>
        <div>
          <p className="field-label">{t("settings.training.counts")}</p>
          <div className="grid grid-cols-3 gap-2">
            {lib?.lib.disciplines.map((d) => {
              const on = disciplines.includes(d.id);
              return (
                <button key={d.id} type="button" aria-pressed={on} onClick={() => setDisciplines(on ? disciplines.filter((x) => x !== d.id) : [...disciplines, d.id])} className={`press flex items-center gap-2 rounded-md border px-2.5 py-2 text-sm ${on ? "border-transparent bg-accent text-accent-ink" : "border-line text-muted"}`}>
                  <DisciplineIcon id={d.id} size={16} /> <span className="truncate">{d.name}</span>
                </button>
              );
            })}
          </div>
          <p className="field-hint">{disciplines.length ? t("settings.training.onlyThese") : t("settings.training.nothingPicked")}</p>
        </div>
        <fieldset>
          <legend className="field-label">{t("settings.training.mustInclude")}</legend>
          <p className="mb-3 text-sm text-dim">{t("settings.training.mustIncludeHint")}</p>
          <ul className="space-y-3">
            {reqs.map((r, i) => (
              <li key={i} className="rounded-md bg-surface-2 p-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted">{t("settings.training.atLeast")}</span>
                  <button type="button" className="btn btn-secondary btn-icon btn-sm" aria-label={t("settings.training.fewerDays")} onClick={() => setReqs(reqs.map((x, j) => (j === i ? { ...x, days: Math.max(1, x.days - 1) } : x)))}>
                    <Minus size={14} />
                  </button>
                  <span className="num w-5 text-center font-semibold" aria-live="polite">{r.days}</span>
                  <button type="button" className="btn btn-secondary btn-icon btn-sm" aria-label={t("settings.training.moreDays")} onClick={() => setReqs(reqs.map((x, j) => (j === i ? { ...x, days: Math.min(7, x.days + 1) } : x)))}>
                    <Plus size={14} />
                  </button>
                  <span className="flex-1 text-sm text-muted">{t("settings.training.daysOf", { count: r.days })}</span>
                  <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("settings.training.removeRequirement")} onClick={() => setReqs(reqs.filter((_, j) => j !== i))}>
                    <X size={16} />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("settings.training.requirementDisciplines")}>
                  {countable.map((d) => {
                    const on = r.disciplines.includes(d.id);
                    return (
                      <button key={d.id} type="button" aria-pressed={on} onClick={() => setReqs(reqs.map((x, j) => (j === i ? { ...x, disciplines: on ? x.disciplines.filter((y) => y !== d.id) : [...x.disciplines, d.id] } : x)))} className={`press chip ${on ? "chip-accent" : ""}`}>
                        {d.name}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
          {reqs.length < 3 && (
            <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => setReqs([...reqs, { disciplines: [], days: 1 }])}>
              <Plus size={14} /> {t("settings.training.addRequirement")}
            </button>
          )}
          {required > target && (
            <p className="field-error" role="alert">
              {t("settings.training.tooMany", { required, target })}
            </p>
          )}
        </fieldset>
      </div>
    </Sheet>
  );
}

/** Max heart rate for zones. Blank uses the common 220 - age estimate, which
 * can be ten beats out either way, so a known number is better. */
function MaxHrField({ value, birthYear, onSave }: { value: number | null; birthYear: number | null; onSave: (v: number | null) => void }) {
  const [text, setText] = useState(value ? String(value) : "");
  const estimate = birthYear ? 220 - (new Date().getFullYear() - birthYear) : null;
  const n = Number(text);
  const valid = text === "" || (Number.isInteger(n) && n >= 100 && n <= 230);
  return (
    <div>
      <label className="field-label" htmlFor="max-hr">{t("settings.training.maxHr")}</label>
      <div className="flex gap-2">
        <input id="max-hr" className="input num flex-1" inputMode="numeric" placeholder={estimate ? t("settings.training.maxHrEstimate", { estimate: String(estimate) }) : t("settings.training.maxHrPlaceholder")} value={text} onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ""))} />
        <button type="button" className="btn btn-secondary" disabled={!valid || text === (value ? String(value) : "")} onClick={() => onSave(text ? n : null)}>
          {t("settings.save")}
        </button>
      </div>
      <p className="field-hint">{t("settings.training.maxHrHint")}</p>
    </div>
  );
}
