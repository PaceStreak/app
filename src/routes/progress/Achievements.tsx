import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Lock, Medal } from "../../components/phosphor";
import { Empty, ErrorState, Loading, PageHeader, Segmented } from "../../components/ui";
import { api } from "../../lib/api";
import { fmtMonthDay } from "../../lib/dates";
import type { Achievement } from "../../lib/types";
import { compact } from "../../lib/units";
import { t, type MessageKey } from "../../lib/i18n";

const TIERS = ["bronze", "silver", "gold"] as const;
const TIER_LABEL: Record<(typeof TIERS)[number], MessageKey> = {
  bronze: "progress.achievements.tier.bronze",
  silver: "progress.achievements.tier.silver",
  gold: "progress.achievements.tier.gold",
};
const CATEGORY: Record<string, MessageKey> = {
  milestone: "progress.achievements.cat.milestone",
  consistency: "progress.achievements.cat.consistency",
  collection: "progress.achievements.cat.collection",
  volume: "progress.achievements.cat.volume",
  pr: "progress.achievements.cat.pr",
  social: "progress.achievements.cat.social",
  hidden: "progress.achievements.cat.hidden",
};

export default function Achievements() {
  const q = useQuery({ queryKey: ["achievements"], queryFn: () => { return api<{ achievements: Achievement[]; unlocked_count: number }>("/me/achievements"); } });
  const [filter, setFilter] = useState<"all" | "earned" | "next">("all");
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const list = q.data?.achievements ?? [];
  const shown = list.filter((a) => {
    const earned = Object.keys(a.unlocked).length > 0;
    if (filter === "earned") return earned;
    if (filter === "next") return !a.secret && a.progress?.next != null;
    return true;
  });
  const groups = Object.keys(CATEGORY).map((c) => [c, shown.filter((a) => a.category === c)] as const).filter(([, a]) => a.length);

  return (
    <div>
      <PageHeader title={t("progress.achievements.title")} back="/progress" subtitle={q.data ? t("progress.achievements.earnedCount", { count: q.data.unlocked_count }) : undefined} />
      <Segmented label={t("progress.achievements.show")} value={filter} onChange={setFilter} options={[{ value: "all", label: t("progress.achievements.filter.all") }, { value: "earned", label: t("progress.achievements.filter.earned") }, { value: "next", label: t("progress.achievements.filter.next") }]} />
      {!q.data ? (
        <div className="mt-6">
          <Loading rows={4} />
        </div>
      ) : groups.length === 0 ? (
        <Empty
          icon={<Medal size={26} />}
          title={filter === "earned" ? t("progress.achievements.emptyEarned.title") : t("progress.achievements.empty.title")}
          body={filter === "earned" ? t("progress.achievements.emptyEarned.body") : t("progress.achievements.empty.body")}
        />
      ) : (
        groups.map(([cat, items]) => (
          <section key={cat} className="mt-8">
            <h2 className="mb-3 font-semibold">{t(CATEGORY[cat])}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {items.map((a) => (
                <Badge key={a.id} a={a} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function Badge({ a }: { a: Achievement }) {
  const earnedTiers = TIERS.filter((tier) => a.unlocked[tier]);
  const earned = a.tiered ? earnedTiers.length > 0 : Boolean(a.unlocked.single);
  const top = earnedTiers[earnedTiers.length - 1];
  const date = a.tiered ? (top ? a.unlocked[top] : null) : a.unlocked.single;
  const pct = a.progress?.next ? Math.min(100, (a.progress.value / a.progress.next) * 100) : earned ? 100 : 0;
  const tierName = top && a.tier_names.length ? a.tier_names[TIERS.indexOf(top)] : null;
  const rarity = a.tiered ? (top ? a.rarity[top] : a.rarity.bronze) : a.rarity.single;
  return (
    <article className={`card p-4 ${earned ? "" : "opacity-90"}`}>
      <div className="flex items-start gap-3">
        <span className="badge-icon grid size-12 shrink-0 place-items-center rounded-md" data-tier={top ?? (earned ? "single" : "none")}>
          {a.secret ? <Lock size={22} /> : <Medal size={24} weight={earned ? "fill" : "regular"} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{tierName ?? a.title}</p>
          <p className="mt-0.5 text-sm text-muted">{a.description}</p>
        </div>
      </div>
      {a.tiered && !a.secret && (
        <div className="mt-3 flex gap-1.5" aria-label={t("progress.achievements.tiersEarned", { tiers: earnedTiers.map((tier) => t(TIER_LABEL[tier])).join(", ") || t("progress.achievements.tiersNone") })}>
          {TIERS.map((tier, i) => (
            <span key={tier} className={`chip h-6 px-2 text-xs ${a.unlocked[tier] ? "chip-accent" : ""}`}>
              {t(TIER_LABEL[tier])} · {compact(a.thresholds[i])}
            </span>
          ))}
        </div>
      )}
      {!a.secret && a.progress?.next != null && (
        <div className="mt-3">
          <div className="h-1.5 rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={a.progress.next} aria-valuenow={a.progress.value} aria-label={t("progress.achievements.progressLabel", { title: a.title })}>
            <div className="h-full rounded-full bg-[var(--chart)]" style={{ width: `${pct}%` }} />
          </div>
          <p className="num mt-1.5 text-xs text-dim">
            {t("progress.achievements.progress", { value: compact(a.progress.value), next: compact(a.progress.next), unit: a.unit })}
          </p>
        </div>
      )}
      <p className="mt-3 text-xs text-dim">
        {date ? t("progress.achievements.earnedOn", { date: fmtMonthDay(date) }) : ""}
        {rarity != null ? t("progress.achievements.rarity", { pct: String(rarity) }) : ""}
      </p>
    </article>
  );
}
