import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { DisciplineIcon } from "../../components/icons";
import { BlockCard, RacePlanButton } from "../../components/RaceAndBlocks";
import { CalendarCheck, Plus, UploadSimple } from "../../components/phosphor";
import { toast } from "../../components/toast";
import { Empty, ErrorState, Loading, PageHeader, Section } from "../../components/ui";
import { ApiError, api, errorText } from "../../lib/api";
import { fmtMonthDay } from "../../lib/dates";
import { queryClient, useGyms, useLibrary } from "../../lib/queries";
import type { Plan, PlanSummary, PlanTemplate } from "../../lib/types";
import { planMatches, type PlanFilter } from "../../lib/training";
import { usePersistentState } from "../../lib/persist";
import { t } from "../../lib/i18n";

export default function Plans() {
  const navigate = useNavigate();
  const mine = useQuery({
    queryKey: ["plans"],
    queryFn: () => { return api<PlanSummary[]>("/plans"); },
  });
  const templates = useQuery({
    queryKey: ["plan-templates"],
    queryFn: () => { return api<PlanTemplate[]>("/plans/templates"); },
    staleTime: Infinity,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const gyms = useGyms();
  const lib = useLibrary();
  const gym = gyms.data?.find((g) => { return g.is_default; }) ?? gyms.data?.[0];
  const [filter, setFilter] = usePersistentState<PlanFilter>("plans.filter", "all", ["all", "strength", "endurance", "none", "gym"]);
  const shown = (templates.data ?? []).filter((tpl) => { return planMatches(tpl, filter, gym?.equipment ?? null); });
  const fileRef = useRef<HTMLInputElement>(null);

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    if (fileRef.current) fileRef.current.value = "";
    setBusy("import");
    try {
      if (file.size > 512_000) throw new Error(t("plans.import.tooLarge"));
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error(t("plans.import.notAPlan"));
      }
      const plan = await api<Plan>("/plans/import", { body: data });
      await queryClient.invalidateQueries({ queryKey: ["plans"] });
      toast.success(t("plans.import.done", { name: plan.name }));
      navigate(`/plans/${plan.id}`);
    } catch (err) {
      toast.error(err instanceof Error && !(err instanceof ApiError) ? err.message : errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const create = async (body: object, key: string) => {
    setBusy(key);
    try {
      const plan = await api<Plan>("/plans", { body });
      await queryClient.invalidateQueries({ queryKey: ["plans"] });
      navigate(`/plans/${plan.id}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (mine.isError) return <ErrorState error={mine.error} onRetry={() => void mine.refetch()} />;

  return (
    <div>
      <PageHeader title={t("plans.title")} back="/you" subtitle={t("plans.subtitle")} />
      {!mine.data ? (
        <Loading />
      ) : mine.data.length === 0 ? (
        <Empty icon={<CalendarCheck size={26} />} title={t("plans.empty.title")} body={t("plans.empty.body")} />
      ) : (
        <Section title={t("plans.yours")}>
          <ul className="card divide-y divide-line">
            {mine.data.map((p) => (
              <li key={p.id}>
                <Link to={`/plans/${p.id}`} className="press flex items-center gap-3 px-4 py-3 hover:bg-surface-2/60">
                  <CalendarCheck size={22} weight={p.active ? "fill" : "regular"} className={p.active ? "text-accent-text" : "text-dim"} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block text-sm text-dim">
                      {p.repeat ? (p.weeks_count === 1 ? t("plans.everyWeek") : t("plans.repeatsEveryWeeks", { weeks: String(p.weeks_count) })) : t("plans.weeks", { count: p.weeks_count })} · {t("plans.sessions", { count: p.sessions_count })}
                      {p.active && p.started_on ? t("plans.runningSince", { date: fmtMonthDay(p.started_on) }) : p.finished_at ? t("plans.finished") : ""}
                    </span>
                  </span>
                  {p.active && <span className="chip chip-accent h-6">{t("plans.active")}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <RacePlanButton />
      <BlockCard />

      <Section title={t("plans.templates.title")}>
        <div className="-mx-1 mb-3 flex flex-wrap gap-2" role="group" aria-label={t("plans.templates.filter")}>
          {(
            [
              ["all", t("plans.templates.all")],
              ["strength", t("plans.templates.strength")],
              ["endurance", t("plans.templates.endurance")],
              ["none", t("plans.templates.none")],
              ...(gym ? [["gym", t("plans.templates.fits", { gym: gym.name })]] : []),
            ] as [PlanFilter, string][]
          ).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filter === value} className={`chip h-8 ${filter === value ? "chip-accent" : ""}`} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
        {templates.data && shown.length === 0 && <p className="text-sm text-muted">{t("plans.templates.noMatch")}</p>}
        <ul className="space-y-2">
          {shown.map((tpl) => (
            <li key={tpl.id} className="card p-4">
              <div className="flex items-start gap-3">
                <span className="flex shrink-0 gap-1 text-accent-text" aria-hidden>
                  {tpl.disciplines.slice(0, 2).map((d) => (
                    <DisciplineIcon key={d} id={d} size={20} />
                  ))}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{tpl.name}</p>
                  <p className="mt-0.5 text-sm text-muted">{tpl.summary}</p>
                  <p className="mt-1 text-xs text-dim">
                    {t("plans.templates.shape", { weeks: String(tpl.weeks_count), perWeek: String(tpl.per_week) })}
                    {" · "}
                    {tpl.equipment?.length ? tpl.equipment.map((k) => lib?.lib.equipment[k] ?? k).join(", ") : t("plans.templates.noEquipment")}
                  </p>
                </div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm mt-3 w-full" disabled={busy !== null} onClick={() => void create({ template_id: tpl.id }, tpl.id)}>
                {busy === tpl.id ? t("plans.templates.adding") : t("plans.templates.use")}
              </button>
            </li>
          ))}
        </ul>
        <p className="field-hint">{t("plans.templates.hint")}</p>
      </Section>

      <button type="button" className="btn btn-primary mt-6 w-full" disabled={busy !== null} onClick={() => void create({ plan: { name: "My week", weeks: [[]], repeat: true } }, "week")}>
        <CalendarCheck size={18} /> {busy === "week" ? t("plans.create.busy") : t("plans.create.week")}
      </button>
      <p className="field-hint">{t("plans.create.weekHint")}</p>
      <button
        type="button"
        className="btn btn-secondary mt-4 w-full"
        disabled={busy !== null}
        onClick={() =>
          void create(
            {
              plan: {
                name: "My plan",
                weeks: [
                  [
                    {
                      day: 0,
                      discipline: "run",
                      title: "Easy run",
                      minutes: 30,
                    },
                  ],
                ],
              },
            },
            "custom",
          )
        }
      >
        <Plus size={18} /> {t("plans.create.custom")}
      </button>
      <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void importFile(e.target.files?.[0])} />
      <button type="button" className="btn btn-ghost mt-2 w-full" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
        <UploadSimple size={18} /> {busy === "import" ? t("plans.import.busy") : t("plans.import.button")}
      </button>
    </div>
  );
}
