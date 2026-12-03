import { useState } from "react";
import { useNavigate } from "react-router";
import { api, errorText } from "../lib/api";
import { localToday } from "../lib/dates";
import { queryClient } from "../lib/queries";
import { useMe } from "../lib/session";
import type { PlanSession } from "../lib/types";
import { useLog } from "../shell/LogContext";
import { Barbell, Clock, Feather, Moon, Pause, Thermometer, ThermometerHot } from "./phosphor";
import { Sheet } from "./Sheet";
import { toast } from "./toast";
import { t } from "../lib/i18n";

type Choice = { id: string; icon: typeof Feather; title: string; body: string; run: () => void };

/**
 * "Not feeling 100%?" - adjust today instead of skipping it. Every option
 * still keeps the plan day and the week: a lighter version, a heat-adjusted
 * one, a short one, another routine, or rest. The advice is the
 * conservative, widely given kind; for anything more than a cold, rest.
 */
export function AdjustToday({ open, onClose, planned }: { open: boolean; onClose: () => void; planned: PlanSession | null }) {
  const me = useMe();
  const navigate = useNavigate();
  const { openLog } = useLog();
  const [unwell, setUnwell] = useState(false);
  const minutes = planned?.minutes ?? null;
  const strength = planned?.routine_id != null || planned?.discipline === "strength";

  // Every way out goes back to the main choices, so the next open starts there.
  const close = () => {
    setUnwell(false);
    onClose();
  };
  const go = (to: string) => {
    close();
    navigate(to);
  };
  const log = (tags: string[], share: number, notes: string) => {
    close();
    openLog({ discipline: planned?.discipline ?? "run", minutes: minutes ? Math.max(10, Math.round(minutes * share)) : undefined, tags, title: planned?.title ? t("today.adjust.adjustedTitle", { title: planned.title }).slice(0, 80) : undefined, notes });
  };
  const lighter = (tag: string, notes: string, share = 0.6) =>
    planned?.routine_id ? go(`/workouts/live?routine=${planned.routine_id}&easy=1&tag=${tag}`) : log([tag], share, notes);
  const rest = async () => {
    try {
      await api(`/me/rest-days/${localToday(me.profile.timezone)}`, { method: "PUT", body: { kind: unwell ? "sick" : "rest" } });
      await queryClient.invalidateQueries({ queryKey: ["rest-days"] });
      toast.success(t("today.adjust.restLogged"), { body: t("today.adjust.restLoggedBody") });
      close();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const choices: Choice[] = unwell
    ? [
        {
          id: "easy",
          icon: Feather,
          title: t("today.adjust.veryEasy"),
          body: t("today.adjust.veryEasyBody"),
          run: () => lighter("unwell", t("today.adjust.veryEasyNote"), 0.4),
        },
        { id: "rest", icon: Moon, title: t("today.adjust.restToday"), body: t("today.adjust.restTodayBody"), run: () => void rest() },
        { id: "pause", icon: Pause, title: t("today.adjust.pause"), body: t("today.adjust.pauseBody"), run: () => go("/settings/training#pause") },
      ]
    : [
        {
          id: "lighter",
          icon: Feather,
          title: t("today.adjust.lighter"),
          body: strength
            ? t("today.adjust.lighterStrength")
            : minutes
              ? t("today.adjust.lighterMinutes", { minutes: String(Math.round(minutes * 0.6)) })
              : t("today.adjust.lighterNoMinutes"),
          run: () => lighter("lighter", t("today.adjust.lighterNote")),
        },
        {
          id: "hot",
          icon: ThermometerHot,
          title: t("today.adjust.hot"),
          body: strength ? t("today.adjust.hotStrength") : t("today.adjust.hotBody"),
          run: () => lighter("hot", t("today.adjust.hotNote"), 0.85),
        },
        { id: "unwell", icon: Thermometer, title: t("today.adjust.unwell"), body: t("today.adjust.unwellBody"), run: () => setUnwell(true) },
        {
          id: "short",
          icon: Clock,
          title: t("today.adjust.short"),
          body: strength
            ? t("today.adjust.shortStrength")
            : minutes
              ? t("today.adjust.shortMinutes", { minutes: String(Math.max(10, Math.round(minutes / 2))) })
              : t("today.adjust.shortNoMinutes"),
          run: () => (planned?.routine_id ? go(`/workouts/live?routine=${planned.routine_id}&short=1&tag=short`) : log(["short"], 0.5, t("today.adjust.shortNote"))),
        },
        ...(strength ? [{ id: "other", icon: Barbell, title: t("today.adjust.other"), body: t("today.adjust.otherBody"), run: () => go("/routines") }] : []),
        { id: "rest", icon: Moon, title: t("today.adjust.restInstead"), body: t("today.adjust.restInsteadBody"), run: () => void rest() },
      ];

  return (
    <Sheet
      open={open}
      onClose={close}
      title={unwell ? t("today.adjust.unwell") : t("today.adjust.title")}
    >
      <ul className="-mx-2 flex flex-col">
        {choices.map((c) => (
          <li key={c.id}>
            <button type="button" className="press flex w-full items-start gap-3 rounded-md px-3 py-3 text-left hover:bg-surface-2" onClick={c.run}>
              <c.icon size={22} className="mt-0.5 shrink-0 text-accent-text" aria-hidden />
              <span>
                <span className="block font-semibold">{c.title}</span>
                <span className="block text-sm text-muted">{c.body}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-dim">{t("today.adjust.disclaimer")}</p>
    </Sheet>
  );
}
