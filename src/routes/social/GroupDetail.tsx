import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { WeekStrip } from "../../components/WeekStrip";
import { DisciplineIcon } from "../../components/icons";
import { ArrowsClockwise, Copy, DotsThreeVertical, Fire, Megaphone, PushPin, ShareNetwork, Trash, Trophy, WarningCircle } from "../../components/phosphor";
import { FeedCard, PersonRow, ReportSheet } from "../../components/social";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Avatar, ErrorState, Field, Loading, PageHeader, Segmented, Switch } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { emailOn } from "../../lib/capabilities";
import { fmtMonthDay } from "../../lib/dates";
import { t, type MessageKey } from "../../lib/i18n";
import { rich } from "../../lib/i18n-rich";
import { queryClient } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Challenge, FeedEvent, Group, Person, PlanSummary, PlanTemplate } from "../../lib/types";
import { distance, duration } from "../../lib/units";
import { ChallengeCard, NewChallengeSheet } from "./Challenges";

type Tab = "members" | "activity" | "challenges" | "coach";

/** Group roles as shown to people; an unknown role from a newer API shows as sent. */
const ROLE_NAME: Record<string, MessageKey> = {
  owner: "social.group.role.owner",
  admin: "social.group.role.admin",
  coach: "social.group.role.coach",
};
const MAKE_ROLE: Record<string, MessageKey> = {
  admin: "social.group.make.admin",
  coach: "social.group.make.coach",
  member: "social.group.make.member",
};

interface CoachMember extends Person {
  this_week_days: number;
  this_week_target: number;
  at_risk: boolean;
  consistency: number;
  weeks: { week_start: string; days: number; target: number; status: string }[];
  plan: { name: string; week: number; weeks: number; done: number; due: number; from_this_coach: boolean } | null;
  recent: { id: string; date: string; discipline: string; title: string | null; duration_sec: number | null; distance_m: number | null; effort: number | null; feel: number | null; sets: number }[];
}

