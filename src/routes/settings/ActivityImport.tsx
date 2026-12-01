import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { CalendarBlank, Copy, FileArrowUp, Trash } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Section } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { queryClient, useLibrary } from "../../lib/queries";
import { useMe } from "../../lib/session";
import { syncNow } from "../../lib/sync";
import { waitForImport } from "../../lib/importJob";
import type { FileImportJob, FileImportResult } from "../../lib/types";
import { t } from "../../lib/i18n";
import { rich } from "../../lib/i18n-rich";

const LIFTING_APPS: Record<string, string> = { strong: "Strong", hevy: "Hevy", fitnotes: "FitNotes" };

/** GPX, FIT and CSV files from a watch or another app, and set-by-set
    exports from Strong, Hevy and FitNotes. Nothing here talks to a third
    party: people export a file from wherever it lives and upload it. */
export function ActivityImport() {
  const lib = useLibrary();
  const fileRef = useRef<HTMLInputElement>(null);
  const me = useMe();
  const [discipline, setDiscipline] = useState("");
  // Strong's export doesn't say which unit its weights are in.
  const [unit, setUnit] = useState<"kg" | "lb">(me?.profile.weight_unit === "lb" ? "lb" : "kg");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FileImportResult | null>(null);
  // Polling a queued import stops when this screen goes away; the inbox note
  // says when it finishes.
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => () => leaving.current?.abort(), []);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      if (discipline) form.append("discipline", discipline);
      form.append("unit", unit);
      let res = await api<FileImportResult>("/workouts/import", { method: "POST", form });
      if (res.queued && res.job_id) {
        toast.success(t("settings.activity.queued"));
        leaving.current?.abort();
        leaving.current = new AbortController();
        const job = await waitForImport(res.job_id, (id): Promise<FileImportJob> => api(`/workouts/import/${encodeURIComponent(id)}`), { signal: leaving.current.signal });
        if (!job) {
          if (!leaving.current.signal.aborted) toast.success(t("settings.activity.stillImporting"));
          return;
        }
        if (job.status === "failed" || !job.result) {
          toast.error(job.error ?? t("settings.activity.failed"));
          return;
        }
        res = job.result;
      }
      await syncNow();
      void queryClient.invalidateQueries();
      setResult(res);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <Section title={t("settings.activity.title")}>
      <label className="block">
        <span className="field-label">{t("settings.activity.countAs")}</span>
        <select className="input" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
          <option value="">{t("settings.activity.detect")}</option>
          {lib?.lib.disciplines.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 block">
        <span className="field-label">{t("settings.activity.strongUnit")}</span>
        <select className="input" value={unit} onChange={(e) => setUnit(e.target.value as "kg" | "lb")}>
          <option value="kg">{t("settings.activity.kilograms")}</option>
          <option value="lb">{t("settings.activity.pounds")}</option>
        </select>
      </label>
      <button type="button" className="btn btn-secondary mt-3 w-full" disabled={busy} onClick={() => fileRef.current?.click()}>
        <FileArrowUp size={18} /> {busy ? t("settings.data.importing") : t("settings.activity.choose")}
      </button>
      <input ref={fileRef} type="file" accept=".gpx,.fit,.csv,application/gpx+xml,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      <p className="field-hint">
        {rich("settings.activity.hint", { b: (text) => <strong>{text}</strong>, code: (text) => <code>{text}</code> })}
      </p>
      <Sheet open={result !== null} onClose={() => setResult(null)} title={t("settings.activity.finished")}>
        {result && (
          <div className="space-y-3">
            <p className="text-lg">
              {t("settings.activity.imported", { count: result.found, imported: String(result.imported), found: String(result.found) })}
            </p>
            {LIFTING_APPS[result.format] && (
              <p className="text-dim">
                {t("settings.activity.sets", { count: result.sets ?? 0, app: LIFTING_APPS[result.format], n: String(result.sets ?? 0) })}
              </p>
            )}
            {result.duplicates > 0 && <p className="text-dim">{t("settings.activity.duplicates", { n: String(result.duplicates) })}</p>}
            {(result.new_exercises?.length ?? 0) > 0 && (
              <div>
                <p className="text-sm">{t("settings.activity.newExercises")}</p>
                <p className="mt-1 text-sm text-dim">{result.new_exercises!.join(", ")}</p>
              </div>
            )}
            {result.problems.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-dim">
                {result.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {result.more_problems > 0 && <li>{t("settings.activity.more", { n: String(result.more_problems) })}</li>}
              </ul>
            )}
          </div>
        )}
      </Sheet>
    </Section>
  );
}

export function CalendarFeed() {
  const status = useQuery({ queryKey: ["calendar"], queryFn: (): Promise<{ enabled: boolean; created_at: string | null }> => api("/me/calendar") });
  const [url, setUrl] = useState<string | null>(null);
  const [confirmSheet, ask] = useConfirm();
  const enabled = status.data?.enabled ?? false;

  const create = async () => {
    if (enabled && !(await ask({ title: t("settings.calendar.newAsk"), body: t("settings.calendar.newAskBody"), confirm: t("settings.calendar.newConfirm") }))) return;
    try {
      const res = await api<{ url: string }>("/me/calendar", { method: "POST" });
      setUrl(res.url);
      void status.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const revoke = async () => {
    if (!(await ask({ title: t("settings.calendar.offAsk"), body: t("settings.calendar.offAskBody"), confirm: t("settings.calendar.offConfirm"), danger: true }))) return;
    try {
      await api("/me/calendar", { method: "DELETE" });
      setUrl(null);
      void status.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("settings.calendar.copied"));
    } catch {
      toast.error(t("settings.calendar.copyFailed"));
    }
  };

  return (
    <Section title={t("settings.calendar.title")}>
      <p className="mb-3 text-sm text-dim">
        {t("settings.calendar.body")}
      </p>
      {url ? (
        <div className="card p-4">
          <p className="field-label">{t("settings.calendar.shownOnce")}</p>
          <input className="input font-mono text-xs" readOnly value={url} onFocus={(e) => e.target.select()} aria-label={t("settings.calendar.link")} />
          <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => void copy()}>
            <Copy size={16} /> {t("settings.calendar.copy")}
          </button>
        </div>
      ) : enabled ? (
        <p className="text-sm">{t("settings.calendar.active")}</p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn btn-secondary flex-1" onClick={() => void create()}>
          <CalendarBlank size={18} /> {enabled ? t("settings.calendar.make") : t("settings.calendar.create")}
        </button>
        {enabled && (
          <button type="button" className="btn btn-danger btn-icon" aria-label={t("settings.calendar.turnOff")} onClick={() => void revoke()}>
            <Trash size={18} />
          </button>
        )}
      </div>
      {confirmSheet}
    </Section>
  );
}
