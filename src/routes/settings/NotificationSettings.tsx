import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { BellSlash } from "../../components/phosphor";
import { toast } from "../../components/toast";
import { Banner, Section, Switch } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { currentPushSubscription, disablePush, enablePush, pushSupported } from "../../lib/pwa";
import { useMe } from "../../lib/session";
import { useMaskSetting, useProfilePatch } from "./useProfilePatch";
import { t } from "../../lib/i18n";

interface Prefs {
  categories: { id: string; label: string; locked: boolean; push: boolean; email: boolean }[];
  push_available: boolean;
  /** Absent on an old cached payload: read as off. */
  email_available?: boolean;
  habit_summary_hour: number | null;
}

const hours = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" });

export function NotificationSettings() {
  const me = useMe();
  const save = useProfilePatch();
  const [quietDays, toggleQuietDay] = useMaskSetting(me.profile.quiet_days ?? 0, (mask) => save({ quiet_days: mask || null }));
  const q = useQuery({ queryKey: ["notification-prefs"], queryFn: () => api<Prefs>("/notifications/preferences") });
  const [pushOn, setPushOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const permission = typeof Notification !== "undefined" ? Notification.permission : "denied";

  useEffect(() => {
    void currentPushSubscription().then((s) => setPushOn(Boolean(s)));
  }, []);

  // One PUT at a time: the server merges a change into the stored choices by reading the row and writing it back,
  // so two sent together can both read the old row and the later write drops the earlier switch.
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  const putPrefs = async (body: object) => {
    const sent = sending.current.then(() => api("/notifications/preferences", { method: "PUT", body }));
    sending.current = sent.catch(() => undefined);
    try {
      await sent;
      await q.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  // Only the switch that changed: a whole map built from the last fetch would undo another switch flipped before
  // that fetch came back.
  const toggle = (id: string, channel: "push" | "email", value: boolean) => putPrefs({ channels: { [id]: { [channel]: value } } });
  const setSummary = (hour: number | null) => putPrefs({ habit_summary_hour: hour });

  const togglePush = async () => {
    setBusy(true);
    try {
      if (pushOn) {
        await disablePush();
        setPushOn(false);
      } else if (me.push_public_key) {
        const result = await enablePush(me.push_public_key);
        if (result === "denied") toast.error(t("settings.notify.blockedToast"));
        setPushOn(result === "granted");
      }
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // No email column at all on a server without email; push and the inbox are unchanged.
  const mail = q.data?.email_available === true;
  const cols = mail ? "grid-cols-[1fr_56px_56px]" : "grid-cols-[1fr_56px]";

  return (
    <div>
      <Section title={t("settings.app.device")} className="mt-0">
        {!pushSupported() || !q.data?.push_available ? (
          <Banner icon={<BellSlash size={18} />}>
            {!pushSupported() ? t("settings.notify.unsupported") : mail ? t("settings.notify.noPushMail") : t("settings.notify.noPush")}
          </Banner>
        ) : (
          <div className="card flex items-center gap-3 p-4">
            <div className="flex-1">
              <p className="font-semibold">{t("settings.notify.push")}</p>
              <p className="text-sm text-dim">{permission === "denied" ? t("settings.notify.blocked") : pushOn ? t("settings.notify.onDevice") : t("settings.notify.offDevice")}</p>
            </div>
            {pushOn && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void api("/notifications/push/test", { method: "POST" }).then(() => toast(t("settings.notify.testSent")), (err) => toast.error(errorText(err)))}>
                {t("settings.notify.test")}
              </button>
            )}
            <button type="button" className={`btn btn-sm ${pushOn ? "btn-secondary" : "btn-primary"}`} disabled={busy || permission === "denied"} onClick={togglePush}>
              {pushOn ? t("settings.turnOff") : t("settings.turnOn")}
            </button>
          </div>
        )}
      </Section>

      <Section title={t("settings.notify.what")}>
        <div className="card overflow-hidden">
          <div className={`grid ${cols} items-center border-b border-line px-4 py-2 text-xs font-semibold text-dim`}>
            <span>{t("settings.notify.inbox")}</span>
            <span className="text-center">{t("settings.notify.pushColumn")}</span>
            {mail && <span className="text-center">{t("settings.notify.emailColumn")}</span>}
          </div>
          {(q.data?.categories ?? []).map((c) => (
            <div key={c.id} className={`grid ${cols} items-center border-b border-line px-4 py-3 last:border-0`}>
              <span>
                <span className="block font-medium">{c.label}</span>
                {c.locked && <span className="text-xs text-dim">{t("settings.notify.locked")}</span>}
              </span>
              <span className="flex justify-center">
                <button type="button" role="switch" aria-checked={c.push} aria-label={t("settings.notify.pushFor", { label: c.label })} disabled={c.locked} className="switch disabled:opacity-50" data-on={c.push} onClick={() => void toggle(c.id, "push", !c.push)} />
              </span>
              {mail && (
              <span className="flex justify-center">
                <button type="button" role="switch" aria-checked={c.email} aria-label={t("settings.notify.emailFor", { label: c.label })} disabled={c.locked} className="switch disabled:opacity-50" data-on={c.email} onClick={() => void toggle(c.id, "email", !c.email)} />
              </span>
              )}
            </div>
          ))}
        </div>
        <p className="field-hint">{t("settings.notify.noMarketing")}</p>
      </Section>

      <Section title={t("settings.notify.timing")}>
        <div className="card space-y-4 p-4">
          <div className="-mx-4 -mt-4 border-b border-line">
            <Switch
              checked={me.profile.reminder_mode === "smart"}
              onChange={(v) => void save({ reminder_mode: v ? "smart" : "fixed" })}
              label={t("settings.notify.smart")}
              description={
                me.profile.reminder_mode === "smart"
                  ? me.profile.learned_reminder_hour != null
                    ? t("settings.notify.smartLearned", { usual: hourLabel((me.profile.learned_reminder_hour + 1) % 24), at: hourLabel(me.profile.learned_reminder_hour) })
                    : t("settings.notify.smartLearning")
                  : t("settings.notify.smartOff")
              }
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="rem-h" className="font-medium">{me.profile.reminder_mode === "smart" ? t("settings.notify.fallbackTime") : t("settings.notify.reminderTime")}</label>
            <select id="rem-h" className="input h-10 min-h-0 w-32" value={me.profile.reminder_hour} onChange={(e) => void save({ reminder_hour: Number(e.target.value) })}>
              {hours.map((h) => (
                <option key={h} value={h}>{hourLabel(h)}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="font-medium">{t("settings.notify.quietHours")}</span>
            <span className="flex items-center gap-2">
              <select className="input h-10 min-h-0 w-28" value={me.profile.quiet_start} onChange={(e) => void save({ quiet_start: Number(e.target.value) })} aria-label={t("settings.notify.quietFrom")}>
                {hours.map((h) => (
                  <option key={h} value={h}>{hourLabel(h)}</option>
                ))}
              </select>
              <span className="text-dim">{t("settings.notify.to")}</span>
              <select className="input h-10 min-h-0 w-28" value={me.profile.quiet_end} onChange={(e) => void save({ quiet_end: Number(e.target.value) })} aria-label={t("settings.notify.quietUntil")}>
                {hours.map((h) => (
                  <option key={h} value={h}>{hourLabel(h)}</option>
                ))}
              </select>
            </span>
          </div>
          <div>
            <span className="font-medium">{t("settings.notify.quietDays")}</span>
            <div className="mt-2 grid grid-cols-7 gap-1.5" role="group" aria-label={t("settings.notify.quietDays")}>
              {[t("settings.day.mon"), t("settings.day.tue"), t("settings.day.wed"), t("settings.day.thu"), t("settings.day.fri"), t("settings.day.sat"), t("settings.day.sun")].map((day, i) => {
                const on = (quietDays & (1 << i)) !== 0;
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    aria-label={day}
                    className={`chip h-10 justify-center px-0 ${on ? "chip-accent" : ""}`}
                    onClick={() => toggleQuietDay(i)}
                  >
                    {day.slice(0, 1)}
                  </button>
                );
              })}
            </div>
            <p className="field-hint">{mail ? t("settings.notify.quietDaysHintMail") : t("settings.notify.quietDaysHint")}</p>
          </div>
          <div className="-mx-4 border-t border-line">
            <Switch
              checked={q.data?.habit_summary_hour != null}
              onChange={(v) => void setSummary(v ? 20 : null)}
              label={t("settings.notify.summary")}
              description={
                q.data?.habit_summary_hour != null
                  ? t("settings.notify.summaryOn")
                  : t("settings.notify.summaryOff")
              }
            />
          </div>
          {q.data?.habit_summary_hour != null && (
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="sum-h" className="font-medium">{t("settings.notify.summaryTime")}</label>
              <select id="sum-h" className="input h-10 min-h-0 w-32" value={q.data.habit_summary_hour} onChange={(e) => void setSummary(Number(e.target.value))}>
                {hours.map((h) => (
                  <option key={h} value={h}>{hourLabel(h)}</option>
                ))}
              </select>
            </div>
          )}
          <p className="text-sm text-dim">{t("settings.notify.footer")}</p>
        </div>
      </Section>
    </div>
  );
}