export default function GroupDetail() {
  const { id = "" } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  // ?tab=coach opens straight on a tab, e.g. from the coaching overview.
  const [tab, setTab] = useState<Tab>(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    return wanted === "coach" || wanted === "activity" || wanted === "challenges" ? wanted : "members";
  });
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(false);
  const [newChallenge, setNewChallenge] = useState(false);
  const [suggestFor, setSuggestFor] = useState<CoachMember | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmSheet, ask] = useConfirm();
  const g = useQuery({ queryKey: ["group", id], queryFn: () => api<Group>(`/groups/${id}`) });
  const feed = useInfiniteQuery({
    queryKey: ["group-feed", id],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ events: FeedEvent[]; next: string | null }>(`/groups/${id}/feed${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`),
    getNextPageParam: (l) => l.next,
    enabled: tab === "activity",
  });
  const challenges = useQuery({ queryKey: ["challenges"], queryFn: () => api<Challenge[]>("/challenges"), enabled: tab === "challenges" });
  const coach = useQuery({ queryKey: ["coach", id], queryFn: () => api<{ members: CoachMember[] }>(`/groups/${id}/coach`), enabled: tab === "coach" });

  if (g.isError) return <ErrorState error={g.error} onRetry={() => void g.refetch()} />;
  const group = g.data;
  const manager = group?.my_role === "owner" || group?.my_role === "admin";
  const isCoach = group?.kind === "coaching" && (manager || group?.my_role === "coach");

  const share = async () => {
    if (!group?.invite_code) return;
    const text = t("social.group.shareText", { name: group.name, code: group.invite_code });
    try {
      if (navigator.share) await navigator.share({ title: group.name, text });
      else {
        await navigator.clipboard.writeText(group.invite_code);
        toast.success(t("social.challenge.codeCopied"));
      }
    } catch {
      /* dismissed */
    }
  };

  const action = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) toast.success(done);
      await g.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const leave = async () => {
    setMenu(false);
    if (!(await ask({ title: t("social.group.leaveTitle", { name: group?.name ?? "" }), confirm: t("social.group.leaveConfirm"), danger: true }))) return;
    try {
      await api(`/groups/${id}/leave`, { method: "POST" });
    } catch (err) {
      // Still a member: stay on the group.
      toast.error(errorText(err));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["groups"] });
    navigate("/groups", { replace: true });
  };
  const remove = async () => {
    setMenu(false);
    if (!(await ask({ title: t("social.group.deleteTitle", { name: group?.name ?? "" }), body: t("social.group.deleteBody"), confirm: t("social.group.delete"), danger: true }))) return;
    try {
      await api(`/groups/${id}`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: ["groups"] });
      navigate("/groups", { replace: true });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <div>
      <PageHeader
        title={group?.name ?? ""}
        back="/groups"
        subtitle={group ? `${t("social.groups.members", { count: group.member_count })} · ${group.kind === "coaching" ? t("social.groups.coaching") : t("social.groups.crew")}` : undefined}
        action={
          group && (
            <button type="button" className="btn btn-ghost btn-icon" aria-label={t("social.group.options")} onClick={() => setMenu(true)}>
              <DotsThreeVertical size={22} weight="bold" />
            </button>
          )
        }
      />
      {!group ? (
        <Loading />
      ) : (
        <>
          {group.description && <p className="-mt-2 mb-4 whitespace-pre-wrap text-muted">{group.description}</p>}
          {group.invite_code && (
            <div className="card mb-5 flex items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-dim">{t("social.groups.code")}</p>
                <p className="num text-xl font-semibold tracking-[0.18em]">{group.invite_code}</p>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={t("social.group.newCode")} onClick={() => void action(() => api(`/groups/${id}/invite/rotate`, { method: "POST" }), t("social.group.codeRotated"))}>
                <ArrowsClockwise size={20} />
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={share}>
                {"share" in navigator ? <ShareNetwork size={16} /> : <Copy size={16} />} {t("social.group.share")}
              </button>
            </div>
          )}
          {group.kind === "coaching" && group.my_role === "member" && (
            <div className="card mb-5">
              <Switch
                checked={group.shares_with_coach}
                onChange={(v) => void action(() => api(`/groups/${id}/me`, { method: "PATCH", body: { shares_with_coach: v } }), v ? t("social.group.sharingOn") : t("social.group.sharingOff"))}
                label={t("social.group.shareWithCoach")}
                description={t("social.group.shareWithCoachHint")}
              />
            </div>
          )}

          {group.my_role && (
            <div className="card mb-5">
              <Switch
                checked={Boolean(group.muted)}
                onChange={(v) => void action(() => api(`/groups/${id}/me`, { method: "PATCH", body: { muted: v } }), v ? t("social.group.muted") : t("social.group.unmuted"))}
                label={t("social.group.mute")}
                description={emailOn(me) ? t("social.group.muteHintEmail") : t("social.group.muteHint")}
              />
            </div>
          )}

          <Announcements groupId={id} manager={group.my_role === "owner" || group.my_role === "admin"} />

          {group.streak && <GroupStreak group={group} onThreshold={(v) => void action(() => api(`/groups/${id}`, { method: "PATCH", body: { streak_threshold: v } }), t("social.group.updated"))} />}

          <Segmented
            label={t("social.group.section")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "members", label: t("social.group.tabMembers") },
              { value: "activity", label: t("social.profile.activity") },
              { value: "challenges", label: t("social.nav.challenges") },
              ...(isCoach ? [{ value: "coach" as const, label: t("social.group.tabCoach") }] : []),
            ]}
          />

          <div className="mt-5">
            {tab === "members" && (
              <div className="card divide-y divide-line overflow-hidden">
                {(group.members ?? []).map((m) => (
                  <PersonRow
                    key={m.id}
                    p={m}
                    sub={
                      <>
                        <span className="num">{t("social.group.thisWeek", { days: String(m.this_week_days), target: String(m.this_week_target ?? "?") })}</span>
                        {m.role !== "member" ? ` · ${ROLE_NAME[m.role] ? t(ROLE_NAME[m.role]) : m.role}` : ""}
                      </>
                    }
                    right={
                      <span className="flex items-center gap-2">
                        <span className="num flex items-center gap-1 text-sm font-semibold">
                          <Fire size={16} weight="fill" className="text-flame" />
                          {m.current_streak ?? 0}
                        </span>
                        {manager && m.id !== me.user.id && m.role !== "owner" && <MemberMenu groupId={id} member={m} isOwner={group.my_role === "owner"} coaching={group.kind === "coaching"} onDone={() => void g.refetch()} />}
                      </span>
                    }
                  />
                ))}
              </div>
            )}
            {tab === "activity" && (
              <div className="space-y-3">
                {(feed.data?.pages.flatMap((p) => p.events) ?? []).map((e) => (
                  <FeedCard key={e.id} e={e} />
                ))}
                {feed.data && feed.data.pages[0].events.length === 0 && <p className="text-muted">{t("social.profile.nothingShared")}</p>}
                {feed.hasNextPage && (
                  <button type="button" className="btn btn-secondary w-full" onClick={() => void feed.fetchNextPage()}>
                    {t("social.older")}
                  </button>
                )}
              </div>
            )}
            {tab === "challenges" && (
              <div className="space-y-3">
                <button type="button" className="btn btn-primary w-full" onClick={() => setNewChallenge(true)}>
                  <Trophy size={18} /> {t("social.challenges.newGroup")}
                </button>
                {(challenges.data ?? []).filter((c) => c.group_id === id).map((c) => (
                  <ChallengeCard key={c.id} c={c} />
                ))}
              </div>
            )}
            {tab === "coach" &&
              (coach.data?.members.length === 0 ? (
                <p className="text-muted">{t("social.group.noneSharing")}</p>
              ) : (
                <div className="space-y-3">
                  {(coach.data?.members ?? []).map((m) => (
                    <div key={m.id} className="card p-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={m.display_name ?? m.handle} hue={m.avatar_hue} />
                        <div className="min-w-0 flex-1">
                          <Link to={`/u/${m.handle}`} className="font-semibold hover:underline">{m.display_name ?? `@${m.handle}`}</Link>
                          <p className="num text-sm text-dim">
                            {t("social.group.coachLine", { days: String(m.this_week_days), target: String(m.this_week_target), pct: String(m.consistency) })}
                          </p>
                        </div>
                        {m.at_risk && (
                          <span className="chip chip-flame">
                            <WarningCircle size={14} /> {t("social.group.atRisk")}
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex gap-[3px]" aria-label={t("social.group.last8")}>
                        {m.weeks.map((w) => (
                          <span key={w.week_start} className={`week-mark is-${w.status} h-5 flex-1`} title={`${fmtMonthDay(w.week_start)}: ${w.days}/${w.target}`} />
                        ))}
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 rounded-md bg-surface-2 px-3 py-2 text-sm">
                        <span className="min-w-0 truncate">
                          {m.plan ? (
                            <>
                              {rich("social.group.planLine", { plan: () => <strong>{m.plan!.name}</strong> }, { week: String(m.plan.week), weeks: String(m.plan.weeks), done: String(m.plan.done), due: String(m.plan.due) })}
                              {m.plan.from_this_coach ? ` · ${t("social.group.yourSuggestion")}` : ""}
                            </>
                          ) : (
                            <span className="text-dim">{t("social.group.noPlan")}</span>
                          )}
                        </span>
                        <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => setSuggestFor(m)}>
                          {t("social.group.suggest")}
                        </button>
                      </div>
                      <ul className="mt-3 space-y-1.5 text-sm">
                        {m.recent.slice(0, 5).map((r) => (
                          <li key={r.id} className="flex items-center gap-2 text-muted">
                            <DisciplineIcon id={r.discipline} size={16} />
                            <span className="w-14 text-dim">{fmtMonthDay(r.date)}</span>
                            <span className="num truncate">{[r.title, duration(r.duration_sec), distance(r.distance_m, me.profile.distance_unit), r.sets ? t("social.group.sets", { count: String(r.sets) }) : "", r.feel ? t("social.group.felt", { feel: String(r.feel) }) : ""].filter(Boolean).join(" · ")}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ))}
          </div>

          <SuggestPlanSheet groupId={id} member={suggestFor} onClose={() => setSuggestFor(null)} />

          <Sheet open={menu} onClose={() => setMenu(false)} title={group.name}>
            <div className="-mx-2 flex flex-col">
              {manager && (
                <button type="button" className="press rounded-md px-3 py-3.5 text-left font-medium hover:bg-surface-2" onClick={() => { setMenu(false); setEditing(true); }}>
                  {t("social.group.edit")}
                </button>
              )}
              {group.my_role !== "owner" && (
                <button type="button" className="press rounded-md px-3 py-3.5 text-left font-medium hover:bg-surface-2" onClick={() => void leave()}>
                  {t("social.group.leave")}
                </button>
              )}
              {!manager && (
                <button type="button" className="press rounded-md px-3 py-3.5 text-left font-medium hover:bg-surface-2" onClick={() => { setMenu(false); setReport(true); }}>
                  {t("social.group.report")}
                </button>
              )}
              {group.my_role === "owner" && (
                <button type="button" className="press rounded-md px-3 py-3.5 text-left font-medium text-danger hover:bg-surface-2" onClick={() => void remove()}>
                  {t("social.group.delete")}
                </button>
              )}
            </div>
          </Sheet>
          <EditGroup open={editing} group={group} onClose={() => setEditing(false)} onSaved={() => void g.refetch()} />
          <ReportSheet open={report} onClose={() => setReport(false)} target={{ type: "group", id, label: group.name }} />
          <NewChallengeSheet open={newChallenge} groupId={id} onClose={() => setNewChallenge(false)} />
        </>
      )}
      {confirmSheet}
    </div>
  );
}

function MemberMenu({ groupId, member, isOwner, coaching, onDone }: { groupId: string; member: Person & { role: string }; isOwner: boolean; coaching: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setOpen(false);
    try {
      await fn();
      onDone();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const roles = [...(isOwner ? ["admin"] : []), ...(coaching ? ["coach"] : []), "member"].filter((r) => r !== member.role);
  return (
    <>
      <button type="button" className="btn btn-ghost btn-icon btn-sm text-dim" aria-label={t("social.group.manage", { handle: member.handle })} onClick={() => setOpen(true)}>
        <DotsThreeVertical size={18} weight="bold" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`@${member.handle}`}>
        <div className="-mx-2 flex flex-col">
          {roles.map((r) => (
            <button key={r} type="button" className="press rounded-md px-3 py-3.5 text-left font-medium hover:bg-surface-2" onClick={() => void run(() => api(`/groups/${groupId}/members/${member.id}`, { method: "PATCH", body: { role: r } }))}>
              {t(MAKE_ROLE[r])}
            </button>
          ))}
          {isOwner && (
            <button type="button" className="press rounded-md px-3 py-3.5 text-left font-medium hover:bg-surface-2" onClick={() => void run(() => api(`/groups/${groupId}/members/${member.id}`, { method: "PATCH", body: { role: "owner" } }))}>
              {t("social.group.handOver")}
            </button>
          )}
          <button type="button" className="press rounded-md px-3 py-3.5 text-left font-medium text-danger hover:bg-surface-2" onClick={() => void run(() => api(`/groups/${groupId}/members/${member.id}`, { method: "DELETE" }))}>
            {t("social.group.removeMember")}
          </button>
        </div>
      </Sheet>
    </>
  );
}

function EditGroup({ open, group, onClose, onSaved }: { open: boolean; group: Group; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? "");
  const save = async () => {
    try {
      await api(`/groups/${group.id}`, { method: "PATCH", body: { name, description: description || null } });
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("social.group.editTitle")} footer={<button type="button" className="btn btn-primary w-full" onClick={save}>{t("social.group.save")}</button>}>
      <div className="space-y-4">
        <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label={t("social.groups.name")} />
        <textarea className="input" value={description} maxLength={280} onChange={(e) => setDescription(e.target.value)} aria-label={t("social.group.description")} />
      </div>
    </Sheet>
  );
}

/** The crew's shared streak. A week counts when enough members keep their
 * own; paused members sit it out. Same rules for everyone looking. */
function GroupStreak({ group, onThreshold }: { group: Group; onThreshold: (v: number) => void }) {
  const st = group.streak!;
  const manager = group.my_role === "owner" || group.my_role === "admin";
  const needed = st.this_week ? Math.ceil((st.threshold / 100) * st.this_week.counted) : 0;
  return (
    <section className="card mb-5 p-4" aria-labelledby="group-streak">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="group-streak" className="font-semibold">
            {t("social.group.streak")}
          </h2>
          <p className="text-sm text-dim">
            {st.threshold === 100 ? t("social.group.ruleAll") : t("social.group.rule", { pct: String(st.threshold) })}
          </p>
        </div>
        <p className="num flex items-center gap-1 text-2xl font-semibold tracking-tight" aria-label={t("social.group.streakLabel", { count: String(st.current) })}>
          <Fire size={20} weight="fill" className="text-flame" aria-hidden />
          {st.current}
        </p>
      </div>
      <div className="mt-3">
        <WeekStrip weeks={st.weeks} label={t("social.group.weeks")} />
      </div>
      {st.this_week && st.this_week.counted > 0 && (
        <p className="mt-3 text-sm text-muted">
          {st.this_week.kept < needed
            ? t("social.group.weekToGo", { kept: String(st.this_week.kept), counted: String(st.this_week.counted), left: String(needed - st.this_week.kept), best: String(st.longest) })
            : t("social.group.weekSecured", { kept: String(st.this_week.kept), counted: String(st.this_week.counted), best: String(st.longest) })}
        </p>
      )}
      {manager && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
          <label htmlFor="grp-threshold" className="text-sm text-muted">
            {t("social.group.countsWhen")}
          </label>
          <select id="grp-threshold" className="input h-10 min-h-0 w-36" value={st.threshold} onChange={(e) => onThreshold(Number(e.target.value))}>
            {[50, 60, 75, 90, 100].map((v) => (
              <option key={v} value={v}>
                {v === 100 ? t("social.group.everyone") : t("social.group.keepIt", { pct: String(v) })}
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}

/** A coach suggests a plan; it lands in the member's plans, unstarted. */
function SuggestPlanSheet({ groupId, member, onClose }: { groupId: string; member: CoachMember | null; onClose: () => void }) {
  const templates = useQuery({ queryKey: ["plan-templates"], queryFn: () => api<PlanTemplate[]>("/plans/templates"), enabled: member !== null, staleTime: Infinity });
  const mine = useQuery({ queryKey: ["plans"], queryFn: () => api<PlanSummary[]>("/plans"), enabled: member !== null });
  const [choice, setChoice] = useState("tpl:plan-two-a-week");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!member) return;
    setBusy(true);
    try {
      const plan = choice.startsWith("tpl:") ? { plan_template_id: choice.slice(4) } : { plan_id: choice.slice(5) };
      await api(`/groups/${groupId}/members/${member.id}/plan`, { body: { ...plan, note: note.trim() || null } });
      toast.success(t("social.group.suggested", { name: member.display_name ?? `@${member.handle}` }), { body: t("social.group.suggestedBody") });
      setNote("");
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={member !== null} onClose={onClose} title={member ? t("social.group.planFor", { name: member.display_name ?? `@${member.handle}` }) : ""}>
      {member && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <div>
            <label className="field-label" htmlFor="sp-plan">{t("social.group.plan")}</label>
            <select id="sp-plan" className="input" value={choice} onChange={(e) => setChoice(e.target.value)}>
              <optgroup label={t("social.challenges.templates")}>
                {(templates.data ?? []).map((tpl) => (
                  <option key={tpl.id} value={`tpl:${tpl.id}`}>{t("social.challenges.planOption", { name: tpl.name, count: String(tpl.weeks_count) })}</option>
                ))}
              </optgroup>
              {(mine.data ?? []).length > 0 && (
                <optgroup label={t("social.challenges.yourPlans")}>
                  {(mine.data ?? []).map((p) => (
                    <option key={p.id} value={`mine:${p.id}`}>{t("social.challenges.planOption", { name: p.name, count: String(p.weeks_count) })}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <Field label={t("social.group.note")} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("social.group.notePlaceholder")} />
          <p className="text-sm text-dim">{t("social.group.suggestHint")}</p>
          <button className="btn btn-primary w-full" disabled={busy}>
            {t("social.group.sendSuggestion")}
          </button>
        </form>
      )}
    </Sheet>
  );
}

interface Announcement {
  id: string;
  body: string;
  pinned: boolean;
  created_at: string;
  author: Person | null;
}

/** Notes from the group's owner and admins. Members read; nobody replies,
 * so there is nothing between members to moderate. */
function Announcements({ groupId, manager }: { groupId: string; manager: boolean }) {
  const q = useQuery({ queryKey: ["announcements", groupId], queryFn: () => api<Announcement[]>(`/groups/${groupId}/announcements`) });
  const [draft, setDraft] = useState<{ body: string; pinned: boolean } | null>(null);
  const [all, setAll] = useState(false);
  const [confirmSheet, ask] = useConfirm();
  const items = q.data ?? [];
  if (!manager && items.length === 0) return null;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["announcements", groupId] });
  const post = async () => {
    if (!draft) return;
    try {
      await api(`/groups/${groupId}/announcements`, { body: { body: draft.body.trim(), pinned: draft.pinned } });
      setDraft(null);
      toast.success(t("social.group.posted"), { body: t("social.group.postedBody") });
      await refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const remove = async (a: Announcement) => {
    if (!(await ask({ title: t("social.group.removeAnnouncementTitle"), confirm: t("social.post.remove"), danger: true }))) return;
    try {
      await api(`/groups/${groupId}/announcements/${a.id}`, { method: "DELETE" });
      await refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const shown = all ? items : items.slice(0, 2);
  return (
    <section className="card mb-5 p-4" aria-labelledby="announcements">
      <div className="flex items-center justify-between gap-3">
        <h2 id="announcements" className="flex items-center gap-2 font-semibold">
          <Megaphone size={18} aria-hidden /> {t("social.group.announcements")}
        </h2>
        {manager && !draft && (
          <button type="button" className="text-sm font-semibold text-accent-text" onClick={() => setDraft({ body: "", pinned: false })}>
            {t("social.group.post")}
          </button>
        )}
      </div>
      {draft && (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void post();
          }}
        >
          <textarea className="input" rows={3} maxLength={500} required value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} aria-label={t("social.group.announcement")} placeholder={t("social.group.announcementPlaceholder")} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.pinned} onChange={(e) => setDraft({ ...draft, pinned: e.target.checked })} /> {t("social.group.pin")}
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary flex-1" onClick={() => setDraft(null)}>{t("social.group.cancel")}</button>
            <button className="btn btn-primary flex-1" disabled={!draft.body.trim()}>{t("social.group.postAll")}</button>
          </div>
        </form>
      )}
      {items.length === 0 && !draft && <p className="mt-2 text-sm text-dim">{t("social.group.postHint")}</p>}
      <ul className="mt-2 divide-y divide-line">
        {shown.map((a) => (
          <li key={a.id} className="py-2.5">
            <p className="whitespace-pre-wrap">{a.body}</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-dim">
              {a.pinned && (
                <>
                  <PushPin size={12} weight="fill" aria-hidden /> {t("social.group.pinned")}{" "}
                </>
              )}
              {a.author ? `@${a.author.handle}` : t("social.group.formerAdmin")} · {fmtMonthDay(a.created_at.slice(0, 10))}
              {manager && (
                <button type="button" className="ml-auto rounded p-1 hover:bg-surface-2" aria-label={t("social.group.removeAnnouncement")} onClick={() => void remove(a)}>
                  <Trash size={14} />
                </button>
              )}
            </p>
          </li>
        ))}
      </ul>
      {items.length > 2 && (
        <button type="button" className="mt-1 text-sm font-semibold text-accent-text" onClick={() => setAll(!all)}>
          {all ? t("social.group.showFewer") : t("social.group.showAll", { count: String(items.length) })}
        </button>
      )}
      {confirmSheet}
    </section>
  );
}
