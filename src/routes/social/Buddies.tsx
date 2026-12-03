import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { WeekStrip } from "../../components/WeekStrip";
import { EncourageButton } from "../../components/Encourage";
import { Fire, Handshake, Pause } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { OfficialMark, personName } from "../../components/social";
import { toast } from "../../components/toast";
import { Avatar, Empty, ErrorState, Field, Loading, Section } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { queryClient } from "../../lib/queries";
import type { Person } from "../../lib/types";
import { SocialGate, SocialHeader } from "./SocialNav";

export interface BuddyView {
  id: string;
  status: "pending" | "active";
  incoming: boolean;
  buddy: Person;
  started_at: string | null;
  current?: number;
  longest?: number;
  weeks?: ("kept" | "missed" | "paused" | "open")[];
  me?: { days: number; target: number };
  them?: { days: number; target: number; paused: boolean };
}


export default function Buddies() {
  const q = useQuery({ queryKey: ["buddies"], queryFn: () => api<BuddyView[]>("/buddies") });
  const [inviting, setInviting] = useState<string | null>(null);
  const [confirmSheet, ask] = useConfirm();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["buddies"] });
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) toast.success(done);
      await refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const end = async (b: BuddyView) => {
    const title = b.status === "active" ? t("social.buddies.endTitle", { handle: b.buddy.handle }) : b.incoming ? t("social.buddies.declineTitle") : t("social.buddies.withdrawTitle");
    if (!(await ask({ title, body: b.status === "active" ? t("social.buddies.endBody") : undefined, confirm: b.status === "active" ? t("social.buddies.endIt") : t("social.buddies.yes"), danger: b.status === "active" }))) return;
    await run(() => api(`/buddies/${b.id}/end`, { method: "POST" }));
  };

  const active = (q.data ?? []).filter((b) => b.status === "active");
  const pending = (q.data ?? []).filter((b) => b.status === "pending");

  return (
    <div>
      <SocialHeader
        title={t("social.nav.buddies")}
        action={
          <button type="button" className="btn btn-ghost btn-icon" aria-label={t("social.buddies.invite")} onClick={() => setInviting("")}>
            <Handshake size={22} />
          </button>
        }
      />
      <SocialGate>
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Loading />
        ) : q.data.length === 0 ? (
          <Empty
            icon={<Handshake size={26} />}
            title={t("social.buddies.emptyTitle")}
            body={t("social.buddies.emptyBody")}
            action={
              <button type="button" className="btn btn-primary" onClick={() => setInviting("")}>
                {t("social.buddies.invite")}
              </button>
            }
          />
        ) : (
          <>
            {pending.length > 0 && (
              <Section title={t("social.buddies.invites")}>
                <ul className="card divide-y divide-line">
                  {pending.map((b) => (
                    <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                      <Avatar name={personName(b.buddy)} hue={b.buddy.avatar_hue} size={36} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{personName(b.buddy)}</span>
                        <span className="block text-sm text-dim">{b.incoming ? t("social.buddies.wants") : t("social.buddies.inviteSent")}</span>
                      </span>
                      {b.incoming && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => void run(() => api(`/buddies/${b.id}/accept`, { method: "POST" }), t("social.buddies.accepted"))}>
                          {t("social.people.accept")}
                        </button>
                      )}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void end(b)}>
                        {b.incoming ? t("social.people.decline") : t("social.buddies.withdraw")}
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="field-hint">{t("social.buddies.acceptHint")}</p>
              </Section>
            )}
            {active.length > 0 && (
              <Section title={t("social.buddies.active")}>
                <ul className="space-y-3">
                  {active.map((b) => (
                    <BuddyCard key={b.id} b={b} onEnd={() => void end(b)} />
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </SocialGate>
      <InviteSheet handle={inviting} setHandle={setInviting} onSent={refresh} />
      {confirmSheet}
    </div>
  );
}

function BuddyCard({ b, onEnd }: { b: BuddyView; onEnd: () => void }) {
  // Without both sides' progress (they are suspended or leaving, or either has no stats yet) the pair is still
  // listed, so it can be ended, but there is nothing to show about how it's going.
  const shared = b.me && b.them ? { me: b.me, them: b.them } : null;
  return (
    <li className="card p-4">
      <div className="flex items-center gap-3">
        <Avatar name={personName(b.buddy)} hue={b.buddy.avatar_hue} size={40} />
        <Link to={`/u/${b.buddy.handle}`} className="min-w-0 flex-1 hover:underline">
          <span className="block truncate font-semibold">
            {personName(b.buddy)}
            <OfficialMark official={Boolean(b.buddy.official)} />
          </span>
          <span className="block text-sm text-dim">@{b.buddy.handle}</span>
        </Link>
        {shared && (
          <p className="num flex items-center gap-1 text-2xl font-semibold tracking-tight" aria-label={t("social.buddies.streak", { count: String(b.current ?? 0) })}>
            <Fire size={20} weight="fill" className="text-flame" aria-hidden />
            {b.current ?? 0}
          </p>
        )}
      </div>
      {shared ? (
        <>
          <div className="mt-3">
            <WeekStrip weeks={b.weeks ?? []} label={t("social.buddies.weeks")} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <Progress label={t("nav.you")} days={shared.me.days} target={shared.me.target} />
            {shared.them.paused ? (
              <p className="flex items-center gap-1.5 rounded-md bg-surface-2 px-3 py-2 text-muted">
                <Pause size={14} aria-hidden /> {t("social.buddies.paused", { handle: b.buddy.handle })}
              </p>
            ) : (
              <Progress label={`@${b.buddy.handle}`} days={shared.them.days} target={shared.them.target} />
            )}
          </div>
          <p className="mt-2 text-xs text-dim">{t("social.buddies.best", { count: b.longest ?? 0 })}</p>
        </>
      ) : (
        <p className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">{t("social.buddies.notShared")}</p>
      )}
      <div className="mt-3 flex gap-2">
        {b.buddy.handle && <EncourageButton handle={b.buddy.handle} className="btn btn-secondary btn-sm flex-1" />}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onEnd}>
          {t("social.buddies.end")}
        </button>
      </div>
    </li>
  );
}

function Progress({ label, days, target }: { label: string; days: number; target: number }) {
  const done = days >= target;
  return (
    <div className="rounded-md bg-surface-2 px-3 py-2">
      <p className="truncate text-dim">{label}</p>
      <p className="num font-semibold">
        {t("social.buddies.progress", { days, target })}
        {done && <span className="ml-1 text-accent-text">{t("social.buddies.kept")}</span>}
      </p>
    </div>
  );
}

function InviteSheet({ handle, setHandle, onSent }: { handle: string | null; setHandle: (h: string | null) => void; onSent: () => void }) {
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!handle) return;
    setBusy(true);
    try {
      await api("/buddies", { body: { handle: handle.replace(/^@/, "").trim() } });
      toast.success(t("social.buddies.inviteSent"));
      setHandle(null);
      onSent();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={handle !== null} onClose={() => setHandle(null)} title={t("social.buddies.invite")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Field label={t("social.buddies.handle")} placeholder={t("social.buddies.handlePlaceholder")} autoCapitalize="none" value={handle ?? ""} onChange={(e) => setHandle(e.target.value)} hint={t("social.buddies.handleHint")} />
        <button className="btn btn-primary w-full" disabled={busy || !handle?.trim()}>
          {t("social.buddies.send")}
        </button>
      </form>
    </Sheet>
  );
}
