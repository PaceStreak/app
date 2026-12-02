import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { readWorkout } from "../../lib/queries";
import type { Workout } from "../../lib/types";
import { ErrorState } from "../../components/ui";
import LiveWorkout from "./LiveWorkout";
import { QuickEdit } from "./QuickEdit";
import { t } from "../../lib/i18n";

export default function EditWorkout() {
  const { id = "" } = useParams();
  const [workout, setWorkout] = useState<Workout | null | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(null);
    // A session deleted here but not yet synced is still on the device,
    // marked deleted: opened again (back, forward, another tab), its Save
    // brought it back without a word.
    readWorkout(id).then(
      (w) => alive && setWorkout(w && !w.deleted_at ? w : null),
      (err: unknown) => alive && setError(err),
    );
    return () => {
      alive = false;
    };
  }, [id, attempt]);
  if (error) return <ErrorState error={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (workout === undefined) return <div className="skeleton mt-6 h-48" />;
  if (workout === null) return <p className="pt-10 text-center text-muted">{t("log.edit.missing")}</p>;
  return workout.discipline === "strength" && workout.sets.length > 0 ? <LiveWorkout editId={id} /> : <QuickEdit workout={workout} />;
}
