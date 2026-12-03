import { useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { DeviceMobile, EnvelopeSimple, ShieldCheck } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Banner, Field, Section, Skeleton, Switch } from "../../components/ui";
import { api, errorText, setTokens } from "../../lib/api";
import { emailOn } from "../../lib/capabilities";
import { ago, timeAgo } from "../../lib/dates";
import { useMe, useSession } from "../../lib/session";
import { PasskeySection } from "./PasskeySection";
import { t } from "../../lib/i18n";

interface SessionRow {
  id: string;
  created_at: string;
  last_used_at: string | null;
  user_agent: string | null;
  ip_address: string | null;
  current: boolean;
}

interface TwoFactor {
  enabled: boolean;
  recovery_codes_remaining: number;
  /** Email codes at sign-in: the owner's choice, whether it applies now (not with TOTP), and whether email exists. */
  email_codes?: boolean;
  email_codes_active?: boolean;
  email_available?: boolean;
}

interface TrustedDevice {
  id: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  user_agent: string | null;
  current: boolean;
}

function device(agent: string | null) {
  if (!agent) return t("settings.security.unknownDevice");
  const b = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : t("settings.security.browser");
  const o = /iPhone|iPad/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /Mac OS X/.test(agent) ? "macOS" : /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : "";
  return o ? t("settings.security.deviceOn", { browser: b, os: o }) : b;
}

/** A QR code drawn as SVG rects: no data: URL, no canvas, nothing the CSP has to allow. */
function QR({ text }: { text: string }) {
  const { size, cells } = useMemo(() => {
    const code = QRCode.create(text, { errorCorrectionLevel: "M" });
    const n = code.modules.size;
    const out: [number, number][] = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.modules.get(y, x)) out.push([x, y]);
    return { size: n, cells: out };
  }, [text]);
  return (
    <svg viewBox={`-2 -2 ${size + 4} ${size + 4}`} className="mx-auto size-52 rounded-md bg-white p-1" role="img" aria-label={t("settings.security.qr")} shapeRendering="crispEdges">
      <path d={cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("")} fill="#111" />
    </svg>
  );
}

/** A freshly made set of recovery codes: shown once, with copy and an explicit "saved" step. */
function NewCodes({ codes, lead, onDone }: { codes: string[]; lead: string; onDone: () => void }) {
  return (
    <div>
      <p className="text-muted">{lead}</p>
      <ul className="num mt-4 grid grid-cols-2 gap-2 rounded-md bg-surface-2 p-4 font-mono text-sm" aria-label={t("settings.security.codesList")}>
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-4 flex gap-2">
        <button type="button" className="btn btn-secondary flex-1" onClick={() => void navigator.clipboard?.writeText(codes.join("\n")).then(() => toast.success(t("settings.security.copied")))}>{t("settings.security.copy")}</button>
        <button type="button" className="btn btn-primary flex-1" onClick={onDone}>{t("settings.security.saved")}</button>
      </div>
    </div>
  );
}

/** One line in place of a list while it loads, or when there is nothing to list. */
function ListNote({ loading, children }: { loading: boolean; children: string }) {
  if (loading) return <Skeleton className="h-14" />;
  return <p className="card px-4 py-3 text-sm text-dim">{children}</p>;
}

