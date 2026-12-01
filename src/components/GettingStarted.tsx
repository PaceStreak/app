import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import { prefs } from "../lib/prefs";
import { currentPushSubscription, isStandalone } from "../lib/pwa";
import { useHabits } from "../lib/queries";
import { useMe } from "../lib/session";
import { TickBox } from "./Marker";
import { X } from "./phosphor";
import { t } from "../lib/i18n";

/**
 * The first-run checklist. Every tick is read from real state - a session in
 * the log, a push subscription, a passkey - never from "the person tapped
 * it", so it can't claim something is set up when it isn't. It disappears
 * once everything is done, or when dismissed.
 */
export function GettingStarted({ sessions, onLog, firstFortnight }: { sessions: number; onLog: () => void; firstFortnight?: { days: number; open: boolean } }) {
  const me = useMe();
  const [dismissed, setDismissed] = useState(prefs.dismissed("getting-started"));
  const [push, setPush] = useState(false);
  useEffect(() => {
    void currentPushSubscription().then((s) => setPush(Boolean(s)));
  }, []);
  const habits = useHabits();
  const passkeys = useQuery({ queryKey: ["passkeys"], queryFn: () => { return api<unknown[]>("/auth/passkeys"); }, enabled: !dismissed, staleTime: 300_000 });

  const steps = [
    { id: "plan", done: me.profile.training_days != null, label: t("ui.start.plan"), detail: t("ui.start.planDetail"), to: "/settings/training" },
    { id: "log", done: sessions > 0, label: t("ui.start.log"), detail: t("ui.start.logDetail"), action: onLog },
    // The first two weeks predict everything after them: three days in the
    // first fortnight is the habit starting. Shown only while it can still
    // be done, so it never turns into a failure to look at.
    ...(firstFortnight && (firstFortnight.open || firstFortnight.days >= 3)
      ? [
          {
            id: "habit",
            done: firstFortnight.days >= 3,
            label: t("ui.start.habit"),
            detail: t("ui.start.habitDetail", { done: Math.min(3, firstFortnight.days) }),
            action: onLog,
          },
        ]
      : []),
    { id: "add-habit", done: (habits.data?.length ?? 0) > 0, label: t("ui.start.addHabit"), detail: t("ui.start.addHabitDetail"), to: "/habits" },
    { id: "nudge", done: push || isStandalone(), label: t("ui.start.nudge"), detail: t("ui.start.nudgeDetail"), to: "/settings/notifications" },
    { id: "secure", done: me.user.totp_enabled || (passkeys.data?.length ?? 0) > 0, label: t("ui.start.secure"), detail: t("ui.start.secureDetail"), to: "/settings/security" },
  ];
  const done = steps.filter((s) => s.done).length;
  if (dismissed || done === steps.length) return null;

  return (
    <section className="card mb-4 p-4" aria-labelledby="getting-started">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="getting-started" className="font-semibold">{t("ui.start.title")}</h2>
          <p className="text-sm text-dim">
            {t("ui.start.progress", { done, total: steps.length })}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm"
          aria-label={t("ui.start.hide")}
          onClick={() => {
            prefs.dismiss("getting-started");
            setDismissed(true);
          }}
        >
          <X size={16} />
        </button>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-none bg-surface-3" aria-hidden>
        <span className="block h-full bg-accent" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ul className="mt-3 divide-y divide-line">
        {steps.map((s) => {
          const body = (
            <>
              <TickBox done={s.done} />
              <span className="min-w-0 flex-1">
                <span className={`block font-medium ${s.done ? "text-dim line-through" : ""}`}>{s.label}</span>
                {!s.done && <span className="block text-sm text-dim">{s.detail}</span>}
              </span>
              <span className="sr-only">{s.done ? t("ui.done") : t("ui.start.notDone")}</span>
            </>
          );
          const cls = "press flex w-full items-center gap-3 py-2.5 text-left";
          return (
            <li key={s.id}>
              {s.done ? (
                <div className={cls}>{body}</div>
              ) : s.action ? (
                <button type="button" className={cls} onClick={s.action}>
                  {body}
                </button>
              ) : (
                <Link to={s.to!} className={cls}>
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
