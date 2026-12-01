import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { Lock, UserPlus } from "../../components/phosphor";
import { Empty } from "../../components/ui";
import { t, type MessageKey } from "../../lib/i18n";
import { useMe } from "../../lib/session";

const LINKS: { to: string; label: MessageKey }[] = [
  { to: "/feed", label: "social.nav.feed" },
  { to: "/buddies", label: "social.nav.buddies" },
  { to: "/groups", label: "social.nav.groups" },
  { to: "/challenges", label: "social.nav.challenges" },
  { to: "/leaderboards", label: "social.nav.boards" },
];

export function SocialHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="pt-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[1.65rem] font-semibold tracking-[-0.02em]">{title}</h1>
        <div className="flex items-center gap-1">
          {action}
          <Link to="/people" className="btn btn-ghost btn-icon" aria-label={t("social.findPeople")}>
            <UserPlus size={22} />
          </Link>
        </div>
      </div>
      <nav className="-mx-4 mt-3 mb-5 flex gap-1 overflow-x-auto px-4 sm:-mx-6 sm:px-6" aria-label={t("nav.social")}>
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} className={({ isActive }) => `chip h-9 px-4 ${isActive ? "chip-accent" : ""}`}>
            {t(l.label)}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/** Why social is unavailable, said plainly, with the way out if there is one. */
export function SocialGate({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.social_allowed && me.profile.visibility !== "private") return <>{children}</>;
  const age = me.profile.birth_year ? new Date().getFullYear() - me.profile.birth_year : null;
  const [title, body, action] =
    me.profile.social_suspended
      ? [t("social.gate.suspendedTitle"), t("social.gate.suspendedBody"), null]
      : age !== null && age < me.social_min_age
        ? [t("social.gate.ageTitle"), t("social.gate.ageBody"), null]
        : me.profile.visibility === "private"
          ? [t("social.gate.privateTitle"), t("social.gate.privateBody"), <Link key="s" to="/settings/privacy" className="btn btn-primary">{t("social.gate.privacySettings")}</Link>]
          : [t("social.gate.setupTitle"), t("social.gate.setupBody"), null];
  return <Empty icon={<Lock size={26} />} title={title as string} body={body as string} action={action} />;
}
