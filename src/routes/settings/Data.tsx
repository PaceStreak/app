import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { DownloadSimple, Trash, UploadSimple, Warning } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Banner, Field, Section, Segmented, Switch } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { exportFilename } from "../../lib/download";
import { syncNow } from "../../lib/sync";
import { queryClient } from "../../lib/queries";
import { useSession } from "../../lib/session";
import { ActivityImport, CalendarFeed } from "./ActivityImport";
import { t } from "../../lib/i18n";

export function Data() {
  const { signOut } = useSession();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmSheet, ask] = useConfirm();
  // Arriving from the monthly backup reminder. A banner with a button rather
  // than an automatic download: browsers block downloads nobody tapped for.
  const [params, setParams] = useSearchParams();
  const fromReminder = params.get("backup") === "1";

  const download = async (format: "json" | "csv" | "ics") => {
    setBusy(format);
    try {
      const res = await api<Response>(`/me/export?format=${format}`, { raw: true });
      const blob = await res.blob();
      const name = exportFilename(res.headers.get("content-disposition"), blob.type, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (fromReminder) setParams({}, { replace: true });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (file: File) => {
    // Let the same file be picked again: an input that still holds it fires no change event.
    if (fileRef.current) fileRef.current.value = "";
    setBusy("import");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api<{ imported: number; skipped: number; queued?: boolean }>("/me/import", { method: "POST", form });
      if (res.queued) {
        // Large files import in the background; a notification carries the counts when it's done.
        toast.success(t("settings.data.importQueued"), { body: t("settings.data.importQueuedBody") });
        return;
      }
      await syncNow();
      void queryClient.invalidateQueries();
      toast.success(t("settings.data.imported", { count: res.imported, n: String(res.imported) }), { body: res.skipped ? t("settings.data.skipped", { n: String(res.skipped) }) : undefined });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const deleteAccount = async () => {
    if (!(await ask({ title: t("settings.data.deleteAsk"), body: t("settings.data.deleteAskBody"), confirm: t("settings.data.deleteButton"), danger: true }))) return;
    try {
      await api("/me/delete", { body: { password } });
      toast(t("settings.data.deleteScheduled"));
      await signOut();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <div>
      <p className="text-muted">{t("settings.data.intro")}</p>
      {fromReminder && (
        <Banner
          tone="accent"
          icon={<DownloadSimple size={18} />}
          action={
            <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => void download("json")}>
              {busy === "json" ? t("settings.data.preparing") : t("settings.data.download")}
            </button>
          }
        >
          {t("settings.data.reminder")}
        </Banner>
      )}
      <Section title={t("settings.data.export")}>
        <div className="card divide-y divide-line">
          {(
            [
              ["json", t("settings.data.json"), t("settings.data.jsonBody")],
              ["csv", t("settings.data.csv"), t("settings.data.csvBody")],
              ["ics", t("settings.data.ics"), t("settings.data.icsBody")],
            ] as const
          ).map(([f, title, body]) => (
            <button key={f} type="button" disabled={busy !== null} onClick={() => void download(f)} className="press flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-surface-2/60 disabled:opacity-60">
              <DownloadSimple size={20} className="text-dim" />
              <span className="flex-1">
                <span className="block font-medium">{title}</span>
                <span className="block text-sm text-dim">{body}</span>
              </span>
              {busy === f && <span className="text-sm text-dim">{t("settings.data.preparing")}</span>}
            </button>
          ))}
        </div>
      </Section>
      <BackupEmail />
      <Section title={t("settings.data.import")}>
        <button type="button" className="btn btn-secondary w-full" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
          <UploadSimple size={18} /> {busy === "import" ? t("settings.data.importing") : t("settings.data.importButton")}
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
        <p className="field-hint">{t("settings.data.importHint")}</p>
      </Section>
      <ActivityImport />
      <CalendarFeed />
      <Section title={t("settings.data.trash")}>
        <Link to="/trash" className="btn btn-secondary w-full">
          <Trash size={18} /> {t("settings.data.openTrash")}
        </Link>
        <p className="field-hint">{t("settings.data.trashHint")}</p>
      </Section>
      <Section title={t("settings.data.deleteSection")}>
        <button type="button" className="btn btn-danger w-full" onClick={() => setDeleting(true)}>
          <Warning size={18} /> {t("settings.data.deleteButton")}
        </button>
      </Section>
      <Sheet open={deleting} onClose={() => setDeleting(false)} title={t("settings.data.deleteSheet")}>
        <div className="space-y-4">
          <p className="text-muted">{t("settings.data.deleteBody")}</p>
          <Field label={t("common.password")} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="btn btn-danger w-full" disabled={!password} onClick={deleteAccount}>{t("settings.data.continue")}</button>
        </div>
      </Sheet>
      {confirmSheet}
    </div>
  );
}

interface BackupPrefs {
  backup_attachment: boolean;
  backup_frequency?: "monthly" | "weekly";
  categories: { id: string; push: boolean; email: boolean }[];
  /** Absent on an old cached payload: read as off. */
  email_available?: boolean;
}

/** The monthly backup by email, with the export attached. Off by default
 * and confirmed with a plain warning: it puts everything in an inbox. */
function BackupEmail() {
  const q = useQuery({ queryKey: ["notification-prefs"], queryFn: () => api<BackupPrefs>("/notifications/preferences") });
  const [confirmSheet, ask] = useConfirm();
  const on = !!q.data?.backup_attachment && !!q.data.categories.find((c) => c.id === "backup")?.email;

  const set = async (next: boolean) => {
    if (
      next &&
      !(await ask({
        title: weekly ? t("settings.backup.askWeekly") : t("settings.backup.askMonthly"),
        body: t("settings.backup.askBody"),
        confirm: t("settings.backup.askConfirm"),
      }))
    )
      return;
    try {
      await api("/notifications/preferences", {
        method: "PUT",
        body: { backup_attachment: next, channels: next ? { backup: { email: true, push: false } } : undefined },
      });
      await q.refetch();
      toast.success(next ? t("settings.backup.on") : t("settings.backup.off"));
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const weekly = q.data?.backup_frequency === "weekly";
  const setFrequency = async (frequency: "monthly" | "weekly") => {
    try {
      await api("/notifications/preferences", { method: "PUT", body: { backup_frequency: frequency } });
      await q.refetch();
      toast.success(frequency === "weekly" ? t("settings.backup.setWeekly") : t("settings.backup.setMonthly"));
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  // A backup by email needs a server that sends email.
  if (!q.data || q.data.email_available !== true) return null;
  return (
    <Section title={t("settings.backup.title")}>
      <div className="card">
        <Switch
          checked={on}
          onChange={(v) => void set(v)}
          label={weekly ? t("settings.backup.labelWeekly") : t("settings.backup.labelMonthly")}
          description={on ? (weekly ? t("settings.backup.onWeekly") : t("settings.backup.onMonthly")) : t("settings.backup.offBody")}
        />
      </div>
      {on && (
        <div className="mt-3 max-w-xs">
          <Segmented
            label={t("settings.backup.howOften")}
            value={weekly ? "weekly" : "monthly"}
            onChange={(v) => void setFrequency(v)}
            options={[
              { value: "monthly", label: t("settings.backup.monthly") },
              { value: "weekly", label: t("settings.backup.weekly") },
            ]}
          />
        </div>
      )}
      {confirmSheet}
    </Section>
  );
}
