import { useState } from "react";
import { fmtMonthDay } from "../lib/dates";
import { drawGrid, drawWeek, shareCanvas } from "../lib/shareImage";
import type { HeatDay, Recap } from "../lib/types";
import { ShareNetwork } from "./phosphor";
import { toast } from "./toast";
import { t } from "../lib/i18n";

function useShare() {
  const [busy, setBusy] = useState(false);
  const run = async (make: () => HTMLCanvasElement, name: string, title: string) => {
    setBusy(true);
    try {
      const result = await shareCanvas(make(), name, title);
      if (result === "saved") toast.success(t("share.image.saved"), { body: t("share.image.savedBody") });
    } catch {
      toast.error(t("share.image.failed"));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/** A picture of one week, made on the phone. Days, target and streak only. */
export function ShareWeekButton({ recap }: { recap: Recap }) {
  const { busy, run } = useShare();
  if (recap.days === 0) return null;
  return (
    <button
      type="button"
      className="btn btn-ghost mt-3 w-full"
      disabled={busy}
      onClick={() =>
        void run(
          () =>
            drawWeek({
              weekStart: recap.week_start,
              trained: recap.trained_on,
              days: recap.days,
              target: recap.target,
              kept: recap.status === "kept",
              streak: recap.streak,
              label: t("share.week.label", { date: fmtMonthDay(recap.week_start) }),
            }),
          `pacestreak-week-${recap.week_start}`,
          t("share.week.title"),
        )
      }
    >
      <ShareNetwork size={18} /> {t("share.week.button")}
    </button>
  );
}

/** The last six months of the grid, as a picture. */
export function ShareGridButton({ days, today, weekStartsOn, activeDays, longest }: { days: HeatDay[]; today: string; weekStartsOn: number; activeDays: number; longest: number }) {
  const { busy, run } = useShare();
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      disabled={busy}
      onClick={() => void run(() => drawGrid({ days, today, weekStartsOn, activeDays, longest }), `pacestreak-grid-${today}`, t("share.grid.title"))}
    >
      <ShareNetwork size={16} /> {t("share.grid.button")}
    </button>
  );
}
