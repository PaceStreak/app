import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, errorText } from "../lib/api";
import { prefs } from "../lib/prefs";
import { queryClient } from "../lib/queries";
import { sendOrQueue } from "../lib/requests";
import type { ReadinessEntry } from "../lib/types";
import { X } from "./phosphor";
import { toast } from "./toast";
import { t } from "../lib/i18n";

const QUESTIONS = [
  { key: "sleep", label: "today.readiness.sleep", low: "today.readiness.sleepLow", high: "today.readiness.sleepHigh" },
  { key: "energy", label: "today.readiness.energy", low: "today.readiness.energyLow", high: "today.readiness.energyHigh" },
  { key: "soreness", label: "today.readiness.soreness", low: "today.readiness.sorenessLow", high: "today.readiness.sorenessHigh" },
] as const;

/** 1 (low) to 5 (good), with soreness turned the right way round. */
function readinessScore(r: Pick<ReadinessEntry, "sleep" | "energy" | "soreness">): number {
  return Math.round(((r.sleep + r.energy + (6 - r.soreness)) / 3) * 10) / 10;
}

/**
 * A ten-second morning check-in. It only changes what Today suggests - a low
 * score offers an easier day - and never scores, ranks or gates anything.
 * Wearables aren't an option here, so it's three taps instead.
 */
export function ReadinessCard({ today, onAdjust }: { today: string; onAdjust: () => void }) {
  const q = useQuery({ queryKey: ["readiness"], queryFn: () => api<ReadinessEntry[]>("/readiness?days=14") });
  const [answers, setAnswers] = useState<Partial<Record<(typeof QUESTIONS)[number]["key"], number>>>({});
  const [, bump] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const dismissKey = `readiness:${today}`;
  const todays = q.data?.find((r) => r.date === today);
  if (!q.data || prefs.dismissed(dismissKey)) return null;

  if (todays) {
    const score = readinessScore(todays);
    const low = score <= 2.4;
    return (
      <section className="card flex items-start gap-3 p-4 text-sm" aria-label={t("today.readiness.feeling")}>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{low ? t("today.readiness.low") : score >= 4 ? t("today.readiness.good") : t("today.readiness.normal")}</p>
          <p className="text-muted">
            {low ? t("today.readiness.lowBody") : t("today.readiness.normalBody")}
          </p>
          {low && (
            <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={onAdjust}>
              {t("today.readiness.adjust")}
            </button>
          )}
        </div>
        <button type="button" aria-label={t("today.readiness.hide")} className="btn btn-ghost btn-icon btn-sm text-dim" onClick={() => { prefs.dismiss(dismissKey); bump((n) => n + 1); }}>
          <X size={16} />
        </button>
      </section>
    );
  }

  if (!open) {
    return (
      <section className="card flex items-center gap-3 p-3.5 pl-4" aria-label={t("today.readiness.checkIn")}>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t("today.readiness.prompt")}</p>
          <p className="text-sm text-dim">{t("today.readiness.promptBody")}</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>
          {t("today.readiness.start")}
        </button>
        <button type="button" aria-label={t("today.readiness.notToday")} className="btn btn-ghost btn-icon btn-sm text-dim" onClick={() => { prefs.dismiss(dismissKey); bump((n) => n + 1); }}>
          <X size={16} />
        </button>
      </section>
    );
  }

  const done = QUESTIONS.every((qq) => answers[qq.key] != null);
  const save = async () => {
    setBusy(true);
    try {
      const result = await sendOrQueue(`/readiness/${today}`, "PUT", answers);
      if (result === "queued") toast(t("today.readiness.queued"));
      queryClient.setQueryData<ReadinessEntry[]>(["readiness"], (old) => [...(old ?? []), { date: today, ...(answers as Omit<ReadinessEntry, "date">) }]);
    } catch (err) {
      // Refused (a 4xx, a 5xx, a lapsed session): not saved, and the card says so.
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-4" aria-label={t("today.readiness.checkIn")}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{t("today.readiness.prompt")}</p>
          <p className="text-sm text-dim">{t("today.readiness.promptBody")}</p>
        </div>
        <button type="button" aria-label={t("today.readiness.notToday")} className="btn btn-ghost btn-icon btn-sm text-dim" onClick={() => { prefs.dismiss(dismissKey); bump((n) => n + 1); }}>
          <X size={16} />
        </button>
      </div>
      <div className="space-y-3">
        {QUESTIONS.map((qq) => (
          <fieldset key={qq.key}>
            <legend className="mb-1 flex w-full justify-between text-sm">
              <span className="font-medium">{t(qq.label)}</span>
              <span className="text-xs text-dim">
                {t("today.readiness.range", { low: t(qq.low), high: t(qq.high) })}
              </span>
            </legend>
            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={answers[qq.key] === v}
                  aria-label={t("today.readiness.value", { label: t(qq.label), value: String(v) })}
                  className={`chip num h-9 justify-center ${answers[qq.key] === v ? "chip-accent" : ""}`}
                  onClick={() => setAnswers((a) => ({ ...a, [qq.key]: v }))}
                >
                  {v}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <button type="button" className="btn btn-secondary mt-4 w-full" disabled={!done || busy} onClick={() => void save()}>
        {t("today.readiness.save")}
      </button>
    </section>
  );
}
