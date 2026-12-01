import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { Pause as PauseIcon, Play } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Section, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { addDays, fmtMonthDay, localToday } from "../../lib/dates";
import { queryClient } from "../../lib/queries";
import { canDeletePause } from "../../lib/pauses";
import { useMe } from "../../lib/session";
import type { Pause, PauseReason, PauseState } from "../../lib/types";
import { t } from "../../lib/i18n";

const reasons = (): { value: PauseReason; label: string }[] => [
  { value: "injury", label: t("settings.pause.injury") },
  { value: "illness", label: t("settings.pause.illness") },
  { value: "travel", label: t("settings.pause.travel") },
  { value: "life", label: t("settings.pause.life") },
  { value: "other", label: t("settings.pause.other") },
];

// Mirrors api/src/modules/training (PauseIn and the pause rules). The API is the authority; these only keep
// the date pickers from offering days it would refuse.
const BACKDATE_DAYS = 14;
const LEAD_DAYS = 30;
const MAX_DAYS = 84;

async function refreshAll() {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["pauses"] }),
    queryClient.invalidateQueries({ queryKey: ["stats"] }),
    queryClient.invalidateQueries({ queryKey: ["chains"] }),
  ]);
}

function describe(p: Pause) {
  const from = fmtMonthDay(p.starts_on);
  if (p.upcoming) return p.ends_on ? t("settings.pause.plannedTo", { from, to: fmtMonthDay(p.ends_on) }) : t("settings.pause.planned", { from });
  if (p.active) return p.ends_on ? t("settings.pause.sinceUntil", { from, to: fmtMonthDay(p.ends_on) }) : t("settings.pause.sinceOpen", { from });
  return t("settings.pause.range", { from, to: fmtMonthDay(p.effective_end) });
}

