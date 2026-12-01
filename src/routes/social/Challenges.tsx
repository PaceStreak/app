import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { CaretRight, Plus, Trophy } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Empty, ErrorState, Loading, Section, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { addDays, daysBetween, fmtMonthDay, localToday } from "../../lib/dates";
import { t, type MessageKey } from "../../lib/i18n";
import { queryClient, useLibrary } from "../../lib/queries";
import { useMe } from "../../lib/session";
import type { Challenge, PlanSummary, PlanTemplate } from "../../lib/types";
import { SocialGate, SocialHeader } from "./SocialNav";

export function ChallengeCard({ c }: { c: Challenge }) {
  const me = useMe();
  const today = localToday(me.profile.timezone);
  const total = daysBetween(c.starts_on, c.ends_on) + 1;
  const elapsed = Math.max(0, Math.min(total, daysBetween(c.starts_on, today) + 1));
  return (
    <Link to={`/challenges/${c.id}`} className="press card block p-4 hover:border-line-lit">
      <div className="flex items-start gap-3">
        <span className={`grid size-11 shrink-0 place-items-center rounded-md ${c.status === "live" ? "bg-accent text-accent-ink" : "bg-surface-2 text-muted"}`}>
          <Trophy size={22} weight="fill" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{c.title}</p>
          <p className="text-sm text-dim">
            {c.status === "upcoming" ? t("social.challenges.starts", { date: fmtMonthDay(c.starts_on) }) : c.status === "live" ? t("social.challenges.daysLeft", { count: String(total - elapsed + 1) }) : t("social.challenges.ended", { date: fmtMonthDay(c.ends_on) })}
            {c.participants ? ` · ${t("social.challenges.participants", { count: String(c.participants) })}` : ""}
            {c.joined ? "" : ` · ${t("social.challenges.notJoined")}`}
          </p>
        </div>
        <CaretRight size={16} className="mt-1 text-dim" />
      </div>
      {c.status === "live" && (
        <div className="mt-3 h-1.5 rounded-full bg-surface-3" aria-hidden>
          <div className="h-full rounded-full bg-[var(--chart)]" style={{ width: `${(elapsed / total) * 100}%` }} />
        </div>
      )}
    </Link>
  );
}

export default function Challenges() {
  const q = useQuery({ queryKey: ["challenges"], queryFn: () => { return api<Challenge[]>("/challenges"); } });
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const live = (q.data ?? []).filter((c) => c.status !== "finished");
  const done = (q.data ?? []).filter((c) => c.status === "finished");
  return (
    <div>
      <SocialHeader
        title={t("social.nav.challenges")}
        action={
          <button type="button" className="btn btn-ghost btn-icon" aria-label={t("social.challenges.new")} onClick={() => setCreating(true)}>
            <Plus size={22} />
          </button>
        }
      />
      <SocialGate>
        <p className="mb-5 text-[0.95rem] text-muted">{t("social.challenges.intro")}</p>
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Loading />
        ) : q.data.length === 0 ? (
          <Empty
            icon={<Trophy size={26} />}
            title={t("social.challenges.emptyTitle")}
            body={t("social.challenges.emptyBody")}
            action={
              <div className="flex gap-2">
                <button type="button" className="btn btn-secondary" onClick={() => setJoining(true)}>{t("social.challenges.joinCode")}</button>
                <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>{t("social.challenges.new")}</button>
              </div>
            }
          />
        ) : (
          <>
            <div className="space-y-3">
              {live.map((c) => (
                <ChallengeCard key={c.id} c={c} />
              ))}
            </div>
            <button type="button" className="btn btn-secondary mt-4 w-full" onClick={() => setJoining(true)}>
              {t("social.groups.joinCode")}
            </button>
            {done.length > 0 && (
              <Section title={t("social.challenges.finished")}>
                <div className="space-y-3">
                  {done.map((c) => (
                    <ChallengeCard key={c.id} c={c} />
                  ))}
                </div>
              </Section>
            )}
          </>
        )}
      </SocialGate>
      <NewChallengeSheet open={creating} onClose={() => setCreating(false)} />
      <JoinSheet open={joining} onClose={() => setJoining(false)} />
    </div>
  );
}

const SCORING: Record<Challenge["kind"], MessageKey> = {
  active_days: "social.challenges.scoreActiveDays",
  weekly_target: "social.challenges.scoreWeeklyTarget",
  plan_sessions: "social.challenges.scorePlanSessions",
};

