import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp } from "./phosphor";
import { Sheet } from "./Sheet";
import { toast } from "./toast";
import { t } from "../lib/i18n";
import { api, errorText } from "../lib/api";
import { moveItem, orderGroups } from "../lib/habits";
import { queryClient } from "../lib/queries";
import type { Habit } from "../lib/types";

/**
 * Put habits in the order they should appear, within each part of the day.
 * Up and down buttons rather than drag: they work with a keyboard, a screen
 * reader and a thumb alike, and focus follows the habit that moved.
 */
export function HabitOrder({ habits, open, onClose }: { habits: Habit[]; open: boolean; onClose: () => void }) {
  const [moved, setMoved] = useState<{ id: string; dir: "up" | "down" } | null>(null);
  const [groups, setGroups] = useState(() => orderGroups(habits));
  const [saving, setSaving] = useState(false);

  // Start from the server's order each time the sheet opens, and only then:
  // a background refetch must not undo moves made in the open sheet.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setGroups(orderGroups(habits));
      setMoved(null);
    }
  }

  // Keep focus on the button that was pressed, on the habit's new row. At an
  // end that button disables itself, so focus moves to the other one.
  useEffect(() => {
    if (!moved) return;
    const own = document.getElementById(`order-${moved.dir}-${moved.id}`) as HTMLButtonElement | null;
    const other = document.getElementById(`order-${moved.dir === "up" ? "down" : "up"}-${moved.id}`) as HTMLButtonElement | null;
    (own && !own.disabled ? own : other)?.focus();
  }, [moved, groups]);

  const move = (g: number, i: number, delta: number) => {
    const id = groups[g].habits[i].id;
    setGroups((all) => all.map((group, gi) => (gi === g ? { ...group, habits: moveItem(group.habits, i, delta) } : group)));
    setMoved({ id, dir: delta < 0 ? "up" : "down" });
  };

  const save = async () => {
    setSaving(true);
    try {
      await api("/habits/order", { method: "PUT", body: { ids: groups.flatMap((g) => g.habits.map((h) => h.id)) } });
      await queryClient.invalidateQueries({ queryKey: ["habits"] });
      toast.success(t("habits.order.saved"));
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("habits.order.title")}
      footer={
        <>
          <button type="button" className="btn btn-secondary flex-1" onClick={onClose}>
            {t("habits.order.cancel")}
          </button>
          <button type="button" className="btn btn-primary flex-1" onClick={() => void save()} disabled={saving}>
            {saving ? t("habits.order.saving") : t("habits.order.save")}
          </button>
        </>
      }
    >
      <p className="text-sm text-muted">{t("habits.order.intro")}</p>
      {groups.map((group, g) => (
        <section key={group.key} className="mt-4" aria-labelledby={`order-group-${group.key}`}>
          <h3 id={`order-group-${group.key}`} className="mb-2 text-sm font-semibold text-dim">
            {group.label}
          </h3>
          <ol className="card divide-y divide-line">
            {group.habits.map((h, i) => (
              <li key={h.id} className="flex items-center gap-3 py-2 pr-2 pl-4">
                <span aria-hidden>{h.emoji}</span>
                <span className="min-w-0 flex-1 truncate">{h.name}</span>
                <button
                  id={`order-up-${h.id}`}
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => move(g, i, -1)}
                  disabled={i === 0}
                  aria-label={t("habits.order.up", { name: h.name })}
                >
                  <ArrowUp size={18} />
                </button>
                <button
                  id={`order-down-${h.id}`}
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => move(g, i, 1)}
                  disabled={i === group.habits.length - 1}
                  aria-label={t("habits.order.down", { name: h.name })}
                >
                  <ArrowDown size={18} />
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </Sheet>
  );
}
