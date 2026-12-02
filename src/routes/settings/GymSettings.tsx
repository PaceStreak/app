import { useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { Buildings, Plus, Trash } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Empty, ErrorState, Field, Loading, Section, Switch } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { queryClient, useGyms, useLibrary } from "../../lib/queries";
import { useMe } from "../../lib/session";
import { PLATES_KG, PLATES_LB } from "../../lib/training";
import type { Gym } from "../../lib/types";
import { fromKg, toKg, type WeightUnit } from "../../lib/units";
import { t } from "../../lib/i18n";

type Draft = { id: string | null; name: string; equipment: string[]; plates: number[]; bar: number; is_default: boolean };

const BARS: Record<WeightUnit, number[]> = { kg: [20, 15, 10, 25], lb: [45, 35, 25, 55] };
// Plates in the person's own unit, rounded the way plates are labelled.
const display = (kg: number, unit: WeightUnit) => Math.round(fromKg(kg, unit) * 100) / 100;

/**
 * Where you train, and what's there. The exercise picker can narrow to a
 * gym's equipment and the plate calculator loads its plates - so a home
 * setup with two pairs of plates gets answers it can actually load.
 */
export function GymSettings() {
  const me = useMe();
  const unit = me.profile.weight_unit as WeightUnit;
  const gyms = useGyms();
  const lib = useLibrary();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmSheet, ask] = useConfirm();
  const allPlates = unit === "kg" ? PLATES_KG : PLATES_LB;

  const edit = (g?: Gym) =>
    setDraft(
      g
        ? { id: g.id, name: g.name, equipment: g.equipment, plates: g.plates_kg.map((p) => display(p, unit)), bar: display(g.bar_kg, unit), is_default: g.is_default }
        : { id: null, name: "", equipment: Object.keys(lib?.lib.equipment ?? {}), plates: [...allPlates], bar: BARS[unit][0], is_default: !(gyms.data ?? []).length },
    );

  // One save at a time: a second tap while the first was on its way added the gym twice.
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!draft || saving) return;
    const body = { name: draft.name.trim(), equipment: draft.equipment, plates_kg: draft.plates.map((p) => toKg(p, unit)), bar_kg: toKg(draft.bar, unit), is_default: draft.is_default };
    setSaving(true);
    try {
      if (draft.id) await api(`/gyms/${draft.id}`, { method: "PUT", body });
      else await api("/gyms", { body });
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: ["gyms"] });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (g: Gym) => {
    if (!(await ask({ title: t("settings.gyms.deleteAsk", { name: g.name }), body: t("settings.gyms.deleteAskBody"), confirm: t("settings.delete"), danger: true }))) return;
    try {
      await api(`/gyms/${g.id}`, { method: "DELETE" });
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: ["gyms"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div>
      <Section title={t("settings.gyms.title")} className="mt-0">
        {!gyms.data ? (
          // Nothing kept on the device and the API failing: say so, with a retry.
          gyms.isError ? <ErrorState error={gyms.error} onRetry={() => void gyms.refetch()} /> : <Loading />
        ) : gyms.data.length === 0 ? (
          <Empty title={t("settings.gyms.empty")} body={t("settings.gyms.emptyBody")} />
        ) : (
          <ul className="card divide-y divide-line">
            {gyms.data.map((g) => (
              <li key={g.id}>
                <button type="button" className="press flex w-full items-center gap-3 px-4 py-3.5 text-left" onClick={() => edit(g)}>
                  <Buildings size={22} className="shrink-0 text-dim" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{g.name}</span>
                    <span className="block truncate text-sm text-dim">
                      {t("settings.gyms.summary", { equipment: String(g.equipment.length), plates: g.plates_kg.length ? t("settings.gyms.plateSizes", { n: String(g.plates_kg.length) }) : t("settings.gyms.noPlates") })}
                    </span>
                  </span>
                  {g.is_default && <span className="chip h-6 px-2 text-xs">{t("settings.gyms.default")}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn btn-secondary mt-3 w-full" onClick={() => edit()}>
          <Plus size={18} /> {t("settings.gyms.add")}
        </button>
      </Section>

      <Sheet
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? t("settings.gyms.edit") : t("settings.gyms.new")}
        size="lg"
        footer={
          <div className="flex gap-2">
            {draft?.id && (
              <button type="button" className="btn btn-ghost btn-icon text-danger" aria-label={t("settings.gyms.delete")} onClick={() => void remove(gyms.data!.find((g) => g.id === draft.id)!)}>
                <Trash size={20} />
              </button>
            )}
            <button type="button" className="btn btn-primary flex-1" disabled={saving || !draft?.name.trim()} onClick={() => void save()}>
              {t("settings.save")}
            </button>
          </div>
        }
      >
        {draft && (
          <div className="space-y-5">
            <Field label={t("settings.gyms.name")} value={draft.name} maxLength={60} placeholder={t("settings.gyms.namePlaceholder")} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <fieldset>
              <legend className="field-label">{t("settings.gyms.equipment")}</legend>
              <div className="flex flex-wrap gap-2">
                {Object.entries(lib?.lib.equipment ?? {}).map(([id, name]) => (
                  <button key={id} type="button" aria-pressed={draft.equipment.includes(id)} className={`chip h-8 ${draft.equipment.includes(id) ? "chip-accent" : ""}`} onClick={() => setDraft({ ...draft, equipment: toggle(draft.equipment, id) })}>
                    {name}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="field-label">{t("settings.gyms.plates", { unit })}</legend>
              <div className="flex flex-wrap gap-2">
                {allPlates.map((p) => (
                  <button key={p} type="button" aria-pressed={draft.plates.includes(p)} className={`chip num h-8 ${draft.plates.includes(p) ? "chip-accent" : ""}`} onClick={() => setDraft({ ...draft, plates: toggle(draft.plates, p).sort((a, b) => b - a) })}>
                    {p}
                  </button>
                ))}
              </div>
            </fieldset>
            <div>
              <label className="field-label" htmlFor="gym-bar">{t("settings.gyms.bar", { unit })}</label>
              <select id="gym-bar" className="input" value={draft.bar} onChange={(e) => setDraft({ ...draft, bar: Number(e.target.value) })}>
                {[...new Set([draft.bar, ...BARS[unit]])].map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div className="card">
              <Switch checked={draft.is_default} onChange={(v) => setDraft({ ...draft, is_default: v })} label={t("settings.gyms.usual")} description={t("settings.gyms.usualBody")} />
            </div>
          </div>
        )}
      </Sheet>
      {confirmSheet}
    </div>
  );
}