/**
 * Join by code in two steps: look the code up first (GET
 * /challenges/code/:code) and show what it is - title, dates, how it is
 * scored - so nobody joins something they didn't mean to from a mistyped or
 * forwarded code.
 */
function JoinSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<Challenge | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setPreview(null);
    setCode("");
    onClose();
  };
  const lookUp = async () => {
    setBusy(true);
    try {
      setPreview(await api<Challenge>(`/challenges/code/${encodeURIComponent(code)}`));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const join = async () => {
    setBusy(true);
    try {
      const res = await api<{ id: string }>("/challenges/join", { body: { code } });
      await queryClient.invalidateQueries({ queryKey: ["challenges"] });
      close();
      navigate(`/challenges/${res.id}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const finished = preview?.status === "finished";
  const footer = !preview ? (
    <button type="button" className="btn btn-primary w-full" disabled={code.length < 4 || busy} onClick={() => void lookUp()}>
      {busy ? t("social.challenges.lookingUp") : t("social.challenges.lookUp")}
    </button>
  ) : (
    <>
      <button type="button" className="btn btn-secondary flex-1" onClick={() => setPreview(null)}>
        {t("social.challenges.anotherCode")}
      </button>
      {preview.is_creator ? (
        <button type="button" className="btn btn-primary flex-1" onClick={() => { close(); navigate(`/challenges/${preview.id}`); }}>
          {t("social.challenges.open")}
        </button>
      ) : (
        <button type="button" className="btn btn-primary flex-1" disabled={finished || busy} onClick={() => void join()}>
          {t("social.groups.join")}
        </button>
      )}
    </>
  );
  return (
    <Sheet open={open} onClose={close} title={t("social.challenges.joinTitle")} footer={footer}>
      {!preview ? (
        <input
          className="input num tracking-[0.2em] lowercase"
          placeholder={t("social.challenges.code")}
          value={code}
          onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && code.length >= 4) void lookUp();
          }}
          aria-label={t("social.challenges.codeLabel")}
          autoCapitalize="none"
        />
      ) : (
        <div className="space-y-3" aria-live="polite">
          <div className="card p-4">
            <p className="font-semibold">{preview.title}</p>
            <p className="text-sm text-dim">
              {t("social.challenges.range", { start: fmtMonthDay(preview.starts_on), end: fmtMonthDay(preview.ends_on) })}
              {" · "}
              {preview.status === "upcoming" ? t("social.challenges.notStarted") : preview.status === "live" ? t("social.challenges.running") : t("social.challenges.isFinished")}
            </p>
            {preview.description && <p className="mt-2 text-sm text-muted">{preview.description}</p>}
          </div>
          <p className="text-sm text-muted">
            {preview.kind === "plan_sessions" && preview.plan_name ? `${t("social.challenges.thePlanIs", { name: preview.plan_name })} ` : ""}
            {t(SCORING[preview.kind])}
          </p>
          {preview.is_creator ? (
            <p className="text-sm text-dim">{t("social.challenges.yours")}</p>
          ) : finished ? (
            <p className="text-sm text-dim">{t("social.challenges.cantJoin")}</p>
          ) : (
            <p className="text-sm text-dim">{t("social.challenges.joinNote")}</p>
          )}
        </div>
      )}
    </Sheet>
  );
}

export function NewChallengeSheet({ open, onClose, groupId }: { open: boolean; onClose: () => void; groupId?: string }) {
  const me = useMe();
  const lib = useLibrary();
  const navigate = useNavigate();
  const today = localToday(me.profile.timezone);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"active_days" | "weekly_target" | "plan_sessions">("active_days");
  const [planChoice, setPlanChoice] = useState("tpl:plan-two-a-week");
  const templates = useQuery({ queryKey: ["plan-templates"], queryFn: () => { return api<PlanTemplate[]>("/plans/templates"); }, enabled: open && kind === "plan_sessions", staleTime: Infinity });
  const myPlans = useQuery({ queryKey: ["plans"], queryFn: () => { return api<PlanSummary[]>("/plans"); }, enabled: open && kind === "plan_sessions" });
  const [length, setLength] = useState(14);
  const [target, setTarget] = useState("10");
  const [disciplines, setDisciplines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const plan = kind === "plan_sessions" ? (planChoice.startsWith("tpl:") ? { plan_template_id: planChoice.slice(4) } : { plan_id: planChoice.slice(5) }) : {};
      const planName =
        kind === "plan_sessions"
          ? planChoice.startsWith("tpl:")
            ? templates.data?.find((tpl) => `tpl:${tpl.id}` === planChoice)?.name
            : myPlans.data?.find((p) => `mine:${p.id}` === planChoice)?.name
          : null;
      const c = await api<Challenge>("/challenges", {
        body: {
          title: title || (kind === "active_days" ? t("social.challenges.defaultDays", { days: target || String(length), length: String(length) }) : kind === "plan_sessions" ? t("social.challenges.defaultPlan", { plan: planName ?? t("social.challenges.onePlan") }) : t("social.challenges.defaultWeeks")),
          kind,
          target: kind === "plan_sessions" ? null : target ? Number(target) : null,
          disciplines: kind === "plan_sessions" ? [] : disciplines,
          starts_on: today,
          ends_on: addDays(today, length - 1),
          group_id: groupId ?? null,
          ...plan,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["challenges"] });
      onClose();
      navigate(`/challenges/${c.id}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={groupId ? t("social.challenges.newGroup") : t("social.challenges.new")} footer={<button type="button" className="btn btn-primary w-full" disabled={busy} onClick={create}>{t("social.challenges.start")}</button>}>
      <div className="space-y-5">
        <input className="input" placeholder={t("social.challenges.namePlaceholder")} maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} aria-label={t("social.challenges.name")} />
        <div>
          <p className="field-label">{t("social.challenges.whatCounts")}</p>
          <Segmented label={t("social.challenges.scoring")} value={kind} onChange={setKind} options={[{ value: "active_days", label: t("social.challenges.activeDays") }, { value: "weekly_target", label: t("social.challenges.keptWeeks") }, { value: "plan_sessions", label: t("social.challenges.onePlan") }]} />
          <p className="field-hint">
            {kind === "active_days"
              ? t("social.challenges.scoreActiveDays")
              : kind === "weekly_target"
                ? t("social.challenges.scoreWeeklyTarget")
                : t("social.challenges.planHint")}
          </p>
        </div>
        {kind === "plan_sessions" && (
          <div>
            <label className="field-label" htmlFor="c-plan">{t("social.challenges.thePlan")}</label>
            <select id="c-plan" className="input" value={planChoice} onChange={(e) => setPlanChoice(e.target.value)}>
              <optgroup label={t("social.challenges.templates")}>
                {(templates.data ?? []).map((tpl) => (
                  <option key={tpl.id} value={`tpl:${tpl.id}`}>{t("social.challenges.planOption", { name: tpl.name, count: String(tpl.weeks_count) })}</option>
                ))}
              </optgroup>
              {(myPlans.data ?? []).length > 0 && (
                <optgroup label={t("social.challenges.yourPlans")}>
                  {(myPlans.data ?? []).map((p) => (
                    <option key={p.id} value={`mine:${p.id}`}>{t("social.challenges.planOption", { name: p.name, count: String(p.weeks_count) })}</option>
                  ))}
                </optgroup>
              )}
            </select>
            <p className="field-hint">{t("social.challenges.planNote")}</p>
          </div>
        )}
        {kind !== "plan_sessions" && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="field-label" htmlFor="c-len">{t("social.challenges.length")}</label>
            <select id="c-len" className="input" value={length} onChange={(e) => setLength(Number(e.target.value))}>
              {[7, 14, 21, 28, 30, 42, 60, 90].map((d) => (
                <option key={d} value={d}>{t("social.challenges.days", { count: String(d) })}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="c-target">{t("social.challenges.finishLine")}</label>
            <input id="c-target" className="input num" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value.replace(/\D/g, ""))} />
          </div>
        </div>
        )}
        {kind !== "plan_sessions" && (
        <div>
          <p className="field-label">{t("social.challenges.activities")}</p>
          <div className="flex flex-wrap gap-2">
            {lib?.lib.disciplines.map((d) => {
              const on = disciplines.includes(d.id);
              return (
                <button key={d.id} type="button" aria-pressed={on} className={`chip h-8 ${on ? "chip-accent" : ""}`} onClick={() => setDisciplines(on ? disciplines.filter((x) => x !== d.id) : [...disciplines, d.id])}>
                  {d.name}
                </button>
              );
            })}
          </div>
        </div>
        )}
        <p className="text-sm text-dim">{t("social.challenges.startsToday")}</p>
      </div>
    </Sheet>
  );
}
