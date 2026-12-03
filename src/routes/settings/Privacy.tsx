import { useQuery } from "@tanstack/react-query";
import { Globe, Lock, UsersThree } from "../../components/phosphor";
import { PersonRow } from "../../components/social";
import { toast } from "../../components/toast";
import { Banner, Section, Switch } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { useMe } from "../../lib/session";
import type { Person, Visibility } from "../../lib/types";
import { useProfilePatch } from "./useProfilePatch";
import { t } from "../../lib/i18n";

export function Privacy() {
  const me = useMe();
  const save = useProfilePatch();
  const blocks = useQuery({ queryKey: ["blocks"], queryFn: () => api<Person[]>("/me/blocks") });
  const p = me.profile;
  const options: { v: Visibility; icon: typeof Globe; title: string; body: string }[] = [
    { v: "followers", icon: UsersThree, title: t("settings.privacy.followers"), body: t("settings.privacy.followersBody") },
    { v: "public", icon: Globe, title: t("settings.privacy.public"), body: t("settings.privacy.publicBody") },
    { v: "private", icon: Lock, title: t("settings.privacy.private"), body: t("settings.privacy.privateBody") },
  ];
  return (
    <div>
      {!me.social_allowed && (
        <Banner icon={<Lock size={18} />}>
          {p.social_suspended ? t("settings.privacy.suspended") : t("settings.privacy.underAge", { age: String(me.social_min_age) })}
        </Banner>
      )}
      <Section title={t("settings.privacy.whoCanSee")} className="mt-0">
        <div className="space-y-2">
          {options.map((o) => (
            <label key={o.v} className={`press flex cursor-pointer items-start gap-3 rounded-md border p-4 ${p.visibility === o.v ? "border-accent-text bg-accent-soft" : "border-line bg-surface"} ${!me.social_allowed && o.v !== "private" ? "pointer-events-none opacity-50" : ""}`}>
              <input type="radio" name="vis" className="sr-only" checked={p.visibility === o.v} onChange={() => void save({ visibility: o.v }, t("settings.saved"))} disabled={!me.social_allowed && o.v !== "private"} />
              <o.icon size={22} className="mt-0.5 shrink-0" />
              <span>
                <span className="block font-semibold">{o.title}</span>
                <span className="block text-sm text-muted">{o.body}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="field-hint">{t("settings.privacy.neverShared")}</p>
      </Section>
      <Section>
        <div className="card divide-y divide-line">
          <Switch checked={p.sharing_paused} onChange={(v) => void save({ sharing_paused: v })} label={t("settings.privacy.pause")} description={t("settings.privacy.pauseBody")} disabled={!me.social_allowed} />
          <Switch checked={p.leaderboard_opt_in} onChange={(v) => void save({ leaderboard_opt_in: v })} label={t("settings.privacy.leaderboards")} description={t("settings.privacy.leaderboardsBody")} disabled={!me.social_allowed || !p.gamification_enabled} />
          <Switch
            checked={p.gamification_enabled}
            onChange={(v) => void save({ gamification_enabled: v }, v ? t("settings.privacy.gameOn") : t("settings.privacy.gameOff"))}
            label={t("settings.privacy.game")}
            description={t("settings.privacy.gameBody")}
          />
        </div>
      </Section>
      <Section title={t("settings.privacy.blocked")}>
        {blocks.data?.length ? (
          <div className="card divide-y divide-line">
            {blocks.data.map((b) => (
              <PersonRow key={b.id} p={b} right={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void api(`/people/${b.handle}/block`, { method: "DELETE" }).then(() => blocks.refetch(), (err) => toast.error(errorText(err)))}>{t("settings.privacy.unblock")}</button>} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-dim">{t("settings.privacy.noneBlocked")}</p>
        )}
      </Section>
    </div>
  );
}
