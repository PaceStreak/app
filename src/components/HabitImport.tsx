import { useRef, useState } from "react";
import { DownloadSimple } from "./phosphor";
import { Sheet } from "./Sheet";
import { toast } from "./toast";
import { t } from "../lib/i18n";
import { api, errorText } from "../lib/api";
import { fmtMonthDay } from "../lib/dates";
import { queryClient } from "../lib/queries";
import type { HabitImportResult } from "../lib/types";

/**
 * Bring history from another habit app. A preview first: which habits, how
 * many days, which merge into one already here. Nothing is written until
 * the person confirms, and days already logged here are never overwritten.
 */
export function HabitImport() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<HabitImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  const send = (f: File, dryRun: boolean) => {
    const form = new FormData();
    form.append("file", f);
    form.append("dry_run", String(dryRun));
    return api<HabitImportResult>("/habits/import", { method: "POST", form });
  };

  const choose = async (f: File) => {
    setBusy(true);
    try {
      setPreview(await send(f, true));
      setFile(f);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const confirm = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const done = await send(file, false);
      for (const key of ["habits", "habit", "stats"]) void queryClient.invalidateQueries({ queryKey: [key] });
      const left = done.remaining_days ?? 0;
      toast.success(t("habits.import.done", { count: done.imported_days, n: String(done.imported_days) }), {
        body: left > 0 ? t("habits.import.moreLeft", { count: left, n: String(left) }) : undefined,
      });
      setPreview(null);
      setFile(null);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn btn-ghost mt-2 w-full text-dim" disabled={busy} onClick={() => fileRef.current?.click()}>
        <DownloadSimple size={18} /> {t("habits.import.button")}
      </button>
      <input ref={fileRef} type="file" accept=".csv,.zip,text/csv,application/zip" className="hidden" onChange={(e) => e.target.files?.[0] && void choose(e.target.files[0])} />
      {preview && (
        <Sheet open onClose={() => setPreview(null)} title={t("habits.import.title")}>
          <div className="space-y-4">
            <ul className="card divide-y divide-line">
              {preview.habits.map((h) => (
                <li key={h.name} className="px-4 py-3">
                  <p className="font-medium">{h.name}</p>
                  <p className="text-sm text-dim">
                    {t("habits.import.days", { count: h.days, n: String(h.days) })}
                    {h.first && h.last ? t("habits.import.range", { first: fmtMonthDay(h.first), last: fmtMonthDay(h.last) }) : ""} · {h.merge ? t("habits.import.merge") : t("habits.import.new")}
                  </p>
                </li>
              ))}
            </ul>
            {(preview.remaining_days ?? 0) > 0 && (
              <p className="text-sm text-muted">
                {t("habits.import.capped", { count: preview.remaining_days ?? 0, n: String(preview.remaining_days ?? 0) })}
              </p>
            )}
            {(preview.too_old_days ?? 0) > 0 && (
              <p className="text-sm text-muted">
                {t("habits.import.tooOld", { count: preview.too_old_days ?? 0, n: String(preview.too_old_days ?? 0) })}
              </p>
            )}
            <p className="text-sm text-muted">{t("habits.import.note")}</p>
            <button type="button" className="btn btn-primary w-full" disabled={busy} onClick={() => void confirm()}>
              {t("habits.import.confirm")}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Supported formats, said once where the button is. */
export const importHint = () => t("habits.import.hint");
