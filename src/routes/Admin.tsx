import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate } from "react-router";
import { CheckCircle, MagnifyingGlass, WarningCircle } from "../components/phosphor";
import { Sheet } from "../components/Sheet";
import { toast } from "../components/toast";
import { Empty, ErrorState, Loading, PageHeader, Segmented, Switch } from "../components/ui";
import { api, errorText } from "../lib/api";
import { useEmailEnabled } from "../lib/capabilities";
import { ago } from "../lib/dates";
import { useMe } from "../lib/session";
import { t } from "../lib/i18n";
import { rich } from "../lib/i18n-rich";

type Tab = "reports" | "users" | "audit" | "metrics" | "ops";

interface ReportRow {
  id: string;
  target_type: string;
  target_id: string;
  reason: string;
  detail: string | null;
  snapshot: Record<string, unknown> | null;
  status: string;
  created_at: string;
  reporter: { handle: string | null } | null;
  reported: { handle: string | null; suspended: boolean } | null;
  prior_actioned: number;
}

export default function Admin() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("reports");
  if (me.user.role === "user") return <Navigate to="/" replace />;
  return (
    <div>
      <PageHeader title={t("admin.title")} subtitle={t("admin.subtitle")} />
      <Segmented
        label={t("admin.section")}
        value={tab}
        onChange={setTab}
        options={[
          { value: "reports", label: t("admin.tab.reports") },
          { value: "users", label: t("admin.tab.users") },
          { value: "audit", label: t("admin.tab.audit") },
          { value: "metrics", label: t("admin.tab.metrics") },
          ...(me.user.role === "admin" ? [{ value: "ops" as const, label: t("admin.tab.ops") }] : []),
        ]}
      />
      <div className="mt-5">
        {tab === "reports" && <Reports />}
        {tab === "users" && <Users admin={me.user.role === "admin"} />}
        {tab === "audit" && <Audit />}
        {tab === "metrics" && <Metrics />}
        {tab === "ops" && <Ops />}
      </div>
    </div>
  );
}