export function PauseSection() {
  const me = useMe();
  const today = localToday(me.profile.timezone);
  const location = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const state = useQuery({ queryKey: ["pauses"], queryFn: (): Promise<PauseState> => api("/pauses") });
  const [open, setOpen] = useState(false);
  const [confirmSheet, ask] = useConfirm();

  useEffect(() => {
    if (location.hash === "#pause") ref.current?.scrollIntoView({ block: "start" });
  }, [location.hash]);

  const pauses = state.data?.pauses ?? [];
  const current = pauses.find((p) => p.active || p.upcoming);
  const past = pauses.filter((p) => !p.active && !p.upcoming).slice(-3).reverse();

  const end = async (p: Pause) => {
    const starting = p.upcoming;
    if (!(await ask({ title: starting ? t("settings.pause.cancelAsk") : t("settings.pause.endAsk"), body: starting ? t("settings.pause.notStarted") : t("settings.pause.endAskBody"), confirm: starting ? t("settings.pause.cancelConfirm") : t("settings.pause.back") }))) return;
    try {
      await api(`/pauses/${p.id}/end`, { method: "POST" });
      await refreshAll();
      toast.success(starting ? t("settings.pause.cancelled") : t("settings.pause.welcomeBack"), { body: starting ? undefined : t("settings.pause.welcomeBackBody") });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  // Undo outright: allowed before it starts or within a day of declaring it.
  // Unlike ending, it is as if the pause never existed.
  const remove = async (p: Pause) => {
    const ok = await ask({
      title: t("settings.pause.removeAsk"),
      body: p.upcoming
        ? t("settings.pause.notStarted")
        : t("settings.pause.removeAskBody"),
      confirm: t("settings.pause.removeConfirm"),
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/pauses/${p.id}`, { method: "DELETE" });
      await refreshAll();
      toast.success(t("settings.pause.removed"));
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <Section title={t("settings.pause.title")}>
      <div ref={ref} id="pause" className="scroll-mt-24">
        <p className="mb-3 text-sm text-dim">
          {t("settings.pause.intro")}
        </p>
        {current ? (
          <div className="card flex items-center gap-3 p-4">
            <PauseIcon size={22} className="shrink-0 text-dim" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{current.upcoming ? t("settings.pause.plannedTitle") : t("settings.pause.paused")}</p>
              <p className="text-sm text-dim">
                {reasons().find((r) => r.value === current.reason)?.label} · {describe(current)}
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void end(current)}>
              <Play size={16} /> {current.upcoming ? t("settings.cancel") : t("settings.pause.back")}
            </button>
          </div>
        ) : null}
        {current && !current.upcoming && canDeletePause(current) && (
          <button type="button" className="btn btn-ghost btn-sm mt-2 text-danger" onClick={() => void remove(current)}>
            {t("settings.pause.mistake")}
          </button>
        )}
        {current ? null : (
          <button type="button" className="btn btn-secondary w-full" onClick={() => setOpen(true)}>
            <PauseIcon size={18} /> {t("settings.pause.start")}
          </button>
        )}
        {state.data && (
          <p className="field-hint">
            {t("settings.pause.budget", { used: String(state.data.budget.days_used), allowed: String(state.data.budget.days_allowed) })}
          </p>
        )}
        {past.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-dim">
            {past.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  {reasons().find((r) => r.value === p.reason)?.label}: {describe(p)}
                </span>
                {canDeletePause(p) && (
                  <button type="button" className="btn btn-ghost btn-sm text-danger" onClick={() => void remove(p)} aria-label={t("settings.pause.removeLabel", { pause: describe(p) })}>
                    {t("settings.pause.remove")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <PauseSheet open={open} today={today} onClose={() => setOpen(false)} />
      {confirmSheet}
    </Section>
  );
}

function PauseSheet({ open, today, onClose }: { open: boolean; today: string; onClose: () => void }) {
  const [reason, setReason] = useState<PauseReason>("injury");
  const [start, setStart] = useState(today);
  const [openEnded, setOpenEnded] = useState(true);
  const [end, setEnd] = useState(addDays(today, 13));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      await api("/pauses", {
        body: { starts_on: start, ends_on: openEnded ? null : end, reason, note: note.trim() || null },
      });
      await refreshAll();
      toast.success(t("settings.pause.paused"), { body: t("settings.pause.pausedBody") });
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("settings.pause.sheetTitle")}
      footer={
        <button type="button" className="btn btn-primary flex-1" disabled={saving} onClick={() => void submit()}>
          {saving ? t("settings.pause.pausing") : t("settings.pause.title")}
        </button>
      }
    >
      <div className="space-y-5">
        <div>
          <p className="field-label">{t("settings.pause.why")}</p>
          <Segmented label={t("settings.pause.reason")} value={reason} onChange={setReason} options={reasons()} />
        </div>
        <label className="block">
          <span className="field-label">{t("settings.pause.from")}</span>
          <input className="input" type="date" value={start} min={addDays(today, -BACKDATE_DAYS)} max={addDays(today, LEAD_DAYS)} onChange={(e) => setStart(e.target.value)} />
        </label>
        <div>
          <p className="field-label">{t("settings.pause.until")}</p>
          <Segmented
            label={t("settings.pause.until")}
            value={openEnded ? "open" : "date"}
            onChange={(v) => setOpenEnded(v === "open")}
            options={[
              { value: "open", label: t("settings.pause.back") },
              { value: "date", label: t("settings.pause.aDate") },
            ]}
          />
          {!openEnded && (
            <input className="input mt-3" type="date" aria-label={t("settings.pause.lastDay")} value={end} min={start} max={addDays(start, MAX_DAYS - 1)} onChange={(e) => setEnd(e.target.value)} />
          )}
          <p className="field-hint">
            {openEnded ? t("settings.pause.openHint", { weeks: MAX_DAYS / 7 }) : t("settings.pause.dateHint")}
          </p>
        </div>
        <label className="block">
          <span className="field-label">{t("settings.pause.note")}</span>
          <input className="input" maxLength={280} value={note} placeholder={t("settings.pause.notePlaceholder")} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
    </Sheet>
  );
}
