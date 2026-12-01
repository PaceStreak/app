import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CloudCheck, Fingerprint, PencilSimple, Trash } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Field, Section } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { ago } from "../../lib/dates";
import { addPasskey, passkeysSupported, wasCancelled, type Passkey } from "../../lib/passkeys";
import { t } from "../../lib/i18n";

type Dialog = { kind: "add"; password: string; name: string } | { kind: "rename"; key: Passkey; name: string } | { kind: "remove"; key: Passkey; password: string };

export function PasskeySection() {
  const keys = useQuery({ queryKey: ["passkeys"], queryFn: (): Promise<Passkey[]> => api("/auth/passkeys") });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = passkeysSupported();

  const run = async (fn: { (): Promise<unknown> }, success: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      setDialog(null);
      void keys.refetch();
    } catch (err) {
      if (!wasCancelled(err)) toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const list = keys.data ?? [];

  return (
    <Section title={t("settings.passkeys.title")}>
      <div className="card">
        {list.length > 0 && (
          <ul className="divide-y divide-line">
            {list.map((k) => (
              <li key={k.id} className="flex items-center gap-3 px-4 py-3">
                <Fingerprint size={22} className="shrink-0 text-accent-text" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{k.name}</span>
                  <span className="flex items-center gap-1 text-sm text-dim">
                    {k.backed_up && (
                      <>
                        <CloudCheck size={14} aria-hidden /> {t("settings.passkeys.synced")}{" "}
                      </>
                    )}
                    {k.last_used_at ? t("settings.passkeys.used", { ago: ago(k.last_used_at) }) : t("settings.passkeys.added", { ago: ago(k.created_at) })}
                  </span>
                </span>
                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("settings.passkeys.renameLabel", { name: k.name })} onClick={() => setDialog({ kind: "rename", key: k, name: k.name })}>
                  <PencilSimple size={16} />
                </button>
                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("settings.passkeys.removeLabel", { name: k.name })} onClick={() => setDialog({ kind: "remove", key: k, password: "" })}>
                  <Trash size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className={list.length ? "border-t border-line p-4" : "p-4"}>
          {list.length === 0 && (
            <p className="mb-3 text-sm text-muted">
              {t("settings.passkeys.intro")}
            </p>
          )}
          {supported ? (
            <button type="button" className="btn btn-secondary w-full" onClick={() => setDialog({ kind: "add", password: "", name: "" })}>
              <Fingerprint size={18} aria-hidden /> {t("settings.passkeys.add")}
            </button>
          ) : (
            <p className="text-sm text-dim">{t("settings.passkeys.unsupported")}</p>
          )}
        </div>
      </div>

      <Sheet open={dialog?.kind === "add"} onClose={() => setDialog(null)} title={t("settings.passkeys.add")}>
        {dialog?.kind === "add" && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => addPasskey(dialog.password, dialog.name.trim()), t("settings.passkeys.addedToast"));
            }}
          >
            <p className="text-muted">{t("settings.passkeys.addBody")}</p>
            <Field label={t("settings.passkeys.nameOptional")} value={dialog.name} maxLength={60} placeholder={t("settings.passkeys.namePlaceholder")} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} />
            <Field label={t("settings.yourPassword")} type="password" autoComplete="current-password" required value={dialog.password} onChange={(e) => setDialog({ ...dialog, password: e.target.value })} hint={t("settings.passkeys.passwordHint")} />
            <button className="btn btn-primary w-full" disabled={busy || !dialog.password}>
              {busy ? t("settings.passkeys.waiting") : t("settings.data.continue")}
            </button>
          </form>
        )}
      </Sheet>

      <Sheet open={dialog?.kind === "rename"} onClose={() => setDialog(null)} title={t("settings.passkeys.rename")}>
        {dialog?.kind === "rename" && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => api(`/auth/passkeys/${dialog.key.id}`, { method: "PATCH", body: { name: dialog.name.trim() } }), t("settings.passkeys.renamed"));
            }}
          >
            <Field label={t("settings.passkeys.name")} required maxLength={60} value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} />
            <button className="btn btn-primary w-full" disabled={busy || !dialog.name.trim()}>
              {t("settings.save")}
            </button>
          </form>
        )}
      </Sheet>

      <Sheet open={dialog?.kind === "remove"} onClose={() => setDialog(null)} title={t("settings.passkeys.removeAsk")}>
        {dialog?.kind === "remove" && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => api(`/auth/passkeys/${dialog.key.id}/remove`, { body: { password: dialog.password } }), t("settings.passkeys.removed"));
            }}
          >
            <p className="text-muted">
              {t("settings.passkeys.removeBody", { name: dialog.key.name })}
            </p>
            <Field label={t("settings.yourPassword")} type="password" autoComplete="current-password" required value={dialog.password} onChange={(e) => setDialog({ ...dialog, password: e.target.value })} />
            <button className="btn btn-danger w-full" disabled={busy || !dialog.password}>
              {t("settings.passkeys.remove")}
            </button>
          </form>
        )}
      </Sheet>
    </Section>
  );
}
