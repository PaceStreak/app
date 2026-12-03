import { useQuery } from "@tanstack/react-query";
import { ArrowCounterClockwise, Trash as TrashIcon } from "../components/phosphor";
import { useConfirm } from "../components/Confirm";
import { toast } from "../components/toast";
import { Empty, ErrorState, Loading, PageHeader } from "../components/ui";
import { api, errorText } from "../lib/api";
import { fmtMonthDay } from "../lib/dates";
import { queryClient } from "../lib/queries";
import { pull } from "../lib/sync";
import { restore } from "../lib/undo";
import { t, type MessageKey } from "../lib/i18n";

interface TrashItem {
  id: string;
  kind: "habit" | "meal" | "food" | "recipe" | "journal" | "habit_routine" | "workout";
  item_id: string;
  label: string;
  deleted_at: string;
  purge_after: string;
}

const KIND: Record<TrashItem["kind"], { label: MessageKey; refresh: string[] }> = {
  habit: { label: "trash.kind.habit", refresh: ["habits", "habit", "stats"] },
  meal: { label: "trash.kind.meal", refresh: ["nutrition", "nutrition-history", "nutrition-recent"] },
  food: { label: "trash.kind.food", refresh: ["foods"] },
  recipe: { label: "trash.kind.recipe", refresh: ["recipes"] },
  journal: { label: "trash.kind.journal", refresh: ["journal"] },
  habit_routine: { label: "trash.kind.routine", refresh: ["habit-routines"] },
  workout: { label: "trash.kind.workout", refresh: ["stats", "progress", "workouts"] },
};

const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

/** Everything deleted in the last 30 days, restorable with its history. */
export default function Trash() {
  const q = useQuery({ queryKey: ["trash"], queryFn: () => api<TrashItem[]>("/trash") });
  const [confirmSheet, ask] = useConfirm();

  const forget = async (item: TrashItem) => {
    if (!(await ask({ title: t("trash.forget.title", { label: item.label }), body: t("trash.forget.body"), confirm: t("trash.forget.confirm"), danger: true }))) return;
    try {
      await api(`/trash/${item.id}`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: ["trash"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const bringBack = async (item: TrashItem) => {
    const ok = await restore(item.id, item.label, KIND[item.kind]?.refresh ?? []);
    // Sessions are read from this device's store, not a query: fetch the
    // restored one now rather than at the next background sync.
    if (ok && item.kind === "workout") await pull();
  };

  const empty = async () => {
    if (!(await ask({ title: t("trash.empty.title"), body: t("trash.empty.body", { n: String(q.data?.length ?? 0) }), confirm: t("trash.empty.confirm"), danger: true }))) return;
    try {
      await api("/trash", { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: ["trash"] });
      toast.success(t("trash.empty.done"));
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <div>
      <PageHeader
        title={t("trash.title")}
        back="/settings/data"
        subtitle={t("trash.subtitle")}
        action={
          q.data?.length ? (
            <button type="button" className="btn btn-ghost text-danger" onClick={() => void empty()}>
              {t("trash.empty.button")}
            </button>
          ) : null
        }
      />
      {!q.data ? (
        <Loading />
      ) : q.data.length === 0 ? (
        <Empty icon={<TrashIcon size={26} />} title={t("trash.none.title")} body={t("trash.none.body")} />
      ) : (
        <ul className="card mt-4 divide-y divide-line">
          {q.data.map((item) => (
            <li key={item.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{item.label}</p>
                <p className="text-sm text-dim">
                  {t("trash.itemLine", { kind: KIND[item.kind] ? t(KIND[item.kind].label) : item.kind, date: fmtMonthDay(item.deleted_at.slice(0, 10)), days: daysLeft(item.purge_after) })}
                </p>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={t("trash.forget.label", { label: item.label })} onClick={() => void forget(item)}>
                <TrashIcon size={18} />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void bringBack(item)}>
                <ArrowCounterClockwise size={16} /> {t("trash.restore")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {confirmSheet}
    </div>
  );
}