function Reports() {
  const [status, setStatus] = useState("open");
  const q = useQuery({ queryKey: ["admin-reports", status], queryFn: () => api<ReportRow[]>(`/admin/reports?status=${status}`) });
  const resolve = async (id: string, action: string) => {
    try {
      const res = await api<{ grouped: number }>(`/admin/reports/${id}/resolve`, { body: { action } });
      toast.success(t("admin.reports.resolved"), { body: res.grouped ? t("admin.reports.grouped", { n: String(res.grouped) }) : undefined });
      void q.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  return (
    <>
      <Segmented label={t("admin.reports.status")} value={status} onChange={setStatus} options={[{ value: "open", label: t("admin.reports.open") }, { value: "actioned", label: t("admin.reports.actioned") }, { value: "dismissed", label: t("admin.reports.dismissed") }]} />
      <div className="mt-4 space-y-3">
        {q.isError ? (
          <ErrorState error={q.error} />
        ) : !q.data ? (
          <Loading />
        ) : q.data.length === 0 ? (
          <Empty title={t("admin.reports.empty")} />
        ) : (
          q.data.map((r) => (
            <article key={r.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="chip chip-flame">{r.reason.replace("_", " ")}</span>
                <span className="chip">{r.target_type}</span>
                <span className="text-dim">{t("admin.reports.by", { ago: ago(r.created_at), handle: r.reporter?.handle ?? "?" })}</span>
              </div>
              <p className="mt-2 text-sm">
                {rich("admin.reports.about", { b: (text) => <b>{text}</b> }, { handle: r.reported?.handle ?? t("admin.reports.deleted") })}
                {r.prior_actioned ? <span className="text-flame-text">{t("admin.reports.prior", { n: String(r.prior_actioned) })}</span> : null}
                {r.reported?.suspended ? t("admin.suspended") : ""}
              </p>
              {r.snapshot && <pre className="mt-2 max-h-40 overflow-auto rounded-md bg-surface-2 p-3 text-xs whitespace-pre-wrap">{JSON.stringify(r.snapshot, null, 1)}</pre>}
              {r.detail && <p className="mt-2 text-sm text-muted">{t("admin.reports.detail", { detail: r.detail })}</p>}
              {r.status === "open" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void resolve(r.id, "dismiss")}>{t("admin.reports.dismiss")}</button>
                  {r.target_type !== "user" && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void resolve(r.id, "hide_content")}>{t("admin.reports.hide")}</button>}
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => void resolve(r.id, r.target_type === "user" ? "suspend_user" : "hide_and_suspend")}>
                    {r.target_type === "user" ? t("admin.suspend") : t("admin.reports.hideAndSuspend")}
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </>
  );
}

interface UserRow {
  id: string;
  email: string;
  handle: string | null;
  role: string;
  is_active: boolean;
  is_verified: boolean;
  created_at: string;
  social_suspended: boolean;
  official: boolean;
  reports: number;
}

function Users({ admin }: { admin: boolean }) {
  // "Unverified" means nothing on a server that sends no email.
  const mail = useEmailEnabled();
  const [q, setQ] = useState("");
  const users = useQuery({ queryKey: ["admin-users", q], queryFn: () => api<UserRow[]>(`/admin/users?q=${encodeURIComponent(q)}`) });
  const patch = async (id: string, body: Record<string, unknown>) => {
    try {
      await api(`/admin/users/${id}`, { method: "PATCH", body });
      void users.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const [officialFor, setOfficialFor] = useState<UserRow | null>(null);
  const [mergeFrom, setMergeFrom] = useState<UserRow | null>(null);
  const meId = useMe().user.id;
  return (
    <>
      <div className="relative">
        <MagnifyingGlass size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-dim" />
        <input className="input pl-11" placeholder={t("admin.users.search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("admin.users.searchLabel")} />
      </div>
      <ul className="card mt-4 divide-y divide-line">
        {(users.data ?? []).map((u) => (
          <li key={u.id} className="px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">@{u.handle ?? t("admin.users.noHandle")} <span className="text-sm text-dim">{u.email}</span></span>
                <span className="block text-sm text-dim">
                  {u.role}{mail ? (u.is_verified ? t("admin.users.verified") : t("admin.users.unverified")) : ""}{t("admin.users.reports", { n: String(u.reports) })}{u.official ? t("admin.users.official") : ""}{u.social_suspended ? t("admin.suspended") : ""}{!u.is_active ? t("admin.users.deactivated") : ""}
                </span>
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void patch(u.id, { social_suspended: !u.social_suspended })}>
                {u.social_suspended ? t("admin.users.lift") : t("admin.suspend")}
              </button>
              {admin && (
                <>
                  <select className="input h-9 min-h-0 w-auto rounded-full py-0 text-sm" value={u.role} onChange={(e) => void patch(u.id, { role: e.target.value })} aria-label={t("admin.users.role")}>
                    <option value="user">{t("admin.role.user")}</option>
                    <option value="moderator">{t("admin.role.moderator")}</option>
                    <option value="admin">{t("admin.role.admin")}</option>
                  </select>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOfficialFor(u)}>
                    {u.official ? t("admin.users.removeOfficial") : t("admin.official.make")}
                  </button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => void patch(u.id, { is_active: !u.is_active })}>
                    {u.is_active ? t("admin.users.deactivate") : t("admin.users.reactivate")}
                  </button>
                  {u.id !== meId && (
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => setMergeFrom(u)}>
                      {t("admin.users.mergeInto")}
                    </button>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      <OfficialSheet user={officialFor} onClose={() => setOfficialFor(null)} onDone={() => void users.refetch()} />
      <MergeSheet source={mergeFrom} onClose={() => setMergeFrom(null)} onDone={() => void users.refetch()} />
    </>
  );
}

function Audit() {
  const q = useQuery({ queryKey: ["admin-audit"], queryFn: () => api<{ id: string; action: string; target_type: string; target_id: string; actor: string | null; created_at: string; detail: unknown }[]>("/admin/audit") });
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <ul className="card divide-y divide-line">
      {(q.data ?? []).map((a) => (
        <li key={a.id} className="px-4 py-3 text-sm">
          <span className="font-medium">{a.action}</span> <span className="text-dim">{t("admin.audit.on", { type: a.target_type, id: a.target_id?.slice(0, 8) ?? "" })}</span>
          <span className="block text-dim">{t("admin.audit.by", { handle: a.actor ?? "?", ago: ago(a.created_at) })}</span>
        </li>
      ))}
      {q.data?.length === 0 && <li className="px-4 py-6 text-center text-muted">{t("admin.audit.empty")}</li>}
    </ul>
  );
}

interface WorkerState {
  status: "ok" | "stale" | "never_ran";
  last_tick_at: string | null;
  age_seconds?: number;
  duration_ms?: number;
  failing_ticks?: number;
  jobs?: Record<string, { result?: number; error?: string }>;
}

function Metrics() {
  const q = useQuery({
    queryKey: ["admin-metrics"],
    queryFn: () => api<Record<string, number> & { worker: WorkerState }>("/admin/metrics"),
    refetchInterval: 60_000,
  });
  // Failing is when the worker panel matters most (a D1 incident): say so rather than spin.
  if (!q.data) return q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Loading />;
  const tiles = ["users", "onboarded", "active_1d", "active_7d", "active_30d", "sessions_7d", "open_reports", "suspended"];
  return (
    <div className="space-y-4">
      <WorkerPanel worker={q.data.worker} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map((k) => (
          <div key={k} className="card p-4">
            <p className="text-sm text-dim">{k.replace(/_/g, " ")}</p>
            <p className="num mt-1 text-2xl font-semibold">{q.data[k]}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Whether reminders, digests, challenge results and account purges are
    actually running. Status is always a word plus an icon, never colour alone. */
function WorkerPanel({ worker }: { worker: WorkerState }) {
  const healthy = worker.status === "ok" && !worker.failing_ticks;
  const headline =
    worker.status === "never_ran"
      ? t("admin.worker.neverRan")
      : worker.status === "stale"
        ? t("admin.worker.stale", { n: String(Math.round((worker.age_seconds ?? 0) / 60)) })
        : worker.failing_ticks
          ? t("admin.worker.failing", { count: worker.failing_ticks, n: String(worker.failing_ticks) })
          : t("admin.worker.ok");
  return (
    <section className="card p-4" aria-labelledby="worker-heading">
      <div className="flex items-center gap-3">
        {healthy ? <CheckCircle size={22} weight="fill" className="text-accent-text" aria-hidden /> : <WarningCircle size={22} weight="fill" className="text-danger" aria-hidden />}
        <div className="min-w-0 flex-1">
          <h2 id="worker-heading" className="font-semibold">
            {t("admin.worker.heading", { headline })}
          </h2>
          {worker.last_tick_at && (
            <p className="text-sm text-dim">
              {worker.duration_ms != null ? t("admin.worker.lastTickTook", { ago: ago(worker.last_tick_at), ms: String(worker.duration_ms) }) : t("admin.worker.lastTick", { ago: ago(worker.last_tick_at) })}
            </p>
          )}
        </div>
      </div>
      {worker.jobs && (
        <table className="mt-3 w-full text-sm">
          <caption className="sr-only">{t("admin.worker.caption")}</caption>
          <thead>
            <tr className="text-left text-dim">
              <th scope="col" className="py-1 font-medium">{t("admin.worker.job")}</th>
              <th scope="col" className="py-1 text-right font-medium">{t("admin.worker.result")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {Object.entries(worker.jobs).map(([name, r]) => (
              <tr key={name}>
                <th scope="row" className="py-1.5 text-left font-normal">{name}</th>
                <td className={`num py-1.5 text-right ${r.error ? "font-semibold text-danger" : ""}`}>{r.error ? t("admin.worker.failed", { error: r.error }) : r.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Grant or revoke official status. Granting may take a reserved handle such
    as "pacestreak" - the only place that is allowed. Revoking from a reserved
    handle needs an ordinary one to move to. The API enforces both and writes
    the audit log; this just asks the right question. */
function OfficialSheet({ user, onClose, onDone }: { user: UserRow | null; onClose: () => void; onDone: () => void }) {
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  if ((user?.id ?? null) !== lastId) {
    setLastId(user?.id ?? null);
    setHandle(user && !user.official ? (user.handle ?? "") : "");
  }
  const granting = user ? !user.official : true;
  const submit = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await api(`/admin/users/${user.id}/official`, { body: { official: granting, handle: handle.trim() || null } });
      toast.success(granting ? t("admin.official.marked") : t("admin.official.removed"));
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={user !== null}
      onClose={onClose}
      title={granting ? t("admin.official.make") : t("admin.official.removeTitle")}
      footer={
        <button type="button" className="btn btn-primary flex-1" disabled={busy} onClick={() => void submit()}>
          {busy ? t("admin.official.saving") : granting ? t("admin.official.make") : t("admin.official.remove")}
        </button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-dim">
          {granting
            ? t("admin.official.grantBody")
            : t("admin.official.revokeBody")}
        </p>
        <label className="block">
          <span className="field-label">{granting ? t("admin.official.handle") : t("admin.official.newHandle")}</span>
          <input className="input" value={handle} autoCapitalize="none" spellCheck={false} maxLength={30} placeholder={user?.handle ?? ""} onChange={(e) => setHandle(e.target.value)} />
        </label>
      </div>
    </Sheet>
  );
}

/**
 * POST /admin/users/:id/merge (api/src/modules/admin/service.ts and
 * merge.ts): moves everything the source owns into the destination, then
 * deletes the source. Destructive and permanent, so the sheet spells out
 * what happens and the API wants the source's email typed back.
 */
function MergeSheet({ source, onClose, onDone }: { source: UserRow | null; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState("");
  const [into, setInto] = useState<UserRow | null>(null);
  const [keepSourceProfile, setKeepSourceProfile] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  if ((source?.id ?? null) !== lastId) {
    setLastId(source?.id ?? null);
    setQ("");
    setInto(null);
    setKeepSourceProfile(false);
    setTyped("");
  }
  const found = useQuery({
    queryKey: ["admin-users", q],
    queryFn: () => api<UserRow[]>(`/admin/users?q=${encodeURIComponent(q)}`),
    enabled: source !== null && into === null && q.trim().length >= 2,
  });
  const matches = typed.trim().toLowerCase() === (source?.email ?? "").toLowerCase();
  const submit = async () => {
    if (!source || !into) return;
    setBusy(true);
    try {
      await api(`/admin/users/${source.id}/merge`, { body: { into: into.id, confirm_email: typed.trim(), keep_source_profile: keepSourceProfile } });
      toast.success(t("admin.merge.started"), { body: t("admin.merge.startedBody") });
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const label = (u: UserRow) => `${u.email}${u.handle ? ` (@${u.handle})` : ""}`;
  return (
    <Sheet
      open={source !== null}
      onClose={onClose}
      title={t("admin.merge.title")}
      footer={
        <button type="button" className="btn btn-danger flex-1" disabled={busy || !into || !matches} onClick={() => void submit()}>
          {busy ? t("admin.merge.starting") : t("admin.merge.submit")}
        </button>
      }
    >
      {source && (
        <div className="space-y-4">
          <p className="text-sm">
            {into
              ? rich("admin.merge.summaryInto", { b: (text) => <strong>{text}</strong> }, { source: label(source), into: label(into) })
              : rich("admin.merge.summary", { b: (text) => <strong>{text}</strong> }, { source: label(source) })}
          </p>
          {into ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInto(null)}>
              {t("admin.merge.different")}
            </button>
          ) : (
            <div>
              <label className="field-label" htmlFor="merge-into">
                {t("admin.merge.into")}
              </label>
              <input id="merge-into" className="input" placeholder={t("admin.users.search")} value={q} autoCapitalize="none" spellCheck={false} onChange={(e) => setQ(e.target.value)} />
              <ul className="card mt-2 divide-y divide-line">
                {(found.data ?? [])
                  .filter((u) => u.id !== source.id)
                  .map((u) => (
                    <li key={u.id}>
                      <button type="button" className="press w-full px-4 py-2.5 text-left text-sm" onClick={() => setInto(u)}>
                        {label(u)}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>{t("admin.merge.point1")}</li>
            <li>{t("admin.merge.point2")}</li>
            <li>{t("admin.merge.point3")}</li>
            <li>{t("admin.merge.point4")}</li>
          </ul>
          <div className="card">
            <Switch
              checked={keepSourceProfile}
              onChange={setKeepSourceProfile}
              label={t("admin.merge.keep")}
              description={keepSourceProfile ? t("admin.merge.keepOn") : t("admin.merge.keepOff")}
            />
          </div>
          <label className="block">
            <span className="field-label">{t("admin.merge.confirm")}</span>
            <input className="input" value={typed} autoCapitalize="none" spellCheck={false} placeholder={source.email} onChange={(e) => setTyped(e.target.value)} />
          </label>
        </div>
      )}
    </Sheet>
  );
}

interface ClientErrorRow {
  id: string;
  message: string;
  stack: string | null;
  path: string | null;
  release: string | null;
  user_agent: string | null;
  count: number;
  first_seen: string;
  last_seen: string;
}

interface AbuseView {
  failures: Record<string, number>;
  by_ip: { ip: string | null; failures: number; accounts: number }[];
  by_account: { account: string; failures: number; ips: number }[];
  signups_by_ip: { ip: string | null; signups: number }[];
}

/** Admin only: crashes reported by the app, and the last day's failed
    sign-ins and sign-ups. Nothing here is visible to moderators. */
function Ops() {
  const errors = useQuery({ queryKey: ["admin-client-errors"], queryFn: () => api<ClientErrorRow[]>("/admin/client-errors") });
  const abuse = useQuery({ queryKey: ["admin-abuse"], queryFn: () => api<AbuseView>("/admin/abuse"), refetchInterval: 60_000 });
  const [open, setOpen] = useState<string | null>(null);
  const resolve = async (e: ClientErrorRow) => {
    try {
      await api(`/admin/client-errors/${e.id}`, { method: "DELETE" });
      toast.success(t("admin.ops.fixed"), { body: t("admin.ops.fixedBody") });
      void errors.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const total = Object.values(abuse.data?.failures ?? {}).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-6">
      <section aria-labelledby="crashes">
        <h2 id="crashes" className="mb-2 font-semibold">{t("admin.ops.crashes")}</h2>
        {!errors.data ? (
          <Loading rows={2} />
        ) : errors.data.length === 0 ? (
          <p className="card px-4 py-6 text-center text-muted">{t("admin.ops.noCrashes")}</p>
        ) : (
          <ul className="card divide-y divide-line">
            {errors.data.map((e) => (
              <li key={e.id} className="px-4 py-3">
                <button type="button" className="w-full text-left" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
                  <span className="block font-mono text-sm break-words">{e.message}</span>
                  <span className="mt-0.5 block text-sm text-dim">
                    {t("admin.ops.seen", { count: String(e.count), ago: ago(e.last_seen) })}{e.path ? ` · ${e.path}` : ""}{e.release ? ` · ${e.release}` : ""}
                  </span>
                </button>
                {open === e.id && (
                  <div className="mt-2 space-y-2">
                    {e.stack && <pre className="max-h-60 overflow-auto rounded-md bg-surface-2 p-3 text-xs">{e.stack}</pre>}
                    {e.user_agent && <p className="text-xs text-dim">{e.user_agent}</p>}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void resolve(e)}>{t("admin.ops.markFixed")}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="abuse">
        <h2 id="abuse" className="mb-2 font-semibold">{t("admin.ops.lastDay")}</h2>
        {!abuse.data ? (
          <Loading rows={2} />
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              {t("admin.ops.failedAttempts", { count: total, n: String(total) })}
              {total > 0 && ` (${Object.entries(abuse.data.failures).map(([k, n]) => `${n} ${k}`).join(", ")})`}.
            </p>
            <OpsTable caption={t("admin.ops.byIp")} head={[t("admin.ops.ip"), t("admin.ops.failures"), t("admin.ops.accountsTried")]} rows={abuse.data.by_ip.map((r) => [r.ip ?? t("admin.ops.unknown"), r.failures, r.accounts])} />
            <OpsTable caption={t("admin.ops.byAccount")} head={[t("admin.ops.account"), t("admin.ops.failures"), t("admin.ops.fromIps")]} rows={abuse.data.by_account.map((r) => [r.account, r.failures, r.ips])} />
            <OpsTable caption={t("admin.ops.signupsByIp")} head={[t("admin.ops.ip"), t("admin.ops.signups")]} rows={abuse.data.signups_by_ip.map((r) => [r.ip ?? t("admin.ops.unknown"), r.signups])} />
          </div>
        )}
      </section>
    </div>
  );
}

function OpsTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="card overflow-x-auto p-4">
      <table className="w-full text-sm">
        <caption className="mb-2 text-left font-medium">{caption}</caption>
        <thead>
          <tr className="text-left text-dim">
            {head.map((h, i) => (
              <th key={h} scope="col" className={`py-1 font-medium ${i ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.length === 0 ? (
            <tr><td colSpan={head.length} className="py-2 text-muted">{t("admin.ops.nothing")}</td></tr>
          ) : (
            rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={`num py-1.5 ${j ? "text-right" : "break-all"}`}>{c}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