export function Security() {
  const me = useMe();
  const navigate = useNavigate();
  const { reloadMe, signOut } = useSession();
  const [confirmSheet, ask] = useConfirm();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api<SessionRow[]>("/auth/sessions") });
  const events = useQuery({ queryKey: ["security-events"], queryFn: () => api<{ id: string; label: string; user_agent: string | null; created_at: string }[]>("/me/security-events") });
  const twofa = useQuery({ queryKey: ["2fa"], queryFn: () => api<TwoFactor>("/auth/2fa") });
  const emailCodesShown = Boolean(twofa.data?.email_available);
  const trusted = useQuery({
    queryKey: ["trusted-devices"],
    queryFn: () => api<TrustedDevice[]>("/auth/trusted-devices"),
    enabled: emailCodesShown,
  });
  const [emailCodes, setEmailCodes] = useState<{ enabled: boolean; password: string } | null>(null);
  const [pw, setPw] = useState<{ current: string; next: string } | null>(null);
  const [setup, setSetup] = useState<{ secret: string; uri: string; password: string; code: string; codes?: string[] } | null>(null);
  const [disable, setDisable] = useState<{ password: string; code: string } | null>(null);
  const [regen, setRegen] = useState<{ code: string; codes?: string[] } | null>(null);
  const [emailChange, setEmailChange] = useState<{ email: string; password: string } | null>(null);
  // Without email there is no code to send: the password confirms the change and it applies at once.
  const mail = emailOn(me);
  const [accountCodes, setAccountCodes] = useState<{ password: string; code: string; codes?: string[] } | null>(null);
  const startEmailChange = async () => {
    if (!emailChange) return;
    try {
      const newEmail = emailChange.email.trim();
      await api<{ detail: string }>("/auth/change-email", { body: { new_email: newEmail, password: emailChange.password } });
      setEmailChange(null);
      if (!mail) {
        await reloadMe();
        toast.success(t("settings.security.emailUpdated"), { body: t("settings.security.emailUpdatedBody", { email: newEmail }) });
        return;
      }
      navigate(`/confirm-email?email=${encodeURIComponent(newEmail)}`);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const changePassword = async () => {
    if (!pw) return;
    try {
      const tokens = await api<{ access_token: string; expires_in: number; csrf_token?: string }>("/auth/change-password", { body: { current_password: pw.current, new_password: pw.next } });
      setTokens(tokens);
      setPw(null);
      toast.success(t("settings.security.passwordChanged"), { body: t("settings.security.passwordChangedBody") });
      void sessions.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const startSetup = async () => {
    try {
      const res = await api<{ secret: string; provisioning_uri: string }>("/auth/2fa/setup", { method: "POST" });
      setSetup({ secret: res.secret, uri: res.provisioning_uri, password: "", code: "" });
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const confirmSetup = async () => {
    if (!setup) return;
    try {
      const res = await api<{ recovery_codes: string[] }>("/auth/2fa/enable", { body: { password: setup.password, code: setup.code } });
      setSetup({ ...setup, codes: res.recovery_codes });
      void twofa.refetch();
      void reloadMe();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const turnOff = async () => {
    if (!disable) return;
    try {
      await api("/auth/2fa/disable", { body: disable });
      setDisable(null);
      toast(t("settings.security.totpOff"));
      void twofa.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const regenerate = async () => {
    if (!regen) return;
    try {
      const res = await api<{ recovery_codes: string[] }>("/auth/2fa/recovery-codes", { body: { code: regen.code } });
      setRegen({ ...regen, codes: res.recovery_codes });
      void twofa.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  /** A fresh set for any account: the password, plus a TOTP code when two-factor is on. */
  const makeAccountCodes = async () => {
    if (!accountCodes) return;
    try {
      const res = await api<{ recovery_codes: string[] }>("/auth/recovery-codes", {
        body: { password: accountCodes.password, ...(twofa.data?.enabled ? { code: accountCodes.code } : {}) },
      });
      setAccountCodes({ ...accountCodes, codes: res.recovery_codes });
      void twofa.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const saveEmailCodes = async () => {
    if (!emailCodes) return;
    try {
      await api("/auth/2fa/email", { body: emailCodes });
      setEmailCodes(null);
      toast.success(emailCodes.enabled ? t("settings.security.emailCodesOn") : t("settings.security.emailCodesOff"), {
        body: emailCodes.enabled ? t("settings.security.emailCodesOnBody") : t("settings.security.emailCodesOffBody"),
      });
      void twofa.refetch();
      void trusted.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const forget = async (d?: TrustedDevice) => {
    try {
      if (d) await api(`/auth/trusted-devices/${d.id}`, { method: "DELETE" });
      else await api("/auth/trusted-devices", { method: "DELETE" });
      void trusted.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const revoke = async (s: SessionRow) => {
    if (s.current) return void signOut();
    try {
      await api(`/auth/sessions/${s.id}`, { method: "DELETE" });
      void sessions.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const everywhere = async () => {
    if (!(await ask({ title: t("settings.security.everywhereAsk"), body: t("settings.security.everywhereAskBody"), confirm: t("settings.security.everywhere"), danger: true }))) return;
    await signOut(true);
  };

  return (
    <div>
      {mail && !me.user.is_verified && (
        <Banner
          icon={<EnvelopeSimple size={18} />}
          action={
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() =>
                void api("/auth/resend-verification", { body: { email: me.user.email } }).then(
                  () => navigate(`/verify-email?email=${encodeURIComponent(me.user.email)}`),
                  (err) => toast.error(errorText(err)),
                )
              }
            >
              {t("settings.security.resend")}
            </button>
          }
        >
          {t("settings.security.unverified", { email: me.user.email })}
        </Banner>
      )}

      <Section title={t("settings.security.email")} className="mt-4">
        {emailChange ? (
          <form
            className="card space-y-4 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void startEmailChange();
            }}
          >
            <Field label={t("settings.security.newEmail")} type="email" autoComplete="email" required value={emailChange.email} onChange={(e) => setEmailChange({ ...emailChange, email: e.target.value })} />
            <Field label={t("settings.yourPassword")} type="password" autoComplete="current-password" required value={emailChange.password} onChange={(e) => setEmailChange({ ...emailChange, password: e.target.value })} hint={mail ? t("settings.security.emailHintMail") : t("settings.security.emailHint")} />
            <div className="flex gap-2">
              <button type="button" className="btn btn-secondary flex-1" onClick={() => setEmailChange(null)}>{t("settings.cancel")}</button>
              <button className="btn btn-primary flex-1" disabled={!emailChange.email.includes("@") || !emailChange.password}>{mail ? t("settings.security.sendCode") : t("settings.security.changeEmail")}</button>
            </div>
          </form>
        ) : (
          <div className="card flex items-center gap-3 p-4">
            <EnvelopeSimple size={22} className="text-dim" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{me.user.email}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEmailChange({ email: "", password: "" })}>{t("settings.security.change")}</button>
          </div>
        )}
      </Section>

      <Section title={t("common.password")}>
        {pw ? (
          <form
            className="card space-y-4 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void changePassword();
            }}
          >
            <Field label={t("settings.security.currentPassword")} type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            <Field label={t("settings.security.newPassword")} type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} hint={t("settings.security.newPasswordHint")} />
            <div className="flex gap-2">
              <button type="button" className="btn btn-secondary flex-1" onClick={() => setPw(null)}>{t("settings.cancel")}</button>
              <button className="btn btn-primary flex-1" disabled={pw.next.length < 16 || !pw.current}>{t("settings.security.change")}</button>
            </div>
          </form>
        ) : (
          <button type="button" className="btn btn-secondary w-full" onClick={() => setPw({ current: "", next: "" })}>{t("settings.security.changePassword")}</button>
        )}
      </Section>

      {emailCodesShown && twofa.data && (
        <Section title={t("settings.security.emailCodes")}>
          <div className="card">
            <Switch
              checked={Boolean(twofa.data.email_codes)}
              onChange={(v) => setEmailCodes({ enabled: v, password: "" })}
              label={t("settings.security.emailCodesLabel")}
              description={
                twofa.data.enabled
                  ? t("settings.security.emailCodesTotp")
                  : t("settings.security.emailCodesBody")
              }
            />
          </div>
          {(trusted.data ?? []).length > 0 && (
            <>
              <ul className="card mt-3 divide-y divide-line" aria-label={t("settings.security.trusted")}>
                {(trusted.data ?? []).map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                    <DeviceMobile size={20} className="text-dim" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {device(d.user_agent)} {d.current && <span className="chip chip-accent ml-1 h-5 px-1.5 text-[0.7rem]">{t("settings.security.thisDevice")}</span>}
                      </span>
                      <span className="block text-sm text-dim">{t("settings.security.trustedAgo", { ago: ago(d.created_at) })}</span>
                    </span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void forget(d)}>{t("settings.security.forget")}</button>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => void forget()}>{t("settings.security.forgetAll")}</button>
            </>
          )}
        </Section>
      )}

      {/* Recovery codes stand in for a lost password without email, and for the emailed sign-in code with it. */}
      {!twofa.data?.enabled && twofa.data && (!mail || twofa.data.email_codes_active) && (
        <Section title={t("settings.security.codesList")}>
          <div className="card flex items-center gap-3 p-4">
            <ShieldCheck size={24} className="text-dim" aria-hidden />
            <div className="flex-1">
              <p className="font-semibold">{twofa.data.recovery_codes_remaining > 0 ? t("settings.security.codesLeft", { n: String(twofa.data.recovery_codes_remaining) }) : t("settings.security.noneYet")}</p>
              <p className="text-sm text-dim">{mail ? t("settings.security.codesBodyMail") : t("settings.security.codesBody")}</p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAccountCodes({ password: "", code: "" })}>{twofa.data.recovery_codes_remaining > 0 ? t("settings.security.newCodesButton") : t("settings.security.makeCodes")}</button>
          </div>
          {twofa.data.recovery_codes_remaining > 0 && twofa.data.recovery_codes_remaining <= 3 && (
            <p className="field-hint text-flame-text" role="status">{t("settings.security.lowCodes")}</p>
          )}
        </Section>
      )}

      <Section title={t("settings.security.totp")}>
        <div className="card flex items-center gap-3 p-4">
          <ShieldCheck size={24} weight={twofa.data?.enabled ? "fill" : "regular"} className={twofa.data?.enabled ? "text-accent-text" : "text-dim"} aria-hidden />
          <div className="flex-1">
            <p className="font-semibold">{twofa.data?.enabled ? t("settings.security.on") : t("settings.security.off")}</p>
            <p className="text-sm text-dim">{twofa.data?.enabled ? t("settings.security.totpCodesLeft", { count: twofa.data.recovery_codes_remaining }) : t("settings.security.totpBody")}</p>
          </div>
          {twofa.data?.enabled ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDisable({ password: "", code: "" })}>{t("settings.turnOff")}</button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={startSetup}>{t("settings.security.setUp")}</button>
          )}
        </div>
        {twofa.data?.enabled && (
          <>
            {twofa.data.recovery_codes_remaining <= 3 && (
              <p className="field-hint text-flame-text" role="status">{t("settings.security.lowCodes")}</p>
            )}
            <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => setRegen({ code: "" })}>{t("settings.security.newCodes")}</button>
          </>
        )}
      </Section>

      <PasskeySection />

      <Section title={t("settings.security.sessions")} action={<button type="button" className="text-sm font-semibold text-danger" onClick={everywhere}>{t("settings.security.everywhere")}</button>}>
        {!sessions.data?.length ? (
          <ListNote loading={sessions.isPending}>{t("settings.security.noSessions")}</ListNote>
        ) : (
        <ul className="card divide-y divide-line">
          {sessions.data.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <DeviceMobile size={20} className="text-dim" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {device(s.user_agent)} {s.current && <span className="chip chip-accent ml-1 h-5 px-1.5 text-[0.7rem]">{t("settings.security.thisDevice")}</span>}
                </span>
                <span className="block text-sm text-dim">
                  {s.last_used_at ? t("settings.security.active", { ago: ago(s.last_used_at) }) : t("settings.security.signedIn", { ago: ago(s.created_at) })}
                  {s.ip_address ? ` · ${s.ip_address}` : ""}
                </span>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void revoke(s)}>{t("settings.signOut.button")}</button>
            </li>
          ))}
        </ul>
        )}
      </Section>

      <Section title={t("settings.security.events")}>
        {!events.data?.length ? (
          <ListNote loading={events.isPending}>{t("settings.security.noEvents")}</ListNote>
        ) : (
        <ul className="card divide-y divide-line">
          {events.data.slice(0, 20).map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>
                <span className="block font-medium">{e.label}</span>
                {e.user_agent && <span className="block text-dim">{device(e.user_agent)}</span>}
              </span>
              <span className="shrink-0 text-dim">{timeAgo(e.created_at)}</span>
            </li>
          ))}
        </ul>
        )}
        <p className="field-hint">{t("settings.security.eventsHint")}</p>
      </Section>

      <Sheet open={setup !== null} onClose={() => setSetup(null)} title={setup?.codes ? t("settings.security.saveCodes") : t("settings.security.setupTitle")}>
        {setup &&
          (setup.codes ? (
            <NewCodes codes={setup.codes} lead={t("settings.security.setupLead")} onDone={() => setSetup(null)} />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void confirmSetup();
              }}
            >
              <p className="text-muted">{t("settings.security.scan")}</p>
              <QR text={setup.uri} />
              <p className="num text-center font-mono text-sm break-all text-dim">{setup.secret}</p>
              <Field label={t("settings.security.codeFromTheApp")} inputMode="numeric" autoComplete="one-time-code" value={setup.code} onChange={(e) => setSetup({ ...setup, code: e.target.value.replace(/\D/g, "") })} />
              <Field label={t("settings.yourPassword")} type="password" autoComplete="current-password" value={setup.password} onChange={(e) => setSetup({ ...setup, password: e.target.value })} hint={t("settings.security.setupPasswordHint")} />
              <button className="btn btn-primary w-full" disabled={setup.code.length < 6 || !setup.password}>{t("settings.turnOn")}</button>
            </form>
          ))}
      </Sheet>

      <Sheet open={emailCodes !== null} onClose={() => setEmailCodes(null)} title={emailCodes?.enabled ? t("settings.security.emailCodesOnTitle") : t("settings.security.emailCodesOffTitle")}>
        {emailCodes && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void saveEmailCodes();
            }}
          >
            <p className="text-muted">
              {emailCodes.enabled
                ? t("settings.security.emailCodesOnSheet")
                : t("settings.security.emailCodesOffSheet")}
            </p>
            <Field label={t("settings.yourPassword")} type="password" autoComplete="current-password" value={emailCodes.password} onChange={(e) => setEmailCodes({ ...emailCodes, password: e.target.value })} />
            <button className={emailCodes.enabled ? "btn btn-primary w-full" : "btn btn-danger w-full"} disabled={!emailCodes.password}>
              {emailCodes.enabled ? t("settings.turnOn") : t("settings.turnOff")}
            </button>
          </form>
        )}
      </Sheet>

      <Sheet open={disable !== null} onClose={() => setDisable(null)} title={t("settings.security.totpOffTitle")}>
        {disable && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void turnOff();
            }}
          >
            <p className="text-muted">{t("settings.security.totpOffBody")}</p>
            <Field label={t("settings.yourPassword")} type="password" autoComplete="current-password" value={disable.password} onChange={(e) => setDisable({ ...disable, password: e.target.value })} />
            <Field label={t("settings.security.codeFromApp")} inputMode="numeric" autoComplete="one-time-code" value={disable.code} onChange={(e) => setDisable({ ...disable, code: e.target.value.replace(/\D/g, "") })} />
            <button className="btn btn-danger w-full" disabled={!disable.password || disable.code.length < 6}>{t("settings.turnOff")}</button>
          </form>
        )}
      </Sheet>
      <Sheet open={regen !== null} onClose={() => setRegen(null)} title={regen?.codes ? t("settings.security.yourNewCodes") : t("settings.security.newCodes")}>
        {regen &&
          (regen.codes ? (
            <NewCodes codes={regen.codes} lead={t("settings.security.newSet")} onDone={() => setRegen(null)} />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void regenerate();
              }}
            >
              <p className="text-muted">{t("settings.security.regenBody")}</p>
              <Field label={t("settings.security.codeFromApp")} inputMode="numeric" autoComplete="one-time-code" value={regen.code} onChange={(e) => setRegen({ ...regen, code: e.target.value.replace(/\D/g, "") })} />
              <button className="btn btn-primary w-full" disabled={regen.code.length < 6}>{t("settings.security.makeNewCodes")}</button>
            </form>
          ))}
      </Sheet>
      <Sheet open={accountCodes !== null} onClose={() => setAccountCodes(null)} title={accountCodes?.codes ? t("settings.security.yourNewCodes") : t("settings.security.newCodes")}>
        {accountCodes &&
          (accountCodes.codes ? (
            <NewCodes codes={accountCodes.codes} lead={t("settings.security.newSet")} onDone={() => setAccountCodes(null)} />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void makeAccountCodes();
              }}
            >
              <p className="text-muted">{t("settings.security.regenBody")}</p>
              <Field label={t("settings.yourPassword")} type="password" autoComplete="current-password" value={accountCodes.password} onChange={(e) => setAccountCodes({ ...accountCodes, password: e.target.value })} />
              <button className="btn btn-primary w-full" disabled={!accountCodes.password}>{t("settings.security.makeNewCodes")}</button>
            </form>
          ))}
      </Sheet>
      {confirmSheet}
    </div>
  );
}
