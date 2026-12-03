import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { DisciplineIcon } from "../components/icons";
import { Check, Globe, Lock, UsersThree } from "../components/phosphor";
import { toast } from "../components/toast";
import { Field, Segmented } from "../components/ui";
import { api, errorText } from "../lib/api";
import { browserTimezone } from "../lib/dates";
import { t } from "../lib/i18n";
import { rich } from "../lib/i18n-rich";
import { useHabitCatalog, useLibrary } from "../lib/queries";
import { useSession } from "../lib/session";
import type { Me, Visibility } from "../lib/types";

const STEPS = ["name", "age", "train", "habits", "privacy"] as const;
const year = new Date().getFullYear();

function guessUnits(): { weight: "kg" | "lb"; distance: "km" | "mi" } {
  const region = (navigator.language.split("-")[1] ?? "").toUpperCase();
  return ["US", "LR", "MM"].includes(region) ? { weight: "lb", distance: "mi" } : { weight: "kg", distance: "km" };
}

export default function Welcome() {
  const { me, setMe, signOut } = useSession();
  const library = useLibrary();
  const catalog = useHabitCatalog();
  const [habitIds, setHabitIds] = useState<string[]>([]);
  const navigate = useNavigate();
  const units = guessUnits();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  // Until they type in Handle themselves, it follows the name.
  const [handleEdited, setHandleEdited] = useState(false);
  const [handleState, setHandleState] = useState<{ ok: boolean; reason?: string | null } | null>(null);
  const [birthYear, setBirthYear] = useState("");
  const [terms, setTerms] = useState(false);
  const [disciplines, setDisciplines] = useState<string[]>([]);
  const [separate, setSeparate] = useState(false);
  const [target, setTarget] = useState(3);
  const [weekStart, setWeekStart] = useState(new Intl.Locale(navigator.language).maximize().region === "US" ? 6 : 0);
  const [weightUnit, setWeightUnit] = useState(units.weight);
  const [distanceUnit, setDistanceUnit] = useState(units.distance);
  const [visibility, setVisibility] = useState<Visibility>("followers");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What a failed Start already did, so starting again doesn't repeat it: a second "Running" streak, a habit twice.
  const made = useRef({ onboarded: false, chains: new Set<string>(), habits: new Set<string>() });

  const age = birthYear.length === 4 ? year - Number(birthYear) : null;
  const tooYoung = age !== null && me && age < me.min_age;
  const teen = age !== null && me && age < me.social_min_age && !tooYoung;

  // Suggest a handle from the name, and check availability as they type.
  useEffect(() => {
    if (!handleEdited) setHandle(name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  useEffect(() => {
    if (handle.length < 3) {
      setHandleState(null);
      return;
    }
    const timer = setTimeout(() => {
      api<{ available: boolean; reason: string | null }>(`/handles/${encodeURIComponent(handle)}`)
        .then((r) => setHandleState({ ok: r.available, reason: r.reason }))
        .catch(() => setHandleState(null));
    }, 350);
    return () => clearTimeout(timer);
  }, [handle]);

  const canNext = [
    handle.length >= 3 && handleState?.ok !== false,
    Boolean(age && !tooYoung && terms),
    true,
    true,
    true,
  ][step];

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!made.current.onboarded) await api("/me/onboarding", {
        body: {
          handle,
          display_name: name || null,
          birth_year: Number(birthYear),
          accept_terms: terms,
          timezone: browserTimezone(),
          week_starts_on: weekStart,
          weight_unit: weightUnit,
          distance_unit: distanceUnit,
          weekly_target: target,
          visibility: teen ? "private" : visibility,
        },
      });
      made.current.onboarded = true;
      if (disciplines.length) {
        await api("/me/profile", { method: "PATCH", body: { favourite_disciplines: disciplines } }).catch(() => undefined);
      }
      if (separate) {
        for (const d of disciplines.slice(0, 5)) {
          if (made.current.chains.has(d)) continue;
          const disc = library?.discipline(d);
          await api("/chains", { body: { name: disc?.name ?? d, disciplines: [d], target: Math.max(1, Math.min(target, 3)) } }).then(
            () => made.current.chains.add(d),
            () => undefined,
          );
        }
      }
      const missed: string[] = [];
      for (const template_id of habitIds) {
        if (made.current.habits.has(template_id)) continue;
        await api("/habits", { body: { template_id } }).then(
          () => made.current.habits.add(template_id),
          () => missed.push(catalog.data?.templates.find((tpl) => tpl.id === template_id)?.name ?? template_id),
        );
      }
      setMe(await api<Me>("/me"));
      navigate("/", { replace: true });
      // The account is ready either way; a picked habit that couldn't be added is named, not dropped silently.
      if (missed.length) toast.error(t("welcome.habits.missed", { count: missed.length, names: missed.join(", ") }));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <main className="safe-top mx-auto flex min-h-[100dvh] w-full max-w-[460px] flex-col px-5 pb-8 lg:max-w-[560px] lg:justify-center">
      <div className="mt-6 flex items-center gap-2" aria-label={t("welcome.step", { step: String(step + 1), total: String(STEPS.length) })}>
        {STEPS.map((s, i) => (
          <span key={s} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= step ? "bg-accent" : "bg-surface-3"}`} />
        ))}
      </div>

      <div key={step} className="page-enter mt-10 flex-1">
        {step === 0 && (
          <>
            <h1 className="text-[2rem] leading-[1.1] font-semibold tracking-[-0.03em]">{t("welcome.name.title")}</h1>
            <p className="mt-3 text-muted">{t("welcome.name.subtitle")}</p>
            <div className="mt-8 space-y-5">
              <Field label={t("welcome.name.name")} value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" maxLength={50} autoFocus />
              <Field
                label={t("welcome.name.handle")}
                value={handle}
                onChange={(e) => {
                  setHandleEdited(true);
                  setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 30));
                }}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                trailing={handleState?.ok ? <Check size={18} className="text-accent-text" /> : undefined}
                error={handleState && !handleState.ok ? (handleState.reason ?? t("welcome.name.taken")) : null}
                hint={t("welcome.name.handleHint")}
              />
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h1 className="text-[2rem] leading-[1.1] font-semibold tracking-[-0.03em]">{t("welcome.age.title")}</h1>
            <p className="mt-3 text-muted">{t("welcome.age.subtitle")}</p>
            <div className="mt-8 space-y-5">
              <Field
                label={t("welcome.age.birthYear")}
                inputMode="numeric"
                value={birthYear}
                onChange={(e) => setBirthYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder={String(year - 30)}
                autoFocus
                error={tooYoung ? t("welcome.age.tooYoung", { age: String(me?.min_age) }) : null}
                hint={teen ? t("welcome.age.teen", { age: String(me?.social_min_age) }) : undefined}
              />
              <label className="flex cursor-pointer items-start gap-3 rounded-md bg-surface p-4">
                <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-1 size-5 accent-[var(--accent)]" />
                <span className="text-[0.95rem] text-muted">
                  {rich("welcome.age.agree", {
                    terms: (text) => <a className="text-ink underline" href="https://www.pacestreak.com/terms" target="_blank" rel="noopener">{text}</a>,
                    privacy: (text) => <a className="text-ink underline" href="https://www.pacestreak.com/privacy" target="_blank" rel="noopener">{text}</a>,
                  })}
                </span>
              </label>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="text-[2rem] leading-[1.1] font-semibold tracking-[-0.03em]">{t("welcome.train.title")}</h1>
            <p className="mt-3 text-muted">{t("welcome.train.subtitle")}</p>
            <div className="mt-6 grid grid-cols-3 gap-2">
              {library?.lib.disciplines.map((d) => {
                const on = disciplines.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setDisciplines(on ? disciplines.filter((x) => x !== d.id) : [...disciplines, d.id])}
                    className={`press flex flex-col items-center gap-2 rounded-md border px-2 py-3.5 text-sm font-medium ${on ? "border-transparent bg-accent text-accent-ink" : "border-line bg-surface text-muted"}`}
                  >
                    <DisciplineIcon id={d.id} size={24} weight={on ? "fill" : "regular"} />
                    {d.name}
                  </button>
                );
              }) ?? <div className="skeleton col-span-3 h-40" />}
            </div>

            <div className="card mt-6 p-5">
              <p className="field-label">{t("welcome.train.days")}</p>
              <div className="flex items-center justify-between gap-4">
                <p className="num text-5xl font-semibold tracking-tight">{target}</p>
                <div className="flex gap-2">
                  <button type="button" className="btn btn-secondary btn-icon" aria-label={t("welcome.train.fewer")} onClick={() => setTarget(Math.max(1, target - 1))}>−</button>
                  <button type="button" className="btn btn-secondary btn-icon" aria-label={t("welcome.train.more")} onClick={() => setTarget(Math.min(7, target + 1))}>+</button>
                </div>
              </div>
              <p className="mt-2 text-sm text-muted">
                {target === 7 ? t("welcome.train.everyDay") : t("welcome.train.rest", { count: 7 - target })}
              </p>
              <div className="mt-5">
                <p className="field-label">{t("welcome.train.weekStart")}</p>
                <Segmented label={t("welcome.train.weekStartLabel")} value={weekStart} onChange={setWeekStart} options={[{ value: 0, label: t("welcome.train.monday") }, { value: 6, label: t("welcome.train.sunday") }]} />
              </div>
            </div>

            {disciplines.length > 1 && (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-md bg-surface p-4">
                <input type="checkbox" checked={separate} onChange={(e) => setSeparate(e.target.checked)} className="mt-1 size-5 accent-[var(--accent)]" />
                <span className="text-[0.95rem] text-muted">
                  {t("welcome.train.separate")}
                </span>
              </label>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <h1 className="text-[2rem] leading-[1.1] font-semibold tracking-[-0.03em]">{t("welcome.habits.title")}</h1>
            <p className="mt-3 text-muted">{t("welcome.habits.subtitle")}</p>
            <div className="mt-6 grid grid-cols-2 gap-2">
              {(catalog.data?.templates ?? []).slice(0, 12).map((tpl) => {
                const on = habitIds.includes(tpl.id);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setHabitIds(on ? habitIds.filter((x) => x !== tpl.id) : [...habitIds, tpl.id])}
                    className={`press flex items-center gap-2.5 rounded-md border px-3 py-3 text-left text-sm font-medium ${on ? "border-transparent bg-accent text-accent-ink" : "border-line bg-surface text-muted"}`}
                  >
                    <span aria-hidden className="text-lg">{tpl.emoji}</span>
                    <span className="min-w-0 flex-1 leading-tight">{tpl.name}</span>
                    {on && <Check size={16} weight="bold" />}
                  </button>
                );
              })}
              {!catalog.data && <div className="skeleton col-span-2 h-40" />}
            </div>
            <p className="field-hint">{habitIds.length ? t("welcome.habits.picked", { count: String(habitIds.length) }) : t("welcome.habits.none")}</p>
          </>
        )}

        {step === 4 && (
          <>
            <h1 className="text-[2rem] leading-[1.1] font-semibold tracking-[-0.03em]">{t("welcome.privacy.title")}</h1>
            <p className="mt-3 text-muted">{t("welcome.privacy.subtitle")}</p>
            <div className="mt-8 space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="field-label">{t("welcome.privacy.weight")}</p>
                  <Segmented label={t("welcome.privacy.weightUnit")} value={weightUnit} onChange={setWeightUnit} options={[{ value: "kg", label: "kg" }, { value: "lb", label: "lb" }]} />
                </div>
                <div>
                  <p className="field-label">{t("welcome.privacy.distance")}</p>
                  <Segmented label={t("welcome.privacy.distanceUnit")} value={distanceUnit} onChange={setDistanceUnit} options={[{ value: "km", label: "km" }, { value: "mi", label: "mi" }]} />
                </div>
              </div>
              {teen ? (
                <p className="rounded-md bg-surface p-4 text-[0.95rem] text-muted">{t("welcome.privacy.teen")}</p>
              ) : (
                <fieldset>
                  <legend className="field-label">{t("welcome.privacy.who")}</legend>
                  <div className="space-y-2">
                    {[
                      { v: "followers" as const, icon: UsersThree, title: t("welcome.privacy.followers"), body: t("welcome.privacy.followersBody") },
                      { v: "public" as const, icon: Globe, title: t("welcome.privacy.public"), body: t("welcome.privacy.publicBody") },
                      { v: "private" as const, icon: Lock, title: t("welcome.privacy.private"), body: t("welcome.privacy.privateBody") },
                    ].map((o) => (
                      <label key={o.v} className={`press flex cursor-pointer items-start gap-3 rounded-md border p-4 ${visibility === o.v ? "border-accent-text bg-accent-soft" : "border-line bg-surface"}`}>
                        <input type="radio" name="visibility" className="sr-only" checked={visibility === o.v} onChange={() => setVisibility(o.v)} />
                        <o.icon size={22} className="mt-0.5 shrink-0" />
                        <span>
                          <span className="block font-semibold">{o.title}</span>
                          <span className="block text-sm text-muted">{o.body}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  <p className="field-hint">{t("welcome.privacy.hint")}</p>
                </fieldset>
              )}
              {error && <p className="field-error" role="alert">{error}</p>}
            </div>
          </>
        )}
      </div>

      <div className="mt-10 flex gap-3">
        {step > 0 ? (
          <button type="button" className="btn btn-secondary" onClick={() => setStep(step - 1)}>
            {t("common.back")}
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
            {t("welcome.signOut")}
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary flex-1"
          disabled={!canNext || busy}
          onClick={() => (step < STEPS.length - 1 ? setStep(step + 1) : void finish())}
        >
          {step < STEPS.length - 1 ? t("welcome.continue") : busy ? t("welcome.busy") : t("welcome.start")}
        </button>
      </div>
    </main>
  );
}
