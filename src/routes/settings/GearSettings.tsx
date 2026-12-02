import { useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { Bicycle, Package, Plus, Sneaker, Trash } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Empty, ErrorState, Field, Loading, Section, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { fmtMonthDay } from "../../lib/dates";
import { queryClient, useGear, useLibrary } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Gear } from "../../lib/types";
import { distance, fromMetres, toMetres } from "../../lib/units";
import { t } from "../../lib/i18n";

const ICON = { shoes: Sneaker, bike: Bicycle, other: Package } as const;

type Draft = { id: string | null; name: string; kind: Gear["kind"]; default_for: string[]; limit: string; initial: string; note: string };

/** Shoes, bikes and anything else that wears out. Private; never ranked. */
export function GearSettings() {
  const me = useMe();
  const du = me.profile.distance_unit;
  const gear = useGear();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmSheet, ask] = useConfirm();
  const active = (gear.data ?? []).filter((g) => !g.retired);
  const retired = (gear.data ?? []).filter((g) => g.retired);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["gear"] });
  const toDisplay = (km: number | null) => (km == null ? "" : String(Math.round(fromMetres(km * 1000, du) * 10) / 10));
  const toKm = (v: string) => {
    const n = Number(v.replace(",", "."));
    return v.trim() && Number.isFinite(n) && n > 0 ? toMetres(n, du) / 1000 : null;
  };

  const edit = (g?: Gear) =>
    setDraft(
      g
        ? { id: g.id, name: g.name, kind: g.kind, default_for: g.default_for, limit: toDisplay(g.limit_km), initial: toDisplay(g.initial_km || null), note: g.note ?? "" }
        : { id: null, name: "", kind: "shoes", default_for: ["run"], limit: du === "km" ? "700" : "450", initial: "", note: "" },
    );

  // One save at a time: a second tap while the first was on its way added the gear twice.
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!draft || saving) return;
    const body = { name: draft.name.trim(), kind: draft.kind, default_for: draft.default_for, limit_km: toKm(draft.limit), initial_km: toKm(draft.initial) ?? 0, note: draft.note.trim() || null };
    setSaving(true);
    try {
      if (draft.id) await api(`/gear/${draft.id}`, { method: "PATCH", body });
      else await api("/gear", { body });
      setDraft(null);
      await refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const retire = async (g: Gear, retired: boolean) => {
    try {
      await api(`/gear/${g.id}`, { method: "PATCH", body: { retired } });
      toast.success(retired ? t("settings.gear.retired", { name: g.name }) : t("settings.gear.unretired", { name: g.name }));
      setDraft(null);
      await refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const remove = async (g: Gear) => {
    if (!(await ask({ title: t("settings.gear.deleteAsk", { name: g.name }), body: t("settings.gear.deleteAskBody"), confirm: t("settings.delete"), danger: true }))) return;
    try {
      await api(`/gear/${g.id}`, { method: "DELETE" });
      setDraft(null);
      await refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  // Nothing kept on the device and the API failing: say so, with a retry,
  // rather than load forever.
  if (!gear.data) return gear.isError ? <ErrorState error={gear.error} onRetry={() => void gear.refetch()} /> : <Loading />;

  return (
    <div>
      <p className="text-muted">{t("settings.gear.intro")}</p>
      {active.length === 0 && retired.length === 0 ? (
        <Empty icon={<Sneaker size={26} />} title={t("settings.gear.empty")} body={t("settings.gear.emptyBody")} />
      ) : (
        <Section title={t("settings.gear.inUse")}>
          <ul className="card divide-y divide-line">
            {active.map((g) => (
              <GearRow key={g.id} g={g} du={du} onOpen={() => edit(g)} />
            ))}
          </ul>
        </Section>
      )}
      <button type="button" className="btn btn-secondary mt-4 w-full" onClick={() => edit()}>
        <Plus size={18} /> {t("settings.gear.add")}
      </button>
      {retired.length > 0 && (
        <Section title={t("settings.gear.retiredSection")}>
          <ul className="card divide-y divide-line">
            {retired.map((g) => (
              <GearRow key={g.id} g={g} du={du} onOpen={() => edit(g)} />
            ))}
          </ul>
        </Section>
      )}

      <GearSheet draft={draft} setDraft={setDraft} onSave={save} saving={saving} existing={draft?.id ? (gear.data ?? []).find((g) => g.id === draft.id) : undefined} onRetire={retire} onDelete={remove} du={du} />
      {confirmSheet}
    </div>
  );
}

function GearRow({ g, du, onOpen }: { g: Gear; du: "km" | "mi"; onOpen: () => void }) {
  const Icon = ICON[g.kind];
  const due = g.worn != null && g.worn >= 1;
  const near = g.worn != null && g.worn >= 0.85 && !due;
  return (
    <li>
      <button type="button" className="press flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/60" onClick={onOpen}>
        <Icon size={22} className={g.retired ? "text-dim" : "text-accent-text"} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{g.name}</span>
          <span className="block text-sm text-dim">
            {t("settings.gear.sessions", { count: g.sessions, n: String(g.sessions) })}
            {g.last_used ? t("settings.gear.lastUsed", { date: fmtMonthDay(g.last_used) }) : ""}
            {due && !g.retired && <span className="font-semibold text-flame-text">{t("settings.gear.due")}</span>}
            {near && !g.retired && <span className="text-flame-text">{t("settings.gear.nearlyDue")}</span>}
          </span>
          {g.worn != null && !g.retired && (
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <span className={`block h-full ${due || near ? "bg-flame" : "bg-accent"}`} style={{ width: `${Math.min(100, g.worn * 100)}%` }} />
            </span>
          )}
        </span>
        <span className="num shrink-0 text-right">
          <span className="block font-semibold">{distance(g.distance_m, du)}</span>
          {g.limit_km != null && <span className="block text-xs text-dim">{t("settings.gear.of", { distance: distance(g.limit_km * 1000, du) })}</span>}
        </span>
      </button>
    </li>
  );
}

function GearSheet({
  draft,
  setDraft,
  onSave,
  saving,
  existing,
  onRetire,
  onDelete,
  du,
}: {
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  onSave: () => void;
  saving: boolean;
  existing?: Gear;
  onRetire: (g: Gear, retired: boolean) => void;
  onDelete: (g: Gear) => void;
  du: "km" | "mi";
}) {
  const lib = useLibrary();
  return (
    <Sheet
      open={draft !== null}
      onClose={() => setDraft(null)}
      title={draft?.id ? t("settings.gear.edit") : t("settings.gear.add")}
      footer={
        draft && (
          <>
            {existing && (
              <button type="button" className="btn btn-danger btn-icon" aria-label={t("settings.gear.deleteLabel", { name: existing.name })} onClick={() => onDelete(existing)}>
                <Trash size={18} />
              </button>
            )}
            {existing && (
              <button type="button" className="btn btn-secondary" onClick={() => onRetire(existing, !existing.retired)}>
                {existing.retired ? t("settings.gear.unretire") : t("settings.gear.retire")}
              </button>
            )}
            <button type="button" className="btn btn-primary flex-1" disabled={saving || !draft.name.trim()} onClick={onSave}>
              {t("settings.save")}
            </button>
          </>
        )
      }
    >
      {draft && (
        <div className="space-y-4">
          <Segmented
            label={t("settings.gear.kind")}
            value={draft.kind}
            onChange={(kind) => setDraft({ ...draft, kind })}
            options={[
              { value: "shoes", label: t("settings.gear.shoes") },
              { value: "bike", label: t("settings.gear.bike") },
              { value: "other", label: t("settings.gear.other") },
            ]}
          />
          <Field label={t("settings.gear.name")} required maxLength={60} placeholder={t("settings.gear.namePlaceholder")} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("settings.gear.limit", { unit: du })} inputMode="decimal" value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: e.target.value })} hint={t("settings.gear.limitHint")} />
            <Field label={t("settings.gear.initial", { unit: du })} inputMode="decimal" value={draft.initial} onChange={(e) => setDraft({ ...draft, initial: e.target.value })} hint={t("settings.gear.initialHint")} />
          </div>
          <fieldset>
            <legend className="field-label">{t("settings.gear.defaultFor")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {(lib?.lib.disciplines ?? []).map((d) => {
                const on = draft.default_for.includes(d.id);
                return (
                  <button key={d.id} type="button" aria-pressed={on} className={`press chip ${on ? "chip-accent" : ""}`} onClick={() => setDraft({ ...draft, default_for: on ? draft.default_for.filter((x) => x !== d.id) : [...draft.default_for, d.id] })}>
                    {d.name}
                  </button>
                );
              })}
            </div>
            <p className="field-hint">{t("settings.gear.defaultForHint")}</p>
          </fieldset>
          <Field label={t("settings.gear.note")} maxLength={200} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
        </div>
      )}
    </Sheet>
  );
}
