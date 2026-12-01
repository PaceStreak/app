import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Fire, Trophy } from "../../components/phosphor";
import { Standards } from "../../components/Standards";
import { Empty, ErrorState, Loading, PageHeader, Section } from "../../components/ui";
import { api } from "../../lib/api";
import { fmtMonthDay } from "../../lib/dates";
import { useStats } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { RecordRow } from "../../lib/types";
import { clock, distance, weight } from "../../lib/units";
import { t, type MessageKey } from "../../lib/i18n";

export function formatRecord(r: RecordRow, wu: "kg" | "lb", du: "km" | "mi") {
  if (r.kind === "e1rm") return weight(r.value, wu);
  if (r.kind === "reps") return t("progress.records.reps", { reps: String(r.value) });
  if (r.kind === "hold") return clock(r.value);
  if (r.kind === "distance") return distance(r.value, du);
  if (r.kind.startsWith("pace")) return `${clock(du === "km" ? r.value : r.value * 1.609344)} /${du}`;
  return String(r.value);
}

const GROUPS: [MessageKey, (r: RecordRow) => boolean][] = [
  ["progress.records.group.strength", (r) => r.kind === "e1rm"],
  ["progress.records.group.bodyweight", (r) => r.kind === "reps" || r.kind === "hold"],
  ["progress.records.group.endurance", (r) => r.kind === "distance" || r.kind.startsWith("pace")],
];

export default function Records() {
  const me = useMe();
  const q = useQuery({ queryKey: ["records"], queryFn: () => { return api<{ current: RecordRow[]; recent: RecordRow[] }>("/me/records"); } });
  const stats = useStats();
  const streak = stats.data?.pr_streak;
  const wu = me.profile.weight_unit;
  const du = me.profile.distance_unit;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <div>
      <PageHeader title={t("progress.records.title")} back="/progress" subtitle={t("progress.records.subtitle")} />
      {!q.data ? (
        <Loading />
      ) : q.data.current.length === 0 ? (
        <Empty icon={<Trophy size={26} />} title={t("progress.records.empty.title")} body={t("progress.records.empty.body")} />
      ) : (
        <>
          {streak && (streak.current > 0 || streak.longest > 0) && (
            <div className="card mt-4 flex items-center gap-3 p-4">
              <Fire size={24} weight="fill" className="shrink-0 text-flame" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {streak.current > 0 ? t("progress.records.streak.run", { count: streak.current }) : t("progress.records.streak.title")}
                </p>
                <p className="text-sm text-dim">
                  {streak.this_block_has_pr
                    ? t("progress.records.streak.hasOne", { best: String(streak.longest) })
                    : streak.current
                      ? t("progress.records.streak.keepsGoing", { date: fmtMonthDay(streak.block_ends), best: String(streak.longest) })
                      : t("progress.records.streak.startsOne", { date: fmtMonthDay(streak.block_ends), best: String(streak.longest) })}
                </p>
              </div>
            </div>
          )}
          {q.data.recent.length > 0 && (
            <Section title={t("progress.records.recent")}>
              <ul className="card divide-y divide-line">
                {q.data.recent.slice(0, 8).map((r) => (
                  <li key={`${r.key}${r.date}`} className="flex items-center gap-3 px-4 py-3">
                    <Trophy size={18} weight="fill" className={r.rewarded ? "text-accent-text" : "text-dim"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{r.label}</span>
                      <span className="block text-sm text-dim">
                        {fmtMonthDay(r.date)}
                        {r.flagged ? t("progress.records.flagged") : ""}
                      </span>
                    </span>
                    <span className="num text-right text-sm">
                      <span className="block font-semibold">{formatRecord(r, wu, du)}</span>
                      {r.gain_pct != null && <span className="text-accent-text">+{r.gain_pct.toFixed(1)}%</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {GROUPS.map(([titleKey, test]) => {
            const rows = q.data!.current.filter(test);
            if (!rows.length) return null;
            return (
              <Section key={titleKey} title={t(titleKey)}>
                <ul className="card divide-y divide-line">
                  {rows.map((r) => (
                    <li key={r.key}>
                      <Link to={`/records/history?key=${encodeURIComponent(r.key)}`} className="press flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2/60">
                        <span className="min-w-0">
                          <span className="block truncate">{r.label.replace(/ · estimated 1RM| · most reps| · longest hold/, "")}</span>
                          <span className="block text-sm text-dim">
                            {r.kind === "e1rm" ? t("progress.records.e1rmPrefix") : ""}
                            {fmtMonthDay(r.date)}
                          </span>
                        </span>
                        <span className="num shrink-0 font-semibold">{formatRecord(r, wu, du)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
            );
          })}
          <Section title={t("progress.records.standards")}>
            <Standards records={q.data.current} unit={wu} />
          </Section>
          <p className="mt-6 text-sm text-dim">{t("progress.records.footnote")}</p>
        </>
      )}
    </div>
  );
}
