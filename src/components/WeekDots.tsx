import { weekday, weekdayNames } from "../lib/dates";
import { t } from "../lib/i18n";

/** Seven days of the current week. Filled = trained, ring = today. */
export function WeekDots({
  dots,
  size = "md",
}: {
  dots: { date: string; trained: boolean; today: boolean; future: boolean }[];
  size?: "sm" | "md";
}) {
  const s = size === "sm" ? "size-2.5" : "size-7";
  return (
    <ol className={`flex ${size === "sm" ? "gap-1" : "gap-1.5"}`} aria-label={t("today.weekDots.label")}>
      {dots.map((d) => (
        <li key={d.date} className="flex flex-col items-center gap-1">
          <span
            className={`week-dot ${s} ${d.trained ? "is-trained" : ""} ${d.today ? "is-today" : ""} ${d.future ? "is-future" : ""}`}
            aria-label={t("today.weekDots.day", { day: weekdayNames("short")[weekday(d.date)], state: d.trained ? t("today.weekDots.trained") : d.future ? t("today.weekDots.future") : t("today.weekDots.rest") })}
          />
          {size === "md" && <span className={`text-[0.65rem] font-semibold ${d.today ? "text-ink" : "text-dim"}`}>{weekdayNames("short")[weekday(d.date)][0]}</span>}
        </li>
      ))}
    </ol>
  );
}
