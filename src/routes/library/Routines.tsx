import { useState } from "react";
import { useNavigate } from "react-router";
import { Barbell, Play, Plus } from "../../components/phosphor";
import { toast } from "../../components/toast";
import { Empty, PageHeader, Section } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { queryClient, useLibrary, useRoutines } from "../../lib/queries";
import type { Routine } from "../../lib/types";
import { t } from "../../lib/i18n";

export default function Routines() {
  const lib = useLibrary();
  const routines = useRoutines();
  const navigate = useNavigate();

  // One copy at a time: a second tap while the first was on its way made two routines.
  const [copying, setCopying] = useState(false);
  const fromTemplate = async (id: string) => {
    if (copying) return;
    setCopying(true);
    try {
      const r = await api<Routine>(`/routines/from-template/${id}`, { method: "POST" });
      await queryClient.invalidateQueries({ queryKey: ["routines"] });
      navigate(`/routines/${r.id}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setCopying(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t("library.routines.title")}
        back="/you"
        action={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate("/routines/new")}>
            <Plus size={16} /> {t("library.routines.new")}
          </button>
        }
      />
      {routines.data && routines.data.length === 0 ? (
        <Empty icon={<Barbell size={26} />} title={t("library.routines.empty.title")} body={t("library.routines.empty.body")} />
      ) : (
        <div className="space-y-3">
          {(routines.data ?? []).map((r) => (
            <div key={r.id} className="card flex items-center gap-3 p-4">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => navigate(`/routines/${r.id}`)}>
                <span className="block truncate font-semibold">{r.name}</span>
                <span className="block truncate text-sm text-dim">{r.items.map((i) => lib?.byId.get(i.exercise_id)?.name ?? t("library.exercise.fallback")).join(", ")}</span>
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(`/workouts/live?routine=${r.id}`)} aria-label={t("library.routines.startNamed", { name: r.name })}>
                <Play size={16} weight="fill" /> {t("library.routines.start")}
              </button>
            </div>
          ))}
        </div>
      )}

      <Section title={t("library.routines.templates")}>
        <p className="mb-3 text-sm text-dim">{t("library.routines.templatesIntro")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {lib?.lib.templates.map((tpl) => (
            <button key={tpl.id} type="button" disabled={copying} onClick={() => void fromTemplate(tpl.id)} className="press card p-4 text-left hover:border-line-lit">
              <span className="block font-semibold">{tpl.name}</span>
              <span className="mt-1 block text-sm text-muted">{tpl.summary}</span>
              <span className="mt-2 block text-xs text-dim">{t("library.routines.exerciseCount", { count: String(tpl.items.length) })}</span>
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}
